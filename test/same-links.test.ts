/**
 * "SAME AS" LINKS (S2, 2026-12-20): one thing told twice is linked, never
 * merged. Through the real doors: `remember` and `session_end` (relays point
 * home), `recall` (facts, and a read by id) and the night (`sessionEnd`'s
 * cycle, its links phase). Every pair here is invented.
 *
 * Hermetic: a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer, toolDefinitions } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { SAME_LINK_TUNABLES, relayHolds, sameLinkDecision, sameLinkSweep, wordsTurn } from "../src/core/same-links.js";
import type { SameJudgeOpinion, SameMemory } from "../src/core/sleep/same.js";
import type { Embedder } from "../src/core/store/index.js";
import { RELAYED_BY_META_KEY, RELAYED_FROM_META_KEY } from "../src/core/types.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { expandIds } from "../src/adapters/mcp/deliberate.js";
import { findable } from "./store-fixture.js";

const SCOPE = "/scope/same";
let dir: string;
const open: McpServer[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-same-links-"));
});

afterEach(() => {
  for (const s of open.splice(0)) {
    try {
      s.counterpart.close();
    } catch {
      /* closed already */
    }
  }
  SAME_LINK_TUNABLES.JUDGE = false;
  rmSync(dir, { recursive: true, force: true });
});

/** A bag-of-words embedder: the same words in any order are one vector (so the night nominates the hard pairs too). */
const BOW_DIM = 96;
const bow: Embedder = Object.assign(
  (text: string): number[] | null => {
    const v = new Array<number>(BOW_DIM).fill(0);
    for (const w of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      let h = 2166136261;
      for (let i = 0; i < w.length; i += 1) h = Math.imul(h ^ w.charCodeAt(i), 16777619) >>> 0;
      v[h % BOW_DIM] = (v[h % BOW_DIM] ?? 0) + 1;
    }
    return v;
  },
  { identity: { model: "test-bow", dim: BOW_DIM, rebuild: "inline" as const } },
);

const FILLER: readonly string[] = [
  "Ran the morning loop around the reservoir before breakfast.",
  "The tax filing deadline moved to October this year.",
  "Prefers dense espresso over filter coffee at home.",
  "The garage door opener needs a new battery soon.",
  "The neighbour's cat sits on the fence every evening.",
  "Bought hiking boots that finally fit properly.",
  "The library closes early on Sundays now.",
  "The kitchen tap drips when the pressure is high.",
];

function seat(session: string, opts: { embed?: boolean; observer?: boolean } = {}): McpServer {
  const s = openServer({ dir, session, scope: SCOPE, ...(opts.embed === true ? { embed: bow } : {}), ...(opts.observer === true ? { observer: true } : {}) });
  findable(s.counterpart.store);
  open.push(s);
  return s;
}

function seed(s: McpServer): void {
  for (const body of FILLER) s.counterpart.store.put({ type: "memory", kind: "fact", body });
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  return (await s.call("remember", { kind: "fact", ...args })).structuredContent;
}

async function facts(s: McpServer, question: string): Promise<string> {
  return String((await s.call("recall", { question, mode: "facts" })).structuredContent["answer"]);
}

function metaOf(s: McpServer, id: string): Record<string, unknown> {
  return JSON.parse(s.counterpart.store.row(id)?.meta ?? "{}") as Record<string, unknown>;
}

function sameOf(s: McpServer, id: string): string[] {
  return (s.counterpart.store.sameLinksOf([id]).get(id) ?? []).map((l) => l.other);
}

async function night(s: McpServer, session: string): Promise<{ linked: readonly { later: string; earlier: string; why: string }[]; skipped: Readonly<Record<string, number>>; examined: number }> {
  const report = await s.counterpart.sessionEnd({ date: "2026-12-20", budgetBytes: 9_000, session });
  const phase = report.cycle?.phases.find((p) => p.phase === "links");
  expect(phase?.status).toMatch(/^ran/);
  return { linked: report.cycle?.linked ?? [], skipped: phase?.skipped ?? {}, examined: phase?.examined ?? 0 };
}

/**
 * Lap 4's near-copy failure shapes, invented: each pair differs in a way the
 * checker's tokens did not see. `night`: why the night leaves it unlinked when
 * two seats write it with no relay. The word-order pair never reaches the words'
 * look there: the write's own retelling already settles it `changed` (master's
 * behaviour, untouched), so the night finds it tied.
 */
