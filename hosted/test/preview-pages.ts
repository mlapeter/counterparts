/**
 * Render every hosted page variant to static HTML, for a look in a browser
 * before a deploy (gate S, 2026-11-06). Not a test: run it by hand.
 *
 *   bun hosted/test/preview-pages.ts <out-dir>
 *
 * It stands up the real app on a temp data root (removed at the end), walks
 * the flows a person walks (sign in, Allow, the account page, the error and
 * delete pages) through the socket, and saves each page as it was served, so
 * the copy is the code's own. The CSP is a header, so it doesn't apply to the
 * saved files; the inline style still renders. Hermetic: an in-memory mailer, a
 * fake spawner, no network.
 *
 * WARM1 (2026-12-02): every page also as `<name>-dark.html`, the same page with
 * its dark scheme forced on (the browser's setting picks it otherwise), and the
 * emails the run sent, from the real builders, under `emails/` (HTML and text):
 * the sign-up and sign-in emails, the welcome, and the nudge (built with the same
 * builder and the person's real stop link, since its 48 hours don't pass here).
 *
 * WARM2 (2026-12-03): the same, for the WARM2 pages. A same-browser link page (03b, 03c) posts its own form on load;
 * saved, that script is taken out (it would post to file:///login/link), with a note where it was. With
 * PREVIEW_SERVE_MS set, the server stays up that long after the files are written and prints a sign-in link for
 * a connected person ("sam"), so the dashboard (which can't be saved as a file: it fetches its views) can be
 * opened and looked at live.
 *
 * WALK3 (2026-12-03): Send again's page (02e) and the warm 404 (17).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";

import * as oauth from "oauth4webapi";

import { createApp } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { nudgeMail } from "../src/email.js";
import { AUTO_CONTINUE_SCRIPT } from "../src/pages.js";
import { pressLink, tempRoot } from "./helpers.js";
import { followAllow } from "./oauth-rig.js";

const out = process.argv[2];
if (out === undefined) {
  console.error("usage: bun hosted/test/preview-pages.ts <out-dir>");
  process.exit(2);
}
const dir = resolve(out);
mkdirSync(dir, { recursive: true });

const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const insecure = { [oauth.allowInsecureRequests]: true } as const;

class Browser {
  readonly jar = new Map<string, string>();
  readonly base: string;
  constructor(base: string) {
    this.base = base;
  }
  async go(target: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.jar.size > 0) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(new URL(target, this.base), { ...init, headers, redirect: "manual" });
    for (const raw of res.headers.getSetCookie()) {
      const first = raw.split(";")[0]!;
      const i = first.indexOf("=");
      const v = first.slice(i + 1);
      if (v === "" || /max-age=0/i.test(raw)) this.jar.delete(first.slice(0, i));
      else this.jar.set(first.slice(0, i), v);
    }
    return res;
  }
  form(target: string, fields: Record<string, string>): Promise<Response> {
    return this.go(target, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: this.base }, body: new URLSearchParams(fields).toString() });
  }
}
const csrfOf = (html: string): string => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";

const saved: string[] = [];
const save = async (name: string, res: Response): Promise<string> => {
  const served = await res.text();
  if (!served.startsWith("<!doctype html>")) throw new Error(`${name}: not a page (${String(res.status)})`);
  // WARM2: the same-browser press, taken out of the saved file (it would post to file:///login/link).
  const html = served.replace(/<script nonce="[^"]+">\(function\(\)\{var f=document\.querySelector\('form\[action="\/login\/link"\]'\)[^<]*<\/script>/, "<!-- WARM2: here the page posts its own form on load (taken out of this saved copy) -->");
  if (served.includes(AUTO_CONTINUE_SCRIPT) && html === served) throw new Error(`${name}: the press script wasn't taken out`);
  writeFileSync(join(dir, `${name}.html`), html);
  // The dark scheme forced on: the style's one dark block made unconditional.
  writeFileSync(join(dir, `${name}-dark.html`), html.replace("@media (prefers-color-scheme:dark){", "@media all{"));
  saved.push(`${name}.html (${String(res.status)})`);
  return html;
};

const tmp = tempRoot("preview");
const free = createServer();
await new Promise<void>((r) => free.listen(0, "127.0.0.1", () => r()));
const port = (free.address() as { port: number }).port;
await new Promise<void>((r) => free.close(() => r()));
const origin = `http://127.0.0.1:${String(port)}`;
const mail = memoryMailer();
// Onboarding mail on (it needs a cookie key: a throwaway one), so the run sends the welcome too.
const app = createApp({ dataRoot: join(tmp.root, "data"), publicOrigin: origin, mailer: mail, embedder: null, spawner: () => ({ pid: 1 }), onboardingMail: true, cookieKeys: ["p".repeat(40)] });
await new Promise<void>((r) => app.server.listen(port, "127.0.0.1", () => r()));

try {
  const me = new Browser(origin);
  const { code } = app.accounts.createInvite({ maxUses: 5 });

  // Sign in, and the page after it. (WARM2: sign-up never closes, so there is no "full" page; the invite field shows
  // only at /login?invite=1.)
  const loginHtml = await save("01-sign-in", await me.go("/login"));
  await save("01b-sign-in-invite-field", await new Browser(origin).go("/login?invite=1"));
  const sentHtml = await save("02-check-your-email", await me.form("/login", { csrf: csrfOf(loginHtml), email: "katie@example.com", tz: "America/Denver", next: "/account" }));
  // WALK3: Send again (the same POST /login, its own fields), and the page after it.
  const againForm = /<form method="post" action="\/login" class="cp-again">([\s\S]*?)<\/form>/.exec(sentHtml)![1]!;
  const againFields = Object.fromEntries([...againForm.matchAll(/name="([^"]+)"(?: id="[^"]+")? value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!.replace(/&amp;/g, "&")]));
  await save("02e-check-your-email-sent-again", await me.form("/login", { ...againFields, tz: "America/Denver" }));
  const link = /https?:\/\/\S+/.exec(mail.sent.at(-1)!.text)![0];
  await save("03-link-opened-in-another-browser", await new Browser(origin).go(link));
  await save("03d-link-opened-by-a-scanner", await fetch(link, { redirect: "manual" }));
  await save("03b-link-opened-in-the-asking-browser", await me.go(link));
  await pressLink(me, link);
  await save("03a-account-no-connections", await me.go("/account"));
  // A returning person's link, opened where it was asked for: it goes on by itself too.
  const returning = new Browser(origin);
  const retHtml = await (await returning.go("/login")).text();
  await returning.form("/login", { csrf: csrfOf(retHtml), email: "katie@example.com", tz: "America/Denver", next: "/account" });
  await save("03c-link-returning-person", await returning.go(/https?:\/\/\S+/.exec(mail.sent.at(-1)!.text)![0]));
  // "Stop these emails" (EM2), from the welcome's own link: the page, done, and a link that isn't one.
  await new Promise((r) => setTimeout(r, 50));
  const welcome = mail.sent.find((m) => m.subject === "Welcome to Counterparts")!;
  const stop = /Stop them: (\S+)/.exec(welcome.text)![1]!;
  await save("13-unsubscribe", await me.go(stop));
  await save("14-unsubscribed", await me.go(stop, { method: "POST" }));
  await save("15-unsubscribe-bad-link", await me.go("/unsubscribe?t=u2.nope"));
  // The OAuth library's own error page (an unknown app).
  await save("16-oauth-error", await me.go("/oauth/authorize?client_id=nope&response_type=code&redirect_uri=https://x.example/cb&scope=memory"));
  // WALK3: a browser's unknown address.
  await save("17-not-found", await me.go("/no-such-page", { headers: { accept: "text/html" } }));

  // EC1: this hour's email cap reached: the sent page everyone sees.
  app.accounts.setEmailsPerHour(0);
  const busy = new Browser(origin);
  const busyHtml = await (await busy.go("/login")).text();
  await save("02d-check-your-email-busy", await busy.form("/login", { csrf: csrfOf(busyHtml), email: "later@example.com", tz: "America/Denver", next: "/account" }));
  app.accounts.setEmailsPerHour(100);

  // The Allow page: what claude.ai does, from discovery to the page.
  const issuer = new URL(origin);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  const reg = await oauth.processDynamicClientRegistrationResponse(
    await oauth.dynamicClientRegistrationRequest(as, { redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", client_name: "Claude", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, insecure),
  );
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({
    client_id: reg.client_id,
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "memory",
    resource: `${origin}/mcp`,
    code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()),
    code_challenge_method: "S256",
    state: "st-1",
  }).toString();
  const started = await me.go(authz.toString());
  const allowPath = new URL(started.headers.get("location")!, origin).pathname;
  const allowHtml = await save("04-allow", await me.go(allowPath));
  await save("05-allow-form-expired", await me.form(allowPath, { csrf: "stale", decision: "allow" }));
  // DIR1: a new account's claude.ai Allow shows the two steps first; saved, then its button followed.
  const allowed = await me.form(allowPath, { csrf: csrfOf(allowHtml), decision: "allow" });
  await save("05b-after-allow", allowed.clone());
  let res = await followAllow(me, allowed);
  for (let i = 0; i < 5 && res.status === 303; i++) {
    const loc = new URL(res.headers.get("location")!, origin);
    if (loc.origin !== origin) break;
    res = await me.go(loc.toString());
  }

  // The account page, with the connection just made, and its errors. (WARM2: a sign-in now lands on the dashboard,
  // and this is its settings page.)
  const accountHtml = await save("06-account", await me.go("/account"));
  const serveMs = Number(process.env["PREVIEW_SERVE_MS"] ?? 0);
  if (serveMs > 0) {
    // A link for katie (connected), asked for from a throwaway browser: open it in a real one, press, and the
    // sign-in lands on the dashboard with its first-visit line.
    const asker = new Browser(origin);
    const askHtml = await (await asker.go("/login")).text();
    await asker.form("/login", { csrf: csrfOf(askHtml), email: "katie@example.com", tz: "America/Denver", next: "/account" });
    console.log(`serving ${origin} for ${String(serveMs / 1000)} s; katie's sign-in link: ${/https?:\/\/\S+/.exec(mail.sent.at(-1)!.text)![0]}`);
    // Every link mailed while serving, printed as it goes (sign up in a real browser, open the link there).
    let seen = mail.sent.length;
    const tick = setInterval(() => {
      for (; seen < mail.sent.length; seen++) {
        const m = mail.sent[seen]!;
        const l = /https?:\/\/\S+\/login\/link\S*/.exec(m.text)?.[0];
        if (l !== undefined) console.log(`mailed (${m.subject}): ${l}`);
      }
    }, 300);
    await new Promise((r) => setTimeout(r, serveMs));
    clearInterval(tick);
  }
  await save("07-error-form-expired", await me.form("/account/delete", { csrf: "stale", when: "later", confirm: "katie@example.com" }));
  await save("08-error-not-deleted", await me.form("/account/delete", { csrf: csrfOf(accountHtml), when: "later", confirm: "someone@example.com" }));

  // Delete later, then the pending page a sign-in brings back.
  await save("09-set-to-be-deleted", await me.form("/account/delete", { csrf: csrfOf(accountHtml), when: "later", confirm: "katie@example.com" }));
  const again = new Browser(origin);
  const againLogin = await (await again.go("/login")).text();
  await again.form("/login", { csrf: csrfOf(againLogin), email: "katie@example.com", tz: "America/Denver", next: "/account" });
  await pressLink(again, /https?:\/\/\S+/.exec(mail.sent.filter((m) => /sign/i.test(m.subject)).at(-1)!.text)![0]);
  const pendingHtml = await save("10-pending-delete", await again.go("/account"));
  await save("11-kept", await again.form("/account/keep", { csrf: csrfOf(pendingHtml) }));

  // Delete now: the done page.
  const fresh = await (await again.go("/account")).text();
  await save("12-deleted", await again.form("/account/delete", { csrf: csrfOf(fresh), when: "now", confirm: "katie@example.com" }));

  // The emails, as the run sent them (and the nudge from its builder, with the same stop link).
  mkdirSync(join(dir, "emails"), { recursive: true });
  const emails: string[] = [];
  const keep = (name: string, m: { subject: string; text: string; html?: string }): void => {
    writeFileSync(join(dir, "emails", `${name}.html`), m.html ?? "");
    writeFileSync(join(dir, "emails", `${name}.txt`), `Subject: ${m.subject}\n\n${m.text}`);
    emails.push(`emails/${name}.html`);
  };
  keep("1-sign-up", mail.sent.find((m) => m.subject === "Finish signing up for Counterparts")!);
  keep("2-sign-in", mail.sent.find((m) => m.subject === "Your Counterparts sign-in link")!);
  keep("3-welcome", welcome);
  keep("4-nudge", nudgeMail(origin, stop));

  const compare = existsSync(join(dir, "compare.html")) ? `<p><a href="compare.html">WARM1 vs WARM2 side by side (3a, 06, 09, 16)</a></p>` : "";
  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>Hosted pages preview</title><style>body{font:16px/1.6 system-ui,sans-serif;margin:2rem auto;max-width:40rem;padding:0 16px}</style><h1>Hosted pages preview</h1>${compare}<ul>${saved
      .map((s) => `<li><a href="${s.split(" ")[0]!}">${s}</a> · <a href="${s.split(" ")[0]!.replace(".html", "-dark.html")}">dark</a></li>`)
      .join("")}</ul><h2>Emails</h2><p>Light only, as sent (they ask mail apps for the light scheme). Each has a .txt beside it: the plain text part.</p><ul>${emails.map((e) => `<li><a href="${e}">${e}</a></li>`).join("")}</ul>`,
  );
  console.log(`wrote ${String(saved.length)} pages to ${dir}:\n  ${saved.join("\n  ")}`);
} finally {
  await new Promise<void>((r) => {
    app.server.close(() => r());
    app.server.closeAllConnections?.();
  });
  await app.close();
  tmp.remove();
}
