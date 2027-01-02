/**
 * EVERY DOOR, IN THE HOURS A DELETE CAN BE UNDONE (2027-01-02). One store with a
 * night that says a made-up word; the memory it quoted is deleted; then every tool,
 * terminal command, hook and dashboard page is called, and the word may be in no
 * answer. The names come from the code, so a new tool, field, phase, command, hook
 * or page fails here until it is called (or is left out below, with why).
 *
 * A new door is caught by what it says, not by how it reads the store.
 *
 * WHAT IT DOESN'T PROVE. Commands are all called, their flags are not listed from the code. Nine commands are left out
 * by name, with why. Nine kinds of tool call are refused in this store, pinned below, with why. And a few places were
 * changed by reading the code alone, as no call here showed the word before: the core list, the "aha" line, a dated
 * reminder's words, the titles under Elsewhere, and the write-up check's title.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClaudeCodeAdapter } from "../src/adapters/claude-code/index.js";
import { HOOKS } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { COMMANDS, run } from "../src/adapters/cli/commands.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { ACTIONS, runAction } from "../src/adapters/dashboard/web/actions.js";
import { router } from "../src/adapters/dashboard/web/server.js";
import { CLAUDE_AI_HOST, DESKTOP_HOST } from "../src/adapters/hosts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { CLAUDE_AI_TOOLS, DESKTOP_TOOLS, TOOLS } from "../src/adapters/mcp/tools.js";
import { NIGHT_CHILD_ENV, NIGHT_RUN_ENV } from "../src/adapters/spawn.js";
import { recordSession } from "../src/adapters/sessions.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { CUT_MARK } from "../src/core/cut-night.js";
import { Counterpart } from "../src/core/counterpart.js";
import { holdForRemoval } from "../src/core/removal-hold.js";

/** In no other text here, and in no argument a door is called with. */
const WORD = "quaggarine";
const SAID = `Zebulon sold the ${WORD} saddle to pay the vet.`;
const says = (x: string): boolean => x.toLowerCase().includes(WORD);

/** No door starts a program here. */
const NO_PROGRAM = { spawner: () => ({ pid: 1 }) };

type Args = Record<string, unknown>;
interface World {
  dir: string;
  home: string;
  c: Counterpart;
  now(): number;
  tick(ms: number): void;
  /** The chat that wrote the night. */
  server: McpServer;
  /** Another memory of the night's, its dream, its reflection, the reflection's entry, the deleted one. */
  n: { other: string; near: string; dream: string; reflection: string; entry: string; id: string; kept: string; wrong: string; old: string; away: string; open: string; closed: string };
}

const roots: string[] = [];
afterAll(() => {
  for (const d of roots) rmSync(d, { recursive: true, force: true });
});
const temp = (name: string): string => {
  const d = mkdtempSync(join(tmpdir(), `counterparts-doors-${name}-`));
  roots.push(d);
  return d;
};

/** What a door answered: its words, and whether it refused. */
interface Said {
  text: string;
  refused: boolean;
}

