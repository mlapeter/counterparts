/**
 * `counterparts sync`, as a person runs it, against the real server: the sign-in
 * through a browser, two computers and the online memory, the background
 * worker, a token that ran out, one taken back on the account page, and off.
 * Invented text; every store in a temp folder.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

import { runOnce } from "../../src/adapters/claude-code/bin/runner.js";
import { run } from "../../src/adapters/cli/index.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { computerName } from "../../src/adapters/sync/account.js";
import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { NODE_HOOKS } from "../../src/adapters/runtime.js";
import { forgetSignIn, readSignIn, readUnanswered, signInPath, writeSignIn, writeUnanswered } from "../../src/adapters/sync/sign-in-file.js";
import { useHome } from "./own-home.js";
import { Store } from "../../src/core/store/index.js";
import { Browser, csrfOf, followAllow, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

/** These words, as a pattern. */
const words = (w: string): RegExp => new RegExp(w.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const EMAIL = "someone@example.com";
const OTHER = "partner@example.com";
let root: string;
let back: () => void;
let r: Rig;
before(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-command-"));
  back = useHome(join(root, "home"));
  r = await rig(join(root, "hosted"), { sync: true, syncLimits: { perMinute: 100_000, perHour: 100_000 } });
  browser = new Browser(r.origin);
  // The install's own file, beside every store here: the folder settings are looked for next to it.
  writeFileSync(join(root, "claude-code.json"), "{}");
});
after(async () => {
  await r.close();
  back();
  rmSync(root, { recursive: true, force: true });
});

let browser: Browser;
/** What a person does in the browser page the command opened. */
async function press(url: string, decision: "allow" | "deny" = "allow", who = browser): Promise<void> {
  let res = await who.go(url);
  for (let i = 0; i < 12; i += 1) {
    if (res.status === 200) {
      const html = await res.text();
      if (!html.includes("decision")) break;
      res = await followAllow(who, await who.form(new URL(res.url).pathname, { csrf: csrfOf(html), decision }));
      continue;
    }
    const at = new URL(res.headers.get("location") ?? "", r.origin);
    if (at.origin !== r.origin) return void (await fetch(at));
    res = at.pathname === "/login" ? await signInByLink(r, who, who === browser ? EMAIL : OTHER, "", at.searchParams.get("next")!) : await who.go(at.toString());
  }
  throw new Error(`the browser stopped at ${res.url}: ${String(res.status)}`);
}

const dirOf = (name: string): string => join(root, name);
async function cli(name: string, args: string[], over: { press?: "allow" | "deny" | "never"; fetch?: FetchLike; answer?: string; mine?: string; as?: Browser; said?: (line: string) => void } = {}): Promise<{ code: number; text: string }> {
  const out: string[] = [];
  let pressed: Promise<void> = Promise.resolve();
  const code = await run([...args, "--dir", dirOf(name)], {
    io: { out: (l) => (over.said?.(l), out.push(l)), err: (l) => out.push(l), ...(over.answer === undefined ? {} : { prompt: async (q: string) => (q.startsWith("Is that your account?") ? (over.mine ?? "yes") : (over.answer as string)) }) },
    env: {},
    home: join(root, "home"),
    sync: { ...(over.fetch === undefined ? {} : { fetch: over.fetch }), ...(over.press === "never" ? { waitMs: 50 } : {}), open: (url) => void (pressed = over.press === "never" ? Promise.resolve() : press(url, over.press, over.as)) },
  });
  await pressed;
  return { code, text: out.join("\n") };
}
const on = (name: string, over = {}): ReturnType<typeof cli> => cli(name, ["sync", "--on", "--server", r.origin], { answer: new URL(r.origin).host, ...over });
async function remember(name: string, text: string): Promise<string> {
  const server = openServer({ dir: dirOf(name), session: `sess_${name}`, scope: dirOf(name), timeZone: "UTC" });
  try {
    return String((await server.call("remember", { text })).structuredContent["id"]);
  } finally {
    server.counterpart.close();
  }
}
function holds(name: string, id: string): boolean {
  const store = Store.open({ dir: dirOf(name), observer: true });
  try {
    return store.row(id) !== undefined;
  } finally {
    store.close();
  }
}

