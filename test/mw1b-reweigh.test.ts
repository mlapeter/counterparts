/**
 * MW1b (2026-12-16): THE RE-WEIGH — a one-time, capped offer in the nightly
 * reflection of the memories about me or us written while feelings went
 * unweighed (every feeling at its word's default), for a feeling-now with a
 * level. Through the real doors (the MCP `reflect` tool, begin and finish, as
 * a night child calls it):
 *
 *   - the offer appears, only for the rows it is for, capped a night;
 *   - a levelled answer raises or lowers the weight (MW1a's latest-wins);
 *   - passing changes nothing;
 *   - its feelings do not count toward the night's feelings limit;
 *   - a row offered once is never offered again, and the offer ends.
 *
 * Hermetic: a fresh temp data dir per test, removed after; placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { DREAM_TUNABLES } from "../src/core/dream/index.js";
import { REWEIGH_DONE_KEY, REWEIGH_WINDOW, inReweighWindow, onlyDefaultFeelings, orderReweigh, planReweigh, reweighAsk } from "../src/core/dream/reweigh.js";
import type { ReweighCandidate, ReweighTaper } from "../src/core/dream/reweigh.js";
import { TUNABLES as REMEMBER_TUNABLES } from "../src/core/remember/tunables.js";
import { TUNABLES as PHYSICS, emotionalIntensity } from "../src/core/physics/index.js";
import { stronglyFelt } from "../src/core/sleep/consolidate.js";
import { defaultStrength } from "../src/core/store/index.js";

const D = DREAM_TUNABLES as { REWEIGH_PER_NIGHT: number; REWEIGH_TAPER: ReweighTaper; REWEIGH_TAPER_CAP: number; REWEIGH_RETURN_DAYS: number };
const CAP_WAS = D.REWEIGH_PER_NIGHT;
const TAPER_WAS = { taper: D.REWEIGH_TAPER, cap: D.REWEIGH_TAPER_CAP, days: D.REWEIGH_RETURN_DAYS };
const HOLDS = REMEMBER_TUNABLES as { HOLDS_UNTIL: boolean };
const HOLDS_WAS = HOLDS.HOLDS_UNTIL;
const DAY_MS = 86_400_000;
const SESSION = "s-reweigh";
let root: string;
let dir: string;
/** Calendar day offsets from 2026-11-10, inside the window. */
let dayN = 0;
const clock = (): number => Date.UTC(2026, 10, 10, 12) + dayN * DAY_MS;

beforeEach(() => {
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-reweigh-")));
  dir = join(root, "store");
  dayN = 0;
  lookBackOn = false;
  D.REWEIGH_PER_NIGHT = CAP_WAS;
});

afterEach(() => {
  D.REWEIGH_PER_NIGHT = CAP_WAS;
  D.REWEIGH_TAPER = TAPER_WAS.taper;
  D.REWEIGH_TAPER_CAP = TAPER_WAS.cap;
  D.REWEIGH_RETURN_DAYS = TAPER_WAS.days;
  HOLDS.HOLDS_UNTIL = HOLDS_WAS;
  rmSync(root, { recursive: true, force: true });
});

let lookBackOn = false;
const open = (at: () => number = clock): Counterpart => Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Wren" }, now: at, ...(lookBackOn ? { lookBack: true } : {}) });
const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;
const text = (r: ToolResult): string => r.content.map((b) => ("text" in b ? String(b.text) : "")).join("\n");
const detailOf = (c: Counterpart, rid: string): Record<string, unknown> => JSON.parse(c.store.reflection(rid)?.detail ?? "{}") as Record<string, unknown>;

