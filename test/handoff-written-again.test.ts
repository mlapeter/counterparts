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
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { exportStore } from "../src/adapters/cli/export.js";
import { ownerRemoval, planRemoval, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { renderBrowse, sourceOf } from "../src/adapters/dashboard/index.js";
import type { DashboardSource } from "../src/adapters/dashboard/index.js";
import { healthView, memoryDetail, memoryListView, memoryWords, overviewView } from "../src/adapters/dashboard/web/views.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { closedToNight } from "../src/core/dream/slices.js";
import { claimKey } from "../src/core/self/page.js";
import { MENTIONS_KEY, findMentions, recheckEarlierHandoffs } from "../src/core/self/mentions.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";
import { DEFAULT_RETENTION_DAYS } from "../src/core/store/operational.js";
import { REMOVAL_HOLD_MS } from "../src/core/store/index.js";
import { chaseRemoved } from "../src/core/store/owner-op-seam.js";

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
  for (const c of readers.splice(0)) c.close();
  for (const o of outs.splice(0)) rmSync(o, { recursive: true, force: true });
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

/** The store as the dashboard opens it. */
const readers: Counterpart[] = [];
const outs: string[] = [];
function dash(): DashboardSource {
  const c = Counterpart.open({ dir, observer: true, now: () => clock, timeZone: "UTC" });
  readers.push(c);
  return sourceOf(c);
}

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

  const remove = async (s: McpServer, id: string): Promise<Record<string, unknown>> => {
    await s.call("recall", { ids: [id] });
    return (await s.call("remember", { remove: { id } })).structuredContent["remove"] as Record<string, unknown>;
  };
  const erase = (targetId: string): void => {
    expect(ownerRemoval(cp.store, { targetId, actor: "owner", reason: "asked", requestedAt: clock }).unchased).toEqual([]);
  };
  const records = (id: string): number => cp.store.removalRecord(id).length;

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

  /** Everything the dashboard, the console and the readable export say, and one id opened. */
  function doors(ids: readonly string[]): { lists: string; opened: string[]; files: string } {
    const src = dash();
    const target = mkdtempSync(join(tmpdir(), "counterparts-handoff-out-"));
    outs.push(target);
    expect(exportStore(cp.store, { target, plaintext: true, markdown: true, versions: true }).ok).toBe(true);
    const files = readdirSync(target, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "utf8")).join("\n");
    return {
      lists: JSON.stringify([memoryListView(src, { state: "archived" }), memoryListView(src, { state: "all" }), overviewView(src), healthView(src)]) + renderBrowse(src, { archived: true }),
      opened: ids.map((id) => JSON.stringify(memoryDetail(src, id)) + JSON.stringify(memoryWords(src, id)) + renderBrowse(src, { id })),
      files,
    };
  }

  test("through its hold, no door says a word of an earlier version; undone, each opens again by its id", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, SECOND);
    await handoff(s, THIRD);
    const kept = cp.store.earlierHandoffs(id).map((e) => e.id);
    const WORDS = [FIRST, SECOND, THIRD];
    const shown = doors(kept);
    expect(shown.opened[0]).toContain(SECOND);
    expect(shown.opened[1]).toContain(FIRST);
    for (const w of [FIRST, SECOND]) expect(shown.files).toContain(w);

    await s.call("recall", { ids: [id, ...kept] });
    await s.call("remember", { remove: { id } });
    const held = doors([id, ...kept]);
    for (const w of WORDS) for (const said of [held.lists, held.files, ...held.opened]) expect(said).not.toContain(w);
    for (const o of held.opened) expect(o).toContain("deleted in chat");
    // Asked for by itself, one says it goes, and comes back, with its handoff.
    for (const arg of [{ id: kept[0] }, { id: kept[0], undo: true }]) {
      const out = (await s.call("remember", { remove: arg })).structuredContent["remove"] as Record<string, unknown>;
      expect(out).toMatchObject({ ok: false, reason: "deleted-with-its-handoff" });
      expect(out["detail"]).toBe(`${String(kept[0])} is an earlier version of the handoff ${id}, and is deleted together with it. Undoing that handoff's delete brings both back.`);
    }
    // Hidden is not a change that waits: the wake composed after it is current.
    cp.rebrief({ budgetBytes: 12_000, at: cp.store.today() });
    expect(cp.wakeIsBehind()).toBe(false);

    await s.call("remember", { remove: { id, undo: true } });
    expect((doors(kept)).opened[1]).toContain(FIRST);
  });

  test("however often it is rewritten, it adds nothing to a put-away list or count; erased, it is one removal", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    const count = (): unknown => {
      const src = dash();
      const l = memoryListView(src, { state: "archived" });
      return [l, overviewView(src).tiles, healthView(src).archive.total];
    };
    const before = count();
    for (let i = 0; i < 12; i++) await handoff(s, `Coat ${String(i)} is on the oars; the next coat goes on tomorrow.`);
    expect(count()).toEqual(before);
    const [alone, ...kept] = cp.store.earlierHandoffs(id).map((e) => e.id) as [string, ...string[]];
    // One the owner removes by itself is a removal of its own, while its handoff stands.
    ownerRemoval(cp.store, { targetId: alone, actor: "owner", reason: "asked", requestedAt: clock });
    const removed = (): string[] => healthView(dash()).archive.reasons.find((r) => r.reason === "removed-by-owner")?.items.map((i) => i.id) ?? [];
    expect(removed()).toEqual([alone]);
    ownerRemoval(cp.store, { targetId: id, actor: "owner", reason: "asked", requestedAt: clock });
    expect(removed()).toEqual([id]);
    expect(kept.every((k) => cp.store.row(k)?.body === "" && cp.store.row(k)?.meta === JSON.stringify({ earlierOf: id }))).toBe(true);
    expect(((await as("sess_any").call("status", {})).structuredContent["removed"] as { count: number }).count).toBe(1);
    expect(memoryListView(dash(), { state: "archived" }).total).toBe(1);
  });

  test("an older build cut only the live handoff and settled: the next night cuts the earlier one too", async () => {
    const s = as("sess_skiff");
    const w = await mentioned(s);
    await handoff(s, `${w.cite} The hull is sanded.`);
    const kept = cp.store.earlierHandoffs(w.id)[0]?.id as string;
    await s.call("recall", { ids: [w.mem] });
    await s.call("remember", { remove: { id: w.mem } });
    clock += REMOVAL_HOLD_MS + 60_000;
    sweepHeldRemovals(cp.store, { now: clock });
    // What that build leaves: the live one cut, the item settled, no word of the earlier one in it.
    cp.store.revise(w.id, { body: "The hull is sanded.", reason: "mention-cut" });
    const items = JSON.parse(cp.store.getMeta(MENTIONS_KEY) ?? "[]") as { handoffs: Record<string, string[]>; settledAt: number | null }[];
    for (const i of items) {
      delete i.handoffs[kept];
      i.settledAt = clock;
    }
    cp.store.setMeta(MENTIONS_KEY, JSON.stringify(items));
    expect(cp.store.readProse(kept).body).toContain("Oriel");
    clock += 86_400_000;
    // One that will not read, of another handoff, stops none of the others.
    const o = as("sess_oars");
    const other = String((await handoff(o, "The oars are in the loft."))["id"]);
    await handoff(o, "The oars are back on the skiff.");
    const faulted = cp.store.earlierHandoffs(other)[0]?.id as string;
    const real = cp.store.readProse.bind(cp.store);
    cp.store.readProse = (id) => {
      if (id === faulted) throw new Error("unreadable");
      return real(id);
    };
    expect(cp.cutMentions({ by: "session", night: true })).toMatchObject({ handoffs: 1, settled: 1 });
    cp.store.readProse = real;
    expect(cp.store.readProse(kept).body).toBe("Then sand the hull.");
    // And no night after it has anything to do.
    expect(cp.cutMentions({ by: "session", night: true }).items).toBe(0);
  });

  test("a memory saved again after its erase: a new chat's sentence about it stays in its earlier version, that night and 40 days on", async () => {
    const s = as("sess_skiff");
    const w = await mentioned(s);
    const said = "The skiff was a present from Oriel.";
    await handoff(s, `${w.cite} ${said} Then sand the hull.`);
    await remove(s, w.mem);
    clock += REMOVAL_HOLD_MS + 60_000;
    sweepHeldRemovals(cp.store, { now: clock });
    const items = (): { handoffs: Record<string, string[]>; settledAt: number | null }[] => JSON.parse(cp.store.getMeta(MENTIONS_KEY) ?? "[]");
    // Their record holds that sentence too, as it does when the memory's own words found it.
    cp.store.setMeta(MENTIONS_KEY, JSON.stringify(items().map((i) => ({ ...i, handoffs: { ...i.handoffs, [w.id]: [...(i.handoffs[w.id] ?? []), claimKey(said)] } }))));
    const night = (): unknown => cp.cutMentions({ by: "session", night: true });
    clock += 60_000;
    const t = as("sess_later");
    // One text between the erase and the night, one after it.
    const id = String((await handoff(t, `${said} She is on the trailer.`))["id"]);
    clock += 60_000;
    await handoff(t, "The trailer is hitched for the lake run.");
    night();
    expect(items().every((i) => i.settledAt !== null)).toBe(true);
    clock += 86_400_000;
    await s.call("remember", { text: VICTIM, title: "Oriel's present" });
    await handoff(t, `${said} The trailer is unhitched.`);
    clock += 60_000;
    await handoff(t, "The trailer is back in the yard.");
    const holding = (): number => cp.store.earlierHandoffs(id).filter((e) => cp.store.readProse(e.id).body.includes(said)).length;
    expect(holding()).toBe(2);
    for (const days of [0, 1, 40]) {
      clock += days * 86_400_000;
      night();
      expect(holding()).toBe(2);
    }
  });

  test("the re-check reopens a settled record for the earlier version alone, and not after its seven days", async () => {
    const s = as("sess_skiff");
    const w = await mentioned(s);
    await handoff(s, `${w.cite} The hull is sanded.`);
    const kept = cp.store.earlierHandoffs(w.id)[0]?.id as string;
    await remove(s, w.mem);
    clock += REMOVAL_HOLD_MS + 60_000;
    sweepHeldRemovals(cp.store, { now: clock });
    const [item] = JSON.parse(cp.store.getMeta(MENTIONS_KEY) ?? "[]") as { handoffs: Record<string, string[]>; settledAt: number | null }[];
    cp.store.revise(w.id, { body: "The hull is sanded.", reason: "mention-cut" });
    const left = { ...item, handoffs: { [w.id]: item?.handoffs[w.id] }, settledAt: clock };
    cp.store.setMeta(MENTIONS_KEY, JSON.stringify([left]));
    const at = clock;
    recheckEarlierHandoffs(cp.store, at + 7 * 86_400_000);
    expect(JSON.parse(cp.store.getMeta(MENTIONS_KEY) ?? "[]")).toEqual([left]);
    recheckEarlierHandoffs(cp.store, at + 6 * 86_400_000);
    expect(JSON.parse(cp.store.getMeta(MENTIONS_KEY) ?? "[]")).toMatchObject([{ settledAt: null, handoffs: { [kept]: item?.handoffs[w.id] } }]);
    expect(Object.keys((JSON.parse(cp.store.getMeta(MENTIONS_KEY) ?? "[]") as typeof left[])[0]?.handoffs ?? {})).toEqual([kept]);
  });

  test("an older build erased a handoff alone: its earlier versions are hidden, and the next erase takes them", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, SECOND);
    const kept = cp.store.earlierHandoffs(id)[0]?.id as string;
    cp.store.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "owner", reason: "asked" });
    chaseRemoved(cp.store, id, "owner");
    expect(cp.store.row(kept)?.body).toBe(FIRST);
    expect(await read(s, kept)).toBeUndefined();
    const other = String((await s.call("remember", { text: "The boat shed key hangs behind the door.", title: "Shed key" })).structuredContent["id"]);
    ownerRemoval(cp.store, { targetId: other, actor: "owner", reason: "asked", requestedAt: clock });
    expect(cp.store.row(kept)?.body).toBe("");
  });

  test("one earlier version erased, or the whole handoff on a hold or erased: the session's next one is written all the same", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, SECOND);
    erase(cp.store.earlierHandoffs(id)[0]?.id as string);
    expect(await handoff(s, THIRD)).toMatchObject({ written: true, id });
    expect((await remove(s, id))["ok"]).toBe(true);
    const fresh = await handoff(s, "The skiff is moored; check the rope on Monday.");
    expect(fresh["written"]).toBe(true);
    expect(fresh["id"]).not.toBe(id);
    clock += REMOVAL_HOLD_MS + 60_000;
    sweepHeldRemovals(cp.store, { now: clock });
    expect((await handoff(s, "The rope is checked; the mooring holds."))["written"]).toBe(true);
    expect(cp.store.earlierHandoffs(String(fresh["id"]))).toHaveLength(1);
  });

  test("one handoff held, then erased: a memory another handoff mentions is still found and cut in its earlier version, and a closed folder's stays closed", async () => {
    const s = as("sess_skiff");
    const w = await mentioned(s);
    await handoff(s, `${w.cite} The hull is sanded.`);
    // Written after, so it is read first.
    const gone = as("sess_oars");
    const id = String((await handoff(gone, FIRST))["id"]);
    await handoff(gone, SECOND);
    const kept = cp.store.earlierHandoffs(w.id)[0]?.id as string;
    const shut = (): boolean => closedToNight(cp.store, () => false).has(kept);
    expect(shut()).toBe(true);
    await remove(gone, id);
    expect(shut()).toBe(true);
    const look = (): unknown => findMentions(cp.store, w.mem, null, null).handoffs.map((h) => h.id).sort();
    expect(look()).toEqual([w.id, kept].sort());
    clock += REMOVAL_HOLD_MS + 60_000;
    sweepHeldRemovals(cp.store, { now: clock });
    expect(shut()).toBe(true);
    expect(look()).toEqual([w.id, kept].sort());
    const out = await remove(s, w.mem);
    expect((out["alsoMentioned"] as { handoffs: unknown[] }).handoffs).toHaveLength(1);
    expect(cp.cutMentions({ ids: [w.mem], by: "owner", night: false }).handoffs).toBe(1);
    expect(cp.store.readProse(kept).body).toBe("Then sand the hull.");
  });

  test("an erased one is erased once: a later erase of something else adds no record to it, and its handoff's id is all it keeps", async () => {
    const s = as("sess_skiff");
    const id = String((await handoff(s, FIRST))["id"]);
    await handoff(s, SECOND);
    const kept = cp.store.earlierHandoffs(id)[0]?.id as string;
    erase(id);
    const had = records(kept);
    expect(had).toBeGreaterThan(0);
    erase(String((await s.call("remember", { text: "The boat shed key hangs behind the door.", title: "Shed key" })).structuredContent["id"]));
    expect(records(kept)).toBe(had);
    expect(cp.store.faultedIds()).toEqual([]);
  });
});

test("two processes on one session's handoff: the words the second replaces are the first's, and both are kept", async () => {
  const s = as("sess_skiff");
  const id = String((await handoff(s, FIRST))["id"]);
  const other = Counterpart.open({ dir, now: () => clock, timeZone: "UTC" });
  try {
    const real = cp.store.reviseKeeping.bind(cp.store);
    let raced = false;
    cp.store.reviseKeeping = (...a) => {
      if (!raced) {
        raced = true;
        expect(other.writeHandoff(SECOND, { scope: SCOPE, session: "sess_skiff" }).written).toBe(true);
      }
      return real(...a);
    };
    await handoff(s, THIRD);
    expect(raced).toBe(true);
  } finally {
    other.close();
  }
  expect(cp.store.readProse(id).body).toBe(THIRD);
  expect(cp.store.earlierHandoffs(id).map((e) => cp.store.readProse(e.id).body)).toEqual([SECOND, FIRST]);
});