const LAP4: readonly { name: string; a: string; b: string; word: string; night: string }[] = [
  { name: "word order", a: "Kim moved the zqstand meeting from Tuesday to Thursday at 10:00.", b: "Kim moved the zqstand meeting from Thursday to Tuesday at 10:00.", word: "zqstand", night: "linked:contradiction" },
  { name: "on/off", a: "The zqbarn porch light stays on after 22:00 tonight.", b: "The zqbarn porch light stays off after 22:00 tonight.", word: "zqbarn", night: "words:turning-word" },
  { name: "almost", a: "The zqimport migration of 4,000 rows is done for the archive.", b: "The zqimport migration of 4,000 rows is almost done for the archive.", word: "zqimport", night: "words:turning-word" },
  { name: "his/her", a: "Sam left his zqkeys at the corner cafe at 14:00.", b: "Sam left her zqkeys at the corner cafe at 14:00.", word: "zqkeys", night: "words:turning-word" },
];

describe("relays point home (remember, session_end)", () => {
  test("a relay carries the original's id and its relayer in meta, is linked at birth, and the speaker stays as sent", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const orig = await remember(a, { text: "The zqharbor ferry leaves at 7:40 from pier two.", saidBy: "owner" });
    const b = seat("sess_seat_b", { embed: true });
    const relay = await remember(b, { text: "Relayed by seat A: the zqharbor ferry leaves at 7:40 from pier two.", saidBy: "owner", relayedFrom: orig["id"] });
    expect(relay["stored"]).toBe(true);
    const id = String(relay["id"]);
    expect(metaOf(b, id)[RELAYED_FROM_META_KEY]).toBe(orig["id"]);
    expect(metaOf(b, id)[RELAYED_BY_META_KEY]).toBe("sess_seat_b");
    expect(sameOf(b, id)).toEqual([String(orig["id"])]);
    expect(sameOf(b, String(orig["id"]))).toEqual([id]);
    // Who said it is untouched on both sides.
    expect(b.counterpart.store.row(id)?.said_by).toBe("owner");
    expect(b.counterpart.store.row(String(orig["id"]))?.said_by).toBe("owner");
    // Recall shows both, side by side, each marked; nothing is folded (the words differ).
    const answer = await facts(b, "zqharbor ferry");
    expect(answer).toContain("The zqharbor ferry leaves at 7:40 from pier two.");
    expect(answer).toContain("Relayed by seat A: the zqharbor ferry leaves at 7:40 from pier two.");
    expect(answer).toContain(`same as ${String(orig["id"])} (both shown)`);
    expect(answer).toContain(`same as ${id} (both shown)`);
    expect(answer).not.toContain("also heard via");
    // A read by id names the other.
    const byId = JSON.stringify((await b.call("recall", { ids: [id] })).structuredContent);
    expect(byId).toContain(`same as ${String(orig["id"])}`);
  });

  test("a session_end entry relays too", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const orig = await remember(a, { text: "The zqroof inspection found two cracked tiles." });
    const b = seat("sess_seat_b", { embed: true });
    const out = (await b.call("session_end", { memories: [{ content: "Seat A said the zqroof inspection found two cracked tiles.", kind: "fact", relayedFrom: orig["id"] }] })).structuredContent;
    const entry = (out["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>;
    expect(entry["stored"]).toBe(true);
    expect(metaOf(b, String(entry["id"]))[RELAYED_FROM_META_KEY]).toBe(orig["id"]);
    expect(sameOf(b, String(entry["id"]))).toEqual([String(orig["id"])]);
  });

  test("an id that names nothing, or the relayer's own memory, is dropped and said; the memory is kept unlinked", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const unknown = await remember(a, { text: "The zqgate code changed this week.", relayedFrom: "mem_000000000000" });
    expect(unknown["stored"]).toBe(true);
    expect(JSON.stringify(unknown)).toContain("relayed-from-unknown");
    expect(sameOf(a, String(unknown["id"]))).toEqual([]);
    expect(metaOf(a, String(unknown["id"]))[RELAYED_FROM_META_KEY]).toBeUndefined();
    const own = await remember(a, { text: "The zqgate code is posted by the door.", relayedFrom: unknown["id"] });
    expect(own["stored"]).toBe(true);
    expect(JSON.stringify(own)).toContain("relayed-from-own");
    expect(sameOf(a, String(own["id"]))).toEqual([]);
  });

  test("a memory held for removal, or removed by the owner, is never relayed to: dropped and said, no link row", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const held = await remember(a, { text: "The zqvault pin is in the blue folder." });
    const gone = await remember(a, { text: "The zqlocker combo is under the desk mat." });
    holdForRemoval(a.counterpart.store, String(held["id"]));
    ownerRemoval(a.counterpart.store, { targetId: String(gone["id"]), actor: "owner", reason: "test", requestedAt: 0 });
    const b = seat("sess_seat_b", { embed: true });
    for (const id of [held["id"], gone["id"]]) {
      const r = await remember(b, { text: `Seat A passed on a note about the zqdrawer ${String(id).slice(-4)}.`, relayedFrom: id });
      expect(r["stored"]).toBe(true);
      expect(JSON.stringify(r)).toContain("relayed-from-unknown");
      expect(metaOf(b, String(r["id"]))[RELAYED_FROM_META_KEY]).toBeUndefined();
      expect(sameOf(b, String(r["id"]))).toEqual([]);
      expect(sameOf(b, String(id))).toEqual([]);
    }
  });

  test("claude.ai's tool list does not offer the field; Claude Code's does", () => {
    const chat = JSON.stringify(toolDefinitions(CLAUDE_AI_HOST));
    expect(chat).not.toContain("relayedFrom");
    expect(JSON.stringify(toolDefinitions(false))).toContain("relayedFrom");
  });
});

