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
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { Writable } from "node:stream";
import { inflateRawSync } from "node:zlib";

import { CLOUD_PLUGIN_DIR, pluginAllowlist } from "../src/cloud-plugin.js";
import { HOOKS_KEYS_MAX, HOOKS_KEY_SHAPE } from "../src/hooks-keys.js";
import { hooksEnv } from "../src/main.js";
import { crc32 } from "../src/zip.js";
import type { AppOptions } from "../src/app.js";
import { freePort, listen, rpc, tempRoot } from "./helpers.js";
import { bearer, connect, csrfOf, rig } from "./oauth-rig.js";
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

/** What a stand-in door saw of one request: everything that left the sandbox. */
interface Seen {
  method: string;
  url: string;
  headers: string;
  body: string;
}

/**
 * A stand-in door that records every request whole and answers as the door does: a wake (version header, an id,
 * the hook's output) or an ack. `wakeText` sets the wake's words (to size an answer); `status` refuses all.
 */
async function standIn(opts: { wakeText?: string; status?: number } = {}): Promise<{ base: string; seen: Seen[]; id: string }> {
  const seen: Seen[] = [];
  const id = "0123456789abcdef0123456789abcdef";
  const server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (c: string) => (body += c));
    req.on("end", () => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", headers: JSON.stringify(req.rawHeaders), body });
      if (opts.status !== undefined) {
        res.writeHead(opts.status, { "Counterparts-Hooks-Version": "1", "Counterparts-Hooks-Error": "failed" });
        res.end("no\n");
        return;
      }
      if (req.url === "/hooks/wake") {
        res.writeHead(200, { "Content-Type": "application/json", "Counterparts-Hooks-Version": "1", "Counterparts-Wake-Id": id });
        res.end(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: opts.wakeText ?? "Counterparts session STANDIN: the wake." } })}\n`);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json", "Counterparts-Hooks-Version": "1" });
      res.end('{"v":1,"committed":true}\n');
    });
  });
  const l = await listen(server);
  closers.push(l.close);
  return { base: l.base, seen, id };
}

/** Markers no request may carry: quotes, a backslash and shell syntax, so an escape slip would show too. */
const PROMPT_MARK = `ZQPROMPT-7731 "quoted" \\ $(touch PWNED-P) \`touch PWNED-Q\` it's`;
const REPLY_MARK = `ZQREPLY-4410 "said" \\ $(touch PWNED-R)`;
const TRANSCRIPT_MARK = "ZQTRANSCRIPT-9902";

