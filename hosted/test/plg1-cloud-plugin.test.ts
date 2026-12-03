/**
 * PLG1 (2026-12-03): the cloud plugin's hook script (`hosted/plugin/counterparts-cloud/scripts/wake.sh`) against
 * a local hooks door, and the per-person download behind its own switch.
 *
 * The script runs as a hook would: `sh wake.sh prompt|stop` with the hook's JSON on stdin, its plugin root, and
 * a temp TMPDIR and HOME (hermetic: nothing outside the test's temp root is written). The door is a real
 * `createApp` in a temp dir; the "unreachable" host is a closed port, the "captive portal" a local server that
 * answers 200 with HTML. No network beyond 127.0.0.1.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { Writable } from "node:stream";
import { inflateRawSync } from "node:zlib";

import { CLOUD_PLUGIN_DIR } from "../src/cloud-plugin.js";
import { HOOKS_KEY_SHAPE } from "../src/hooks-keys.js";
import { crc32 } from "../src/zip.js";
import type { AppOptions } from "../src/app.js";
import { freePort, listen, tempRoot } from "./helpers.js";
import { connect, csrfOf, rig } from "./oauth-rig.js";
import type { Browser, Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("plg1-plugin");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

const SCRIPT = join(CLOUD_PLUGIN_DIR, "scripts", "wake.sh");
const FALLBACK = "call the Counterparts connector's wake tool once";

interface Person {
  personId: string;
  storeId: string;
  key: string;
  browser: Browser;
}

async function setUp(extra: Partial<AppOptions> = {}): Promise<{ r: Rig; p: Person }> {
  const r = await rig(tmp.root, { hooksDoor: true, ...extra });
  closers.push(r.close);
  const c = await connect(r, { email: "cloud@example.com", invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson(c.browser.jar.get("cp_session|/")!.v)!;
  const made = r.app.accounts.hooksKeys.issue(personId, "test");
  assert.ok(made.ok);
  return { r, p: { personId, storeId: r.app.accounts.person(personId)!.storeId!, key: made.key, browser: c.browser } };
}

/**
 * The hook's JSON on its stdin. Outside a cloud session the script exits before reading it, so the write can
 * fail with EPIPE after the child has gone (Node reports it asynchronously, after the test). That is the script
 * working as meant, not a failure: EPIPE alone is ignored; any other error fails the call.
 */
function feed(stdin: Writable, text: string, fail: (err: Error) => void): void {
  stdin.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code !== "EPIPE") fail(err);
  });
  stdin.end(text);
}

