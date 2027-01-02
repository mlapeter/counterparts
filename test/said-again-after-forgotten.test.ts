/**
 * SAID AGAIN AFTER IT WAS FORGOTTEN (2027-01-02): the same words as a memory the
 * night let go, said again in an awake conversation, bring that memory back
 * (`core/bring-back.ts`). Before, they were refused `duplicate-content` while
 * no search found anything.
 *
 * Every memory here is let go by real nights on a moved clock, never by hand,
 * and every save goes through `remember` or `session_end`. Hermetic: one temp
 * dir per test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { CODEX_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { BROUGHT_BACK_EVENT, bringBackForgotten } from "../src/core/bring-back.js";
import { workSince } from "../src/core/coverage/index.js";
import { strength } from "../src/core/physics/index.js";
import { REMOVAL_HOLD_MS } from "../src/core/store/index.js";
import { rowToPhysics } from "../src/core/store/operational.js";

const DAY = 86_400_000;
const SCOPE = "/work/said-again";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NOTE = "The spare key to the boathouse hangs behind the tide chart in the mudroom.";
const TITLE = "Boathouse spare key";
const ASK = "where is the boathouse spare key";

let root: string;
let dir: string;
let clock: number;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-said-again-")));
  dir = join(root, "store");
  clock = Date.parse("2026-10-09T12:00:00Z");
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

type Extra = { host?: string; env?: Record<string, string>; embedder?: ReturnType<typeof openStaticEmbedder>; session?: string };
function server(x: Extra = {}): McpServer {
  const s = openServer({
    dir,
    env: x.env ?? {},
    scope: SCOPE,
    session: x.session ?? A,
    now: () => clock,
    storeNow: () => clock,
    timeZone: "UTC",
    ...(x.host === undefined ? {} : { host: x.host }),
    ...(x.embedder === undefined ? {} : { embedder: x.embedder }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  open.push(s.counterpart);
  return s;
}

type Out = Record<string, unknown>;
const sc = (r: { structuredContent?: Out }): Out => r.structuredContent ?? {};
const say = async (s: McpServer, args: Out): Promise<Out> => sc(await s.call("remember", args));
const row = (s: McpServer, id: string) => s.counterpart.store.row(id)!;
const today = (): string => new Date(clock).toISOString().slice(0, 10);
const events = (s: McpServer, name: string, ref: string) => s.counterpart.store.eventLog({ name, ref });
const holding = (s: McpServer): string[] => s.counterpart.store.list({ type: "memory" }).filter((id) => row(s, id).body === NOTE);

async function night(s: McpServer): Promise<void> {
  await s.counterpart.sessionEnd({ date: today(), at: today() });
  clock += DAY;
}
/** Nights nobody uses it, until the night lets it go. */
async function forgotten(s: McpServer, id: string, max = 400): Promise<void> {
  for (let i = 0; i < max && row(s, id).archived === 0; i++) await night(s);
  expect(row(s, id).archived_reason).toBe("pruned");
}
async function saidAndForgotten(s: McpServer, extra: Out = {}): Promise<string> {
  const id = String((await say(s, { text: NOTE, title: TITLE, ...extra }))["id"]);
  await forgotten(s, id);
  return id;
}
const found = async (s: McpServer): Promise<string> => String(sc(await s.call("recall", { question: ASK, mode: "facts" }))["answer"]);

