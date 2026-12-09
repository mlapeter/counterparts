/**
 * DB3 (2026-12-09): the dashboard server pegged a core with a tab open on a
 * 13,000-memory store. Two memos now sit under every view (`web/memo.ts`): the
 * store's per-row reads, and each kept view's body, both for one store version.
 *
 * What this holds:
 *   - the memo changes no page: every kept view's body through the router equals
 *     the view computed straight from the observer source, unmemoized;
 *   - through the real server (`startDashboard` + fetch): asking twice while
 *     nothing moved gives the same body, and a memory written through the real
 *     `remember` door (MCP) moves it;
 *   - a repeated poll with no change computes nothing (the kept body answers).
 *
 * Hermetic: a fresh temp store seeded through `tools/demo`, removed after.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import type { DashboardSource } from "../src/adapters/dashboard/index.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { firedPanel } from "../src/adapters/dashboard/web/fired.js";
import { BODY_MAX_BYTES, IDLE_RELEASE_MS, memoCounts, memoHeld, releaseMemo } from "../src/adapters/dashboard/web/memo.js";
import { sourceOf } from "../src/adapters/dashboard/index.js";
import { router, startDashboard } from "../src/adapters/dashboard/web/server.js";
import {
  dreamsView,
  flowView,
  healthView,
  memoriesView,
  mindView,
  overviewView,
  subjectsView,
} from "../src/adapters/dashboard/web/views.js";
import { mechanismsView } from "../src/adapters/dashboard/web/views/mechanisms.js";
import { seedDemo } from "../tools/demo/seed.js";

let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-db3-memo-"));
  await seedDemo({ dir });
  // The deny-list's three cases, since the memo answers `isDenied` from `deniedIds()`: a memory removed by the
  // owner (dark), one on a chat's hold, one whose hold was released (not denied).
  const c = Counterpart.open({ dir });
  try {
    const ids = c.store.list({ type: "memory", archived: false });
    const [removed, held, released] = ids.slice(-3) as [string, string, string];
    ownerRemoval(c.store, { targetId: removed, actor: "owner", reason: "db3 memo test", requestedAt: 0 });
    holdForRemoval(c.store, held);
    holdForRemoval(c.store, released);
    releaseHold(c.store, released);
    const denied = new Set(c.store.deniedIds());
    expect(denied.has(removed)).toBe(true);
    expect(denied.has(held)).toBe(true);
    expect(denied.has(released)).toBe(false);
  } finally {
    c.close();
  }
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const HOST = "127.0.0.1:4747";
const get = (src: DashboardSource, path: string): string => {
  const r = router(new URL(`http://${HOST}${path}`), HOST, src);
  expect(r.status).toBe(200);
  return r.body;
};

describe("the dashboard's per-version memo (DB3)", () => {
  test("changes no view: each kept body equals the view computed straight from the source", () => {
    const dash = Dashboard.open({ dir });
    try {
      const raw = dash.source;
      // The router's copy goes through the memo; these go straight to the real store, each on a fresh read.
      const { removals: _removals, ...health } = healthView(raw);
      const straight: [string, () => unknown][] = [
        ["/api/overview", () => overviewView(raw)],
        ["/api/mind", () => mindView(raw)],
        ["/api/memories", () => memoriesView(raw, { limit: 4000 })],
        ["/api/flow", () => flowView(raw, 24)],
        ["/api/health", () => health],
        ["/api/fired", () => firedPanel(raw, raw.store.today())],
        ["/api/mechanisms", () => mechanismsView(raw)],
        ["/api/subjects", () => subjectsView(raw)],
        ["/api/dreams", () => dreamsView(raw)],
      ];
      // Twice through the router: the first computes on a cold memo, the second is the kept body.
      for (const [path, view] of straight) {
        const first = get(raw, path);
        expect(get(raw, path)).toBe(first);
        expect(first).toBe(JSON.stringify(view()));
      }
    } finally {
      dash.close();
    }
  });

  test("a repeated poll with no change computes nothing; a write moves it", async () => {
    const dash = Dashboard.open({ dir });
    try {
      const src = dash.source;
      const poll = "/api/activity?limit=40&sinceSeq=0";
      const first = get(src, poll);
      get(src, "/api/overview");
      const before = memoCounts(src);
      for (let i = 0; i < 5; i++) {
        expect(get(src, poll)).toBe(first);
        get(src, "/api/overview");
      }
      const after = memoCounts(src);
      expect(after.computed).toBe(before.computed);
      expect(after.kept).toBe(before.kept + 10);
      expect(after.reads).toBe(before.reads);

      const writer = openServer({ dir, session: "db3-memo", scope: "/scope/db3" });
      try {
        // The writer's door, as a session uses it.
        await writer.call("remember", { text: "The pulse poll on a quiet store is a lookup now, not a walk of every memory." });
      } finally {
        writer.counterpart.close();
      }
      const moved = get(src, poll);
      expect(moved).not.toBe(first);
      expect(memoCounts(src).computed).toBe(after.computed + 1);
    } finally {
      dash.close();
    }
  });

  test("through the real server: the same body while nothing moves, a new one after a remember", async () => {
    const running = await startDashboard({ dir, port: 0 });
    const read = async (path: string): Promise<{ memories: number; body: string }> => {
      const res = await fetch(`${running.url}${path}`);
      expect(res.status).toBe(200);
      const body = await res.text();
      return { memories: (JSON.parse(body) as { hero: { memories: number } }).hero.memories, body };
    };
    try {
      const a = await read("/api/overview");
      const b = await read("/api/overview");
      expect(b.body).toBe(a.body);

      const writer = openServer({ dir, session: "db3-live", scope: "/scope/db3" });
      try {
        const result = await writer.call("remember", { text: "A memory written through the remember door while the dashboard was serving." });
        expect(JSON.stringify(result)).toContain("stored");
      } finally {
        writer.counterpart.close();
      }
      const c = await read("/api/overview");
      expect(c.body).not.toBe(a.body);
      expect(c.memories).toBe(a.memories + 1);
    } finally {
      await running.stop();
    }
  });

  // DB3 review (1): the kept bodies are invalidated by ANOTHER process's commit, as a live session's would be.
  test("a hold and an owner removal written by a second process: every kept view is the uncached one at once", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "counterparts-db3-writer-"));
    try {
      await seedDemo({ dir: fresh });
      const running = await startDashboard({ dir: fresh, port: 0 });
      try {
        const paths = ["/api/memories", "/api/overview", "/api/mind", "/api/subjects", "/api/flow", "/api/health", "/api/mechanisms", "/api/fired", "/api/dreams"];
        const read = async (p: string): Promise<string> => (await fetch(`${running.url}${p}`)).text();
        const before: Record<string, string> = {};
        for (const p of paths) before[p] = await read(p);
        for (const p of paths) expect(await read(p)).toBe(before[p] as string);

        // Two memories the home and the list both draw.
        const listed = [...new Set([...(before["/api/memories"] as string).matchAll(/"id":"(mem_[^"]+)"/g)].map((m) => m[1] as string))];
        const [heldId, goneId] = listed.filter((id) => (before["/api/overview"] as string).includes(id)) as [string, string];
        expect(goneId).toBeDefined();
        const words = (() => {
          const c = Counterpart.open({ dir: fresh });
          try {
            return [heldId, goneId].map((id) => JSON.stringify(c.store.readProse(id).body).slice(1, 26));
          } finally {
            c.close();
          }
        })();

        const child = spawnSync(process.execPath, [join(import.meta.dir, "fixtures", "db3-writer.ts"), fresh, heldId, goneId], { encoding: "utf8" });
        expect(child.status).toBe(0);

        const look = Dashboard.open({ dir: fresh });
        try {
          const raw = look.source;
          const { removals: _removals, ...health } = healthView(raw);
          const straight: Record<string, () => unknown> = {
            "/api/overview": () => overviewView(raw),
            "/api/mind": () => mindView(raw),
            "/api/memories": () => memoriesView(raw, { limit: 4000 }),
            "/api/flow": () => flowView(raw, 24),
            "/api/health": () => health,
            "/api/subjects": () => subjectsView(raw),
            "/api/dreams": () => dreamsView(raw),
            "/api/mechanisms": () => mechanismsView(raw),
            "/api/fired": () => firedPanel(raw, raw.store.today()),
          };
          for (const p of paths) {
            const after = await read(p);
            expect(after).toBe(JSON.stringify((straight[p] as () => unknown)()));
            // Neither memory's words, anywhere but the self tab's published wake: that copy is the wake text as it
            // was last published, kept in `self.briefing`, and not scrubbed by a hold or a removal (pre-existing,
            // equal to the uncached view; its own lane).
            const parsed = JSON.parse(after) as Record<string, unknown>;
            const checked = p === "/api/mind" ? JSON.stringify({ ...parsed, wake: null }) : after;
            for (const w of words) expect(checked).not.toContain(w);
          }
        } finally {
          look.close();
        }
      } finally {
        await running.stop();
      }
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  }, 60_000);

  // DB3 review (1): the calendar day moving with no write is a new version too.
  test("the day rolling over with no write is a new version: the kept body is recomputed", () => {
    let now = Date.parse("2026-12-09T12:00:00Z");
    const c = Counterpart.open({ dir, observer: true, now: () => now });
    try {
      const src = sourceOf(c);
      const first = get(src, "/api/mechanisms");
      expect(get(src, "/api/mechanisms")).toBe(first);
      const kept = memoCounts(src);
      now += 24 * 60 * 60 * 1000;
      const next = get(src, "/api/mechanisms");
      expect(memoCounts(src).computed).toBe(kept.computed + 1);
      expect(next).toBe(JSON.stringify(mechanismsView(src)));
    } finally {
      c.close();
    }
  });

  // DB3 review (3): a quiet dashboard lets go of what it kept, and the bodies are bounded by bytes.
  test("released when idle; kept bodies stay under the byte cap", () => {
    const dash = Dashboard.open({ dir });
    try {
      const src = dash.source;
      get(src, "/api/overview");
      get(src, "/api/memories");
      const held = memoHeld(src);
      expect(held.reads).toBeGreaterThan(0);
      expect(held.bodies).toBe(2);
      expect(held.bodyBytes).toBeLessThanOrEqual(BODY_MAX_BYTES);
      expect(IDLE_RELEASE_MS).toBeGreaterThan(0);
      releaseMemo(src);
      expect(memoHeld(src)).toEqual({ reads: 0, bodies: 0, bodyBytes: 0 });
      const computed = memoCounts(src).computed;
      get(src, "/api/overview");
      expect(memoCounts(src).computed).toBe(computed + 1);
    } finally {
      dash.close();
    }
  });

  // DB3 round 3: hosted opens a source per request; closing it lets go of the memo and its idle timer at once.
  test("closing the dashboard releases its memo", () => {
    const dash = Dashboard.open({ dir });
    const src = dash.source;
    get(src, "/api/overview");
    expect(memoHeld(src).reads).toBeGreaterThan(0);
    expect(memoHeld(src).bodies).toBe(1);
    dash.close();
    expect(memoHeld(src)).toEqual({ reads: 0, bodies: 0, bodyBytes: 0 });
  });
});
