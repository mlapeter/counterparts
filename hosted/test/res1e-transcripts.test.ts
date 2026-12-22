/**
 * RES1e (2026-12-17): residents keep transcripts, once they agree. Through the real doors (`/resident/<name>/turn|
 * state|close|past` on a listening app), `main.ts resident` spawned beside it, and a restart on the same data root,
 * with a scripted model. No network, no key.
 *
 *   - Switch OFF is today's behaviour exactly: the same frame and tools, nothing in a diary, the words in no file.
 *   - Switch flipped ON mid-conversation (the CLI, no restart): only the lines said after it are kept (Reel's
 *     condition: no backfill); the frame and the with-line say so at the next message; recall gains its diary's mode.
 *   - A restart with an open kept conversation: it comes back with its lines, a message goes on from them, End writes
 *     it up once, nothing kept twice. Restart then the idle sweep: one chapter.
 *   - The resident's recall `transcripts` mode finds a line from an earlier conversation (not the one it is in).
 *   - Forget (the CLI, and the resident's own tool): out of search and the page at once, undone inside the day,
 *     erased after it (words in no diary file).
 *   - A repeated line ("Yes.") is kept every time: twice in one conversation, in two, and after a forget.
 *   - A wrong, missing or other resident's link reads no past conversation: the server's own 404.
 *   - Every host's tool list and the demo's are the same bytes (TRY8's shas), with a resident keeping transcripts.
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { toolDefinitions } from "../../src/adapters/mcp/tools.js";
import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_OFFER_SAVE_TOOL, DEMO_TOOLS } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest, ScriptedStep } from "../src/model.js";
import { RESIDENT_IDLE_CLOSE_MS, RESIDENT_TOOLS, residentCommand, residentFrame } from "../src/residents.js";
import { DIARY_TABLE, RESIDENT_FORGET_HOLD_MS, RESIDENT_KEPT_FRAME, RESIDENT_KEPT_WITH, diaryDir, diaryRecallTool } from "../src/resident-transcripts.js";
import { engineTools } from "../src/turn.js";
import { MAIN, freePort, listen, pressLink, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";
const DEC_17 = Date.UTC(2026, 11, 17, 18);

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("res1e");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
  clock: { at: number };
  dataRoot: string;
  close: () => Promise<void>;
  mail: ReturnType<typeof memoryMailer>;
}

async function rig(o: { data?: string; at?: number; admin?: string } = {}): Promise<Rig> {
  const clock = { at: o.at ?? DEC_17 };
  const model = new ScriptedModel();
  const mail = memoryMailer();
  const dataRoot = join(tmp.root, o.data ?? "data");
  // With an admin: the app's own origin (a sign-in link must reach it) and the demo on, so its admin page is served.
  const port = o.admin === undefined ? null : await freePort();
  const app = createApp({
    dataRoot,
    publicOrigin: port === null ? "http://127.0.0.1:1" : `http://127.0.0.1:${String(port)}`,
    mailer: mail,
    ...(o.admin === undefined ? {} : { adminAccounts: [o.admin], demo: { model: new ScriptedModel(), minSolveMs: 0, safetyModel: null } }),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    residents: { model },
  });
  await app.start();
  let base: string;
  let unlisten: () => Promise<void>;
  if (port === null) ({ base, close: unlisten } = await listen(app.server));
  else {
    await new Promise<void>((done) => app.server.listen(port, "127.0.0.1", () => done()));
    base = `http://127.0.0.1:${String(port)}`;
    unlisten = () =>
      new Promise<void>((done) => {
        app.server.close(() => done());
        app.server.closeAllConnections?.();
      });
  }
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await unlisten();
    await app.close();
  };
  closers.push(close);
  return { app, base, model, clock, dataRoot, close, mail };
}

/** A browser signed in as `email` by the emailed link, as anyone signs in (TRY-REVIEW's way). */
async function signIn(r: Rig, email: string): Promise<(path: string) => Promise<{ status: number; body: string }>> {
  const jar = new Map<string, string>();
  const go = async (target: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (jar.size > 0) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(new URL(target, r.base), { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    for (const raw of res.headers.getSetCookie()) {
      const first = raw.split(";")[0]!.trim();
      const i = first.indexOf("=");
      if (first.slice(i + 1) === "" || /max-age=0/i.test(raw)) jar.delete(first.slice(0, i));
      else jar.set(first.slice(0, i), first.slice(i + 1));
    }
    return res;
  };
  const { code } = r.app.accounts.createInvite();
  const form = await (await go("/login?next=%2Faccount")).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(form)![1]!;
  await go("/login", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, email, invite: code, tz: "America/Denver", next: "/account" }).toString() });
  assert.equal((await pressLink({ go }, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0])).status, 303);
  return async (path) => {
    const res = await go(path, { headers: { accept: "text/html,application/xhtml+xml" } });
    return { status: res.status, body: await res.text() };
  };
}

function link(r: Rig, name: string, holder: string): string {
  const out = residentCommand(r.app.accounts, [name, "chat-link", holder], r.clock.at);
  assert.equal(out.ok, true, out.text);
  return /#k=([A-Za-z0-9_-]{43})$/.exec(out.text)![1]!;
}

interface Answer {
  status: number;
  text: string;
  body: Record<string, unknown>;
  headers: Headers;
}

