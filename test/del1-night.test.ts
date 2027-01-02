/**
 * DEL1 (2026-12-10): the night rewrites what a deleted memory's mentions say.
 *
 * A memory is deleted in chat (the hold) the day after my page, a chapter
 * summary and a handoff came to mention it. That night:
 *   - day's end (the writer) is handed the page's sentences to write without,
 *     never the deleted memory's own words or title;
 *   - whatever is still on the page afterwards is cut by the run, with the
 *     chapter summary's and the handoff's sentences, and the item is settled;
 *   - taking the sentences out is not a set-down: no set-down memory (which
 *     the wake quotes) keeps them.
 *
 * Through the night's own door: `runNight` with a stubbed claude in the seat,
 * whose child calls the memory's MCP server as a night child does (the dream
 * tool's `writer` phase, `self_page`); the delete through MCP `remember`.
 *
 * Hermetic: a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNight } from "../src/adapters/claude-code/index.js";
import type { NightAnswer } from "../src/adapters/claude-code/index.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct, SeatAsk } from "../src/core/counterpart.js";
import { readMentionItems } from "../src/core/self/mentions.js";
import { SET_DOWN_META } from "../src/core/self/set-down.js";
import { FORGET_OPEN, daySummaries, daySummaryFor, pageWriterNight } from "../src/core/self/writer.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { run as cliRun } from "../src/adapters/cli/index.js";
import type { PutInput } from "../src/core/store/index.js";

const SESSION = "s-del1-night";
const SCOPE = "/proj/pottery";
const DAY_MS = 86_400_000;
const TITLE = "Mira's zqkiln glaze";
const VICTIM = "The zqkiln glaze is forty parts feldspar to thirty parts silica, the rest whiting: Mira's mix.";
const PAGE_WORDS = "Lately Mira's zqkiln glaze and its feldspar have been the thing I keep coming back to.";
const PAGE_KEEP = "Lately the work has been steady and unhurried.";
const PAGE = ["## Core", "", "I say what I do not know before I guess.", "", "## Lately", "", PAGE_KEEP, "", PAGE_WORDS, "", "## How I work", "", "I test through the real doors before I call a thing done."].join("\n");
const SUMMARY_WORDS = "Mixed the zqkiln glaze with Mira and wrote the feldspar ratio on the bucket.";
const SUMMARY_KEEP = "Then we swept the studio floor.";
const HANDOFF_WORDS = "Next: order more feldspar for Mira's zqkiln glaze.";
const HANDOFF_KEEP = "The kiln shelf also needs a new post.";

let root: string;
let dir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-del1-night-"));
  dir = join(root, "store");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;

function open(at: () => number = Date.now): Counterpart {
  return Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Mike" }, now: at });
}

/** Yesterday, lived: the memory, my page, a chapter whose summary mentions it, a handoff that does, and a few ordinary memories. */
function yesterday(): { id: string; summary: string; handoff: string } {
  const c = open(() => Date.now() - DAY_MS);
  try {
    expect(c.episodeAsk(SESSION, { turns: 400, bytes: 400_000 }).asked).toBe(true);
    const ep = c.appendEpisode(SESSION, `We spent the afternoon in the studio. ${"We talked the week through, slowly, cup in hand. ".repeat(30)}`, { summary: `${SUMMARY_WORDS} ${SUMMARY_KEEP}`, title: "Studio afternoon" });
    const put = (body: string, over: Partial<PutInput> = {}): string => {
      const day = c.store.livedDay();
      return c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.2, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day }, ...over });
    };
    const id = put(VICTIM, { title: TITLE });
    const ordinary = ["shop hours", "weather", "rain", "tea", "the bus", "lunch", "the bank", "mail", "the dog", "groceries", "a podcast", "laundry"];
    // Past `MIN_WORD_STORE`, so the words count (below it, a mention is found by its id alone).
    for (let i = 0; i < 120; i += 1) put(`An ordinary note number ${String(i)} about ${ordinary[i % ordinary.length] as string} and ${ordinary[(i * 5 + 3) % ordinary.length] as string}.`, { salience: { relevance: 0.2, emotional: 0.1, predictive: 0.2 } });
    expect(c.revisePage(PAGE, { reason: "a first page", by: "owner" }).written).toBe(true);
    const h = c.writeHandoff(`${HANDOFF_WORDS} ${HANDOFF_KEEP}`, { scope: SCOPE, session: SESSION });
    const summary = c.store.list({ type: "memory", source: "episode", originRef: ep.episodeId as string })[0] as string;
    return { id, summary, handoff: h.id as string };
  } finally {
    c.close();
  }
}

