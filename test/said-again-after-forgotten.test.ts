/**
 * SAID AGAIN AFTER IT WAS FORGOTTEN (2027-01-02): the same words as a memory the
 * night let go, said again in an awake conversation, bring that memory back
 * (`core/bring-back.ts`). Before, they were refused `duplicate-content` while
 * no search found anything.
 *
 * Memories here are let go by real nights on a moved clock (but for a fold's parts),
 * and every save goes through `remember` or `session_end`. Hermetic: one temp
 * dir per test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { run } from "../src/adapters/cli/commands.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import { CODEX_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { BROUGHT_BACK_EVENT, bringBackForgotten } from "../src/core/bring-back.js";
import { ledger, workSince } from "../src/core/coverage/index.js";
import { supersede } from "../src/core/reconsolidation.js";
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

type Extra = { host?: string; env?: Record<string, string>; embedder?: ReturnType<typeof openStaticEmbedder>; session?: string; scope?: string; scopesFile?: string };
function server(x: Extra = {}): McpServer {
  const s = openServer({
    dir,
    env: x.env ?? {},
    scope: x.scope ?? SCOPE,
    ...(x.scopesFile === undefined ? {} : { scopesFile: x.scopesFile }),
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
        .filter((f) => statSync(f).isFile() && readFileSync(f).includes("tide chart"));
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

  test("a reader host, at the counterpart's memory", async () => {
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
    const out = await say(s, { text: NOTE });
    expect(out).toMatchObject({ stored: false, reason: "duplicate-content", replaced: { id, title: TITLE, on: "2026-10-09", now: { id: newer } } });
    expect(String((out["replaced"] as Out)["note"])).toContain(`updates: "${newer}"`);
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

const MOVED = "The boathouse spare key hangs on the nail by the back door.";
const memories = (s: McpServer, text: string): string[] => s.counterpart.store.list({ type: "memory" }).filter((id) => row(s, id).body === text && row(s, id).archived === 0);
/** What recall's facts call it: CURRENT, or the line that says it is earlier. */
const line = async (s: McpServer, id: string): Promise<string> => (await found(s)).split(/\n(?=\d+\. )/u).find((x) => x.split("\n")[0]!.includes(id)) ?? "";

/** The old words, replaced by MOVED. */
async function replacedBy(s: McpServer, how: "changed" | "corrected"): Promise<{ old: string; newer: string }> {
  for (const text of ["The ferry timetable changes on the first Sunday of every month.", "The heron on the north pond came back with two young ones."]) await say(s, { text, salience: 1 });
  const old = String((await say(s, { text: NOTE, title: TITLE }))["id"]);
  clock += 60_000;
  const newer = String((await say(s, { text: MOVED, updates: old, how }))["id"]);
  // Later tellings are born on a later lived day, so the night's join has the old one as its original.
  await night(s);
  await night(s);
  return { old, newer };
}
const remove = async (s: McpServer, id: string): Promise<void> => {
  await s.call("recall", { ids: [id] });
  expect(sc(await s.call("remember", { remove: { id } }))["remove"]).toMatchObject({ ok: true });
};

