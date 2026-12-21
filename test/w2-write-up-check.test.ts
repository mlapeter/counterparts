/**
 * W2 (2026-12-20): THE WRITE-UP CHECK (`core/write-up-check.ts`).
 *
 * A write-up is written after the fact from an ended session's words, by a
 * session that reads the transcript and not the store as it stands. So it
 * could mint "waiting on X" after another session had already saved X done
 * (born open after its answer, and the wake asked again), or save a second
 * copy of what another seat had saved. Now, before a write-up mints an open
 * or done entry, it is read against the store: a newer done memory that
 * clearly settles an open entry has it minted as history, not open; one
 * already saved in nearly the same words is not minted again; a less clear
 * match is minted with a note. Each says which memory it was.
 *
 * Real path: the SessionStart pointer, then `session_end` with `writeUp`
 * through MCP (fetch, then answer), on a temp store with two folders, and
 * `recall`'s still-open handle. Invented text only. Hermetic: a fresh temp
 * directory per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { McpServer } from "../src/adapters/mcp/server.js";
import type { ToolResult } from "../src/adapters/mcp/server.js";
import { readSession, recordSession } from "../src/adapters/sessions.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import { WRITE_UP_CHECK_TUNABLES, WRITE_UP_SETTLED_BY_META, writeUpCheck } from "../src/core/write-up-check.js";
import { particularsDiffer } from "../src/core/reconsolidation.js";

const DAY = 24 * 3_600_000;
const PIECE_GAP = 8 * 60_000;

let root: string;
let storeDir: string;
let PROJ: string;
let OTHER: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-w2-writeup-")));
  storeDir = join(root, "store");
  PROJ = join(root, "proj");
  OTHER = join(root, "other");
  mkdirSync(PROJ, { recursive: true });
  mkdirSync(OTHER, { recursive: true });
});

/** The settled arm is off by default (review of #1066); the tests of its rules switch it on. */
const SETTLE_DEFAULT = WRITE_UP_CHECK_TUNABLES.SETTLE;
const settleOn = (): void => {
  WRITE_UP_CHECK_TUNABLES.SETTLE = true;
};

afterEach(() => {
  WRITE_UP_CHECK_TUNABLES.SETTLE = SETTLE_DEFAULT;
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

const WAITING_WORDS = "I asked Dana whether the bakery takes the lemon cake order for Saturday, and I'm still waiting to hear.";

/** A session that talked in PROJ (two days ago by default), then ended without writing anything up. */
function endedUnwritten(id: string, opts: { daysAgo?: number; words?: string } = {}): void {
  let at = Date.now() - (opts.daysAgo ?? 2) * DAY;
  const c = Counterpart.open({ dir: storeDir, now: () => at });
  const start = at;
  recordSession(storeDir, { sessionId: id, scope: PROJ, phase: "start", at: start });
  const turns: { role: "user" | "assistant"; text: string }[] = [];
  for (let i = 0; i < 6; i++) {
    at = start + i * PIECE_GAP;
    turns.push({ role: "user", text: `Turn ${String(i)}: ${opts.words ?? WAITING_WORDS}` });
    turns.push({ role: "assistant", text: `(${String(i)}) understood.` });
    c.captureSpans({ session: id, scope: PROJ, turns: [...turns] });
  }
  expect(c.episodeAsk(id, { turns: 9, bytes: 6_000 }).asked).toBe(true);
  c.boundary({ session: id, scope: PROJ, kind: "stop" });
  c.boundary({ session: id, scope: PROJ, kind: "session-end" });
  recordSession(storeDir, { sessionId: id, scope: PROJ, phase: "end", at: start + 6 * PIECE_GAP + 1 });
  c.close();
}

/** One SessionStart in PROJ: the pointer names the session owed. */
function pointer(sessionId: string): string {
  const a = openAdapter({ dataDir: storeDir }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 4242 }), scope: { mode: "on", matched: PROJ, entry: null } });
  try {
    const input: HookInput = { sessionId, scope: PROJ, at: new Date().toISOString().slice(0, 10) };
    return a.sessionStart(input).ask ?? "";
  } finally {
    a.counterpart.close();
  }
}

function server(scope: string, scopesFile?: string): McpServer {
  const s = openServer({ dir: storeDir, scope, ...(scopesFile === undefined ? {} : { scopesFile }) });
  open.push(s.counterpart);
  return s;
}