describe("recall: a link never hides words; only a true near-copy folds", () => {
  test("the same words in the same order fold: one result, the other named as also heard", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const orig = await remember(a, { text: "The zqvan oil change is booked for Friday." });
    const b = seat("sess_seat_b", { embed: true });
    const relay = await remember(b, { text: "the zqvan oil change is booked for friday", relayedFrom: orig["id"] });
    expect(relay["stored"]).toBe(true);
    const answer = await facts(b, "zqvan oil change");
    expect(answer).toContain("also heard via session sess_sea");
    const lines = answer.split("\n").filter((l) => /^\d+\. /.test(l));
    expect(lines.length).toBe(1);
  });

  test("the fold keeps the original as the head, whichever ranked first", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const orig = await remember(a, { text: "Zqtruck tyres were rotated at the garage." });
    const b = seat("sess_seat_b", { embed: true });
    const relay = await remember(b, { text: "zqtruck tyres were rotated at the garage", relayedFrom: orig["id"] });
    const answer = await facts(b, "zqtruck tyres");
    const head = answer.split("\n").find((l) => /^1\. /.test(l)) ?? "";
    expect(head).toContain(String(orig["id"]));
    expect(answer).toContain(`also heard via session sess_sea, same words · ${String(relay["id"])}`);
  });

  for (const shape of LAP4) {
    test(`lap 4's ${shape.name} sent as a relay: not linked, said, kept with where it came from; the contradiction check still runs`, async () => {
      const a = seat("sess_seat_a", { embed: true });
      seed(a);
      const one = await remember(a, { text: shape.a });
      const b = seat("sess_seat_b", { embed: true });
      const two = await remember(b, { text: shape.b, relayedFrom: one["id"] });
      expect(two["stored"]).toBe(true);
      expect(JSON.stringify(two)).toContain("relayed-from-differs");
      expect(metaOf(b, String(two["id"]))[RELAYED_FROM_META_KEY]).toBe(one["id"]);
      expect(sameOf(b, String(two["id"]))).toEqual([]);
      // Not excluded from the write's own checks: the pair is flagged (or settled) as it would be with no relay.
      expect((b.counterpart.store.contradictionsOf([String(one["id"])]).get(String(one["id"])) ?? []).length).toBeGreaterThan(0);
      const answer = await facts(b, shape.word);
      expect(answer).not.toContain("same as");
      expect(answer).not.toContain("also heard via");
    });
  }

  for (const [name, x, y] of [
    ["a swap behind a lead-in", "Kim moved the zqstandup from Tuesday to Thursday.", "Relayed by seat A: Kim moved the zqstandup from Thursday to Tuesday."],
    ["if turned into or", "Call the zqbank if the transfer fails.", "Call the zqbank or the transfer fails."],
    // Quoted, then retold: the shared words come in order, but some are said twice.
    ["a quoted question then a correction", "Alex owes Sam 40 dollars for the zqconcert tickets.", "Alex owes Sam? Correction: Sam owes Alex 40 dollars for the zqconcert tickets."],
    ["an earlier telling then 'actually'", "Kim moved the zqstandup from Tuesday to Thursday.", "Seat A wrote Kim moved the zqstandup from Tuesday to Thursday; actually Kim moved the zqstandup from Thursday to Tuesday."],
    ["the old state then the new", "The zqferry leaves at 7:40 from pier two.", "The zqferry leaves at 7:40 from pier two; starting Monday the zqferry leaves from pier five."],
    // A new clause with no word said twice: past the short lead-in or tail a relay may add.
    ["a new clause added", "The zqferry leaves at 7:40 from pier two.", "The zqferry leaves at 7:40 from pier two; the crossing is cancelled today."],
    ["words added inside the telling", "The zqferry leaves at 7:40 from pier two.", "The zqferry no longer leaves at 7:40 from pier two."],
  ] as const) {
    test(`${name}, sent as a relay: not linked, said`, async () => {
      const a = seat("sess_seat_a", { embed: true });
      seed(a);
      const one = await remember(a, { text: x });
      const b = seat("sess_seat_b", { embed: true });
      const two = await remember(b, { text: y, relayedFrom: one["id"] });
      expect(two["stored"]).toBe(true);
      expect(JSON.stringify(two)).toContain("relayed-from-differs");
      expect(sameOf(b, String(two["id"]))).toEqual([]);
    });
  }

  for (const [field, orig, relay, relayScope] of [
    ["kind", { kind: "fact" }, { kind: "skill" }, SCOPE],
    ["open state", { unresolved: true }, {}, SCOPE],
    ["folder", {}, {}, "/scope/same-other"],
  ] as const) {
    test(`the same words with another ${field} do not fold: both shown`, async () => {
      const a = seat("sess_seat_a", { embed: true });
      seed(a);
      const one = await remember(a, { text: "Ring the zqclinic about the zqlab results.", ...orig });
      const b = openServer({ dir, session: "sess_seat_b", scope: relayScope, embed: bow });
      findable(b.counterpart.store);
      open.push(b);
      const two = await remember(b, { text: "ring the zqclinic about the zqlab results", ...relay, relayedFrom: one["id"] });
      expect(sameOf(b, String(two["id"]))).toEqual([String(one["id"])]);
      const answer = await facts(b, "zqclinic zqlab results");
      expect(answer).not.toContain("also heard via");
      expect(answer).toContain(`same as ${String(one["id"])} (both shown)`);
      expect(answer).toContain(`same as ${String(two["id"])} (both shown)`);
    });
  }

  test("a read by id under the night's fence never names a partner closed to it", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const one = await remember(a, { text: "The zqferry timetable changes on the first of the month." });
    const b = seat("sess_seat_b", { embed: true });
    const two = await remember(b, { text: "Seat A says: the zqferry timetable changes on the first of the month.", relayedFrom: one["id"] });
    expect(sameOf(b, String(two["id"]))).toEqual([String(one["id"])]);
    const open1 = JSON.stringify(expandIds(b.counterpart, [String(two["id"])], { sessionId: "sess_night" }));
    expect(open1).toContain(`same as ${String(one["id"])}`);
    const fenced = JSON.stringify(expandIds(b.counterpart, [String(two["id"])], { sessionId: "sess_night", closed: new Set([String(one["id"])]) }));
    expect(fenced).not.toContain(String(one["id"]));
  });

  test("a correction sent as a relay (another day) is not linked, and the later state is still read", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const one = await remember(a, { text: "The zqdentist appointment is on Tuesday at 3pm." });
    const b = seat("sess_seat_b", { embed: true });
    const two = await remember(b, { text: "The zqdentist appointment is on Thursday at 3pm.", relayedFrom: one["id"] });
    expect(JSON.stringify(two)).toContain("relayed-from-differs");
    expect(sameOf(b, String(two["id"]))).toEqual([]);
    expect((b.counterpart.store.contradictionsOf([String(one["id"])]).get(String(one["id"])) ?? []).length).toBeGreaterThan(0);
  });
});