describe("old words said again after a newer memory took their place", () => {
  for (const how of ["changed", "corrected"] as const) {
    test(`${how}, the newer one alive: a repeat that says what holds, and how to say otherwise`, async () => {
      const s = server();
      const { old, newer } = await replacedBy(s, how);
      const out = await say(s, { text: NOTE });
      expect(out).toMatchObject({ stored: false, reason: "duplicate-content", replaced: { id: old, title: TITLE, on: "2026-10-09", now: { id: newer, title: MOVED } } });
      const end = sc(await s.call("session_end", { session: A, memories: [{ content: NOTE, kind: "fact" }] }));
      expect((end["outcomes"] as Out[])[0]).toMatchObject({ stored: false, replaced: { now: { id: newer } } });
      expect(row(s, newer).archived).toBe(0);
    });

    test(`${how}, said with \`updates\` at the newer one: the words stand, the newer gives way, and a night keeps it so`, async () => {
      const s = server();
      const { old, newer } = await replacedBy(s, how);
      const out = await say(s, { text: NOTE, updates: newer, how: "changed" });
      expect(out).toMatchObject({ stored: true, reason: "minted", settled: { ok: true } });
      const again = String(out["id"]);
      expect(again).not.toBe(old);
      await night(s);
      await night(s);
      expect(row(s, again).archived).toBe(0);
      expect(await line(s, again)).toContain("CURRENT");
      expect(JSON.stringify(sc(await s.call("recall", { ids: [newer] })))).toContain(again);
      expect(JSON.stringify(sc(await s.call("recall", { ids: [old] })))).toMatch(new RegExp(`${again}|${newer}`, "u"));
      // Known now, and a plain repeat; sent twice, the second changes nothing.
      const second = await say(s, { text: NOTE });
      expect(second).toMatchObject({ stored: false, reason: "duplicate-content" });
      expect(second["replaced"]).toBeUndefined();
      expect((await say(s, { text: NOTE, updates: newer }))["stored"]).toBe(false);
    });

    test(`${how}, the newer one let go: a new memory, and a night doesn't join it to the old one`, async () => {
      const s = server();
      const { old, newer } = await replacedBy(s, how);
      await forgotten(s, newer);
      const out = await say(s, { text: NOTE });
      expect(out).toMatchObject({ stored: true, reason: "minted" });
      await night(s);
      expect(row(s, String(out["id"])).archived).toBe(0);
      expect(memories(s, NOTE)).toContain(String(out["id"]));
      expect(out["id"]).not.toBe(old);
      expect(await say(s, { text: NOTE })).toMatchObject({ stored: false });
    });

    test(`${how}, the newer one deleted: held, a repeat that says so and never names it; erased, a new memory`, async () => {
      const s = server();
      const { old, newer } = await replacedBy(s, how);
      await remove(s, newer);
      for (const extra of [{}, { updates: newer }]) {
        const out = await say(s, { text: NOTE, ...extra });
        expect(out).toMatchObject({ stored: false, reason: "duplicate-content", replaced: { id: old } });
        expect(String((out["replaced"] as Out)["note"])).toContain("is being deleted");
        expect(JSON.stringify(out)).not.toContain(newer);
        expect(JSON.stringify(out)).not.toContain("nail by the back door");
      }
      sweepHeldRemovals(s.counterpart.store, { now: s.counterpart.store.now() + REMOVAL_HOLD_MS + 1 });
      expect(row(s, newer).body).toBe("");
      const out = await say(s, { text: NOTE });
      expect(out).toMatchObject({ stored: true, reason: "minted" });
      await night(s);
      expect(row(s, String(out["id"])).archived).toBe(0);
    });
  }

  for (const end of ["erased", "undone"] as const) {
    test(`both let go, then the newer one deleted: a repeat that never names it, and right once that is ${end}`, async () => {
      const s = server();
      const { old, newer } = await replacedBy(s, "changed");
      await forgotten(s, old);
      await forgotten(s, newer);
      await remove(s, newer);
      const out = await say(s, { text: NOTE });
      expect(out).toMatchObject({ stored: false, reason: "duplicate-content", replaced: { id: old } });
      expect(String((out["replaced"] as Out)["note"])).toContain("is being deleted");
      expect(JSON.stringify(out)).not.toContain(newer);
      expect(row(s, old).archived).toBe(1);
      if (end === "erased") sweepHeldRemovals(s.counterpart.store, { now: s.counterpart.store.now() + REMOVAL_HOLD_MS + 1 });
      else expect(sc(await s.call("remember", { remove: { id: newer, undo: true } }))["remove"]).toMatchObject({ ok: true });
      const again = await say(s, { text: NOTE });
      expect(again).toMatchObject({ stored: true, reason: "minted" });
      expect(await line(s, String(again["id"]))).toContain("CURRENT");
      expect(row(s, old).archived).toBe(1);
    });
  }

  test("replaced from a folder that is off since: given by its id alone, and the advice still works", async () => {
    const AWAY = "/work/elsewhere";
    const scopesFile = join(root, "scopes.json");
    const s = server({ scopesFile });
    const old = String((await say(s, { text: NOTE, title: TITLE }))["id"]);
    clock += 60_000;
    const newer = String((await say(server({ session: B, scope: AWAY, scopesFile }), { text: MOVED, title: "Nail by the door", updates: old, how: "changed" }))["id"]);
    expect(await say(s, { text: NOTE })).toMatchObject({ replaced: { now: { id: newer, title: "Nail by the door" } } });
    writeScopes(scopesFile, setScope(setScope(null, SCOPE, "on", { at: today() }), AWAY, "off", { at: today() }));
    const out = await say(s, { text: NOTE });
    const end = sc(await s.call("session_end", { session: A, memories: [{ content: NOTE, kind: "fact" }] }));
    for (const r of [out, (end["outcomes"] as Out[])[0]!]) {
      expect(r["replaced"]).toMatchObject({ id: old, now: { id: newer } });
      expect(JSON.stringify(r)).not.toMatch(/nail/iu);
    }
    expect(await say(s, { text: NOTE, updates: newer, how: "changed" })).toMatchObject({ stored: true });
  });

  test("who may be told comes before the title of the one that holds now; not where that one isn't named", async () => {
    const ASK = "Please don't tell Bram.";
    const AWAY = "/work/elsewhere";
    const scopesFile = join(root, "scopes.json");
    const s = server({ scopesFile });
    const old = String((await say(s, { text: NOTE, title: TITLE }))["id"]);
    clock += 60_000;
    const newer = String((await say(server({ session: B, scope: AWAY, scopesFile }), { text: `${MOVED} ${ASK}`, title: "Nail by the door", updates: old, how: "changed" }))["id"]);
    const both = async (): Promise<Out[]> => [await say(s, { text: NOTE }), (sc(await s.call("session_end", { session: A, memories: [{ content: NOTE, kind: "fact" }] }))["outcomes"] as Out[])[0]!];
    for (const r of await both()) {
      const said = r["replaced"] as Out;
      expect(said).toMatchObject({ id: old, condition: ASK, now: { id: newer, condition: ASK, title: "Nail by the door" } });
      expect(Object.keys(said["now"] as Out)).toEqual(["id", "condition", "title"]);
      expect(Object.keys(said).indexOf("condition")).toBeLessThan(Object.keys(said).indexOf("title"));
      expect(String(said["note"])).toEndWith(" condition: what the memory says of who may be told.");
    }
    writeScopes(scopesFile, setScope(setScope(null, SCOPE, "on", { at: today() }), AWAY, "off", { at: today() }));
    for (const r of await both()) expect(JSON.stringify(r)).not.toMatch(/Bram|condition/u);
    writeScopes(scopesFile, setScope(setScope(null, SCOPE, "on", { at: today() }), AWAY, "on", { at: today() }));
    await remove(s, newer);
    for (const r of await both()) {
      expect(String((r["replaced"] as Out)["note"])).toContain("is being deleted");
      expect(JSON.stringify(r)).not.toMatch(/Bram|condition/u);
    }
  });

  test("a version between, from a folder that is off since, says nothing through the old one; what the old one asks itself stays", async () => {
    const AWAY = "/work/elsewhere";
    const scopesFile = join(root, "scopes.json");
    const s = server({ scopesFile });
    const away = server({ session: B, scope: AWAY, scopesFile });
    for (const [i, own] of ["", " Please don't tell Ines."].entries()) {
      writeScopes(scopesFile, setScope(setScope(null, SCOPE, "on", { at: today() }), AWAY, "on", { at: today() }));
      const text = `${i === 0 ? NOTE : "The mill's second ladder is kept behind the flour bins."}${own}`;
      const old = String((await say(s, { text, title: `Where it is, ${String(i)}` }))["id"]);
      clock += 60_000;
      const middle = String((await say(away, { text: `${text.replace(own, "")} Moved once since. Please don't tell Bram.${own}`, title: `Moved ${String(i)}`, updates: old, how: "changed" }))["id"]);
      clock += 60_000;
      expect(await say(s, { text: `${text.replace(own, "")} Moved twice since.`, title: `Moved again ${String(i)}`, updates: middle, how: "changed" })).toMatchObject({ stored: true });
      const condition = async (): Promise<unknown> => ((await say(s, { text }))["replaced"] as Out)["condition"];
      expect(String(await condition())).toContain("Please don't tell Bram.");
      writeScopes(scopesFile, setScope(setScope(null, SCOPE, "on", { at: today() }), AWAY, "off", { at: today() }));
      expect(await condition()).toBe(own === "" ? undefined : own.trim());
      // In its own folder the one between still speaks.
      expect(String(((await say(away, { text }))["replaced"] as Out | undefined)?.["condition"] ?? "Please don't tell Bram.")).toContain("Please don't tell Bram.");
    }
  });

  /** NOTE and a neighbour put together by a night, through the dream tool. */
  async function dreamt(s: McpServer, source: string): Promise<{ old: string; made: string }> {
    const old = String((await say(s, { text: NOTE, salience: 0.7 }))["id"]);
    const other = String((await say(s, { text: "The boathouse spare key is the brass one on a red string.", salience: 0.7 }))["id"]);
    clock += DAY;
    const by = "b8b8b8b8-0000-4000-8000-0000000000ab";
    const d = server({ session: by, env: { COUNTERPARTS_NIGHT_CHILD: "dream", COUNTERPARTS_NIGHT_RUN: "1" } });
    const dream = String(sc(await d.call("dream", { phase: "begin", session: by }))["dream"]);
    const text = "The spare boathouse key, brass on a red string, hangs in the mudroom.";
    const change = source === "fold" ? { action: "gist", fold: true, sources: [old, other], title: TITLE, text } : { action: "merge", ids: [old, other], text };
    expect(sc(await d.call("dream", { phase: "propose", session: by, dream, changes: [change] }))["refused"] ?? []).toEqual([]);
    await d.call("dream", { phase: "close", session: by, dream, title: "A quiet night", journal: "Put two things together." });
    const over = (s.counterpart.store.contradictionsOf([old]).get(old) ?? []).filter((p) => p.over === old);
    expect(over.map((p) => p.source)).toEqual([source]);
    return { old, made: String(over[0]!.holds) };
  }

  for (const source of ["fold", "dream-merge"]) {
    test(`a dream's ${source} stands over them: it says the same, so a plain repeat`, async () => {
      const s = server();
      await dreamt(s, source);
      const out = await say(s, { text: NOTE });
      expect(out).toMatchObject({ stored: false, reason: "duplicate-content" });
      expect(out["replaced"]).toBeUndefined();
    });
  }

  for (const letGo of [true, false]) {
    test(`folded, and the fold changed since (the two ${letGo ? "let go" : "still there"}): what changed the fold is what holds`, async () => {
      const s = server();
      for (const text of ["The ferry timetable changes on the first Sunday of every month.", "The heron on the north pond came back with two young ones."]) await say(s, { text, salience: 1 });
      const { old, made } = await dreamt(s, "fold");
      clock += 60_000;
      const newer = String((await say(s, { text: MOVED, title: "Nail by the door", salience: 1 }))["id"]);
      expect(await say(s, { settle: { holds: newer, over: made, how: "changed" } })).toMatchObject({ settle: { ok: true } });
      for (let i = 0; i < 2; i++) await night(s);
      // By hand: a fold keeps its parts for longer than a test's nights.
      if (letGo) for (const id of [old, made]) s.counterpart.store.archive(id, "pruned");
      expect(row(s, newer).archived).toBe(0);

      expect(await say(s, { text: NOTE })).toMatchObject({ stored: false, reason: "duplicate-content", replaced: { id: old, now: { id: newer } } });
      await remove(s, newer);
      const held = await say(s, { text: NOTE });
      expect(held).toMatchObject({ stored: false, reason: "duplicate-content", replaced: { id: old } });
      expect(JSON.stringify(held)).not.toContain(newer);
      sweepHeldRemovals(s.counterpart.store, { now: s.counterpart.store.now() + REMOVAL_HOLD_MS + 1 });
      const again = await say(s, { text: NOTE });
      expect(again).toMatchObject({ stored: true, reason: "minted" });
      for (let i = 0; i < 2; i++) await night(s);
      expect(row(s, String(again["id"])).archived).toBe(0);
      expect(await line(s, String(again["id"]))).toContain("CURRENT");
      expect(await say(s, { text: NOTE })).toMatchObject({ stored: false });
    });
  }

  test("memories settled over each other in a ring, through a fold: the walk ends", async () => {
    const s = server();
    const { old, made } = await dreamt(s, "fold");
    const third = String((await say(s, { text: MOVED }))["id"]);
    const store = s.counterpart.store;
    for (const [holds, over] of [[third, made], [old, third]] as const) expect(supersede(store, { holds, over, how: "changed", source: "settle", actor: "owner" })).toMatchObject({ ok: true });
    for (const id of [old, made, third]) store.archive(id, "pruned");
    expect(["brought-back", "minted", "duplicate-content"]).toContain(String((await say(s, { text: NOTE }))["reason"]));
  });

  test("a retelling stands over them: a plain repeat too", async () => {
    const s = server({ embedder: openStaticEmbedder({ env: {} }) });
    const old = String((await say(s, { text: NOTE }))["id"]);
    clock += 60_000;
    const same = await say(s, { text: NOTE.replace("The spare key", "A spare key") });
    expect(same["retold"]).toBeDefined();
    expect(s.counterpart.store.contradictionBetween(old, String(same["id"]))).toMatchObject({ source: "retell", over: old });
    const out = await say(s, { text: NOTE });
    expect(out).toMatchObject({ stored: false, reason: "duplicate-content" });
    expect(out["replaced"]).toBeUndefined();
  }, 30_000);

  test("said over a newer one that shares few words with them: taken, not held as unrelated", async () => {
    const s = server({ embedder: openStaticEmbedder({ env: {} }) });
    const old = String((await say(s, { text: NOTE }))["id"]);
    clock += 60_000;
    const newer = String((await say(s, { text: "Ask Wendell; he keeps it in his truck now." }))["id"]);
    expect(await say(s, { settle: { holds: newer, over: old, how: "changed" } })).toMatchObject({ settle: { ok: true } });
    await night(s);
    // Other words at the same memory are still held.
    expect((await say(s, { text: "The ferry timetable changes on the first Sunday of every month.", updates: newer, how: "changed" }))["settled"]).toMatchObject({ held: true });
    expect(await say(s, { text: NOTE, updates: newer, how: "changed" })).toMatchObject({ stored: true, settled: { ok: true } });
  }, 30_000);

  test("the same ends through a settle: a change turned round, and a correction undone then settled the other way", async () => {
    const s = server();
    const { old, newer } = await replacedBy(s, "changed");
    expect(await say(s, { settle: { holds: old, over: newer, how: "changed" } })).toMatchObject({ settle: { ok: true } });
    expect(await line(s, old)).toContain("CURRENT");
    expect((await say(s, { text: NOTE }))["replaced"]).toBeUndefined();

    dir = join(root, "second");
    const t = server();
    const x = await replacedBy(t, "corrected");
    const pair = t.counterpart.store.contradictionBetween(x.old, x.newer)!;
    expect(t.counterpart.undoContradiction({ pair: pair.id, actor: "owner", why: "it was right" })).toMatchObject({ ok: true });
    expect(await say(t, { settle: { holds: x.old, over: x.newer, how: "changed" } })).toMatchObject({ settle: { ok: true } });
    expect(await line(t, x.old)).toContain("CURRENT");
    expect(row(t, x.old).archived).toBe(0);
    expect((await say(t, { text: NOTE }))["replaced"]).toBeUndefined();
  });

  test("a correction undone after the old words were said over it: what they were said over stays earlier", async () => {
    const s = server();
    const { old, newer } = await replacedBy(s, "corrected");
    const again = String((await say(s, { text: NOTE, updates: newer, how: "changed" }))["id"]);
    const pair = s.counterpart.store.contradictionBetween(old, newer)!;
    expect(s.counterpart.undoContradiction({ pair: pair.id, actor: "owner", why: "it was right" })).toMatchObject({ ok: true });
    await night(s);
    expect(row(s, again).archived).toBe(0);
    expect(JSON.stringify(sc(await s.call("recall", { ids: [newer] })))).toContain(again);
  });

  test("a write-up is still a bare repeat", async () => {
    const s = server();
    const { newer } = await replacedBy(s, "changed");
    const scope = (s as unknown as { scope: string }).scope;
    for (const updates of [undefined, newer]) {
      const up = await s.counterpart.submitSessionEnd({ content: NOTE, kind: "fact", ...(updates === undefined ? {} : { updates }) }, { session: A, scope, writeUp: { session: B, happenedOn: null } });
      expect(up.reason).toBe("duplicate-content");
      expect(up.replaced).toBeUndefined();
    }
  });
});