const payload = (r: ToolResult): Record<string, unknown> => r.structuredContent;

/** Saved since the ended session: from another folder, by another seat. */
async function savedSince(memories: Record<string, unknown>[]): Promise<string[]> {
  recordSession(storeDir, { sessionId: "other-seat", scope: OTHER, phase: "start" });
  const o = server(OTHER);
  const ids: string[] = [];
  for (const m of memories) {
    const out = payload(await o.call("remember", m));
    expect(typeof out["id"]).toBe("string");
    ids.push(out["id"] as string);
  }
  return ids;
}

/** Point `live` at `ended`, fetch it, and answer with `memories`. */
async function writeUp(memories: Record<string, unknown>[], opts: { live?: string; ended?: string; scopesFile?: string } = {}): Promise<{ s: McpServer; out: Record<string, unknown> }> {
  const live = opts.live ?? "new-1";
  const ended = opts.ended ?? "old-1";
  expect(pointer(live)).toContain(`writeUp: ${ended}`);
  const s = server(PROJ, opts.scopesFile);
  const fetched = payload(await s.call("session_end", { session: live, writeUp: ended }));
  expect(fetched["reason"]).toBe("part");
  const out = payload(await s.call("session_end", { session: live, writeUp: ended, part: fetched["part"], memories }));
  return { s, out };
}


/** Saved in PROJ by a live session there (the same folder as the write-up). */
async function savedHere(memories: Record<string, unknown>[]): Promise<string[]> {
  recordSession(storeDir, { sessionId: "here-seat", scope: PROJ, phase: "start" });
  const h = server(PROJ);
  const ids: string[] = [];
  for (const m of memories) {
    const out = payload(await h.call("remember", m));
    expect(typeof out["id"]).toBe("string");
    ids.push(out["id"] as string);
  }
  return ids;
}

const TWIN = { title: "Lemon cake order for Saturday", text: "Dana confirmed the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done" };
/** The same telling, with "that" (a word C1 lets go), so the store's exact-copy refusal doesn't answer first. */
const RETOLD = { title: TWIN.title, content: "Dana confirmed that the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done" };

/** Not skipped: minted, and the twin only named. */
function namedNotSkipped(out: Record<string, unknown>, twin: string | undefined): void {
  const outcomes = out["outcomes"] as Record<string, unknown>[];
  expect(outcomes[0]?.["stored"]).toBe(true);
  expect(outcomes[0]?.["skippedFor"]).toBeUndefined();
  if (twin !== undefined) expect((outcomes[0]?.["maySettle"] as Record<string, unknown> | undefined)?.["id"]).toBe(twin);
}

async function stillOpenIds(s: McpServer): Promise<string[]> {
  const r = payload(await s.call("recall", { handle: "still open" }));
  return ((r["items"] as { id: string }[] | undefined) ?? []).map((i) => i.id);
}

const DONE = {
  title: "Bakery lemon cake order answered",
  text: "Dana said yes: the bakery takes the lemon cake order for Saturday.",
  status: "done",
};
const STALE = {
  title: "Waiting on the bakery about the lemon cake order",
  content: "Asked Dana whether the bakery takes the lemon cake order for Saturday; waiting on her answer.",
  status: "asked",
  unresolved: true,
};
const DONE_ENTRY = { title: DONE.title, content: DONE.text, status: "done" };
const PLAIN = { content: "Dana's bakery is on Elm Street, two doors down from the hardware shop.", kind: "fact" };