async function post(r: Rig, path: string, body: Record<string, unknown> | null, headers: Record<string, string> = { origin: SITE }): Promise<Answer> {
  const res = await fetch(`${r.base}${path}`, { method: "POST", headers: { ...headers, ...(body === null ? {} : { "content-type": "application/json" }) }, ...(body === null ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* the server's own 404 is text */
  }
  return { status: res.status, text, body: parsed, headers: res.headers };
}

const seen = (a: Answer): string => JSON.stringify({ status: a.status, text: a.text, type: a.headers.get("content-type"), cors: a.headers.get("access-control-allow-origin") });

/** `main.ts resident ...`, spawned beside the running app (its own process, the same control database). */
function cli(r: Rig, ...args: string[]): { status: number | null; out: string; err: string } {
  const env: Record<string, string> = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: r.dataRoot, MAIL: "log", BACKUPS: "off", PUBLIC_ORIGIN: "http://127.0.0.1" };
  const run = spawnSync(process.execPath, [...scriptArgs(MAIN), "resident", ...args], { env, encoding: "utf8", timeout: 30_000 });
  return { status: run.status, out: String(run.stdout), err: String(run.stderr) };
}

/**
 * The page read (`state`), as the page loads it: when it carries the notice, the page shows it and acks it on its next
 * call (`told`: the switch's `since`), as the site does; from then this speaker's lines are kept. The first answer.
 */
async function readState(r: Rig, k: string): Promise<Record<string, unknown>> {
  const body = (await post(r, "/resident/reel/state", { k })).body;
  const t = body["transcripts"] as { notice: string | null; since: number | null } | undefined;
  if (t?.notice !== null && t?.notice !== undefined) await post(r, "/resident/reel/state", { k, told: t.since });
  return body;
}

const systemText = (req: ModelRequest): string => req.system.map((s) => s.text).join("\n");
const toolNames = (req: ModelRequest): string[] => (req.tools ?? []).map((t) => t.name);
const closeSteps = (chapter: string): ScriptedStep[] => [() => ({ tool: { name: "session_end", input: { memories: [] } } }), () => ({ tool: { name: "chapter", input: { text: chapter } } }), () => ({ text: "Closed." })];

/** Every file under `dir` (none when it doesn't exist). */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

const inAnyFile = (dir: string, words: string): string[] => filesUnder(dir).filter((f) => readFileSync(f).includes(Buffer.from(words, "utf8")));

function storeOf(r: Rig, name: string): string {
  const row = r.app.accounts.residents.get(name)!;
  return r.app.accounts.person(row.personId)!.storeId!;
}

const diaryOf = (r: Rig, name: string): string => diaryDir(join(r.dataRoot, "tenants"), storeOf(r, name));
const tenantOf = (r: Rig, name: string): string => join(r.dataRoot, "tenants", storeOf(r, name));

/** Every kept text in the resident's store database (its diary table, which Litestream replicates with it), read as the test's own look; null: no such table. */
function keptTexts(r: Rig, name = "reel"): string[] | null {
  const path = join(tenantOf(r, name), "store", DATABASE_FILE);
  if (!existsSync(path)) return null;
  const db = openDb(path);
  try {
    if (db.get<{ one: number }>("SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = ?", DIARY_TABLE) === undefined) return null;
    return db.all<{ text: string }>(`SELECT text FROM ${DIARY_TABLE}`).map((x) => x.text);
  } finally {
    db.close();
  }
}
const kept = (r: Rig, words: string): boolean => (keptTexts(r) ?? []).some((t) => t.includes(words));

/** The chapters (episodes) in the resident's store whose text holds `words`. */
async function chapters(r: Rig, name: string, words: string): Promise<number> {
  return r.app.residents!.read(name, (server) => {
    const store = server.counterpart.store;
    return store
      .list()
      .map((id) => store.row(id)!)
      .filter((row) => row.type === "episode" && row.body.includes(words)).length;
  });
}

/** The text of the tool results the model was handed in its last request. */
function lastToolResults(r: Rig): string {
  const req = r.model.requests.at(-1)!;
  return JSON.stringify(req.messages.at(-1)?.content ?? "");
}

describe("RES1e: the switch", () => {
  test("OFF is today's behaviour exactly: the same frame and tools, no diary, the words in no file after the close", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const k = link(r, "reel", "mike");
    assert.equal(r.app.accounts.residents.get("reel")!.transcripts, "off", "off by default");
    const said = "The lighthouse keeper's cat is called Biscuit.";
    r.model.push(() => ({ text: "Noted, Mike." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: said })).status, 200);
    const req = r.model.requests.at(-1)!;
    assert.ok(systemText(req).includes(residentFrame("reel")), "the frame is today's, word for word");
    assert.ok(systemText(req).includes("Nobody keeps a transcript of what is said here."));
    assert.ok(systemText(req).includes("Nothing of this chat is kept after it closes; what lasts is what you keep."));
    assert.ok(!systemText(req).includes(RESIDENT_KEPT_FRAME));
    assert.deepEqual(req.tools, engineTools(RESIDENT_TOOLS.chat), "the chat's tools, the same bytes");
    assert.deepEqual((await post(r, "/resident/reel/past", { k })).body, { resident: "reel", transcripts: false, conversations: [] });
    assert.deepEqual((await readState(r, k))["transcripts"], { on: false, line: null, notice: null, past: 0, since: null, keptHere: false }, "off: the page keeps its own line");
    r.model.push(...closeSteps("Mike told me about a cat."));
    assert.equal((await post(r, "/resident/reel/close", { k })).body["wroteUp"], true);
    assert.equal(existsSync(diaryOf(r, "reel")), false, "no diary cache");
    assert.equal(keptTexts(r), null, "no diary table in its store");
    assert.deepEqual(r.app.accounts.residents.conversations("reel"), [], "no ledger row");
    await r.close();
    assert.deepEqual(inAnyFile(tmp.root, said), [], "the chat's words are in no file");
  });

  test("flipped ON mid-conversation by the CLI (no restart): only the later lines are kept; the frame, with-line and tools change at the next message", async () => {
    // The CLI stamps the switch with the real clock: the app's starts there too.
    const r = await rig({ at: Date.now() });
    r.app.residents!.add("reel");
    const k = link(r, "reel", "mike");
    const before = "Before the switch: the boat is blue.";
    const after = "After the switch: the boat is green now.";
    r.model.push(() => ({ text: "Blue, noted." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: before })).status, 200);
    const on = cli(r, "reel", "transcripts", "on");
    assert.equal(on.status, 0, on.err);
    assert.match(on.out, /; transcripts on[ ;].*\ntranscripts on from now: lines said from now on are kept \(none from before\)/);
    assert.equal(r.app.accounts.residents.toldOfTranscripts("reel", "Mike"), false, "nobody told yet");
    r.clock.at = Date.now();
    // The page reads its state: the top line says so, and Mike is told once.
    const st = (await readState(r, k))["transcripts"] as { on: boolean; line: string; notice: string | null };
    assert.equal(st.on, true);
    assert.equal(st.line, "Private: for Mike and Étienne. This conversation is kept as a transcript Reel can search, and you can ask it to forget any of it.");
    assert.match(st.notice ?? "", /^Reel now keeps a transcript of its private chats: what you write here from now on is saved/);
    assert.equal(((await readState(r, k))["transcripts"] as { notice: string | null }).notice, null, "once");
    r.model.push(() => ({ text: "Green, noted." }));
    const t2 = await post(r, "/resident/reel/turn", { k, text: after });
    assert.equal(t2.status, 200, t2.text);
    const req = r.model.requests.at(-1)!;
    assert.ok(systemText(req).includes(residentFrame("reel", true)) && systemText(req).includes(RESIDENT_KEPT_FRAME), "the frame says it is kept, at the next message");
    assert.ok(systemText(req).includes(RESIDENT_KEPT_WITH), "the with-line too");
    assert.ok(!systemText(req).includes("Nobody keeps a transcript"));
    assert.deepEqual(toolNames(req), ["forget_conversation", ...RESIDENT_TOOLS.chat]);
    const recall = req.tools!.find((t) => t.name === "recall")!;
    assert.deepEqual(recall, diaryRecallTool());
    assert.match(JSON.stringify(recall), /your diary, the words of your past private chats here/);
    // The page's lines are both, as ever; the diary holds the later only.
    assert.ok(!kept(r, before), "no backfill: the earlier line isn't kept");
    assert.ok(!kept(r, "Blue, noted."));
    assert.ok(kept(r, after), "the later line is kept, in the store's database (replicated with it)");
    // Never in a span file (never backed up, and read by the wake, coverage and the worker's retention).
    assert.deepEqual(inAnyFile(join(tenantOf(r, "reel"), "store", "spans"), after), [], "nothing in spans");
    const past = await post(r, "/resident/reel/past", { k });
    const list = past.body["conversations"] as { id: string; lines: number; opener: string; speakers: string[]; open: boolean }[];
    assert.equal(list.length, 1);
    assert.deepEqual({ lines: list[0]!.lines, opener: list[0]!.opener, speakers: list[0]!.speakers, open: list[0]!.open }, { lines: 2, opener: "Mike", speakers: ["Mike"], open: true });
    const one = await post(r, "/resident/reel/past", { k, id: list[0]!.id });
    assert.deepEqual(
      (one.body["conversation"] as { lines: { role: string; who: string; text: string }[] }).lines.map((l) => [l.role, l.who, l.text]),
      [
        ["user", "Mike", after],
        ["assistant", "Reel", "Green, noted."],
      ],
    );
    // Off again: nothing more is kept, what was kept stays.
    assert.equal(cli(r, "reel", "transcripts", "off").status, 0);
    r.model.push(() => ({ text: "Third." }));
    await post(r, "/resident/reel/turn", { k, text: "A third line, while off." });
    assert.ok(!kept(r, "A third line, while off."));
    assert.ok(!systemText(r.model.requests.at(-1)!).includes(RESIDENT_KEPT_FRAME), "off: today's frame again");
    assert.equal(r.app.accounts.residents.conversations("reel")[0]!.lines, 2);
  });

  test("a speaker whose page never showed the notice has nothing kept; their page's ack, and their next line is", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const mike = link(r, "reel", "mike");
    const etienne = link(r, "reel", "etienne");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    await readState(r, mike);
    r.model.push(() => ({ text: "Hi Mike." }));
    await post(r, "/resident/reel/turn", { k: mike, text: "Mike's kept line." });
    // Étienne's page is one that never shows the notice (open from before the deploy): two turns, no ack.
    let since: number | null = null;
    for (const words of ["Étienne, not yet told.", "Étienne, still not told."]) {
      r.model.push(() => ({ text: "Hi Étienne." }));
      const t = await post(r, "/resident/reel/turn", { k: etienne, text: words });
      const block = t.body["transcripts"] as { on: boolean; notice: string | null; since: number };
      assert.equal(block.on, true);
      assert.match(block.notice ?? "", /^Reel now keeps a transcript/, "the notice again: sending it isn't telling");
      since = block.since;
    }
    assert.equal(r.app.accounts.residents.toldOfTranscripts("reel", "Étienne"), false);
    // A stale ack (another `since`) counts for nothing.
    r.model.push(() => ({ text: "Hm." }));
    await post(r, "/resident/reel/turn", { k: etienne, text: "Étienne, a stale ack.", told: (since ?? 0) - 1 });
    // The page showed it: the ack rides the next call, before its line is kept.
    r.model.push(() => ({ text: "Noted." }));
    const t2 = await post(r, "/resident/reel/turn", { k: etienne, text: "Étienne, told now.", told: since });
    assert.equal((t2.body["transcripts"] as { notice: string | null }).notice, null);
    assert.ok(kept(r, "Mike's kept line."));
    for (const never of ["Étienne, not yet told.", "Étienne, still not told.", "Étienne, a stale ack."]) assert.ok(!kept(r, never), `never kept: ${never}`);
    assert.ok(kept(r, "Étienne, told now."));
    assert.deepEqual(r.app.accounts.residents.conversations("reel")[0]!.speakers, ["Mike", "Étienne"]);
  });

  test("a speaker is told once per switch-on (the ledger the page's notice reads)", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const reg = r.app.accounts.residents;
    assert.equal(reg.toldOfTranscripts("reel", "Mike"), false, "off: nothing to tell");
    reg.setTranscripts("reel", "on", r.clock.at);
    assert.equal(reg.toldOfTranscripts("reel", "Mike"), false);
    reg.noteToldOfTranscripts("reel", "Mike", r.clock.at);
    assert.equal(reg.toldOfTranscripts("reel", "Mike"), true);
    assert.equal(reg.toldOfTranscripts("reel", "Étienne"), false, "per speaker");
    r.clock.at += 1000;
    reg.setTranscripts("reel", "off", r.clock.at);
    r.clock.at += 1000;
    reg.setTranscripts("reel", "on", r.clock.at);
    assert.equal(reg.toldOfTranscripts("reel", "Mike"), false, "told again after each off-to-on");
  });
});

