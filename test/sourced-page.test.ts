/**
 * SOURCED-PAGE (2026-12-21, PAGE-LAB v3 step 1, a lab switch off by default).
 *
 *   1. Off, the wake is as it was. On, the wake's page marks each cited
 *      sentence `[n]`, an uncited factual one `[uncited]`, and nothing else,
 *      with one legend line; nothing is stored with the marks.
 *   2. A cited memory superseded through `remember` (`updates` + `how`) after
 *      the sentence cited it shows "since changed: <head's title>" the same
 *      day; a write that keeps the sentence without citing it again keeps the
 *      mark, and one that cites it again clears it. A memory that moved before
 *      the cite, or was born done, never shows.
 *   3. An UNCITED sentence that holds a memory's words (DEL1's mention-finder)
 *      shows "since changed" once that memory is superseded.
 *   4. `self_page` with `line: n` opens sentence n's sources whole, and the
 *      head that replaced one.
 *   5. A page copied out of a marked wake and written back is stored without
 *      the marks.
 *   6. The night's writer is told the rule and the sentences it asks about,
 *      through the night's own door with a scripted seat; off, it isn't.
 *
 * Every check goes through a door: the wake a session starts with, MCP
 * `remember` and `self_page`, and `runNight`. Hermetic: one temp dir per test,
 * removed after it. Invented examples only.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNight } from "../src/adapters/claude-code/index.js";
import type { NightAnswer } from "../src/adapters/claude-code/index.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct, SeatAsk } from "../src/core/counterpart.js";
import { isFactual, SOURCED_LEGEND, SOURCED_PAGE_KEY, SOURCED_WRITER_RULE, stripSourcedMarks } from "../src/core/self/sourced.js";
import type { PutInput } from "../src/core/store/index.js";

const SESSION = "s-sourced";
const SCOPE = "/proj/orchard";
const CEILING = 12_000;
const DAY_MS = 86_400_000;

const CITED = "In the spring I learned to graft the old pear tree with Jun.";
const FACTUAL = "We picked 212 pears from it on 09-14, a record.";
const PLAIN = "I like a slow morning before the work.";
const LOOSE = "The cider press kept jamming until Jun swapped the screw.";
const PAGE = ["## Core", "", PLAIN, "", "## Lately", "", `${CITED} ${FACTUAL}`, "", LOOSE].join("\n");

const SOURCE = "Jun showed me how to graft the old pear tree in April: a whip-and-tongue cut, wrapped with tape.";
const SOURCE_TITLE = "Grafting the pear tree with Jun";
const HEAD = "Correction: it was Jun's sister Mei who taught me the graft in April, not Jun.";
const HEAD_TITLE = "Mei taught the pear graft, not Jun";

let root: string;
let dir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sourced-"));
  dir = join(root, "store");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;

function open(at: () => number = Date.now): Counterpart {
  return Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Sam" }, now: at });
}

function server(c: Counterpart, env: Record<string, string> = {}, session = SESSION): McpServer {
  return new McpServer({ counterpart: c, session, scope: SCOPE, registryDir: dir, env });
}

function put(c: Counterpart, body: string, over: Partial<PutInput> = {}): string {
  const day = c.store.livedDay();
  return c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.2, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day }, ...over });
}

/** The next session's wake, composed as a boundary composes it. */
function wakeText(c: Counterpart): string {
  c.rebrief({ budgetBytes: CEILING, at: c.store.today() });
  return c.wake(CEILING, { date: c.store.today() }, { scope: SCOPE, session: SESSION }).text;
}

/** Yesterday: the source memory and my page, its grafting sentence citing it. */
function yesterday(opts: { sourceStatus?: "done" } = {}): { source: string } {
  const c = open(() => Date.now() - DAY_MS);
  try {
    const source = put(c, SOURCE, { title: SOURCE_TITLE, ...(opts.sourceStatus === undefined ? {} : { status: opts.sourceStatus }) });
    const w = c.revisePage(PAGE, { reason: "a first page", by: "owner", trace: { cites: [source], claims: [{ text: CITED, cites: [source] }] } });
    expect(w.written).toBe(true);
    return { source };
  } finally {
    c.close();
  }
}

