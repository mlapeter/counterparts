/**
 * PLG1-F (2026-12-03, the spike on claude.ai web): a hook's output past ~10,000 characters reaches the model as
 * a 2 KB preview and a file pointer, so the hooks door's wake is fitted to its cap (`chat-wake.ts#fitClaudeAiWake`,
 * through `McpServer#hookWake`'s `fitBytes`). Trimmed, never refused; the most important parts last to go; what
 * it left out named in one line, and never marked as shown at the ack.
 *
 * Hermetic: a temp store per test, removed after it; a stub spawner.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { claudeAiSessionLine, claudeAiWakeText, cutToFit, fitClaudeAiWake, hookBytes, hookWakeFitLine } from "../src/adapters/mcp/chat-wake.js";
import type { ClaudeAiWakeParts } from "../src/adapters/mcp/chat-wake.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { Counterpart } from "../src/core/counterpart.js";
import { raiseRecord } from "../src/core/owner-waits.js";
import { FRAMING } from "../src/core/self/briefing.js";

let root: string;
let dir: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-plg1f-fit-")));
  dir = join(root, "store");
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

const END_OF_PAGE = "(End of my page.)";
/** The page's end line as a line of its own (its top line quotes it too). */
const END_LINE = /^\(End of my page\.\)$/m;
const items = (heading: string, n: number, word: string): string => [heading, ...Array.from({ length: n }, (_, i) => `- Dec 3 · ${word}-${String(i)} about the greenhouse vent and its hinge, in a few words.`)].join("\n");

/** A wake laid out as `composeChatWake` gives one, with a marker in every part. */
function parts(over: Partial<ClaudeAiWakeParts> = {}): ClaudeAiWakeParts {
  const wake = [
    "<!-- counterparts:wake session=s-1 elements=40 -->",
    "Counterparts memory, day 9 · 400 memories. If this was saved to a file, read it through the wake/end line.",
    FRAMING.context,
    "",
    FRAMING.identity,
    `(My page, 4,000 bytes. It ends with "${END_OF_PAGE}" — if you don't see that line, it was cut off: read it whole with the self_page tool.)`,
    ...Array.from({ length: 40 }, (_, i) => `PAGE-${String(i)} I keep the garden's notes with Wren: the cold frame, the "lid", and the trellis.`),
    END_OF_PAGE,
    "",
    items(FRAMING.threads, 6, "OPEN"),
    "",
    items(FRAMING.hints, 8, "HINT"),
    "",
    items(FRAMING.horizon, 3, "DUE"),
    "",
    "Yesterday: YESTERDAY-1 we planted the garlic, and talked through the shed's roof.",
    "",
    "<!-- counterparts:wake/end day=9 elements=40 -->",
  ].join("\n");
  return {
    session: "s-1",
    share: [],
    lead: "Now: Thu 3 Dec 2026, 9:00 am MST\nTheir reminder: REMIND-1 call the vet about the dog",
    wake,
    sameYou: null,
    notices: ["NOTICE-1 a newer Counterparts is out."],
    night: "NIGHT-1 This conversation runs tonight's night before it answers.",
    meet: "MEET-1 The first meeting: offer it once.",
    ...over,
  };
}

const KEPT = [claudeAiSessionLine("s-1"), "Now: Thu 3 Dec 2026", "REMIND-1", FRAMING.context, "<!-- counterparts:wake/end", "NOTICE-1", "NIGHT-1", "MEET-1"];

