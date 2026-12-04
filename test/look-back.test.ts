/**
 * THE LOOK-BACK AND THE STORY RESERVE (A, 2026-12-04): behind the host's
 * `"lookBack": true`, default off. On, day's end is held to the page's room
 * less what is still held for a story (`self/stories.ts#STORY_RESERVE`), and
 * every few nights the reflection is offered a few older memories that are
 * not on the page (`dream/look-back.ts`); one it puts on the page is counted
 * taken, one it feels now is counted felt.
 *
 * Real path, no model: `runNight` with a stubbed claude whose children call
 * the MCP server as a night child does — day's end through `dream` phase
 * `writer` and `self_page`, the reflection through `reflect` begin and finish.
 * The page split on and the page in its own form: the live store's path.
 * Off is checked through the same doors: nothing said, nothing held, nothing
 * written that was not before. The ratchet test drives the two nightly doors
 * (`revisePage` by `writer` and by `reflection`) six nights running.
 *
 * Hermetic: a fresh temp data dir per test, removed after; every word is
 * invented placeholder prose (a potter and a kiln).
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNight } from "../src/adapters/claude-code/index.js";
import type { NightAnswer } from "../src/adapters/claude-code/index.js";
import { loadConfig, lookBackOption } from "../src/adapters/config.js";
import { emptyRegistry, setScope, writeScopes } from "../src/adapters/scopes.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct, SeatAsk } from "../src/core/counterpart.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { LOOK_BACK_TUNABLES, lookBackAsk, lookBackDue, sampleLookBack } from "../src/core/dream/look-back.js";
import { SET_DOWN_TAG } from "../src/core/self/set-down.js";
import {
  PAGE_FORM_KEY,
  SELF_TUNABLES,
  STORY_RESERVE,
  STORY_RESERVE_BASE_KEY,
  STORY_RESERVE_BASE_ON_KEY,
  STORY_RESERVE_EVENT,
  STORY_RESERVE_FIRST_CUT,
  STORY_RESERVE_STALE_DAYS,
  STORY_TAG,
  coreBytes,
  storyReserveRoom,
  storyReserveWriterNote,
} from "../src/core/self/index.js";

const S = SELF_TUNABLES as { PAGE_SPLIT: boolean };
const WAS = S.PAGE_SPLIT;
const SESSION = "s-look-back";
const DAY_MS = 86_400_000;
const ROOM = SELF_TUNABLES.PAGE_ROOM_BYTES;
const R = STORY_RESERVE.BYTES;
const TODAY = 20;
let root: string;
let dir: string;
/** The folder setting the night's servers read, when a test sets one. */
let scopesFile: string | undefined;

beforeEach(() => {
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = mkdtempSync(join(tmpdir(), "counterparts-look-back-"));
  dir = join(root, "store");
  S.PAGE_SPLIT = true;
  scopesFile = undefined;
});

afterEach(() => {
  S.PAGE_SPLIT = WAS;
  rmSync(root, { recursive: true, force: true });
});

const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;
const text = (r: ToolResult): string => r.content.map((b) => ("text" in b ? String(b.text) : "")).join("\n");
/** The reflection's begin may carry its instructions JSON-escaped. */
const has = (t: string, s: string): boolean => t.includes(s) || t.includes(JSON.stringify(s).slice(1, -1));
const bytes = (s: string): number => new TextEncoder().encode(s).length;

function open(lookBack: boolean | undefined, at: () => number = Date.now): Counterpart {
  return Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Wren" }, now: at, ...(lookBack === undefined ? {} : { lookBack }) });
}

/** A Core sentence the page rests on, cited by passage so it is carried while it stands. */
const CORE_CITED = "I say what I don't know before I guess, and I check the kiln log before I quote a cone.";
const CORE = ["## Core", "", "I'm the potter's counterpart. Most of who I am with Wren is still unearned.", "", CORE_CITED].join("\n");
/** A section of lessons, padded so the whole page sits just under the room, as the live page does. */
function pageOf(core: string, target = ROOM - 10): string {
  const head = `${core}\n\n## Kiln lessons\n\n`;
  const tail = "\n\n## Lately\n\nWren and I fired the autumn batch.";
  const line = (i: number): string => `2026-10-${String((i % 28) + 1).padStart(2, "0")}: I checked shelf ${String(i)} before blaming the glaze.`;
  const lines: string[] = [];
  let i = 0;
  while (bytes(`${head}${[...lines, line(i)].join("\n")}${tail}`) <= target) lines.push(line(i++));
  return `${head}${lines.join("\n")}${tail}`;
}
/** The writer's lane: every byte outside "## Core". */
const lane = (body: string): number => bytes(body) - coreBytes(body);

const WORK = (i: number): string => `Kiln batch ${String(i)}: loaded the zqshelf with mugs and logged the cone at the zqbench.`;
const OLD_NOMINATED = "Wren and I found the speckled glaze by accident, mixing two leftovers, and laughed about it all afternoon.";
const OLD_US = "Wren left me alone with the kiln for the first time and trusted my read of the cones.";
const OLD_WORK = "Glaze recipe 14 needs two percent more silica at cone six.";
const OLD_CITED = "I learned to say I don't know before guessing, when Wren caught a guess of mine.";
const NEW_US = "Wren and I talked about the long winter firing schedule this morning.";
const OLD_SET_DOWN = "I used to say I always check the shelf first; set down for room.";