/** Today, in chat: the person asks for it gone (MCP `remember` remove, after it was shown). */
async function deleteInChat(id: string): Promise<string> {
  const c = open();
  try {
    const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
    await s.call("recall", { session: "s-chat", ids: [id] });
    const r = await s.call("remember", { session: "s-chat", remove: { id } });
    return JSON.stringify(sc(r));
  } finally {
    c.close();
  }
}

type Act = (ask: SeatAsk, s: McpServer, c: Counterpart) => Promise<void>;

/** A stubbed claude: each act's child calls the memory's MCP server as a night child does. */
function seat(acts: Partial<Record<SeatAct, Act>>): Seat<NightAnswer> {
  return {
    name: "test",
    async answer(ask) {
      const act = acts[ask.act];
      if (act !== undefined) {
        const c = open();
        try {
          const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
          await act(ask, s, c);
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
}

function night(s: Seat<NightAnswer>): ReturnType<typeof runNight> {
  return runNight({ open: () => open(), config: { dataDir: dir }, run: "nrn_del1", session: SESSION, scope: SCOPE, kind: { kind: "night" }, seat: s });
}

/** Every live set-down memory's words (the wake quotes them). */
function setDownWords(c: Counterpart): string {
  const denied = new Set(c.store.deniedIds());
  const out: string[] = [];
  for (const id of c.store.list({ type: "memory", archived: false })) {
    if (denied.has(id)) continue;
    const doc = c.store.readProse(id);
    if (doc.meta[SET_DOWN_META] !== undefined) out.push(doc.body);
  }
  return out.join("\n");
}

describe("the night writes without a deleted memory's mentions", () => {
  test("day's end is told the page's sentences (never the memory's words); a writer that keeps them anyway: the run cuts them, the summary's and the handoff's too, and settles it", async () => {
    const y = yesterday();
    const answer = await deleteInChat(y.id);
    expect(answer).toContain("It's also mentioned in my page (one sentence), one chapter summary");
    let block = "";
    await night(
      seat({
        writer: async (_ask, s) => {
          const r = await s.call("dream", { phase: "writer", session: SESSION });
          expect(r.isError ?? false).toBe(false);
          block = String(sc(r)["read"]);
          // A writer that changes Lately and keeps the sentence it was asked to drop.
          const body = PAGE.replace(PAGE_KEEP, "Lately the work has been steady, and the shop quiet.");
          const w = sc(await s.call("self_page", { body, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"] }));
          expect(w["stored"]).toBe(true);
        },
      }),
    );
    // Told: the page's own sentence, under the must-not-mention part.
    expect(block).toContain(FORGET_OPEN);
    expect(block).toContain(`- "${PAGE_WORDS}"`);
    expect(block).toContain("Taking them out is not a set-down");
    // Never the deleted memory's own words; the day's journal is read without the summary's sentence.
    expect(block).not.toContain("silica");
    expect(block).not.toContain(SUMMARY_WORDS);
    expect(block).toContain(SUMMARY_KEEP);
    const c = open();
    try {
      const page = c.self.page()?.body ?? "";
      expect(page).not.toContain(PAGE_WORDS);
      expect(page).toContain("the shop quiet");
      expect(c.store.readProse(y.summary).body).toBe(SUMMARY_KEEP);
      expect(c.store.readProse(y.handoff).body).toBe(HANDOFF_KEEP);
      expect(setDownWords(c)).not.toContain("zqkiln");
      const item = readMentionItems(c.store).find((i) => i.id === y.id);
      expect(item?.settledAt).not.toBeNull();
      // The next wake: nothing of it.
      c.rebrief({ budgetBytes: 12_000, at: c.store.today() });
      const wake = c.wake(12_000, { date: c.store.today() }, { scope: SCOPE }).text;
      expect(wake).not.toContain("zqkiln");
      expect(wake).toContain(HANDOFF_KEEP);
    } finally {
      c.close();
    }
  });

  for (const undone of [false, true]) {
    test(`a writer that quotes the memory word for word, on the page and in its account of the day: ${undone ? "undone, both are whole" : "the erase takes both"}`, async () => {
      const y = yesterday();
      await deleteInChat(y.id);
      const account = `We swept the floor twice. ${VICTIM} The kiln stayed cold.`;
      await night(
        seat({
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            const w = sc(await s.call("self_page", { body: PAGE.replace(PAGE_KEEP, `${PAGE_KEEP} ${VICTIM}`), reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"], summary: account }));
            expect([w["stored"], w["summaryNotKept"]]).toEqual([true, undefined]);
          },
        }),
      );
      const words = (c: Counterpart): string => JSON.stringify([c.self.page()?.body, c.store.asShown().eventLog({ limit: 500 }), daySummaries(c.store), c.wake(12_000, { date: c.store.today() }, { scope: SCOPE }).text]);
      const at = Date.now();
      const c = open(() => at + (undone ? 0 : 25 * 3_600_000));
      try {
        expect(c.self.page()?.body).toContain(PAGE_KEEP);
        expect(c.self.page()?.body).not.toContain("silica");
        expect(words(c)).not.toContain("silica");
        if (!undone) expect(sweepHeldRemovals(c.store, { now: at + 25 * 3_600_000 })?.erased.map((e) => e.id)).toEqual([y.id]);
      } finally {
        c.close();
      }
      if (undone) {
        const again = open();
        const s = new McpServer({ counterpart: again, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
        await s.call("recall", { session: "s-chat", handle: "deleted" });
        expect(sc(await s.call("remember", { session: "s-chat", remove: { id: y.id, undo: true } }))["remove"]).toMatchObject({ ok: true });
        expect(again.self.page()?.body).toContain(VICTIM);
        expect(daySummaries(again.store)[0]?.text).toBe(account);
        again.close();
      } else {
        const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => statSync(join(root, f)).isFile() && readFileSync(join(root, f)).toString("latin1").includes("silica"));
        expect(files).toEqual([]);
      }
    });
  }

  test("a writer that drops the sentence as asked: the page is its own, and no set-down keeps the line", async () => {
    const y = yesterday();
    await deleteInChat(y.id);
    await night(
      seat({
        writer: async (_ask, s) => {
          const r = await s.call("dream", { phase: "writer", session: SESSION });
          const body = PAGE.replace(`\n\n${PAGE_WORDS}`, "");
          const w = sc(await s.call("self_page", { body, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"] }));
          expect(w["stored"]).toBe(true);
        },
      }),
    );
    const c = open();
    try {
      expect(c.self.page()?.by).toBe("writer");
      expect(c.self.page()?.body).not.toContain(PAGE_WORDS);
      expect(setDownWords(c)).not.toContain("zqkiln");
    } finally {
      c.close();
    }
  });

  test("a page held past its room that keeps the sentence, and a dream after it: the run keeps the held page, then cuts the sentence", async () => {
    const y = yesterday();
    await deleteInChat(y.id);
    let held = "";
    let dreamed = false;
    await night(
      seat({
        writer: async (_ask, s) => {
          const r = await s.call("dream", { phase: "writer", session: SESSION });
          // Past the room (4,600 bytes), and the sentence kept: refused, held for the run's end.
          const long = `${"Lately the shop has been a long quiet row of small careful days, one after another. ".repeat(60)}`;
          const body = PAGE.replace(PAGE_KEEP, `${PAGE_KEEP} ${long.trim()}`);
          const w = sc(await s.call("self_page", { body, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"] }));
          held = String(w["reason"] ?? w["stored"]);
        },
        dream: async (_ask, s) => {
          const begin = await s.call("dream", { phase: "begin", session: SESSION });
          dreamed = !(begin.isError ?? false);
        },
      }),
    );
    expect(held).toBe("past-room");
    expect(dreamed).toBe(true);
    const c = open();
    try {
      const page = c.self.page()?.body ?? "";
      // The writer's page was kept at the run's end…
      expect(page).toContain("a long quiet row of small careful days");
      // …and the sentence it kept was cut after.
      expect(page).not.toContain(PAGE_WORDS);
      expect(readMentionItems(c.store).find((i) => i.id === y.id)?.settledAt).not.toBeNull();
    } finally {
      c.close();
    }
  });

  test("a day's-end summary that mentions it: named in the answer (by its date), and its sentence left out wherever the day is read; undo brings it back", async () => {
    const y = yesterday();
    await night(
      seat({
        writer: async (_ask, s) => {
          const r = await s.call("dream", { phase: "writer", session: SESSION });
          const w = sc(await s.call("self_page", { body: PAGE, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"], summary: `Settled Mira's zqkiln glaze and its feldspar ratio. ${SUMMARY_KEEP}` }));
          expect(JSON.stringify(w)).toContain("summary");
        },
      }),
    );
    let c = open();
    try {
      expect(daySummaries(c.store).some((d) => d.text.includes("zqkiln"))).toBe(true);
    } finally {
      c.close();
    }
    const answer = await deleteInChat(y.id);
    expect(answer).toContain("the day's-end summary of ");
    expect(answer).toContain("A day's-end summary isn't rewritten");
    c = open();
    try {
      const days = daySummaries(c.store);
      expect(days.some((d) => d.text.includes(SUMMARY_KEEP))).toBe(true);
      for (const d of days) expect(d.text).not.toContain("zqkiln");
      const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
      await s.call("recall", { session: "s-chat", handle: "deleted" });
      const undo = JSON.stringify(sc(await s.call("remember", { session: "s-chat", remove: { id: y.id, undo: true } })));
      expect(undo).toContain('"released"');
      expect(daySummaries(c.store).some((d) => d.text.includes("zqkiln"))).toBe(true);
    } finally {
      c.close();
    }
  });

  test("two deleted memories share a day's-end sentence: undoing one leaves it hidden for the other, in Yesterday, the dream and the reflection", async () => {
    const y = yesterday();
    // A second memory the same sentence mentions (same rare words), written that day too.
    let other = "";
    {
      const c = open(() => Date.now() - DAY_MS);
      try {
        const day = c.store.livedDay();
        other = c.store.put({ type: "memory", kind: "fact", body: "Mira's zqkiln glaze takes its feldspar from the north quarry.", salience: { relevance: 0.6, emotional: 0.2, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
      } finally {
        c.close();
      }
    }
    await night(
      seat({
        writer: async (_ask, s) => {
          const r = await s.call("dream", { phase: "writer", session: SESSION });
          await s.call("self_page", { body: PAGE, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"], summary: `Settled Mira's zqkiln glaze and its feldspar ratio. ${SUMMARY_KEEP}` });
        },
      }),
    );
    const shared = "Settled Mira's zqkiln glaze and its feldspar ratio.";
    const told = (c: Counterpart): string[] => [
      // Yesterday and the reflection read `daySummaries`; the dream `daySummaryFor`.
      ...daySummaries(c.store).map((d) => d.text),
      daySummaryFor(c.store, { session: SESSION, about: pageWriterNight(c.store).about })?.text ?? "",
      daySummaryFor(c.store, { session: null, about: daySummaries(c.store)[0]?.about ?? "" })?.text ?? "",
    ];
    // Delete A, then B (B is searched in the day as told, so it owns the sentence too).
    await deleteInChat(y.id);
    const second = await deleteInChat(other);
    expect(second).toContain("the day's-end summary of ");
    const c = open();
    try {
      for (const t of told(c)) expect(t).not.toContain(shared);
      const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
      await s.call("recall", { session: "s-chat", handle: "deleted" });
      expect(JSON.stringify(sc(await s.call("remember", { session: "s-chat", remove: { id: y.id, undo: true } })))).toContain('"released"');
      // A is back; B is still deleted: the sentence stays hidden everywhere the day is read.
      for (const t of told(c)) expect(t).not.toContain(shared);
      expect(daySummaries(c.store).some((d) => d.text.includes(SUMMARY_KEEP))).toBe(true);
      // Undo B too: now it shows.
      expect(JSON.stringify(sc(await s.call("remember", { session: "s-chat", remove: { id: other, undo: true } })))).toContain('"released"');
      expect(daySummaries(c.store).some((d) => d.text.includes(shared))).toBe(true);
    } finally {
      c.close();
    }
  });

  test("the console's remove searches the day's-end summaries too: the plan and the removal name it, and the sentence is hidden", async () => {
    const y = yesterday();
    await night(
      seat({
        writer: async (_ask, s) => {
          const r = await s.call("dream", { phase: "writer", session: SESSION });
          await s.call("self_page", { body: PAGE, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"], summary: `Settled Mira's zqkiln glaze and its feldspar ratio. ${SUMMARY_KEEP}` });
        },
      }),
    );
    const lines: string[] = [];
    const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l), prompt: async () => y.id };
    expect(await cliRun(["remove", "--dir", dir, "--", y.id], { io, env: {} })).toBe(0);
    expect(lines.join("\n")).toMatch(/also mentioned in .*the day's-end summary of \d{4}-\d{2}-\d{2}/);
    lines.length = 0;
    expect(await cliRun(["remove", "--dir", dir, "--confirm", "--", y.id], { io, env: {} })).toBe(0);
    expect(lines.join("\n")).toContain("the day's-end summary of ");
    const c = open();
    try {
      for (const d of daySummaries(c.store)) expect(d.text).not.toContain("zqkiln");
    } finally {
      c.close();
    }
  });

  test("with nothing deleted, the writer's block has no must-not-mention part", async () => {
    yesterday();
    let block = "";
    await night(
      seat({
        writer: async (_ask, s) => {
          block = String(sc(await s.call("dream", { phase: "writer", session: SESSION }))["read"]);
        },
      }),
    );
    expect(block.length).toBeGreaterThan(0);
    expect(block).not.toContain(FORGET_OPEN);
  });

  test("DEL2: a journal chapter that quotes the deleted memory is told, kept from day's end, cut by the run and settled", async () => {
    const y = yesterday();
    // A second session's chapter, yesterday: its opening sentence quotes the memory's title.
    const QUOTE = "Today I finally wrote down Mira's zqkiln glaze in the studio book.";
    const KEEP_LINE = "Then the kiln cooled overnight.";
    let episode = "";
    const c0 = open(() => Date.now() - DAY_MS);
    try {
      const ep = c0.appendEpisode("s-del2-other", `${QUOTE} ${KEEP_LINE} ${"We cleaned brushes and talked about the week. ".repeat(20)}`, { title: "Glaze book" });
      episode = ep.episodeId as string;
    } finally {
      c0.close();
    }
    const answer = await deleteInChat(y.id);
    expect(answer).toContain(`one journal chapter (${episode}`);
    let block = "";
    await night(
      seat({
        writer: async (_ask, s) => {
          const r = await s.call("dream", { phase: "writer", session: SESSION });
          block = String(sc(r)["read"]);
        },
      }),
    );
    // Day's end read the journal without it (the night would write it back otherwise).
    expect(block).toContain(KEEP_LINE);
    expect(block).not.toContain(QUOTE);
    const c = open();
    try {
      const body = c.store.readProse(episode).body;
      expect(body).not.toContain("zqkiln");
      expect(body).toContain(KEEP_LINE);
      expect(readMentionItems(c.store).find((i) => i.id === y.id)?.settledAt).not.toBeNull();
    } finally {
      c.close();
    }
  });
});