/** A memory with the given about mark and feelings (left at the word's default unless a strength is given). */
function put(c: Counterpart, body: string, opts: { about?: "me" | "us" | "work"; kind?: "self" | "person" | "fact"; feelings?: { emotion: string; strength?: number }[]; birthDay?: number } = {}): string {
  const birthDay = opts.birthDay ?? 5;
  const id = c.store.put({
    type: "memory",
    kind: opts.kind ?? "self",
    body,
    ...(opts.about === undefined ? { about: "us" } : { about: opts.about }),
    salience: { relevance: 0.6, emotional: 0, predictive: 0.5 },
    physics: { birthDay, lastUsedDay: birthDay },
  });
  const feelings = opts.feelings ?? [{ emotion: "moved" }];
  if (feelings.length > 0) c.store.addFeelings(id, feelings.map((f) => ({ whose: "self", core: "", emotion: f.emotion, ...(f.strength === undefined ? {} : { strength: f.strength }) })), { source: "session" });
  return id;
}

/** One reflection through the MCP door: begin, then (optionally) finish. */
async function reflect(finish?: (s: McpServer, rid: string) => Promise<Record<string, unknown>>): Promise<{ rid: string; begin: string; bundle: string; finished: Record<string, unknown> | null }> {
  const c = open();
  try {
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/shop", registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: "reflection", COUNTERPARTS_NIGHT_RUN: `nrn_reweigh_${String(dayN)}` } });
    const r = await s.call("reflect", { phase: "begin", session: SESSION });
    expect(r.isError ?? false).toBe(false);
    const rid = String(sc(r)["reflection"]);
    const finished = finish === undefined ? null : await finish(s, rid);
    return { rid, begin: text(r), bundle: String(sc(r)["bundle"]), finished };
  } finally {
    c.close();
  }
}

/** The ids the bundle's reweigh section offers, read back from the run's short ids. */
function offeredIn(rid: string, bundle: string): string[] {
  const at = bundle.indexOf("## reweigh");
  if (at < 0) return [];
  const rest = bundle.slice(at).split("\n").slice(1);
  const lines = rest.slice(0, rest.findIndex((l) => !l.startsWith("- ")) < 0 ? rest.length : rest.findIndex((l) => !l.startsWith("- ")));
  const c = open();
  try {
    const aliases = c.reflections.aliasesOf(rid);
    return lines.map((l) => l.slice(2, l.indexOf(" · "))).map((short) => aliases?.resolve(short) ?? short);
  } finally {
    c.close();
  }
}

const intensity = (c: Counterpart, id: string): number => emotionalIntensity(c.store.physicsOf(id));

describe("the pure parts", () => {
  test("the window is calendar dates, from 0.3.10's day up to MW1a's merge", () => {
    expect(inReweighWindow(REWEIGH_WINDOW.FROM)).toBe(true);
    expect(inReweighWindow("2026-09-30")).toBe(false);
    expect(inReweighWindow("2026-12-15")).toBe(true);
    expect(inReweighWindow(REWEIGH_WINDOW.UNTIL)).toBe(false);
    expect(inReweighWindow(null)).toBe(false);
  });

  test("only default feelings: at least one, and every one at its word's default", () => {
    const d = defaultStrength("", "moved");
    expect(onlyDefaultFeelings([])).toBe(false);
    expect(onlyDefaultFeelings([{ strength: d, core: "", emotion: "moved" }])).toBe(true);
    expect(onlyDefaultFeelings([{ strength: d, core: "", emotion: "moved" }, { strength: 0.8, core: "", emotion: "moved" }])).toBe(false);
  });

  test("the order: spaced first, then most used, then oldest; capped", () => {
    const c = (id: string, spaced: boolean, uses: number, createdAt: number) => ({ id, spaced, uses, createdAt });
    expect(orderReweigh([c("a", false, 9, 1), c("b", true, 0, 5), c("c", false, 9, 0), c("d", true, 2, 9)], 3)).toEqual(["d", "b", "c"]);
    expect(orderReweigh([c("a", false, 0, 0)], 0)).toEqual([]);
  });
});