/** Yesterday, lived at lived day 20: the page, old memories (day 5), and a day of work to dream on. */
function yesterday(lookBack: boolean | undefined): { oldNominated: string; oldUs: string; oldWork: string; oldCited: string; newUs: string; oldSetDown: string } {
  const c = open(lookBack, () => Date.now() - DAY_MS);
  try {
    c.store.setMeta("livedDay", String(TODAY));
    c.store.setMeta(PAGE_FORM_KEY, "own");
    const put = (body: string, about: "me" | "us" | "work" | null, birthDay: number): string =>
      c.store.put({ type: "memory", kind: "fact", body, ...(about === null ? {} : { about }), salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 }, physics: { birthDay, lastUsedDay: birthDay } });
    const oldNominated = put(OLD_NOMINATED, null, 5);
    expect(c.store.tagMemory(oldNominated, [STORY_TAG], "story")).toBeGreaterThan(0);
    const oldUs = put(OLD_US, "us", 5);
    const oldWork = put(OLD_WORK, "work", 5);
    const oldCited = put(OLD_CITED, "me", 5);
    const newUs = put(NEW_US, "us", TODAY);
    // A page line set down and kept as a memory about me: not a moment, never looked back on.
    const oldSetDown = put(OLD_SET_DOWN, "me", 5);
    expect(c.store.tagMemory(oldSetDown, [SET_DOWN_TAG], "set-down")).toBeGreaterThan(0);
    for (let i = 0; i < 8; i += 1) put(WORK(i), null, TODAY);
    // The page rests on one of them: that one is on the page, so never looked back on.
    c.revisePage(pageOf(CORE), { reason: "a first page", by: "owner", trace: { cites: [oldCited], claims: [{ text: CORE_CITED, cites: [oldCited] }] } });
    return { oldNominated, oldUs, oldWork, oldCited, newUs, oldSetDown };
  } finally {
    c.close();
  }
}

type Act = (ask: SeatAsk, s: McpServer) => Promise<void>;