describe("RES1e: a restart no longer loses an open conversation", () => {
  test("restart with an open kept conversation: it comes back, a message goes on from it, End writes it up once, nothing kept twice", async () => {
    const r1 = await rig();
    r1.app.residents!.add("reel");
    r1.app.accounts.residents.setTranscripts("reel", "on", r1.clock.at);
    const k = link(r1, "reel", "mike");
    await readState(r1, k);
    const etienne = link(r1, "reel", "etienne");
    await readState(r1, etienne);
    r1.model.push(() => ({ text: "Hello Mike." }));
    await post(r1, "/resident/reel/turn", { k, text: "Hello, it's Mike." });
    r1.model.push(() => ({ text: "Hello Étienne." }));
    await post(r1, "/resident/reel/turn", { k: etienne, text: "Étienne here too." });
    await r1.close();

    const r2 = await rig({ at: DEC_17 + 5 * 60_000 });
    const s = await post(r2, "/resident/reel/state", { k });
    assert.equal(s.body["open"], true, "the conversation came back");
    assert.deepEqual(
      (s.body["lines"] as { who: string; text: string }[]).map((l) => [l.who, l.text]),
      [
        ["Mike", "Hello, it's Mike."],
        ["Reel", "Hello Mike."],
        ["Étienne", "Étienne here too."],
        ["Reel", "Hello Étienne."],
      ],
    );
    r2.model.push(() => ({ text: "Still here after the restart." }));
    const t3 = await post(r2, "/resident/reel/turn", { k, text: "Did the restart lose us?" });
    assert.equal(t3.status, 200, t3.text);
    assert.equal(t3.body["turn"], 3);
    const msgs = JSON.stringify(r2.model.requests.at(-1)!.messages);
    assert.ok(msgs.includes("[From Mike]\\nHello, it's Mike.") && msgs.includes("Hello Étienne."), "its kept lines are the history");
    const id = r2.app.accounts.residents.conversations("reel")[0]!.id;
    assert.equal(r2.app.accounts.residents.conversations("reel").length, 1, "the same conversation, not a new one");
    assert.equal(r2.app.accounts.residents.conversation(id)!.lines, 6);
    const one = await post(r2, "/resident/reel/past", { k, id });
    assert.deepEqual(
      (one.body["conversation"] as { lines: { text: string }[] }).lines.map((l) => l.text),
      ["Hello, it's Mike.", "Hello Mike.", "Étienne here too.", "Hello Étienne.", "Did the restart lose us?", "Still here after the restart."],
      "nothing kept twice",
    );
    r2.model.push(...closeSteps("Mike and Étienne said hello across a restart."));
    assert.deepEqual((await post(r2, "/resident/reel/close", { k })).body, { closed: true, open: false, wroteUp: true });
    assert.equal(await chapters(r2, "reel", "across a restart"), 1, "one chapter");
    assert.notEqual(r2.app.accounts.residents.conversation(id)!.closedAt, null);
    await r2.close();
    // A third start reloads nothing (it was closed).
    const r3 = await rig({ at: DEC_17 + 10 * 60_000 });
    assert.equal((await post(r3, "/resident/reel/state", { k })).body["open"], false);
  });

  test("restart, then an hour idle: the app's sweep closes the reloaded conversation, one chapter", async () => {
    const r1 = await rig();
    r1.app.residents!.add("reel");
    r1.app.accounts.residents.setTranscripts("reel", "on", r1.clock.at);
    const k = link(r1, "reel", "mike");
    await readState(r1, k);
    r1.model.push(() => ({ text: "Hello." }));
    await post(r1, "/resident/reel/turn", { k, text: "The kettle whistles in C." });
    await r1.close();
    const r2 = await rig({ at: DEC_17 + 60_000 });
    assert.equal(r2.app.residentChat!.openChats(), 1);
    r2.clock.at += RESIDENT_IDLE_CLOSE_MS + 1000;
    r2.model.push(...closeSteps("Mike told me the kettle whistles in C, and we left it there."));
    assert.equal(await r2.app.residentChat!.sweep(), 1);
    assert.equal(await chapters(r2, "reel", "the kettle whistles in C"), 1);
    assert.equal((await post(r2, "/resident/reel/state", { k })).body["open"], false);
  });

  test("switch OFF at the restart: the conversation is gone, as today (its kept lines stay in the diary)", async () => {
    const r1 = await rig();
    r1.app.residents!.add("reel");
    r1.app.accounts.residents.setTranscripts("reel", "on", r1.clock.at);
    const k = link(r1, "reel", "mike");
    await readState(r1, k);
    r1.model.push(() => ({ text: "Hello." }));
    await post(r1, "/resident/reel/turn", { k, text: "Kept before the restart." });
    r1.app.accounts.residents.setTranscripts("reel", "off", r1.clock.at);
    await r1.close();
    const r2 = await rig({ at: DEC_17 + 60_000 });
    assert.equal((await post(r2, "/resident/reel/state", { k })).body["open"], false);
    const list = (await post(r2, "/resident/reel/past", { k })).body["conversations"] as { open: boolean }[];
    assert.deepEqual(list.map((c) => c.open), [false], "listed, closed");
  });
});

