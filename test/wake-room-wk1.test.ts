/**
 * THE WAKE'S ROOM (WK1, 2026-10-30): "Might be relevant" off, no bare ids, one
 * "where this folder stands" block with the newest handoff's lead at up to five
 * lines and each other live handoff one line. Through the doors: the real
 * session-start hook's adapter, and the MCP recall handles the wake's lines name.
 *
 * Hermetic (CLAUDE.md): a fresh temp data dir per test, removed afterwards.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { HANDOFF_LEAD_LINES, excerpt, handoffLead } from "../src/core/handoff/index.js";
import type { Handoff } from "../src/core/handoff/index.js";
import { HANDOFF_LEAD_LINE_BYTES, HANDOFFS_HERE_HANDLE, STANDS_BEFORE, STANDS_HEAD, STANDS_OTHERS, STANDS_SINCE, standsLadder } from "../src/core/handoff/index.js";
import { todayElsewhereLines } from "../src/core/handoff/last-here.js";
import type { LastHere, TodayElsewhere } from "../src/core/handoff/last-here.js";
import { readWake } from "../tools/harness/week.js";
import { hintsForReader } from "../src/core/self/briefing.js";
import { FRAMING, SELF_TUNABLES, readSentinel } from "../src/core/self/index.js";

const HERE = "/proj/here";
const BUDGET = 9_000;
/** A list of ids, or one after a colon, as the old lines printed them; an id after its title is a handle. */
const BARE = /(?:mem|sch|epi)_[0-9a-f]{6,}(?:,| \(\d)|: (?:mem|sch|epi)_/;

let dir: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-wk1-"));
});
afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function handoff(i: number, body: string, session = `aaaa000${String(i)}-0000-4000-8000-000000000000`): Handoff {
  return { id: `sch_00000000000${String(i)}`, scope: HERE, body, bytes: Buffer.byteLength(body), writtenOn: "2026-10-28", writtenDay: 10 - i, session, model: null, version: 1 };
}

function chapter(session: string): LastHere {
  return {
    chapter: { id: "epi_000000000001", session, model: null, title: "The kiln day", excerpt: "We fired the second batch.", chapters: 1, writtenAt: 0, createdAt: 0, writtenDay: 9, scope: null },
    when: "Oct 29 09:00–10:00",
    date: "Oct 29",
  };
}

const FIVE = "One thing.\nTwo things.\nThree things.\nFour things.\nFive things.\nSix things.";

describe("loading", () => {
  test("every handoff module loads first on its own", () => {
    for (const m of ["core/handoff/index.ts", "core/handoff/last-here.ts", "adapters/mcp/index.ts"]) {
      const url = new URL(`../src/${m}`, import.meta.url).href;
      const r = spawnSync(process.execPath, ["-e", `await import(${JSON.stringify(url)})`], { encoding: "utf8", env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } });
      expect({ m, status: r.status, err: r.stderr.slice(0, 200) }).toEqual({ m, status: 0, err: "" });
    }
  });
});

