/**
 * A PERSON CARD'S FACT REACHES NO MODEL BUT THE CARDS' OWN ASK (PEOPLE-2,
 * decision 11): the originals do. Two nets. A whole night in which every child
 * reads everything its tools will give it, over facts dressed to be picked by
 * any reader; and a list of the places that read many live memories, which
 * fails when one is added and nobody has said how it leaves card facts out.
 *
 * Hermetic: a fresh temp data dir per test, removed after. Invented people.
 */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAsk } from "../src/core/counterpart.js";
import { cardPeople, cardRecord, readPersonCard, setCardsWriting } from "../src/core/person-card.js";
import { DATABASE_FILE } from "../src/core/store/index.js";

const SCOPE = "/proj/canal";
let root: string;
let dir: string;
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-person-cards-readers-"));
  dir = join(root, "store");
  clock = Date.parse("2026-12-01T18:00:00Z");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const open = (): Counterpart => Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Tove" }, now: () => clock, budgetBytes: 9_000 });
type Call = (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;

async function remember(text: string, over: Record<string, unknown> = {}): Promise<string> {
  const c = open();
  try {
    const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
    return (await s.call("remember", { session: "s-chat", text, saidBy: "owner", ...over })).structuredContent["id"] as string;
  } finally {
    c.close();
  }
}

/** A night whose children each do `act`; what every one was given, by child. */
async function night(run: string, act: (ask: SeatAsk, call: Call, server: McpServer) => Promise<string>): Promise<Record<string, string>> {
  const given: Record<string, string> = {};
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      const c = open();
      try {
        const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
        given[ask.act] = `${JSON.stringify(ask)}\n${await act(ask, async (tool, args) => (await s.call(tool, { session: ask.session, ...args })).structuredContent, s)}`;
      } finally {
        c.close();
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({ open, config: { dataDir: dir, injectionBudgetBytes: 9_000 }, run, session: `s-${run}`, scope: SCOPE, kind: { kind: "night" }, seat });
  return given;
}

/** Everything this child's tools hand over: each phase its own list names, parts and all, and the other tools that read. */
async function readAll(ask: SeatAsk, call: Call, server: McpServer): Promise<string> {
  const out: string[] = [];
  const listed = (await server.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as unknown as { result: { tools: { name: string; inputSchema: { properties: Record<string, { enum?: string[] }> } }[] } };
  for (const t of listed.result.tools) {
    const phases = t.inputSchema.properties["phase"]?.enum;
    // Not the ones that end or undo the night before it was read.
    for (const phase of (phases ?? [null]).filter((p) => p === null || !["undo", "decline", "setting", "finish", "settle", "told", "close"].includes(p))) {
      const got = await call(t.name, phase === null ? {} : { phase });
      out.push(JSON.stringify(got));
      for (let part = 2; typeof got["parts"] === "number" && part <= (got["parts"] as number); part += 1) out.push(JSON.stringify(await call(t.name, { phase: "part", part, dream: got["dream"], reflection: got["reflection"] })));
    }
  }
  expect(ask.session.length).toBeGreaterThan(0);
  return out.join("\n");
}

describe("no reader but the cards' own is given a card fact", () => {
  {
    test("one its card shows", async () => {
      const c = open();
      setCardsWriting(c.store, "on");
      const mk = (name: string): string => c.store.put({ type: "schema", kind: "person", title: name, body: name, meta: { role: "entity", name, aliases: [] } });
      const wen = mk("Wennick");
      const pell = mk("Pell");
      c.close();
      const coat = await remember("Wennick wears his grandfather's fur coat to every funeral.");
      const boat = await remember("Wennick keeps a rowing boat under the bridge.");
      const pie = await remember("Pell bakes a plum pie for each new neighbour.");
      await remember("Pell mends kites in the winter.");
      // Each fact has a word of its own, which no original says.
      const facts = { [wen]: [["Goes to funerals in zaffre.", coat], ["Has a dinghy at the zubrowka bridge.", boat]], [pell]: [["Welcomes neighbours with zwetschge pie.", pie]] };
      await night("nrn_one", async (ask, call) => {
        if (ask.act !== "cards") return "";
        await call("dream", { phase: "cards" });
        await call("dream", { phase: "cards", people: Object.entries(facts).map(([id, f]) => ({ id, kind: "person", facts: f.map(([text, from]) => ({ text, from: [from] })) })) });
        return "";
      });
      const on = (): string[] => {
        const s = open();
        try {
          return cardPeople(s.store).flatMap((p) => readPersonCard(s.store, p)?.facts.map((f) => f.text) ?? []);
        } finally {
          s.close();
        }
      };
      expect(on().length).toBe(3);
      // DRESSED TO BE PICKED: every mark and kind a reader may choose by, much used and much felt.
      const s = open();
      const ids = cardPeople(s.store).flatMap((p) => [...cardRecord(s.store, p).facts]);
      s.close();
      const db = new Database(join(dir, DATABASE_FILE));
      [["owner", "skill"], ["me", "fact"], ["us", "person"]].forEach(([about, kind], i) => db.run("UPDATE memories SET about = ?, kind = ?, uses = 9, emotional = 0.9 WHERE id = ?", [about as string, kind as string, ids[i] as string]));
      db.run("UPDATE memories SET subject_kind = NULL WHERE type = 'schema'");
      db.close();
      clock += 86_400_000;
      const day = open();
      day.store.advanceClock("2026-12-02");
      day.close();
      expect(on().length).toBe(3);
      await remember("Wennick walked the whole length of the frozen canal with me.");
      const given = await night("nrn_two", readAll);
      // It isn't empty talk: they read, and read the originals.
      expect(Object.keys(given)).toEqual(expect.arrayContaining(["writer", "dream", "reflection", "tags", "cards"]));
      for (const child of ["writer", "dream", "tags"]) expect(given[child]).toContain("fur coat");
      for (const [child, text] of Object.entries(given)) {
        if (child === "cards") continue;
        for (const word of ["zaffre", "zubrowka", "zwetschge", ...ids]) expect([child, word, text.includes(word)]).toEqual([child, word, false]);
      }
      expect(given["cards"]).toContain("zaffre");
    }, 60_000);
  }
});

/**
 * WHERE MANY LIVE MEMORIES ARE READ AT ONCE, by file: how often, and how card
 * facts stay out. "skips" is checked below; the rest say why they needn't.
 *
 * The dashboard and the command line are a person's own screen, and aren't read
 * here. WHAT THIS CAN'T SEE: a new query inside `core/store`, which is skipped
 * (its own reads are named here where they are called); one of the store's methods
 * not in this pattern; `.list(filter)` with the filter in a variable, or an empty
 * `.list()` on a store by another name; and whether a listed reader really skips. The
 * whole-night test above sees all three, but only for what a night child reads.
 */
const WIDE =
  /\.(?:list\((?!\)|[a-zA-Z_]|\{[^}]*type: "(?:schema|episode)"|\d|limit)|liveMemoryTexts\(|memoryTexts\w*\(|newMemoryIds\(|memoriesNaming\(|nearestTo\(|untaggedMemories\(|unkindedCards\(|memoriesWritten\w*\(|recallRows\(|standingSkills\(|search\((?!\/|closeRe|[A-Z_]+\)))|[sS]tore\.list\(\)/gu;
const READERS: Readonly<Record<string, readonly [number, string]>> = {
  "adapters/claude-code/doctor-open.ts": [1, "chapters' memories only"],
  "adapters/fired.ts": [1, "counts"],
  "adapters/mcp/deliberate.ts": [4, "by exact title, which a card fact hasn't; counts"],
  "adapters/mcp/facts.ts": [4, "skips"],
  "adapters/mcp/meaning.ts": [5, "skips"],
  "adapters/mcp/server.ts": [2, "skips; the last counts"],
  "adapters/mcp/transcripts.ts": [1, "skips"],
  "adapters/sync/folders.ts": [1, "folders only"],
  "adapters/sync/round.ts": [1, "no words: ids, and which stay on this computer"],
  "adapters/transcripts.ts": [1, "what was said, not memories"],
  "core/counterpart-boundary.ts": [1, "counts, and marks the night's own"],
  "core/counterpart-deposit.ts": [3, "by a proposal's own id"],
  "core/counterpart-sweep.ts": [1, "skips"],
  "core/counterpart-wake-shape.ts": [4, "skips"],
  "core/counterpart.ts": [5, "skips; the last three give no words, or the core's only"],
  "core/dream/cards.ts": [2, "the cards' own"],
  "core/dream/index.ts": [3, "skips, in `showable`"],
  "core/dream/reflect.ts": [2, "skips, in `showable` and by source"],
  "core/dream/slices.ts": [1, "ids only"],
  "core/dream/tags.ts": [3, "skips, in the store's read"],
  "core/likeness.ts": [1, "counts"],
  "core/other-words.ts": [1, "a delete's answer: only what was told in confidence, originals only; it gives no words"],
  "core/person-card.ts": [1, "originals only: what may be a loss or an ask since a night looked"],
  "core/recall/activate.ts": [2, "skips"],
  "core/recall/index.ts": [1, "chapters' memories only"],
  "core/reconsolidation.ts": [3, "skips; the last measures vectors"],
  "core/same-links.ts": [1, "no words: links, and never the night's own"],
  "core/schemas/index.ts": [8, "names and links; the name tally skips, in the store's read"],
  "core/self/deleted-titles.ts": [1, "chapters' memories only"],
  "core/self/identity.ts": [5, "skips; the rest are the core and what is protected"],
  "core/self/measures.ts": [1, "counts"],
  "core/self/mentions.ts": [3, "counts, and chapters' memories"],
  "core/self/set-down.ts": [4, "never the night's own (`newMemoryIds`), and set-down lines (`source: reflection` with the page's row behind it, so never a card fact)"],
  "core/self/summaries.ts": [2, "chapters' memories only"],
  "core/self/writer.ts": [2, "skips"],
  "core/sleep/consolidate.ts": [1, "no words: ids for promotion"],
  "core/sleep/cycle.ts": [1, "counts"],
  "core/sleep/decay.ts": [2, "no words"],
  "core/sleep/dedup.ts": [1, "skips"],
  "core/sleep/prune.ts": [1, "no words"],
  "core/sleep/upgrade.ts": [1, "no words"],
  "core/sync/waiting.ts": [2, "no words leave it: which entries wait, by what stays on this computer"],
  "core/sync/as-written.ts": [1, "no words: ids, and which stay on this computer"],
  "core/sync/merge/queue.ts": [3, "no words: ids, and which stay on this computer"],
  "core/sync/quoted.ts": [1, "my chapters and handoffs only, never a card fact (`isMyAccount`)"],
  "core/sync/merge/rows.ts": [3, "skips them: what goes to another computer leaves card facts for its own nights to write (`isCardFact`); the tag lookup reads ids only"],
  "core/write-up-check.ts": [1, "skips"],
};

test("a new reader of many memories says how it leaves card facts out", () => {
  const src = join(import.meta.dir, "../src");
  const found: Record<string, number> = {};
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" }).filter((x) => x.endsWith(".ts") && !/^(?:core\/store|adapters\/dashboard|adapters\/cli)\//u.test(x))) {
    const code = readFileSync(join(src, f), "utf8").split("\n").filter((l) => !/^\s*(?:\*|\/\/|\/\*)/u.test(l)).join("\n");
    const n = [...code.matchAll(WIDE)].length;
    if (n > 0) found[relative(src, join(src, f))] = n;
  }
  const said = Object.fromEntries(Object.entries(READERS).map(([f, [n]]) => [f, n]));
  for (const [f, [, how]] of Object.entries(READERS)) if (how.startsWith("skips") && !how.includes("the store's read")) expect([f, /isCardFact|cardFactIds|isNightRow/u.test(readFileSync(join(src, f), "utf8"))]).toEqual([f, true]);
  // Changed? Leave card facts out (`core/store/card-fact.ts`), then write the new count and how, above.
  expect(found).toEqual(said);
});