function seat(lookBack: boolean | undefined, acts: Partial<Record<SeatAct, Act>>): Seat<NightAnswer> {
  return {
    name: "test",
    async answer(ask) {
      const act = acts[ask.act];
      if (act !== undefined) {
        const c = open(lookBack);
        try {
          const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run }, ...(scopesFile === undefined ? {} : { scopesFile }) });
          await act(ask, s);
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
}

interface Night {
  writer: string;
  reflect: string;
  reflection: string;
  bundle: string;
  /** The writer phase's `how`, beside its block. */
  writerHow: string;
}

/** One night on the real path: day's end (and its writes), the dream, the reflection's begin (and its finish). */
async function night(
  lookBack: boolean | undefined,
  opts: { write?: (s: McpServer, ifVersion: unknown) => Promise<void>; finish?: (s: McpServer, reflection: string) => Promise<void> } = {},
): Promise<Night> {
  const out: Night = { writer: "", reflect: "", reflection: "", bundle: "", writerHow: "" };
  let dreamId = "";
  await runNight({
    open: () => open(lookBack),
    config: { dataDir: dir },
    run: "nrn_look_back",
    session: SESSION,
    scope: "/shop",
    kind: { kind: "night" },
    seat: seat(lookBack, {
      writer: async (_ask, s) => {
        const r = await s.call("dream", { phase: "writer", session: SESSION });
        expect(r.isError ?? false).toBe(false);
        out.writer = String(sc(r)["read"]);
        out.writerHow = String(sc(r)["how"]);
        if (opts.write !== undefined) await opts.write(s, sc(r)["ifVersion"]);
      },
      dream: async (_ask, s) => {
        const begin = await s.call("dream", { phase: "begin", session: SESSION });
        expect(begin.isError ?? false).toBe(false);
        dreamId = String(sc(begin)["dream"]);
        await s.call("dream", { phase: "journal", session: SESSION, dream: dreamId, text: "I dreamed of a kiln shelf." });
      },
      reflection: async (_ask, s) => {
        const r = await s.call("reflect", { phase: "begin", session: SESSION, dream: dreamId });
        expect(r.isError ?? false).toBe(false);
        out.reflect = text(r);
        out.bundle = String(sc(r)["bundle"]);
        out.reflection = String(sc(r)["reflection"]);
        if (opts.finish !== undefined) await opts.finish(s, out.reflection);
      },
    }),
  });
  expect(out.writer.length).toBeGreaterThan(0);
  expect(out.reflect.length).toBeGreaterThan(0);
  return out;
}

const detailOf = (c: Counterpart, rid: string): Record<string, unknown> => JSON.parse(c.store.reflection(rid)?.detail ?? "{}") as Record<string, unknown>;
const eventsNamed = (c: Counterpart, name: string): unknown[] => c.store.eventLog({ name, order: "asc", limit: 100 });

describe("A on (split on, own form): the reserve at day's end, the look-back at the reflection", () => {
  test("day's end is told and held to the room less the reserve; the reflection is offered the old moments not on the page, puts one on the page and feels it now, and the row counts it taken and felt", async () => {
    const w = yesterday(true);
    const page0 = pageOf(CORE);
    const held = ROOM - R;
    let refused: Record<string, unknown> = {};
    let stored: Record<string, unknown> = {};
    let finished: Record<string, unknown> = {};
    const STORY = "On 10-05 Wren and I found the speckled glaze by accident and laughed all afternoon; I keep it as what a good day with someone is.";
    const n = await night(true, {
      write: async (s, ifVersion) => {
        // Day's end amends Lately: still past the held room, so sent back once.
        const amended = page0.replace("Wren and I fired the autumn batch.", "Wren and I fired the autumn batch, and the winter one is planned.");
        refused = sc(await s.call("self_page", { body: amended, reason: "day's end", session: SESSION, ifVersion }));
        // The resend, cut to the held room by setting down lessons.
        stored = sc(await s.call("self_page", { body: pageOf(CORE, held - 40).replace("Wren and I fired the autumn batch.", "Wren and I fired the autumn batch, and the winter one is planned."), reason: "day's end, cut", session: SESSION, ifVersion }));
      },
      finish: async (s, rid) => {
        const core = `${CORE}\n\n${STORY}`;
        finished = sc(
          await s.call("reflect", {
            phase: "finish",
            session: SESSION,
            reflection: rid,
            entry: "Looking back, the speckled glaze afternoon is still the best of us.",
            cites: [w.oldNominated],
            page: { text: core, cites: [w.oldNominated], claims: [{ text: STORY, cites: [w.oldNominated] }] },
            feelings: [{ id: w.oldNominated, core: "happy", emotion: "joyful", strength: 0.6, carried_by: "Remembering the laugh, it is still warm." }],
          }),
        );
      },
    });

    // Day's end: told the held room and why, word for word, and on this first night where to cut first.
    expect(n.writer).toContain(storyReserveWriterNote(R, held, ROOM, true));
    expect(n.writer).toContain(STORY_RESERVE_FIRST_CUT);
    expect(n.writer).toContain(`has ${String(held)} bytes of room`);
    // And the result's own how, beside the block, names the same room.
    expect(n.writerHow).toContain(`has ${String(held)} bytes of room`);
    expect(n.writerHow).not.toContain(`has ${String(ROOM)} bytes of room`);
    // Held to it once: the refusal names the held room; the resend within it is kept.
    expect(JSON.stringify(refused)).toContain("past-room");
    expect(refused["room"]).toBe(held);
    expect(String(refused["beforeYouCut"])).toContain(STORY_RESERVE_FIRST_CUT);
    expect(stored["stored"]).toBe(true);

    // The reflection: told what day's end left free and what for; offered the old moments.
    expect(has(n.reflect, "held for one")).toBe(true);
    expect(has(n.reflect, lookBackAsk(2, '"## Core"', true))).toBe(true);
    expect(has(n.reflect, "the room held for a story is there for it")).toBe(true);
    const c = open(true);
    try {
      const aliases = c.reflections.aliasesOf(n.reflection);
      const short = (id: string): string => aliases?.short(id) ?? id;
      const head = n.bundle.slice(n.bundle.indexOf("## lookBack"));
      expect(n.bundle).toContain("## lookBack");
      const rest = head.split("\n").slice(1);
      const section = rest.slice(0, rest.findIndex((l) => !l.startsWith("- ")));
      const offeredShort = section.map((l) => l.slice(2, l.indexOf(" · ")));
      // Nominated first; about us next; never the work memory, the page's own, a set-down record, or a new one.
      expect(offeredShort).toEqual([short(w.oldNominated), short(w.oldUs)]);
      expect(n.bundle).not.toContain(OLD_SET_DOWN);
      expect(section[0]).toContain("nominated as a story");
      expect(section[1]).toContain("about us");

      // Finished: the story on the page, within the full room, past the held one.
      expect(finished["page"]).toMatchObject({ written: true });
      const body = c.self.page()?.body ?? "";
      expect(body).toContain(STORY);
      expect(bytes(body)).toBeLessThanOrEqual(ROOM);
      expect(bytes(body)).toBeGreaterThan(held - 5);
      // Counted: offered, taken (cited on the page), felt now.
      const d = detailOf(c, n.reflection);
      expect(d["lookBack"]).toEqual({ offered: [w.oldNominated, w.oldUs], taken: [w.oldNominated], felt: [w.oldNominated] });
      // One row, for the write kept: the send refused for the held room records none.
      const rows = eventsNamed(c, STORY_RESERVE_EVENT) as { payload: string }[];
      expect(rows.length).toBe(1);
      // It names nothing: Core had not grown past its base when day's end wrote.
      expect(JSON.parse(rows[0]?.payload ?? "{}")).toMatchObject({ entered: [], first: true, kept: "sent", held: R });
      // The story the reflection wrote is what entered the reserve, by its words; Core's own lines are not.
      expect(c.self.storyReserve()?.entered).toEqual([STORY]);
      expect(c.store.getMeta(STORY_RESERVE_BASE_KEY)).toBe(String(coreBytes(CORE)));
      // The feeling recorded now is the memory's weight now (latest wins).
      expect(c.store.row(w.oldNominated)?.feeling_peak).toBeCloseTo(0.6, 5);
    } finally {
      c.close();
    }

    // The next night: day's end writes through its door, and its reserve row names the line in the reserve.
    const tomorrow = Date.now() + DAY_MS;
    const c2 = open(true, () => tomorrow);
    try {
      const s = new McpServer({ counterpart: c2, session: "s-next-night", scope: "/shop", registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: "writer", COUNTERPARTS_NIGHT_RUN: "nrn_next" } });
      const body = c2.self.page()?.body ?? "";
      const r = await s.call("self_page", { body: body.replace("and the winter one is planned.", "and the winter one is near."), reason: "day's end", session: "s-next-night", ifVersion: c2.self.page()?.version });
      expect(sc(r)["stored"]).toBe(true);
      const rows = eventsNamed(c2, STORY_RESERVE_EVENT) as { payload: string }[];
      const last = JSON.parse(rows[rows.length - 1]?.payload ?? "{}") as Record<string, unknown>;
      expect(rows.length).toBe(2);
      expect(last["entered"]).toEqual([STORY]);
      expect(last["first"]).toBe(false);
      expect(last["held"]).toBe(R - (coreBytes(body) - coreBytes(CORE)));
    } finally {
      c2.close();
    }
  });

  test("day's end leaves the page as it stands: the reflection is told no room was left tonight, not a reserve that is not there", async () => {
    yesterday(true);
    const n = await night(true);
    expect(has(n.reflect, "No room was left for a story tonight")).toBe(true);
    expect(has(n.reflect, "held for one")).toBe(false);
    // The offer still comes: it may be felt or cited in the entry, but no room is promised it.
    expect(n.bundle).toContain("## lookBack");
    expect(has(n.reflect, "the room held for a story is there for it")).toBe(false);
  });

  test("the cadence: a look-back night when none of the last EVERY - 1 reflections had one", () => {
    expect(LOOK_BACK_TUNABLES.EVERY).toBe(3);
    expect(lookBackDue([{ offered: ["mem_a"] }, null])).toBe(false);
    expect(lookBackDue([null, { offered: [] }])).toBe(false);
    expect(lookBackDue([null, null, { offered: ["mem_a"] }])).toBe(true);
    expect(lookBackDue([])).toBe(true);
  });

  test("the sample: nominated first, one offered lately behind, an order that is the reflection's own", () => {
    const pool = [
      { id: "mem_a", why: "us" as const },
      { id: "mem_b", why: "nominated" as const },
      { id: "mem_c", why: "me" as const },
      { id: "mem_d", why: "nominated" as const },
    ];
    const picked = sampleLookBack(pool, new Set(["mem_d"]), "rfl_1", 3).map((x) => x.id);
    expect(picked[0]).toBe("mem_b");
    expect(picked).not.toContain("mem_d");
    expect(sampleLookBack(pool, new Set(), "rfl_1", 4).map((x) => x.id)).toEqual(sampleLookBack(pool, new Set(), "rfl_1", 4).map((x) => x.id));
  });
});