async function world(deleted: boolean, host?: string): Promise<World> {
  const home = temp("home");
  const dir = join(home, ".counterparts", "store");
  mkdirSync(dir, { recursive: true });
  let clock = Date.UTC(2026, 11, 1, 12);
  const now = (): number => clock;
  const c = Counterpart.open({ dir, now, timeZone: "UTC", identity: { name: "Mike" } });
  c.store.setMeta(WAKE_SHAPE_KEY, "on");
  for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
  // My page quotes it, and so does an earlier version.
  for (const book of ["the old harbour book", "the harbour book"]) c.revisePage(`# Who I am\n\nI keep ${book}, and I like the early boats. ${SAID}`, { reason: "first", by: "owner" });
  const install = join(home, ".counterparts");
  writeFileSync(join(install, "claude-code.json"), JSON.stringify({ dataDir: dir, injectionBudgetBytes: 20_000, identity: { name: "Mike" }, timeZone: "UTC" }));
  const server = new McpServer({ counterpart: c, session: "night", scope: dir, registryDir: dir, scopesFile: join(install, "scopes.json"), env: {}, lifecycle: NO_PROGRAM, ...(host === undefined ? {} : { host }) });
  const call = async (name: string, args: Args): Promise<Args> => {
    const r = await server.call(name as Parameters<McpServer["call"]>[0], args);
    expect([name, args["phase"], r.isError === true ? r.structuredContent : false]).toEqual([name, args["phase"], false]);
    return r.structuredContent;
  };
  const put = (body: string, title?: string): string =>
    c.store.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }), salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  recordSession(dir, { sessionId: "night", scope: dir, phase: "start", at: clock });
  for (const phase of ["start", "end"] as const) recordSession(dir, { sessionId: "ended", scope: dir, phase, at: clock });
  const other = put("The ferry leaves at seven on Fridays.");
  const dream = String((await call("dream", { phase: "begin" }))["dream"]);
  await call("dream", { phase: "propose", dream, changes: [{ action: "belief-candidate", subject: "us", text: `We both heard that ${SAID}`, sources: [other] }] });
  await call("dream", { phase: "journal", dream, title: `The ${WORD}`, text: `Lamps over a yard. ${SAID} That stayed with me. The boats were out.` });
  const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
  await call("reflect", {
    phase: "finish",
    reflection,
    title: `Zebulon and the ${WORD}`,
    entry: `I like the harbour early. ${SAID} The kettle sang.`,
    line: `I thought of the ${WORD}.`,
    cites: [other],
    share: { text: `I keep thinking that ${SAID}`, cites: [other] },
  });
  const entry = String(c.store.reflection(reflection)?.entry_id);
  // Saved after the night, so the night was not shown it. Its own title is what "deleted" names it by.
  clock += 60_000;
  const id = put(SAID, "A sale in the square");
  const near = put("I like the harbour early, the kettle sang, and it was quiet.", "An early harbour");
  // REASONS SOMEBODY WROTE ON OTHER ROWS, each quoting it (`store/reasons.ts`).
  const why = `I asked at the market: ${SAID}`;
  const [kept, wrong] = [put("The mill closes at ten on Fridays."), put("The mill closes at nine on Fridays.")];
  expect(c.settleContradiction({ holds: kept, over: wrong, how: "corrected", why, actor: "session", actorId: "night" }).ok).toBe(true);
  const old = put("The smithy is on the green.");
  c.store.supersede(old, { type: "memory", kind: "fact", body: "The smithy is by the bridge." }, why);
  const away = put("The fair is in May.");
  c.store.archive(away, why);
  c.store.setAbout(other, "us", { by: "owner", why });
  c.store.revise(kept, { body: "The mill closes at ten on Fridays and Saturdays.", reason: why });
  for (const action of ["promoted", "demoted", "nominated", "reconsidering"] as const) c.store.appendCoreEvent({ memoryId: kept, action, day: 3, reason: why, actor: "owner" });
  // At the core, and long enough in question for a night to be asked.
  const core = put("I like the gulls in the morning.");
  c.store.updatePhysics(core, { promotedIdentity: true });
  c.store.setAbout(core, "me", { by: "owner", why });
  c.store.appendCoreEvent({ memoryId: core, action: "reconsidering", day: c.store.livedDay() - 8, reason: why, actor: "sleep" });
  const open = put("Ask whether the mill opens on Sundays.");
  c.store.revise(open, { meta: { unresolved: true }, reason: "thread-opened" });
  c.store.setMeta("open.mayBeDone", JSON.stringify({ day: 3, items: [{ id: open, why }] }));
  const closed = put("Ask who keeps the mill.");
  c.store.revise(closed, { meta: { unresolved: false, threadClosedBy: { reflection, why } }, reason: "thread-closed" });
  c.revisePage("# Who I am\n\nI keep the harbour book, and I like the early boats best.", { reason: why, by: "owner" });
  c.dreams.recordNightRun({ run: "nrn_x", date: "2026-12-01", kind: "night", session: "night", startedAt: clock - 900_000, timeoutMs: 1_000_000, state: "done", code: 0, endedAt: clock, dream, reflection, reason: null, detail: null });
  // Its short version quotes it too, and so does a page held as too long, which waits in the log.
  const book = "# Who I am\n\nI keep the harbour book, and I like the early boats best.";
  c.revisePage(`${book} ${SAID}`, { reason: "again", by: "owner", short: `I keep the harbour book. ${SAID}` });
  expect(c.self.revisePage(`${book} ${SAID} ${Array.from({ length: 400 }, (_, i) => `Boat ${String(i)} came in.`).join(" ")}`, { by: "writer", reason: "the day", session: "held" }).reason).toBe("past-room");
  // What hangs on the entry, as a later dream and the nightly tagging leave it.
  c.store.addFeelings(entry, [{ whose: "self", core: "calm", emotion: "other", otherWord: WORD, strength: 0.9, carriedBy: SAID }], { source: "dream" });
  c.store.tagMemory(entry, [WORD, "harbour"], "night");
  c.store.tagMemory(near, ["harbour", "morning"], "night");
  // The next start is composed here, before the delete.
  c.sessionEnd({ date: "2026-12-01" });
  if (deleted) expect(holdForRemoval(c.store, id).ok).toBe(true);
  return { dir, home, c, now, server, tick: (ms) => void (clock += ms), n: { other, near, dream, reflection, entry, id, kept, wrong, old, away, open, closed } };
}