describe("said again, awake: the forgotten memory is back", () => {
  test("remember: the old id, stored, said plainly; facts, meaning and its title find it", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    const gone = events(s, "memory.pruned", id)[0]!;
    const wentOn = new Date(gone.at).toISOString().slice(0, 10);
    // Something else alive, so a word has rarity to score by.
    await say(s, { text: "The ferry timetable changes on the first Sunday of every month." });
    expect(await found(s)).not.toContain(id);

    const r = await s.call("remember", { text: NOTE });
    const out = sc(r);
    expect(r.isError ?? false).toBe(false);
    expect(out).toMatchObject({ stored: true, reason: "brought-back", id, broughtBack: { letGoOn: wentOn } });
    expect(String((out["broughtBack"] as Out)["note"])).toContain("Known before and let go");

    expect(holding(s)).toEqual([id]);
    expect(await found(s)).toContain(id);
    expect(JSON.stringify(sc(await s.call("recall", { question: ASK, mode: "meaning" })))).toContain(id);
    expect(sc(await s.call("recall", { handle: TITLE }))["reason"]).toBe("expanded");
    // What it was stays: when it was learned, and the day it was let go, beside the day it came back.
    expect(row(s, id).learned_on).toBe("2026-10-09");
    expect(events(s, "memory.pruned", id).map((e) => e.at)).toEqual([gone.at]);
    expect(events(s, BROUGHT_BACK_EVENT, id)).toHaveLength(1);
    // Live now, so the next one is a repeat as ever.
    expect(await say(s, { text: NOTE })).toMatchObject({ stored: false, reason: "duplicate-content" });
  });

  test("session_end: counted as deposited, the same answer on its entry", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    const out = sc(await s.call("session_end", { session: A, memories: [{ content: NOTE, kind: "fact" }] }));
    expect(out).toMatchObject({ deposited: 1, refused: 0 });
    expect((out["outcomes"] as Out[])[0]).toMatchObject({ stored: true, reason: "brought-back", id, broughtBack: {} });
    expect(row(s, id).archived).toBe(0);
  });

  test("as strong as one said for the first time today, and it lasts as long", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    await say(s, { text: NOTE });
    const fresh = String((await say(s, { text: "The heron on the north pond came back with two young ones." }))["id"]);
    const at = (x: string): number => strength(rowToPhysics(row(s, x)), s.counterpart.store.livedDay());
    expect(at(id)).toBeCloseTo(at(fresh), 6);
    await forgotten(s, fresh);
    expect(row(s, id).archived_reason).toBe("pruned");
  });

  test("a stronger claim with the words counts; a weaker one takes nothing", async () => {
    const s = server();
    const id = await saidAndForgotten(s, { salience: 0.3 });
    const was = row(s, id).claimed ?? 0;
    await say(s, { text: NOTE, salience: 0.4 });
    expect(row(s, id).claimed ?? 0).toBeGreaterThan(was);
    const high = row(s, id).claimed;
    await forgotten(s, id);
    await say(s, { text: NOTE, salience: 0.1 });
    expect(row(s, id).claimed).toBe(high);
  });

  test("what came with the words is added: feelings, tags, mark, date, status, open thread, title", async () => {
    const s = server();
    const id = await saidAndForgotten(s, { tags: ["keys"] });
    const on = new Date(clock + 10 * DAY).toISOString().slice(0, 10);
    const out = await say(s, {
      text: NOTE,
      title: "Where the boathouse key is",
      tags: ["boathouse"],
      about: "owner",
      feelings: [{ whose: "owner", emotion: "relieved" }],
      eventDate: on,
      remind: "plain",
      saidBy: "owner",
      unresolved: true,
    });
    expect(out).toMatchObject({ stored: true, id, tags: { stored: true }, feelings: { stored: 1 }, about: { stored: true } });
    const store = s.counterpart.store;
    expect(store.tagsOf(id).map((t) => t.tag)).toEqual(["boathouse", "keys"]);
    expect(store.feelingsFor(id)).toHaveLength(1);
    expect(row(s, id)).toMatchObject({ title: "Where the boathouse key is", about: "owner", event_date: on, said_by: "owner" });
    expect(store.readProse(id).meta).toMatchObject({ unresolved: true, remind: "plain" });
    // The title it had is kept as a version.
    expect(store.versions(id).length).toBeGreaterThan(0);
  });

  test("`updates` at the forgotten memory's own id, same words: the same", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    expect(await say(s, { text: NOTE, updates: id })).toMatchObject({ stored: true, reason: "brought-back", id });
    expect(s.counterpart.store.readProse(id).meta["updates"]).toBeUndefined();
    expect(holding(s)).toEqual([id]);
  });

  test("`updates` at another memory: this one is back, and holds over that one", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    const other = String((await say(s, { text: "The spare key to the boathouse hangs on the nail by the back door." }))["id"]);
    for (const text of ["The ferry timetable changes on the first Sunday of every month.", "The heron on the north pond came back with two young ones."]) await say(s, { text });
    expect(await say(s, { text: NOTE, updates: other, how: "changed" })).toMatchObject({ stored: true, id });
    const answer = await found(s);
    expect(answer).toContain(id);
    expect(String(JSON.stringify(sc(await s.call("recall", { ids: [other] }))))).toContain(id);
    expect(JSON.stringify(sc(await s.call("recall", { ids: [id] })))).toContain(`"standing":"earlier: ${other}"`);
  });

  test("forgotten a second time it goes again, leaves a second record, and comes back again", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    await say(s, { text: NOTE });
    await forgotten(s, id);
    const went = events(s, "memory.pruned", id);
    expect(went).toHaveLength(2);
    expect(new Set(went.map((e) => e.day)).size).toBe(2);
    const second = new Date(went[1]!.at).toISOString().slice(0, 10);
    expect(await say(s, { text: NOTE })).toMatchObject({ stored: true, id, broughtBack: { letGoOn: second } });
    expect(events(s, BROUGHT_BACK_EVENT, id)).toHaveLength(2);
    expect(holding(s)).toEqual([id]);
  });

  test("with meaning search on: a question with none of its words finds it again", async () => {
    const table = openStaticEmbedder({ env: {} });
    const s = server({ embedder: table });
    const id = await saidAndForgotten(s);
    for (const text of ["The ferry timetable changes on the first Sunday of every month.", "The heron on the north pond came back with two young ones."]) await say(s, { text });
    const ask = async (): Promise<Out> => sc(await s.call("recall", { question: "how to unlock a canoe house", mode: "facts" }));
    const before = await ask();
    expect(before["semantic"]).toBe("in-line");
    expect(String(before["answer"])).not.toContain(id);
    expect(await say(s, { text: NOTE })).toMatchObject({ reason: "brought-back", id });
    expect(String((await ask())["answer"])).toContain(id);
  }, 30_000);

  test("deleted after it came back: the words are freed, and the same words make a new memory", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    await say(s, { text: NOTE });
    await s.call("recall", { ids: [id] });
    expect(sc(await s.call("remember", { remove: { id } }))["remove"]).toMatchObject({ ok: true });
    const again = await say(s, { text: NOTE });
    expect(again).toMatchObject({ stored: true, reason: "minted" });
    expect(again["id"]).not.toBe(id);
  });

  test("said again in a later session: that session's words read as written up by itself, not by the first one", async () => {
    const s = server();
    await saidAndForgotten(s);
    const since = clock - 1;
    clock += 1000;
    const scope = (s as unknown as { scope: string }).scope;
    s.counterpart.captureSpans({ session: B, scope, turns: [{ role: "user", text: `Write this down. ${NOTE}` }] });
    const out = sc(await server({ session: B }).call("session_end", { session: B, memories: [{ content: NOTE, kind: "fact" }] }));
    expect((out["outcomes"] as Out[])[0]).toMatchObject({ reason: "brought-back" });
    const work = workSince(s.counterpart.spans, scope, since);
    expect(work.pieces).toBeGreaterThan(0);
    expect(work.writtenUpBy).toBe("memories");
  });

  test("erased after it came back: neither telling of it is left in any file", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    await say(s, { text: NOTE });
    const holdsWords = (): string[] =>
      (readdirSync(dir, { recursive: true, encoding: "utf8" }) as string[])
        .map((f) => join(dir, f))
        .filter((f) => statSync(f).isFile() && !/\.sqlite|\.db|-wal|-shm/u.test(f) && readFileSync(f, "utf8").includes("tide chart"));
    expect(holdsWords().length).toBeGreaterThan(0);
    await s.call("recall", { ids: [id] });
    expect(sc(await s.call("remember", { remove: { id } }))["remove"]).toMatchObject({ ok: true });
    const swept = sweepHeldRemovals(s.counterpart.store, { now: s.counterpart.store.now() + REMOVAL_HOLD_MS + 1 });
    expect(swept.erased.map((e) => e.id)).toEqual([id]);
    expect(row(s, id).body).toBe("");
    expect(holdsWords()).toEqual([]);
  });
});