describe("PLG1-F: the hook's wake, fitted to its cap", () => {
  test("hookBytes measures as a hook prints it: UTF-8, escaped inside a JSON string", () => {
    expect(hookBytes('a"—\n\\')).toBe(1 + 2 + 3 + 2 + 2);
    const text = claudeAiWakeText(parts());
    expect(hookBytes(text)).toBe(Buffer.byteLength(JSON.stringify(text), "utf8") - 2);
  });

  test("a wake that fits comes back as it is, nothing left out", () => {
    const p = parts();
    const whole = claudeAiWakeText(p);
    const fit = fitClaudeAiWake(p, hookBytes(whole));
    expect(fit.text).toBe(whole);
    expect(fit.dropped.size).toBe(0);
    expect(fit.threadsShown).toBe(true);
    expect(fit.cut).toBe(false);
  });

  test("the order things go in: after the page, the page's end, Still open, the page's head, Coming up; the lead, the notices, the night and the meeting stay", () => {
    const p = parts();
    const full = hookBytes(claudeAiWakeText(p));
    // The cap at which each marker is first missing, sweeping down from the whole wake.
    const markers = ["YESTERDAY-1", "HINT-0", "PAGE-39", "OPEN-0", "PAGE-0", "DUE-0"];
    const goneAt = new Map<string, number>();
    let cutAt: number | null = null;
    for (let max = full - 1; max > 200; max -= 10) {
      const fit = fitClaudeAiWake(p, max);
      expect(hookBytes(fit.text)).toBeLessThanOrEqual(max);
      if (fit.cut) {
        cutAt ??= max;
        continue;
      }
      for (const k of KEPT) expect(fit.text).toContain(k);
      expect(fit.threadsShown).toBe(fit.text.includes("OPEN-0"));
      expect(fit.text.endsWith(hookWakeFitLine(fit.dropped))).toBe(true);
      // The page's end line goes with its first line left out, so its top line says it was cut.
      if (!fit.text.includes("PAGE-39")) expect(fit.text).not.toMatch(END_LINE);
      else expect(fit.text).toMatch(END_LINE);
      for (const m of markers) if (!goneAt.has(m) && !fit.text.includes(m)) goneAt.set(m, max);
      // Never out of order: a later one gone means every earlier one is gone too.
      const present = markers.map((m) => fit.text.includes(m));
      for (let j = 1; j < markers.length; j += 1) if (!present[j]) expect(present.slice(0, j)).toEqual(present.slice(0, j).map(() => false));
    }
    expect([...goneAt.keys()].sort()).toEqual([...markers].sort());
    // And each one goes alone at some cap, except where one step can't free enough (the first drop also adds
    // the closing line): the page's end before Still open, Still open before the page's head, before Coming up.
    for (const [a, b] of [["HINT-0", "PAGE-39"], ["PAGE-39", "OPEN-0"], ["OPEN-0", "PAGE-0"], ["PAGE-0", "DUE-0"]] as const) expect(goneAt.get(a) ?? 0).toBeGreaterThan(goneAt.get(b) ?? 0);
    expect(cutAt).not.toBeNull();
    expect(cutAt ?? 0).toBeLessThan(goneAt.get("DUE-0") ?? 0);
  });

  test("the closing line names what was left out", () => {
    expect(hookWakeFitLine(new Set(["threads"]))).toBe("(To fit this conversation's start, this wake leaves out Still open. The Counterparts recall tool finds what you need from them.)");
    expect(hookWakeFitLine(new Set(["tail", "page", "threads"] as const))).toContain("leaves out Still open, part of my page and the lines after my page.");
  });

  test("lines that are never trimmed and still don't fit: cut on a line, and the fit says so (the caller holds no mark)", () => {
    const lead = ["Now: Thu 3 Dec 2026, 9:00 am MST", ...Array.from({ length: 300 }, (_, i) => `Their reminder: REMIND-${String(i)} something to do today, in a few words.`)].join("\n");
    const fit = fitClaudeAiWake(parts({ lead }), 9_000);
    expect(fit.cut).toBe(true);
    expect(fit.threadsShown).toBe(false);
    expect(hookBytes(fit.text)).toBeLessThanOrEqual(9_000);
    expect(fit.text.startsWith(claudeAiSessionLine("s-1"))).toBe(true);
    expect(fit.text).not.toContain("MEET-1");
  });

  test("a wake without the framing line keeps its first line and loses the rest from the end", () => {
    const wake = ["No briefing has been composed yet.", "", ...Array.from({ length: 80 }, (_, i) => `EXTRA-${String(i)} a line of something.`)].join("\n");
    const p = parts({ wake });
    const fit = fitClaudeAiWake(p, hookBytes(claudeAiWakeText(p)) - 200);
    expect(fit.cut).toBe(false);
    expect(fit.text).toContain("No briefing has been composed yet.");
    for (const k of ["NIGHT-1", "MEET-1", "REMIND-1"]) expect(fit.text).toContain(k);
    expect(fit.dropped.has("tail")).toBe(true);
  });

  test("a Still open lane anywhere is known as Still open: dropped, its raises aren't marked (no framing line, a lane left in place)", () => {
    const wake = ["A head line of some shape this doesn't know.", "", items(FRAMING.threads, 6, "OPEN"), "", ...Array.from({ length: 30 }, (_, i) => `EXTRA-${String(i)} a block of something.\n`)].join("\n");
    const p = parts({ wake });
    let droppedOnce = false;
    for (let max = hookBytes(claudeAiWakeText(p)) - 1; max > 300; max -= 20) {
      const fit = fitClaudeAiWake(p, max);
      if (fit.cut) continue;
      expect(fit.threadsShown).toBe(fit.text.includes("OPEN-0"));
      if (!fit.threadsShown) {
        droppedOnce = true;
        expect(fit.dropped.has("threads")).toBe(true);
        expect(fit.text).not.toContain("EXTRA-0");
      }
    }
    expect(droppedOnce).toBe(true);
  });

  test("a Still open lane inside the page's span is the lane, not page lines: dropped, its raises aren't marked", () => {
    const wake = [
      FRAMING.context,
      "",
      FRAMING.identity,
      ...Array.from({ length: 20 }, (_, i) => `PAGE-${String(i)} a line of the page, in some words.`),
      "",
      items(FRAMING.threads, 6, "OPEN"),
      "",
      ...Array.from({ length: 20 }, (_, i) => `LATER-${String(i)} a line of the page, in some words.`),
      END_OF_PAGE,
    ].join("\n");
    const p = parts({ wake });
    let droppedOnce = false;
    for (let max = hookBytes(claudeAiWakeText(p)) - 1; max > 300; max -= 20) {
      const fit = fitClaudeAiWake(p, max);
      if (fit.cut) continue;
      expect(fit.threadsShown).toBe(fit.text.includes("OPEN-0"));
      if (!fit.threadsShown) droppedOnce = true;
    }
    expect(droppedOnce).toBe(true);
  });

  test("cutToFit: whole lines from the end; one line too long, cut within; never over", () => {
    expect(cutToFit("one\ntwo\nthree", 8)).toBe("one\ntwo");
    const long = "—".repeat(100);
    const cut = cutToFit(long, 31);
    expect(hookBytes(cut)).toBeLessThanOrEqual(31);
    expect(cut).toBe("—".repeat(10));
  });
});

