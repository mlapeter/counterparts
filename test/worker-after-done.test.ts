/**
 * THE WORKER AFTER `runner.done` (2026-10-30). Three-quarters of a per-turn
 * worker's wall time came after its last log row. Most of it was the sidebar's
 * status file opening a full memory card 60 times, for five of the card's
 * fields. These hold what the fix must keep: the words it now reads agree with
 * the card's, the worker's `runner.steps` row lands in the real log through the
 * real door, and the boundary's reserve reads the settled pairs once.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { runOnce, stepClock } from "../src/adapters/claude-code/bin/runner.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { memoryDetail, memoryWords } from "../src/adapters/dashboard/web/views.js";
import { census, memoriesHeld } from "../src/adapters/dashboard/web/views/shared.js";
import { logDir, logged } from "../src/adapters/log/index.js";
import { SIDEBAR_FILE_NAME, buildSidebarStatus } from "../src/adapters/sidebar-status.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { chaseRemoved } from "../src/core/store/owner-op-seam.js";
import { seedDemo, seedEmpty } from "../tools/demo/seed.js";

const HOOK = resolve(import.meta.dir, "../src/adapters/claude-code/bin/hook.ts");
/** Every step the run laps, in the order it runs them. */
const STEPS = ["embedder", "open", "lag", "backfill", "reindex", "terms", "postings", "indexes", "confidences", "cycle", "held", "wake", "coverage", "retention", "carries", "removals", "snapshot", "vacuum", "close", "sidebar", "updates"];

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-worker-after-done-"));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("memoryWords: the card's words, without the card", () => {
  test("says what memoryDetail says for every row of a seeded store, and for an id that is not there", async () => {
    const dir = join(root, "words");
    await seedDemo({ dir });
    // The rows a demo store doesn't reach: put away, replaced, replaced by one
    // that was then removed, removed, removed and chased, a journal chapter.
    const cp = Counterpart.open({ dir });
    const SAL = { relevance: 0.6, emotional: 0.3, predictive: 0.6 };
    const put = (body: string): string => cp.store.put({ type: "memory", kind: "fact", body, salience: SAL });
    const away = put("put away");
    cp.store.archive(away, "pruned");
    const old = put("the old words   ");
    cp.store.supersede(old, { type: "memory", kind: "fact", body: "the new words", salience: SAL });
    const oldOfGone = put("older still");
    const goneHead = cp.store.supersede(oldOfGone, { type: "memory", kind: "fact", body: "a head that goes", salience: SAL });
    ownerRemoval(cp.store, { targetId: goneHead, actor: "owner", reason: "gone", requestedAt: 0 });
    const removed = put("taken away");
    ownerRemoval(cp.store, { targetId: removed, actor: "owner", reason: "gone", requestedAt: 0 });
    const chased = put("taken away and chased");
    ownerRemoval(cp.store, { targetId: chased, actor: "owner", reason: "gone", requestedAt: 0 });
    chaseRemoved(cp.store, chased);
    const chapter = cp.store.put({ type: "episode", kind: "fact", body: "A chapter of the afternoon.", salience: SAL });
    cp.close();
    const dash = Dashboard.open({ dir });
    try {
      const store = dash.source.store;
      const ids = [...new Set([...store.list({}), ...store.list({ archived: true }), away, old, oldOfGone, goneHead, removed, chased, chapter, "mem_notthere"])];
      expect(ids.length).toBeGreaterThan(5);
      expect(memoryWords(dash.source, old)?.text).toBe("the new words");
      expect(memoryWords(dash.source, away)?.text).toBe("put away");
      for (const gone of [goneHead, oldOfGone, removed, chased]) expect(memoryWords(dash.source, gone), gone).toBeNull();
      expect(memoryWords(dash.source, chapter)?.journal).toBe(true);
      for (const id of ids) {
        const card = memoryDetail(dash.source, id);
        const words = memoryWords(dash.source, id);
        if (!card.found) {
          expect(words, id).toBeNull();
          continue;
        }
        expect(words, id).toEqual({
          title: card.title,
          text: card.text,
          kind: card.kind,
          learnedOn: card.learnedOn,
          journal: card.journal,
        });
      }
    } finally {
      dash.close();
    }
  });
});