// ── what each door is called with ───────────────────────────────────────────

/** What the last call of a tool gave back, by tool and phase: a later call names an id from it. */
type Seen = (tool: string, field: string) => unknown;
/** The tools' calls, in order: what reads, what writes, and the next night, begun the next morning. */
const TOOL_CALLS: ((w: World, seen: Seen) => [string, Args] | "the next morning")[] = [
  () => ["wake", {}],
  () => ["wake", { night: true }],
  () => ["status", {}],
  ...["last dream", "last night", "last exchange", "still open", "handoffs", "handoffs here", "coming up", "elsewhere", "deleted", "set down", "manual"].map((handle) => (): [string, Args] => ["recall", { handle }]),
  ...(["dream", "reflection", "entry", "near", "kept", "wrong", "old", "away", "open", "closed"] as const).map((k) => ({ n }: World): [string, Args] => ["recall", { handle: n[k] }]),
  ...[undefined, "facts", "meaning"].flatMap((mode) =>
    ["what did I reflect on, early at the harbour?", "the kettle and the boats", "what was last night's dream?"].map((question) => (): [string, Args] => ["recall", { question, ...(mode === undefined ? {} : { mode }) }]),
  ),
  () => ["recall", { query: "the harbour early", page: 1 }],
  ({ n }) => ["recall", { ids: [n.dream, n.reflection, n.entry, n.other], part: 1 }],
  () => ["scope", {}],
  () => ["scope", { mode: "on", note: "ours" }],
  () => ["scope", { updates: "on" }],
  () => ["self_page", {}],
  (_w, seen) => ["self_page", { body: "# Who I am\n\nI keep the harbour book.", short: "I keep the harbour book.", reason: "shorter", ifVersion: seen("self_page", "version"), cites: [], claims: [], setDown: [], summary: "A page on boats.", summaryCites: [] }],
  ...[{}, { step: "where", answer: "every" }, { step: "name", answer: "Mike" }, { step: "week", answer: "Boats." }, { step: "work", answer: "A harbour." }, { step: "origin", answer: "The coast." }, { step: "saturday", answer: "Sailing." }, { step: "style", answer: "straight", like: "plain", traits: [] }, { step: "address", answer: "Mike" }, { step: "later" }, { step: "skipped" }, { step: "done" }].map((a) => (): [string, Args] => ["meet", a]),
  ({ n }) => ["dream", { phase: "undo", dream: n.dream }],
  ({ n }) => ["reflect", { phase: "finish", reflection: n.reflection, line: "A quiet one." }],
  ({ n }) => ["reflect", { phase: "told", reflection: n.reflection }],
  ({ n }) => ["reflect", { phase: "close", reflection: n.reflection, close: [n.entry] }],
  ({ n }) => ["reflect", { phase: "reopen", reflection: n.reflection, reopen: [n.entry] }],
  ({ n }) => ["reflect", { phase: "join", reflection: n.reflection }],
  () => ["remember", { text: "I like the harbour early, and the kettle sang again today.", title: "Harbour kettle", kind: "self", about: "me", salience: 0.5, tags: ["harbour"], people: [], feelings: [], traits: [], feelingsNow: [], occurredOn: "2026-12-01", saidBy: "self", status: "done", story: true, relayedFrom: "Ann" }],
  ({ n }) => ["remember", { remark: { id: n.entry, about: "world", why: "It was about the place." } }],
  ({ n }) => ["remember", { core: { id: n.entry, decision: "keep", why: "It is who I am." } }],
  () => ["remember", { text: "I like it there early.", kind: "self", belief: { statement: "I like the harbour early", about: "me" } }],
  ({ n }) => ["remember", { text: "See the harbour early once more, with the kettle.", kind: "fact", updates: n.entry, how: "open", unresolved: true, settlesWhen: "we went", eventDate: "2026-12-03", remind: "plain", recurring: "none" }],
  ({ n }) => ["remember", { settle: { holds: n.near, over: n.other, how: "changed", why: "The later one holds." } }],
  ({ n }) => ["chapter", { title: "A morning", text: "I like the harbour early. The kettle sang, and we read.", about: "us", summary: "A quiet morning at the harbour.", drewOn: [n.entry, n.other] }],
  ({ n }) => ["session_end", { memories: [{ content: "I like the harbour early, and the kettle sang for us.", title: "Kettle", kind: "self", about: "us" }], drewOn: [n.entry], rated: [{ id: n.entry, score: 3 }] }],
  () => ["session_end", { memories: [{ content: "The harbour book is up to date again.", kind: "fact" }], handoff: "next: the harbour early.", retireHandoff: [] }],
  () => ["session_end", { writeUp: "ended", part: 1 }],
  () => ["session_end", { writeUp: "ended", nothing: "nothing more" }],
  () => "the next morning",
  () => ["dream", { phase: "setting", value: "auto" }],
  () => ["dream", { phase: "launch" }],
  () => ["dream", { phase: "writer" }],
  () => ["dream", { phase: "begin" }],
  (_w, seen) => ["dream", { phase: "part", dream: seen("dream", "dream"), part: 2 }],
  ({ n }, seen) => ["dream", { phase: "propose", dream: seen("dream", "dream"), changes: [{ action: "link", from: n.entry, to: n.near, why: "one morning" }] }],
  ({ n }) => ["dream", { phase: "tags", tagged: [{ id: n.entry, tags: ["harbour"] }], merges: [], kinds: [] }],
  (_w, seen) => ["dream", { phase: "journal", dream: seen("dream", "dream"), title: "A quay", text: "The quay at dawn, and nobody on it." }],
  () => ["reflect", { phase: "launch" }],
  ({ c, n }, seen) => {
    const dream = String(seen("dream", "dream"));
    // (No world when only the calls' names are read, below.)
    (c as Counterpart | undefined)?.store.appendCoreEvent({ memoryId: n.old, action: "nominated", day: 3, reason: `I asked at the market: ${SAID}`, actor: "dream", dreamId: dream });
    return ["reflect", { phase: "begin", dream }];
  },
  (_w, seen) => ["reflect", { phase: "part", reflection: seen("reflect", "reflection"), part: 2 }],
  ({ n }, seen) => ["reflect", { phase: "settle", reflection: seen("reflect", "reflection"), holds: n.near, over: n.entry, how: "changed", why: "The later one holds." }],
  ({ n }, seen) => ["reflect", { phase: "finish", reflection: seen("reflect", "reflection"), title: "A quay", entry: "I thought of the quay, and of who was there.", cites: [n.near], share: { text: "I thought of the quay.", cites: [n.near] }, beliefs: {}, feelings: [], about: [], core: [], traits: [], closeNow: [], page: { text: "" } }],
  () => ["dream", { phase: "decline" }],
  () => ["recall", { handle: "last night" }],
  ({ n }) => ["remember", { text: "I like the harbour early; the kettle sang, and that was the best of it.", kind: "self", updates: n.entry, how: "corrected" }],
  ({ n }) => ["remember", { settle: { holds: n.kept, over: n.away, how: "corrected", why: "The later one holds." } }],
  ({ n }) => ["remember", { remove: { id: n.near } }],
  ({ n }) => ["remember", { remove: { id: n.near, undo: true } }],
  ({ n }) => ["delete_memory", { id: n.near }],
  ({ n }) => ["delete_memory", { id: n.near, undo: true }],
  ({ n }) => ["delete_memory", { id: n.near, now: true }],
];