test("on, on a second computer, and what one remembers the other has", async () => {
  for (const name of ["laptop", "mini"]) await cli(name, ["init"]);
  assert.match((await cli("laptop", ["sync"])).text, words("Sync is off. This memory is only on this computer."));
  const early = await remember("laptop", "The kiln was bought at an auction in spring.");

  const said = await on("laptop");
  assert.ok(said.text.includes("Sync is on with 127.0.0.1"), said.text);
  assert.equal(said.code, 0);
  // The way back: this memory as it was, sync and all it brings left out.
  const copy = /a copy is in (.+?), until/.exec(said.text)![1]!;
  const was = Store.open({ dir: copy, observer: true });
  assert.notEqual(was.row(early), undefined);
  assert.equal(was.syncRead((t) => t.on()), false);
  was.close();
  assert.match(said.text, words("Going back to it loses what was saved since, and brings back what was deleted since"));
  // The sign-in is its owner's alone, and nobody reads it off the screen.
  const kept = readSignIn(dirOf("laptop"))!;
  assert.equal(statSync(signInPath(dirOf("laptop"))).mode & 0o777, 0o600);
  for (const secret of [kept.access, kept.refresh]) assert.ok(!said.text.includes(secret), said.text);

  assert.equal((await on("mini")).code, 0);
  assert.equal(holds("mini", early), true);
  const late = await remember("mini", "The tide table hangs by the door.");
  assert.match((await cli("mini", ["sync"])).text, words("still to send"));
  assert.equal((await cli("mini", ["sync", "--now"])).code, 0);
  assert.equal((await cli("laptop", ["sync", "--now"])).code, 0);
  assert.equal(holds("laptop", late), true);
});

test("the background worker does it by itself, and with no network finishes its other work", async () => {
  const id = await remember("laptop", "The glaze is kept under the stairs.");
  const config = (name: string) => ({ dataDir: dirOf(name), snapshots: { enabled: false } }) as never;
  const offline: FetchLike = () => Promise.reject(new Error("no network"));
  assert.equal((await runOnce({ config: config("laptop"), embedder: null, sync: { fetch: offline } })).ran, true);
  assert.match((await cli("laptop", ["sync"])).text, words("the account couldn't be reached. Nothing is lost; it goes on by itself."));
  await runOnce({ config: config("laptop"), embedder: null, sync: { fetch } });
  assert.equal((await runOnce({ config: config("mini"), embedder: null, sync: { fetch, only: true } })).reason, "sync-only");
  assert.equal(holds("mini", id), true);
  // Without `sync` there is no network at all.
  const quiet = await remember("laptop", "The spare key is under the blue pot.");
  await runOnce({ config: config("laptop"), embedder: null });
  await cli("mini", ["sync", "--now"]);
  assert.equal(holds("mini", quiet), false);
});

test("a token that ran out is renewed, and each is used once", async () => {
  const had = readSignIn(dirOf("laptop"))!;
  writeSignIn(dirOf("laptop"), { ...had, until: 0 });
  assert.equal((await cli("laptop", ["sync", "--now"])).code, 0);
  const now = readSignIn(dirOf("laptop"))!;
  assert.notEqual(now.access, had.access);
  // One the server no longer takes, though it looks good here.
  writeSignIn(dirOf("laptop"), { ...now, access: "nothing" });
  assert.equal((await cli("laptop", ["sync", "--now"])).code, 0);
  assert.ok(!JSON.stringify(readFileSync(signInPath(dirOf("laptop")), "utf8")).includes("nothing"), JSON.stringify(readFileSync(signInPath(dirOf("laptop")), "utf8")));
});

test("taken back on the account page: it says so, keeps everything, and goes on after signing in again", async () => {
  const { personId } = (await r.app.oauth.authenticateSync(readSignIn(dirOf("laptop"))!.access))!;
  for (const c of await r.app.oauth.connections.computers(personId)) await r.app.oauth.connections.disconnect(personId, c.id);
  const id = await remember("laptop", "The blue bowl cracked in the second firing.");
  const said = await cli("laptop", ["sync", "--now"]);
  assert.notEqual(said.code, 0);
  assert.ok(said.text.includes("isn't signed in any more. Run `counterparts sync --on` to sign in again."), said.text);
  assert.equal(holds("laptop", id), true);
  for (const name of ["laptop", "mini"]) assert.equal((await on(name)).code, 0);
  assert.equal(holds("mini", id), true);
});