describe("the sidebar's file", () => {
  test("carries its memories without opening their cards", async () => {
    const dir = join(root, "no-cards");
    await seedDemo({ dir });
    const dash = Dashboard.open({ dir });
    try {
      // Each card reads the `recall.credit` rows (`useDaysOf`); the fix is that nothing does this per memory.
      const store = dash.source.store as unknown as { eventLog: (f: { name?: string }) => unknown };
      const real = store.eventLog.bind(store);
      let credits = 0;
      store.eventLog = (f): unknown => {
        if (f.name === "recall.credit") credits += 1;
        return real(f);
      };
      const status = buildSidebarStatus(dash.source, Date.now(), null, null);
      expect(Object.keys(status.memories).length).toBeGreaterThan(5);
      expect(credits).toBeLessThan(Object.keys(status.memories).length);
    } finally {
      dash.close();
    }
  });
});

describe("runner.steps: where a worker's time went", () => {
  test("the clock names each lap, its CPU only when the lap was long enough to ask, and the whole", () => {
    const clock = stepClock();
    clock.lap("quick");
    const until = performance.now() + 8;
    while (performance.now() < until) {
      /* a step that takes a while */
    }
    clock.lap("long");
    const row = clock.row();
    expect(row["long"]).toBeGreaterThanOrEqual(5);
    expect(row["cpu.long"]).toBeGreaterThanOrEqual(0);
    expect(row["cpu.quick"]).toBeUndefined();
    expect(row["cpu"]).toBeGreaterThan(0);
    expect(row["rssMb"]).toBeGreaterThan(0);
  });

  test("a run emits one row naming every step; the log admits it", async () => {
    const dir = join(root, "row");
    seedEmpty({ dir });
    const seen: Record<string, unknown>[] = [];
    await runOnce({
      config: { dataDir: dir },
      embedder: null,
      bootMs: 42,
      onEvent: (name, data) => {
        if (name === "runner.steps") seen.push(data);
      },
    });
    expect(seen).toHaveLength(1);
    for (const step of STEPS) expect(typeof seen[0]?.[step], step).toBe("number");
    expect(seen[0]?.["boot"]).toBe(42);
    expect(logged("runner.steps")).toBe(true);
  });

  test("a boundary that throws: its time is the cycle's, not the next step's", async () => {
    const dir = join(root, "row-failed");
    seedEmpty({ dir });
    const seen: Record<string, unknown>[] = [];
    const spy = spyOn(Counterpart.prototype, "sessionEnd").mockImplementation(() => {
      const until = performance.now() + 100;
      while (performance.now() < until) {
        /* a boundary that takes a while, then falls over */
      }
      throw Object.assign(new Error("the boundary fell over"), { code: "TEST_BOUNDARY" });
    });
    try {
      const report = await runOnce({
        config: { dataDir: dir },
        embedder: null,
        onEvent: (name, data) => {
          if (name === "runner.steps") seen.push(data);
        },
      });
      expect(report.reason).toBe("failed");
    } finally {
      spy.mockRestore();
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]?.["cycle"]).toBeGreaterThanOrEqual(100);
    expect(seen[0]?.["coverage"]).toBeLessThan(seen[0]?.["cycle"] as number);
    // What didn't run isn't on the row; what runs on the failed path is.
    expect(seen[0]?.["wake"]).toBeUndefined();
    for (const step of ["coverage", "retention", "carries", "snapshot", "close", "sidebar", "updates"]) expect(typeof seen[0]?.[step], step).toBe("number");
  });

  test("a run that refused before it opened anything writes no row", async () => {
    const seen: string[] = [];
    await runOnce({ config: { dataDir: "" }, embedder: null, onEvent: (name) => seen.push(name) });
    expect(seen).not.toContain("runner.steps");
  });
});

