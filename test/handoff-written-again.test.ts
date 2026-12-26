/**
 * A HANDOFF WRITTEN AGAIN KEEPS WHAT IT REPLACED (2026-12-26).
 *
 * A session that writes its handoff twice revises its own row, and the first
 * text used to live only in the version row: no door read it, and it went 90
 * lived days on. Now it is an entry of its own, archived from birth: read by
 * its id for good, named by the live one's, and in no wake, list, count or
 * search. A delete reaches it.
 *
 * Through the real doors: MCP `session_end`, `wake`, `recall`, `status`,
 * `remember` remove, and the erase's own sweep and console.
 * Hermetic (CLAUDE.md): a fresh temp dir per test, removed in `afterEach`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ownerRemoval, planRemoval, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";
import { DEFAULT_RETENTION_DAYS } from "../src/core/store/operational.js";
import { REMOVAL_HOLD_MS } from "../src/core/store/index.js";

const SCOPE = "/work/boat-shed";
const FIRST = "Next: sand the hull of the blue skiff, then varnish the oars.";
const SECOND = "The hull is sanded. Next: varnish the oars.";
const THIRD = "Both are done; the skiff goes in the water on Saturday.";

let dir: string;
let clock = 0;
let cp: Counterpart;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-handoff-again-"));
  clock = Date.parse("2026-10-13T09:00:00Z");
  cp = Counterpart.open({ dir, now: () => clock, timeZone: "UTC" });
  cp.store.advanceClock("2026-10-13");
});

afterEach(() => {
  cp.close();
  rmSync(dir, { recursive: true, force: true });
});

const as = (session: string, scope = SCOPE): McpServer => new McpServer({ counterpart: cp, session, scope, now: () => clock });

async function handoff(s: McpServer, text: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  clock += 60_000;
  return ((await s.call("session_end", { memories: [], handoff: text, ...extra })).structuredContent["handoff"] ?? {}) as Record<string, unknown>;
}

interface Read {
  excerpt: string;
  standing?: string;
  from?: string;
}
async function read(s: McpServer, id: string): Promise<Read | undefined> {
  return ((await s.call("recall", { ids: [id] })).structuredContent["memories"] as Read[] | undefined)?.[0];
}
/** The id a read's standing names as the version before it. */
const before = (r: Read | undefined): string | undefined => /the version before this one: (sch_\w+)/.exec(r?.standing ?? "")?.[1];

/** The wake the next session here starts with. */
function wakeText(): string {
  cp.rebrief({ budgetBytes: 12_000, at: cp.store.today() });
  return cp.wake(12_000, { date: cp.store.today() }, { scope: SCOPE, session: "sess_next" }).text;
}

function pastTheCutoff(): void {
  for (let i = 0; i < DEFAULT_RETENTION_DAYS + 5; i++) {
    clock += 86_400_000;
    cp.store.advanceClock(new Date(clock).toISOString().slice(0, 10));
  }
  cp.store.pruneSupersededVersions();
}