test("no in the browser, and a server with no sync, change nothing", async () => {
  await cli("other", ["init"]);
  const no = await on("other", { press: "deny" });
  assert.ok(no.text.includes("Not turned on: you said no in the browser. Nothing was changed."), no.text);
  const none = await on("other", { fetch: async () => new Response("not found", { status: 404 }) });
  assert.ok(none.text.includes("that server has no sync"), none.text);
  assert.match((await cli("other", ["sync"])).text, words("Sync is off. This memory is only on this computer."));
  assert.equal(readSignIn(dirOf("other")), null);
});

test("off: signed out, the memory whole, and what was done meanwhile goes when it is on again", async () => {
  const before = readSignIn(dirOf("mini"))!;
  const off = (await cli("mini", ["sync", "--off"])).text;
  assert.match(off, words("Sync is off, and this computer is signed out. The memory here is whole."));
  assert.ok(!off.includes("still lists"), off);
  assert.equal(readSignIn(dirOf("mini")), null);
  const again = await fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: before.refresh, client_id: before.client, resource: `${r.origin}/sync` }) });
  assert.equal(again.status, 400);
  // The account knows it has left, so it waits for it no longer before its log lets words go (`hosted/CONTRACT.md` 52).
  const left = await r.app.tenants.withTenant(r.app.accounts.liveStoreIds()[0]!, {}, async (_t, server) => server.counterpart.store.syncRead((t) => t.db.all<{ left_at: number | null }>("SELECT left_at FROM sync_computers WHERE left_at IS NOT NULL").length));
  assert.equal(left, 1);
  const id = await remember("mini", "The ladder went back to the neighbour.");
  await on("mini");
  await cli("laptop", ["sync", "--now"]);
  assert.equal(holds("laptop", id), true);
});

test("the worker as its own process, the way a hook starts it", async () => {
  const id = await remember("laptop", "The lamp in the hall wants a smaller bulb.");
  const worker = async (name: string, over: Record<string, string> = {}): Promise<void> => {
    const config = join(root, `${name}.json`);
    writeFileSync(config, JSON.stringify({ dataDir: dirOf(name), snapshots: { enabled: false } }));
    const p = spawn(process.execPath, [...(process.versions["bun"] === undefined ? ["--import", NODE_HOOKS] : []), join(import.meta.dirname, "../../src/adapters/claude-code/bin/runner.ts")], {
      env: { PATH: process.env["PATH"], HOME: join(root, "home"), COUNTERPARTS_CONFIG: config, COUNTERPARTS_DATA_DIR: dirOf(name), COUNTERPARTS_UPDATE_CHECK: "off", ...over },
      stdio: "ignore",
    });
    assert.equal(await new Promise((done) => p.once("exit", done)), 0);
  };
  await worker("laptop");
  await worker("mini", { COUNTERPARTS_SYNC_ONLY: "1" });
  assert.equal(holds("mini", id), true);
});

