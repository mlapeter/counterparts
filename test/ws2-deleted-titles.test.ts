/**
 * WS2 (2026-12-09, WS1's follow-ups): a deleted memory's title leaves every
 * road a wake or a turn takes, not only the published bundle.
 *
 * WS1 made the published bundle honour a hold. These are the readers beside
 * it that read a row's title with `Store#row`, which answers for a held row as
 * for any other (only `read`/`readProse` refuse one):
 *
 *   - the turn lane ("Waiting on …, ask when it fits", `owedForTurn`) on every
 *     attended Claude Code turn, and its per-folder cache in meta
 *     (`OWNER_ITEMS_KEY`), which a hold did not change the key of;
 *   - a sunk handoff's words in that lane, which add the titles of the
 *     memories its lead names;
 *   - "Elsewhere" (the wake's shape) and "Today, elsewhere" (the old road),
 *     both off `Store#memoryTitlesByScopeSince`;
 *   - "Last night"'s reflection, named by its entry's title;
 *   - the sidebar's status file, which only the console's removal chased.
 *
 * Every test first shows the words ARE there (so none is vacuous), then holds
 * the memory through a real door, then reads through the reader's own door.
 *
 * Hermetic (CLAUDE.md): a fresh temp dir per test, removed afterwards; the
 * hooks run as child processes with COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1 and a
 * temp HOME. Every word is invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { CLAUDE_CODE_BUDGET_BYTES } from "../src/adapters/config.js";
import { startDashboard } from "../src/adapters/dashboard/web/server.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode } from "../src/adapters/scopes.js";
import { sidebarStatusPath, writeSidebarStatus } from "../src/adapters/sidebar-status.js";
import { Counterpart } from "../src/core/counterpart.js";
import { OWNER_ITEMS_KEY, WAKE_SHAPE_KEY, owedItems } from "../src/core/counterpart-wake-shape.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { TODAY_SO_FAR_HEAD } from "../src/core/handoff/last-here.js";
import { readSentinel } from "../src/core/self/index.js";
import { SELF_TUNABLES, WAKE_SHAPE_LIMITS } from "../src/core/self/tunables.js";
import { readableDate } from "../src/core/time.js";

const BUDGET = CLAUDE_CODE_BUDGET_BYTES;
const MIN = 60_000;
const HOUR = 60 * MIN;
const OWN = "aaaa1111-0000-4000-8000-000000000001";
const OTHER = "bbbb2222-0000-4000-8000-000000000002";
const sid = (n: number): string => `cccc3333-0000-4000-8000-${String(n).padStart(12, "0")}`;
const START = 20;
/** The held memory's word, and the stem a term index keeps of it. */
const SECRET = "marmalade-quill";
const STEM = "marmalad";

let root: string;
let storeDir: string;
let conf: string;
let HERE: string;
let THERE: string;
const open: { close(): void | Promise<void> }[] = [];
let next = 0;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-ws2-")));
  storeDir = join(root, "store");
  conf = join(root, "conf");
  HERE = join(root, "garden");
  THERE = join(root, "bakery");
  for (const d of [HERE, THERE, conf]) mkdirSync(d, { recursive: true });
  next = 100;
});