describe("what it is not for", () => {
  test("a write-up and the night's catch-up: still a repeat, and it stays forgotten", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    const scope = (s as unknown as { scope: string }).scope;
    const up = await s.counterpart.submitSessionEnd({ content: NOTE, kind: "fact" }, { session: A, scope, writeUp: { session: B, happenedOn: null } });
    expect(up.reason).toBe("duplicate-content");
    const run = server({ env: { COUNTERPARTS_NIGHT_RUN: "1" }, session: B });
    expect((await say(run, { text: NOTE }))["stored"]).not.toBe(true);
    expect((await s.counterpart.submitJot({ content: NOTE }, { session: A, scope, night: true })).reason).toBe("duplicate-content");
    expect(row(s, id).archived).toBe(1);
  });

  test("a reader host", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    const reader = server({ host: CODEX_HOST, session: B });
    expect(await say(reader, { text: NOTE })).toMatchObject({ stored: false, reason: "duplicate-content" });
    expect(row(s, id).archived).toBe(1);
  });

  test("an observer", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    const o = openServer({ dir, env: {}, scope: SCOPE, session: B, observer: true, now: () => clock, storeNow: () => clock, timeZone: "UTC", manifestVersion: () => null });
    open.push(o.counterpart);
    expect(await say(o, { text: NOTE })).toMatchObject({ stoodDown: true });
    expect(bringBackForgotten(o.counterpart.store, id, { via: "test" })).toEqual({ ok: false, why: "observer" });
    expect(row(s, id).archived).toBe(1);
  });

  test("one deleted after it was forgotten: the delete's rule, a new memory", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    await s.call("recall", { ids: [id] });
    expect(sc(await s.call("remember", { remove: { id } }))["remove"]).toMatchObject({ ok: true });
    expect(bringBackForgotten(s.counterpart.store, id, { via: "test" })).toEqual({ ok: false, why: "deleted" });
    const again = await say(s, { text: NOTE });
    expect(again).toMatchObject({ stored: true, reason: "minted" });
    expect(again["id"]).not.toBe(id);
    expect(row(s, id).archived).toBe(1);
  });

  test("one a newer memory replaced, forgotten since: the newer holds, a repeat as before", async () => {
    const s = server();
    const id = String((await say(s, { text: NOTE, title: TITLE }))["id"]);
    const newer = String((await say(s, { text: "The boathouse spare key moved to the nail by the back door.", updates: id, how: "changed", salience: 1 }))["id"]);
    await forgotten(s, id);
    expect(row(s, newer).archived).toBe(0);
    expect(await say(s, { text: NOTE })).toMatchObject({ stored: false, reason: "duplicate-content" });
    expect(bringBackForgotten(s.counterpart.store, id, { via: "test" })).toEqual({ ok: false, why: "replaced" });
  });

  test("one archived for any other reason, with nothing standing over it", async () => {
    const s = server();
    const id = String((await say(s, { text: NOTE }))["id"]);
    s.counterpart.store.archive(id, "test");
    expect(bringBackForgotten(s.counterpart.store, id, { via: "test" })).toEqual({ ok: false, why: "not-forgotten" });
    expect(await say(s, { text: NOTE })).toMatchObject({ stored: false, reason: "duplicate-content" });
    expect(row(s, id).archived_reason).toBe("test");
  });

  test("one corrected", async () => {
    const s = server();
    const id = String((await say(s, { text: NOTE, title: TITLE }))["id"]);
    await say(s, { text: "The boathouse spare key hangs on the nail by the back door.", updates: id, how: "corrected" });
    expect(row(s, id).archived_reason).toBe("corrected");
    expect(await say(s, { text: NOTE })).toMatchObject({ stored: false, reason: "duplicate-content" });
    expect(row(s, id).archived).toBe(1);
  });
});