test("a memory of a folder that is off stays, whatever another window does to it between the switch and the first reading", async () => {
  await cli("gap", ["init"]);
  const scopes = join(root, "scopes.json");
  const folderOff = (): void => writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { "/work/secret": { mode: "off", since: "2026-12-01T00:00:00.000Z" } } }));
  let madeOf = "";
  const secret = async (text: string, tag: string): Promise<string> => {
    rmSync(scopes, { force: true });
    const server = openServer({ dir: dirOf("gap"), session: "sess_secret", scope: "/work/secret", timeZone: "UTC", scopesFile: scopes });
    try {
      const kept = String((await server.call("remember", { text, title: "Zanzibar", tags: [tag], people: ["Zanziquill"] })).structuredContent["id"]);
      // What a night made of it, in no folder.
      const { store } = server.counterpart;
      madeOf = store.put({ type: "memory", kind: "fact", body: `The zanzibar gist of ${tag}.`, title: "Zanzibar gist", learnedOn: store.today(), source: "authored", meta: { dream: "drm_eeeeeeeeeeee", mergedFrom: [kept] } });
      return kept;
    } finally {
      server.counterpart.close();
      folderOff();
    }
  };
  /** Another window, a process of its own, in a folder that syncs: everything it can do to that memory. */
  const window = join(root, "window.mjs");
  writeFileSync(
    window,
    `const { openServer } = await import(${JSON.stringify(join(import.meta.dirname, "../../src/adapters/mcp/index.ts"))});
const [dir, scopesFile, id, tag, madeOf] = process.argv.slice(2);
const s = openServer({ dir, session: "sess_window", scope: "/work/open", timeZone: "UTC", scopesFile });
const { store } = s.counterpart;
if (store.syncRead((t) => t.on()) !== true) process.exit(3);
await s.call("recall", { ids: [id] });
store.reinforce(id, store.livedDay(), "referenced", { session: "sess_window" });
s.counterpart.markAbout({ id, mark: "work", by: "owner", why: "zanziwhy" });
s.counterpart.addFeelings(id, [{ whose: "self", core: "calm", emotion: "calm", strength: 0.5, carriedBy: "zanzicalm" }]);
store.reinforce(madeOf, store.livedDay(), "referenced", { session: "sess_window" });
s.counterpart.markAbout({ id: madeOf, mark: "work", by: "owner", why: "zanziwhy" });
store.door(() => store.revise(madeOf, { body: "The zanzibar gist, said again.", reason: "edit" }));
store.withAction(() => store.recordTagMerge(tag, "harbour", "owner"));
store.door(() => store.revise(id, { body: "The zanzibar merger closes on the first day of April.", reason: "edit" }));
await s.call("remember", { remove: { id } });
await s.call("remember", { remove: { id, undo: true } });
await s.call("remember", { text: "The harbour lights are on a timer now." });
s.counterpart.close();`,
  );
  const sent: string[] = [];
  let id = "";
  let tag = "";
  let gaps = 0;
  const wire: FetchLike = async (url, init) => {
    if (url.endsWith("/sync/append")) sent.push(String(init?.body));
    return fetch(url, init);
  };
  const said = (line: string): void => {
    // On already, and nothing read yet.
    if (line.startsWith("Bringing this memory")) {
      const p = spawnSync(process.execPath, [...(process.versions["bun"] === undefined ? ["--import", NODE_HOOKS] : []), window, dirOf("gap"), scopes, id, tag, madeOf], { env: { PATH: process.env["PATH"], HOME: join(root, "home") }, stdio: ["ignore", "ignore", "inherit"] });
      assert.equal(p.status, 0);
      gaps += 1;
    }
  };
  try {
    for (const n of [1, 2]) {
      tag = `zanzitag${String(n)}`;
      id = await secret(`The zanzibar merger number ${String(n)} closes on the last day of March at noon.`, tag);
      // The first time; and on again, after it was off.
      const on1 = await on("gap", { fetch: wire, said });
      assert.equal(on1.code, 0, on1.text);
      assert.match(on1.text, /stays? on this computer, because a night made (?:it|them) from a memory you keep here\./);
      await cli("gap", ["sync", "--now"], { fetch: wire });
      assert.equal(gaps, n);
      assert.ok(sent.join("").includes("harbour lights"));
      assert.ok(!/zanz/i.test(sent.join("")), /.{80}zanz.{80}/i.exec(sent.join(""))?.[0] ?? "");
      await cli("gap", ["sync", "--off"]);
    }
  } finally {
    rmSync(scopes, { force: true });
  }
});