afterEach(async () => {
  for (const c of open.splice(0).reverse()) {
    try {
      await c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

const NOW = Date.now();

function brain(opts: { shape?: boolean } = {}): { c: Counterpart; at(t: number): void } {
  let clock = NOW;
  const c = Counterpart.open({ dir: storeDir, now: () => clock, timeZone: "UTC", budgetBytes: BUDGET, identity: { name: "Wren" } });
  open.push(c);
  c.store.setMeta(WAKE_SHAPE_KEY, opts.shape === false ? "off" : "on");
  c.store.setMeta("livedDay", String(START));
  return { c, at: (t) => void (clock = t) };
}

function put(c: Counterpart, body: string, title: string, more: { scope?: string; about?: string; status?: "asked" | "planned" | "done"; unresolved?: boolean; session?: string } = {}): string {
  return c.store.put({
    type: "memory",
    kind: "fact",
    body,
    title,
    ...(more.status === undefined ? {} : { status: more.status }),
    ...(more.unresolved === true ? { meta: { unresolved: true } } : {}),
    about: (more.about ?? "work") as "work",
    salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 },
    origin: { session: more.session ?? OWN, scope: more.scope ?? HERE },
  });
}

/** Rarity needs a store to be rare in: forty everyday notes. */
const WORDS = ["garden", "kettle", "ladder", "window", "basket", "pencil", "blanket", "lantern", "bucket", "hammer", "teapot", "mirror", "candle", "saddle", "wagon", "button", "pillow", "carpet", "drawer", "shovel"];
function filled(opts: { shape?: boolean } = {}): ReturnType<typeof brain> {
  const b = brain(opts);
  for (let i = 0; i < 40; i++) put(b.c, `Moved the ${WORDS[i % WORDS.length] ?? ""} beside the ${WORDS[(i * 7 + 3) % WORDS.length] ?? ""} today.`, `Day note ${String(i)}`, { session: OTHER });
  return b;
}

function scopes(modes: Readonly<Record<string, ScopeMode>>): void {
  let reg = null;
  for (const [dir, mode] of Object.entries(modes)) reg = setScope(reg, dir, mode, { at: "2026-09-22" });
  if (reg !== null) writeScopes(join(conf, "scopes.json"), reg);
}

function hookEnv(): Record<string, string | undefined> {
  const config = join(conf, "claude-code.json");
  writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: "UTC" }));
  if (!existsSync(join(conf, "scopes.json"))) scopes({ [HERE]: "on", [THERE]: "on" });
  const env: Record<string, string | undefined> = { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: storeDir, COUNTERPARTS_CONFIG: config, HOME: join(root, "home") };
  delete env["CLAUDE_CODE_SESSION_ATTENDED"];
  return env;
}