describe("recall pages: a linked pair never moves an id across pages", () => {
  test("with more matches than a page, every result is shown on exactly one page, the low-ranked partner included", async () => {
    const a = seat("sess_seat_a");
    seed(a);
    const W = ["amber", "birch", "cobalt", "delta", "ember", "fjord", "garnet", "harbor", "indigo", "juniper", "kestrel", "lagoon", "maple", "nectar", "onyx", "pepper", "quartz", "raven", "sorrel", "thistle", "umber", "violet", "willow", "xenon", "yarrow", "zinnia", "acorn", "bramble", "cedar", "dune", "elm", "fern", "grove", "heath"];
    for (let i = 0; i < 34; i += 1) {
      const x = W[i] as string;
      const y = W[(i * 7 + 3) % W.length] as string;
      a.counterpart.store.put({ type: "memory", kind: "fact", body: `The zqpage ledger for ${x} and ${y} accounts was checked by ${x}team after the ${y}review.` });
    }
    const orig = await remember(a, { text: "zqpage ledger closed." });
    const b = seat("sess_seat_b");
    const relay = await remember(b, {
      text: "Seat A passed this on late in the day, after the long review of every other account and the reconciliation of the older statements, and after several unrelated checks: the zqpage ledger is closed now.",
      relayedFrom: orig["id"],
    });
    const seen: string[] = [];
    for (let page = 1; page <= 6; page += 1) {
      const out = (await b.call("recall", { question: "zqpage ledger", mode: "facts", page })).structuredContent;
      const ids = (out["ids"] as string[] | undefined) ?? [];
      const answer = String(out["answer"]);
      const bodies = answer.split("\n").filter((l) => /^\d+\. /.test(l)).map((l) => /· (mem_[0-9a-f]+) ·/.exec(l)?.[1] ?? "").filter((id) => ids.includes(id));
      seen.push(...bodies);
      if (page >= Number(out["pages"])) break;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toContain(String(orig["id"]));
    expect(seen).toContain(String(relay["id"]));
    expect(seen.length).toBe(36);
  });
});

describe("three tellings of one thing", () => {
  test("a third telling near-identical to the second is not retold over it (the retelling, not only the slot detector, spares the family)", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const A = await remember(a, { text: "Seat notes: the zqkiln firing finished at 1200 degrees on the second shelf this afternoon." });
    const b = seat("sess_seat_b", { embed: true });
    const B = await remember(b, { text: "The zqkiln firing finished at 1200 degrees on the second shelf this afternoon.", relayedFrom: A["id"] });
    const c = seat("sess_seat_c", { embed: true });
    const C = await remember(c, { text: "the zqkiln firing finished at 1200 degrees on the second shelf this afternoon", relayedFrom: A["id"] });
    expect(sameOf(c, String(B["id"]))).toEqual([String(A["id"])]);
    expect(sameOf(c, String(C["id"]))).toEqual([String(A["id"])]);
    expect(C["retold"]).toBeUndefined();
    for (const x of [A, B, C]) expect(c.counterpart.store.contradictionsOf([String(x["id"])]).get(String(x["id"])) ?? []).toEqual([]);
  });

  for (const shape of ["star", "chain"] as const) {
    test(`a third relay (${shape}) is never settled over the second: all three shown, on exactly one page each`, async () => {
      const a = seat("sess_seat_a", { embed: true });
      seed(a);
      const A = await remember(a, { text: "The zqgarden hose was fixed at the north tap on Sunday." });
      const b = seat("sess_seat_b", { embed: true });
      const B = await remember(b, { text: "Seat A says: the zqgarden hose was fixed at the north tap on Sunday.", relayedFrom: A["id"] });
      const c = seat("sess_seat_c", { embed: true });
      const C = await remember(c, { text: "Relayed by B: seat A says: the zqgarden hose was fixed at the north tap on Sunday.", relayedFrom: shape === "star" ? A["id"] : B["id"] });
      const ids = [A, B, C].map((x) => String(x["id"]));
      for (const id of ids) expect(c.counterpart.store.contradictionsOf([id]).get(id) ?? []).toEqual([]);
      const seen: string[] = [];
      for (let page = 1; page <= 5; page += 1) {
        const out = (await c.call("recall", { question: "zqgarden hose", mode: "facts", page })).structuredContent;
        const shown = (out["ids"] as string[] | undefined) ?? [];
        const answer = String(out["answer"]);
        seen.push(...answer.split("\n").filter((l) => /^\d+\. /.test(l)).map((l) => /· (mem_[0-9a-f]+) ·/.exec(l)?.[1] ?? "").filter((id) => shown.includes(id)));
        if (page >= Number(out["pages"])) break;
      }
      expect(new Set(seen).size).toBe(seen.length);
      for (const id of ids) expect(seen).toContain(id);
    });
  }
});