test("folder settings that break while memories wait to go hold them; mended, they go as they stand by then, or stay if their folder is off", async () => {
  const scopes = join(root, "scopes.json");
  const settings = (mode: string): void => writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { [dirOf("holds")]: { mode, since: "2026-12-01T00:00:00.000Z" } } }));
  const sent: string[] = [];
  const wire: FetchLike = async (url, init) => {
    if (url.endsWith("/sync/append")) sent.push(String(init?.body));
    return fetch(url, init);
  };
  const now = (): ReturnType<typeof cli> => cli("holds", ["sync", "--now"], { fetch: wire });
  try {
    for (const name of ["holds", "hears"]) {
      await cli(name, ["init"]);
      assert.equal((await on(name)).code, 0);
    }
    for (const then of ["on", "off"]) {
      settings("on");
      const id = await remember("holds", `The quillfeather kiln needs a new flue (${then}).`);
      assert.match((await cli("holds", ["sync"])).text, words("still to send"));
      writeFileSync(scopes, "{ not json");
      const held = await now();
      assert.equal(held.code, 0, held.text);
      assert.ok(!sent.join("").includes(id) && !/quillfeather/i.test(sent.join("")), "it went");
      // Not as if everything had gone: how many wait, and why.
      assert.match(held.text, /last up to date .+, but for 1 memory that waits here\./);
      assert.match(held.text, words("1 memory waits on this computer: the folder settings"));
      // Done to it while it waits.
      const store = Store.open({ dir: dirOf("holds"), timeZone: "UTC" });
      store.door(() => store.revise(id, { body: `The quillfeather kiln needs a new door (${then}).`, reason: "edit" }));
      store.close();

      settings(then);
      const after = await now();
      assert.equal(after.code, 0, after.text);
      assert.doesNotMatch(after.text, /waits? (?:here|on this computer)|still to send/);
      await cli("hears", ["sync", "--now"]);
      assert.equal(holds("holds", id), true);
      assert.equal(holds("hears", id), then === "on");
      assert.equal(/quillfeather/i.test(sent.join("")), then === "on");
      if (then === "on") {
        const there = Store.open({ dir: dirOf("hears"), observer: true });
        assert.match(there.row(id)!.body, /new door/);
        there.close();
      }
      sent.length = 0;
    }
  } finally {
    rmSync(scopes, { force: true });
  }
});

test("a browser that never comes back ends with a plain message, and nothing is on", async () => {
  await cli("waits", ["init"]);
  const said = await on("waits", { press: "never" });
  assert.notEqual(said.code, 0);
  assert.match(said.text, words("Not turned on: nobody finished signing in within 10 minutes. Run this again. Nothing was changed."));
  assert.match((await cli("waits", ["sync"])).text, words("Sync is off."));
});

/** Everything that says sync was ever here: its files and its rows. */
function traces(name: string): unknown {
  const store = Store.open({ dir: dirOf(name), observer: true });
  try {
    return [existsSync(signInPath(dirOf(name))), readUnanswered(dirOf(name)), store.syncRead((t) => t.db.all("SELECT * FROM sync_state ORDER BY 1"))];
  } finally {
    store.close();
  }
}
/** The network, noting what was asked, with the sign-in's answer changed. */
function watched(change: (said: Record<string, unknown>) => Record<string, unknown> = (x) => x): { readonly fetch: FetchLike; readonly asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (url, init) => {
      const path = new URL(url).pathname;
      asked.push(path);
      const res = await fetch(url, init);
      return path !== "/oauth/token" || !res.ok ? res : new Response(JSON.stringify(change((await res.json()) as Record<string, unknown>)), { status: 200 });
    },
  };
}
/** Signed in, and out again: the account's memory was asked for nothing. */
const IN_AND_OUT = ["/oauth/register", "/oauth/token", "/oauth/revoke"];

test("whose account it is, is asked before anything is sent; a no leaves nothing behind", async () => {
  await cli("asked", ["init"]);
  await remember("asked", "The spare oar is behind the boathouse.");
  const was = traces("asked");
  for (const mine of ["no", "", "y"]) {
    const w = watched();
    const said = await on("asked", { fetch: w.fetch, mine });
    assert.notEqual(said.code, 0);
    assert.match(said.text, words(`You signed in as ${EMAIL}. This computer will sync with that account's memory`));
    assert.match(said.text, words("Not turned on. This computer is signed out again, and nothing was sent or changed."));
    assert.deepEqual(traces("asked"), was);
    assert.deepEqual(w.asked, IN_AND_OUT);
  }
  // A server that doesn't say whose it is: nobody can be asked.
  const w = watched(({ account: _, ...rest }) => rest);
  assert.match((await on("asked", { fetch: w.fetch })).text, words("the server didn't say whose account that is"));
  assert.deepEqual(traces("asked"), was);
  assert.deepEqual(w.asked, IN_AND_OUT);
  // What it says is fit for a terminal.
  const odd = await on("asked", { mine: "no", fetch: watched((t) => ({ ...t, account: "a\u001b[2Jb\u202e\n@example.com" })).fetch });
  assert.match(odd.text, words("You signed in as a[2Jb@example.com. This"));
});