describe("a handoff its session writes again", () => {
  test("each earlier text opens by id past the cutoff, says it is earlier, and leads to the one before", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    expect((await read(s, id))?.standing).toBeUndefined();
    expect((await handoff(s, SECOND))["id"]).toBe(id);
    expect((await handoff(s, THIRD))["id"]).toBe(id);
    pastTheCutoff();
    expect(cp.store.versions(id)).toEqual([]);
    const now = await read(s, id);
    expect(now?.excerpt).toBe(THIRD);
    const second = await read(s, before(now) as string);
    expect(second?.excerpt).toBe(SECOND);
    expect(second?.standing).toContain(`an earlier version of the handoff ${id}`);
    const first = await read(s, before(second) as string);
    expect(first?.excerpt).toBe(FIRST);
    expect(before(first)).toBeUndefined();
    // Its own time, not the day it was replaced.
    expect(first?.from).toContain("09:01");
    // A folder's earlier handoff opens in that folder, as a handoff does.
    expect(await read(as("sess_other", "/work/elsewhere"), before(second) as string)).toBeUndefined();
  });

  test("the same text again adds nothing, nor does going back to words already kept", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, FIRST);
    expect(cp.store.earlierHandoffs()).toEqual([]);
    await handoff(s, SECOND);
    await handoff(s, FIRST);
    await handoff(s, SECOND);
    await handoff(s, THIRD);
    const kept = cp.store.earlierHandoffs(id).map((e) => cp.store.readProse(e.id).body);
    expect(kept.sort()).toEqual([FIRST, SECOND].sort());
  });

  test("written thirty times: the wake, the list, the count of older ones, status and search are as for one", async () => {
    cp.store.setMeta(WAKE_SHAPE_KEY, "on");
    const other = as("sess_oars");
    await handoff(other, "The oars wait on a dry day.");
    const s = as("sess_skiff");
    await s.call("remember", { text: "The blue skiff's hull was sanded with the fine paper.", title: "Sanding the skiff" });
    await handoff(s, "Pass 0: sand the hull of the blue skiff.");
    const seen = async (): Promise<Record<string, unknown>> => {
      const reader = as("sess_reader");
      const status = (await reader.call("status", {})).structuredContent;
      return {
        list: ((await reader.call("recall", { handle: "handoffs" })).structuredContent["handoffs"] as { id: string }[]).map((h) => h.id),
        older: /Older handoffs[^\n]*/.exec(wakeText())?.[0] ?? null,
        live: status["live"],
        archived: status["archived"],
        symmetry: status["symmetry"],
        vectors: cp.store.list({ archived: false }).length,
        facts: String((await reader.call("recall", { question: "blue skiff hull", mode: "facts" })).structuredContent["answer"]).split("\n")[0],
      };
    };
    const once = await seen();
    for (let i = 1; i <= 30; i++) await handoff(s, `Pass ${String(i)}: sand the hull of the blue skiff.`);
    expect(cp.store.earlierHandoffs()).toHaveLength(30);
    expect(await seen()).toEqual(once);
    expect((once["list"] as string[]).length).toBe(2);
    const wake = wakeText();
    expect(once["older"]).toBe("Older handoffs: 1; recall \"handoffs\"");
    expect(wake).toContain("Pass 30");
    expect(wake).not.toContain("Pass 29");
  });

  test("retired by its id or a blank field, it leaves the list with nothing older coming up in its place", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, SECOND);
    const kept = cp.store.earlierHandoffs(id)[0]?.id as string;
    await as("sess_other").call("session_end", { memories: [], retireHandoff: [id] });
    expect((await s.call("recall", { handle: "handoffs" })).structuredContent["handoffs"]).toEqual([]);
    expect((await read(s, id))?.excerpt).toBe(SECOND);
    expect((await read(s, kept))?.excerpt).toBe(FIRST);
    // The next one is a new handoff, with no earlier version.
    const next = String((await handoff(s, THIRD))["id"]);
    expect(next).not.toBe(id);
    expect((await read(s, next))?.standing).toBeUndefined();
  });
});