function on(c: Counterpart): void {
  c.store.setMeta(SOURCED_PAGE_KEY, "on");
}

/** The sentence's number, as the wake marks it. */
function numberOf(wake: string, sentence: string): number {
  const m = new RegExp(`${sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\[(\\d+)`).exec(wake);
  expect(m).not.toBeNull();
  return Number(m?.[1]);
}

/** The source superseded today through the chat's door: `remember` with `updates` and `how`. */
async function supersede(c: Counterpart, over: string, body = HEAD, title = HEAD_TITLE): Promise<string> {
  const s = server(c);
  const r = await s.call("remember", { session: SESSION, kind: "fact", text: body, title, updates: over, how: "corrected", why: "the person corrected it" });
  expect(r.isError ?? false).toBe(false);
  return String(sc(r)["id"]);
}

describe("the wake's marks", () => {
  test("off: the wake is unchanged; on: [n] after the cited sentence, [uncited] after the factual one, nothing after the rest, and one legend", () => {
    yesterday();
    const c = open();
    try {
      const off = wakeText(c);
      expect(off).toContain(`${CITED} ${FACTUAL}`);
      expect(off).not.toContain(SOURCED_LEGEND);
      expect(off).not.toContain("[uncited]");
      // Off said out loud is off too.
      c.store.setMeta(SOURCED_PAGE_KEY, "off");
      expect(wakeText(c)).toBe(off);
      on(c);
      const marked = wakeText(c);
      const n = numberOf(marked, CITED);
      expect(marked).toContain(`${CITED} [${String(n)}] ${FACTUAL} [uncited]`);
      expect(marked).toContain(PLAIN);
      expect(marked).not.toContain(`${PLAIN} [`);
      expect(marked).not.toContain(`${LOOSE} [`);
      expect(marked.split(SOURCED_LEGEND).length).toBe(2);
      // What it costs: the marks and the legend, and nothing else of the wake moved.
      const added = new TextEncoder().encode(marked).length - new TextEncoder().encode(off).length;
      expect(added).toBeGreaterThan(0);
      expect(added).toBeLessThan(300);
      // The stored page carries none of it.
      expect(c.self.page()?.body).toBe(PAGE);
    } finally {
      c.close();
    }
  });

  test("factual means a number, a date, a quote or a result", () => {
    expect(isFactual(FACTUAL)).toBe(true);
    expect(isFactual('She said "the pears come late this year" and meant it.')).toBe(true);
    expect(isFactual("The new rootstock scored higher than the old one.")).toBe(true);
    expect(isFactual("Seven trees took the graft this spring.")).toBe(true);
    expect(isFactual(PLAIN)).toBe(false);
    expect(isFactual(LOOSE)).toBe(false);
  });
});

