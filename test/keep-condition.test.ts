/**
 * A CONDITION STAYS BESIDE ITS FACT (2026-12-22; guidance, not a gate). A fold
 * stands in for its sources in recall, so a "don't tell X" it drops is a
 * condition nobody sees again. `KEEP_CONDITION_RULE` is said to the dream.
 * This holds that the words reach the dream's child on the real night path
 * (`runNight`, a scripted model calling the memory's own MCP server), that what
 * such a model writes is what recall hands back, and that a memory left out of
 * the change keeps its full weight.
 *
 * Whether a model follows the words is not tested here. Every person is
 * invented. Hermetic: a fresh temp data dir per test, removed after.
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
import type { Seat, SeatAsk } from "../src/core/counterpart.js";
import { KEEP_CONDITION_RULE } from "../src/core/dream/index.js";

const SESSION = "s-keep-condition";
const DAY_MS = 86_400_000;
let root: string;
let dir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-keep-condition-"));
  dir = join(root, "store");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;

function open(at: () => number = Date.now): Counterpart {
  return Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Tamsley" }, now: at });
}

/** Yesterday's memories, by body. */
function yesterday(bodies: readonly string[]): string[] {
  const c = open(() => Date.now() - DAY_MS);
  try {
    const day = c.store.livedDay();
    return bodies.map((body) =>
      c.store.put({
        type: "memory",
        kind: "fact",
        body,
        salience: { relevance: 0.6, emotional: 0.1, predictive: 0.5 },
        physics: { birthDay: day, lastUsedDay: day },
      }),
    );
  } finally {
    c.close();
  }
}

/** The night, its dream answered by `dream` (a scripted model); every other act does nothing. */
async function night(dream: (s: McpServer) => Promise<void>): Promise<SeatAsk[]> {
  const asks: SeatAsk[] = [];
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      asks.push(ask);
      if (ask.act === "dream") {
        const c = open();
        try {
          await dream(new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } }));
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({ open: () => open(), config: { dataDir: dir }, run: "nrn_keep_condition", session: SESSION, scope: "/garden", kind: { kind: "night" }, seat });
  return asks;
}

const PLAN = "Tamsley is planting a pear orchard behind the barn.";
const TREES = "Tamsley ordered forty pear saplings for the orchard behind the barn.";
const SURPRISE = "The pear orchard is a present for Tamsley's brother. Tamsley said: don't tell him before the harvest supper.";
const FOLD = "Tamsley is planting forty pear saplings behind the barn as a present for their brother, and said not to tell him before the harvest supper.";

describe("a condition stays beside its fact", () => {
  test("the words: beside the fact, their own words, an ended one may go, an unclear one stays, none invented", () => {
    for (const said of [
      "says the condition too, in the same sentence, in their own words where you can",
      "only when a memory itself shows it has ended",
      "If that is unclear, keep it.",
      "Only if their words can't fit, leave that memory and its fact out of the change.",
      "Never add a condition no memory states.",
    ]) {
      expect(KEEP_CONDITION_RULE).toContain(said);
    }
  });

  test("on the real night path the dream is told, its fold keeps the condition, and recall hands both back together", async () => {
    const ids = yesterday([PLAN, TREES, SURPRISE]);
    let fold = "";
    let bundle = "";
    let landed: unknown = null;
    // Nothing is asserted inside the seat: the night catches what a child throws.
    const asks = await night(async (s) => {
      const begin = await s.call("dream", { phase: "begin", session: SESSION });
      bundle = String(sc(begin)["bundle"]);
      const dream = String(sc(begin)["dream"]);
      const out = await s.call("dream", { phase: "propose", session: SESSION, dream, changes: [{ action: "gist", fold: true, title: "The pear orchard", text: FOLD, sources: ids }] });
      landed = sc(out)["landed"];
      fold = String((sc(out)["made"] as { id: string }[] | undefined)?.[0]?.id);
      await s.call("dream", { phase: "journal", session: SESSION, dream, text: "I dreamed of pears." });
    });
    expect(asks.find((a) => a.act === "dream")?.prompt).toContain(KEEP_CONDITION_RULE);
    // An ended condition is judged against tonight's date, which the bundle's second line says.
    expect(bundle.split("\n")[1]).toMatch(/^dream drm_\w+ · \d{4}-\d{2}-\d{2} · /);
    expect(landed).toEqual({ folded: 1 });
    expect(fold).toStartWith("mem_");
    const c = open();
    try {
      const s = new McpServer({ counterpart: c, session: "s-later", scope: "/garden", registryDir: dir });
      const answer = String(sc(await s.call("recall", { question: "pear orchard saplings behind the barn", mode: "facts" }))["answer"]);
      expect(answer).toContain(fold);
      expect(answer).toContain("said not to tell him before the harvest supper");
    } finally {
      c.close();
    }
  });

  test("a memory left out of the fold keeps its own weight and words, while the parts fade", async () => {
    const [plan, trees, surprise] = yesterday([PLAN, TREES, SURPRISE]) as [string, string, string];
    await night(async (s) => {
      const dream = String(sc(await s.call("dream", { phase: "begin", session: SESSION }))["dream"]);
      await s.call("dream", { phase: "propose", session: SESSION, dream, changes: [{ action: "gist", fold: true, title: "The pear orchard", text: "Tamsley is planting forty pear saplings behind the barn.", sources: [plan, trees] }] });
      await s.call("dream", { phase: "journal", session: SESSION, dream, text: "I dreamed of pears." });
    });
    const c = open();
    try {
      expect(c.store.row(plan)?.fade).toBeLessThan(1);
      expect(c.store.row(trees)?.fade).toBeLessThan(1);
      expect(c.store.row(surprise)?.fade).toBe(1);
      expect(c.store.row(surprise)?.body).toBe(SURPRISE);
    } finally {
      c.close();
    }
  });

  test("claude.ai's launch carries the same words", () => {
    const c = open();
    try {
      expect(c.dreams.launchPrompt({ session: SESSION, plain: true })).toContain(KEEP_CONDITION_RULE);
    } finally {
      c.close();
    }
  });

  test("a fact written with its condition is one memory, word for word", async () => {
    const c = open();
    try {
      const s = new McpServer({ counterpart: c, session: SESSION, scope: "/garden", registryDir: dir });
      const r = await s.call("remember", { text: SURPRISE, saidBy: "owner" });
      expect(r.isError ?? false).toBe(false);
      const held = c.store.list({ type: "memory" }).map((id) => c.store.row(id)?.body ?? "").filter((b) => b.includes("pear orchard"));
      expect(held).toEqual([SURPRISE]);
    } finally {
      c.close();
    }
  });
});
