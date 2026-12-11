/**
 * PL2 (2026-12-09): the claude.ai plugin offered to every hosted account. The account page's plugin section as a
 * person reads it (no "(test)", the three steps, the fallback, the limits), the download for any account when the
 * switch is on with no list, and the operator's log lines: one `hooks.wake` per wake request, whatever its
 * outcome, and one `plugin.zip` per zip made, on stdout, by the account's `storeTag`, never a key or text.
 *
 * Through the real doors: the switch from the environment (`main.ts#hooksEnv`) into a real `createApp` in a temp
 * dir, a signed-in browser, HTTP calls to the hooks door; the log through `main.ts#writeHooksLine`, the writer
 * `serve` uses, with stdout captured. Hermetic: a temp data root per test, removed after it.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { pluginAllowlist } from "../src/cloud-plugin.js";
import { HOOKS_VERSION, HOOKS_WAKE_PATH } from "../src/hooks-door.js";
import { hooksEnv, hooksLine, writeHooksLine } from "../src/main.js";
import { allowedSite, HOOKS_KEYS_WORDS } from "../src/pages.js";
import { escapeHtml } from "../src/web.js";
import { storeTag } from "../src/tenants.js";
import type { AppOptions } from "../src/app.js";
import { tempRoot } from "./helpers.js";
import { bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Browser, Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("pl2");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

async function fromEnv(env: Record<string, string>, extra: Partial<AppOptions> = {}): Promise<Rig> {
  const r = await rig(tmp.root, { ...hooksEnv(env).options, ...extra });
  closers.push(r.close);
  return r;
}

async function signUp(r: Rig, email: string): Promise<{ personId: string; storeId: string; browser: Browser }> {
  const c = await connect(r, { email, invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson(c.browser.jar.get("cp_session|/")!.v)!;
  return { personId, storeId: r.app.accounts.person(personId)!.storeId!, browser: c.browser };
}

const EVERYONE = { HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" };

/** The `[hosted] hooks.wake` and `[hosted] plugin.zip` lines written to stdout while `fn` runs (others pass through). */
async function stdoutLines<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]): boolean => {
    const s = typeof chunk === "string" ? chunk : Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    if (s.startsWith("[hosted] hooks.wake ") || s.startsWith("[hosted] plugin.zip ")) {
      lines.push(...s.split("\n").filter((l) => l !== ""));
      return true;
    }
    return (write as (...a: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;
  try {
    return { out: await fn(), lines };
  } finally {
    process.stdout.write = write;
  }
}

const ISO = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z";
const wakeLine = (status: string, acct: string): RegExp => new RegExp(`^\\[hosted\\] hooks\\.wake status=${status} acct=${acct} ms=\\d+ at=${ISO}$`);

describe("PL2: the account page's plugin section, for everyone", () => {
  test("the switch on with no list: any account sees the heading (no \"(test)\"), the line, the three steps, the button, the fallback and the limits", async () => {
    const opts = hooksEnv(EVERYONE).options;
    assert.equal(opts.hooksPluginOnly, undefined, "no list: nobody is left out");
    assert.ok(pluginAllowlist(undefined, () => null)("0".repeat(32)), "an absent list offers it to every account");
    const r = await fromEnv(EVERYONE);
    for (const email of ["first@example.com", "second@example.com"]) {
      const p = await signUp(r, email);
      const page = await (await p.browser.go("/account")).text();
      assert.ok(!HOOKS_KEYS_WORDS.heading.includes("(test)"));
      assert.ok(!page.includes("(test)"));
      assert.ok(page.includes(`<h2 id="plugin">${escapeHtml(HOOKS_KEYS_WORDS.heading)}</h2>`), "a connected person: the plugin block leads the settings (the optional step is the wizard's, for the unconnected page: walk6 test)");
      assert.ok(page.includes(escapeHtml(HOOKS_KEYS_WORDS.lead)));
      const steps = [HOOKS_KEYS_WORDS.step1, `${HOOKS_KEYS_WORDS.step2} ${HOOKS_KEYS_WORDS.trust} ${HOOKS_KEYS_WORDS.step2Upload}`, HOOKS_KEYS_WORDS.step3(allowedSite(r.origin))].map((s) => `<li>${escapeHtml(s)}</li>`);
      const ol = /<ol class="cp-plugin-steps">\n([\s\S]*?)\n<\/ol>/.exec(page);
      assert.ok(ol !== null, "the steps are a numbered list");
      assert.deepEqual(ol[1]!.split("\n"), steps, "three steps, in order");
      assert.ok(page.includes("Open Plugins in claude.ai&#39;s left sidebar (claude.ai/plugins), then Add (top right) &gt; Upload plugin."), "Plugins is its own sidebar item, not under Customize");
      assert.ok(!page.includes("Customize &gt; Plugins"));
      assert.ok(page.includes(escapeHtml("\"Only upload plugins you trust, because Anthropic doesn't control what they do.\"")), "claude.ai's own warning, before the upload");
      assert.ok(page.indexOf(escapeHtml(HOOKS_KEYS_WORDS.trust)) < page.indexOf(escapeHtml(HOOKS_KEYS_WORDS.step2Upload)));
      assert.ok(page.includes("Settings &gt; Capabilities &gt; Allowed websites: check 127.0.0.1 is listed, and add it if not."), "step 3 names this server's host, and doesn't claim it's required");
      assert.ok(page.includes(`<form method="post" action="/account/hooks-plugin">`));
      assert.ok(page.includes(`>${escapeHtml(HOOKS_KEYS_WORDS.button)}</button>`));
      assert.ok(page.includes(escapeHtml(HOOKS_KEYS_WORDS.fallback)));
      // The words the review asked for (12-09): the key's reason, what the plugin does and doesn't send, the fallback, what a key can't do.
      assert.ok(page.includes(escapeHtml("anyone with it can bring your memory into their own claude.ai, so keep it to yourself (revoke its key under Plugin keys if it gets out)")));
      assert.ok(page.includes(escapeHtml("It sends none of your messages.")));
      assert.ok(page.includes(escapeHtml("Without the plugin, the Counterparts connector still brings the wake when Claude calls it.")));
      assert.ok(page.includes(escapeHtml("It can't search your memory or add to, change or delete anything in it.")));
      assert.ok(page.includes(escapeHtml(HOOKS_KEYS_WORDS.limits)));
      // The key-making form stays as it was.
      assert.ok(page.includes(`action="/account/hooks-key"`));
      assert.ok(page.includes(`>${escapeHtml(HOOKS_KEYS_WORDS.make)}</button>`));
      const res = await p.browser.form("/account/hooks-plugin", { csrf: csrfOf(page) });
      assert.equal(res.status, 200, `${email} gets the zip`);
      assert.equal(res.headers.get("content-type"), "application/zip");
      await res.arrayBuffer();
    }
    assert.equal(allowedSite("https://app.counterparts.ai"), "app.counterparts.ai");
  });

  test("the door on, the download off: the heading, the line and the keys, but no steps, button, fallback or limits", async () => {
    const r = await fromEnv({ HOSTED_HOOKS_DOOR: "1" });
    const p = await signUp(r, "keysonly@example.com");
    const page = await (await p.browser.go("/account")).text();
    assert.ok(page.includes(`<h2 id="hooks-keys">${escapeHtml(HOOKS_KEYS_WORDS.keysHeading)}</h2>`));
    assert.ok(page.includes(`>${escapeHtml(HOOKS_KEYS_WORDS.make)}</button>`));
    for (const gone of [HOOKS_KEYS_WORDS.heading, HOOKS_KEYS_WORDS.lead, HOOKS_KEYS_WORDS.keysBack, HOOKS_KEYS_WORDS.step1, HOOKS_KEYS_WORDS.step2, HOOKS_KEYS_WORDS.trust, HOOKS_KEYS_WORDS.fallback, HOOKS_KEYS_WORDS.limits]) assert.ok(!page.includes(escapeHtml(gone)), gone);
    assert.ok(!page.includes("cp-plugin-steps"));
    assert.ok(!page.includes(`<form method="post" action="/account/hooks-plugin">`));
  });
});

describe("PL2: the hooks door's and the download's log lines (stdout, by storeTag)", () => {
  const wake = (r: Rig, key: string | null, path: string = HOOKS_WAKE_PATH): Promise<Response> =>
    fetch(`${r.origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(key === null ? {} : bearer(key)) }, body: JSON.stringify({ v: HOOKS_VERSION, event: "UserPromptSubmit", budgetMs: 5000 }) });

  test("each wake request logs exactly one hooks.wake line with its status and account, never the key or the wake's text: 200, 401, 400, 429, 500, and a revoked key's 401", async () => {
    const r = await fromEnv(EVERYONE, { onHooks: writeHooksLine, hooksLimits: { perMinute: 2 } });
    const p = await signUp(r, "logged@example.com");
    const made = r.app.accounts.hooksKeys.issue(p.personId, "test");
    assert.ok(made.ok);
    const acct = storeTag(p.storeId);
    const one = async (f: () => Promise<Response>, status: number, who: string): Promise<string> => {
      const { out, lines } = await stdoutLines(async () => {
        const res = await f();
        const text = await res.text();
        return { res, text };
      });
      assert.equal(out.res.status, status);
      assert.equal(lines.length, 1, `exactly one line for a ${String(status)}: ${JSON.stringify(lines)}`);
      const line = lines[0]!;
      assert.match(line, wakeLine(String(status), who));
      assert.ok(!line.includes(made.key) && !line.includes("cph_"), "never the key");
      assert.ok(!line.includes(p.storeId) && !line.includes(p.personId), "never an id");
      return out.text;
    };
    const text = await one(() => wake(r, made.key), 200, acct);
    assert.match(text, /Counterparts session/);
    await one(() => wake(r, "cph_" + "A".repeat(43)), 401, "none");
    await one(() => wake(r, made.key, `${HOOKS_WAKE_PATH}?x=1`), 400, "none");
    // An error inside the door (the store's open fails): a 500, still one line, with the account.
    const withTenant = r.app.tenants.withTenant.bind(r.app.tenants);
    r.app.tenants.withTenant = (() => Promise.reject(new Error("boom"))) as typeof r.app.tenants.withTenant;
    try {
      await one(() => wake(r, made.key), 500, acct);
    } finally {
      r.app.tenants.withTenant = withTenant;
    }
    // Two a minute (this rig): the 200 and the 500 took them, so the next is a 429, with its account.
    await one(() => wake(r, made.key), 429, acct);
    // A revoked key names no account: a 401 with acct=none.
    r.app.accounts.hooksKeys.revoke(p.personId, made.id);
    await one(() => wake(r, made.key), 401, "none");
    assert.match(hooksLine({ what: "hooks.wake", status: "aborted", acct: "not-a-tag", ms: 3.4, at: 0 }), /^\[hosted\] hooks\.wake status=aborted acct=none ms=3 at=1970-01-01T00:00:00\.000Z\n$/);
  });

  test("a plugin zip made logs one plugin.zip line with the account; a refused download logs none", async () => {
    const r = await fromEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY: "zip@example.com" }, { onHooks: writeHooksLine });
    const p = await signUp(r, "zip@example.com");
    const other = await signUp(r, "other@example.com");
    const page = await (await p.browser.go("/account")).text();
    const { out, lines } = await stdoutLines(async () => {
      const res = await p.browser.form("/account/hooks-plugin", { csrf: csrfOf(page) });
      await res.arrayBuffer();
      return res.status;
    });
    assert.equal(out, 200);
    assert.equal(lines.length, 1, JSON.stringify(lines));
    assert.match(lines[0]!, new RegExp(`^\\[hosted\\] plugin\\.zip acct=${storeTag(p.storeId)} at=${ISO}$`));
    const otherPage = await (await other.browser.go("/account")).text();
    const refused = await stdoutLines(async () => (await other.browser.form("/account/hooks-plugin", { csrf: csrfOf(otherPage) })).status);
    assert.equal(refused.out, 404);
    assert.deepEqual(refused.lines, []);
  });
});