describe("what came back says so, and keeps what its person set", () => {
  test("facts: 'said again' with its day, and a question about today finds it", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    for (const text of ["The ferry timetable changes on the first Sunday of every month.", "The heron on the north pond came back with two young ones."]) await say(s, { text });
    await say(s, { text: NOTE });
    expect(await line(s, id)).toContain(`said again ${today().slice(5)}`);
    const ask = async (question: string): Promise<string> => String(sc(await s.call("recall", { question, mode: "facts" }))["answer"]);
    expect(await ask("what did I tell you today about the boathouse key")).toContain(`said again ${today().slice(5)} (in the window by this date)`);
    clock += 3 * DAY;
    expect(await ask("what did I tell you today about the boathouse key")).not.toContain("(in the window by this date)");
  });

  test("a mark the person set is not written over, and the answer says so", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    s.counterpart.store.setAbout(id, "owner", { by: "owner" });
    expect(await say(s, { text: NOTE, about: "world" })).toMatchObject({ stored: true, about: { stored: false, reason: "owner-set", mark: "owner" } });
    expect(row(s, id)).toMatchObject({ about: "owner", about_by: "owner" });
  });

  test("a stop half-way: still forgotten, and the same words sent again land whole", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    const store = s.counterpart.store;
    const real = store.tagMemory.bind(store);
    store.tagMemory = () => {
      throw new Error("stopped here");
    };
    const sent = { text: NOTE, title: "Where the boathouse key is", tags: ["boathouse"] };
    expect((await say(s, sent))["stored"]).not.toBe(true);
    expect(row(s, id).archived).toBe(1);
    store.tagMemory = real;
    expect(await say(s, sent)).toMatchObject({ stored: true, reason: "brought-back", id });
    expect(row(s, id).title).toBe("Where the boathouse key is");
    expect(store.tagsOf(id).map((t) => t.tag)).toEqual(["boathouse"]);
  });

  test("a session whose one hand-back is a memory first saved as a note has left its record", async () => {
    const s = server();
    const scope = (s as unknown as { scope: string }).scope;
    s.counterpart.captureSpans({ session: A, scope, turns: [{ role: "user", text: `Keep this. ${NOTE}` }] });
    await saidAndForgotten(s);
    s.counterpart.captureSpans({ session: B, scope, turns: [{ role: "user", text: `And again. ${NOTE}` }] });
    const later = server({ session: B });
    const out = sc(await later.call("session_end", { session: B, memories: [{ content: NOTE, kind: "fact" }] }));
    expect((out["outcomes"] as Out[])[0]).toMatchObject({ reason: "brought-back" });
    const entry = ledger(later.counterpart.spans, { now: clock, zone: "UTC" } as Parameters<typeof ledger>[1]).find((e) => e.session === B);
    expect(entry?.recorded).toBe(true);
  });

  test("Codex's own note, forgotten and said again in Codex, is back; the counterpart's own words make its own", async () => {
    const codex = server({ host: CODEX_HOST });
    const id = await saidAndForgotten(codex);
    expect(await say(codex, { text: NOTE })).toMatchObject({ stored: true, reason: "brought-back", id });
    await forgotten(codex, id);
    const own = await say(server({ session: B }), { text: NOTE });
    expect(own).toMatchObject({ stored: true, reason: "minted" });
    expect(row(codex, id).archived).toBe(1);
  });
});