describe("RES1e: its diary, searched", () => {
  test("recall's transcripts mode finds a line from an earlier conversation, never the one it is in", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    r.model.push(() => ({ text: "A heron, noted." }));
    await post(r, "/resident/reel/turn", { k, text: "A grey heron nests by the old mill." });
    r.model.push(...closeSteps("A heron by the mill."));
    await post(r, "/resident/reel/close", { k });
    const first = r.app.accounts.residents.conversations("reel")[0]!.id;
    r.clock.at += 60 * 60_000;
    // The conversation it is in holds the same words, kept, before it searches.
    r.model.push(() => ({ text: "The heron again." }));
    await post(r, "/resident/reel/turn", { k, text: "The heron is back at the mill today." });
    r.model.push(() => ({ tool: { name: "recall", input: { mode: "transcripts", question: "heron mill" } } }), () => ({ text: "Found it." }));
    const t = await post(r, "/resident/reel/turn", { k, text: "Where did the heron nest, again? heron mill" });
    assert.equal(t.status, 200, t.text);
    const results = lastToolResults(r);
    assert.match(results, /heron/i);
    assert.ok(results.includes(`log:${first}#`), "the earlier conversation's line, with its address");
    const now = r.app.accounts.residents.conversations("reel").find((c) => c.id !== first)!.id;
    assert.ok(kept(r, "The heron is back at the mill today."), "the conversation it is in kept a matching line");
    assert.ok(!results.includes(`log:${now}#`), "not the conversation it is in, matching words and all");
    assert.match(results, /Log text: what was said in past sessions/);
    // The listing and a window read the same diary.
    r.model.push(() => ({ tool: { name: "recall", input: { handle: `log:${first}#0-1` } } }), () => ({ text: "Read it." }));
    await post(r, "/resident/reel/turn", { k, text: "Read me that one." });
    assert.match(lastToolResults(r), /\[From Mike\]\\\\nA grey heron nests by the old mill\./);
  });

  test("a repeated line is kept every time: twice in one conversation, in a second one, and after a forget", async () => {
    // The CLI stamps a forget with the real clock: the app's starts there too.
    const r = await rig({ at: Date.now() });
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    const say = async (text: string, reply: string): Promise<void> => {
      r.model.push(() => ({ text: reply }));
      assert.equal((await post(r, "/resident/reel/turn", { k, text })).status, 200);
    };
    await say("Yes.", "Good.");
    await say("Yes.", "Good.");
    const lines = async (id: string): Promise<string[]> => ((await post(r, "/resident/reel/past", { k, id })).body["conversation"] as { lines: { text: string }[] }).lines.map((l) => l.text);
    const one = r.app.accounts.residents.conversations("reel")[0]!.id;
    assert.deepEqual(await lines(one), ["Yes.", "Good.", "Yes.", "Good."]);
    r.model.push(...closeSteps("Yes twice."));
    await post(r, "/resident/reel/close", { k });
    await say("Yes.", "Good.");
    const two = r.app.accounts.residents.conversations("reel").find((c) => c.id !== one)!.id;
    assert.deepEqual(await lines(two), ["Yes.", "Good."]);
    r.model.push(...closeSteps("Yes again."));
    await post(r, "/resident/reel/close", { k });
    // Forget the first, let its day pass and erase it; the same words in a new conversation are still kept.
    assert.equal(cli(r, "reel", "forget-conversation", one.slice(0, 8)).status, 0);
    // The CLI stamped it with the real clock as it ran (a spawn can take seconds on a slow runner).
    r.clock.at = Math.max(r.clock.at, Date.now()) + RESIDENT_FORGET_HOLD_MS + 1000;
    assert.equal(await r.app.residents!.eraseForgotten(), 1);
    await say("Yes.", "Good.");
    const three = r.app.accounts.residents.conversations("reel").find((c) => c.id !== one && c.id !== two)!.id;
    assert.deepEqual(await lines(three), ["Yes.", "Good."]);
  });
});