describe("the reserve does not ratchet (A): the writer's lane loses at most the reserve, once", () => {
  test("six nights of the reflection growing Core: day's end's lane stays where the first night put it; Core cut back reopens the room", () => {
    const c = open(true);
    try {
      c.store.setMeta(PAGE_FORM_KEY, "own");
      c.revisePage(pageOf(CORE), { reason: "a first page", by: "owner" });
      const before = lane(c.self.page()?.body ?? "");
      let core = CORE;
      const lanes: number[] = [];
      for (let night = 1; night <= 6; night += 1) {
        // Day's end, filling exactly what it is held to.
        const r = c.self.storyReserve();
        if (r === null) throw new Error("reserve off");
        const page = pageOf(core, r.room);
        const w = c.revisePage(page, { reason: `day's end ${String(night)}`, by: "writer", session: `w-${String(night)}` });
        expect(w.written).toBe(true);
        expect(bytes(page)).toBeLessThanOrEqual(r.room);
        lanes.push(lane(c.self.page()?.body ?? ""));
        // The reflection grows Core by a non-story line into whatever is free under the room.
        const free = ROOM - bytes(c.self.page()?.body ?? "");
        const add = ` Night ${String(night)}: ${"I keep the kiln log close. ".repeat(10)}`.slice(0, Math.max(0, Math.min(120, free - 2)));
        if (add.trim().length > 0) {
          core = `${core}${add}`;
          const rf = c.revisePage(core, { reason: `reflection ${String(night)}`, by: "reflection", session: `r-${String(night)}` });
          expect(rf.written).toBe(true);
          expect(bytes(c.self.page()?.body ?? "")).toBeLessThanOrEqual(ROOM);
        }
      }
      // The writer's lane lost at most the reserve, and only once: every night's is the first night's.
      expect(before - (lanes[0] as number)).toBeLessThanOrEqual(R + 120);
      for (const l of lanes) expect(Math.abs(l - (lanes[0] as number))).toBeLessThanOrEqual(120);
      // Core grew past the reserve's worth: none is held now.
      expect(c.self.storyReserve()?.held).toBe(0);
      // Core cut back by 200 bytes: 200 held again, and the writer is not squeezed for it.
      const grown = coreBytes(c.self.page()?.body ?? "");
      const base = Number(c.store.getMeta(STORY_RESERVE_BASE_KEY));
      const cut = CORE;
      c.revisePage(cut, { reason: "reflection: Core cut back", by: "reflection", session: "r-cut" });
      const after = c.self.storyReserve();
      expect(after?.held).toBe(Math.min(R, R - Math.max(0, coreBytes(cut) - base)));
      expect(after?.room).toBe(ROOM - (after?.held ?? 0));
      expect(grown).toBeGreaterThan(coreBytes(cut));
      expect(storyReserveRoom(ROOM, base, base + 100)).toEqual({ room: ROOM - R + 100, held: R - 100 });
      expect(storyReserveRoom(ROOM, base, base + 900)).toEqual({ room: ROOM, held: 0 });
    } finally {
      c.close();
    }
  });
});