test("another account than before is refused, when sync was on and when it was off; the first one goes on", async () => {
  await cli("couch", ["init"]);
  const id = await remember("couch", "The spare oar is behind the boathouse.");
  assert.equal((await on("couch")).code, 0);
  const partner = new Browser(r.origin);
  for (const lose of [async () => forgetSignIn(dirOf("couch")), async () => void (await cli("couch", ["sync", "--off"]))]) {
    await lose();
    const was = traces("couch");
    const w = watched();
    const said = await on("couch", { as: partner, fetch: w.fetch });
    assert.notEqual(said.code, 0);
    assert.match(said.text, words(`This memory was first used with another account, and going on would put it into ${OTHER}'s. Sign in with the account this memory was first used with (${EMAIL.replace(/^(.)[^@]*/, "$1…")}): sign out of ${OTHER} in your browser first`));
    assert.deepEqual(traces("couch"), was);
    assert.deepEqual(w.asked, IN_AND_OUT);
    const again = await on("couch");
    assert.equal(again.code, 0, again.text);
    assert.match(again.text, words(`You signed in as ${EMAIL}.`));
  }
  assert.equal(holds("couch", id), true);
});

test("the page opens by an address on this computer; the real one is only on the screen", async () => {
  await cli("shared", ["init"]);
  const out: string[] = [];
  let pressed: Promise<unknown> = Promise.resolve();
  let opened = "";
  await run(["sync", "--on", "--server", r.origin, "--dir", dirOf("shared")], {
    io: { out: (l) => out.push(l), err: (l) => out.push(l), prompt: async (q: string) => (q.startsWith("Is that") ? "no" : new URL(r.origin).host) },
    env: {},
    home: join(root, "home"),
    sync: {
      open: (url) => {
        opened = url;
        // It leads there once.
        pressed = fetch(url, { redirect: "manual" }).then(async (first) => {
          assert.equal((await fetch(url, { redirect: "manual" })).status, 410);
          await press(first.headers.get("location")!);
        });
      },
    },
  });
  await pressed;
  assert.match(opened, /^http:\/\/127\.0\.0\.1:\d+\/[\w-]{8}$/);
  const real = out.find((l) => l.startsWith(`${r.origin}/oauth/authorize?`));
  assert.ok(real !== undefined && !out.join("\n").includes(opened));
});

test("the worker ends a sign-in nobody answered in time, with sync off, and leaves one that still waits", async () => {
  const dir = dirOf("shared");
  const u = { signIn: { origin: r.origin, client: "c", access: "a", refresh: "b", until: 0 }, account: { id: "acc_1", email: EMAIL }, code: "4821", until: Date.now() + 60_000 };
  writeUnanswered(dir, u);
  const w = watched();
  const config = { dataDir: dir, snapshots: { daily: false } };
  await runOnce({ config, embedder: null, sync: { fetch: w.fetch } });
  assert.deepEqual([readUnanswered(dir), w.asked], [u, []]);
  // A yes sends nothing to a server this file names: another than ours is agreed to in a terminal.
  const planted = await cli("shared", ["sync", "--yes", "4821"], { fetch: () => assert.fail("nothing may be sent") });
  assert.match(planted.text, words("is not for Counterparts Online"));
  assert.equal(existsSync(signInPath(dir)), false);
  writeUnanswered(dir, { ...u, until: Date.now() - 1 });
  await runOnce({ config, embedder: null, sync: { fetch: w.fetch } });
  assert.deepEqual([readUnanswered(dir), w.asked], [null, ["/oauth/revoke"]]);
});

