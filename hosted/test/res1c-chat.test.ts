/**
 * RES1c (2026-12-17): a private chat with a resident, through its real doors (`/resident/<name>/state|turn|close` on a
 * listening app, `main.ts resident <name> chat-link` spawned and in-process) with a scripted model. No network, no key.
 *
 *   - A link works for its resident; a missing, malformed, wrong, rotated or other resident's token, one only in the
 *     query, a page from another origin, an unknown resident, and residents off all get the server's own 404, the
 *     same as an unknown path (and a preflight while off). noindex, no-store. Rate-limited per link.
 *   - Who is speaking reaches the frame (named in its with-line, both holders named) and every message (`[From X]`); a
 *     remember made on that turn lands in the store; the other holder joins the same conversation.
 *   - Memory tools only (and its page): no phone and no work-file tools, even with a phone key and a work folder.
 *   - The conversation closes ("end conversation", or idle on the app's timer with the schedule OFF): its lines are
 *     gone from the page and from every file; what it kept stays.
 *   - Spend: the residents' pot; at the cap a new conversation is refused with words; the page shows one line.
 *   - The token is in no file under the data root, no event, error, email, stderr or console line.
 *   - /login, /mcp and the demo's doors answer the same with the chat doors on.
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { createApp } from "../src/app.js";
import type { App, AppOptions } from "../src/app.js";
import { Accounts } from "../src/accounts.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest, ScriptedStep } from "../src/model.js";
import { RESIDENT_IDLE_CLOSE_MS, potOf, residentCommand, utcMonth } from "../src/residents.js";
import type { ResidentsOptions } from "../src/residents.js";
import { chatTokenHash } from "../src/resident-registry.js";
import { residentWorkRoot, workDirOf } from "../src/resident-files.js";
import { residentOrigins, residentsEnv } from "../src/main.js";
import { MAIN, listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("res1c");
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
  mail: ReturnType<typeof memoryMailer>;
  events: string[];
  errors: string[];
}

const DEC_17 = Date.UTC(2026, 11, 17, 18);

async function rig(o: { residents?: Partial<ResidentsOptions>; model?: ScriptedModel | null; app?: Partial<AppOptions>; data?: string } = {}): Promise<Rig> {
  const clock = { at: DEC_17 };
  const model = o.model ?? new ScriptedModel();
  const mail = memoryMailer();
  const events: string[] = [];
  const errors: string[] = [];
  const app = createApp({
    dataRoot: join(tmp.root, o.data ?? "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: mail,
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    residents: { ...o.residents, model: o.model === null ? null : model },
    onEvent: (name, store, detail) => events.push(`${name} ${store} ${detail ?? ""}`),
    onError: (where, store, err) => errors.push(`${where} ${String(store)} ${err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err)}`),
    ...o.app,
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  return { app, base, model, clock, mail, events, errors };
}

/** A link for `holder`, made the way the CLI makes it; the token taken from the printed URL. */
function link(r: Rig, name: string, holder: string, rotate = false): string {
  const out = residentCommand(r.app.accounts, [name, "chat-link", holder, ...(rotate ? ["--rotate"] : [])], r.clock.at);
  assert.equal(out.ok, true, out.text);
  const m = new RegExp(`https://counterparts\\.ai/r/${name}/#k=([A-Za-z0-9_-]{43})$`).exec(out.text);
  assert.ok(m !== null, out.text);
  return m[1]!;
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
    /* not JSON: the server's own 404 is text */
  }
  return { status: res.status, text, body: parsed, headers: res.headers };
}

/** The parts of an answer a page could tell apart. */
const seen = (a: Answer): string => JSON.stringify({ status: a.status, text: a.text, type: a.headers.get("content-type"), cors: a.headers.get("access-control-allow-origin") });

const systemText = (req: ModelRequest): string => req.system.map((s) => s.text).join("\n");
const lastUser = (req: ModelRequest): string => {
  const m = [...req.messages].reverse().find((x) => x.role === "user" && typeof x.content === "string");
  return typeof m?.content === "string" ? m.content : "";
};
const closeSteps = (chapter: string): ScriptedStep[] => [() => ({ tool: { name: "session_end", input: { memories: [] } } }), () => ({ tool: { name: "chapter", input: { text: chapter } } }), () => ({ text: "Closed." })];