describe("the boundary's reserve", () => {
  test("reads the settled pairs once, however many folders hold experience", () => {
    const dir = join(root, "reserve");
    const cp = Counterpart.open({ dir });
    try {
      const turn = (text: string): { role: "user"; text: string; index: number } => ({ role: "user", text, index: 0 });
      for (const scope of ["/work/one", "/work/two", "/work/three"]) {
        cp.spans.capture({ session: `s-${scope.length}-${scope.slice(-3)}`, scope, turns: [turn(`a turn in ${scope}`)] });
      }
      expect(cp.spans.scopes().length).toBe(3);
      let reads = 0;
      const store = cp.store as unknown as { contradictions: (...a: unknown[]) => unknown };
      const real = store.contradictions.bind(store);
      store.contradictions = (...a: unknown[]): unknown => {
        reads += 1;
        return real(...a);
      };
      (cp as unknown as { workReserveBytes: (n: number) => number }).workReserveBytes(9000);
      expect(reads).toBe(1);
    } finally {
      cp.close();
    }
  });
});

describe("what a boundary leaves undone when nothing needs it (2026-12-23)", () => {
  test("the wake's room is sized on the boundary that renders the wake, and not on the day's later ones", async () => {
    const dir = join(root, "room");
    await seedDemo({ dir });
    const room = spyOn(Counterpart.prototype as unknown as { handoffRoom: (n: number) => unknown }, "handoffRoom");
    const work = spyOn(Counterpart.prototype as unknown as { workReserveBytes: (n: number) => number }, "workReserveBytes");
    const cp = Counterpart.open({ dir, budgetBytes: 9000 });
    try {
      const last = cp.store.today();
      const next = new Date(Date.parse(`${last}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      const first = await cp.sessionEnd({ date: next, at: next });
      expect(first.cycle.phases.find((p) => p.phase === "briefing")?.status).toBe("ran");
      expect([room.mock.calls.length, work.mock.calls.length]).toEqual([1, 1]);
      const shown = cp.store.getMeta("self.briefing");
      const again = await cp.sessionEnd({ date: next, at: next });
      expect(again.cycle.phases.find((p) => p.phase === "briefing")?.reason).toBe("already-done-today");
      expect([room.mock.calls.length, work.mock.calls.length]).toEqual([1, 1]);
      expect(cp.store.getMeta("self.briefing")).toBe(shown);
    } finally {
      cp.close();
      room.mockRestore();
      work.mockRestore();
    }
  });

  test("memoriesHeld is the census's count: no journal, no cards, no put-away row, none on a chat's hold", async () => {
    const dir = join(root, "held");
    await seedDemo({ dir });
    const cp = Counterpart.open({ dir });
    const SAL = { relevance: 0.6, emotional: 0.3, predictive: 0.6 };
    const put = (type: "memory" | "episode" | "schema", body: string): string => cp.store.put({ type, kind: "fact", body, salience: SAL });
    const live = put("memory", "a live one");
    cp.store.archive(put("memory", "put away"), "pruned");
    put("episode", "A chapter of the morning.");
    put("schema", "a card");
    ownerRemoval(cp.store, { targetId: put("memory", "taken away"), actor: "owner", reason: "gone", requestedAt: 0 });
    const held = put("memory", "deleted in a chat");
    holdForRemoval(cp.store, held);
    cp.close();
    const dash = Dashboard.open({ dir });
    try {
      const src = dash.source;
      const listed = census(src).filter((r) => !r.schema);
      expect(listed.some((r) => r.id === live)).toBe(true);
      expect(listed.some((r) => r.id === held)).toBe(false);
      expect(memoriesHeld(src)).toBe(listed.length);
    } finally {
      dash.close();
    }
  });
});

describe("through the door", () => {
  test("a Stop hook spawns the real worker, whose steps land in the real log, and the sidebar's file is written", async () => {
    const base = mkdtempSync(join(root, "door-"));
    const store = join(base, "store");
    // Memories, so the file's `memories` come through `memoryWords` on this path too.
    await seedDemo({ dir: store });
    const config = join(base, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: store, injectionBudgetBytes: 9000 }));
    // What a plugin loaded from a folder leaves beside the configuration: the sidebar is here.
    writeFileSync(join(base, "sidebar-plugin-here"), JSON.stringify({ writtenAt: Date.now(), pid: process.pid }));
    const session = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2";
    const transcript = join(base, "t.jsonl");
    writeFileSync(
      transcript,
      `${JSON.stringify({ type: "user", uuid: "u1", sessionId: session, message: { role: "user", content: "a turn" } })}\n`,
    );
    const r = spawnSync(process.execPath, ["run", HOOK, "--config", config], {
      input: JSON.stringify({ hook_event_name: "Stop", session_id: session, cwd: base, transcript_path: transcript, stop_hook_active: false }),
      encoding: "utf8",
      env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: base, COUNTERPARTS_UPDATE_CHECK: "off" },
      timeout: 60_000,
    });
    expect(r.status).toBe(0);

    const workerLines = (): Record<string, unknown>[] => {
      const dirLog = logDir(store);
      if (!existsSync(dirLog)) return [];
      return readdirSync(dirLog)
        .flatMap((f) => readFileSync(join(dirLog, f), "utf8").split("\n"))
        .filter((l) => l.length > 0)
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .filter((l) => l["proc"] === "worker");
    };
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && !workerLines().some((l) => l["name"] === "process.end")) {
      await new Promise((done) => setTimeout(done, 100));
    }
    const lines = workerLines();
    const names = lines.map((l) => l["name"]);
    expect(names).toContain("runner.done");
    expect(names).toContain("process.end");
    // The transcript refresh's own row (WK3): what it read and left waiting.
    const tr = lines.find((l) => l["name"] === "runner.transcripts")?.["data"] as Record<string, unknown> | undefined;
    expect(tr).toBeDefined();
    expect(typeof tr?.["pending"]).toBe("number");
    const row = lines.find((l) => l["name"] === "runner.steps")?.["data"] as Record<string, unknown> | undefined;
    expect(row).toBeDefined();
    for (const step of STEPS) expect(typeof row?.[step], step).toBe("number");
    expect(row?.["boot"]).toBeGreaterThan(0);
    expect(row?.["rssMb"]).toBeGreaterThan(0);
    // The row comes before the end, after the done: the read that wants the gap has both.
    expect(names.indexOf("runner.steps")).toBeGreaterThan(names.indexOf("runner.done"));
    expect(names.indexOf("runner.steps")).toBeLessThan(names.indexOf("process.end"));
    // The worker's file, read back against the cards: the same words, by the real door.
    const file = JSON.parse(readFileSync(join(base, SIDEBAR_FILE_NAME), "utf8")) as { memories: Record<string, { title: string; text: string; learnedOn: string; journal: boolean } | null> };
    const carried = Object.entries(file.memories);
    expect(carried.length).toBeGreaterThan(5);
    const dash = Dashboard.open({ dir: store });
    try {
      for (const [id, m] of carried) {
        const card = memoryDetail(dash.source, id);
        if (!card.found) {
          expect(m, id).toBeNull();
          continue;
        }
        expect(m?.title, id).toBe(card.title);
        expect(m?.text.replace(/…$/, ""), id).toBe(card.text.slice(0, m?.text.replace(/…$/, "").length));
        expect(m?.learnedOn, id).toBe(card.learnedOn);
        expect(m?.journal, id).toBe(card.journal);
      }
    } finally {
      dash.close();
    }
  }, 90_000);
});