test("a lost sign-in is said once by itself, and again only after one that worked", async () => {
  await cli("told", ["init"]);
  await on("told");
  const hears = async (): Promise<boolean> => {
    const server = openServer({ dir: dirOf("told"), session: "sess_told", scope: dirOf("told"), timeZone: "UTC" });
    try {
      return words("Sync has stopped: this computer isn't signed in any more.").test(JSON.stringify(await server.call("recall", { question: "where is the oar?" })));
    } finally {
      server.counterpart.close();
    }
  };
  for (let i = 0; i < 2; i += 1) {
    assert.equal(await hears(), false);
    forgetSignIn(dirOf("told"));
    await cli("told", ["sync", "--now"]);
    assert.deepEqual([await hears(), await hears()], [true, false]);
    // Found out again is not news.
    await cli("told", ["sync", "--now"]);
    assert.equal(await hears(), false);
    assert.equal((await on("told")).code, 0);
  }
});

test("this computer's name goes with the sign-in, where the person sees it, and with nothing after", async () => {
  await cli("named", ["init"]);
  const sent: { path: string; body: string }[] = [];
  const spy: FetchLike = (url, init) => {
    sent.push({ path: new URL(url).pathname, body: String(init?.body ?? "") });
    return fetch(url, init);
  };
  assert.equal((await on("named", { fetch: spy })).code, 0);
  assert.equal((JSON.parse(sent.find((x) => x.path === "/oauth/register")!.body) as { client_name: string }).client_name, computerName());
  assert.deepEqual(sent.filter((x) => x.path.startsWith("/sync/") && "name" in (JSON.parse(x.body) as object)), []);
});

test("--port: the browser comes back to the one named, and one in use is said", async () => {
  await cli("far", ["init"]);
  const taken = createServer();
  await new Promise<void>((done) => taken.listen(0, "127.0.0.1", done));
  const port = String((taken.address() as AddressInfo).port);
  const args = ["sync", "--on", "--server", r.origin, "--port", port];
  const answer = new URL(r.origin).host;
  assert.match((await cli("far", args, { answer })).text, words("another program is using that port"));
  await new Promise((done) => taken.close(done));
  const said = await cli("far", args, { answer });
  assert.equal(said.code, 0, said.text);
  assert.ok(decodeURIComponent(said.text).includes(`http://127.0.0.1:${port}/signed-in`));
});

test("another server than ours: named, agreed to by a person in the terminal, and refused with nobody there", async () => {
  await cli("careful", ["init"]);
  const never: FetchLike = () => assert.fail("nothing may be sent");
  const args = ["sync", "--on", "--server", r.origin];
  const nobody = await cli("careful", args, { fetch: never });
  assert.match(nobody.text, words(`to ${r.origin}, which is not Counterparts Online`));
  assert.match(nobody.text, words("a person has to agree to that address"));
  assert.match((await cli("careful", args, { fetch: never, answer: "yes" })).text, words("that wasn't the address"));
  assert.match((await cli("careful", ["sync", "--on", "--server", "http://example.com"], { fetch: never, answer: "example.com" })).text, words("takes an https address"));
});

test("off with no network, and an undo that waited for the account: the memory is back and the command ends well", async () => {
  const id = await remember("mini", "The rope in the shed is too short.");
  await cli("mini", ["sync", "--now"]);
  const server = openServer({ dir: dirOf("mini"), session: "sess_undo", scope: dirOf("mini"), timeZone: "UTC" });
  await server.call("recall", { ids: [id] });
  await server.call("remember", { remove: { id } });
  server.counterpart.close();
  await cli("mini", ["sync", "--now"]);
  const again = openServer({ dir: dirOf("mini"), session: "sess_undo2", scope: dirOf("mini"), timeZone: "UTC" });
  await again.call("recall", { handle: "deleted" });
  await again.call("remember", { remove: { id, undo: true } });
  assert.notEqual(again.counterpart.store.holdState(id), null);
  again.counterpart.close();
  const off = await cli("mini", ["sync", "--off"], { fetch: () => Promise.reject(new Error("no network")) });
  assert.equal(off.code, 0);
  assert.match(off.text, words("is back here"));
  assert.match(off.text, words("your account page still lists this computer"));
  const store = Store.open({ dir: dirOf("mini"), observer: true });
  assert.equal(store.holdState(id), null);
  store.close();
});