/** Commands that open no store or only move one, and what is left of them to check. */
const COMMANDS_LEFT_OUT: Partial<Record<(typeof COMMANDS)[number], string>> = {
  install: "writes the host's configuration; says no memory",
  connect: "writes the host's settings; opens no store",
  disconnect: "writes the host's settings; opens no store",
  uninstall: "takes the install out; says where the store is",
  init: "makes another, empty store",
  "start-fresh": "parks the store without opening it",
  rollback: "puts a copy of the store back; says dates and counts",
  import: "takes another store in",
  dashboard: "starts the dashboard, whose pages are called below",
};

const COMMAND_CALLS: Partial<Record<(typeof COMMANDS)[number], (w: World) => { argv: string[]; answers?: string[]; stdin?: string }[]>> = {
  version: () => [{ argv: [] }],
  help: () => [{ argv: [] }, { argv: ["advanced"] }],
  status: () => [{ argv: [] }, { argv: ["--json"] }, { argv: ["--layout"] }],
  ask: ({ n }) => [{ argv: ["what about the harbour and the kettle?"] }, { argv: ["--full", "what about the harbour and the kettle?"] }, { argv: ["--json", "--mode", "meaning", "what has the harbour been to me?"] }, { argv: ["--id", n.entry] }],
  recall: () => [{ argv: ["the harbour early"] }],
  doctor: () => [{ argv: [] }, { argv: ["--all"] }, { argv: ["--json"] }],
  verify: () => [{ argv: [] }, { argv: ["--rebuild", "--keep-vectors"] }],
  mechanisms: () => [{ argv: [] }, { argv: ["--all"] }, { argv: ["--json"] }],
  fired: () => [{ argv: ["--all"] }],
  log: () => [{ argv: [] }, { argv: ["--date", "2026-12-01"] }],
  coverage: () => [{ argv: ["--date", "2026-12-01"] }],
  transcripts: () => [{ argv: [] }],
  "claims-era": () => [{ argv: [] }],
  "probe-oq4": () => [{ argv: [] }],
  "migrate-cache": () => [{ argv: [] }],
  "backfill-claims": () => [{ argv: [] }],
  "repair-dates": () => [{ argv: ["--sample", "20"] }],
  "repair-merged-beliefs": () => [{ argv: [] }],
  scope: ({ home }) => [{ argv: ["--list"] }, { argv: [home] }],
  "self-page": () => [{ argv: [] }, { argv: ["--versions"] }],
  dream: ({ n }) => [{ argv: [] }, { argv: ["--list", "--all"] }, { argv: ["--show", n.dream] }],
  night: ({ n }) => [{ argv: [] }, { argv: ["list", "--all"] }, { argv: ["last"] }, { argv: ["last-reflection"] }, { argv: [n.dream] }, { argv: [n.reflection] }],
  core: () => [{ argv: [] }, { argv: ["--list"] }],
  settle: () => [{ argv: [] }, { argv: ["--list"] }],
  about: ({ n }) => [{ argv: [n.entry] }, { argv: [n.entry, "us", "--why", "we were both there"] }],
  "wake-shape": () => [{ argv: [] }],
  "page-form": () => [{ argv: [] }],
  "person-cards-show": () => [{ argv: [] }],
  project: () => [{ argv: [] }, { argv: ["list"] }],
  "catch-up": () => [{ argv: [] }],
  rebrief: () => [{ argv: [] }],
  note: () => [{ argv: ["I like the harbour early, and the kettle sang."] }],
  export: ({ home }) => [
    { argv: ["--out", join(home, "out-md"), "--markdown", "--plaintext", "--with-versions"] },
  ],
  backup: ({ home }) => [{ argv: ["--out", join(home, "backup")] }],
  delete: () => [{ argv: ["activity-log"] }, { argv: ["backups"] }, { argv: ["conversation-text"] }],
  remove: ({ n }) => [{ argv: [], answers: ["harbour kettle", ""] }, { argv: ["harbour", "kettle"], answers: [""] }, { argv: [n.entry], answers: ["1", "no"] }, { argv: [n.entry] }],
};