test("opened by id, a forgotten memory says it was let go; a live one says nothing", async () => {
  const s = server();
  const id = await saidAndForgotten(s);
  const opened = async (): Promise<Out> => (sc(await s.call("recall", { ids: [id] }))["memories"] as Out[])[0]!;
  expect(String((await opened())["letGo"])).toMatch(/^let go on 2026-\d\d-\d\d, unused/u);
  expect(String((sc(await s.call("recall", { handle: id }))["memories"] as Out[])[0]!["letGo"])).toContain("let go on");
  await say(s, { text: NOTE });
  expect((await opened())["letGo"]).toBeUndefined();
});

test("the step on its own, as a use on another computer would take it: back, and nothing else of it moved", async () => {
  const s = server();
  const id = await saidAndForgotten(s);
  const was = row(s, id);
  expect(bringBackForgotten(s.counterpart.store, id, { via: "test" })).toMatchObject({ ok: true });
  const now = row(s, id);
  expect(now.archived).toBe(0);
  expect({ uses: now.uses, learned: now.learned_on, body: now.body, revision: now.revision }).toEqual({ uses: was.uses, learned: was.learned_on, body: was.body, revision: was.revision });
  expect(bringBackForgotten(s.counterpart.store, id, { via: "test" })).toEqual({ ok: false, why: "live" });
});