describe("RES1e: forget a conversation", () => {
  test("the CLI forgets: out of search and the page at once, undone inside the day, erased after it", async () => {
    // The CLI stamps a forget with the real clock: the app's starts there too.
    const r = await rig({ at: Date.now() });
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    const words = "The spare oars are in the boathouse loft.";
    r.model.push(() => ({ text: "Oars, noted." }));
    await post(r, "/resident/reel/turn", { k, text: words });
    r.model.push(...closeSteps("Oars in the loft."));
    await post(r, "/resident/reel/close", { k });
    const id = r.app.accounts.residents.conversations("reel")[0]!.id;
    const search = async (): Promise<string> => {
      r.model.push(() => ({ tool: { name: "recall", input: { mode: "transcripts", question: "boathouse oars" } } }), () => ({ text: "Looked." }));
      await post(r, "/resident/reel/turn", { k, text: "Where are the oars?" });
      return lastToolResults(r);
    };
    assert.ok((await search()).includes(`log:${id}#`), "found before");
    const listed = async (): Promise<string[]> => ((await post(r, "/resident/reel/past", { k })).body["conversations"] as { id: string }[]).map((c) => c.id);
    assert.ok((await listed()).includes(id));

    const forgot = cli(r, "reel", "forget-conversation", id.slice(0, 8));
    assert.equal(forgot.status, 0, forgot.err);
    assert.match(forgot.out, /forgotten: out of its search and the page now/);
    assert.ok(!(await search()).includes(`log:${id}#`), "out of search at once");
    assert.ok(!(await listed()).includes(id), "off the page at once");
    assert.equal((await post(r, "/resident/reel/past", { k, id })).body["conversation"], null, "and can't be opened");
    assert.equal(cli(r, "reel", "unforget-conversation", id.slice(0, 8)).status, 0, "undone inside the day");
    assert.ok((await search()).includes(`log:${id}#`), "found again");
    assert.ok((await listed()).includes(id));

    assert.equal(cli(r, "reel", "forget-conversation", id).status, 0);
    const stamped = r.app.accounts.residents.conversation(id)!.forgottenAt!;
    r.clock.at = stamped + RESIDENT_FORGET_HOLD_MS - 60_000;
    assert.equal(await r.app.residents!.eraseForgotten(), 0, "not before its day");
    r.clock.at += 120_000;
    assert.equal(await r.app.residents!.eraseForgotten(), 1);
    assert.ok(!kept(r, words), "its rows are gone from the store's database");
    assert.deepEqual(inAnyFile(diaryOf(r, "reel"), words), [], "nor in the search index");
    assert.notEqual(r.app.accounts.residents.conversation(id)!.erasedAt, null);
    // Zeroed in the file, not left in a free page (secure_delete), and folded out of the log by the erase itself: in no file of its tenant folder.
    assert.deepEqual(inAnyFile(tenantOf(r, "reel"), words), [], "its words are in no file of its tenant folder");
    const undo = cli(r, "reel", "unforget-conversation", id.slice(0, 8));
    assert.equal(undo.status, 1);
    assert.match(undo.err, /its day's hold ran out: it was erased/);
    assert.ok(!(await search()).includes(`log:${id}#`));
  });

  test("the resident forgets one when asked (its own tool): hidden at once; `this` keeps nothing more of the one it is in", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "etienne");
    await readState(r, k);
    r.model.push(() => ({ text: "Noted." }));
    await post(r, "/resident/reel/turn", { k, text: "My cousin's address is on the fridge." });
    r.model.push(...closeSteps("A cousin."));
    await post(r, "/resident/reel/close", { k });
    const id = r.app.accounts.residents.conversations("reel")[0]!.id;
    r.model.push(() => ({ tool: { name: "forget_conversation", input: { conversation: id.slice(0, 8) } } }), () => ({ text: "Forgotten." }));
    const t = await post(r, "/resident/reel/turn", { k, text: "Please forget our last conversation." });
    assert.equal(t.status, 200, t.text);
    assert.match(lastToolResults(r), /Done: that conversation \(.{8}\) is out of your diary's search and the page now/);
    const row = r.app.accounts.residents.conversation(id)!;
    assert.deepEqual([row.forgottenBy, row.forgottenAt !== null], ["resident", true]);
    assert.ok(!((await post(r, "/resident/reel/past", { k })).body["conversations"] as { id: string }[]).some((c) => c.id === id));
    // "this": the conversation it is in is forgotten, and nothing more of it is kept.
    const current = r.app.accounts.residents.conversations("reel").find((c) => c.id !== id)!.id;
    r.model.push(() => ({ tool: { name: "forget_conversation", input: { conversation: "this" } } }), () => ({ text: "Done." }));
    await post(r, "/resident/reel/turn", { k, text: "Forget this one too." });
    r.model.push(() => ({ text: "Not kept." }));
    await post(r, "/resident/reel/turn", { k, text: "This line is never kept." });
    assert.ok(!kept(r, "This line is never kept."));
    assert.notEqual(r.app.accounts.residents.conversation(current)!.forgottenAt, null);
  });
});