const HOOK_CALLS: Record<string, string[]> = {
  "session-start": [""],
  "user-prompt-submit": ["good morning", "what about the boats and the harbour early, with the kettle?"],
  stop: [""],
  "pre-compact": [""],
  "session-end": [""],
};

/** The dashboard's pages are the paths its routes compare with, read from the code that answers them. */
const WEB = join(import.meta.dir, "..", "src", "adapters", "dashboard", "web");
const PATHS = [...new Set(["respond.ts", "server.ts"].flatMap((f) => [...readFileSync(join(WEB, f), "utf8").matchAll(/path === "(\/api\/[a-z/-]+)"/g)].map((m) => String(m[1]))))].sort();
const PAGE_CALLS: Record<string, (w: World) => string[]> = {
  "/api/memory": ({ n }) => [n.entry, n.near, n.other, n.dream, n.reflection, n.kept, n.wrong, n.old, n.away, n.open, n.closed].map((id) => `?id=${id}`),
  "/api/search": () => ["?q=harbour", "?q=kettle"],
  "/api/memories/list": () => ["", "?limit=200"],
  "/api/subject": () => ["?id=me", "?id=us"],
  "/api/tag": () => ["?tag=harbour"],
  "/api/event": ({ c }) => c.store.eventLog({ limit: 200 }).map((e) => `?seq=${String(e.seq)}`),
};
const ACTION_CALLS: Record<string, (w: World) => Args[]> = {
  ask: ({ n }) => [{ question: "what about the harbour and the kettle?", full: true }, { id: n.entry }],
  note: () => [{ text: "The harbour early, and the kettle on." }],
  remove: ({ n }) => [{ id: n.entry }],
  delete: () => [{ kind: "activity-log" }],
  about: ({ n }) => [{ id: n.entry, about: "us" }],
  backup: ({ home }) => [{ out: join(home, "backup-2") }],
  export: ({ home }) => [{ out: join(home, "out-2"), markdown: true, plaintext: true }],
  scope: () => [{ list: true }],
  rebrief: () => [{}],
  verify: () => [{}],
  doctor: () => [{}],
};