describe("the night links, never merges", () => {
  test("a near-copy another seat wrote is linked; both stay live and both are shown", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const one = await remember(a, { text: "The zqboiler service visit is confirmed for Friday at 9:30." });
    const b = seat("sess_seat_b", { embed: true });
    const two = await remember(b, { text: "The zqboiler service visit is confirmed for Friday at 9:30, per the plumber." });
    const { linked } = await night(b, "sess_seat_b");
    expect(linked.map((l) => [l.later, l.earlier])).toEqual([[String(two["id"]), String(one["id"])]]);
    for (const id of [one["id"], two["id"]]) expect(b.counterpart.store.row(String(id))?.archived).toBe(0);
    const answer = await facts(b, "zqboiler service");
    expect(answer).toContain(`same as ${String(one["id"])} (both shown)`);
    expect(answer).toContain("per the plumber");
    // A second night lays nothing new.
    const again = await b.counterpart.sessionEnd({ date: "2026-12-21", budgetBytes: 9_000, session: "sess_seat_b" });
    expect(again.cycle?.linked ?? []).toEqual([]);
    expect(sameOf(b, String(one["id"]))).toEqual([String(two["id"])]);
  });

  for (const shape of LAP4) {
    test(`lap 4's ${shape.name}, written by two seats: not linked by arithmetic, both still shown`, async () => {
      const a = seat("sess_seat_a", { embed: true });
      seed(a);
      const one = await remember(a, { text: shape.a });
      const b = seat("sess_seat_b", { embed: true });
      const two = await remember(b, { text: shape.b });
      const { linked, skipped } = await night(b, "sess_seat_b");
      expect(linked).toEqual([]);
      expect(skipped[shape.night]).toBe(1);
      expect(sameOf(b, String(one["id"]))).toEqual([]);
      for (const id of [one["id"], two["id"]]) expect(b.counterpart.store.row(String(id))?.archived).toBe(0);
    });
  }

  test("a swap behind a lead-in, written by two seats: not linked", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const one = await remember(a, { text: "Kim moved the zqstandup from Tuesday to Thursday at 10:00." });
    const b = seat("sess_seat_b", { embed: true });
    await remember(b, { text: "Relayed by seat A: Kim moved the zqstandup from Thursday to Tuesday at 10:00." });
    const { linked, skipped } = await night(b, "sess_seat_b");
    expect(linked).toEqual([]);
    expect((skipped["words:order"] ?? 0) + (skipped["linked:contradiction"] ?? 0)).toBeGreaterThanOrEqual(1);
    expect(sameOf(b, String(one["id"]))).toEqual([]);
  });

  test("a quoted question then a correction, written by two seats: not linked", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const one = await remember(a, { text: "Alex owes Sam 40 dollars for the zqconcert tickets." });
    const b = seat("sess_seat_b", { embed: true });
    await remember(b, { text: "Alex owes Sam? Correction: Sam owes Alex 40 dollars for the zqconcert tickets." });
    const { linked } = await night(b, "sess_seat_b");
    expect(linked).toEqual([]);
    expect(sameOf(b, String(one["id"]))).toEqual([]);
  });

  test("a side held for removal is never linked by the night", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const one = await remember(a, { text: "The zqboiler service visit is confirmed for Friday at 9:30." });
    const b = seat("sess_seat_b", { embed: true });
    const two = await remember(b, { text: "The zqboiler service visit is confirmed for Friday at 9:30, per the plumber." });
    holdForRemoval(b.counterpart.store, String(one["id"]));
    const { linked } = await night(b, "sess_seat_b");
    expect(linked).toEqual([]);
    expect(sameOf(b, String(two["id"]))).toEqual([]);
  });

  test("same-second batch siblings from one seat get no link: a lesson and a to-do written in one session_end", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    const out = (
      await a.call("session_end", {
        memories: [
          { content: "Lesson: the zqdeploy check must run before the zqdeploy push, every time.", kind: "insight" },
          { content: "To do: run the zqdeploy check before the zqdeploy push next time.", kind: "fact", unresolved: true },
          { content: "The zqdeploy check runs before the zqdeploy push.", kind: "fact" },
          { content: "The zqdeploy check runs before the zqdeploy push.", kind: "fact", title: "zqdeploy order" },
        ],
      })
    ).structuredContent;
    const ids = (out["outcomes"] as Record<string, unknown>[]).map((o) => String(o["id"]));
    const { linked, skipped } = await night(a, "sess_seat_a");
    expect(linked).toEqual([]);
    // Nominated, and refused as siblings: not merely never seen.
    expect(skipped["batch-sibling"] ?? 0).toBeGreaterThanOrEqual(1);
    for (const id of ids) {
      if (id === "undefined") continue;
      expect(sameOf(a, id)).toEqual([]);
    }
  });

  test("under observer the night counts and writes nothing", async () => {
    const a = seat("sess_seat_a", { embed: true });
    seed(a);
    await remember(a, { text: "The zqfence repair visit is confirmed for Monday at 9:30." });
    const b = seat("sess_seat_b", { embed: true });
    const two = await remember(b, { text: "The zqfence repair visit is confirmed for Monday at 9:30, per the contractor." });
    b.counterpart.close();
    open.splice(open.indexOf(b), 1);
    const obs = seat("sess_seat_b", { embed: true, observer: true });
    const store = obs.counterpart.store;
    const would = sameLinkSweep(store, { day: store.livedDay(), apply: false, budget: 10 });
    expect(would.linked.map((l) => l.later)).toEqual([String(two["id"])]);
    expect(sameOf(obs, String(two["id"]))).toEqual([]);
    expect(store.events("store.observer.standdown").length).toBe(0);
  });
});