test("an erase reaches the account, and its words leave the log", async () => {
  await on("mini");
  const id = await remember("laptop", "The marzipan heron is under the third step.");
  await cli("laptop", ["sync", "--now"]);
  await cli("mini", ["sync", "--now"]);
  assert.equal(holds("mini", id), true);
  const said = await cli("laptop", ["remove", id, "--confirm"], { answer: id });
  assert.equal(said.code, 0, said.text);
  const seen: string[] = [];
  const spy: FetchLike = async (url, init) => {
    const res = await fetch(url, init);
    if (url.endsWith("/sync/read")) seen.push(await res.clone().text());
    return res;
  };
  await cli("laptop", ["sync", "--now"]);
  await cli("mini", ["sync", "--now"], { fetch: spy });
  const store = Store.open({ dir: dirOf("mini"), observer: true });
  assert.equal(store.isErased(id), true);
  store.close();
  // A new computer reads the whole log: the words are in none of it.
  await cli("late", ["init"]);
  await on("late", { fetch: spy });
  assert.ok(seen.join("").includes(id));
  assert.ok(!seen.join("").includes("marzipan"));
  assert.equal(holds("late", id), false);
});

test("the plugin directory's build, as it is installed: signs in, and one round each way", { skip: process.versions["bun"] === undefined ? "that build runs on Bun" : false }, async () => {
  const { bundleDirectoryJs, planBundle, writeBundle } = await import("../../tools/plugin-bundle/build.js");
  const repo = join(import.meta.dirname, "../..");
  const plan = planBundle(repo, "directory");
  const built = join(root, "flavor");
  writeBundle(plan, built);
  // The console's own entry reads a terminal; this one more entry of the same bundle lets a test be the person.
  const { outputs, problems } = bundleDirectoryJs(repo, [...new Set([...plan.bundled!.entries, "src/adapters/cli/index.ts"])]);
  assert.deepEqual(problems, []);
  for (const [f, text] of Object.entries(outputs)) {
    mkdirSync(dirname(join(built, f)), { recursive: true });
    writeFileSync(join(built, f), text);
  }
  const script = join(root, "person.mjs");
  writeFileSync(
    script,
    `const { run } = await import(${JSON.stringify(join(built, "src/adapters/cli/index.js"))});
const io = { out: (l) => console.log(l), err: (l) => console.log(l), prompt: async (q) => (q.startsWith("Is that your account?") ? "yes" : ${JSON.stringify(new URL(r.origin).host)}) };
process.exit(await run(process.argv.slice(2), { io, env: {}, home: ${JSON.stringify(join(root, "home"))}, sync: { open: (url) => console.log("OPEN " + url) } }));`,
  );
  const env = { PATH: process.env["PATH"], HOME: join(root, "home") };
  const person = async (...args: string[]): Promise<{ code: number; text: string }> => {
    const p = spawn(process.execPath, ["--no-install", script, ...args, "--dir", dirOf("plugin")], { env, stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    let pressed: Promise<void> | null = null;
    p.stdout.on("data", (d: Buffer) => {
      text += d.toString();
      const url = /^OPEN (\S+)\n/m.exec(text)?.[1];
      if (url !== undefined) pressed ??= press(url);
    });
    const code = await new Promise<number>((done) => p.once("close", (c) => done(c ?? -1)));
    await pressed;
    return { code, text };
  };
  const there = await remember("laptop", "The sieve hangs behind the pantry door.");
  await cli("laptop", ["sync", "--now"]);
  await person("init");
  const on = await person("sync", "--on", "--server", r.origin);
  assert.equal(on.code, 0, on.text);
  assert.equal(holds("plugin", there), true);

  // Then its worker, as its hook starts it.
  const here = await remember("plugin", "The good scissors are in the sewing tin.");
  const config = join(root, "plugin.json");
  writeFileSync(config, JSON.stringify({ dataDir: dirOf("plugin"), snapshots: { daily: false } }));
  const w = spawn(process.execPath, ["--no-install", join(built, "src/adapters/claude-code/bin/runner.js")], { env: { ...env, COUNTERPARTS_CONFIG: config, COUNTERPARTS_DATA_DIR: dirOf("plugin") }, stdio: "ignore" });
  assert.equal(await new Promise((done) => w.once("exit", done)), 0);
  await cli("laptop", ["sync", "--now"]);
  assert.equal(holds("laptop", here), true);
});