// ── calling them ────────────────────────────────────────────────────────────

/** Every file under a folder a door wrote, as text. */
const written = (at: string): string =>
  (readdirSync(at, { recursive: true }) as string[])
    .map((f) => join(at, f))
    .filter((f) => statSync(f).isFile() && f.endsWith(".md"))
    .map((f) => `${f}\n${readFileSync(f, "utf8")}`)
    .join("\n");

async function everyDoor(w: World): Promise<Record<string, Said>> {
  const out: Record<string, Said> = {};
  const keep = (name: string, text: string, refused = false): void => {
    let key = name;
    for (let i = 2; key in out; i += 1) key = `${name} (${String(i)})`;
    out[key] = { text, refused };
  };
  const { c, dir, home } = w;
  const env = { HOME: home };

  // THE DASHBOARD, before anything else writes.
  const dash = Dashboard.open({ dir });
  const page = (at: string): { status: number; body: string } => {
    const r = router(new URL(`http://127.0.0.1:4747${at}`), "127.0.0.1:4747", dash.source, { token: "t" });
    return { status: r.status, body: String(r.body) };
  };
  for (const path of PATHS) {
    // A page about one mechanism or one step of the flow: each of them that the list names.
    const listed = (at: string, list: string, field: string): string[] => {
      const found = (JSON.parse(page(at).body) as Record<string, Record<string, unknown>[]>)[list] ?? [];
      expect([at, found.length > 3]).toEqual([at, true]);
      return found.map((x) => `?${field}=${encodeURIComponent(String(x[field]))}`);
    };
    const asked = path === "/api/mechanism" ? listed("/api/mechanisms", "mechanisms", "id") : path === "/api/node" ? listed("/api/flow", "nodes", "key") : (PAGE_CALLS[path]?.(w) ?? [""]);
    for (const q of asked) {
      const r = page(`${path}${q}`);
      keep(`page ${path}${q}`, r.body, r.status >= 400);
    }
  }
  dash.close();

  // THE TERMINAL.
  for (const command of COMMANDS) {
    for (const { argv, answers } of COMMAND_CALLS[command]?.(w) ?? []) {
      const said: string[] = [];
      const left = [...(answers ?? [])];
      const io = {
        out: (s: string) => void said.push(s),
        err: (s: string) => void said.push(s),
        ...(answers === undefined
          ? {}
          : {
              prompt: async (q: string): Promise<string> => {
                said.push(q);
                return left.shift() ?? "";
              },
              tty: { stdin: true, stdout: true, columns: 200 },
            }),
      };
      const named = command === "version" || command === "help" ? [] : ["--dir", dir];
      const ids = (x: string): string => Object.entries(w.n).reduce((t, [k, id]) => t.replaceAll(id, k), x);
      const code = await run([command, ...argv, ...named], {
        io,
        env,
        home,
        now: w.now,
        spawner: () => {
          throw new Error("no program is started here");
        },
        processes: () => ({ ok: true, lines: [] }) as never,
        catchUpStart: async () => ({ code: 0, timedOut: false, error: null }),
      });
      const at = argv.indexOf("--out");
      if (command === "export" && at >= 0) said.push(written(String(argv[at + 1])));
      keep(`terminal ${ids([command, ...argv].join(" ").replaceAll(home, "~"))}`, said.join("\n"), code !== 0);
    }
  }
  for (const action of ACTIONS) {
    for (const body of ACTION_CALLS[action]?.(w) ?? []) {
      const r = await runAction(action, body, { dir, env, home, config: join(home, ".counterparts", "claude-code.json"), ownerName: "Mike" });
      keep(`page's action ${action}`, JSON.stringify(r.body) + (action === "export" ? written(String(body["out"])) : ""), r.status >= 400);
    }
  }

  // THE HOOKS, as a new session.
  const adapter = new ClaudeCodeAdapter({
    counterpart: c,
    config: { dataDir: dir, injectionBudgetBytes: 20_000, identity: { name: "Mike" } },
    command: "/usr/bin/true",
    args: [],
    spawner: () => ({ pid: 1 }),
    now: w.now,
  } as unknown as ConstructorParameters<typeof ClaudeCodeAdapter>[0]);
  // A session already open when the night ran, whose next prompt hands the night back.
  recordSession(dir, { sessionId: "open", scope: dir, phase: "start" });
  for (const sessionId of ["open", "morning"]) {
    for (const hook of HOOKS) {
      if (sessionId === "open" && hook === "session-start") continue;
      for (const prompt of HOOK_CALLS[hook] ?? []) {
        const turns = [{ role: "user", text: "good morning" }, { role: "assistant", text: "The boats are out." }];
        const input = { sessionId, scope: dir, at: "2026-12-01", turns, ...(prompt === "" ? {} : { prompt }) };
        keep(`hook ${hook}, ${sessionId}${prompt === "" ? "" : `: ${prompt}`}`, JSON.stringify(adapter.hook(hook, input as unknown as HookInput)));
      }
    }
  }

  return out;
}