describe("RES1e: who may read", () => {
  test("the admin page shows no resident's transcript, and its words are in no file outside its diary", async () => {
    const ADMIN = "owner@example.test";
    const r = await rig({ admin: ADMIN });
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    const words = "quillmarsh lanterns over the estuary";
    r.model.push(() => ({ text: "Lanterns, noted: quillmarsh." }));
    await post(r, "/resident/reel/turn", { k, text: words });
    r.model.push(...closeSteps("Mike talked about lanterns over the water, and I listened."));
    await post(r, "/resident/reel/close", { k });
    const look = await signIn(r, ADMIN);
    const person = r.app.accounts.residents.get("reel")!.personId;
    for (const path of ["/admin/demo", `/admin/demo?v=${person}`]) {
      const page = await look(path);
      assert.ok(!page.body.includes("quillmarsh"), `${path} (${String(page.status)}) shows none of it`);
    }
    assert.equal((await look("/admin/demo")).status, 200, "the admin page itself is served");
    const diary = diaryOf(r, "reel");
    const store = join(tenantOf(r, "reel"), "store", DATABASE_FILE);
    await r.close();
    const outside = inAnyFile(tmp.root, "quillmarsh").filter((f) => !f.startsWith(`${diary}/`) && !f.startsWith(store));
    assert.deepEqual(outside, [], "the kept words are in its store's database (and its search cache) only");
  });

  test("a wrong, missing or other resident's link reads no past conversation: the server's own 404", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    r.app.residents!.add("wren");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    const wren = link(r, "wren", "etienne");
    r.model.push(() => ({ text: "Noted." }));
    await post(r, "/resident/reel/turn", { k, text: "A kept line." });
    const id = r.app.accounts.residents.conversations("reel")[0]!.id;
    assert.equal((await post(r, "/resident/reel/past", { k, id })).status, 200);
    const unknown = seen(await post(r, "/nope", { k }));
    const nearMiss = `${k.slice(0, 42)}${k.endsWith("A") ? "B" : "A"}`;
    for (const [what, a] of [
      ["no token", await post(r, "/resident/reel/past", { id })],
      ["a wrong token", await post(r, "/resident/reel/past", { k: nearMiss, id })],
      ["another resident's token", await post(r, "/resident/reel/past", { k: wren, id })],
      ["a token in the query only", await post(r, `/resident/reel/past?k=${k}`, { id })],
      ["another origin", await post(r, "/resident/reel/past", { k, id }, { origin: "https://elsewhere.example" })],
    ] as const) assert.equal(seen(a), unknown, what);
    // Wren's own link lists none of Reel's, and can't open Reel's by id.
    assert.deepEqual((await post(r, "/resident/wren/past", { k: wren })).body["conversations"], []);
    assert.equal((await post(r, "/resident/wren/past", { k: wren, id })).body["conversation"], null);
  });
});

/**
 * THE TOOLS ARE THE SAME BYTES (TRY8's shas, origin/master 7781278c): a resident keeping transcripts changes no host's
 * tool list and not the demo's. Its diary's `recall` is built from a copy (`withDiary`), checked here after it was built.
 */