describe("the lead", () => {
  test("up to five lines of what it says, a title not one of them, a paragraph a sentence at a time, each cut", () => {
    expect(HANDOFF_LEAD_LINES).toBe(5);
    expect(handoffLead(`# Handoff\n\n${FIVE}`)).toEqual(["One thing.", "Two things.", "Three things.", "Four things.", "Five things."]);
    const sentence = "This sentence is long enough to stand on its own in the handoff, and it says so plainly. ";
    const paragraph = sentence.repeat(7).trim();
    const lead = handoffLead(paragraph);
    expect(lead).toHaveLength(5);
    expect(lead[0]).toBe(sentence.trim());
    const wall = handoffLead("x".repeat(1_500));
    expect(wall).toHaveLength(1);
    expect(Buffer.byteLength(wall[0] ?? "")).toBeLessThanOrEqual(240);
  });

  test("a line is cut at a word's end, never through one", () => {
    const words = "wörterbuch glazing kiln-readings ".repeat(40).trim();
    const [line] = handoffLead(words);
    expect(Buffer.byteLength(line ?? "")).toBeLessThanOrEqual(HANDOFF_LEAD_LINE_BYTES);
    expect(line).toEndWith("…");
    const last = (line ?? "").slice(0, -1).split(" ").at(-1) ?? "";
    expect(["wörterbuch", "glazing", "kiln-readings"]).toContain(last);
  });

  test("a word too long to fit by itself is cut through: the line is not given up for it (review of #687)", () => {
    // Going back to the last space would leave "See…" of the whole line.
    const url = `See https://example.com/${"a".repeat(400)} for the rest.`;
    const [cut] = handoffLead(url);
    expect(cut).toStartWith("See https://example.com/aaa");
    expect(Buffer.byteLength(cut ?? "")).toBeLessThanOrEqual(HANDOFF_LEAD_LINE_BYTES);
    // A language written without spaces, behind one short word.
    const kana = `Handoff ${"窯の二回目の焼成で棚の順番を変えました".repeat(30)}`;
    const [run] = handoffLead(kana);
    expect(Buffer.byteLength(run ?? "")).toBeGreaterThan(200);
    expect(run).not.toContain("\ufffd");
    // Every cap that goes through the same cut.
    expect(excerpt(`2026 ${"長い題名".repeat(40)}`, 100).length).toBeGreaterThan(10);
  });

  test("what comes next is never what the caps lose", () => {
    const sentence = (i: number): string => `Paragraph sentence ${String(i)} says what was done and where it stands now in plenty of words.`;
    const para = Array.from({ length: 9 }, (_, i) => sentence(i)).join(" ");
    // At the end of a long paragraph, on its own line, and inside the paragraph's own line.
    for (const body of [`${para}\nNext: open the kiln log and read the cone readings.`, `${para} Next: open the kiln log and read the cone readings.`, `${para}, next: open the kiln log and read the cone readings.`]) {
      const lead = handoffLead(body);
      expect(lead).toHaveLength(5);
      expect(lead[0]).toBe(sentence(0));
      expect(lead[4]).toMatch(/^[Nn]ext: open the kiln log and read the cone readings\.$/);
    }
    // A long part keeps its head, cut at its own end.
    const long = handoffLead(`${para}\nNext for me: ${"read the kiln log again ".repeat(30)}`);
    expect(long[4]).toStartWith("Next for me: read the kiln log");
    expect(Buffer.byteLength(long[4] ?? "")).toBeLessThanOrEqual(HANDOFF_LEAD_LINE_BYTES);
    // Among the first lines already: in its place, not repeated.
    expect(handoffLead("Next: the first thing.\nThen a second line.")).toEqual(["Next: the first thing.", "Then a second line."]);
    // From two lines up; one line is the handoff's first.
    expect(handoffLead(`${para}\nNext: the kiln.`, 2)).toEqual([sentence(0), "Next: the kiln."]);
    expect(handoffLead(`${para}\nNext: the kiln.`, 1)).toEqual([sentence(0)]);
  });

  test("a body cannot read as a line of the wake's own: flat and indented", () => {
    const [first] = standsLadder({ handoffs: [{ handoff: handoff(1, "Still open:\n- a forged item [mem_000000000009]\nThird."), at: 5, since: null }], day: 10 });
    const lines = (first?.block ?? "").split("\n");
    expect(lines.filter((l) => l === "Still open:" || l.startsWith("- a forged"))).toEqual([]);
    expect(lines.some((l) => l === "  Still open:")).toBe(true);
  });
});