describe("since changed", () => {
  test("a cited source corrected through remember shows the head's title the same day; a kept sentence keeps it; citing again clears it", async () => {
    const y = yesterday();
    // A clock that moves on every read: the correction archives the memory a moment after it settles the pair, and the head still names the correction.
    let t = Date.now();
    const c = open(() => (t += 1));
    try {
      on(c);
      expect(wakeText(c)).not.toContain("since changed");
      const head = await supersede(c, y.source);
      const wake = wakeText(c);
      const n = numberOf(wake, CITED);
      expect(wake).toContain(`${CITED} [${String(n)}; since changed: ${HEAD_TITLE}]`);
      // A write that keeps the sentence word for word, not citing it again: still flagged.
      const kept = PAGE.replace(LOOSE, "The cider press works again.");
      expect(c.revisePage(kept, { reason: "lately", by: "owner", trace: { cites: [], claims: [] } }).written).toBe(true);
      expect(wakeText(c)).toContain("since changed");
      // Cited again (here, the head): cleared.
      expect(c.revisePage(kept, { reason: "re-cited", by: "owner", trace: { cites: [head], claims: [{ text: CITED, cites: [head] }] } }).written).toBe(true);
      const after = wakeText(c);
      expect(after).not.toContain("since changed");
      expect(after).toContain(`${CITED} [`);
    } finally {
      c.close();
    }
  });

  test("a source that moved before the sentence cited it, or was born done, never shows", async () => {
    yesterday({ sourceStatus: "done" });
    const c = open();
    try {
      on(c);
      // Born done: no change at all.
      expect(wakeText(c)).not.toContain("since changed");
      // A second source, corrected, and only THEN cited: the cite is newer than the move.
      const old = put(c, "Jun's cider press takes a coarse screw.", { title: "The cider press screw" });
      const head = await supersede(c, old, "Jun's cider press takes a fine screw, not a coarse one.", "The cider press takes a fine screw");
      expect(head.startsWith("mem_")).toBe(true);
      expect(c.revisePage(PAGE, { reason: "cite the press", by: "owner", trace: { cites: [old], claims: [{ text: LOOSE, cites: [old] }] } }).written).toBe(true);
      const wake = wakeText(c);
      expect(wake).toContain(`${LOOSE} [`);
      expect(wake).not.toContain("since changed");
    } finally {
      c.close();
    }
  });

  test("an uncited sentence holding a memory's quoted title shows since changed once that memory is corrected", async () => {
    const c0 = open(() => Date.now() - DAY_MS);
    let press = "";
    try {
      press = put(c0, "The press jammed because of a worn screw, and Jun fixed it.", { title: "the cider press kept jamming" });
      expect(c0.revisePage(PAGE, { reason: "a first page", by: "owner" }).written).toBe(true);
    } finally {
      c0.close();
    }
    const c = open();
    try {
      on(c);
      expect(wakeText(c)).not.toContain("since changed");
      await supersede(c, press, "The press jammed because the frame was cracked, not the screw.", "The cider press frame was cracked");
      const wake = wakeText(c);
      expect(wake).toMatch(/The cider press kept jamming until Jun swapped the screw\. \[\d+; since changed: The cider press frame was cracked\]/);
    } finally {
      c.close();
    }
  });
});

describe("self_page with line", () => {
  test("opens the sentence's sources whole, with the head that replaced one; a line that isn't there is refused", async () => {
    const y = yesterday();
    const c = open();
    try {
      on(c);
      await supersede(c, y.source);
      const n = numberOf(wakeText(c), CITED);
      const s = server(c);
      const r = sc(await s.call("self_page", { line: n }));
      expect(r["sentence"]).toBe(CITED);
      expect(r["cited"]).toBe(true);
      const sources = r["sources"] as { id: string; body: string; state: string; sinceChanged?: { head: { body: string } | null } }[];
      expect(sources.length).toBe(1);
      expect(sources[0]?.id).toBe(y.source);
      expect(sources[0]?.body).toBe(SOURCE);
      expect(sources[0]?.state).toContain("archived");
      expect(sources[0]?.sinceChanged?.head?.body).toBe(HEAD);
      // The uncited factual sentence: no sources, said.
      const f = sc(await s.call("self_page", { line: n + 1 }));
      expect(f["sentence"]).toBe(FACTUAL);
      expect(f["cited"]).toBe(false);
      expect(String(f["note"])).toContain("number, date, result or quote");
      const none = await s.call("self_page", { line: 99 });
      expect(none.isError).toBe(true);
      expect(JSON.stringify(sc(none))).toContain("no-such-line");
    } finally {
      c.close();
    }
  });
});