describe("a delete reaches the earlier versions", () => {
  const VICTIM = "The skiff was a present from Oriel, who asked for nothing back.";

  async function mentioned(s: McpServer): Promise<{ mem: string; id: string; cite: string }> {
    const mem = String((await s.call("remember", { text: VICTIM, title: "Oriel's present" })).structuredContent["id"]);
    const cite = `Thank Oriel for the skiff [${mem}].`;
    const id = String((await handoff(s, `${cite} Then sand the hull.`))["id"]);
    return { mem, id, cite };
  }

  test("the memory a handoff mentioned: told as one handoff, hidden at once, cut now from every version", async () => {
    const s = as("sess_skiff");
    const w = await mentioned(s);
    await handoff(s, `${w.cite} The hull is sanded.`);
    await handoff(s, `${w.cite} The oars are varnished.`);
    await s.call("recall", { ids: [w.mem] });
    const out = (await s.call("remember", { remove: { id: w.mem } })).structuredContent["remove"] as Record<string, unknown>;
    expect(out["ok"]).toBe(true);
    expect((out["alsoMentioned"] as { handoffs: unknown[] }).handoffs).toHaveLength(1);
    const rows = [w.id, ...cp.store.earlierHandoffs(w.id).map((e) => e.id)];
    expect(rows).toHaveLength(3);
    for (const id of rows) expect((await read(s, id))?.excerpt).not.toContain("Oriel");
    expect(cp.cutMentions({ ids: [w.mem], by: "owner", night: false }).handoffs).toBe(1);
    for (const id of rows) expect(cp.store.readProse(id).body).not.toContain("Oriel");
    // Cutting is not writing: no entry holds what was cut.
    expect(cp.store.earlierHandoffs()).toHaveLength(2);
  });

  test("deleted first, handoff rewritten after, then the memory erased before the night: the night still cuts it", async () => {
    const s = as("sess_skiff");
    const w = await mentioned(s);
    await s.call("recall", { ids: [w.mem] });
    await s.call("remember", { remove: { id: w.mem } });
    expect((await handoff(s, "The hull is sanded and dusted; the oars are next."))["written"]).toBe(true);
    const kept = cp.store.earlierHandoffs(w.id)[0]?.id as string;
    expect(cp.store.readProse(kept).body).toContain("Oriel");
    expect((await read(s, kept))?.excerpt).toBe("Then sand the hull.");
    clock += REMOVAL_HOLD_MS + 60_000;
    expect(sweepHeldRemovals(cp.store, { now: clock }).erased.map((e) => e.id)).toEqual([w.mem]);
    expect(cp.cutMentions({ by: "session", night: true }).settled).toBe(1);
    expect(cp.store.readProse(kept).body).toBe("Then sand the hull.");
  });

  test("the handoff itself: its earlier versions are gone with it at once, back with an undo, and erased with it", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, SECOND);
    await handoff(s, THIRD);
    const kept = cp.store.earlierHandoffs(id).map((e) => e.id);
    await s.call("recall", { ids: [id] });
    expect(((await s.call("remember", { remove: { id } })).structuredContent["remove"] as Record<string, unknown>)["ok"]).toBe(true);
    for (const k of kept) expect(await read(s, k)).toBeUndefined();
    expect(((await s.call("remember", { remove: { id, undo: true } })).structuredContent["remove"] as Record<string, unknown>)["ok"]).toBe(true);
    for (const k of kept) expect(await read(s, k)).toBeDefined();
    await s.call("remember", { remove: { id } });
    clock += REMOVAL_HOLD_MS + 60_000;
    expect(sweepHeldRemovals(cp.store, { now: clock })).toMatchObject({ erased: [{ id, unchased: 0 }], failed: [] });
    for (const k of [id, ...kept]) {
      expect(cp.store.row(k)?.body).toBe("");
      expect(cp.store.deniedIds()).toContain(k);
      expect(await read(s, k)).toBeUndefined();
    }
  });

  test("the console's removal names and takes them; one earlier version alone goes alone", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, SECOND);
    await handoff(s, THIRD);
    const [second, first] = cp.store.earlierHandoffs(id).map((e) => e.id) as [string, string];
    const gone = (targetId: string): void => {
      expect(ownerRemoval(cp.store, { targetId, actor: "owner", reason: "asked", requestedAt: clock }).unchased).toEqual([]);
    };
    gone(second);
    expect((await read(s, id))?.excerpt).toBe(THIRD);
    expect(before(await read(s, id))).toBe(first);
    expect(planRemoval(cp.store, id).surfaces).toContainEqual({ surface: "earlier versions of this handoff", count: 1 });
    gone(id);
    expect(cp.store.row(first)?.body).toBe("");
  });
});