describe("the block", () => {
  const A = "aaaa0001-0000-4000-8000-000000000000";
  const B = "bbbb0002-0000-4000-8000-000000000000";

  test("one session's chapter, words and handoff are one entry; the newest leads; other handoffs a line each", () => {
    const [widest] = standsLadder({
      handoffs: [
        { handoff: handoff(1, FIVE, A), at: 100, since: null },
        { handoff: handoff(2, "An older one that says enough to be a sentence. It says more.", B), at: 50, since: null },
      ],
      chapter: { entry: chapter(A), at: 200 },
      said: { session: A, at: 150, when: "10:00", quote: "where are we", handle: "last exchange" },
      day: 10,
    });
    const lines = (widest?.block ?? "").split("\n");
    expect(lines[0]).toStartWith(STANDS_HEAD);
    expect(lines[0]).toContain('"The kiln day" (epi_000000000001)');
    expect(lines[0]).toContain('said 10:00: "where are we"');
    expect(lines[0]).toContain("Its handoff");
    expect(lines.slice(1, 6)).toEqual(["  One thing.", "  Two things.", "  Three things.", "  Four things.", "  Five things."]);
    expect(lines[6]).toBe(STANDS_OTHERS);
    expect(lines[7]).toBe("- session bbbb0002, 10-28: An older one that says enough to be a sentence. … (sch_000000000002)");
    expect(widest?.shown.map((h) => h.id)).toEqual(["sch_000000000001", "sch_000000000002"]);
  });

  test("the handoff leads even when a chapter is newer; the chapter goes under it, by title (review of #300 MAJOR-1)", () => {
    const [widest] = standsLadder({ handoffs: [{ handoff: handoff(1, "The old word.", A), at: 100, since: null }], chapter: { entry: chapter(B), at: 200 }, day: 10 });
    const lines = (widest?.block ?? "").split("\n");
    expect(lines[0]).toStartWith(`${STANDS_HEAD} a handoff from session aaaa0001`);
    expect(lines[0]).toContain("The old word.");
    expect(lines[1]).toStartWith(`${STANDS_SINCE} session bbbb0002`);
    expect(lines[1]).toContain("The kiln day");
    // Its title: the first sentence is for a chapter that leads.
    expect(lines[1]).not.toContain("We fired the second batch.");
    // An older chapter says so.
    const [older] = standsLadder({ handoffs: [{ handoff: handoff(1, "The new word.", A), at: 300, since: null }], chapter: { entry: chapter(B), at: 200 }, day: 10 });
    expect(older?.block.split("\n")[1]).toStartWith(`${STANDS_BEFORE} session bbbb0002`);
    // With no handoff, it leads, sentence and all.
    const [alone] = standsLadder({ handoffs: [], chapter: { entry: chapter(B), at: 200 }, day: 10 });
    expect(alone?.block).toContain("We fired the second batch.");
  });

  test("the other live handoffs: two, newest first; the rest a count and the door", () => {
    const hs = [1, 2, 3, 4, 5].map((i) => ({ handoff: handoff(i, `Handoff number ${String(i)} says enough to be a sentence.`, `aaaa000${String(i)}-0000-4000-8000-000000000000`), at: 100 - i, since: null }));
    const [widest] = standsLadder({ handoffs: hs, day: 10 });
    expect(widest?.shown.map((h) => h.id)).toEqual(["sch_000000000001", "sch_000000000002", "sch_000000000003"]);
    expect(widest?.block).toContain('(+2 older handoffs: recall "handoffs here" lists them.');
    expect(widest?.block).not.toContain("sch_000000000004");
  });

  test("what gives way: about-me, the exchange, the sentence, other handoffs oldest first, since, lead lines; the newest stays", () => {
    const rungs = standsLadder({
      handoffs: [
        { handoff: handoff(1, FIVE, A), at: 100, since: null },
        { handoff: handoff(2, "Second.", B), at: 50, since: null },
        { handoff: handoff(3, "Third.", "cccc0003-0000-4000-8000-000000000000"), at: 40, since: null },
      ],
      chapter: { entry: chapter("dddd0004-0000-4000-8000-000000000000"), at: 200 },
      said: { session: B, at: 60, when: "10:00", quote: "hello", handle: "last exchange" },
      aboutMe: "A chapter about me from ~/x: session eeee0005, Oct 27.",
      plans: { items: [{ id: "mem_000000000007", title: "A plan", word: "planned" }], more: 0 },
      day: 10,
    });
    const sizes = rungs.map((r) => Buffer.byteLength(r.block));
    expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
    expect(rungs[0]?.aboutMe).toBe(true);
    expect(rungs[1]?.aboutMe).toBe(false);
    expect(rungs[1]?.said).toBe(true);
    expect(rungs[2]?.said).toBe(false);
    const last = rungs.at(-1);
    expect(last?.chapter).toBe(true);
    expect(last?.shown).toEqual([]);
    expect(last?.block).toContain("The kiln day");
    // Not lost: the door counts them, by a handle, not by id.
    expect(last?.block).toContain(`+3 handoffs: recall "${HANDOFFS_HERE_HANDLE}" lists them.`);
    expect(last?.block).not.toContain("sch_");
    // The chapter goes before any handoff's line does.
    expect(rungs.find((r) => !r.chapter)?.shown).toHaveLength(3);
    const oneOther = rungs.find((r) => r.shown.length === 2);
    expect(oneOther?.block).toContain("Second.");
    expect(oneOther?.block).not.toContain("Third.");
    expect(oneOther?.block).toContain("+1 older handoff:");
  });
});