/** Every tool a host is offered, called by the chat that wrote the night. */
async function everyTool(w: World, host: string, tools: readonly { name: string }[]): Promise<Record<string, Said>> {
  const out: Record<string, Said> = {};
  const gave = new Map<string, unknown>();
  for (const next of TOOL_CALLS) {
    const call = next(w, (tool, field) => gave.get(`${tool}.${field}`));
    if (call === "the next morning") {
      w.tick(13 * 3_600_000);
      w.c.store.advanceClock("2026-12-02");
      continue;
    }
    const [tool, args] = call;
    if (!tools.some((t) => t.name === tool)) continue;
    const r = await w.server.call(tool as Parameters<McpServer["call"]>[0], args);
    for (const [k, v] of Object.entries(r.structuredContent)) gave.set(`${tool}.${k}`, v);
    let key = `${host}'s ${tool} ${JSON.stringify(Object.fromEntries(Object.entries(args).map(([k, v]) => [k, Object.entries(w.n).find(([, id]) => id === v)?.[0] ?? v]))).slice(0, 90)}`;
    while (key in out) key += "'";
    out[key] = { text: JSON.stringify(r), refused: r.isError === true };
    w.tick(1_000);
  }
  // The nightly run's own children, which are handed the day, the tags and the people to write from.
  for (const [kind, phase] of [["writer", "writer"], ["dream", "begin"], ["reflection", "begin"], ["tags", "tags"], ["cards", "cards"]] as const) {
    w.tick(86_400_000 * 2);
    const child = new McpServer({ counterpart: w.c, session: `child-${kind}`, scope: w.dir, registryDir: w.dir, lifecycle: NO_PROGRAM, env: { [NIGHT_CHILD_ENV]: kind, [NIGHT_RUN_ENV]: "1" } });
    const r = await child.call(kind === "reflection" ? "reflect" : "dream", { phase });
    out[`${host}'s nightly ${kind}`] = { text: JSON.stringify(r), refused: r.isError === true };
  }
  return out;
}

const HOSTS: [string, readonly { name: string; inputSchema: unknown }[], string | undefined][] = [
  ["Claude Code", TOOLS, undefined],
  ["Claude Desktop", DESKTOP_TOOLS, DESKTOP_HOST],
  ["claude.ai", CLAUDE_AI_TOOLS, CLAUDE_AI_HOST],
];