// ── through hookWake, on a store whose wake is full size ───────────────────────────────────────────────────

const textOf = (r: ToolResult): string => r.content.map((c) => c.text).join("\n");

function chatServer(): McpServer {
  const s = openServer({ dir, host: CLAUDE_AI_HOST, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  open.push(s.counterpart);
  return s;
}

/** A long self page: sections of plain lines. */
const PAGE = Array.from({ length: 12 }, (_, s) => [`## Part ${String(s)}`, ...Array.from({ length: 6 }, (_, l) => `PAGELINE-${String(s)}-${String(l)} I keep the garden's notes with Wren, and the cold frame's lid, and the trellis.`)].join("\n")).join("\n\n");

/** A store whose wake is published at 9,000 bytes: a long page, many memories, some of them open. */
async function fullStore(): Promise<Map<string, string>> {
  const w = chatServer();
  await w.call("self_page", { body: PAGE });
  open.splice(open.indexOf(w.counterpart), 1);
  w.counterpart.close();
  const c = Counterpart.open({ dir, budgetBytes: 9_000, identity: { name: "Wren" } });
  try {
    const sal = { relevance: 0.8, emotional: 0.4, predictive: 0.7 };
    for (let i = 0; i < 40; i += 1) {
      c.store.put({ type: "memory", kind: "fact", title: `Garden note ${String(i)}`, body: `The garden note number ${String(i)}: the cold frame, the trellis, the rain barrel and the shed.`, salience: sal });
    }
    const open = new Map<string, string>();
    for (let i = 0; i < 8; i += 1) {
      open.set(`OPENQ-${String(i)}:`, c.store.put({ type: "memory", kind: "fact", title: `Open question ${String(i)} about the greenhouse?`, body: `OPENQ-${String(i)}: does the greenhouse vent need a new hinge?`, meta: { unresolved: true }, salience: sal }));
    }
    c.rebrief({ budgetBytes: 9_000 });
    return open;
  } finally {
    c.close();
  }
}

/** The open memories a commit raised (the raise record's ids), and the ones a text lists, by their marker. */
const raised = (s: McpServer): string[] => Object.keys(raiseRecord(s.counterpart.store)).sort();
const listed = (text: string, open: Map<string, string>): string[] => [...open].filter(([mark]) => text.includes(mark)).map(([, id]) => id).sort();

const lastWake = (s: McpServer): Record<string, unknown> => s.events("mcp.wake").at(-1)?.data ?? {};

describe("PLG1-F: hookWake's fitBytes, on a full-size wake", () => {
  test("fitted under the cap with Still open kept: its raises still held for the ack", async () => {
    const open = await fullStore();
    const s = chatServer();
    const whole = textOf(s.hookWake().result);
    const held = lastWake(s)["deferred"] as number;
    expect(whole).toContain("OPENQ-");
    expect(whole).toMatch(END_LINE);
    const cap = hookBytes(whole) - 1_500;
    const woke = s.hookWake({ fitBytes: cap });
    const text = textOf(woke.result);
    expect(hookBytes(text)).toBeLessThanOrEqual(cap);
    expect(text).toMatch(/^Counterparts session [0-9a-f-]{36}/);
    expect(text).toContain("Now: ");
    expect(text).toContain("OPENQ-");
    expect(text).toContain("PAGELINE-0-0");
    expect(text).not.toContain("PAGELINE-11-5");
    expect(text).not.toMatch(END_LINE);
    expect(text).toContain("this wake leaves out part of my page");
    expect(lastWake(s)).toMatchObject({ deferred: held, cut: false });
    expect((lastWake(s)["trimmed"] as number) > 0).toBe(true);
    woke.commit();
    expect(s.events("mcp.wake.committed").at(-1)?.data).toMatchObject({ marks: held });
    // Exactly the open memories the fitted text listed were raised.
    expect(listed(text, open).length).toBeGreaterThan(0);
    expect(raised(s)).toEqual(listed(text, open));
  });

  test("tight enough that Still open goes: its raises aren't marked; cut on a line: nothing is", async () => {
    await fullStore();
    const s = chatServer();
    s.hookWake();
    const held = lastWake(s)["deferred"] as number;
    expect(held).toBeGreaterThan(0);
    // Down to the session line, the lead and the page's head: Still open is gone before the page's head.
    const tight = s.hookWake({ fitBytes: 1_200 });
    const text = textOf(tight.result);
    expect(hookBytes(text)).toBeLessThanOrEqual(1_200);
    expect(text).not.toContain("OPENQ-");
    expect(lastWake(s)).toMatchObject({ deferred: held - 1, cut: false });
    tight.commit();
    expect(s.events("mcp.wake.committed").at(-1)?.data).toMatchObject({ marks: held - 1 });
    expect(raised(s)).toEqual([]);
    // Smaller than the lines that are never trimmed: cut, and no mark held at all.
    const cut = s.hookWake({ fitBytes: 120 });
    expect(hookBytes(textOf(cut.result))).toBeLessThanOrEqual(120);
    expect(lastWake(s)).toMatchObject({ deferred: 0, cut: true });
    cut.commit();
    expect(s.events("mcp.wake.committed").at(-1)?.data).toMatchObject({ marks: 0 });
  });

  test("no fitBytes: the wake as before, no fit fields on its event", async () => {
    await fullStore();
    const s = chatServer();
    const text = textOf(s.hookWake().result);
    expect(text).toMatch(END_LINE);
    expect(text).not.toContain("this wake leaves out");
    expect(lastWake(s)["trimmed"]).toBeUndefined();
  });
});