describe("the lines beside the block", () => {
  const ZONE = "UTC";
  const chapter = (title: string | null, words: string): TodayElsewhere["chapter"] => ({
    id: "epi_0000000000e1",
    session: "eeee0005-0000-4000-8000-000000000000",
    model: null,
    title,
    excerpt: words,
    chapters: 1,
    writtenAt: 0,
    createdAt: 0,
    writtenDay: 9,
    scope: "/home/someone/bakery",
  });
  const base = { scope: "/home/someone/bakery", firstAt: 1_000, lastAt: 2_000, live: false, memories: 0 };

  test("'Today, elsewhere' names an untitled chapter by its first words, or not at all: never by a bare id", () => {
    const named = todayElsewhereLines([{ ...base, chapter: chapter(null, "We fired the second batch.") }], ZONE)?.line ?? "";
    expect(named).toContain('"We fired the second batch." (epi_0000000000e1)');
    const none = todayElsewhereLines([{ ...base, chapter: chapter(null, "") }], ZONE)?.line ?? "";
    expect(none).not.toContain("epi_");
    expect(none).not.toContain(" — ");
  });

  test("a session whose handoff is here is not 'not written up yet'", () => {
    const A = "aaaa0001-0000-4000-8000-000000000000";
    const [widest] = standsLadder({
      handoffs: [{ handoff: handoff(1, "Where it stopped.", A), at: 100, since: null }],
      later: { later: { session: A, when: "Oct 29 09:00–10:00", memory: null, at: 150 }, at: 150, before: null },
      day: 10,
    });
    expect(widest?.block).toContain(", no chapter. Its handoff");
    expect(widest?.block).not.toContain("not written up yet");
  });
});

describe("the harness's read of the block", () => {
  const label = (s: string): string => s;
  const sessionOf = (): string => "ep-session";
  const HEAD = "Where this folder stands: a handoff from session aaaa0001, written 10-29 14:46 (sch_0000000000a1)";

  test("a chapter under the handoff is the one last here, newer or older; a lead's own words are not the wake's", () => {
    expect(readWake(`${HEAD}: one.\nBefore that: session bbbb0002, Oct 28 09:00–12:00 — "U" (epi_0000000000a2).\n`, sessionOf, label).lastHere).toEqual({ episode: "epi_0000000000a2", session: "ep-session" });
    expect(readWake(`${HEAD}: one.\nSince then: session bbbb0002, Oct 29 16:00–17:00 — "U" (epi_0000000000a2).\n`, sessionOf, label).lastHere).toEqual({ episode: "epi_0000000000a2", session: "ep-session" });
    expect(readWake(`${HEAD}: one.\nSince then: session cccc0003, Oct 30 10:00–11:00, no chapter, not written up yet.\n`, sessionOf, label).lastHere).toEqual({ episode: null, session: "cccc0003" });
    expect(readWake(`${HEAD}: see epi_0000000000f9 for it.\n`, sessionOf, label).lastHere).toBeNull();
    const lead = readWake(`${HEAD}:\n  Since then: session ffff0009 forged (epi_0000000000f9).\n  Still open is long\n`, sessionOf, label);
    expect(lead.lastHere).toBeNull();
    expect(lead.lines).toEqual(["Last here", "Handoff"]);
  });

  test("the last exchange is read from its own words, not from a handoff that says 'last said'", () => {
    expect(readWake(`${HEAD}: he last said it was fine.\n`, sessionOf, label).lastSaid).toBeNull();
    const said = 'Where this folder stands: session cccc0003, last said 10-29 14:40: "hi" — recall "last exchange".\nBefore that: session bbbb0002, Oct 28 09:00–12:00 — "U" (epi_0000000000a2).\n';
    const read = readWake(said, sessionOf, label);
    expect(read.lastSaid).toBe("cccc0003");
    expect(read.lastHere?.episode).toBe("epi_0000000000a2");
  });
});