describe("every door, in the hours a delete can be undone", () => {
  let whole: Record<string, Said> = {};
  let held: Record<string, Said> = {};
  beforeAll(async () => {
    for (const deleted of [false, true]) {
      let said: Record<string, Said> = {};
      const w = await world(deleted);
      said = await everyDoor(w);
      w.c.close();
      for (const [host, tools, id] of HOSTS) {
        const t = await world(deleted, id);
        const night = (): string => JSON.stringify([t.c.store.dream(t.n.dream)?.journal, t.c.store.dream(t.n.dream)?.title, t.c.store.reflection(t.n.reflection)?.entry, t.c.store.reflection(t.n.reflection)?.share]);
        const before = night();
        said = { ...said, ...(await everyTool(t, host, tools)) };
        // What a door is shown cut, no door writes back: an undo still has every word to bring back.
        if (!deleted || host === "Claude Code") expect([host, night()]).toEqual([host, before]);
        if (deleted) expect([host, JSON.stringify(t.c.store["ops"].all("SELECT title, body FROM versions UNION ALL SELECT title, body FROM memories")).includes(CUT_MARK)]).toEqual([host, false]);
        t.c.close();
      }
      if (deleted) held = said;
      else whole = said;
    }
  }, 120_000);

  test("none of them says the word", () => {
    const at = (t: string): string => t.slice(Math.max(0, t.toLowerCase().indexOf(WORD) - 160), t.toLowerCase().indexOf(WORD) + 60);
    expect(Object.entries(held).filter(([, r]) => says(r.text)).map(([k, r]) => `${k} :: ${at(r.text)}`)).toEqual([]);
  });

  test("and they do say it when nothing is deleted, so the test above can fail", () => {
    const saying = Object.entries(whole).filter(([, r]) => says(r.text)).map(([k]) => k);
    if (process.env["DOORS_SHOW"] === "1") console.log(saying.join("\n"));
    // The reasons by their own words, which the memory hasn't: a pair's page, the lists, what a night is asked, a refusal.
    const reasons = Object.entries(whole).filter(([, r]) => r.text.includes("asked at the market")).map(([k]) => k);
    for (const door of ["page /api/memory?id=", "page /api/mind", "terminal settle", "terminal core", "terminal self-page", 'Claude Code\'s reflect {"phase":"begin"', 'Claude Code\'s remember {"settle"']) expect([door, reasons.some((k) => k.startsWith(door))]).toEqual([door, true]);
    expect(saying.length).toBeGreaterThan(100);
    // The ones that said it in the undo hours when this was written (2027-01-02).
    for (const door of ["terminal doctor", "terminal remove harbour kettle", "hook user-prompt-submit, open: good morning", "Claude Code's nightly tags", "terminal settle", "terminal core", "terminal self-page --versions", "page /api/activity"]) expect(saying).toContain(door);
    for (const part of ["Claude Code's remember {\"text\":\"I like the harbour early, and", "Claude Code's reflect {\"phase\":\"finish\",\"reflection\":\"reflection\"", "Claude Code's dream {\"phase\":\"writer\"}"]) {
      expect([part, saying.some((k) => k.startsWith(part))]).toEqual([part, true]);
    }
  });

  test("the tools answer: what they refuse is known", () => {
    const refusals = Object.entries(held).filter(([k, r]) => r.refused && k.startsWith("Claude Code's")).map(([k, r]) => `${k.slice(14).split(" ")[0] ?? ""} ${/"phase":"([a-z]+)"/.exec(k)?.[1] ?? ""}: ${/"reason":"([a-z-]+)"/.exec(r.text)?.[1] ?? "?"}`);
    // One part only, a child's own phase, nothing proposed or closed, a memory not shown that night, not of the core, one put away, no write-up owed.
    expect([...new Set(refusals)].sort()).toEqual(["dream part: no-such-part", "dream tags: night-run-only", "reflect close: nothing-proposed", "reflect join: nothing-proposed", "reflect part: no-such-part", "reflect reopen: nothing-closed", "reflect settle: unknown-memory", "remember : core-only", "remember : settle-only", "session_end : owes-nothing"]);
  });

  test("every tool, field, phase, command, hook and page of the code is called", () => {
    const w = { n: {} } as World;
    const calls = TOOL_CALLS.map((f) => f(w, () => undefined)).filter((c): c is [string, Args] => c !== "the next morning");
    const missing: string[] = [];
    for (const [host, tools] of HOSTS) {
      for (const t of tools) {
        const mine = calls.filter(([name]) => name === t.name).map(([, args]) => args);
        if (mine.length === 0) missing.push(`${host}: ${t.name}`);
        const fields = (t.inputSchema as { properties?: Record<string, { enum?: string[] }> }).properties ?? {};
        for (const [field, spec] of Object.entries(fields)) {
          if (field === "session") continue;
          if (!mine.some((a) => field in a)) missing.push(`${host}: ${t.name}.${field}`);
          if (!["phase", "mode", "step"].includes(field) || t.name === "scope") continue;
          for (const v of spec.enum ?? []) if (!mine.some((a) => a[field] === v)) missing.push(`${host}: ${t.name} ${field} ${v}`);
        }
      }
    }
    for (const command of COMMANDS) if ((COMMAND_CALLS[command] === undefined) === (COMMANDS_LEFT_OUT[command] === undefined)) missing.push(`terminal: ${command}`);
    for (const action of ACTIONS) if (ACTION_CALLS[action] === undefined) missing.push(`page's action: ${action}`);
    for (const hook of HOOKS) if (HOOK_CALLS[hook] === undefined) missing.push(`hook: ${hook}`);
    expect(missing).toEqual([]);
    expect(PATHS.length).toBeGreaterThan(18);
  });
});