/** The hook, run as Claude Code runs it: async, so the door in this process can answer. */
function hook(mode: "prompt" | "stop", input: Record<string, unknown>, env: Record<string, string>): Promise<{ out: string; code: number | null }> {
  const home = join(tmp.root, "home");
  mkdirSync(home, { recursive: true });
  return new Promise((done, fail) => {
    const child = spawn("sh", [SCRIPT, mode], {
      env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: home, TMPDIR: home, CLAUDE_PLUGIN_ROOT: CLOUD_PLUGIN_DIR, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (b: Buffer) => (out += b.toString("utf8")));
    child.on("error", fail);
    child.on("close", (code) => done({ out, code }));
    feed(child.stdin, JSON.stringify(input), fail);
  });
}

const prompt = (session: string, text: string): Record<string, unknown> => ({ session_id: session, hook_event_name: "UserPromptSubmit", prompt: text });
const stop = (session: string): Record<string, unknown> => ({ session_id: session, hook_event_name: "Stop" });
const remote = (url: string, key: string): Record<string, string> => ({ CLAUDE_CODE_REMOTE: "true", COUNTERPARTS_HOOKS_URL: url, COUNTERPARTS_HOOKS_KEY: key });
const contextOf = (out: string): string => (JSON.parse(out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;

async function wakes(r: Rig, storeId: string): Promise<number> {
  return r.app.tenants.withTenant(storeId, {}, async (_t, server) => server.events("mcp.wake").length);
}

describe("PLG1: the cloud plugin's hook", () => {
  test("only in a cloud session: without CLAUDE_CODE_REMOTE=true it prints nothing and calls nothing", async () => {
    const { r, p } = await setUp();
    for (const env of [{}, { CLAUDE_CODE_REMOTE: "false" }, { CLAUDE_CODE_REMOTE: "1" }] as Record<string, string>[]) {
      const res = await hook("prompt", prompt("s-local", "Hello there, how are you?"), { COUNTERPARTS_HOOKS_URL: r.origin, COUNTERPARTS_HOOKS_KEY: p.key, ...env });
      assert.equal(res.out, "");
      assert.equal(res.code, 0);
    }
    assert.equal(await wakes(r, p.storeId), 0);
  });

  test("the first prompt injects the wake; the Stop hook acknowledges it; later prompts add nothing", async () => {
    const { r, p } = await setUp();
    const first = await hook("prompt", prompt("s1", "Morning! What's on today?"), remote(r.origin, p.key));
    assert.equal(first.code, 0);
    const text = contextOf(first.out);
    assert.match(text, /^Counterparts session [0-9a-f-]{36}/m);
    assert.equal(r.app.accounts.lastWakeOn(p.personId), null, "not marked before the ack");
    await hook("stop", stop("s1"), remote(r.origin, p.key));
    assert.notEqual(r.app.accounts.lastWakeOn(p.personId), null, "the Stop hook acknowledged it");
    const later = await hook("prompt", prompt("s1", "And tomorrow?"), remote(r.origin, p.key));
    assert.equal(later.out, "");
    assert.equal(await wakes(r, p.storeId), 1, "one wake for the session");
  });

  test("a wake the Stop hook didn't acknowledge is acknowledged by the next prompt", async () => {
    const { r, p } = await setUp();
    assert.notEqual((await hook("prompt", prompt("s2", "Tell me about my week."), remote(r.origin, p.key))).out, "");
    assert.equal(r.app.accounts.lastWakeOn(p.personId), null);
    assert.equal((await hook("prompt", prompt("s2", "Thanks, and the garden?"), remote(r.origin, p.key))).out, "");
    assert.notEqual(r.app.accounts.lastWakeOn(p.personId), null);
  });

  test("hosted unreachable: one line asking for the connector, skipped on a short acknowledgement and given on the next real prompt", async () => {
    const closed = `http://127.0.0.1:${String(await freePort())}`;
    const key = `cph_${"a".repeat(43)}`;
    const ok = await hook("prompt", prompt("s3", "ok thanks!"), remote(closed, key));
    assert.equal(ok.out, "", "no line on a short acknowledgement");
    const real = await hook("prompt", prompt("s3", "What did we decide about the trellis?"), remote(closed, key));
    assert.ok(contextOf(real.out).includes(FALLBACK));
    const after = await hook("prompt", prompt("s3", "And the rain barrel?"), remote(closed, key));
    assert.equal(after.out, "", "said once");
    // A first prompt that is substantive gets it at once.
    const direct = await hook("prompt", prompt("s3b", "Can you remind me what I said about the shed?"), remote(closed, key));
    assert.ok(contextOf(direct.out).includes(FALLBACK));
  });

  test("its state: a state dir that is a symlink means doing nothing; a planted state or ack file never reaches the output or the door", async () => {
    const { r, p } = await setUp();
    const home = join(tmp.root, "home");
    mkdirSync(home, { recursive: true });
    const stateDir = join(home, `counterparts-cloud-${String(process.getuid?.() ?? "x")}`);
    // Someone else's directory, linked where the state goes: the hook does nothing, and calls nothing.
    const elsewhere = join(tmp.root, "elsewhere");
    mkdirSync(elsewhere, { recursive: true });
    symlinkSync(elsewhere, stateDir);
    const linked = await hook("prompt", prompt("s7", "What did we plan for Saturday?"), remote(r.origin, p.key));
    assert.equal(linked.out, "");
    assert.equal(await wakes(r, p.storeId), 0);
    assert.deepEqual(readdirSync(elsewhere), [], "nothing written through the link");
    rmSync(stateDir);
    // A state file that isn't one of the fixed tokens is no state: nothing of it is printed.
    const closed = `http://127.0.0.1:${String(await freePort())}`;
    mkdirSync(stateDir, { mode: 0o700 });
    writeFileSync(join(stateDir, "s8.state"), 'owed","injected":"PLANTED\n');
    const planted = await hook("prompt", prompt("s8", "What did we plan for Saturday?"), remote(closed, `cph_${"c".repeat(43)}`));
    assert.ok(!planted.out.includes("PLANTED"));
    assert.ok(contextOf(planted.out).includes(FALLBACK), "valid JSON, the fixed words");
    // An ack file that isn't an id's exact shape is dropped, never sent.
    writeFileSync(join(stateDir, "s9.state"), "woke\n");
    writeFileSync(join(stateDir, "s9.ack"), `${"a".repeat(31)}"\n`);
    const acked = await hook("stop", stop("s9"), remote(r.origin, p.key));
    assert.equal(acked.out, "");
    assert.equal(existsSync(join(stateDir, "s9.ack")), false);
    assert.equal(r.app.accounts.lastWakeOn(p.personId), null);
  });

  test("a revoked key: the fallback line says the key needs remaking; a captive portal's 200 is not a wake", async () => {
    const { r, p } = await setUp();
    r.app.accounts.hooksKeys.revokeAll(p.personId);
    const revoked = await hook("prompt", prompt("s4", "What's on my list?"), remote(r.origin, p.key));
    const said = contextOf(revoked.out);
    assert.ok(said.includes(FALLBACK));
    assert.match(said, /key isn't valid any more/);
    // A portal answering every address with 200 and HTML.
    const portal = createServer((req, res) => {
      req.resume();
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html><body>Sign in to the hotel wifi</body></html>");
    });
    const l = await listen(portal);
    closers.push(l.close);
    const fooled = await hook("prompt", prompt("s5", "What's on my list?"), remote(l.base, `cph_${"b".repeat(43)}`));
    assert.ok(contextOf(fooled.out).includes(FALLBACK));
    assert.ok(!fooled.out.includes("hotel"));
  });
});

/** A zip's entries by name (stored or DEFLATE), CRCs checked (as `own1-readable-download.test.ts`). */
function unzip(buf: Buffer): Map<string, string> {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0);
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    const data = method === 0 ? raw : inflateRawSync(raw);
    assert.equal(crc32(data), crc);
    out.set(name, data.toString("utf8"));
    at += 46 + nameLen + extra + comment;
  }
  return out;
}

describe("PLG1: the plugin download (its own switch, off)", () => {
  test("off, even with the hooks door on: no button, and the form is not found", async () => {
    const { p } = await setUp();
    const page = await (await p.browser.go("/account")).text();
    assert.ok(!page.includes('action="/account/hooks-plugin"'));
    const res = await p.browser.form("/account/hooks-plugin", { csrf: csrfOf(page) });
    assert.equal(res.status, 404);
  });

  test("a zip that can't be made leaves no live key behind", async () => {
    const { r, p } = await setUp({ hooksPluginDownload: true });
    const before = r.app.accounts.hooksKeys.list(p.personId).length;
    // The scratch dir can't be made: a file stands where it goes.
    writeFileSync(join(tmp.root, "data", "scratch"), "in the way");
    const page = await (await p.browser.go("/account")).text();
    const res = await p.browser.form("/account/hooks-plugin", { csrf: csrfOf(page) });
    assert.notEqual(res.status, 200);
    assert.notEqual(res.headers.get("content-type"), "application/zip");
    assert.equal(r.app.accounts.hooksKeys.list(p.personId).length, before, "the key made for it was revoked");
  });

  test("on: the zip holds the plugin, a new key and this server's address; the key works on the door", async () => {
    const { r, p } = await setUp({ hooksPluginDownload: true });
    const page = await (await p.browser.go("/account")).text();
    assert.ok(page.includes('action="/account/hooks-plugin"'));
    const res = await p.browser.form("/account/hooks-plugin", { csrf: csrfOf(page) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/zip");
    assert.equal(res.headers.get("cache-control"), "no-store");
    const files = unzip(Buffer.from(await res.arrayBuffer()));
    for (const f of [".claude-plugin/plugin.json", "hooks/hooks.json", "scripts/wake.sh", "key", "url"]) assert.ok(files.has(`counterparts-cloud/${f}`), f);
    const key = files.get("counterparts-cloud/key")!.trim();
    assert.match(key, HOOKS_KEY_SHAPE);
    assert.equal(files.get("counterparts-cloud/url")!.trim(), r.origin);
    assert.equal(r.app.accounts.hooksKeys.caller(key)?.personId, p.personId);
    assert.ok(r.app.accounts.hooksKeys.list(p.personId).some((k) => k.label === "plugin download"));
    // The zip's own key file is what the hook reads with no key in the environment: unpacked, it wakes.
    const dir = join(tmp.root, "unpacked");
    for (const [name, body] of files) {
      const to = join(dir, name.replace(/^counterparts-cloud\//, ""));
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, body);
    }
    const home = join(tmp.root, "home2");
    mkdirSync(home, { recursive: true });
    const out = await new Promise<string>((done, fail) => {
      const child = spawn("sh", [join(dir, "scripts", "wake.sh"), "prompt"], { env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: home, TMPDIR: home, CLAUDE_PLUGIN_ROOT: dir, CLAUDE_CODE_REMOTE: "true" } });
      let s = "";
      child.stdout.on("data", (b: Buffer) => (s += b.toString("utf8")));
      child.on("error", fail);
      child.on("close", () => done(s));
      feed(child.stdin, JSON.stringify(prompt("s6", "Good morning, what's new?")), fail);
    });
    assert.match(contextOf(out), /^Counterparts session /m);
  });
});
