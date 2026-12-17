/**
 * A RULE OR FACT THAT HOLDS UNTIL SOMETHING (FL3, 2026-12-16; the fluid-memory
 * proposal's part E, lightly held; switch `remember/tunables.ts#HOLDS_UNTIL`,
 * off by default). No new tool field: a `settlesWhen` sent WITHOUT
 * `unresolved: true` is kept as `meta.holdsUntil` instead of dropped.
 *
 *   1. Off (the default): dropped and counted, as before.
 *   2. On: kept as `holdsUntil`, said back, never an open item; an open item's
 *      `settlesWhen` is unchanged.
 *   3. A date: the phrase becomes the `eventDate` (a quiet reminder), unless
 *      one was sent.
 *   4. A version or pull request: a later write that says it was done lists the
 *      rule (`mayNoLongerHold`), from any folder, through the close hint's
 *      matcher; a revision of it is counted.
 *   5. The fences: owner/us/me, plans, settled over, a PR in another project,
 *      and nothing listed with the switch off.
 *   6. Recall says it on the fact's line.
 *   7. `session_end` entries take it the same way.
 *   8. The night: a free-text one is offered (`holdsOpen`); its id in `close`
 *      marks it "may have happened", nothing else changes; recall says so.
 *
 * Through the real doors (MCP `remember`, `session_end`, `recall`). Hermetic:
 * a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { HOLDS_UNTIL_NOTE, MAY_NO_LONGER_HOLD_HINT } from "../src/adapters/mcp/server-words.js";
import { Counterpart } from "../src/core/counterpart.js";
import { recordSession } from "../src/adapters/sessions.js";
import { HOLDS_HINT_REVISED_EVENT, HOLDS_HINT_SHOWN_EVENT } from "../src/core/close-hint.js";
import { TUNABLES as REMEMBER_TUNABLES } from "../src/core/remember/tunables.js";
import { holdsUntilDate } from "../src/core/remember/proposals.js";
import { holdsWords } from "../src/adapters/mcp/facts.js";
import { addDays, localDate } from "../src/core/time.js";
import { holdsMayHaveEnded } from "../src/core/close-hint.js";

const BASE = Date.parse("2026-09-01T12:00:00Z");
const A = "/work/alpha";
const B = "/work/beta";
const SWITCH = REMEMBER_TUNABLES as { HOLDS_UNTIL: boolean };
const was = SWITCH.HOLDS_UNTIL;
let dir: string;
const opened: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-holds-until-"));
  dateN = 0;
  SWITCH.HOLDS_UNTIL = true;
});

afterEach(() => {
  SWITCH.HOLDS_UNTIL = was;
  for (const c of opened.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

let dateN = 0;
const now = (): number => BASE + dateN * 86_400_000;
const today = (): string => addDays(localDate(BASE, "UTC"), dateN);
function nextDay(c: Counterpart): void {
  dateN += 1;
  c.store.advanceClock(today());
}

function brain(): Counterpart {
  const c = Counterpart.open({ dir, now, timeZone: "UTC" });
  opened.push(c);
  return c;
}

function as(c: Counterpart, session: string, scope: string): McpServer {
  recordSession(dir, { sessionId: session, scope, phase: "start" });
  return new McpServer({ counterpart: c, session, scope, registryDir: dir, now });
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<{ id: string; result: Record<string, unknown> }> {
  const r = await s.call("remember", args);
  expect(r.isError ?? false).toBe(false);
  const id = r.structuredContent["id"];
  expect(typeof id).toBe("string");
  return { id: id as string, result: r.structuredContent };
}

const meta = (c: Counterpart, id: string): Record<string, unknown> => c.store.readProse(id).meta;
type Held = { id: string; title: string; folder?: string; holdsUntil: string };
const held = (r: Record<string, unknown>): Held[] => (r["mayNoLongerHold"] as Held[] | undefined) ?? [];

describe("1. off (the default)", () => {
  test("the switch ships off, and off a settlesWhen without unresolved is dropped, as before", async () => {
    expect(was).toBe(false);
    SWITCH.HOLDS_UNTIL = false;
    const c = brain();
    const s = as(c, "s-a", A);
    const r = await remember(s, { text: "Loop posts skip Gemini: its replies are broken.", kind: "fact", settlesWhen: "Gemini works again" });
    expect(meta(c, r.id)["holdsUntil"]).toBeUndefined();
    expect(meta(c, r.id)["settlesWhen"]).toBeUndefined();
    expect(r.result["holdsUntil"]).toBeUndefined();
    expect(r.result["holdsUntilNote"]).toBeUndefined();
  });
});

describe("2. on: kept as what it holds until", () => {
  test("a rule keeps the phrase as holdsUntil, says so, and is no open item", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const r = await remember(s, { text: "Loop posts skip Gemini: its replies are broken.", kind: "fact", settlesWhen: "  Gemini works again\n" });
    const m = meta(c, r.id);
    expect(m["holdsUntil"]).toBe("Gemini works again");
    expect(m["settlesWhen"]).toBeUndefined();
    expect(m["unresolved"]).toBeUndefined();
    expect(r.result["holdsUntil"]).toBe("Gemini works again");
    expect(r.result["holdsUntilNote"]).toBe(HOLDS_UNTIL_NOTE);
    // Not an open item anywhere: the open index never reads it.
    expect(c.store.openItemHeads(80).map((x) => x.id)).not.toContain(r.id);
    const still = (await s.call("recall", { handle: "still open" })).structuredContent;
    expect(JSON.stringify(still)).not.toContain(r.id);
  });

  test("an open item's settlesWhen is unchanged, and carries no holdsUntil", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const r = await remember(s, { text: "Open: 0.4.9 ready to publish", kind: "fact", unresolved: true, settlesWhen: "0.4.9 published" });
    expect(meta(c, r.id)["settlesWhen"]).toBe("0.4.9 published");
    expect(meta(c, r.id)["holdsUntil"]).toBeUndefined();
    expect(r.result["holdsUntil"]).toBeUndefined();
  });

  test("a revision does not carry it over: the one that says it ended must not inherit it", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const rule = await remember(s, { text: "Loop posts skip Gemini: its replies are broken.", kind: "fact", settlesWhen: "Gemini works again" });
    const next = await remember(s, { text: "Loop posts include Gemini again: its replies work.", kind: "fact", updates: rule.id });
    expect(meta(c, next.id)["holdsUntil"]).toBeUndefined();
  });
});

describe("3. a date becomes the reminder", () => {
  test("the phrase whole, or after until/till/through/by, read as an eventDate in words is; never a date inside a sentence", () => {
    const today = "2026-09-01";
    expect(holdsUntilDate("2026-10-15", today)).toBe("2026-10-15");
    expect(holdsUntilDate("until 2026-10-15", today)).toBe("2026-10-15");
    expect(holdsUntilDate("By 2026-10", today)).toBe("2026-10");
    expect(holdsUntilDate("until next Friday", today)).toBe("2026-09-04");
    expect(holdsUntilDate("2026-10-15 or Mike says", today)).toBeNull();
    expect(holdsUntilDate("0.4.9 ships", today)).toBeNull();
    expect(holdsUntilDate("Gemini works again", today)).toBeNull();
  });

  test("a date ahead is sent on as a quiet eventDate, said back; one sent wins; a past one, an open item, or a revision of one is not dated", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const r = await remember(s, { text: "The office is closed for the renovation until September 20.", kind: "fact", settlesWhen: "until 2026-09-20" });
    expect(meta(c, r.id)["holdsUntil"]).toBe("until 2026-09-20");
    expect(c.store.row(r.id)?.event_date).toBe("2026-09-20");
    expect(r.result["reminder"]).toEqual({ eventDate: "2026-09-20", remind: "quiet" });
    expect(r.result["readAs"]).toEqual([{ field: "settlesWhen", sent: "until 2026-09-20", readAs: "eventDate 2026-09-20" }]);
    // The door's own date: no hint to add a date the text names.
    expect(r.result["dateHint"]).toBeUndefined();
    const words = await remember(s, { text: "The gym is closed for repairs.", kind: "fact", settlesWhen: "until next Friday", remind: "plain" });
    expect(words.result["reminder"]).toEqual({ eventDate: "2026-09-04", remind: "plain" });
    const sent = await remember(s, { text: "The pool is closed for cleaning.", kind: "fact", settlesWhen: "2026-10-20", eventDate: "2026-10-18" });
    expect(c.store.row(sent.id)?.event_date).toBe("2026-10-18");
    const past = await remember(s, { text: "The library is closed for inventory.", kind: "fact", settlesWhen: "until 2026-08-01" });
    expect(c.store.row(past.id)?.event_date ?? null).toBeNull();
    expect(meta(c, past.id)["holdsUntil"]).toBe("until 2026-08-01");
    // An open item's date phrase stays its settlesWhen, undated (unchanged).
    const open = await remember(s, { text: "Open: the landlord's answer on the lease", kind: "fact", unresolved: true, settlesWhen: "2026-10-30" });
    expect(c.store.row(open.id)?.event_date ?? null).toBeNull();
    // A revision of it that leaves unresolved out carries the thread on (UR1): its phrase is the trigger, not a date.
    const carried = await remember(s, { text: "Open: the landlord's answer on the lease, asked again by mail", kind: "fact", updates: open.id, settlesWhen: "2026-10-31" });
    expect(c.store.row(carried.id)?.event_date ?? null).toBeNull();
    expect(meta(c, carried.id)["unresolved"]).toBe(true);
    expect(meta(c, carried.id)["settlesWhen"]).toBe("2026-10-31");
    expect(meta(c, carried.id)["holdsUntil"]).toBeUndefined();
  });
});

describe("4. a write that says it happened lists it", () => {
  test("by version, from another folder: listed with its folder, counted; a revision of it is counted", async () => {
    const c = brain();
    const a = as(c, "s-alpha", A);
    const b = as(c, "s-beta", B);
    const rule = await remember(a, { text: "Install the npm tarball by hand: the registry still serves 0.4.8.", kind: "fact", settlesWhen: "0.4.9 published" });
    const done = await remember(b, { text: "0.4.9 published to npm; the plugin picked it up.", kind: "fact" });
    const listed = held(done.result);
    expect(listed.map((h) => h.id)).toEqual([rule.id]);
    expect(listed[0]?.folder).toBe(A);
    expect(listed[0]?.holdsUntil).toBe("0.4.9 published");
    expect(done.result["mayNoLongerHoldHint"]).toBe(MAY_NO_LONGER_HOLD_HINT);
    // Not an open item, so not in mayClose.
    expect(JSON.stringify(done.result["mayClose"] ?? [])).not.toContain(rule.id);
    const shown = c.store.eventLog({ name: HOLDS_HINT_SHOWN_EVENT });
    expect(shown.map((e) => e.ref)).toEqual([done.id]);

    const revised = await remember(b, { text: "Install from npm again: 0.4.9 is on the registry.", kind: "fact", updates: rule.id });
    expect(c.store.eventLog({ name: HOLDS_HINT_REVISED_EVENT }).map((e) => e.ref)).toEqual([rule.id]);
    // Settled over now: a later write lists it no more.
    const again = await remember(b, { text: "0.4.10 published to npm.", kind: "fact" });
    expect(held(again.result).map((h) => h.id)).not.toContain(rule.id);
    expect(revised.id).not.toBe(rule.id);
  });

  test("an unrelated write lists nothing, and an older version does not reach it", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    await remember(s, { text: "Install the npm tarball by hand.", kind: "fact", settlesWhen: "0.4.9 published" });
    expect(held((await remember(s, { text: "Walked the dog by the river.", kind: "fact" })).result)).toEqual([]);
    expect(held((await remember(s, { text: "0.4.8 published to npm.", kind: "fact" })).result)).toEqual([]);
  });

  test("by pull request, in the writer's own project only", async () => {
    const c = brain();
    const a = as(c, "s-alpha", A);
    const b = as(c, "s-beta", B);
    const rule = await remember(a, { text: "Hold release notes: the changelog stitch is broken.", kind: "fact", settlesWhen: "#1020 merged" });
    expect(held((await remember(b, { text: "#1020 merged: the changelog stitch fix landed.", kind: "fact" })).result)).toEqual([]);
    expect(held((await remember(a, { text: "#1020 merged: the stitch fix.", kind: "fact" })).result).map((h) => h.id)).toEqual([rule.id]);
  });
});

describe("5. the fences", () => {
  test("nothing for an entry about the owner, nor for a plan; nothing with the switch off", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    await remember(s, { text: "Install the npm tarball by hand.", kind: "fact", settlesWhen: "0.4.9 published" });
    expect(held((await remember(s, { text: "0.4.9 published, Mike said, relieved.", kind: "fact", about: "owner" })).result)).toEqual([]);
    expect(held((await remember(s, { text: "0.4.9 published next week.", kind: "fact", status: "planned" })).result)).toEqual([]);
    SWITCH.HOLDS_UNTIL = false;
    const off = await remember(s, { text: "0.4.9 published to npm.", kind: "fact" });
    expect(off.result["mayNoLongerHold"]).toBeUndefined();
    expect(c.store.eventLog({ name: HOLDS_HINT_SHOWN_EVENT })).toEqual([]);
  });
});

describe("6. recall says it", () => {
  test("the fact's line says what it holds until", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const r = await remember(s, { text: "Loop posts skip zqgemini: its replies are broken.", kind: "fact", settlesWhen: "zqgemini works again" });
    const answer = (await s.call("recall", { question: "zqgemini loop posts", mode: "facts" })).structuredContent["answer"] as string;
    expect(answer).toContain(r.id);
    expect(answer).toContain("holds until zqgemini works again");
    expect(holdsWords("until 0.4.9")).toBe("holds until 0.4.9");
    expect(holdsWords("by Friday")).toBe("holds by Friday");
  });
});

describe("7. session_end entries", () => {
  test("take it the same way", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const r = await s.call("session_end", {
      session: "s-a",
      memories: [{ content: "Loop posts skip Gemini: its replies are broken.", kind: "fact", settlesWhen: "Gemini works again" }],
    });
    expect(r.isError ?? false).toBe(false);
    const entries = (r.structuredContent["memories"] ?? r.structuredContent["outcomes"]) as Record<string, unknown>[];
    const stored = entries.find((o) => o["stored"] === true) ?? {};
    expect(stored["holdsUntil"]).toBe("Gemini works again");
    expect(meta(c, stored["id"] as string)["holdsUntil"]).toBe("Gemini works again");
  });
});

describe("8. the night reads the free-text ones", () => {
  test("offered from the day after, a version, PR or date one never; close marks it, recall says so; nothing offered while off", async () => {
    const c = brain();
    const s = as(c, "s-day", A);
    nextDay(c);
    const rule = await remember(s, { text: "Loop posts skip Gemini: its replies are broken.", kind: "fact", settlesWhen: "Gemini works again" });
    const versioned = await remember(s, { text: "Install the npm tarball by hand.", kind: "fact", settlesWhen: "0.4.9 published" });
    const dated = await remember(s, { text: "The office is closed for the renovation.", kind: "fact", settlesWhen: "until 2026-12-01" });
    nextDay(c);
    const shows = await remember(s, { text: "Gemini answered the loop's test post properly today: its replies work again.", kind: "fact" });

    const night = "s-night";
    recordSession(dir, { sessionId: night, scope: A, phase: "start" });
    SWITCH.HOLDS_UNTIL = false;
    const off = c.reflections.begin({ session: night });
    if (!off.ok) throw new Error(off.reason);
    expect(off.bundle.holdsOpen).toBeUndefined();
    expect(off.instructions).not.toContain("holdsOpen");
    SWITCH.HOLDS_UNTIL = true;

    nextDay(c);
    const begun = c.reflections.begin({ session: night });
    if (!begun.ok) throw new Error(begun.reason);
    expect(begun.bundle.holdsOpen?.map((x) => ({ id: x.id, holdsUntil: x.holdsUntil }))).toEqual([{ id: rule.id, holdsUntil: "Gemini works again" }]);
    expect(begun.instructions).toContain("holdsOpen");
    expect(JSON.stringify(begun.bundle.holdsOpen)).not.toContain(versioned.id);
    expect(JSON.stringify(begun.bundle.holdsOpen)).not.toContain(dated.id);

    const fin = await as(c, night, A).call("reflect", {
      phase: "finish",
      session: night,
      reflection: begun.bundle.reflection,
      entry: "A quiet day; Gemini works again.",
      closeNow: [{ id: rule.id, why: "Gemini works", shows: shows.id }],
    });
    expect(fin.isError ?? false).toBe(false);
    // closeNow never takes one: refused, nothing marked.
    expect(JSON.stringify(fin.structuredContent)).toContain("not-offered");
    expect(holdsMayHaveEnded(c.store).has(rule.id)).toBe(false);
    const fin2 = await as(c, night, A).call("reflect", {
      phase: "finish",
      session: night,
      reflection: begun.bundle.reflection,
      entry: "A quiet day; Gemini works again.",
      close: [rule.id],
    });
    expect(fin2.isError ?? false).toBe(false);
    expect(holdsMayHaveEnded(c.store).has(rule.id)).toBe(true);
    // Nothing changed on the memory.
    expect(meta(c, rule.id)["holdsUntil"]).toBe("Gemini works again");
    expect(c.store.row(rule.id)?.archived).toBe(0);

    const answer = (await s.call("recall", { question: "Gemini loop posts replies", mode: "facts" })).structuredContent["answer"] as string;
    expect(answer).toContain("holds until Gemini works again (the night read that it may have happened");

    // Marked: not offered again.
    nextDay(c);
    const later = c.reflections.begin({ session: night });
    if (!later.ok) throw new Error(later.reason);
    expect(later.bundle.holdsOpen).toBeUndefined();
  });
});

describe("9. review of #1022", () => {
  test("F1: unresolved sent as a word is open: its date phrase stays a trigger, undated", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const r = await remember(s, { text: "Open: the landlord's answer on the lease", kind: "fact", unresolved: "true", settlesWhen: "2026-10-30" });
    expect(meta(c, r.id)["unresolved"]).toBe(true);
    expect(meta(c, r.id)["settlesWhen"]).toBe("2026-10-30");
    expect(meta(c, r.id)["holdsUntil"]).toBeUndefined();
    expect(c.store.row(r.id)?.event_date ?? null).toBeNull();
  });

  test("F2: a revision naming an item the thread moved on from is not dated, as carryThread follows it", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const a = await remember(s, { text: "Open: the landlord's answer on the lease", kind: "fact", unresolved: true });
    const b = await remember(s, { text: "Open: the landlord's answer on the lease, asked again by mail", kind: "fact", updates: a.id });
    expect(meta(c, b.id)["unresolved"]).toBe(true);
    const cc = await remember(s, { text: "Open: the landlord's answer on the lease, asked a third time by phone", kind: "fact", updates: a.id, settlesWhen: "2026-10-31" });
    expect(meta(c, cc.id)["unresolved"]).toBe(true);
    expect(c.store.row(cc.id)?.event_date ?? null).toBeNull();
    expect(meta(c, cc.id)["holdsUntil"]).toBeUndefined();
  });

  test("F4: a write that closes an open item (done, or unresolved: false) keeps no holdsUntil from its trigger", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const item = await remember(s, { text: "Open: 0.4.9 ready to publish", kind: "fact", unresolved: true, settlesWhen: "0.4.9 published" });
    const done = await remember(s, { text: "0.4.9 published to npm.", kind: "fact", updates: item.id, status: "done", settlesWhen: "0.4.9 published" });
    expect(meta(c, done.id)["holdsUntil"]).toBeUndefined();
    expect(done.result["holdsUntil"]).toBeUndefined();
    const item2 = await remember(s, { text: "Open: the site copy review", kind: "fact", unresolved: true, settlesWhen: "#1031 merged" });
    const closed = await remember(s, { text: "The site copy review is finished.", kind: "fact", updates: item2.id, unresolved: false, settlesWhen: "#1031 merged" });
    expect(meta(c, closed.id)["holdsUntil"]).toBeUndefined();
    // A plain done event keeps none either.
    const plain = await remember(s, { text: "Moved the backups to the new disk.", kind: "fact", status: "done", settlesWhen: "the old disk is wiped" });
    expect(meta(c, plain.id)["holdsUntil"]).toBeUndefined();
  });

  test("F5: switch off, a tie between settles-when's version and the item's PR is still settles-when (the old order)", async () => {
    SWITCH.HOLDS_UNTIL = false;
    const c = brain();
    const s = as(c, "s-a", A);
    const item = await remember(s, { text: "Open: ship the #1030 fix", kind: "fact", unresolved: true, settlesWhen: "0.4.9 published" });
    const done = await remember(s, { text: "0.4.9 published to npm; #1030 merged into it.", kind: "fact" });
    expect(JSON.stringify(done.result["mayClose"])).toContain(item.id);
    const shown = c.store.eventLog({ name: "open.close-hint.shown" });
    expect((JSON.parse(shown[0]?.payload ?? "{}") as { rules: string[] }).rules).toEqual(["settles-when"]);
  });

  test("F6/F7: a date phrase not used is said; one in words shows its date on recall", async () => {
    const c = brain();
    const s = as(c, "s-a", A);
    const past = await remember(s, { text: "The library is closed for inventory.", kind: "fact", settlesWhen: "until 2026-08-01" });
    expect(JSON.stringify(past.result["readAs"])).toContain("2026-08-01 is past, so no reminder");
    const sent = await remember(s, { text: "The pool is closed for cleaning.", kind: "fact", settlesWhen: "2026-10-20", eventDate: "2026-10-18" });
    expect(JSON.stringify(sent.result["readAs"])).toContain("eventDate was sent");
    await remember(s, { text: "The zqgym is closed for repairs.", kind: "fact", settlesWhen: "until next Friday" });
    const answer = (await s.call("recall", { question: "zqgym repairs", mode: "facts" })).structuredContent["answer"] as string;
    expect(answer).toContain("· CURRENT · holds until next Friday (09-04)");
  });

  test("F3: the night never offers, nor marks, a rule a later revision settled over", async () => {
    const c = brain();
    const s = as(c, "s-day", A);
    nextDay(c);
    const rule = await remember(s, { text: "Loop posts skip Gemini: its replies are broken.", kind: "fact", settlesWhen: "Gemini works again" });
    const other = await remember(s, { text: "Loop posts skip Grok: its replies are slow.", kind: "fact", settlesWhen: "Grok is faster" });
    nextDay(c);
    const night = "s-night";
    recordSession(dir, { sessionId: night, scope: A, phase: "start" });
    const begun = c.reflections.begin({ session: night });
    if (!begun.ok) throw new Error(begun.reason);
    expect(begun.bundle.holdsOpen?.map((x) => x.id).sort()).toEqual([rule.id, other.id].sort());
    // Revised (how: changed by default) after it was offered: the old row stays live, settled over.
    await remember(s, { text: "Loop posts include Gemini again: its replies work.", kind: "fact", updates: rule.id });
    const fin = await as(c, night, A).call("reflect", { phase: "finish", session: night, reflection: begun.bundle.reflection, entry: "A quiet day.", close: [rule.id] });
    expect(fin.isError ?? false).toBe(false);
    expect(JSON.stringify(fin.structuredContent)).toContain("no-longer-live");
    expect(holdsMayHaveEnded(c.store).has(rule.id)).toBe(false);
    nextDay(c);
    const later = c.reflections.begin({ session: night });
    if (!later.ok) throw new Error(later.reason);
    expect(later.bundle.holdsOpen?.map((x) => x.id)).toEqual([other.id]);
  });
});