describe("W2: a write-up is checked against what was saved since", () => {
  test("SETTLE on: an open entry a newer done memory settles is minted as history, not open, and says which memory settled it", async () => {
    settleOn();
    endedUnwritten("old-1");
    const [done] = await savedSince([DONE]);
    const { s, out } = await writeUp([STALE, PLAIN]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes.map((o) => o["stored"])).toEqual([true, true]);
    const stale = outcomes[0] as Record<string, unknown>;
    expect((stale["settledBy"] as Record<string, unknown> | undefined)?.["id"]).toBe(done);
    expect(String(stale["settledByNote"])).toContain(String(done));
    const row = s.counterpart.store.row(stale["id"] as string);
    expect(row?.status ?? null).toBeNull();
    expect(s.counterpart.store.readProse(stale["id"] as string).meta[WRITE_UP_SETTLED_BY_META]).toBe(done);
    expect(await stillOpenIds(s)).not.toContain(String(stale["id"]));
    // The plain fact is not checked, and not touched.
    expect(outcomes[1]?.["settledBy"]).toBeUndefined();
    expect(outcomes[1]?.["skippedFor"]).toBeUndefined();
  });

  test("SETTLE off (the default): the same pair keeps its status and flag, stays on Still open, and only names the done", async () => {
    endedUnwritten("old-1");
    const [done] = await savedSince([DONE]);
    const { s, out } = await writeUp([STALE]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect((outcomes[0]?.["maySettle"] as Record<string, unknown> | undefined)?.["id"]).toBe(done);
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
    expect(await stillOpenIds(s)).toContain(String(outcomes[0]?.["id"]));
  });

  test("particulars: a day or number on one side only, or a negation, is a clash", () => {
    expect(particularsDiffer("the order for Saturday", "the order")).toBe(true);
    expect(particularsDiffer("the order in March", "the order")).toBe(true);
    expect(particularsDiffer("the bakery confirmed the order", "the bakery did not confirm the order")).toBe(true);
    expect(particularsDiffer("the bakery confirmed the order", "the bakery confirmed the order")).toBe(false);
  });

  test("an entry already saved in nearly the same words is not minted again; a part of only such entries still closes", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const [saved] = await savedSince([{ title: "Lemon cake order for Saturday", text: "Dana confirmed the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done" }]);
    const { out } = await writeUp([{ title: "Lemon cake order for Saturday", content: "Dana confirmed that the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done" }]);
    expect(out["isError"] ?? false).toBe(false);
    expect(out["reason"]).not.toBe("nothing-landed");
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(false);
    expect(outcomes[0]?.["reason"]).toBe("write-up-saved");
    expect((outcomes[0]?.["skippedFor"] as Record<string, unknown> | undefined)?.["id"]).toBe(saved);
    // The last part's answer marked the ended session written up: no later start is pointed at it.
    expect(out["marked"]).toBe(true);
    expect(readSession(storeDir, "old-1")).not.toBeNull();
    expect(pointer("new-2")).not.toContain("writeUp: old-1");
  });

  test("not a copy: the same words but another time are minted (C1's same-telling test)", async () => {
    endedUnwritten("old-1");
    await savedSince([{ title: "Lemon cake order for Saturday", text: "Dana confirmed the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done" }]);
    const { out } = await writeUp([{ title: "Lemon cake order for Saturday", content: "Dana confirmed the bakery takes the lemon cake order for Saturday, pickup at nine.", status: "done" }]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["skippedFor"]).toBeUndefined();
  });

  test("keep apart: a newer done about another day's order is only named, and the ask stays open", async () => {
    settleOn();
    endedUnwritten("old-1");
    const [done] = await savedSince([{ title: "Bakery lemon cake order answered", text: "Dana said yes: the bakery takes the lemon cake order for the 13th, pickup at ten.", status: "done" }]);
    const { s, out } = await writeUp([
      { title: "Waiting on the bakery about the lemon cake order", content: "Asked Dana whether the bakery takes the lemon cake order for the 20th; waiting on her answer.", status: "asked", unresolved: true },
    ]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect((outcomes[0]?.["maySettle"] as Record<string, unknown> | undefined)?.["id"]).toBe(done);
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
    expect(await stillOpenIds(s)).toContain(String(outcomes[0]?.["id"]));
  });

  test("older, not newer: a done that happened before the session's day settles nothing", async () => {
    settleOn();
    endedUnwritten("old-1");
    const before = new Date(Date.now() - 4 * DAY).toISOString().slice(0, 10);
    await savedSince([{ ...DONE, occurredOn: before }]);
    const { s, out } = await writeUp([STALE]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(outcomes[0]?.["maySettle"]).toBeUndefined();
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
    expect(await stillOpenIds(s)).toContain(String(outcomes[0]?.["id"]));
  });

  test("written up oldest first: an older session's done, written up first, does not settle the next session's wait", async () => {
    settleOn();
    endedUnwritten("old-0", { daysAgo: 3, words: "Dana said yes, the bakery takes the lemon cake order for Saturday, pickup at ten." });
    endedUnwritten("old-1");
    const first = await writeUp([DONE_ENTRY], { live: "new-0", ended: "old-0" });
    expect((first.out["outcomes"] as Record<string, unknown>[])[0]?.["stored"]).toBe(true);
    const { s, out } = await writeUp([STALE], { live: "new-1", ended: "old-1" });
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
  });

  test("not a copy: an entry with a reminder date its twin lacks is minted, and only names the twin", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const [twin] = await savedSince([{ title: "Lemon cake order for Saturday", text: "Dana confirmed the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done" }]);
    const year = String(new Date().getUTCFullYear() + 1);
    const { out } = await writeUp([{ title: "Lemon cake order for Saturday", content: "Dana confirmed that the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done", eventDate: `${year}-03-07` }]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["skippedFor"]).toBeUndefined();
    expect((outcomes[0]?.["maySettle"] as Record<string, unknown> | undefined)?.["id"]).toBe(twin);
  });

  test("not a copy: an open twin in another folder doesn't take this folder's open item off its Still open", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    await savedSince([{ title: STALE.title, text: STALE.content, status: "asked", unresolved: true }]);
    const { s, out } = await writeUp([{ ...STALE, content: "Asked Dana whether the bakery takes the lemon cake order for Saturday; waiting on the answer." }]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["skippedFor"]).toBeUndefined();
    expect(await stillOpenIds(s)).toContain(String(outcomes[0]?.["id"]));
  });

  test("not a copy: a recurring event done again is minted, though a month-old done tells it word for word", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    // The twin was written 35 days ago, through MCP on a clock set back.
    const past = Date.now() - 35 * DAY;
    const c = Counterpart.open({ dir: storeDir, now: () => past });
    open.push(c);
    recordSession(storeDir, { sessionId: "month-ago", scope: PROJ, phase: "start", at: past });
    const m = new McpServer({ counterpart: c, session: "month-ago", scope: PROJ, registryDir: storeDir, now: () => past });
    expect(typeof payload(await m.call("remember", { title: "Gutters cleaned", text: "The gutters on the house were cleaned and the downspouts flushed.", status: "done" }))["id"]).toBe("string");
    c.close();
    open.splice(open.indexOf(c), 1);
    const { out } = await writeUp([{ title: "Gutters cleaned", content: "The gutters on the house were cleaned and the downspouts were flushed.", status: "done" }]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["skippedFor"]).toBeUndefined();
    expect(outcomes[0]?.["stored"]).toBe(true);
  });

  test("not a copy (delta review P1): a title that says more is not the same telling", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    await savedSince([TWIN]);
    const { out } = await writeUp([{ ...RETOLD, title: "Lemon cake order for Saturday, paid 40 dollars deposit" }]);
    namedNotSkipped(out, undefined);
  });

  test("not a copy (P3): an entry with feelings the twin lacks", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const [twin] = await savedSince([TWIN]);
    const { out } = await writeUp([{ ...RETOLD, feelings: [{ whose: "self", core: "happy", emotion: "relieved", strength: 0.7 }] }]);
    namedNotSkipped(out, twin);
  });

  test("not a copy (P12): an entry that repeats weekly beside a twin that doesn't", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const [twin] = await savedSince([TWIN]);
    const { out } = await writeUp([{ ...RETOLD, recurring: "weekly" }]);
    namedNotSkipped(out, twin);
  });

  test("not a copy (P2, P7, P6): another about, another kind, or a done beside a twin with no status", async () => {
    for (const [i, [twinExtra, entryExtra]] of ([
      [{ about: "us" }, { about: "owner" }],
      [{ kind: "fact" }, { kind: "place" }],
      [{ status: undefined }, {}],
    ] as const).entries()) {
      const tag = ["about", "kind", "status"][i] as string;
      rmSync(storeDir, { recursive: true, force: true });
      endedUnwritten(`old-${tag}`, { daysAgo: 1 });
      const twinArgs: Record<string, unknown> = { ...TWIN, ...twinExtra };
      if (twinArgs["status"] === undefined) delete twinArgs["status"];
      const [twin] = await savedSince([twinArgs]);
      const { out } = await writeUp([{ ...RETOLD, ...entryExtra }], { live: `new-${tag}`, ended: `old-${tag}` });
      namedNotSkipped(out, twin);
      for (const c of open.splice(0)) c.close();
    }
  });

  test("not a copy: a done twin that happened before the session's day, written within two days, is only named", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const before = new Date(Date.now() - 5 * DAY).toISOString().slice(0, 10);
    const [twin] = await savedSince([{ ...TWIN, occurredOn: before }]);
    const { out } = await writeUp([RETOLD]);
    namedNotSkipped(out, twin);
  });

  test("not a copy: an open entry with a settlesWhen its twin lacks", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const [twin] = await savedHere([{ title: STALE.title, text: STALE.content, status: "asked", unresolved: true }]);
    const { out } = await writeUp([{ ...STALE, content: "Asked Dana whether the bakery takes the lemon cake order for Saturday; waiting on the answer.", settlesWhen: "Dana answers about the cake" }]);
    namedNotSkipped(out, twin);
  });

  test("control for the above: the same open entry without settlesWhen is a copy of its twin in this folder", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const [twin] = await savedHere([{ title: STALE.title, text: STALE.content, status: "asked", unresolved: true }]);
    const { out } = await writeUp([{ ...STALE, content: "Asked Dana whether the bakery takes the lemon cake order for Saturday; waiting on the answer." }]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect((outcomes[0]?.["skippedFor"] as Record<string, unknown> | undefined)?.["id"]).toBe(twin);
  });

  test("not a copy: an occurredOn other than the twin's", async () => {
    endedUnwritten("old-1", { daysAgo: 1 });
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - DAY).toISOString().slice(0, 10);
    const [twin] = await savedSince([{ ...TWIN, occurredOn: today }]);
    const { out } = await writeUp([{ ...RETOLD, occurredOn: yesterday }]);
    namedNotSkipped(out, twin);
  });

  test("no part clock, no check: since 0 returns null", () => {
    const c = Counterpart.open({ dir: storeDir });
    open.push(c);
    expect(writeUpCheck(c.store, { title: "x", content: "Waiting on the bakery.", status: "asked", unresolved: true, updates: null }, { since: 0, day: null })).toBeNull();
  });

  test("an entry with updates is not checked: the writer chose its close", async () => {
    endedUnwritten("old-1");
    const [done] = await savedSince([DONE]);
    const { out } = await writeUp([{ ...STALE, updates: done }]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(outcomes[0]?.["maySettle"]).toBeUndefined();
    expect(outcomes[0]?.["skippedFor"]).toBeUndefined();
  });

  test("the folder setting: a done in a folder set off is never named, and the entry is minted as sent", async () => {
    endedUnwritten("old-1");
    await savedSince([DONE]);
    const file = join(root, "scopes.json");
    writeScopes(file, setScope(setScope(null, PROJ, "on", { at: "2026-09-01" }), OTHER, "off", { at: "2026-09-01" }));
    const { s, out } = await writeUp([STALE], { scopesFile: file });
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(outcomes[0]?.["maySettle"]).toBeUndefined();
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
  });

  test("a less clear match is minted open, with a note naming the memory that may settle it", async () => {
    endedUnwritten("old-1");
    const [done] = await savedSince([DONE]);
    const { s, out } = await writeUp([
      { title: "Dana and the bakery", content: "Asked Dana whether the bakery could also bake a chocolate cake for Sunday; waiting on her.", status: "asked", unresolved: true },
    ]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect((outcomes[0]?.["maySettle"] as Record<string, unknown> | undefined)?.["id"]).toBe(done);
    expect(String(outcomes[0]?.["maySettleNote"])).toContain(String(done));
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
  });

  test("control: an open entry with nothing newer is minted as sent", async () => {
    endedUnwritten("old-1");
    const { s, out } = await writeUp([STALE]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(outcomes[0]?.["maySettle"]).toBeUndefined();
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
    expect(await stillOpenIds(s)).toContain(String(outcomes[0]?.["id"]));
  });

  test("control: an ordinary session_end (not a write-up) is not checked", async () => {
    await savedSince([DONE]);
    recordSession(storeDir, { sessionId: "live-1", scope: PROJ, phase: "start" });
    const s = server(PROJ);
    const out = payload(await s.call("session_end", { session: "live-1", memories: [STALE] }));
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
  });
});