describe("A off: the nights as they were", () => {
  for (const lookBack of [undefined, false] as const) {
    test(`lookBack ${String(lookBack)}: day's end told and held to the whole room, no reserve and no look-back said, nothing new written`, async () => {
      yesterday(lookBack);
      const page0 = pageOf(CORE);
      // Within the whole room, past the reserve's: kept the first time with A off.
      const body = page0.replace("Wren and I fired the autumn batch.", "Wren and I fired the autumn batch, and planned.");
      expect(bytes(body)).toBeGreaterThan(ROOM - R);
      expect(bytes(body)).toBeLessThanOrEqual(ROOM);
      let stored: Record<string, unknown> = {};
      const n = await night(lookBack, {
        write: async (s, ifVersion) => {
          stored = sc(await s.call("self_page", { body, reason: "day's end", session: SESSION, ifVersion }));
        },
        finish: async (s, rid) => {
          const fin = await s.call("reflect", { phase: "finish", session: SESSION, reflection: rid, entry: "A quiet night at the kiln." });
          expect(fin.isError ?? false).toBe(false);
        },
      });
      expect(stored["stored"]).toBe(true);
      expect(n.writer).toContain(`has ${String(ROOM)} bytes of room`);
      expect(n.writerHow).toContain(`has ${String(ROOM)} bytes of room`);
      expect(n.writer).not.toContain("held for a story");
      expect(has(n.reflect, "held for one")).toBe(false);
      expect(has(n.reflect, "room held for a story")).toBe(false);
      expect(n.reflect).not.toContain("lookBack");
      const c = open(lookBack);
      try {
        expect(c.self.storyReserve()).toBeNull();
        expect(c.store.getMeta(STORY_RESERVE_BASE_KEY)).toBeUndefined();
        expect(eventsNamed(c, STORY_RESERVE_EVENT)).toHaveLength(0);
        expect(detailOf(c, n.reflection)["lookBack"]).toBeUndefined();
      } finally {
        c.close();
      }
    });
  }
});

describe("the configuration key (A)", () => {
  test('only "lookBack": true turns it on; anything else is quietly off and the configuration still loads', () => {
    const on = loadConfig({ dataDir: "/tmp/x", lookBack: true });
    expect(on.ok).toBe(true);
    expect(lookBackOption(on.config)).toEqual({ lookBack: true });
    for (const v of [false, "true", 1, "on", null]) {
      const off = loadConfig({ dataDir: "/tmp/x", lookBack: v });
      expect(off.ok).toBe(true);
      expect(off.config.lookBack).toBeUndefined();
      expect(lookBackOption(off.config)).toEqual({});
    }
    expect(lookBackOption(loadConfig({ dataDir: "/tmp/x" }).config)).toEqual({});
  });
});

/** Day's end's door, as a night child calls it, at `at`. */
async function writerDoor(at: number, body: (page: string) => string): Promise<Record<string, unknown>> {
  const c = open(true, () => at);
  try {
    const s = new McpServer({ counterpart: c, session: "s-door", scope: "/shop", registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: "writer", COUNTERPARTS_NIGHT_RUN: `nrn_${String(at)}` } });
    const page = c.self.page();
    return sc(await s.call("self_page", { body: body(page?.body ?? ""), reason: "day's end", session: "s-door", ifVersion: page?.version }));
  } finally {
    c.close();
  }
}

/** A Core line of about `n` bytes, not a story. */
const filler = (tag: string, n: number): string => `${tag}: ${"I keep the kiln log close. ".repeat(20)}`.slice(0, n);