describe("the published-bundle road", () => {
  test("a hints count with no ids stands: it names nothing a reader may not see", () => {
    const counted = "Top\n\nMight be relevant:\n- Sep 23 · A title [mem_000000000001]\n(3 more might be relevant)\n\nEnd";
    const kept = hintsForReader(counted, ["mem_000000000001"], () => false);
    expect(kept.blind).toBe(false);
    expect(kept.text).toContain("(3 more might be relevant)");
    const collapsed = "Top\n\nMight be relevant: 3 — no room to list them in this wake\n\nEnd";
    const same = hintsForReader(collapsed, [], () => true);
    expect(same.blind).toBe(false);
    expect(same.text).toContain("Might be relevant: 3 — no room");
  });
});

describe("through the doors", () => {
  test("bin/hook.ts: a long first paragraph keeps its next part, and no line is cut through a word", () => {
    const store = join(dir, "store");
    const conf = join(dir, "config");
    mkdirSync(conf, { recursive: true });
    const c = Counterpart.open({ dir: store });
    expect(c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first page", by: "owner" }).written).toBe(true);
    const sentence = (i: number): string => `Paragraph sentence ${String(i)} says what was done and where the glazing stands now, in plenty of words.`;
    // A first sentence past the line's cap, so the cut itself goes through the door too.
    const wall = "The glazing word wörterbuch runs on and on through the kiln-readings ".repeat(6).trim();
    const para = [`${wall}.`, ...Array.from({ length: 12 }, (_, i) => sentence(i))].join(" ");
    expect(c.writeHandoff(`${para}\n\nNext: open the kiln log and read the cone readings.`, { scope: HERE, session: "11112222-0000-4000-8000-000000000000" }).written).toBe(true);
    expect(c.rebrief({ budgetBytes: BUDGET }).published).toBe(true);
    c.close();
    const config = join(conf, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: store, injectionBudgetBytes: BUDGET }));
    writeFileSync(join(conf, "scopes.json"), JSON.stringify({ version: 1, scopes: { [HERE]: { mode: "on", since: "2026-09-22T14:26:57.449Z" } } }));
    const hook = new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname;
    const r = spawnSync(process.execPath, ["run", hook], {
      encoding: "utf8",
      input: JSON.stringify({ session_id: "33334444-0000-4000-8000-000000000000", hook_event_name: "SessionStart", source: "startup", cwd: HERE }),
      env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: store, COUNTERPARTS_CONFIG: config, HOME: join(dir, "home") },
    });
    expect(r.status).toBe(0);
    const out = r.stdout.startsWith("{") ? String((JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "") : r.stdout;
    const lines = out.split("\n");
    const lead = lines.filter((l) => l.startsWith("  "));
    expect(lead).toHaveLength(5);
    expect(lead[0]).toEndWith("…");
    expect(wall.startsWith((lead[0] ?? "").trim().slice(0, -1))).toBe(true);
    expect(wall[(lead[0] ?? "").trim().length - 1]).toBe(" ");
    expect(lead[1]).toBe(`  ${sentence(0)}`);
    expect(lead[4]).toBe("  Next: open the kiln log and read the cone readings.");
  });

  function adapter(): ReturnType<typeof openAdapter> {
    const a = openAdapter({ dataDir: dir, injectionBudgetBytes: BUDGET }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null });
    open.push(a.counterpart);
    return a;
  }

  test("session start: no 'Might be relevant', no bare ids, the block whole; the handles it names answer", async () => {
    const a = adapter();
    const c = a.counterpart;
    // With a page: a store with none yet keeps the lane, below.
    expect(c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first page", by: "owner" }).written).toBe(true);
    // A warm memory that the lane used to show.
    c.store.put({ type: "memory", kind: "fact", body: "The ferry stops running at nine in winter.", salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } });
    // Overdue, past what the lane lists, and a thread.
    const today = c.store.today();
    const before = (n: number): string => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
    const late: string[] = [];
    for (const n of [1, 2, 3]) {
      late.push(c.store.put({ type: "memory", kind: "person", status: "planned", body: `Return the borrowed tiller, number ${String(n)}.`, learnedOn: before(9), eventDate: before(n), salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } }));
    }
    for (let i = 0; i < 3; i++) {
      recordSession(dir, { sessionId: `sess_${String(i)}`, scope: HERE, phase: "start" });
      c.handoffs.write({ body: `Handoff ${String(i)}: the glaze tiles dry on rack two.\nNext, check the kiln.`, scope: HERE, session: `sess_${String(i)}` });
    }
    expect(c.rebrief({ budgetBytes: BUDGET, at: today }).published).toBe(true);
    const out = a.sessionStart(toHookInput({ session_id: "s-new", hook_event_name: "SessionStart", cwd: HERE }, { scope: HERE, timeZone: c.store.zone(), env: {} }));
    const text = out.injection ?? "";
    expect(text).not.toContain(FRAMING.hints);
    expect(text).not.toContain("might be relevant");
    expect(text).not.toContain("recall ids");
    expect(text).not.toMatch(BARE);
    expect(text).toContain(STANDS_HEAD);
    expect(text).toContain("the glaze tiles");
    expect(text).toContain("Other handoffs here, newest first:");
    expect(readSentinel(text.slice(text.indexOf("<!-- counterparts:wake "))).intact).toBe(true);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(BUDGET);
    // The oldest overdue, by title and age; the rest behind the door.
    const coming = text.slice(text.indexOf(FRAMING.horizon));
    expect(coming).toContain("(was due");
    expect(coming).toContain("number 3");
    expect(coming).toContain("days ago)");
    expect(coming).toContain(`(1 more overdue; recall "still open" lists them)`);

    // The doors the lines name open, over the wire.
    recordSession(dir, { sessionId: "s-new", scope: HERE, phase: "start" });
    const server = new McpServer({ counterpart: c, scope: HERE, registryDir: dir });
    const open2 = await server.call("recall", { handle: "still open" });
    const coming2 = open2.structuredContent["comingUp"] as { id: string; title: string; overdue?: true }[];
    expect(coming2.map((x) => x.id).sort()).toEqual([...late].sort());
    expect(coming2.every((x) => x.overdue === true && x.title.length > 0)).toBe(true);
    const listed = await server.call("recall", { handle: HANDOFFS_HERE_HANDLE });
    const handoffs = listed.structuredContent["handoffs"] as { id: string; excerpt: string; daysLeft: number }[];
    expect(handoffs).toHaveLength(3);
    expect(handoffs[0]?.excerpt).toContain("the glaze tiles");
    // Expand and retire by what the handle gave.
    const whole = await server.call("recall", { ids: [handoffs[0]?.id ?? ""] });
    expect(whole.isError ?? false).toBe(false);
  });

  test("a store with no page yet keeps the lane, and a first page takes it off", () => {
    const c = Counterpart.open({ dir });
    open.push(c);
    c.store.put({ type: "memory", kind: "fact", body: "The ferry stops running at nine in winter.", salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } });
    expect(c.rebrief({ budgetBytes: BUDGET }).published).toBe(true);
    expect(c.wake(BUDGET).text).toContain("The ferry stops");
    expect(c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first page", by: "owner" }).written).toBe(true);
    expect(c.rebrief({ budgetBytes: BUDGET }).published).toBe(true);
    expect(c.wake(BUDGET).text).not.toContain(FRAMING.hints);
  });

  test("an overdue item stays its line and age with room to spare: the leftover does not print its whole text (review of #687)", () => {
    const c = Counterpart.open({ dir });
    open.push(c);
    expect(c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first page", by: "owner" }).written).toBe(true);
    const today = c.store.today();
    const before = (n: number): string => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
    const long = "It has no title of its own and a great deal to say about what was meant to happen. ".repeat(20);
    c.store.put({ type: "memory", kind: "person", body: `Return the borrowed tiller. ${long}`, learnedOn: before(9), eventDate: before(3), salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } });
    expect(c.rebrief({ budgetBytes: BUDGET }).published).toBe(true);
    const text = c.wake(BUDGET, { date: today }, { scope: HERE, session: "s-new" }).text;
    const line = text.split("\n").find((l) => l.includes("Return the borrowed tiller")) ?? "";
    expect(line).toContain("days ago");
    expect(Buffer.byteLength(line)).toBeLessThan(400);
  });

  test("the switch: on, the lane is as it was", () => {
    expect(SELF_TUNABLES.HINTS_IN_WAKE).toBe(false);
    const c = Counterpart.open({ dir, selfTunables: { HINTS_IN_WAKE: true } });
    open.push(c);
    c.store.put({ type: "memory", kind: "fact", body: "The ferry stops running at nine in winter.", salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } });
    expect(c.rebrief({ budgetBytes: BUDGET }).published).toBe(true);
    expect(c.wake(BUDGET).text).toContain(FRAMING.hints);
  });
});