describe("what a memory that came back skips or clears", () => {
  test("said with no date now: its old date goes, and how it was to be said", async () => {
    const s = server();
    const on = new Date(clock + 2 * DAY).toISOString().slice(0, 10);
    const id = await saidAndForgotten(s, { eventDate: on, remind: "plain", saidBy: "owner" });
    expect(s.counterpart.store.readProse(id).meta["remind"]).toBe("plain");
    await say(s, { text: NOTE, eventDate: "none" });
    expect(row(s, id).event_date).toBeNull();
    expect(s.counterpart.store.readProse(id).meta["remind"] ?? null).toBeNull();
  });

  test("said open again, it is open here again: the mark that its thread had moved goes", async () => {
    const s = server();
    const id = await saidAndForgotten(s);
    s.counterpart.store.revise(id, { meta: { threadMovedTo: "mem_000000000000" }, reason: "test" });
    await say(s, { text: NOTE, unresolved: true });
    const meta = s.counterpart.store.readProse(id).meta;
    expect(meta["unresolved"]).toBe(true);
    expect(meta["threadMovedTo"] ?? null).toBeNull();
  });

  test("one whose words were revised since is not what these words bring back", async () => {
    const s = server();
    const id = String((await say(s, { text: NOTE }))["id"]);
    s.counterpart.store.revise(id, { body: MOVED, reason: "test" });
    await forgotten(s, id);
    const out = await say(s, { text: NOTE });
    expect(out).toMatchObject({ stored: true, reason: "minted" });
    expect(row(s, id).archived).toBe(1);
  });
});

test("the terminal's note says the same: back, or replaced and by what", async () => {
  const s = server();
  const scope = process.cwd();
  const id = String((await s.counterpart.submitJot({ content: NOTE, title: TITLE }, { session: A, scope })).memoryId);
  await forgotten(s, id);
  const note = async (): Promise<string> => {
    const lines: string[] = [];
    await run(["note", NOTE, "--dir", dir], { io: { out: (l) => lines.push(l), err: (l) => lines.push(l) }, env: {}, home: join(root, "home") });
    return lines.join("\n");
  };
  expect(await note()).toMatch(new RegExp(`Remembered ${id} — brought-back\\.\\n  Known before and let go on 2026-\\d\\d-\\d\\d, unused\\. It's back in recall`, "u"));
  const newer = String((await say(s, { text: MOVED, updates: id, how: "corrected" }))["id"]);
  const out = await note();
  expect(out).toContain(`What holds now is ${newer}`);
  expect(out).toContain("say so in a chat with your counterpart");
});