describe("PLG1-F: what the plugin sends, and what it prints", () => {
  test("never the prompt, the last reply or the transcript: each request's address, headers and body are the fixed ones", async () => {
    const door = await standIn();
    const key = `cph_${"k".repeat(43)}`;
    // Every other field the hook is given is a marker too: the transcript's path, the folder, the prompt's id.
    mkdirSync(join(tmp.root, "ZQPATHDIR"), { recursive: true });
    const transcript = join(tmp.root, "ZQPATHDIR", "transcript.jsonl");
    writeFileSync(transcript, `${JSON.stringify({ role: "user", text: TRANSCRIPT_MARK })}\n`);
    const common = { transcript_path: transcript, cwd: join(tmp.root, "ZQCWD-3318"), permission_mode: "default", prompt_id: "ZQPROMPTID-5521" };
    const env = remote(door.base, key);
    // A wake, acknowledged by Stop (which carries the last reply).
    const first = await hook("prompt", { ...prompt("priv-1", PROMPT_MARK), ...common }, env);
    assert.match(contextOf(first.out), /STANDIN/);
    await hook("stop", { ...stop("priv-1"), ...common, last_assistant_message: REPLY_MARK, stop_hook_active: false }, env);
    await hook("prompt", { ...prompt("priv-1", `${PROMPT_MARK} again`), ...common }, env);
    // A wake Stop didn't acknowledge: the next prompt does.
    await hook("prompt", { ...prompt("priv-2", PROMPT_MARK), ...common }, env);
    await hook("prompt", { ...prompt("priv-2", `${PROMPT_MARK} second`), ...common }, env);
    await hook("stop", { ...stop("priv-2"), ...common, last_assistant_message: REPLY_MARK }, env);
    const wake = '{"v":1,"event":"UserPromptSubmit","budgetMs":2500}';
    const ack = `{"v":1,"wake":"${door.id}"}`;
    assert.deepEqual(
      door.seen.map((s) => [s.method, s.url, s.body]),
      [
        ["POST", "/hooks/wake", wake],
        ["POST", "/hooks/wake/ack", ack],
        ["POST", "/hooks/wake", wake],
        ["POST", "/hooks/wake/ack", ack],
      ],
    );
    // And when hosted refuses: the fallback asks nothing more of it.
    const down = await standIn({ status: 503 });
    const fell = await hook("prompt", { ...prompt("priv-3", PROMPT_MARK), ...common }, remote(down.base, key));
    assert.ok(contextOf(fell.out).includes(FALLBACK));
    await hook("stop", { ...stop("priv-3"), ...common, last_assistant_message: REPLY_MARK }, remote(down.base, key));
    assert.deepEqual(down.seen.map((s) => [s.url, s.body]), [["/hooks/wake", wake]]);
    for (const s of [...door.seen, ...down.seen]) {
      for (const mark of ["ZQPROMPT", "ZQREPLY", "ZQTRANSCRIPT", "ZQPATHDIR", "ZQCWD", "ZQPROMPTID", "PWNED", "quoted", "priv-", tmp.root]) {
        assert.ok(!s.url.includes(mark) && !s.headers.includes(mark) && !s.body.includes(mark), `${mark} left in ${s.url}`);
      }
      assert.match(s.headers, new RegExp(`"Bearer ${key}"`));
    }
    // Nothing ran from the prompt's text either.
    const home = join(tmp.root, "home");
    for (const f of ["PWNED-P", "PWNED-Q", "PWNED-R"]) assert.equal(existsSync(join(home, f)) || existsSync(f), false, f);
  });

  test("the plugin's own cap: an answer over 9,500 bytes isn't printed (the fallback line instead) and isn't acknowledged", async () => {
    const key = `cph_${"k".repeat(43)}`;
    const over = await standIn({ wakeText: "x".repeat(9_600) });
    const big = await hook("prompt", prompt("cap-1", "What's on today?"), remote(over.base, key));
    assert.ok(Buffer.byteLength(big.out, "utf8") < 1_000);
    assert.ok(contextOf(big.out).includes(FALLBACK));
    await hook("stop", stop("cap-1"), remote(over.base, key));
    assert.deepEqual(over.seen.map((s) => s.url), ["/hooks/wake"], "nothing acknowledged");
    // At the door's own cap, printed whole.
    const under = await standIn({ wakeText: "y".repeat(8_900) });
    const fits = await hook("prompt", prompt("cap-2", "What's on today?"), remote(under.base, key));
    assert.equal(contextOf(fits.out), "y".repeat(8_900));
  });

  test("a body cut short is no wake: a timeout mid-body (curl exits 28 with a 200), or one ending early, prints the fallback, writes no `woke` and acknowledges nothing", async () => {
    const key = `cph_${"k".repeat(43)}`;
    const whole = `${JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: `Counterparts session STANDIN: ${"z".repeat(400)}` } })}\n`;
    const seen: string[] = [];
    const sockets = new Set<import("node:net").Socket>();
    // "stall": headers and part of the body, then nothing, the socket left open (curl's -m 4 ends it).
    // "short": headers promising the whole body, part of it, then the connection closed.
    let mode: "stall" | "short" = "stall";
    const server = createServer((req, res) => {
      seen.push(req.url ?? "");
      req.resume();
      if (req.url !== "/hooks/wake") {
        res.writeHead(200, { "Content-Type": "application/json", "Counterparts-Hooks-Version": "1" });
        res.end('{"v":1,"committed":true}\n');
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(whole)), "Counterparts-Hooks-Version": "1", "Counterparts-Wake-Id": "0123456789abcdef0123456789abcdef" });
      res.write(whole.slice(0, 200));
      if (mode === "short") setTimeout(() => res.socket?.destroy(), 100);
    });
    server.on("connection", (s) => {
      sockets.add(s);
      s.on("close", () => sockets.delete(s));
    });
    const l = await listen(server);
    closers.push(async () => {
      for (const s of sockets) s.destroy();
      await l.close();
    });
    const home = join(tmp.root, "home");
    const stateDir = join(home, `counterparts-cloud-${String(process.getuid?.() ?? "x")}`);
    for (const m of ["stall", "short"] as const) {
      mode = m;
      const sid = `cut-${m}`;
      const out = await hook("prompt", prompt(sid, "What's on today?"), remote(l.base, key));
      assert.ok(contextOf(out.out).includes(FALLBACK), `${m}: the fallback line, as valid JSON`);
      assert.ok(!out.out.includes("STANDIN"), m);
      assert.notEqual(readFileSync(join(stateDir, `${sid}.state`), "utf8").trim(), "woke", m);
      assert.equal(existsSync(join(stateDir, `${sid}.ack`)), false, m);
      await hook("stop", stop(sid), remote(l.base, key));
    }
    assert.deepEqual(seen, ["/hooks/wake", "/hooks/wake"], "nothing acknowledged");
  });

  test("the wake is the first prompt's, never SessionStart's: the plugin's hooks are UserPromptSubmit and Stop", () => {
    const hooks = JSON.parse(readFileSync(join(CLOUD_PLUGIN_DIR, "hooks", "hooks.json"), "utf8")) as { hooks: Record<string, unknown> };
    assert.deepEqual(Object.keys(hooks.hooks).sort(), ["Stop", "UserPromptSubmit"]);
    const script = readFileSync(SCRIPT, "utf8");
    assert.ok(!/"event":"SessionStart"/.test(script));
  });

  test("its state dir's owner is read from `ls -ldn`, so a shell whose test has no -O still checks it", async () => {
    const script = readFileSync(SCRIPT, "utf8");
    assert.match(script, /ls -ldn "\$STATE_DIR"/);
    // `-O` alone, failing with 2 in a shell without it, never reads as owned.
    assert.match(script, /\[ "\$\?" = 1 \] && exit 0/);
    // And under dash and bash both, the hook still works through its own directory.
    const door = await standIn();
    for (const shell of ["dash", "bash"]) {
      if (spawnSync("sh", ["-c", `command -v ${shell}`]).status !== 0) continue;
      const out = await new Promise<string>((done, fail) => {
        const home = join(tmp.root, `home-${shell}`);
        mkdirSync(home, { recursive: true });
        const child = spawn(shell, [SCRIPT, "prompt"], { env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: home, TMPDIR: home, CLAUDE_PLUGIN_ROOT: CLOUD_PLUGIN_DIR, ...remote(door.base, `cph_${"k".repeat(43)}`) } });
        let s = "";
        child.stdout.on("data", (b: Buffer) => (s += b.toString("utf8")));
        child.on("error", fail);
        child.on("close", () => done(s));
        feed(child.stdin, JSON.stringify(prompt(`own-${shell}`, "What's on today?")), fail);
      });
      assert.match(contextOf(out), /STANDIN/, shell);
    }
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

describe("PLG1: the plugin download (its own switch)", () => {
  test("off, even with the hooks door on: no button, and the form is not found", async () => {
    const { p } = await setUp();
    const page = await (await p.browser.go("/account")).text();
    assert.ok(!page.includes('<form method="post" action="/account/hooks-plugin">'));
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

  test("a zip that can't be made and a revoke that fails too: the zip's error is the one that answers, the revoke's is told apart", async () => {
    const errors: unknown[] = [];
    const { r, p } = await setUp({ hooksPluginDownload: true, onError: (_where, _store, err) => errors.push(err) });
    r.app.accounts.hooksKeys.revoke = () => {
      throw new Error("ZQREVOKE the revoke broke");
    };
    writeFileSync(join(tmp.root, "data", "scratch"), "in the way");
    const page = await (await p.browser.go("/account")).text();
    const res = await p.browser.form("/account/hooks-plugin", { csrf: csrfOf(page) });
    assert.notEqual(res.status, 200);
    const said = errors.map((e) => (e instanceof Error ? e.message : String(e)));
    assert.ok(said.some((m) => m.includes("ZQREVOKE")), "the revoke's failure is told");
    assert.ok(said.some((m) => !m.includes("ZQREVOKE")), `the zip's own error is told too: ${JSON.stringify(said)}`);
    assert.ok(!(said.at(-1) ?? "").includes("ZQREVOKE"), "and it is the one that answered");
  });

  test("on: the zip holds the plugin, a new key and this server's address; the key works on the door", async () => {
    const { r, p } = await setUp({ hooksPluginDownload: true });
    const page = await (await p.browser.go("/account")).text();
    assert.ok(page.includes('<form method="post" action="/account/hooks-plugin">'));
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

/**
 * PLG1-Q1 (2026-12-04): the switch as production sets it, from the environment through `main.ts#hooksEnv` into
 * `createApp`, then the account page and its form as a signed-in browser sees them.
 */
describe("PLG1-Q1: the download's switch from the environment (main.ts#hooksEnv)", () => {
  async function fromEnv(env: Record<string, string>): Promise<Rig> {
    const { options, warnings } = hooksEnv(env);
    for (const w of warnings) assert.ok(!w.includes("example.com"), `a warning never echoes a value: ${w}`);
    const r = await rig(tmp.root, options);
    closers.push(r.close);
    return r;
  }
  async function signUp(r: Rig, email: string): Promise<{ personId: string; browser: Browser }> {
    const c = await connect(r, { email, invite: r.app.accounts.createInvite().code });
    return { personId: r.app.accounts.sessionPerson(c.browser.jar.get("cp_session|/")!.v)!, browser: c.browser };
  }
  async function download(browser: Browser): Promise<{ button: boolean; res: Response }> {
    const page = await (await browser.go("/account")).text();
    const res = await browser.form("/account/hooks-plugin", { csrf: csrfOf(page) });
    return { button: page.includes('<form method="post" action="/account/hooks-plugin">'), res };
  }
  const keyIn = async (res: Response): Promise<string> => unzip(Buffer.from(await res.arrayBuffer())).get("counterparts-cloud/key")!.trim();

  test("on with the door on: the button, a working zip, a NEW key each time, counted against the five; the key opens the wake door and never /mcp", async () => {
    const r = await fromEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" });
    const p = await signUp(r, "everyone@example.com");
    const first = await download(p.browser);
    assert.ok(first.button);
    assert.equal(first.res.status, 200);
    assert.equal(first.res.headers.get("content-type"), "application/zip");
    const key1 = await keyIn(first.res);
    assert.equal(r.app.accounts.hooksKeys.caller(key1)?.personId, p.personId);
    // The wake door opens to it...
    const door = await fetch(`${r.origin}/hooks/wake`, { method: "POST", headers: { ...bearer(key1), "content-type": "application/json" }, body: JSON.stringify({ v: 1, event: "UserPromptSubmit", budgetMs: 2500 }) });
    assert.equal(door.status, 200);
    await door.text();
    // ...and /mcp never does.
    assert.equal(await r.app.oauth.authenticate(key1), null);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(key1))).status, 401);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(key1))).status, 401);
    // Each download makes a new key, counted against HOOKS_KEYS_MAX: the one past it is refused and makes none.
    const keys = new Set([key1]);
    for (let i = 1; i < HOOKS_KEYS_MAX; i++) {
      const next = await download(p.browser);
      assert.equal(next.res.status, 200);
      keys.add(await keyIn(next.res));
    }
    assert.equal(keys.size, HOOKS_KEYS_MAX, "every download's key is a new one");
    assert.equal(r.app.accounts.hooksKeys.list(p.personId).length, HOOKS_KEYS_MAX);
    const over = await download(p.browser);
    assert.equal(over.res.status, 409);
    assert.equal(r.app.accounts.hooksKeys.list(p.personId).length, HOOKS_KEYS_MAX);
  });

  test("on with the door off: no button and a 404, no key made, and a warning says why", async () => {
    assert.ok(hooksEnv({ HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" }).warnings.some((w) => w.includes("HOSTED_HOOKS_DOOR=1")));
    const r = await fromEnv({ HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" });
    const p = await signUp(r, "nodoor@example.com");
    const d = await download(p.browser);
    assert.ok(!d.button);
    assert.equal(d.res.status, 404);
    assert.equal(r.app.accounts.hooksKeys.list(p.personId).length, 0);
  });

  test("off (the door on): no button and a 404", async () => {
    assert.deepEqual(hooksEnv({ HOSTED_HOOKS_DOOR: "1" }), { options: { hooksDoor: true }, warnings: [] });
    assert.deepEqual(hooksEnv({}), { options: {}, warnings: [] });
    const r = await fromEnv({ HOSTED_HOOKS_DOOR: "1" });
    const p = await signUp(r, "off@example.com");
    const d = await download(p.browser);
    assert.ok(!d.button);
    assert.equal(d.res.status, 404);
    assert.equal(r.app.accounts.hooksKeys.list(p.personId).length, 0);
  });

  test("an allowlist alone: the account it names (any case) gets the button and the zip; another gets no button, a 404 and no key", async () => {
    const r = await fromEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY: " Owner@Example.COM , not-an-entry" });
    const owner = await signUp(r, "owner@example.com");
    const other = await signUp(r, "other@example.com");
    const mine = await download(owner.browser);
    assert.ok(mine.button);
    assert.equal(mine.res.status, 200);
    assert.equal(r.app.accounts.hooksKeys.caller(await keyIn(mine.res))?.personId, owner.personId);
    const theirs = await download(other.browser);
    assert.ok(!theirs.button);
    assert.equal(theirs.res.status, 404);
    assert.equal(r.app.accounts.hooksKeys.list(other.personId).length, 0, "no key made for someone the list leaves out");
  });

  test("an allowlist beside =1 still limits it; a person id is an entry; a list naming no account offers it to nobody", async () => {
    const r = await fromEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY: "listed@example.com" });
    const listed = await signUp(r, "listed@example.com");
    const other = await signUp(r, "unlisted@example.com");
    assert.equal((await download(listed.browser)).res.status, 200);
    assert.equal((await download(other.browser)).res.status, 404);
    // By person id (the server's own `pluginAllowlist`, as createApp hands it the list).
    const byId = pluginAllowlist([other.personId.toUpperCase()], () => null);
    assert.ok(byId(other.personId));
    assert.ok(!byId(listed.personId));
    // Set but naming no account: nobody, with a warning that never echoes the value.
    for (const raw of ["", " , ", "nobody, also-nobody@"]) {
      const h = hooksEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY: raw }, true);
      assert.ok(h.options.hooksPluginOnly !== undefined, `${JSON.stringify(raw)} is a list`);
      assert.ok(h.warnings.some((w) => w.includes("NOBODY")), JSON.stringify(h.warnings));
      assert.ok(h.warnings.every((w) => !w.includes("also-nobody")));
      assert.ok(!pluginAllowlist(h.options.hooksPluginOnly, () => "anyone@example.com")(listed.personId));
    }
    // The plugin's files missing (an image without them): a warning.
    assert.ok(hooksEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" }, false).warnings.some((w) => w.includes("plugin's files")));
  });
});