describe("the offer, through the reflect door", () => {
  test("offered only what it is for, capped a night; each once; then it ends", async () => {
    D.REWEIGH_PER_NIGHT = 3;
    const c = open();
    const ids: string[] = [];
    let skip: Record<string, string>;
    try {
      c.store.setMeta("livedDay", "40");
      for (let i = 0; i < 5; i += 1) ids.push(put(c, `Wren and I sat by the kiln on evening ${String(i)} and talked about the long winter.`));
      skip = {
        work: put(c, "Glaze recipe 14 needs two percent more silica at cone six.", { about: "work" }),
        weighed: put(c, "Wren trusted my read of the cones for the first time.", { feelings: [{ emotion: "proud", strength: 0.8 }] }),
        unfelt: put(c, "Wren and I agreed to fire on Sundays.", { feelings: [] }),
        fact: put(c, "The kiln was built by Wren's grandfather.", { kind: "fact" }),
      };
      const core = put(c, "I am the potter's counterpart.");
      c.store.updatePhysics(core, { promotedIdentity: true });
      skip["core"] = core;
      // Deleted in a chat and held: denied everywhere, never offered (nor read).
      const held = put(c, "Wren and I talked about a thing she later deleted.");
      holdForRemoval(c.store, held);
      skip["held"] = held;
    } finally {
      c.close();
    }
    // One learned before the window: never offered.
    const early = open(() => Date.UTC(2026, 8, 25, 12));
    try {
      skip["early"] = put(early, "Wren and I met over a cracked bowl.");
    } finally {
      early.close();
    }

    const n1 = await reflect(async (s, rid) => sc(await s.call("reflect", { phase: "finish", session: SESSION, reflection: rid, entry: "A quiet night." })));
    const first = offeredIn(n1.rid, n1.bundle);
    expect(first.length).toBe(3);
    expect(n1.begin).toContain("reweigh (once each");
    for (const id of first) expect(ids).toContain(id);
    // The bundle prints short ids, so the check is on the offered set, resolved.
    for (const id of Object.values(skip)) expect(first).not.toContain(id);
    const c1 = open();
    try {
      expect(detailOf(c1, n1.rid)["reweigh"]).toEqual({ offered: first, felt: [] });
    } finally {
      c1.close();
    }

    // The next night: only the two not yet offered, though the first three were passed by.
    dayN = 1;
    const n2 = await reflect(async (s, rid) => sc(await s.call("reflect", { phase: "finish", session: SESSION, reflection: rid, entry: "Another quiet night." })));
    const second = offeredIn(n2.rid, n2.bundle);
    expect(second.length).toBe(2);
    expect(second.filter((x) => first.includes(x))).toEqual([]);
    expect(new Set([...first, ...second])).toEqual(new Set(ids));
    for (const id of Object.values(skip)) expect(second).not.toContain(id);

    // The set is exhausted: no section, no ask, no key.
    dayN = 2;
    const n3 = await reflect(async (s, rid) => sc(await s.call("reflect", { phase: "finish", session: SESSION, reflection: rid, entry: "Nothing new." })));
    expect(n3.bundle).not.toContain("## reweigh");
    expect(n3.begin).not.toContain("reweigh (once each");
    const c3 = open();
    try {
      expect(detailOf(c3, n3.rid)["reweigh"]).toBeUndefined();
      // Ran out: marked, so later nights no longer scan for it.
      expect(c3.store.getMeta(REWEIGH_DONE_KEY)).toBe("1");
    } finally {
      c3.close();
    }
  });

  test("a begun reflection left behind does not use its offer up", async () => {
    D.REWEIGH_PER_NIGHT = 2;
    const c = open();
    try {
      for (let i = 0; i < 2; i += 1) put(c, `Wren and I walked to the clay pit on morning ${String(i)}.`);
    } finally {
      c.close();
    }
    const left = await reflect();
    expect(offeredIn(left.rid, left.bundle).length).toBe(2);
    dayN = 1;
    const next = await reflect();
    expect(offeredIn(next.rid, next.bundle).length).toBe(2);
  });

  test("a level raises or lowers the weight, latest wins; a pass changes nothing; none counts toward the feelings limit", async () => {
    D.REWEIGH_PER_NIGHT = 12;
    const c = open();
    const ids: string[] = [];
    const ordinary: string[] = [];
    try {
      c.store.setMeta("livedDay", "40");
      for (let i = 0; i < 3; i += 1) ids.push(put(c, `Wren and I laughed at mug ${String(i)} that came out of the kiln lopsided.`));
      // Memories the reflection may feel the ordinary way: weighed already, so shown (the felt lane) and never offered.
      for (let i = 0; i < 5; i += 1) ordinary.push(put(c, `Wren showed me glaze test ${String(i)} and we argued kindly about it.`, { feelings: [{ emotion: "proud", strength: 0.8 }] }));
    } finally {
      c.close();
    }
    const before = open();
    const was: number[] = [];
    try {
      for (const id of ids) was.push(intensity(before, id));
      for (const id of ids) expect(stronglyFelt(before.store, id, true)).toBe(false);
    } finally {
      before.close();
    }
    const [strong, faint, passed] = ids as [string, string, string];
    const n = await reflect(async (s, rid) =>
      sc(
        await s.call("reflect", {
          phase: "finish",
          session: SESSION,
          reflection: rid,
          entry: "Looking back at the lopsided mugs.",
          feelings: [
            { id: strong, core: "happy", emotion: "joyful", level: "strong", carried_by: "the laugh still lands" },
            { id: faint, core: "happy", emotion: "amused", level: "faint", carried_by: "it has worn thin" },
            // The night's own five, on memories shown in the bundle: all still land.
            ...ordinary.map((id) => ({ id, core: "calm", emotion: "content", strength: 0.4, carried_by: "a good batch" })),
          ],
        }),
      ),
    );
    expect(offeredIn(n.rid, n.bundle).sort()).toEqual([...ids].sort());
    const c2 = open();
    try {
      // Raised past the fast lane and the affect flag; lowered under its default.
      expect(intensity(c2, strong)).toBeGreaterThanOrEqual(0.7);
      expect(stronglyFelt(c2.store, strong, true)).toBe(true);
      expect(intensity(c2, faint)).toBeLessThan(was[1] as number);
      expect(intensity(c2, faint)).toBeLessThan(PHYSICS.CORE_FAST_FEELING);
      // Passed by: exactly as it was, no feeling added.
      expect(intensity(c2, passed)).toBeCloseTo(was[2] as number, 9);
      expect(c2.store.feelingsFor(passed).length).toBe(1);
      const d = detailOf(c2, n.rid);
      expect(d["reweigh"]).toMatchObject({ felt: [strong, faint] });
      // The night's own five all landed beside the two, and are counted apart from them.
      for (const id of ordinary) expect(c2.store.feelingsFor(id).length).toBe(2);
      expect((d["counts"] as Record<string, unknown>)["feelings"]).toBe(5);
    } finally {
      c2.close();
    }
  });

  test("ordinary is a pass: nothing written, the weight as it was, counted apart; MW1's string form is read", async () => {
    const c = open();
    const ids: string[] = [];
    try {
      for (let i = 0; i < 3; i += 1) ids.push(put(c, `Wren and I watched glaze firing ${String(i)} cool through the spy hole.`));
    } finally {
      c.close();
    }
    const before = open();
    const was = ids.map((id) => intensity(before, id));
    before.close();
    const [ord, ordWord, paren] = ids as [string, string, string];
    const n = await reflect(async (s, rid) =>
      sc(
        await s.call("reflect", {
          phase: "finish",
          session: SESSION,
          reflection: rid,
          entry: "The cooling kiln.",
          feelings: [
            // A different word at ordinary would be its default: 0.25 for content, under moved's 0.5.
            { id: ord, core: "calm", emotion: "content", level: "ordinary", carried_by: "still fine" },
            { id: ordWord, core: "calm", emotion: "content (ordinary)", carried_by: "about the same" },
            // MW1's string form in the field: the level read, not left at the default.
            { id: paren, core: "happy", emotion: "joyful (strong)", carried_by: "the spy hole glow" },
          ],
        }),
      ),
    );
    const c2 = open();
    try {
      expect(intensity(c2, ord)).toBeCloseTo(was[0] as number, 9);
      expect(intensity(c2, ordWord)).toBeCloseTo(was[1] as number, 9);
      expect(c2.store.feelingsFor(ord).length).toBe(1);
      expect(c2.store.feelingsFor(ordWord).length).toBe(1);
      const later = c2.store.feelingsFor(paren).filter((f) => f.source === "reflection");
      expect(later.length).toBe(1);
      expect(later[0]?.emotion).toBe("joyful");
      expect(later[0]?.strength).toBeGreaterThanOrEqual(0.7);
      expect(detailOf(c2, n.rid)["reweigh"]).toMatchObject({ felt: [paren], ordinary: [ord, ordWord] });
    } finally {
      c2.close();
    }
  });

  test("a number in the word's parentheses is read: joyful (0.9) is joyful at 0.9, not an unplaced word at the default", async () => {
    const c = open();
    let id = "";
    try {
      id = put(c, "Wren and I lifted the lid on the best firing of the autumn.");
    } finally {
      c.close();
    }
    const n = await reflect(async (s, rid) => sc(await s.call("reflect", { phase: "finish", session: SESSION, reflection: rid, entry: "The best firing.", feelings: [{ id, core: "happy", emotion: "joyful (0.9)", carried_by: "the lid coming up" }] })));
    const c2 = open();
    try {
      const later = c2.store.feelingsFor(id).filter((f) => f.source === "reflection");
      expect(later.length).toBe(1);
      expect(later[0]?.emotion).toBe("joyful");
      expect(later[0]?.strength).toBeCloseTo(0.9, 9);
      expect(detailOf(c2, n.rid)["reweigh"]).toMatchObject({ felt: [id] });
    } finally {
      c2.close();
    }
  });

  test("one held back for tonight's look-back is not the set running out: offered on a later night", async () => {
    lookBackOn = true;
    const c = open();
    let id = "";
    try {
      c.store.setMeta("livedDay", "40");
      id = put(c, "Wren and I lifted the lid on the first firing together.", { birthDay: 5 });
    } finally {
      c.close();
    }
    const n1 = await reflect(async (s, rid) => sc(await s.call("reflect", { phase: "finish", session: SESSION, reflection: rid, entry: "A look back." })));
    const c1 = open();
    try {
      expect((detailOf(c1, n1.rid)["lookBack"] as { offered: string[] } | undefined)?.offered).toEqual([id]);
      expect(detailOf(c1, n1.rid)["reweigh"]).toBeUndefined();
      expect(c1.store.getMeta(REWEIGH_DONE_KEY) ?? null).toBeNull();
    } finally {
      c1.close();
    }
    dayN = 1;
    const n2 = await reflect();
    expect(offeredIn(n2.rid, n2.bundle)).toEqual([id]);
  });

  test("the ask says ordinary is a pass and to read one whole before lowering it", () => {
    expect(reweighAsk(3)).toContain('"ordinary", or leaving one out, is a pass');
    expect(reweighAsk(3)).toContain("read it whole (recall by id)");
  });

  test("off at 0: nothing offered, nothing said, no key", async () => {
    D.REWEIGH_PER_NIGHT = 0;
    const c = open();
    try {
      put(c, "Wren and I sat by the kiln and talked about the long winter.");
    } finally {
      c.close();
    }
    const n = await reflect();
    expect(n.bundle).not.toContain("## reweigh");
    expect(n.begin).not.toContain(reweighAsk(1).slice(0, 30));
  });
});