describe("the write door", () => {
  test("a page copied out of a marked wake is stored without its marks or legend, its claims matched", async () => {
    const y = yesterday();
    const c = open();
    try {
      on(c);
      const wake = wakeText(c);
      const n = numberOf(wake, CITED);
      const copied = ["## Core", "", PLAIN, "", "## Lately", "", `${CITED} [${String(n)}] ${FACTUAL} [uncited]`, "", `${LOOSE} [7; since changed: Something else]`, "", SOURCED_LEGEND].join("\n");
      const s = server(c);
      const w = sc(await s.call("self_page", { body: copied, reason: "copied back", claims: [{ text: `${CITED} [${String(n)}]`, cites: [y.source] }] }));
      expect(w["stored"]).toBe(true);
      expect(c.self.page()?.body).toBe(PAGE);
      expect(c.self.page()?.trace?.claims?.find((x) => x.text === CITED)?.cites).toEqual([y.source]);
      expect(stripSourcedMarks("A sentence. [3] Another. [uncited]")).toBe("A sentence. Another.");
    } finally {
      c.close();
    }
  });
});

type Act = (ask: SeatAsk, s: McpServer, c: Counterpart) => Promise<void>;

/** A scripted claude: each act's child calls the memory's MCP server as a night child does. */
function seat(acts: Partial<Record<SeatAct, Act>>): Seat<NightAnswer> {
  return {
    name: "test",
    async answer(ask) {
      const act = acts[ask.act];
      if (act !== undefined) {
        const c = open();
        try {
          await act(ask, server(c, { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run }, ask.session), c);
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
}

async function nightBlock(sourced: boolean): Promise<string> {
  yesterday();
  if (sourced) {
    const c = open();
    try {
      on(c);
    } finally {
      c.close();
    }
  }
  let block = "";
  await runNight({
    open: () => open(),
    config: { dataDir: dir },
    run: "nrn_sourced",
    session: SESSION,
    scope: SCOPE,
    kind: { kind: "night" },
    seat: seat({
      writer: async (_ask, s) => {
        const r = await s.call("dream", { phase: "writer", session: SESSION });
        expect(r.isError ?? false).toBe(false);
        block = String(sc(r)["read"]);
      },
    }),
  });
  return block;
}

describe("the night's writer", () => {
  test("on: day's end is told the rule and the uncited factual sentence it owes a cite or a scope", async () => {
    const block = await nightBlock(true);
    expect(block).toContain(SOURCED_WRITER_RULE);
    expect(block).toContain(`- "${FACTUAL}"`);
    // The plain one is no fact: not listed.
    expect(block).not.toContain(`- "${LOOSE}"`);
  });

  test("off: the block says none of it", async () => {
    const block = await nightBlock(false);
    expect(block.length).toBeGreaterThan(0);
    expect(block).not.toContain(SOURCED_WRITER_RULE);
  });
});

describe("review of #1075", () => {
  test("the page steps down past both whole rungs: no room leaves the shaped wake looping", () => {
    yesterday();
    const c = open();
    try {
      on(c);
      const day = c.store.livedDay();
      const self = c.self as unknown as Record<string, unknown>;
      const orig = (self["pageBlock"] as (...a: unknown[]) => unknown).bind(c.self);
      let calls = 0;
      self["pageBlock"] = (...a: unknown[]): unknown => {
        calls += 1;
        if (calls > 25) throw new Error("loop");
        return orig(...a);
      };
      for (let room = 50; room < 1_200; room += 5) {
        calls = 0;
        c.self.shapedSelf(room, { at: c.store.today(), day });
      }
    } finally {
      c.close();
    }
  });

  test("self_page line: refused with the switch off, and never opens a sentence a delete keeps out of the wake", async () => {
    const y = yesterday();
    const c = open();
    try {
      const s = server(c);
      const off = await s.call("self_page", { line: 1 });
      expect(off.isError).toBe(true);
      expect(JSON.stringify(sc(off))).toContain("line-off");
      on(c);
      const n = numberOf(wakeText(c), CITED);
      expect(sc(await s.call("self_page", { line: n }))["sentence"]).toBe(CITED);
      // The person deletes the cited memory: its sentence leaves the wake, and the line no longer opens it.
      await s.call("recall", { session: SESSION, ids: [y.source] });
      await s.call("remember", { session: SESSION, remove: { id: y.source } });
      expect(wakeText(c)).not.toContain(CITED);
      const gone = await s.call("self_page", { line: n });
      expect(gone.isError).toBe(true);
      expect(JSON.stringify(sc(gone))).not.toContain("graft");
    } finally {
      c.close();
    }
  });

  test("a cut for a deleted memory keeps the other sentences' cite stamps, so their since changed stays", async () => {
    const y = yesterday();
    let t = Date.now();
    const c = open(() => (t += 1));
    try {
      on(c);
      const other = put(c, "The press jammed; Jun fixed it.", { title: "The cider press jam" });
      expect(c.revisePage(PAGE, { reason: "cite both", by: "owner", trace: { cites: [y.source, other], claims: [{ text: CITED, cites: [y.source] }, { text: LOOSE, cites: [other] }] } }).written).toBe(true);
      await supersede(c, y.source);
      expect(wakeText(c)).toContain("since changed");
      // An unrelated delete, cut at once: the page is written again without LOOSE.
      const s = server(c);
      await s.call("recall", { session: SESSION, ids: [other] });
      await s.call("remember", { session: SESSION, remove: { id: other } });
      c.cutMentions({ ids: [other], by: "owner", night: false });
      expect(c.self.page()?.body).not.toContain(LOOSE);
      expect(wakeText(c)).toContain(`${CITED} [`);
      expect(wakeText(c)).toContain("since changed");
    } finally {
      c.close();
    }
  });

  test("the strip takes the wake's marks only, after a sentence's end", () => {
    expect(stripSourcedMarks("Item [2] is bigger than see note [1].")).toBe("Item [2] is bigger than see note [1].");
    expect(stripSourcedMarks("Done. [12; since changed: A head] Next. [uncited]")).toBe("Done. Next.");
    expect(stripSourcedMarks("- grafting with Jun [3]\n- pressing cider")).toBe("- grafting with Jun\n- pressing cider");
  });
});

describe("the reflection", () => {
  test("on: told the rule and Core's uncited factual sentence, not Lately's; off: neither", () => {
    const factualCore = "I have kept 40 jars of the pear butter since the first frost.";
    const c0 = open(() => Date.now() - 2 * DAY_MS);
    try {
      put(c0, "Jun and I made pear butter in October and stored it in the cellar.");
      expect(c0.revisePage(PAGE.replace(PLAIN, `${PLAIN} ${factualCore}`), { reason: "a first page", by: "owner" }).written).toBe(true);
    } finally {
      c0.close();
    }
    const c = open(() => Date.now() - DAY_MS);
    try {
      put(c, "We pressed the last of the cider with Jun today, slowly, and it felt good.", { about: "us" } as Partial<PutInput>);
      const off = c.reflections.begin({ session: SESSION });
      expect(off.ok ? off.instructions : "").not.toContain(SOURCED_WRITER_RULE);
      on(c);
      const begun = c.reflections.begin({ session: `${SESSION}-2` });
      const how = begun.ok ? begun.instructions : (begun as { reason: string }).reason;
      expect(how).toContain(SOURCED_WRITER_RULE);
      expect(how).toContain(`- "${factualCore}"`);
      expect(how).not.toContain(`- "${FACTUAL}"`);
    } finally {
      c.close();
    }
  });
});

describe("the tool list", () => {
  test("self_page's line is listed only where the switch is on; every other list is as it was", async () => {
    yesterday();
    const c = open();
    try {
      const s = server(c);
      const list = async (): Promise<string> => JSON.stringify(((await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })) as { result: unknown }).result);
      const lineOf = (raw: string): unknown => (JSON.parse(raw) as { tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] }).tools.find((t) => t.name === "self_page")?.inputSchema.properties["line"];
      const off = await list();
      expect(lineOf(off)).toBeUndefined();
      on(c);
      expect(lineOf(await list())).toBeDefined();
      c.store.setMeta(SOURCED_PAGE_KEY, "off");
      expect(await list()).toBe(off);
    } finally {
      c.close();
    }
  });
});