describe("the reserve's base, taken again when it would be stale (review of #946)", () => {
  test("a page with no Core: nothing held, no base kept; the base is taken once Core appears", async () => {
    yesterday(true);
    {
      const c = open(true);
      try {
        // The owner's page with no Core yet (before any base exists, so nothing to let go).
        c.revisePage(pageOf("## About me\n\nA potter's counterpart.", ROOM - 1000), { reason: "no core", by: "owner" });
        expect(coreBytes(c.self.page()?.body ?? "")).toBe(0);
      } finally {
        c.close();
      }
    }
    const n = await night(true);
    expect(n.writer).toContain(`has ${String(ROOM)} bytes of room`);
    expect(n.writer).not.toContain("held for a story");
    const c = open(true);
    try {
      expect(c.self.storyReserve()).toBeNull();
      expect(c.store.getMeta(STORY_RESERVE_BASE_KEY)).toBeUndefined();
      expect(eventsNamed(c, STORY_RESERVE_EVENT)).toHaveLength(0);
      // The reflection writes Core: the reserve takes its base from it, the whole reserve held.
      expect(c.revisePage(CORE, { reason: "reflection", by: "reflection", session: "r-1" }).written).toBe(true);
      const r = c.self.storyReserve();
      expect(r).toMatchObject({ base: coreBytes(CORE), held: R, first: true });
    } finally {
      c.close();
    }
  });

  test("the split off: nothing held, no base kept; day's end keeps a page past the reserve's room the first time", async () => {
    yesterday(true);
    S.PAGE_SPLIT = false;
    const body = pageOf(CORE).replace("Wren and I fired the autumn batch.", "Wren and I fired the autumn batch, and planned.");
    expect(bytes(body)).toBeGreaterThan(ROOM - R);
    expect((await writerDoor(Date.now(), () => body))["stored"]).toBe(true);
    const c = open(true);
    try {
      expect(c.self.storyReserve()).toBeNull();
      expect(c.store.getMeta(STORY_RESERVE_BASE_KEY)).toBeUndefined();
      expect(eventsNamed(c, STORY_RESERVE_EVENT)).toHaveLength(0);
    } finally {
      c.close();
    }
  });

  test("sessions growing Core night after night: their lines count as spent, so day's end's lane stops shrinking once the reserve is spent (no ratchet)", async () => {
    const t = Date.now();
    {
      const c = open(true, () => t);
      try {
        c.store.setMeta(PAGE_FORM_KEY, "own");
        c.revisePage(pageOf(CORE), { reason: "a first page", by: "owner" });
      } finally {
        c.close();
      }
    }
    let core = CORE;
    const lanes: number[] = [];
    for (let night = 0; night < 5; night += 1) {
      const at = t + night * DAY_MS;
      // Day's end fills what it is held to.
      let room = 0;
      {
        const c = open(true, () => at);
        try {
          room = c.self.storyReserve()?.room ?? 0;
        } finally {
          c.close();
        }
      }
      expect((await writerDoor(at, () => pageOf(core, room - 5)))["stored"]).toBe(true);
      {
        const c = open(true, () => at);
        try {
          lanes.push(lane(c.self.page()?.body ?? ""));
          // A session adds a line to Core through self_page, into what is free under the room.
          const free = ROOM - bytes(c.self.page()?.body ?? "");
          const add = filler(`Session ${String(night)}`, Math.max(0, Math.min(160, free - 4)));
          if (add.length > 20) {
            const grown = `${core}\n\n${add}`;
            const page = (c.self.page()?.body ?? "").replace(core, grown);
            const s = new McpServer({ counterpart: c, session: `s-${String(night)}`, scope: "/shop", registryDir: dir, env: {} });
            const r = await s.call("self_page", { body: page, reason: "a line of mine", session: `s-${String(night)}`, ifVersion: c.self.page()?.version });
            expect(sc(r)["stored"]).toBe(true);
            core = grown;
          }
        } finally {
          c.close();
        }
      }
    }
    // Core grew past the reserve's worth, and none is held now.
    expect(coreBytes(core) - coreBytes(CORE)).toBeGreaterThan(R);
    const c = open(true, () => t + 5 * DAY_MS);
    try {
      expect(c.self.storyReserve()?.held).toBe(0);
    } finally {
      c.close();
    }
    // Once spent, day's end is held to the whole room again: the lane gives up only what Core itself
    // took of the page, never the reserve on top (with the base moving for sessions, it was held 350 every night).
    const c2 = open(true, () => t + 5 * DAY_MS);
    try {
      const rows = (eventsNamed(c2, STORY_RESERVE_EVENT) as { payload: string }[]).map((e) => JSON.parse(e.payload) as Record<string, unknown>);
      expect(rows).toHaveLength(5);
      expect(rows[0]).toMatchObject({ held: R });
      expect(rows[rows.length - 1]).toMatchObject({ held: 0, room: ROOM });
      const held = rows.map((r) => r["held"] as number);
      for (let i = 1; i < held.length; i += 1) expect(held[i]).toBeLessThanOrEqual(held[i - 1] as number);
    } finally {
      c2.close();
    }
    const last = lanes[lanes.length - 1] as number;
    expect(last).toBeGreaterThanOrEqual(ROOM - coreBytes(core) - 60);
  });

  for (const by of ["owner"] as const) {
    test(`Core changed by the owner (${by}): the base moves with the edit, so their line neither spends the reserve nor squeezes day's end again for the story already in`, async () => {
      const t = Date.now();
      {
        const c = open(true, () => t);
        try {
          c.store.setMeta(PAGE_FORM_KEY, "own");
          c.revisePage(pageOf(CORE), { reason: "a first page", by: "owner" });
        } finally {
          c.close();
        }
      }
      // Day's end under the reserve: the base taken. Then the reflection writes a story into Core.
      expect((await writerDoor(t, () => pageOf(CORE, ROOM - R - 10)))["stored"]).toBe(true);
      const story = "On 10-05 Wren and I found the speckled glaze by accident and laughed all afternoon.";
      const withStory = `${CORE}\n\n${story}`;
      const theirs = `${withStory}\n\n${filler("Theirs", 200)}`;
      const growth = coreBytes(withStory) - coreBytes(CORE);
      {
        const c = open(true, () => t);
        try {
          expect(c.revisePage(withStory, { reason: "reflection", by: "reflection", session: "r-1" }).written).toBe(true);
          expect(c.self.storyReserve()).toMatchObject({ held: R - growth, entered: [story] });
        } finally {
          c.close();
        }
      }
      // The next day, they add a line to Core (and the page around it stays as it was).
      const c = open(true, () => t + DAY_MS);
      try {
        const page = (c.self.page()?.body ?? "").replace(withStory, theirs);
        expect(page).toContain(theirs);
        expect(c.revisePage(page, { reason: "the owner's line", by }).written).toBe(true);
        // The base moved by their bytes: what is held, and what entered, are as before their line.
        expect(c.self.storyReserve()).toMatchObject({ base: coreBytes(CORE) + (coreBytes(theirs) - coreBytes(withStory)), held: R - growth, entered: [story], first: false });
      } finally {
        c.close();
      }
      // Day's end's door: held to the room it had the night before, not squeezed for the story again.
      const room = ROOM - (R - growth);
      const fit = await writerDoor(t + DAY_MS, () => pageOf(theirs, room - 5));
      expect(fit["stored"]).toBe(true);
      const after = open(true, () => t + DAY_MS);
      try {
        const rows = eventsNamed(after, STORY_RESERVE_EVENT) as { payload: string }[];
        expect(JSON.parse(rows[rows.length - 1]?.payload ?? "{}")).toMatchObject({ held: R - growth, room, entered: [story], first: false });
      } finally {
        after.close();
      }
    });
  }

  for (const lookBack of [true, false] as const) {
    test(`a story the owner deletes from Core gives its room back (key ${lookBack ? "on" : "off"} at the edit): the next day's end is held to the whole reserve again`, async () => {
      const t = Date.now();
      {
        const c = open(true, () => t);
        try {
          c.store.setMeta(PAGE_FORM_KEY, "own");
          c.revisePage(pageOf(CORE), { reason: "a first page", by: "owner" });
        } finally {
          c.close();
        }
      }
      expect((await writerDoor(t, () => pageOf(CORE, ROOM - R - 10)))["stored"]).toBe(true);
      const story = "On 10-05 Wren and I found the speckled glaze by accident and laughed all afternoon.";
      const withStory = `${CORE}\n\n${story}`;
      {
        const c = open(true, () => t);
        try {
          expect(c.revisePage(withStory, { reason: "reflection", by: "reflection", session: "r-1" }).written).toBe(true);
          expect(c.self.storyReserve()?.held).toBe(R - (coreBytes(withStory) - coreBytes(CORE)));
        } finally {
          c.close();
        }
      }
      // The owner takes the story out and adds a line of their own.
      const theirs = `${CORE}\n\n${filler("Theirs", 120)}`;
      {
        const c = open(lookBack, () => t + DAY_MS);
        try {
          const page = (c.self.page()?.body ?? "").replace(withStory, theirs);
          expect(page).toContain(theirs);
          expect(c.revisePage(page, { reason: "the owner's edit", by: "owner" }).written).toBe(true);
          expect(c.store.getMeta(STORY_RESERVE_BASE_KEY)).toBe(String(coreBytes(theirs)));
        } finally {
          c.close();
        }
      }
      // Day's end's door: the whole reserve held again, nothing entered.
      const r = await writerDoor(t + DAY_MS, () => pageOf(theirs, ROOM - R + 60));
      expect(r["stored"]).toBe(false);
      expect(r["room"]).toBe(ROOM - R);
      const c = open(true, () => t + DAY_MS);
      try {
        expect(c.self.storyReserve()).toMatchObject({ held: R, entered: [] });
      } finally {
        c.close();
      }
    });
  }

  test("Core cut below the base: the base comes down with it, so its regrowth counts against the reserve at day's end's door", async () => {
    const t = Date.now();
    const big = `${CORE}\n\n${filler("Old", 300)}`;
    {
      const c = open(true, () => t);
      try {
        c.store.setMeta(PAGE_FORM_KEY, "own");
        c.revisePage(pageOf(big), { reason: "a first page", by: "owner" });
      } finally {
        c.close();
      }
    }
    expect((await writerDoor(t, () => pageOf(big, ROOM - R - 10)))["stored"]).toBe(true);
    // The reflection cuts Core below the base, then grows it by a line.
    const grown = `${CORE}\n\n${filler("New", 150)}`;
    const growth = coreBytes(grown) - coreBytes(CORE);
    {
      const c = open(true, () => t);
      try {
        expect(c.revisePage(CORE, { reason: "reflection: cut", by: "reflection", session: "r-cut" }).written).toBe(true);
        expect(c.self.storyReserve()).toMatchObject({ base: coreBytes(CORE), held: R, first: true });
        expect(c.revisePage(grown, { reason: "reflection: grew", by: "reflection", session: "r-grow" }).written).toBe(true);
      } finally {
        c.close();
      }
    }
    // Day's end the next night: held to the room less what the regrowth took, not the whole reserve.
    const room = ROOM - (R - growth);
    expect(room).toBeGreaterThan(ROOM - R + 100);
    const r = await writerDoor(t + DAY_MS, () => pageOf(grown, room - 5));
    expect(r["stored"]).toBe(true);
    const c = open(true, () => t + DAY_MS);
    try {
      const rows = eventsNamed(c, STORY_RESERVE_EVENT) as { payload: string }[];
      const last = JSON.parse(rows[rows.length - 1]?.payload ?? "{}") as Record<string, unknown>;
      expect(last).toMatchObject({ base: coreBytes(CORE), held: R - growth, room, first: false });
      expect((last["entered"] as string[]).length).toBeGreaterThan(0);
      for (const line of last["entered"] as string[]) expect(CORE).not.toContain(line);
    } finally {
      c.close();
    }
  });

  test(`the key off and on again more than ${String(STORY_RESERVE_STALE_DAYS)} days later: a fresh base, at day's end's door; within them the base stands`, async () => {
    const t = Date.now();
    {
      const c = open(true, () => t);
      try {
        c.store.setMeta(PAGE_FORM_KEY, "own");
        c.revisePage(pageOf(CORE), { reason: "a first page", by: "owner" });
      } finally {
        c.close();
      }
    }
    expect((await writerDoor(t, () => pageOf(CORE, ROOM - R - 10)))["stored"]).toBe(true);
    // The key off: the reflection grows Core by 200 bytes, unwatched.
    const grown = `${CORE}\n\n${filler("Off", 200)}`;
    const growth = coreBytes(grown) - coreBytes(CORE);
    {
      const c = open(false, () => t + DAY_MS);
      try {
        expect(c.revisePage(grown, { reason: "reflection", by: "reflection", session: "r-off" }).written).toBe(true);
        expect(c.self.storyReserve()).toBeNull();
      } finally {
        c.close();
      }
    }
    // A page between the two rooms: within the stale base's, past a fresh one's.
    const between = pageOf(grown, ROOM - R + 100);
    expect(bytes(between)).toBeGreaterThan(ROOM - R);
    expect(bytes(between)).toBeLessThanOrEqual(ROOM - R + growth);
    // On again three days later: the base stands, the growth counts, the page is kept.
    expect((await writerDoor(t + 3 * DAY_MS, () => between))["stored"]).toBe(true);
    // Off again, and on again past the stale days with nothing read meanwhile: a fresh base from Core as it stands.
    const later = t + (3 + STORY_RESERVE_STALE_DAYS + 2) * DAY_MS;
    const refused = await writerDoor(later, (p) => p.replace("Wren and I fired the autumn batch.", "Wren and I fired the autumn batch again."));
    expect(refused["stored"]).toBe(false);
    expect(refused["room"]).toBe(ROOM - R);
    expect(String(refused["beforeYouCut"])).toContain(STORY_RESERVE_FIRST_CUT);
    const c = open(true, () => later);
    try {
      expect(c.self.storyReserve()).toMatchObject({ base: coreBytes(grown), held: R, first: true });
      expect(c.store.getMeta(STORY_RESERVE_BASE_ON_KEY)).toBe(c.self.calendarToday());
      // Rows: the first night's and the three-days-later one; the refused send records none.
      const rows = (eventsNamed(c, STORY_RESERVE_EVENT) as { payload: string }[]).map((e) => JSON.parse(e.payload) as Record<string, unknown>);
      expect(rows.map((r) => r["held"])).toEqual([R, R - growth]);
    } finally {
      c.close();
    }
  });

  test("a send refused for the held room and never resent: the page kept at the run's end records the one row", async () => {
    yesterday(true);
    const page0 = pageOf(CORE);
    let refused: Record<string, unknown> = {};
    await night(true, {
      write: async (s, ifVersion) => {
        refused = sc(await s.call("self_page", { body: page0.replace("Wren and I fired the autumn batch.", "Wren and I fired the autumn batch, and planned."), reason: "day's end", session: SESSION, ifVersion }));
      },
    });
    expect(refused["stored"]).toBe(false);
    const c = open(true);
    try {
      const rows = (eventsNamed(c, STORY_RESERVE_EVENT) as { payload: string }[]).map((e) => JSON.parse(e.payload) as Record<string, unknown>);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kept: "run-end", held: R });
      expect(c.self.page()?.body).toContain("and planned.");
    } finally {
      c.close();
    }
  });
});