/** Set the store's lived day (the reflection's `day`), and optionally act on the store first. */
function onDay(day: number, act?: (c: Counterpart) => void): void {
  const c = open();
  try {
    c.store.setMeta("livedDay", String(day));
    act?.(c);
  } finally {
    c.close();
  }
}

/** One night on lived day `day` (a calendar day each), finished with nothing felt: a pass on all. */
async function night(day: number): Promise<{ rid: string; offered: string[]; begin: string; bundle: string }> {
  dayN += 1;
  onDay(day);
  const n = await reflect(async (s, rid) => sc(await s.call("reflect", { phase: "finish", session: SESSION, reflection: rid, entry: "A quiet night." })));
  return { rid: n.rid, offered: offeredIn(n.rid, n.bundle), begin: n.begin, bundle: n.bundle };
}

const detailAt = (rid: string): Record<string, unknown> => {
  const c = open();
  try {
    return detailOf(c, rid);
  } finally {
    c.close();
  }
};
const doneKey = (): string | null => {
  const c = open();
  try {
    return c.store.getMeta(REWEIGH_DONE_KEY) ?? null;
  } finally {
    c.close();
  }
};

describe("the taper (dream.REWEIGH_TAPER), pure", () => {
  const cand = (id: string, spaced: boolean, extra: Partial<ReweighCandidate> = {}): ReweighCandidate => ({ id, spaced, uses: 0, createdAt: Number(id.slice(1)), birthDay: 5, ...extra });
  const base = { cap: 3, taperCap: 1, returnDays: 5, gapDays: 2, heldBack: 0, today: 40, began: null, since: 39 } as const;

  test("flat: the cap, spaced first; ends only when the set is exhausted", () => {
    expect(planReweigh({ ...base, taper: "flat", pool: [cand("u1", false), cand("s2", true), cand("u3", false), cand("u4", false)] }).ids).toEqual(["s2", "u1", "u3"]);
    expect(planReweigh({ ...base, taper: "flat", pool: [] })).toEqual({ ids: [], done: true, markEmpty: false });
    expect(planReweigh({ ...base, taper: "flat", pool: [], heldBack: 1 }).done).toBe(false);
  });

  test("spaced-first: the full cap while a spaced one is left, then the smaller one", () => {
    expect(planReweigh({ ...base, taper: "spaced-first", pool: [cand("u1", false), cand("s2", true), cand("u3", false)] }).ids).toEqual(["s2", "u1", "u3"]);
    expect(planReweigh({ ...base, taper: "spaced-first", pool: [cand("u1", false), cand("u3", false)] }).ids).toEqual(["u1"]);
    expect(planReweigh({ ...base, taper: "spaced-first", pool: [] }).done).toBe(true);
  });

  test("on-return: only an ordinary use since the last reflection, spaced from its making; ends by time or exhaustion", () => {
    const pool = [cand("a1", true, { awakeReturnDay: 39 }), cand("a2", true, { awakeReturnDay: 20 }), cand("r3", true, { awakeReturnDay: null }), cand("n4", false, { birthDay: 39, awakeReturnDay: 40 })];
    expect(planReweigh({ ...base, taper: "on-return", pool })).toEqual({ ids: ["a1"], done: false, markEmpty: true });
    expect(planReweigh({ ...base, taper: "on-return", pool, began: 35 })).toEqual({ ids: [], done: true, markEmpty: false });
    expect(planReweigh({ ...base, taper: "on-return", pool: [] }).done).toBe(true);
  });

  test("could-cross: only the spaced, any return the lane counts; ends by time or exhaustion", () => {
    const pool = [cand("u1", false), cand("s2", true), cand("s3", true)];
    expect(planReweigh({ ...base, taper: "could-cross", pool })).toEqual({ ids: ["s2", "s3"], done: false, markEmpty: true });
    expect(planReweigh({ ...base, taper: "could-cross", pool: [cand("u1", false)] })).toEqual({ ids: [], done: false, markEmpty: true });
    expect(planReweigh({ ...base, taper: "could-cross", pool, began: 35 }).done).toBe(true);
  });
});