describe("the link decision (pure)", () => {
  const at = Date.UTC(2026, 11, 20, 10, 0, 0);
  const mem = (id: string, body: string, session: string, createdAt: number): SameMemory => ({
    id,
    type: "memory",
    kind: "fact",
    source: "authored",
    title: null,
    body,
    saidBy: null,
    folder: SCOPE,
    session,
    createdAt,
    eventDay: null,
    people: [],
    updates: null,
    experience: false,
  });
  const judge = (verdict: SameJudgeOpinion["verdict"], decidedBy: string): SameJudgeOpinion => ({ verdict, confidence: "high", keep: null, decidedBy });
  const relayA = mem("mem_a00000000001", "Release 2.1 is out on the registry; the smoke install passed on the clean box.", "sess_x", at);
  const relayB = mem("mem_b00000000001", "2.1 is out on the registry (seat X): smoke install passed on the clean box, relayed to the owner, with PR 88 merged too.", "sess_y", at + 600_000);

  test("judge off by default; a judge reading is used only when one is handed in", () => {
    expect(SAME_LINK_TUNABLES.JUDGE).toBe(false);
    const off = sameLinkDecision({ a: relayA, b: relayB, cosine: 0.86, linkedBy: null }, null);
    expect(off.link).toBe(false);
    expect(sameLinkDecision({ a: relayA, b: relayB, cosine: 0.86, linkedBy: null }, [judge("merge", "same-event"), judge("merge", "same-fact-union")])).toEqual({ link: true, why: "judge:relay" });
    expect(sameLinkDecision({ a: relayA, b: relayB, cosine: 0.86, linkedBy: null }, [judge("apart", "bundle")])).toEqual({ link: true, why: "judge:bundle" });
    expect(sameLinkDecision({ a: relayA, b: relayB, cosine: 0.86, linkedBy: null }, [judge("apart", "different-topic")]).link).toBe(false);
  });

  test("batch siblings never link, whatever a judge says", () => {
    const x = mem("mem_c00000000001", "Lesson: run the check before the push.", "sess_z", at);
    const y = mem("mem_c00000000002", "To do: run the check before the push.", "sess_z", at + 400);
    expect(sameLinkDecision({ a: x, b: y, cosine: 0.97, linkedBy: null }, [judge("merge", "same-event"), judge("merge", "same-event")])).toEqual({ link: false, why: "batch-sibling" });
  });

  test("the words' last look: reordered words or a turning word never link on arithmetic", () => {
    for (const shape of LAP4) {
      const x = mem("mem_d00000000001", shape.a, "sess_x", at);
      const y = mem("mem_d00000000002", shape.b, "sess_y", at + 60_000);
      expect(wordsTurn(x, y)).not.toBeNull();
      // Arithmetic alone would have linked it (a clean near-copy); the words' last look stops it.
      const d = sameLinkDecision({ a: x, b: y, cosine: 0.99, linkedBy: null }, null);
      expect(d.link).toBe(false);
      expect(d.why).toMatch(/^words:/);
    }
    // A lead-in one side adds is no shield: the shared words' own order is read.
    const lead1 = mem("mem_g00000000001", "Kim moved the zqstandup from Tuesday to Thursday.", "sess_x", at);
    const lead2 = mem("mem_g00000000002", "Relayed by seat A: Kim moved the zqstandup from Thursday to Tuesday.", "sess_y", at + 60_000);
    expect(wordsTurn(lead1, lead2)).toBe("words:order");
    const or1 = mem("mem_g00000000003", "Call the zqbank if the transfer fails.", "sess_x", at);
    const or2 = mem("mem_g00000000004", "Call the zqbank or the transfer fails.", "sess_y", at + 60_000);
    expect(wordsTurn(or1, or2)).toBe("words:turning-word");
    const q1 = mem("mem_g00000000007", "Alex owes Sam 40 dollars for the zqconcert tickets.", "sess_x", at);
    const q2 = mem("mem_g00000000008", "Alex owes Sam? Correction: Sam owes Alex 40 dollars for the zqconcert tickets.", "sess_y", at + 60_000);
    expect(wordsTurn(q1, q2)).toBe("words:retold");
    expect(sameLinkDecision({ a: q1, b: q2, cosine: 0.95, linkedBy: null }, null).link).toBe(false);
    // The relay's bound: a short lead-in or tail links, a new clause or an insertion does not.
    const f0 = mem("mem_h00000000001", "The zqferry leaves at 7:40 from pier two.", "sess_x", at);
    const said = (body: string): string => relayHolds(mem("mem_h00000000002", body, "sess_y", at + 60_000), f0).why;
    expect(said("From seat A, relayed: the zqferry leaves at 7:40 from pier two.")).toBe("relay");
    expect(said("The zqferry leaves at 7:40 from pier two, as seat A was told by the owner.")).toBe("relay");
    expect(said("The zqferry leaves at 7:40 from pier two; the crossing is cancelled today.")).toBe("words:added");
    expect(said("The zqferry leaves at 7:40 from pier two, as seat A was told late by the owner during the evening call.")).toBe("words:added");
    // A harmless lead-in or tail passes.
    const ok1 = mem("mem_g00000000005", "Kim moved the zqstandup from Tuesday to Thursday.", "sess_x", at);
    const ok2 = mem("mem_g00000000006", "Relayed by seat A: Kim moved the zqstandup from Tuesday to Thursday, per the calendar.", "sess_y", at + 60_000);
    expect(wordsTurn(ok1, ok2)).toBeNull();
    const n1 = mem("mem_f00000000001", "Note 3736: lagoon onyx raven alpha delta garnet item 36.", "sess_x", at);
    const n2 = mem("mem_f00000000002", "Note 36: lagoon onyx raven alpha delta garnet item 36.", "sess_y", at + 60_000);
    expect(wordsTurn(n1, n2)).toBe("words:number");
    expect(sameLinkDecision({ a: n1, b: n2, cosine: 0.97, linkedBy: null }, null).link).toBe(false);
    const x = mem("mem_e00000000001", "The boiler visit is confirmed for the morning slot.", "sess_x", at);
    const y = mem("mem_e00000000002", "The boiler visit is confirmed for the morning slot, per the plumber.", "sess_y", at + 60_000);
    expect(wordsTurn(x, y)).toBeNull();
  });
});