describe("RES1e: every host's tool list unchanged", () => {
  const sha = (v: unknown): string => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
  test("claude.ai, Claude Code, Desktop, Codex and the demo, with a resident keeping transcripts in this process", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    r.model.push(() => ({ text: "Noted." }));
    await post(r, "/resident/reel/turn", { k, text: "A kept line." });
    assert.ok(toolNames(r.model.requests.at(-1)!).includes("forget_conversation"), "the diary's tools were built");
    assert.equal(sha(toolDefinitions("claude-ai")), "8a56ef0fefd5ecab"); // REVERSALS (12-22, after #1076): remember's one line that what changed since is its own memory; how takes resolved; `updates` says what to settle over, before the write (was 5bc1e9b85f475a5f)
    assert.equal(Buffer.byteLength(JSON.stringify(toolDefinitions("claude-ai"))), 31321); // REVERSALS (12-22, after #1076): +413 B over 30908 (the write line 98, how resolved 110, proposed glossed 124, `updates` on both write tools 84, its feelings line -3)
    assert.equal(sha(toolDefinitions("claude-code")), "0c07b1999b576de4"); // REVERSALS (12-22, after #1076): remember summary, session_end, how takes resolved; `updates` says what to settle over, before the write, proposed glossed (was 08fcd6ebedadb8f5)
    assert.equal(sha(toolDefinitions("claude-desktop")), "120de3eb8989720d"); // REVERSALS (12-22, after #1076): as Claude Code (was 830f734b60e92f8e)
    assert.equal(sha(toolDefinitions("codex")), "0c07b1999b576de4"); // REVERSALS (12-22, after #1076): remember summary, session_end, how takes resolved; `updates` says what to settle over, before the write, proposed glossed (was 08fcd6ebedadb8f5)
    assert.equal(sha([DEMO_OFFER_SAVE_TOOL, ...engineTools(DEMO_TOOLS)]), "25f550eb10ff3258"); // REVERSALS (12-22, after #1076): the same remember words (was a7615868c9a9045d)
    // /mcp's tool list for an account is served from the same definitions: unsigned, it answers 401 as ever.
    const mcp = await fetch(`${r.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    assert.equal(mcp.status, 401);
  });
});

describe("RES1e review round", () => {
  test("H1: an ack that lands while a message is being answered keeps nothing of that message", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    // A page that hasn't shown the notice yet: its since, from a plain read (no ack).
    const since = ((await post(r, "/resident/reel/state", { k })).body["transcripts"] as { since: number }).since;
    // The model call is held open until released (the ScriptedModel answers at once otherwise).
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => (release = done));
    const create = r.model.create.bind(r.model);
    let held = false;
    let entered = false;
    r.model.create = async (req) => {
      if (!held) {
        held = true;
        entered = true;
        await gate;
      }
      return create(req);
    };
    r.model.push(() => ({ text: "Answered late." }));
    const turn = post(r, "/resident/reel/turn", { k, text: "Sent before the ack." });
    for (let i = 0; i < 400 && !entered; i++) await new Promise((d) => setTimeout(d, 5));
    assert.ok(entered, "the message is being answered");
    // Another tab shows the notice and acks it, mid-answer.
    await post(r, "/resident/reel/state", { k, told: since });
    release();
    assert.equal((await turn).status, 200);
    assert.ok(!kept(r, "Sent before the ack."), "nothing of the message in flight");
    r.model.push(() => ({ text: "Kept now." }));
    await post(r, "/resident/reel/turn", { k, text: "Sent after the ack." });
    assert.ok(kept(r, "Sent after the ack."));
  });

  test("H2: a restart during the write-up (its chapter landed) writes one chapter, and the page doesn't bring the ended conversation back", async () => {
    const r1 = await rig();
    r1.app.residents!.add("reel");
    r1.app.accounts.residents.setTranscripts("reel", "on", r1.clock.at);
    const k = link(r1, "reel", "mike");
    await readState(r1, k);
    r1.model.push(() => ({ text: "Hello." }));
    await post(r1, "/resident/reel/turn", { k, text: "The ferry runs at nine on Sundays." });
    const id = r1.app.accounts.residents.conversations("reel")[0]!.id;
    const chapter = "Mike told me the ferry runs at nine on Sundays, and we said goodbye.";
    r1.model.push(() => ({ tool: { name: "session_end", input: { memories: [] } } }), () => ({ tool: { name: "chapter", input: { text: chapter } } }));
    // After the chapter the model stops answering (calls 3 on throw), so the close is still under way when the server
    // restarts: begun and never finished in the ledger, as a deploy mid-write-up leaves it.
    const create = r1.model.create.bind(r1.model);
    let calls = 0;
    const before = r1.model.requests.length;
    r1.model.create = async (req) => {
      calls += 1;
      if (calls >= 3) throw new Error("the server went down");
      return create(req);
    };
    await post(r1, "/resident/reel/close", { k });
    assert.ok(r1.model.requests.length > before);
    assert.notEqual(r1.app.accounts.residents.conversation(id)!.chapterAt, null, "the chapter landed before the restart");
    assert.notEqual(r1.app.accounts.residents.conversation(id)!.closingAt, null);
    await r1.close();

    const r2 = await rig({ at: DEC_17 + 5 * 60_000 });
    const s = await post(r2, "/resident/reel/state", { k });
    assert.equal(s.body["open"], false, "the ended conversation isn't back on the page");
    assert.deepEqual(s.body["lines"], []);
    // The close is finished at the next sweep: told its chapter landed, offered none.
    r2.model.push(() => ({ tool: { name: "session_end", input: { memories: [] } } }), () => ({ text: "Closed." }));
    assert.equal(r2.app.accounts.residents.conversation(id)!.closedAt, null, "not closed before the restart");
    assert.equal(await r2.app.residentChat!.sweep(), 1);
    assert.ok(!JSON.stringify(r2.model.requests.at(-1)!.tools).includes('"chapter"'), "the retry is offered no chapter");
    assert.equal(await chapters(r2, "reel", "the ferry runs at nine"), 1, "one chapter");
    assert.notEqual(r2.app.accounts.residents.conversation(id)!.closedAt, null);
    const third = await rig({ at: DEC_17 + 10 * 60_000, data: "data" });
    assert.equal((await post(third, "/resident/reel/state", { k })).body["open"], false);
  });

  test("H3: switch off with earlier kept conversations: no new line kept, the diary still searchable and forgettable; none left: today's frame and tools", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    r.model.push(() => ({ text: "Otters, noted." }));
    await post(r, "/resident/reel/turn", { k, text: "Two otters live under the boathouse." });
    r.model.push(...closeSteps("Mike told me about two otters under the boathouse."));
    await post(r, "/resident/reel/close", { k });
    const id = r.app.accounts.residents.conversations("reel")[0]!.id;
    r.app.accounts.residents.setTranscripts("reel", "off", r.clock.at);
    r.model.push(() => ({ tool: { name: "recall", input: { mode: "transcripts", question: "otters boathouse" } } }), () => ({ text: "Found them." }));
    await post(r, "/resident/reel/turn", { k, text: "Where do the otters live?" });
    const req = r.model.requests.at(-2)!;
    assert.ok(systemText(req).includes(residentFrame("reel", "earlier")) && !systemText(req).includes(RESIDENT_KEPT_FRAME), "the frame: nothing new kept, the earlier ones in the diary");
    assert.ok(systemText(req).includes("Nothing of this chat is kept after it closes"), "this chat's with-line: not kept");
    assert.deepEqual(toolNames(req), ["forget_conversation", ...RESIDENT_TOOLS.chat]);
    assert.ok(lastToolResults(r).includes(`log:${id}#`), "the earlier conversation is found");
    assert.ok(!kept(r, "Where do the otters live?"), "nothing new kept");
    // It forgets that one when asked: nothing kept is left, so the next message is today's exactly.
    r.model.push(() => ({ tool: { name: "forget_conversation", input: { conversation: id.slice(0, 8) } } }), () => ({ text: "Forgotten." }));
    await post(r, "/resident/reel/turn", { k, text: "Please forget the otters conversation." });
    r.model.push(() => ({ text: "Plain." }));
    await post(r, "/resident/reel/turn", { k, text: "Anything else?" });
    const plain = r.model.requests.at(-1)!;
    assert.ok(systemText(plain).includes(residentFrame("reel")));
    assert.deepEqual(plain.tools, engineTools(RESIDENT_TOOLS.chat), "today's tools, the same bytes");
  });

  test("H6: rows a restore brings back after an erase are fenced off at once and deleted again", async () => {
    const r = await rig({ at: Date.now() });
    r.app.residents!.add("reel");
    r.app.accounts.residents.setTranscripts("reel", "on", r.clock.at);
    const k = link(r, "reel", "mike");
    await readState(r, k);
    r.model.push(() => ({ text: "Noted." }));
    await post(r, "/resident/reel/turn", { k, text: "The lighthouse key hangs by the kettle." });
    r.model.push(...closeSteps("Mike told me where the lighthouse key hangs, by the kettle."));
    await post(r, "/resident/reel/close", { k });
    const id = r.app.accounts.residents.conversations("reel")[0]!.id;
    r.app.residents!.forgetConversation("reel", id.slice(0, 8), "steward");
    r.clock.at += RESIDENT_FORGET_HOLD_MS + 1000;
    assert.equal(await r.app.residents!.eraseForgotten(), 1);
    // A restore of the store from before the erase: its rows are back.
    const db = openDb(join(tenantOf(r, "reel"), "store", DATABASE_FILE));
    try {
      db.run(`INSERT INTO ${DIARY_TABLE} (conversation, pos, role, who, text, at) VALUES (?, 0, 'user', 'Mike', 'The lighthouse key hangs by the kettle.', ?)`, id, r.clock.at);
    } finally {
      db.close();
    }
    r.model.push(() => ({ tool: { name: "recall", input: { mode: "transcripts", question: "lighthouse kettle" } } }), () => ({ text: "Nothing." }));
    await post(r, "/resident/reel/turn", { k, text: "Where is the lighthouse key?" });
    assert.ok(!lastToolResults(r).includes(`log:${id}#`), "fenced off: never answered");
    await r.app.residents!.eraseForgotten();
    assert.ok(!kept(r, "The lighthouse key hangs by the kettle."), "deleted again");
  });

  test("H7: forget, restart, unforget, restart: never back as an open conversation; a line is stamped with its own send time", async () => {
    const r1 = await rig();
    r1.app.residents!.add("reel");
    r1.app.accounts.residents.setTranscripts("reel", "on", r1.clock.at);
    const k = link(r1, "reel", "mike");
    await readState(r1, k);
    r1.model.push(() => {
      // The answer takes a while: the reply is stamped later than the message.
      r1.clock.at += 7000;
      return { text: "Slow reply." };
    });
    await post(r1, "/resident/reel/turn", { k, text: "A message, then a slow reply." });
    const id = r1.app.accounts.residents.conversations("reel")[0]!.id;
    const ats = ((await post(r1, "/resident/reel/past", { k, id })).body["conversation"] as { lines: { at: number }[] }).lines.map((l) => l.at);
    assert.equal(ats[1]! - ats[0]!, 7000, "the message's own time, and the reply's");
    r1.app.residents!.forgetConversation("reel", id.slice(0, 8), "steward");
    await r1.close();
    const r2 = await rig({ at: DEC_17 + 60_000 });
    assert.equal((await post(r2, "/resident/reel/state", { k })).body["open"], false, "forgotten: not reloaded");
    assert.notEqual(r2.app.accounts.residents.conversation(id)!.closedAt, null, "and closed in the ledger");
    assert.equal(r2.app.accounts.residents.undoConversationForgotten(id), true);
    await r2.close();
    const r3 = await rig({ at: DEC_17 + 3 * 24 * 60 * 60_000 });
    assert.equal((await post(r3, "/resident/reel/state", { k })).body["open"], false, "days later, unforgotten: still not open");
    assert.equal(r3.app.residentChat!.openChats(), 0);
  });
});
