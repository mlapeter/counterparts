/**
 * WS1 (2026-12-09): a held or removed memory's words leave the published wake
 * at once — the dashboard's, a delivery's, the chat wake's and the dream's.
 *
 * The published bundle (`self.briefing`) is a frozen copy composed at the last
 * publish. Before WS1 a chat's delete (the hold) and the owner's removal hid a
 * memory from every read but that one: the dashboard's views, a delivery that
 * could not assemble (no budget, no date, another ceiling) and the night's
 * dream got its words until something else republished.
 *
 * Every test here starts from a bundle that CARRIES the memory's words (checked
 * first, so none is vacuous), and each reader is asked through its own door:
 * the dashboard over HTTP (`startDashboard` + fetch `/api/mind`), the chat wake
 * as claude.ai calls it (`wake`, no `injectionBudgetBytes`), a session start
 * off the published ceiling and with no date, and the dream's read of the
 * bundle. Each test also asks that the reader still gets the OTHER memory, so
 * "no words" is never "no wake".
 *
 * Hermetic: one temp dir per test, removed after it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { startDashboard } from "../src/adapters/dashboard/web/server.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { Counterpart } from "../src/core/counterpart.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { BOOTSTRAP, BRIEFING_KEY, WAKE_SHOWN_KEY, readSentinel } from "../src/core/self/index.js";

const SECRET = "marmalade-quill";
const VICTIM = `Still deciding where the ${SECRET} lantern goes: the blue shed or the garage loft?`;
const OTHER_WORD = "hygienist";
const OTHER = `Still deciding whether the second-Tuesday cleaning with the new ${OTHER_WORD} works.`;
const AT = "2026-12-09";
const CEILING = 9000;

let root: string;
let dir: string;
let priorEnv: string | undefined;
const closers: (() => void | Promise<void>)[] = [];

beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = mkdtempSync(join(tmpdir(), "counterparts-ws1-"));
  dir = join(root, "store");
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
  else process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = priorEnv;
  rmSync(root, { recursive: true, force: true });
});

/** claude.ai's own server, in process: the chat wake and delete_memory are its tools. No injection budget. */
function chat(): McpServer {
  const s = openServer({
    dir,
    host: CLAUDE_AI_HOST,
    env: {},
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  closers.push(() => s.counterpart.close());
  return s;
}

const said = (r: { structuredContent: Record<string, unknown>; content: { text?: string }[] }): string =>
  `${JSON.stringify(r.structuredContent)}\n${r.content.map((c) => c.text ?? "").join("\n")}`;

/**
 * Two open questions written through claude.ai's `remember`, then published
 * (`rebrief`, the owner's lever: the same render a boundary runs) to the
 * ceiling. Returns the server, the session, and the victim's id — shown in
 * this conversation, so the delete may take it.
 */
async function written(): Promise<{ s: McpServer; session: string; id: string }> {
  const s = chat();
  const session = String((await s.call("wake", {})).structuredContent["session"]);
  const id = String((await s.call("remember", { session, kind: "fact", text: VICTIM, title: "Lantern spot", unresolved: true, about: "owner" })).structuredContent["id"]);
  await s.call("remember", { session, kind: "fact", text: OTHER, title: "Cleaning day", unresolved: true, about: "owner" });
  const published = s.counterpart.rebrief({ budgetBytes: CEILING, at: AT });
  expect(published.published).toBe(true);
  // NOT VACUOUS: the published bundle carries both.
  const stored = s.counterpart.store.getMeta(BRIEFING_KEY) ?? "";
  expect(stored).toContain(SECRET);
  expect(stored).toContain(OTHER_WORD);
  await s.call("recall", { session, ids: [id] });
  // NOT VACUOUS: a chat's server with no ceiling of its own is handed the bundle as published.
  expect(said(await chat().call("wake", {}))).toContain(SECRET);
  return { s, session, id };
}

/** The dashboard as the owner opens it: its own read-only handle, over HTTP. */
async function mind(): Promise<string> {
  const running = await startDashboard({ dir, port: 0 });
  try {
    const res = await fetch(`${running.url}/api/mind`);
    expect(res.status).toBe(200);
    return await res.text();
  } finally {
    await running.stop();
  }
}

/** The night's dream reads the bundle through the context the root gives it. */
function dreamRead(cp: Counterpart): string {
  const ctx = (cp as unknown as { dreams: { ctx: { wake(): string | null } } }).dreams.ctx;
  return ctx.wake() ?? "";
}

/** Every reader of the published bundle, each through its own door. */
async function readers(s: McpServer): Promise<Record<string, string>> {
  const cp = s.counterpart;
  const out: Record<string, string> = {};
  // A chat's own server process, which no host told a ceiling (the one that
  // published did, through its rebrief): the road that delivered the bundle as it was.
  out["chat wake (no budget)"] = said(await chat().call("wake", {}));
  out["session start, another ceiling"] = cp.wake(CEILING + 3000, { date: AT }).text;
  out["session start, no date"] = cp.wake(CEILING, {}).text;
  out["dashboard read (self.wake)"] = cp.self.wake().text;
  out["dream"] = dreamRead(cp);
  out["dashboard /api/mind"] = await mind();
  return out;
}

function expectNoWords(read: Record<string, string>, opts: { other?: boolean } = {}): void {
  const doors = Object.keys(read);
  // Collected, not stopped at the first: every door that carries a word is named.
  expect(doors.filter((d) => (read[d] ?? "").includes(SECRET))).toEqual([]);
  // Never the bootstrap line over a full store.
  expect(doors.filter((d) => (read[d] ?? "").includes(BOOTSTRAP))).toEqual([]);
  // Not "no words" by being no wake: the other open question is still there.
  if (opts.other !== false) expect(doors.filter((d) => d !== "dashboard /api/mind" && !(read[d] ?? "").includes(OTHER_WORD))).toEqual([]);
}

describe("WS1: a delete through the real doors leaves no word of the memory in any wake", () => {
  test("claude.ai's delete_memory: the stored bundle is composed again at once, and every reader carries no word of it", async () => {
    const { s, session, id } = await written();
    // NOT VACUOUS: before the delete, the frozen roads carry it.
    expect(s.counterpart.self.wake().text).toContain(SECRET);
    expect(s.counterpart.wake(CEILING + 3000, { date: AT }).text).toContain(SECRET);

    const held = (await s.call("delete_memory", { session, id })).structuredContent;
    expect(held["reason"]).toBe("held");
    // The door republished: the stored bundle itself has no word of it, and still has the other.
    const stored = s.counterpart.store.getMeta(BRIEFING_KEY) ?? "";
    expect(stored).not.toContain(SECRET);
    expect(stored).toContain(OTHER_WORD);
    expectNoWords(await readers(s));
  });

  test("the console's removal (`counterparts remove <id> --confirm`): composed again at once, every reader clean", async () => {
    const { s, id } = await written();
    const lines: string[] = [];
    const io: Io = { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l), prompt: async () => id };
    const code = await run(["remove", id, "--confirm"], { io, env: { COUNTERPARTS_DATA_DIR: dir } });
    expect({ code, removed: lines.includes(`Removed ${id}.`) }).toEqual({ code: 0, removed: true });
    const stored = s.counterpart.store.getMeta(BRIEFING_KEY) ?? "";
    expect(stored).not.toContain(SECRET);
    expect(stored).toContain(OTHER_WORD);
    expectNoWords(await readers(s));
  });
});

describe("WS1: a bundle older than a hold or a removal, not yet composed again, is never served", () => {
  // The store's own doors, which republish nothing: what every reader gets when
  // the door's republish has not happened (another process, a failure, the sweep).
  const doors: [string, (cp: Counterpart, id: string) => void][] = [
    ["a hold", (cp, id) => expect(holdForRemoval(cp.store, id).ok).toBe(true)],
    ["an owner removal", (cp, id) => void ownerRemoval(cp.store, { targetId: id, actor: "owner", reason: "test", requestedAt: Date.now() })],
  ];
  for (const [name, door] of doors) {
    test(`after ${name}: every reader gets a fresh assembly with the deny-list — the other memory, never this one`, async () => {
      const { s, id } = await written();
      door(s.counterpart, id);
      // The stored bundle is still the frozen one: what follows reads past it.
      expect(s.counterpart.store.getMeta(BRIEFING_KEY) ?? "").toContain(SECRET);
      const read = await readers(s);
      expectNoWords(read);
      // A whole bundle: its sentinel reads intact.
      const dash = s.counterpart.self.wake();
      expect(dash.ok).toBe(true);
      expect(readSentinel(dash.text).intact).toBe(true);
    });
  }

  test("with nothing to assemble from (no record of the published room): the least wake — whole, naming no memory, not the bootstrap line", async () => {
    const { s, id } = await written();
    expect(holdForRemoval(s.counterpart.store, id).ok).toBe(true);
    // A bundle an older build published has no record of what it showed or in what room.
    s.counterpart.store.setMeta(WAKE_SHOWN_KEY, "");
    const read = await readers(s);
    expectNoWords(read, { other: false });
    for (const door of ["session start, another ceiling", "session start, no date", "dashboard read (self.wake)", "dream"]) {
      expect({ door, intact: readSentinel(read[door] ?? "").intact }).toEqual({ door, intact: true });
      expect({ door, blank: (read[door] ?? "").trim().length > 0 }).toEqual({ door, blank: true });
    }
    expect(s.counterpart.self.wake().ok).toBe(true);
  });
});