/** Every file under `dir`. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

describe("the private chat's doors (RES1c)", () => {
  test("a link works for its resident; every other way in gets the server's own 404, the same as an unknown path", async () => {
    const r = await rig();
    r.app.residents!.add("reel", { model: "claude-opus-5-5" });
    r.app.residents!.add("wren");
    const k = link(r, "reel", "mike");
    const wren = link(r, "wren", "etienne");

    const ok = await post(r, "/resident/reel/state", { k });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.body["you"], "Mike");
    assert.equal(ok.body["name"], "Reel");
    assert.equal(ok.body["open"], false);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.equal(ok.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(ok.headers.get("access-control-allow-origin"), SITE);
    // The header works as the body does.
    assert.equal((await post(r, "/resident/reel/state", {}, { origin: SITE, "x-counterparts-key": k })).status, 200);

    const unknown = seen(await post(r, "/nope", { k }));
    const unknownHere = seen(await post(r, "/resident/reel/nope", { k }));
    assert.equal(unknownHere, unknown, "an unknown path under /resident/ answers as any unknown path");
    const rotatedFrom = link(r, "reel", "etienne");
    assert.equal((await post(r, "/resident/reel/state", { k: rotatedFrom })).status, 200);
    const fresh = link(r, "reel", "etienne", true);
    assert.equal((await post(r, "/resident/reel/state", { k: fresh })).body["you"], "Étienne");
    const nearMiss = `${k.slice(0, 42)}${k.endsWith("A") ? "B" : "A"}`;
    const cases: [string, Promise<Answer>][] = [
      ["no token", post(r, "/resident/reel/state", {})],
      ["no body", post(r, "/resident/reel/state", null)],
      ["a malformed token", post(r, "/resident/reel/state", { k: "not a token" })],
      ["a wrong token", post(r, "/resident/reel/state", { k: nearMiss })],
      ["a rotated token", post(r, "/resident/reel/state", { k: rotatedFrom })],
      ["another resident's token", post(r, "/resident/reel/state", { k: wren })],
      ["a token for a resident that doesn't exist", post(r, "/resident/ghost/state", { k })],
      ["a token in the query only", post(r, `/resident/reel/state?k=${k}`, {})],
      ["another origin", post(r, "/resident/reel/state", { k }, { origin: "https://elsewhere.example" })],
      ["no origin", post(r, "/resident/reel/state", { k }, {})],
      ["a turn with a wrong token", post(r, "/resident/reel/turn", { k: nearMiss, text: "Hello." })],
      ["a close with no token", post(r, "/resident/reel/close", {})],
    ];
    for (const [what, p] of cases) assert.equal(seen(await p), unknown, what);
    // A GET, even with the token in its header.
    const get = await fetch(`${r.base}/resident/reel/state`, { headers: { origin: SITE, "x-counterparts-key": k } });
    const getNope = await fetch(`${r.base}/nope`, { headers: { origin: SITE } });
    assert.equal(get.status, 404);
    assert.equal(await get.text(), await getNope.text());
    // A preflight from the site, while residents are on: allowed, and says nothing about which resident exists.
    const pre = await fetch(`${r.base}/resident/ghost/turn`, { method: "OPTIONS", headers: { origin: SITE, "access-control-request-method": "POST" } });
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get("access-control-allow-headers") ?? "", /x-counterparts-key/);
    assert.equal(r.model.requests.length, 0, "nothing reached the model");
  });

  test("RESIDENT_ORIGINS: an added localhost origin works with a valid link only; a wildcard, null or unlisted origin is refused", async () => {
    // The env: exact origins only, the site's by default.
    assert.deepEqual(residentOrigins({}), ["https://counterparts.ai"]);
    const warnings: string[] = [];
    assert.deepEqual(residentOrigins({ RESIDENT_ORIGINS: "https://counterparts.ai, http://localhost:3100, *, null, https://x.example/path" }, warnings), ["https://counterparts.ai", "http://localhost:3100"]);
    assert.equal(warnings.length, 1);
    assert.deepEqual(residentOrigins({ RESIDENT_ORIGINS: "*" }), ["https://counterparts.ai"], "nothing good: the site's own");
    assert.deepEqual(residentsEnv({ RESIDENT_ORIGINS: "http://localhost:3100" }).options.chat, { origins: ["http://localhost:3100"] });

    const local = "http://localhost:3100";
    // A wildcard and null handed in directly are dropped too.
    const r = await rig({ residents: { chat: { origins: ["https://counterparts.ai", local, "*", "null"] } } });
    r.app.residents!.add("reel");
    const k = link(r, "reel", "mike");
    const unknown = seen(await post(r, "/nope", { k }));
    const fromLocal = await post(r, "/resident/reel/state", { k }, { origin: local });
    assert.equal(fromLocal.status, 200, fromLocal.text);
    assert.equal(fromLocal.headers.get("access-control-allow-origin"), local);
    assert.equal(seen(await post(r, "/resident/reel/state", {}, { origin: local })), unknown, "the token is still the gate");
    assert.equal(seen(await post(r, "/resident/reel/state", { k: `${k.slice(0, 42)}${k.endsWith("A") ? "B" : "A"}` }, { origin: local })), unknown);
    for (const origin of ["http://localhost:3000", "http://127.0.0.1:3100", "null", "*", "https://evil.example"]) assert.equal(seen(await post(r, "/resident/reel/state", { k }, { origin })), unknown, origin);
    const pre = await fetch(`${r.base}/resident/reel/state`, { method: "OPTIONS", headers: { origin: "null", "access-control-request-method": "POST" } });
    assert.equal(pre.status, 404, "no preflight for null");
    // The default (nothing configured): the site's own only.
    const plain = await rig({ data: "plain" });
    plain.app.residents!.add("reel");
    const k2 = link(plain, "reel", "mike");
    assert.equal((await post(plain, "/resident/reel/state", { k: k2 })).status, 200);
    assert.equal((await post(plain, "/resident/reel/state", { k: k2 }, { origin: local })).status, 404);
  });

  test("everything is off without the residents' key: a good link and a preflight answer as an unknown path", async () => {
    const r = await rig({ model: null });
    r.app.residents!.add("reel");
    const k = link(r, "reel", "mike");
    const unknown = seen(await post(r, "/nope", { k }));
    assert.equal(seen(await post(r, "/resident/reel/state", { k })), unknown);
    assert.equal(seen(await post(r, "/resident/reel/turn", { k, text: "Hello." })), unknown);
    const pre = await fetch(`${r.base}/resident/reel/turn`, { method: "OPTIONS", headers: { origin: SITE, "access-control-request-method": "POST" } });
    const preNope = await fetch(`${r.base}/nope`, { method: "OPTIONS", headers: { origin: SITE, "access-control-request-method": "POST" } });
    assert.equal(pre.status, preNope.status);
    assert.equal(await pre.text(), await preNope.text());
  });

  test("who is speaking reaches the frame and each message; a remember from that turn lands; the other holder joins the same conversation; memory tools only", async () => {
    // A phone key and a work folder: the chat offers neither.
    const r = await rig({ residents: { phone: { origin: "http://127.0.0.1:9", keys: new Map([["reel", "cp_test_phone"]]) } } });
    r.app.residents!.add("reel", { model: "claude-opus-5-5" });
    mkdirSync(workDirOf(residentWorkRoot(join(tmp.root, "data")), "reel"), { recursive: true });
    writeFileSync(join(workDirOf(residentWorkRoot(join(tmp.root, "data")), "reel"), "notes.md"), "a note\n");
    const etienne = link(r, "reel", "etienne");
    const mike = link(r, "reel", "mike");

    let firstAsk: ModelRequest | null = null;
    r.model.push(
      (req) => {
        firstAsk = req;
        return { tool: { name: "remember", input: { text: "Étienne said the Marquee's projector needs a new bulb before Friday.", about: "other" } } };
      },
      () => ({ text: "A new bulb before Friday. I'll keep that." }),
    );
    const t1 = await post(r, "/resident/reel/turn", { k: etienne, text: "Hello Reel. The projector at the Marquee needs a new bulb before Friday." });
    assert.equal(t1.status, 200, t1.text);
    assert.equal(t1.body["reply"], "A new bulb before Friday. I'll keep that.");
    assert.equal(t1.body["turn"], 1);
    const steps = t1.body["steps"] as { tool: string; ok: boolean; summary: string }[];
    assert.deepEqual(
      steps.map((s) => [s.tool, s.ok]),
      [["remember", true]],
    );
    assert.equal(t1.headers.get("x-robots-tag"), "noindex, nofollow");
    const ask = firstAsk as ModelRequest | null;
    assert.ok(ask !== null);
    const system = systemText(ask);
    assert.match(system, /You are Reel, a counterpart/);
    assert.match(system, /This conversation is with Étienne, through a private chat page/);
    assert.match(system, /Mike, your steward/);
    assert.ok(lastUser(ask).startsWith("[From Étienne]\nHello Reel."), lastUser(ask));
    assert.deepEqual(
      ask.tools.map((t) => t.name),
      ["remember", "recall", "delete_memory", "self_page"],
      "memory tools and its page only",
    );
    assert.ok(!/phone|work folder/i.test(system), "no word of hands");
    // The memory is in its own store, and on the panel.
    const memories = t1.body["memories"] as { text: string }[];
    assert.ok(memories.some((m) => m.text.startsWith("Étienne said the Marquee's projector")), JSON.stringify(memories));

    // Mike joins the same conversation: his message says so, and he sees Étienne's lines.
    r.model.push((req) => {
      assert.ok(lastUser(req).startsWith("[From Mike]\n"), lastUser(req));
      assert.match(JSON.stringify(req.messages), /\[From Étienne\]/, "the same conversation");
      return { text: "Hello Mike." };
    });
    const t2 = await post(r, "/resident/reel/turn", { k: mike, text: "I'm here too." });
    assert.equal(t2.status, 200, t2.text);
    assert.equal(t2.body["turn"], 2);
    const s = await post(r, "/resident/reel/state", { k: mike });
    assert.equal(s.body["open"], true);
    assert.deepEqual(
      (s.body["lines"] as { role: string; who: string; text: string }[]).map((l) => [l.role, l.who, l.text]),
      [
        ["user", "Étienne", "Hello Reel. The projector at the Marquee needs a new bulb before Friday."],
        ["assistant", "Reel", "A new bulb before Friday. I'll keep that."],
        ["user", "Mike", "I'm here too."],
        ["assistant", "Reel", "Hello Mike."],
      ],
    );
    assert.deepEqual(
      (s.body["allSteps"] as { tool: string; turn: number }[]).map((x) => [x.tool, x.turn]),
      [["remember", 1]],
    );
    assert.match(String((s.body["spend"] as { line: string }).line), /^\$\d+\.\d{2} of \$20\.00 this month/);
    assert.equal(r.app.accounts.spend.row(potOf("reel"), utcMonth(r.clock.at)).calls, 3, "every call on the residents' pot");
  });

  test("end conversation: the lines go, the close runs, what it kept stays; the chat text is in no file", async () => {
    const r = await rig();
    r.app.residents!.add("reel", { model: "claude-opus-5-5" });
    const k = link(r, "reel", "mike");
    const said = "The violet umbrella stays in the green van until spring";
    r.model.push(() => ({ tool: { name: "remember", input: { text: "Mike keeps a spare key under the third flowerpot.", about: "other" } } }), () => ({ text: "Noted." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: "A spare key is under the third flowerpot." })).status, 200);
    r.model.push(() => ({ text: "Understood." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: said })).status, 200);
    r.model.push(...closeSteps("A short talk with Mike about keys."));
    const closed = await post(r, "/resident/reel/close", { k });
    assert.equal(closed.status, 200, closed.text);
    assert.deepEqual(closed.body, { closed: true, open: false, wroteUp: true });
    const after = await post(r, "/resident/reel/state", { k });
    assert.equal(after.body["open"], false);
    assert.deepEqual(after.body["lines"], []);
    assert.deepEqual(after.body["allSteps"], []);
    assert.ok((after.body["memories"] as { text: string }[]).some((m) => m.text === "Mike keeps a spare key under the third flowerpot."), "what it kept stays");
    assert.equal(r.app.residentChat!.openChats(), 0);
    assert.notEqual(r.app.accounts.residents.get("reel")!.nightOwed, null, "the day was lived: its night is owed");
    // A close with nothing open says so.
    assert.deepEqual((await post(r, "/resident/reel/close", { k })).body, { closed: false, open: false });
    await r.app.close();
    for (const file of filesUnder(tmp.root)) assert.equal(readFileSync(file).includes(Buffer.from(said, "utf8")), false, `the chat's words are in ${file}`);
  });

  test("an idle conversation closes on the app's timer with the schedule off, and its lines go", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const k = link(r, "reel", "etienne");
    r.model.push(() => ({ text: "Hello Étienne." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: "Hello." })).status, 200);
    assert.equal((await r.app.residents!.tick()).off, true, "the schedule is off");
    assert.equal(await r.app.residentChat!.sweep(), 0, "not idle yet");
    assert.equal((await post(r, "/resident/reel/state", { k })).body["open"], true);
    r.clock.at += RESIDENT_IDLE_CLOSE_MS + 1000;
    r.model.push(...closeSteps("A hello from Étienne."));
    assert.equal(await r.app.residentChat!.sweep(), 1);
    const s = await post(r, "/resident/reel/state", { k });
    assert.equal(s.body["open"], false);
    assert.deepEqual(s.body["lines"], []);
    // The next message opens a new conversation.
    r.model.push(() => ({ text: "Back again." }));
    const again = await post(r, "/resident/reel/turn", { k, text: "Me again." });
    assert.equal(again.body["turn"], 1);
  });

  test("a message after an hour idle, with the sweep firing while it is answered: still open with its lines, and End closes it", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const k = link(r, "reel", "mike");
    r.model.push(() => ({ text: "Hello Mike." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: "Hello." })).status, 200);
    // An hour and more goes by with the page open; then a message, and the timer's sweep fires mid-answer.
    r.clock.at += RESIDENT_IDLE_CLOSE_MS + 60_000;
    let swept: Promise<number> | null = null;
    r.model.push(() => {
      swept = r.app.residentChat!.sweep();
      return { text: "Still here." };
    });
    const t2 = await post(r, "/resident/reel/turn", { k, text: "Are you still there?" });
    assert.equal(t2.status, 200, t2.text);
    assert.ok(swept !== null);
    assert.equal(await (swept as Promise<number>), 0, "nothing closed mid-answer");
    const s = await post(r, "/resident/reel/state", { k });
    assert.equal(s.body["open"], true);
    assert.equal(s.body["inFlight"], false);
    assert.deepEqual(
      (s.body["lines"] as { text: string }[]).map((l) => l.text),
      ["Hello.", "Hello Mike.", "Are you still there?", "Still here."],
    );
    r.model.push(...closeSteps("Mike checked in twice."));
    assert.deepEqual((await post(r, "/resident/reel/close", { k })).body, { closed: true, open: false, wroteUp: true });
    assert.equal((await post(r, "/resident/reel/state", { k })).body["open"], false);
  });

  test("a second message while one is being answered is refused and leaves the first turn in flight: the sweep can't drop it", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const mike = link(r, "reel", "mike");
    const etienne = link(r, "reel", "etienne");
    r.model.push(() => ({ text: "Hello Mike." }));
    assert.equal((await post(r, "/resident/reel/turn", { k: mike, text: "Hello." })).status, 200);
    r.clock.at += RESIDENT_IDLE_CLOSE_MS + 60_000;
    // Hold the next model call open until released.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const create = r.model.create.bind(r.model);
    let held = false;
    r.model.create = async (req) => {
      if (!held) {
        held = true;
        await gate;
      }
      return create(req);
    };
    r.model.push(() => ({ text: "Still here." }));
    const first = post(r, "/resident/reel/turn", { k: mike, text: "Are you there?" });
    for (let i = 0; i < 200 && (await post(r, "/resident/reel/state", { k: mike })).body["inFlight"] !== true; i++) await new Promise((d) => setTimeout(d, 5));
    const second = await post(r, "/resident/reel/turn", { k: etienne, text: "Me too." });
    assert.equal(second.status, 409, second.text);
    assert.equal((await post(r, "/resident/reel/state", { k: mike })).body["inFlight"], true, "the refused message didn't clear the first turn's flag");
    assert.equal(await r.app.residentChat!.sweep(), 0, "nothing dropped mid-answer");
    release();
    assert.equal((await first).status, 200);
    const s = await post(r, "/resident/reel/state", { k: mike });
    assert.equal(s.body["open"], true);
    assert.deepEqual(
      (s.body["lines"] as { text: string }[]).map((l) => l.text),
      ["Hello.", "Hello Mike.", "Are you there?", "Still here."],
    );
  });

  test("an idle close that fails: the page's lines go all the same, and a message waits for its retry", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const k = link(r, "reel", "mike");
    r.model.push(() => ({ text: "Hello Mike." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: "Hello." })).status, 200);
    r.clock.at += RESIDENT_IDLE_CLOSE_MS + 1000;
    const boom = (): never => {
      throw new Error("the model fell over");
    };
    r.model.push(boom, boom);
    assert.equal(await r.app.residentChat!.sweep(), 0, "the close failed (kept for its write-up)");
    const s = await post(r, "/resident/reel/state", { k });
    assert.equal(s.body["open"], false);
    assert.deepEqual(s.body["lines"], [], "no lines while the close waits to be tried again");
    const busy = await post(r, "/resident/reel/turn", { k, text: "Still there?" });
    assert.equal(busy.status, 409);
    assert.match(String(busy.body["reply"]), /^Reel is busy just now/);
    // Its retry, an hour on: written up, and a message opens a new conversation.
    r.clock.at += 61 * 60 * 1000;
    r.model.push(...closeSteps("A hello from Mike."));
    assert.equal(await r.app.residentChat!.sweep(), 1);
    r.model.push(() => ({ text: "Hello again." }));
    assert.equal((await post(r, "/resident/reel/turn", { k, text: "Hello again." })).body["turn"], 1);
  });

  test("a memory it forgets in the chat leaves the panel", async () => {
    const r = await rig();
    r.app.residents!.add("reel");
    const k = link(r, "reel", "etienne");
    r.model.push(() => ({ tool: { name: "remember", input: { text: "Étienne said the café opens at seven.", about: "other" } } }), () => ({ text: "Kept." }));
    const t1 = await post(r, "/resident/reel/turn", { k, text: "The café opens at seven." });
    const id = (t1.body["memories"] as { id: string; text: string }[]).find((m) => m.text === "Étienne said the café opens at seven.")?.id;
    assert.ok(id !== undefined, JSON.stringify(t1.body["memories"]));
    // Looked up first (the engine's guard on a delete), then forgotten.
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [id] } } }), () => ({ tool: { name: "delete_memory", input: { id } } }), () => ({ text: "Forgotten." }));
    const t2 = await post(r, "/resident/reel/turn", { k, text: "Actually, forget that." });
    assert.deepEqual(
      (t2.body["steps"] as { tool: string; ok: boolean }[]).map((x) => [x.tool, x.ok]),
      [
        ["recall", true],
        ["delete_memory", true],
      ],
      JSON.stringify(t2.body["steps"]),
    );
    assert.equal((t2.body["memories"] as { id: string }[]).some((m) => m.id === id), false, "gone from the panel");
    assert.equal(((await post(r, "/resident/reel/state", { k })).body["memories"] as { id: string }[]).some((m) => m.id === id), false);
  });

  test("spend: at the cap a new conversation is refused with words; the per-link limit; empty and long messages", async () => {
    const r = await rig({ residents: { chat: { turnsPerHour: 3 } } });
    r.app.residents!.add("reel", { capCents: 0 });
    const k = link(r, "reel", "mike");
    const resting = await post(r, "/resident/reel/turn", { k, text: "Hello." });
    assert.equal(resting.status, 503);
    assert.equal(resting.body["error"], "resting");
    assert.match(String(resting.body["reply"]), /^Reel has used this month's budget and rests until 1 January 2027\.$/);
    assert.equal((await post(r, "/resident/reel/state", { k })).body["pace"], "resting");
    assert.equal(r.model.requests.length, 0);
    r.app.accounts.residents.set("reel", { capCents: 2000 });
    assert.equal((await post(r, "/resident/reel/turn", { k, text: "   " })).status, 400);
    assert.equal((await post(r, "/resident/reel/turn", { k, text: "x".repeat(40_001) })).body["error"], "too-long");
    const slow = await post(r, "/resident/reel/turn", { k, text: "Hello." });
    assert.equal(slow.status, 429, "the fourth try in the hour");
    assert.equal(slow.body["error"], "slow-down");
    // Another link has its own count.
    const other = link(r, "reel", "etienne");
    r.model.push(() => ({ text: "Hi." }));
    assert.equal((await post(r, "/resident/reel/turn", { k: other, text: "Hello." })).status, 200);
  });

  test("the token is in no file under the data root, no event, error, email, stderr or console line", async () => {
    const said: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    const writeOut = process.stdout.write.bind(process.stdout);
    const consoleWas = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    process.stderr.write = ((chunk: unknown, ...rest: unknown[]) => {
      said.push(String(chunk));
      return (write as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stderr.write;
    process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
      said.push(String(chunk));
      return (writeOut as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write;
    for (const m of ["log", "error", "warn", "info"] as const) console[m] = (...a: unknown[]) => void said.push(a.map(String).join(" "));
    try {
      const r = await rig();
      r.app.residents!.add("reel");
      const k = link(r, "reel", "mike");
      const old = link(r, "reel", "etienne");
      const k2 = link(r, "reel", "etienne", true);
      r.model.push(() => ({ tool: { name: "remember", input: { text: "Mike likes the late show.", about: "other" } } }), () => ({ text: "Noted." }));
      assert.equal((await post(r, "/resident/reel/turn", { k, text: "I like the late show." })).status, 200);
      // A turn whose model call fails (a 500, told to onError), a wrong token, a rotated one, state, a close.
      r.model.push(() => {
        throw new Error("the model fell over");
      });
      assert.equal((await post(r, "/resident/reel/turn", { k: k2, text: "Are you there?" })).status, 500);
      await post(r, "/resident/reel/state", { k: `${k.slice(0, 42)}${k.endsWith("A") ? "B" : "A"}` });
      await post(r, "/resident/reel/state", { k: old });
      await post(r, "/resident/reel/state", {}, { origin: SITE, "x-counterparts-key": k });
      r.model.push(...closeSteps("Mike and the late show."));
      assert.equal((await post(r, "/resident/reel/close", { k })).status, 200);
      assert.ok(r.errors.length > 0, "the failure was told to onError");
      await r.app.close();
      const looked: string[] = [];
      for (const file of filesUnder(tmp.root)) {
        const bytes = readFileSync(file);
        looked.push(file);
        for (const t of [k, old, k2]) assert.equal(bytes.includes(Buffer.from(t, "utf8")), false, `the token is in ${file}`);
      }
      assert.ok(looked.some((f) => f.endsWith("accounts.sqlite")));
      const control = new Accounts({ path: join(tmp.root, "data", "control", "accounts.sqlite") });
      try {
        assert.deepEqual(control.residents.chatLinkByHash(chatTokenHash(k)), { name: "reel", holder: "mike" }, "only its hash is kept");
        assert.equal(control.residents.chatLinkByHash(chatTokenHash(old)), null, "the rotated one is gone");
      } finally {
        control.close();
      }
      const everything = [...r.events, ...r.errors, ...said, ...r.mail.sent.map((m) => JSON.stringify(m))].join("\n");
      for (const t of [k, old, k2]) assert.equal(everything.includes(t), false, "not in an event, error, stderr or stdout line, or email");
    } finally {
      process.stderr.write = write as typeof process.stderr.write;
      process.stdout.write = writeOut as typeof process.stdout.write;
      Object.assign(console, consoleWas);
    }
  });

  test("/login, /mcp and the demo's doors answer the same with the chat doors on", async () => {
    const demo = { model: new ScriptedModel(), minSolveMs: 0, safetyModel: null };
    const plain = await rig({ app: { residents: undefined, demo }, data: "plain" });
    const withChat = await rig({ app: { demo }, data: "with-chat" });
    withChat.app.residents!.add("reel");
    link(withChat, "reel", "mike");
    const look = async (r: Rig): Promise<string[]> => {
      const login = await fetch(`${r.base}/login`, { headers: { accept: "text/html" } });
      const mcp = await fetch(`${r.base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
      const demoState = await fetch(`${r.base}/demo/state`, { headers: { origin: SITE } });
      // Per-request randomness (a CSP nonce, a form's token) and the port aside.
      const mask = (t: string): string => t.replace(/nonce-[A-Za-z0-9+/=]+|nonce="[^"]*"|value="[^"]*"|127\.0\.0\.1:\d+|[A-Za-z0-9_-]{32,}/g, "~");
      return [String(login.status), mask(await login.text()), String(mcp.status), mask(await mcp.text()), String(demoState.status), await demoState.text()];
    };
    // Unsigned, /mcp answers 401 on both (the tool list itself is the engine's, untouched by this change).
    assert.equal((await look(plain))[2], "401");
    assert.equal(plain.app.residentChat, null);
    assert.deepEqual(await look(withChat), await look(plain));
  });
});

describe("main.ts resident <name> chat-link, spawned (RES1c)", () => {
  test("prints a link once; refused again without --rotate; --rotate stops the old one", () => {
    const dataRoot = join(tmp.root, "data");
    const env: Record<string, string> = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: dataRoot, MAIL: "log", BACKUPS: "off", PUBLIC_ORIGIN: "http://127.0.0.1" };
    const run = (...args: string[]): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [...scriptArgs(MAIN), "resident", ...args], { env, encoding: "utf8", timeout: 30_000 });
    assert.equal(run("reel", "add", "--model", "claude-opus-5-5").status, 0);
    const made = run("reel", "chat-link", "mike");
    assert.equal(made.status, 0, String(made.stderr));
    const m = /^reel: a private chat link for Mike\. Shown this once \(only its hash is kept\); send it to Mike alone:\nhttps:\/\/counterparts\.ai\/r\/reel\/#k=([A-Za-z0-9_-]{43})\n$/.exec(String(made.stdout));
    assert.ok(m !== null, String(made.stdout));
    const again = run("reel", "chat-link", "mike");
    assert.equal(again.status, 1);
    assert.match(String(again.stderr), /already; it can't be shown again/);
    assert.ok(!String(again.stderr).includes(m[1]!));
    assert.equal(run("reel", "chat-link", "someone").status, 1);
    const rotated = run("reel", "chat-link", "mike", "--rotate");
    assert.equal(rotated.status, 0, String(rotated.stderr));
    assert.match(String(rotated.stdout), /^reel: a NEW private chat link for Mike \(the old one stopped\)/);
    const k2 = /#k=([A-Za-z0-9_-]{43})/.exec(String(rotated.stdout))![1]!;
    assert.match(String(run("reel").stdout), /; chat links: mike/);
    const control = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    try {
      assert.equal(control.residents.chatLinkByHash(chatTokenHash(m[1]!)), null);
      assert.deepEqual(control.residents.chatLinkByHash(chatTokenHash(k2)), { name: "reel", holder: "mike" });
    } finally {
      control.close();
    }
  });
});