/** The real SessionStart hook, a child process: the wake block as the model gets it. */
function hook(o: { cwd?: string } = {}): string {
  const env = hookEnv();
  delete env["CLAUDE_CODE_ENTRYPOINT"];
  const r = spawnSync(process.execPath, ["run", new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname], {
    encoding: "utf8",
    input: JSON.stringify({ session_id: sid((next += 1)), hook_event_name: "SessionStart", source: "startup", cwd: o.cwd ?? HERE }),
    env,
  });
  expect(r.status).toBe(0);
  const model = r.stdout.startsWith("{") ? String((JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "") : r.stdout;
  const s = readSentinel(model.slice(Math.max(0, model.indexOf("<!-- counterparts:wake "))));
  if (!s.present) console.log(`HOOK OUT:\n${r.stdout}\n${r.stderr}`);
  expect(s.present).toBe(true);
  return model;
}

/** The real UserPromptSubmit hook, a child process, in an attended session: what the model is handed with the turn. */
function prompt(text: string, o: { cwd?: string } = {}): string {
  const env = hookEnv();
  env["CLAUDE_CODE_ENTRYPOINT"] = "cli";
  const r = spawnSync(process.execPath, ["run", new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname], {
    encoding: "utf8",
    input: JSON.stringify({ session_id: sid((next += 1)), hook_event_name: "UserPromptSubmit", prompt: text, cwd: o.cwd ?? HERE }),
    env,
  });
  expect(r.status).toBe(0);
  return r.stdout.startsWith("{") ? String((JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "") : r.stdout;
}

/** A Claude Code session's own MCP server, in process, in `scope`. */
function mcp(scope: string): McpServer {
  const s = openServer({ dir: storeDir, session: sid((next += 1)), scope });
  open.push({ close: () => s.counterpart.close() });
  return s;
}

/** Shown in this conversation (recall by id), then deleted with `remember`'s remove: the chat's hold. */
async function deleteThroughMcp(id: string, scope: string): Promise<void> {
  const s = mcp(scope);
  await s.call("recall", { ids: [id] });
  const out = (await s.call("remember", { remove: { id } })).structuredContent["remove"] as Record<string, unknown> | undefined;
  expect(out?.["reason"]).toBe("held");
}

const ASK = "Waiting on Wren, ask when it fits";

describe("WS2: the turn lane never names a deleted memory", () => {
  const VICTIM = `Which ${SECRET} glaze for the kiln shelf? Wren to choose between the two suppliers.`;
  const CONTROL = "Which saddle stitch thread for the leather apron? Wren to choose the colour.";

  test("delete_memory over MCP: the cache holds none of it at once, and the next touching turn does not raise it; the other item still is", async () => {
    const w = filled();
    const { c } = w;
    w.at(NOW - 2 * 24 * HOUR);
    const victim = put(c, VICTIM, `Kiln shelf ${SECRET} glaze: Wren to choose`, { status: "asked", unresolved: true });
    const control = put(c, CONTROL, "Apron saddle stitch thread: Wren to choose", { status: "asked", unresolved: true });
    w.at(NOW);
    // NOT VACUOUS: the lane holds it (a read; nothing is raised).
    expect(JSON.stringify(owedItems(c, HERE))).toContain(SECRET);
    // A turn of enough words that touches neither builds the folder's cache, with the title in it.
    expect(prompt("Watered the tomatoes and tied up the beans along the fence.")).not.toContain(ASK);
    expect(c.store.getMeta(OWNER_ITEMS_KEY) ?? "").toContain(SECRET);

    await deleteThroughMcp(victim, HERE);
    // The door's own scrub: no word of it waits in meta for the next turn.
    expect(c.store.getMeta(OWNER_ITEMS_KEY) ?? "").not.toContain(STEM);

    const turn = prompt(`The kiln shelf ${SECRET} glaze is flaking again; the old wash came off in the bisque firing.`);
    expect(turn).not.toContain(SECRET);
    expect(turn).not.toContain(victim);
    expect(c.store.getMeta(OWNER_ITEMS_KEY) ?? "").not.toContain(STEM);
    // Not "no lane": the other item is still raised when a turn touches it.
    expect(prompt("The apron saddle stitch thread snapped again on the leather strap.")).toContain(`${ASK}: Apron saddle stitch thread: Wren to choose`);
    expect(JSON.stringify(owedItems(c, HERE))).toContain(control);
  });

  test("the console's removal (`counterparts remove <id> --confirm`) lets the cached lists go too", async () => {
    const w = filled();
    const { c } = w;
    w.at(NOW - 2 * 24 * HOUR);
    const victim = put(c, VICTIM, `Kiln shelf ${SECRET} glaze: Wren to choose`, { status: "asked", unresolved: true });
    w.at(NOW);
    expect(prompt("Watered the tomatoes and tied up the beans along the fence.")).not.toContain(ASK);
    expect(c.store.getMeta(OWNER_ITEMS_KEY) ?? "").toContain(SECRET);
    const lines: string[] = [];
    const io: Io = { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l), prompt: async () => victim };
    const prior = process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
    process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
    try {
      expect(await run(["remove", victim, "--confirm"], { io, env: { COUNTERPARTS_DATA_DIR: storeDir } })).toBe(0);
    } finally {
      if (prior === undefined) delete process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
      else process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = prior;
    }
    expect(lines.join("\n")).toContain("wake.owner.items");
    expect(c.store.getMeta(OWNER_ITEMS_KEY) ?? "").not.toContain(STEM);
  });

  test("a hold through the store alone (no door's scrub): the cache is built again, and another folder's entry with the words goes", () => {
    const w = filled();
    const { c } = w;
    w.at(NOW - 2 * 24 * HOUR);
    // Personal: every folder's list carries it.
    const victim = put(c, VICTIM, `Kiln shelf ${SECRET} glaze: Wren to choose`, { status: "asked", unresolved: true, about: "owner" });
    w.at(NOW);
    expect(prompt("Watered the tomatoes and tied up the beans along the fence.", { cwd: THERE })).not.toContain(ASK);
    expect(prompt("Watered the tomatoes and tied up the beans along the fence.")).not.toContain(ASK);
    expect(c.store.getMeta(OWNER_ITEMS_KEY) ?? "").toContain(SECRET);
    expect(holdForRemoval(c.store, victim).ok).toBe(true);
    const turn = prompt(`The kiln shelf ${SECRET} glaze is flaking again; the old wash came off in the bisque firing.`);
    expect(turn).not.toContain(SECRET);
    expect(turn).not.toContain(victim);
    // Rebuilt for this folder; the other folder's entry, written before the hold, is not kept beside it.
    expect(c.store.getMeta(OWNER_ITEMS_KEY) ?? "").not.toContain(STEM);
  });

  test("a sunk handoff whose lead names a deleted memory: its words in the lane carry none of the memory's title", () => {
    const w = filled();
    const { c } = w;
    w.at(NOW - 3 * 24 * HOUR);
    const victim = put(c, VICTIM, `Kiln shelf ${SECRET} glaze: Wren to choose`, { status: "asked", unresolved: true });
    w.at(NOW - 60 * HOUR);
    c.writeHandoff("SHELF: build the cooling rack once the stain dries.", { scope: HERE, session: OTHER });
    w.at(NOW - 40 * HOUR);
    c.writeHandoff(`GLAZE: waiting on Wren to pick the spring glaze recipe, see ${victim}.`, { scope: HERE, session: OWN });
    w.at(NOW);
    for (let i = 0; i <= WAKE_SHAPE_LIMITS.LEAD_SHOWN_SINK; i++) hook();
    expect(holdForRemoval(c.store, victim).ok).toBe(true);
    const items = owedItems(c, HERE);
    expect(JSON.stringify(items)).not.toContain(STEM);
    // The handoff is its own item now (no asked memory left to join), by its own words only.
    expect(items.some((i) => i.kind === "handoff")).toBe(true);
  });
});

describe("WS2: the wake's other title readers", () => {
  test("Elsewhere (the wake's shape) and Today, elsewhere (the old road): a deleted memory's title is in neither, and its folder's next title takes the slot", async () => {
    const w = brain();
    const { c } = w;
    scopes({ [HERE]: "on", [THERE]: "on" });
    // Seconds apart, not hours: "Today, elsewhere" reads from the start of today.
    w.at(NOW - 2000);
    put(c, "The proofing shelf moved to the north wall.", "Proofing shelf on the north wall", { scope: THERE, session: OTHER });
    w.at(NOW - 1000);
    const victim = put(c, `The ${SECRET} sourdough starter is in the blue crock.`, `Starter ${SECRET} in the blue crock`, { scope: THERE, session: OTHER });
    w.at(NOW);
    expect(c.rebrief({ budgetBytes: BUDGET, at: c.store.today() }).published).toBe(true);
    // NOT VACUOUS: both roads name it.
    expect(hook()).toContain(SECRET);
    c.store.setMeta(WAKE_SHAPE_KEY, "off");
    const old = hook();
    expect(old).toContain(SECRET);
    expect(old).toContain("Today, elsewhere");

    await deleteThroughMcp(victim, THERE);
    const plain = hook();
    expect(plain).not.toContain(SECRET);
    expect(plain).toContain("Proofing shelf on the north wall");
    c.store.setMeta(WAKE_SHAPE_KEY, "on");
    const shaped = hook();
    expect(shaped).not.toContain(SECRET);
    expect(shaped).toContain("Proofing shelf on the north wall");
  });

  test("the store's read itself: a held row neither shows nor takes a folder's slot", () => {
    const w = brain();
    const { c } = w;
    w.at(NOW - 2 * HOUR);
    const kept = put(c, "The proofing shelf moved.", "Proofing shelf moved", { scope: THERE, session: OTHER });
    w.at(NOW - HOUR);
    const victim = put(c, `The ${SECRET} starter.`, `Starter ${SECRET}`, { scope: THERE, session: OTHER });
    const before = c.store.memoryTitlesByScopeSince(NOW - 3 * HOUR, { perScope: 1 }).map((m) => m.id);
    expect(before).toContain(victim);
    expect(holdForRemoval(c.store, victim).ok).toBe(true);
    const after = c.store.memoryTitlesByScopeSince(NOW - 3 * HOUR, { perScope: 1 });
    expect(JSON.stringify(after)).not.toContain(SECRET);
    expect(after.map((m) => m.id)).toContain(kept);
  });

  test("Last night: a reflection whose entry was deleted is named as 'a reflection', never by the entry's title", () => {
    const w = brain();
    const { c } = w;
    const today = c.store.today();
    c.store.openDream({ id: "drm_00000000a001", day: c.store.livedDay(), date: today });
    c.store.recordDreamChange("drm_00000000a001", { action: "link" });
    c.store.updateDream("drm_00000000a001", { state: "journaled", title: "The oven that wouldn't cool", journal: "Journal words." });
    const entry = put(c, "A look back.", `Reflected: The ${SECRET} that became machinery`, { about: "me" });
    c.store.openReflection({ id: "rfl_00000000b001", day: c.store.livedDay(), date: today, dreamId: "drm_00000000a001", questions: [], shown: [] });
    c.store.updateReflection("rfl_00000000b001", { state: "reflected", entry: "Entry words.", entryId: entry, detail: {} });
    expect(hook()).toContain(`reflection "The ${SECRET} that became machinery"`);
    expect(holdForRemoval(c.store, entry).ok).toBe(true);
    const wake = hook();
    expect(wake).not.toContain(SECRET);
    expect(wake).toContain("Last night:");
  });
});

describe("WS2: Today so far here", () => {
  const S = SELF_TUNABLES as { TODAY_SO_FAR: boolean };
  let was = S.TODAY_SO_FAR;
  beforeEach(() => {
    was = S.TODAY_SO_FAR;
    S.TODAY_SO_FAR = true;
  });
  afterEach(() => {
    S.TODAY_SO_FAR = was;
  });

  test("a chapter whose session-written summary was deleted is named by its title alone", () => {
    const D = "2026-10-24";
    const at = (h: number): number => Date.parse(`${D}T00:00:00Z`) + h * HOUR;
    let now = at(7);
    const c = Counterpart.open({ dir: storeDir, budgetBytes: BUDGET, now: () => now, timeZone: "UTC" });
    open.push(c);
    const chapter = (title: string, session: string, h: number): string => {
      now = at(h);
      return c.store.put({
        type: "episode",
        kind: "self",
        title,
        body: `## chapter 1 — ${readableDate(D)} · lived day 1\n\nWhat happened in ${title}.\n`,
        meta: { sessionId: session, chapters: 1 },
        source: "episode",
        origin: { session, scope: HERE },
      });
    };
    const morning = chapter("Potting on the tomatoes", sid(1), 9);
    const summary = c.store.put({
      type: "memory",
      kind: "self",
      body: `I potted on the tomatoes beside the ${SECRET} trellis and chose the deeper pots.`,
      meta: { episodeId: morning, chapter: 1, chapterSummary: "written" },
      source: "episode",
      origin: { session: sid(1), scope: HERE, ref: morning },
    });
    chapter("Netting the brassicas", sid(2), 14);
    now = at(15);
    const wake = (): string => {
      c.rebrief({ budgetBytes: BUDGET, at: D });
      return c.wake(BUDGET, { date: D }, { scope: HERE, session: sid(9), exportsFrom: () => true }).text;
    };
    const before = wake().split("\n").find((l) => l.startsWith(`${TODAY_SO_FAR_HEAD} `)) ?? "";
    expect(before).toContain(SECRET);
    expect(holdForRemoval(c.store, summary).ok).toBe(true);
    const text = wake();
    expect(text).not.toContain(SECRET);
    expect(text.split("\n").find((l) => l.startsWith(`${TODAY_SO_FAR_HEAD} `)) ?? "").toContain(`"Potting on the tomatoes" (${morning})`);
  });
});

describe("WS2: the dashboard's wake list", () => {
  test("/api/mind after a hold: a nearby memory the published wake showed is not named by its title", async () => {
    const { c } = brain();
    const victim = put(c, `The ${SECRET} lantern hangs in the blue shed.`, `Lantern ${SECRET} in the shed`, { about: "owner" });
    expect(c.rebrief({ budgetBytes: BUDGET, at: c.store.today() }).published).toBe(true);
    // The hints lane's showing, as a publish records it (`recordHintDisplay`).
    c.store.recordHintDisplay(c.store.livedDay(), [{ id: victim, load: 0 }]);
    const mind = async (): Promise<string> => {
      const running = await startDashboard({ dir: storeDir, port: 0 });
      try {
        const res = await fetch(`${running.url}/api/mind`);
        expect(res.status).toBe(200);
        return await res.text();
      } finally {
        await running.stop();
      }
    };
    // NOT VACUOUS: the list names it by title.
    expect(await mind()).toContain(`Lantern ${SECRET}`);
    expect(holdForRemoval(c.store, victim).ok).toBe(true);
    expect(await mind()).not.toContain(SECRET);
  });
});

describe("WS2: the sidebar's status file after a chat's delete", () => {
  test("remember's remove over MCP chases the file, and the next write leaves the memory out", async () => {
    const config = join(root, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: storeDir }));
    const s = mcp(HERE);
    const id = String((await s.call("remember", { text: `The ${SECRET} lantern hangs in the blue shed.`, title: `Lantern ${SECRET}`, about: "owner" })).structuredContent["id"]);
    await s.call("remember", { text: "The dentist moved the cleaning to the second Tuesday.", about: "owner" });
    expect(writeSidebarStatus({ configPath: config, dataDir: storeDir }).written).toBe(true);
    const file = sidebarStatusPath(config);
    // NOT VACUOUS: the file holds its words.
    expect(readFileSync(file, "utf8")).toContain(SECRET);

    await s.call("recall", { ids: [id] });
    const out = (await s.call("remember", { remove: { id } })).structuredContent["remove"] as Record<string, unknown>;
    expect(out["reason"]).toBe("held");
    expect(existsSync(file) ? readFileSync(file, "utf8") : "").not.toContain(SECRET);
    // The writer's next pass: still no word of it.
    writeSidebarStatus({ configPath: config, dataDir: storeDir });
    expect(existsSync(file) ? readFileSync(file, "utf8") : "").not.toContain(SECRET);
  });
});