describe("what the look-back never offers (A)", () => {
  test("a memory in a paused or off folder, a protected one, one deleted (held), a dreamed one: never offered; an old moment beside them is", async () => {
    const w = yesterday(true);
    const base = realpathSync(root);
    const paused = join(base, "paused");
    const off = join(base, "off");
    scopesFile = join(root, "scopes.json");
    writeScopes(scopesFile, setScope(setScope(emptyRegistry(), paused, "paused", { at: new Date().toISOString() }), off, "off", { at: new Date().toISOString() }));
    const ids: Record<string, string> = {};
    {
      const c = open(true, () => Date.now() - DAY_MS);
      try {
        const put = (body: string, extra: Record<string, unknown>): string =>
          c.store.put({ type: "memory", kind: "fact", body, about: "us", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 }, physics: { birthDay: 5, lastUsedDay: 5, ...((extra["physics"] as object | undefined) ?? {}) }, ...(extra["origin"] === undefined ? {} : { origin: extra["origin"] as { scope: string } }), ...(extra["source"] === undefined ? {} : { source: extra["source"] as "dreamed" }) });
        ids["paused"] = put("Wren and I talked in the paused folder about the old wheel.", { origin: { scope: paused } });
        ids["off"] = put("Wren and I talked in the off folder about the old wheel.", { origin: { scope: off } });
        ids["protected"] = put("Wren and I shared something protected about the wheel.", { physics: { protected: true } });
        ids["deleted"] = put("Wren and I talked about a thing she later deleted.", {});
        ids["dreamed"] = put("A dreamed gist: Wren and I and the wheel, together.", { source: "dreamed" });
      } finally {
        c.close();
      }
    }
    {
      // Deleted in a chat: held, so denied everywhere at once.
      const c = open(true);
      try {
        holdForRemoval(c.store, ids["deleted"] as string);
        expect(c.store.deniedIds()).toContain(ids["deleted"] as string);
      } finally {
        c.close();
      }
    }
    const n = await night(true);
    expect(n.bundle).toContain("## lookBack");
    const c = open(true);
    try {
      const offered = (detailOf(c, n.reflection)["lookBack"] as { offered: string[] }).offered;
      expect(offered).toContain(w.oldNominated);
      expect(offered).toContain(w.oldUs);
      for (const k of Object.keys(ids)) expect(offered).not.toContain(ids[k] as string);
      for (const words of ["paused folder", "off folder", "something protected", "later deleted", "A dreamed gist"]) expect(n.bundle).not.toContain(words);
    } finally {
      c.close();
    }
  });
});