describe("the taper, through the reflect door", () => {
  /** n memories in the window at birth day 5, returned on `back` (an ordinary use) when given. */
  function seed(n: number, label: string, back?: number): string[] {
    const ids: string[] = [];
    onDay(40, (c) => {
      for (let i = 0; i < n; i += 1) {
        const id = put(c, `Wren and I ${label} on day ${String(i)} of the long winter.`);
        if (back !== undefined) c.store.reinforce(id, back, "referenced", { cued: true });
        ids.push(id);
      }
    });
    return ids;
  }
  const spacedNow = (id: string): boolean => {
    const c = open();
    try {
      const r = c.store.row(id)!;
      return r.last_return_day !== null && r.last_return_day - r.birth_day >= PHYSICS.CORE_FAST_GAP_DAYS;
    } finally {
      c.close();
    }
  };

  test("spaced-first: full cap while spaced remain, then the taper cap; a return restores the full cap; ends exhausted, none twice", async () => {
    D.REWEIGH_TAPER = "spaced-first";
    D.REWEIGH_PER_NIGHT = 3;
    D.REWEIGH_TAPER_CAP = 1;
    const spaced = seed(2, "glazed the big jar", 30);
    const unspaced = seed(5, "swept the studio");
    for (const id of spaced) expect(spacedNow(id)).toBe(true);
    const n1 = await night(41);
    expect(n1.offered.length).toBe(3);
    expect(new Set(n1.offered.slice(0, 2))).toEqual(new Set(spaced));
    const n2 = await night(42);
    expect(n2.offered.length).toBe(1);
    const left = unspaced.filter((x) => !n1.offered.includes(x) && !n2.offered.includes(x));
    expect(left.length).toBe(3);
    // One of the rest comes back in ordinary use: spaced now, it goes first and the full cap is back.
    onDay(43, (c) => c.store.reinforce(left[2]!, 43, "referenced", { cued: true }));
    const n3 = await night(43);
    expect(n3.offered[0]).toBe(left[2]);
    expect(new Set(n3.offered)).toEqual(new Set(left));
    const all = [...n1.offered, ...n2.offered, ...n3.offered];
    expect(new Set(all).size).toBe(all.length);
    expect(doneKey()).toBeNull();
    const n4 = await night(44);
    expect(n4.offered).toEqual([]);
    expect(detailAt(n4.rid)["reweigh"]).toBeUndefined();
    expect(doneKey()).toBe("1");
  });

  test("on-return: only what came back in ordinary use since the last reflection; a quiet night still counts; a pass changes nothing; ends by time", async () => {
    D.REWEIGH_TAPER = "on-return";
    D.REWEIGH_RETURN_DAYS = 4;
    const old = seed(1, "fired the test tiles", 20);
    const rest = seed(3, "mixed slip");
    const was = (() => {
      const c = open();
      try {
        return rest.map((id) => intensity(c, id));
      } finally {
        c.close();
      }
    })();
    // Night 1: nothing came back since yesterday — an empty offer, written, so the clock starts.
    const n1 = await night(41);
    expect(n1.offered).toEqual([]);
    expect(n1.bundle).not.toContain("## reweigh");
    expect(detailAt(n1.rid)["reweigh"]).toEqual({ offered: [], felt: [] });
    // One comes back in use; another only by a reflection's citation (not an ordinary use).
    onDay(42, (c) => {
      c.store.reinforce(rest[0]!, 42, "referenced", { cued: true });
      c.store.reflectReturn(rest[1]!, 42);
    });
    expect(spacedNow(rest[1]!)).toBe(true);
    const n2 = await night(42);
    expect(n2.offered).toEqual([rest[0]!]);
    // Passed by: the weight is as it was.
    const c2 = open();
    try {
      expect(intensity(c2, rest[0]!)).toBeCloseTo(was[0]!, 9);
      expect(c2.store.feelingsFor(rest[0]!).length).toBe(1);
    } finally {
      c2.close();
    }
    // It came back again: not offered twice.
    onDay(43, (c) => c.store.reinforce(rest[0]!, 43, "referenced", { cued: true }));
    const n3 = await night(43);
    expect(n3.offered).toEqual([]);
    expect(doneKey()).toBeNull();
    // Four lived days after the first night: it ends, though the set is not exhausted.
    onDay(45, (c) => c.store.reinforce(rest[2]!, 45, "referenced", { cued: true }));
    const n4 = await night(45);
    expect(n4.offered).toEqual([]);
    expect(detailAt(n4.rid)["reweigh"]).toBeUndefined();
    expect(doneKey()).toBe("1");
    expect([...n1.offered, ...n2.offered, ...n3.offered, ...n4.offered]).not.toContain(old[0]);
  });

  test("on-return's cap holds through the door: two came back, one offered at cap 1", async () => {
    D.REWEIGH_TAPER = "on-return";
    D.REWEIGH_PER_NIGHT = 1;
    const back = seed(2, "glazed cups", 41);
    seed(1, "cleaned the wheel");
    const n1 = await night(41);
    expect(n1.offered.length).toBe(1);
    expect(back).toContain(n1.offered[0]!);
  });

  test("could-cross: only what is spaced now (a reflection's citation counts), the rest as they come back; ends by time", async () => {
    D.REWEIGH_TAPER = "could-cross";
    D.REWEIGH_RETURN_DAYS = 3;
    const spaced = seed(1, "loaded the kiln", 30);
    const rest = seed(2, "wedged clay");
    const n1 = await night(41);
    expect(n1.offered).toEqual(spaced);
    onDay(42, (c) => c.store.reflectReturn(rest[0]!, 42));
    const n2 = await night(42);
    expect(n2.offered).toEqual([rest[0]!]);
    const n3 = await night(43);
    expect(n3.offered).toEqual([]);
    expect(detailAt(n3.rid)["reweigh"]).toEqual({ offered: [], felt: [] });
    expect(doneKey()).toBeNull();
    const n4 = await night(44);
    expect(n4.offered).toEqual([]);
    expect(doneKey()).toBe("1");
  });

  test("beside FL3's holdsOpen: two sections, two caps, neither crowds the other", async () => {
    HOLDS.HOLDS_UNTIL = true;
    D.REWEIGH_PER_NIGHT = 12;
    const rules: string[] = [];
    onDay(40, (c) => {
      for (let i = 0; i < 8; i += 1) {
        rules.push(c.store.put({ type: "memory", kind: "fact", body: `Firing schedule ${String(i)} skips the north kiln.`, about: "work", meta: { holdsUntil: "the north kiln is relined" }, salience: { relevance: 0.6, emotional: 0, predictive: 0.5 }, physics: { birthDay: 5, lastUsedDay: 5 } }));
      }
    });
    seed(15, "trimmed bowls");
    const section = (bundle: string, head: string): number => {
      const at = bundle.indexOf(`## ${head}`);
      if (at < 0) return 0;
      const lines = bundle.slice(at).split("\n").slice(1);
      const end = lines.findIndex((l) => !l.startsWith("- "));
      return end < 0 ? lines.length : end;
    };
    const on = await night(41);
    expect(section(on.bundle, "reweigh")).toBe(12);
    const holdsWith = section(on.bundle, "holdsOpen");
    expect(holdsWith).toBe(6);
    expect(on.begin).toContain("holdsOpen");
    D.REWEIGH_PER_NIGHT = 0;
    const off = await night(42);
    expect(section(off.bundle, "reweigh")).toBe(0);
    expect(section(off.bundle, "holdsOpen")).toBe(holdsWith);
  });
});
