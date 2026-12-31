/**
 * TRANSCRIPT SEARCH THROUGH THE REAL DOORS (P8 lane S): recall's `transcripts`
 * mode and handles over MCP, on a temp store whose spans come through the
 * real Stop hook and whose Claude Code transcripts are synthetic `.jsonl`
 * files in a temp projects directory. The worker's refresh after retention,
 * the one-time notice at a prompt, the wake's check line, the tool list per
 * host, and doctor's line. Every word is invented; every directory is temp.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { deliverTurn } from "../src/adapters/claude-code/envelope.js";
import { claudeCodeTranscripts, projectSlug } from "../src/adapters/claude-code/host-transcripts.js";
import { claudeCodeHost } from "../src/adapters/claude-code/transcripts-wiring.js";
import { transcriptsFindings } from "../src/adapters/claude-code/doctor-transcripts.js";
import { McpServer } from "../src/adapters/mcp/server.js";
import { MEMORY_MAY_LINE, TRANSCRIPTS_CLAIM, memoryNewer } from "../src/adapters/mcp/transcripts.js";
import { CLAUDE_AI_HOST, DESKTOP_HOST, LOCAL_APP_HOST } from "../src/adapters/hosts.js";
import { toolDefinitions } from "../src/adapters/mcp/tools.js";
import { retentionJob } from "../src/adapters/claude-code/bin/runner.js";
import { recordSession } from "../src/adapters/sessions.js";
import { setScope, writeScopes, readScopes } from "../src/adapters/scopes.js";
import { CHECK_LOG_WAKE_LINE, TRANSCRIPTS_NOTICE, TRANSCRIPTS_NOTICE_KEY, refreshTranscripts, searchLogs, transcriptIndexExists } from "../src/adapters/transcripts.js";
import { strikeSpans } from "../src/core/remember/owner-strike-seam.js";
import { EXIT, run } from "../src/adapters/cli/index.js";
import { parseTranscript } from "../src/adapters/claude-code/transcript.js";
import { wireChars } from "../src/core/fit/index.js";

const DAY = 86_400_000;
const ZONE = "America/Denver";
const T0 = Date.parse("2026-12-03T17:00:00Z");

let root: string;
let storeDir: string;
let projects: string;
let A: string;
let B: string;
const opened: Counterpart[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cp-tsearch-")));
  storeDir = join(root, "store");
  projects = join(root, "claude", "projects");
  A = join(root, "work", "alpha");
  B = join(root, "work", "beta");
  for (const d of [storeDir, projects, A, B]) mkdirSync(d, { recursive: true });
});
afterEach(() => {
  for (const c of opened.splice(0)) {
    try {
      c.close();
    } catch {
      /* closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function open(now: () => number): Counterpart {
  const c = Counterpart.open({ dir: storeDir, budgetBytes: 9000, now, timeZone: ZONE });
  opened.push(c);
  // The store's marker cut, as the real hook entry writes it on its first event in an on folder (PC1).
  c.spans.beginPromptMarks();
  return c;
}

function hooks(c: Counterpart, now: () => number, scope: string): ClaudeCodeAdapter {
  return new ClaudeCodeAdapter({
    counterpart: c,
    config: { dataDir: storeDir, injectionBudgetBytes: 9000, timeZone: ZONE },
    configPath: join(root, "claude-code.json"),
    now,
    scope: { mode: "on", matched: scope, entry: null },
    command: "/bin/true",
    args: ["runner"],
    spawner: () => ({ pid: 4242 }),
    install: "npm",
    projectsDir: projects,
  });
}

type Entry = Record<string, unknown>;
let n = 0;
const iso = (t: number): string => new Date(t).toISOString();
const typed = (text: string, t: number, cwd: string): Entry => {
  n += 1;
  // `promptSource` and no origin: a prompt start (PC1), labelled "user turn (unverified)".
  return { type: "user", uuid: `u${String(n)}`, cwd, timestamp: iso(t), promptSource: "typed", message: { role: "user", content: text } };
};
const said = (text: string, t: number, cwd: string): Entry => {
  n += 1;
  return { type: "assistant", uuid: `u${String(n)}`, cwd, timestamp: iso(t), message: { role: "assistant", content: [{ type: "text", text }] } };
};
const jsonl = (e: readonly Entry[]): string => `${e.map((x) => JSON.stringify(x)).join("\n")}\n`;

/** Entries of each session whose prompts were already typed (their markers written). */
const seen = new Map<string, number>();
beforeEach(() => seen.clear());

/**
 * The prompts new in `entries` since the last call were typed while on (P8
 * lane S3): the real UserPromptSubmit hook in process writes PC1's on-marker
 * for each, with the session's turns before it. `typedHere` leaves out a
 * prompt typed in an off folder (its hook writes none).
 */
function typedOn(c: Counterpart, now: { t: number }, id: string, scope: string, entries: readonly Entry[], typedHere: (e: Entry) => boolean = () => true): void {
  for (let i = seen.get(id) ?? 0; i < entries.length; i++) {
    const e = entries[i]!;
    const content = (e["message"] as Entry | undefined)?.["content"];
    if (e["type"] !== "user" || typeof content !== "string" || !typedHere(e)) continue;
    hooks(c, () => now.t, scope).userPromptSubmit({ sessionId: id, scope, prompt: content, turns: parseTranscript(jsonl(entries.slice(0, i))).turns, at: "2026-12-03" } as HookInput);
  }
  seen.set(id, entries.length);
}

/** A session that lived in `scope`: its prompts typed while on, its turns through the real Stop hook (spans), and its file where Claude Code keeps it. */
function live(c: Counterpart, now: { t: number }, id: string, scope: string, entries: Entry[]): void {
  recordSession(storeDir, { sessionId: id, scope, phase: "start", at: now.t });
  typedOn(c, now, id, scope, entries);
  const dir = join(projects, projectSlug(scope));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.jsonl`), jsonl(entries));
  hooks(c, () => now.t, scope).stop({ sessionId: id, scope, turns: parseTranscript(jsonl(entries)).turns, at: "2026-12-03" } as HookInput);
}

function server(c: Counterpart, now: () => number, scope: string, opts: { host?: boolean; everywhere?: boolean; scopesFile?: string; fts?: () => boolean } = {}): McpServer {
  return new McpServer({
    counterpart: c,
    session: "reader-session",
    scope,
    now,
    ...(opts.scopesFile === undefined ? {} : { scopesFile: opts.scopesFile }),
    transcripts: {
      ...(opts.host === true ? { host: claudeCodeHost({ config: {}, env: {}, route: "npm", transpiled: false, store: c.store, projectsDir: projects }) } : {}),
      ...(opts.everywhere === true ? { everywhere: true } : {}),
      ...(opts.fts === undefined ? {} : { fts: opts.fts }),
    },
  });
}

async function recall(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  return (await s.call("recall", args)).structuredContent;
}

describe("recall transcripts, through MCP", () => {
  test("spans alone: search finds this folder's words, dated and labelled log text; log: reads a window; the list names the session", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-alpha-1", A, [typed("Let us repaint the boathouse in sage green before the regatta.", T0, A), said("Sage green it is; I will order the paint.", T0 + 1000, A)]);
    const s = server(c, () => now.t, A);
    const found = await recall(s, { mode: "transcripts", question: "boathouse paint colour" });
    expect(found["reason"]).toBe("found");
    expect(String(found["note"])).toContain("Log text");
    const answer = String(found["answer"]);
    expect(answer).toContain("2026-12-03 10:00");
    expect(answer).toContain("log:sess-alpha-1#");
    const list = await recall(s, { handle: "transcripts" });
    expect(String(list["answer"])).toContain("sess-alpha-1");
    const read = await recall(s, { handle: "log:sess-alpha#0-1" });
    expect(read["reason"]).toBe("window");
    expect(String(read["answer"])).toContain("Sage green it is");
  });

  test("this folder only by default: folder B's phrase is not found from A, and is with everywhere on", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-alpha", A, [typed("Ordinary alpha planning words.", T0, A)]);
    live(c, now, "sess-beta", B, [typed("The quokka ledger reconciliation is due Thursday.", T0 + 2000, B)]);
    const here = await recall(server(c, () => now.t, A), { mode: "transcripts", question: "quokka ledger" });
    expect(here["reason"]).toBe("no-match");
    expect(String(here["answer"])).toContain(MEMORY_MAY_LINE);
    expect(String(here["answer"])).not.toContain("quokka");
    const fromB = await recall(server(c, () => now.t, B), { mode: "transcripts", question: "quokka ledger" });
    expect(String(fromB["answer"])).not.toContain(MEMORY_MAY_LINE);
    expect(fromB["reason"]).toBe("found");
    const everywhere = await recall(server(c, () => now.t, A, { everywhere: true }), { mode: "transcripts", question: "quokka ledger" });
    expect(everywhere["reason"]).toBe("found");
    expect(String(everywhere["answer"])).toContain("sess-beta");
    // Nor is B's session readable by id from A.
    const read = await recall(server(c, () => now.t, A), { handle: "log:sess-beta#0-5" });
    expect(read["reason"]).toBe("log-session-unknown");
  });

  test("Claude Code's own file joins only after the notice; a folder switched off after indexing answers nothing", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    // The file holds a turn the spans never saw (said after the last Stop).
    live(c, now, "sess-a", A, [typed("Plan the orchard pruning.", T0, A)]);
    const grown = [typed("Plan the orchard pruning.", T0, A), typed("Also the pomegranate graft is late.", T0 + 5000, A)];
    writeFileSync(join(projects, projectSlug(A), "sess-a.jsonl"), jsonl(grown));
    typedOn(c, now, "sess-a", A, grown);
    const before = await recall(server(c, () => now.t, A, { host: true }), { mode: "transcripts", question: "pomegranate graft" });
    expect(before["reason"]).toBe("no-match");
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, iso(T0));
    const after = await recall(server(c, () => now.t, A, { host: true }), { mode: "transcripts", question: "pomegranate graft" });
    expect(after["reason"]).toBe("found");
    // Turned off by the person: Claude Code's rows leave at the next refresh (the spans stay).
    c.store.setMeta("adapter.transcripts.claude-code", "off");
    expect((await recall(server(c, () => now.t, A, { host: true }), { mode: "transcripts", question: "pomegranate graft" }))["reason"]).toBe("no-match");
    expect((await recall(server(c, () => now.t, A, { host: true }), { mode: "transcripts", question: "orchard pruning" }))["reason"]).toBe("found");
    c.store.updateMeta("adapter.transcripts.claude-code", () => null);
    expect((await recall(server(c, () => now.t, A, { host: true }), { mode: "transcripts", question: "pomegranate graft" }))["reason"]).toBe("found");
    // Off after indexing: nothing answered, and the rows go at the refresh.
    const scopes = join(root, "scopes.json");
    writeScopes(scopes, setScope(readScopes(scopes).registry, A, "off", { at: "2026-12-04T00:00:00Z" }));
    // In A itself recall stands down (the folder is off); from B, with everywhere on, A's words are gone too.
    const off = await recall(server(c, () => now.t, A, { host: true, scopesFile: scopes }), { mode: "transcripts", question: "pomegranate graft" });
    expect(off["reason"]).toBe("scope-off");
    const elsewhere = await recall(server(c, () => now.t, B, { host: true, scopesFile: scopes, everywhere: true }), { mode: "transcripts", question: "pomegranate graft" });
    expect(elsewhere["reason"]).toBe("no-match");
  });

  test("a folder never captured: its jsonl is not searched, even with everywhere", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, iso(T0));
    live(c, now, "sess-a", A, [typed("hello", T0, A)]);
    const books = join(root, "books");
    mkdirSync(join(projects, projectSlug(books)), { recursive: true });
    writeFileSync(join(projects, projectSlug(books), "sess-books.jsonl"), jsonl([typed("The capybara tax figure is private.", T0, books)]));
    const r = await recall(server(c, () => now.t, A, { host: true, everywhere: true }), { mode: "transcripts", question: "capybara tax" });
    expect(r["reason"]).toBe("no-match");
  });

  test("a newer memory mentions this: a hit older than a memory on its subject says so", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-a", A, [typed("We decided the marmalade release ships on Friday.", T0, A)]);
    now.t = T0 + 2 * DAY;
    recordSession(storeDir, { sessionId: "reader-session", scope: A, phase: "start", at: now.t });
    const s = server(c, () => now.t, A);
    const wrote = await s.call("remember", { text: "The marmalade release moved: it ships next Tuesday, not Friday." });
    expect(wrote.isError).not.toBe(true);
    const r = await recall(s, { mode: "transcripts", question: "marmalade release ships" });
    expect(String(r["answer"])).toContain("a newer memory mentions this: 2026-12-05");
  });

  test("from/to are local days in the store's zone (UTC+14 here: the turn's UTC day is the day before)", async () => {
    const now = { t: Date.parse("2026-12-03T11:00:00Z") };
    const c = Counterpart.open({ dir: storeDir, budgetBytes: 9000, now: () => now.t, timeZone: "Pacific/Kiritimati" });
    opened.push(c);
    live(c, now, "sess-k", A, [typed("The narwhal survey starts at dawn.", now.t, A)]);
    const s = server(c, () => now.t, A);
    const on4 = await recall(s, { mode: "transcripts", question: "narwhal survey", from: "2026-12-04", to: "2026-12-04" });
    expect(on4["reason"]).toBe("found");
    expect(String(on4["answer"])).toContain("2026-12-04 01:00");
    expect((await recall(s, { mode: "transcripts", question: "narwhal survey", to: "2026-12-03" }))["reason"]).toBe("no-match");
    expect((await recall(s, { mode: "transcripts", question: "narwhal", from: "12/04" }))["reason"]).toBe("from-not-a-day");
  });

  test("a 40-turn window of long turns with quotes, newlines and accents stays inside the server's ceiling", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    const long = (i: number): string => `Turn ${String(i)}: "café" — ${"the soufflé \"rose\" twice\nand fell, ".repeat(14)}`;
    const entries: Entry[] = [];
    for (let i = 0; i < 40; i++) entries.push(i % 2 === 0 ? typed(long(i), T0 + i * 1000, A) : said(long(i), T0 + i * 1000, A));
    live(c, now, "sess-long", A, entries);
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, iso(T0));
    const s = server(c, () => now.t, A, { host: true });
    const res = await s.call("recall", { handle: "log:sess-long#0-39" });
    expect(res.structuredContent["reason"]).toBe("window");
    expect(wireChars(JSON.stringify(res.structuredContent))).toBeLessThanOrEqual(40_000);
    expect(String(res.structuredContent["answer"])).toContain("More from turn");
    const found = await s.call("recall", { mode: "transcripts", question: "soufflé rose fell" });
    expect(found.structuredContent["reason"]).toBe("found");
    expect(wireChars(JSON.stringify(found.structuredContent))).toBeLessThanOrEqual(40_000);
  });

  test("no FTS5: search unavailable, plainly", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    const r = await recall(server(c, () => now.t, A, { fts: () => false }), { mode: "transcripts", question: "anything" });
    expect(r["reason"]).toBe("search-unavailable");
    expect(String(r["detail"])).toContain("Search unavailable");
  });

  test("a server with no wiring answers plainly and offers nothing; Desktop and claude.ai lists are unchanged", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    const bare = new McpServer({ counterpart: c, session: "x", scope: A, now: () => now.t });
    // Not offered: answered exactly as before this lane.
    expect((await recall(bare, { mode: "transcripts", question: "x" }))["reason"]).toBe("mode-unknown");
    expect((await recall(bare, { handle: "transcripts" }))["reason"]).toBe("handle-unknown");
    // A claude.ai server handed a wiring still offers nothing (its host is not Claude Code's).
    const chat = new McpServer({ counterpart: c, session: "x", scope: A, now: () => now.t, host: CLAUDE_AI_HOST, transcripts: {} });
    expect((await recall(chat, { mode: "transcripts", question: "x" }))["reason"]).not.toBe("no-match");
    expect((await recall(chat, { mode: "transcripts", question: "x" }))["path"]).not.toBe("transcripts");
    const listed = (await bare.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" } as never)) as unknown as { result: { tools: { name: string; description: string }[] } };
    const recallDef = listed.result.tools.find((t) => t.name === "recall")!;
    expect(recallDef.description).not.toContain("transcripts");
    const wired = server(c, () => now.t, A);
    const listedWired = (await wired.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" } as never)) as unknown as { result: { tools: { name: string; description: string; inputSchema: { properties: Record<string, { enum?: string[] }> } }[] } };
    const r = listedWired.result.tools.find((t) => t.name === "recall")!;
    expect(r.description).toContain(TRANSCRIPTS_CLAIM.claim);
    expect(r.description.length).toBeLessThanOrEqual(4096);
    expect(r.inputSchema.properties["mode"]?.enum).toContain("transcripts");
    expect(TRANSCRIPTS_CLAIM.claim.length).toBeLessThanOrEqual(250);
    for (const host of [DESKTOP_HOST, CLAUDE_AI_HOST]) expect(JSON.stringify(toolDefinitions(host))).not.toContain("transcripts\"");
  });
});

describe("another local app, in a folder", () => {
  /** The same server, after an `initialize` that says its client is VS Code. */
  async function vscode(c: Counterpart, now: () => number, scope: string): Promise<McpServer> {
    const s = server(c, now, scope, { host: true });
    await s.handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "Visual Studio Code", version: "1" } } } as never);
    return s;
  }

  test("it is offered the mode, finds what was said in its own folder, and nothing said in another", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-alpha", A, [typed("Repaint the boathouse in sage green before the regatta.", T0, A)]);
    live(c, now, "sess-beta", B, [typed("The quokka ledger reconciliation is due Thursday.", T0 + 2000, B)]);
    const s = await vscode(c, () => now.t, A);
    const listed = (await s.handle({ jsonrpc: "2.0", id: 2, method: "tools/list" } as never)) as unknown as { result: { tools: { name: string; description: string }[] } };
    expect(listed.result.tools.some((t) => t.name === "wake")).toBe(true);
    expect(listed.result.tools.find((t) => t.name === "recall")!.description).toContain(TRANSCRIPTS_CLAIM.claim);
    const answers = [
      await recall(s, { mode: "transcripts", question: "boathouse" }),
      await recall(s, { mode: "transcripts", question: "quokka ledger" }),
      await recall(s, { handle: "transcripts" }),
      await recall(s, { handle: "log:sess-beta#0-1" }),
    ];
    expect(String(answers[0]!["answer"])).toContain("log:sess-alpha#");
    expect(answers[1]!["reason"]).toBe("no-match");
    expect(String(answers[2]!["answer"])).toContain("sess-alpha");
    expect(JSON.stringify(answers)).not.toMatch(/quokka ledger recon|Claude|Desktop|Codex/);
    expect(String(answers[2]!["answer"])).not.toContain("sess-beta");
    for (const top of ["/", root]) expect((await recall(await vscode(c, () => now.t, top), { mode: "transcripts", question: "boathouse" }))["reason"]).toBe("no-match");
    expect(LOCAL_APP_HOST).toBe(String((s as unknown as { host: string }).host));
  });
});

describe("the internal entry point (no surface)", () => {
  test("searchLogs answers with dated hits under the same fence and folder rule, and memoryNewer says which a memory overtook", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-a", A, [typed("The lighthouse lens is cracked.", T0, A)]);
    live(c, now, "sess-b", B, [typed("The lighthouse keeper retires in May.", T0, B)]);
    const asked = (scope: string, everywhere = false) =>
      searchLogs({ wiring: { buffer: c.spans }, dataDir: storeDir, scope, everywhere, question: "lighthouse", budgetMs: 2000, now: now.t });
    const here = asked(A);
    expect(here.ok).toBe(true);
    if (here.ok) expect(here.hits.map((h) => h.session)).toEqual(["sess-a"]);
    const all = asked(A, true);
    if (all.ok) expect(all.hits.length).toBe(2);
    if (here.ok) expect(memoryNewer(c.store, "lighthouse lens", here.hits)).toEqual([null]);
  });
});

describe("owner deletes hold across both sources (review A)", () => {
  test("a struck span's words are not a hit, though Claude Code's file still holds them", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, iso(T0));
    const first = [typed("The gate code for the boathouse is quartz-lantern.", T0, A), said("Noted the boathouse gate code.", T0 + 500, A)];
    now.t = T0 + 1000; // the Stop comes after the turn it captures
    live(c, now, "sess-del", A, first);
    now.t = T0 + 60_000;
    const both = [...first, typed("Unrelated: the heron left the marsh.", T0 + 30_000, A)];
    live(c, now, "sess-del", A, both);
    const s = server(c, () => now.t, A, { host: true });
    expect((await recall(s, { mode: "transcripts", question: "boathouse gate quartz" }))["reason"]).toBe("found");
    const doomed = c.spans.spans(A).filter((x) => x.session === "sess-del" && x.text.includes("quartz")).map((x) => x.hash);
    expect(doomed.length).toBeGreaterThan(0);
    strikeSpans(c.spans, { scope: A, hashes: doomed });
    const after = await recall(s, { mode: "transcripts", question: "boathouse gate quartz" });
    expect(after["reason"]).toBe("no-match");
    expect((await recall(s, { mode: "transcripts", question: "heron marsh" }))["reason"]).toBe("found");
  });

  test("delete conversation-text: nothing said before it is searched again, from either source, and it says so", async () => {
    const now = { t: Date.now() - 3_600_000 };
    const c = open(() => now.t);
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, iso(now.t));
    live(c, now, "sess-all", A, [typed("The pelican ledger closes Friday.", now.t, A)]);
    const s = server(c, () => Date.now(), A, { host: true });
    expect((await recall(s, { mode: "transcripts", question: "pelican ledger" }))["reason"]).toBe("found");
    const out: string[] = [];
    const io = { out: (l: string) => out.push(l), err: (l: string) => out.push(l) };
    const claudeDir = join(root, "claude");
    writeFileSync(join(claudeDir, "settings.json"), JSON.stringify({ cleanupPeriodDays: 36500 }));
    expect(await run(["delete", "--dir", storeDir, "--yes", "conversation-text"], { io, env: { HOME: root, CLAUDE_CONFIG_DIR: claudeDir } })).toBe(EXIT.ok);
    expect(out.join("\n")).toContain("Nothing said before now will be searched again");
    expect(out.join("\n")).toContain(`Claude Code's own transcripts (in ${join(claudeDir, "projects")}) still hold these conversations word for word`);
    expect(out.join("\n")).toContain("until Claude Code's own cleanup deletes them");
    expect((await recall(s, { mode: "transcripts", question: "pelican ledger" }))["reason"]).toBe("no-match");
  });
});

describe("this folder in the query (review B)", () => {
  test("200 better-ranked sessions elsewhere don't crowd out this folder's one match, and more is right", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-here", A, [typed("A single zebra crossed here.", T0, A)]);
    for (let i = 0; i < 200; i++) live(c, now, `sess-b-${String(i)}`, B, [typed("zebra zebra zebra zebra herd", T0 + i, B)]);
    const r = await recall(server(c, () => now.t, A), { mode: "transcripts", question: "zebra" });
    expect(r["reason"]).toBe("found");
    const answer = String(r["answer"]);
    expect(answer).toContain("log:sess-here#");
    expect(answer).not.toContain("more →");
  }, 120_000);
});

describe("the person's turns, labelled (review)", () => {
  test("typed, unverified and pasted are said apart; a hook named in a sentence stays; a turn in an off subfolder is not read", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, iso(T0));
    const sub = join(A, "private");
    mkdirSync(sub, { recursive: true });
    const scopes = join(root, "scopes.json");
    writeScopes(scopes, setScope(readScopes(scopes).registry, sub, "off", { at: "2026-12-04T00:00:00Z" }));
    const human = (text: string, t: number, cwd = A): Entry => ({ ...typed(text, t, cwd), origin: { kind: "human" } });
    live(c, now, "sess-lab", A, [human("Why did the SessionStart hook fail on the kiln machine yesterday?", T0)]);
    const file = join(projects, projectSlug(A), "sess-lab.jsonl");
    const lab = [
      human("Why did the SessionStart hook fail on the kiln machine yesterday?", T0),
      typed("An untagged note about the kiln.", T0 + 1000, A),
      human(`kiln log follows\n${"line of the kiln log\n".repeat(40)}`, T0 + 2000),
      human("The kiln password reset is in the private folder.", T0 + 3000, sub),
      human("Also the api key is Zq8vN3kR7tYp2LmW9xHc4BfD6gJs1QaE5uTo0iXy for the kiln.", T0 + 4000),
    ];
    writeFileSync(file, jsonl(lab));
    typedOn(c, now, "sess-lab", A, lab, (e) => e["cwd"] !== sub);
    const s = server(c, () => now.t, A, { host: true, scopesFile: scopes });
    const r = String((await recall(s, { mode: "transcripts", question: "kiln" }))["answer"]);
    expect(r).toContain("from you");
    expect(r).toContain("user turn (unverified)");
    expect(r).toContain("pasted, or long enough to be");
    expect(r).toContain("SessionStart hook");
    expect(r).not.toContain("private folder");
    const all = String((await recall(s, { handle: "log:sess-lab#0-10" }))["answer"]);
    expect(all).not.toContain("Zq8vN3kR7tYp2LmW9xHc4BfD6gJs1QaE5uTo0iXy");
    expect(all).toContain("[REDACTED:named-credential]");
  });
});

describe("retention: rows from spans die with their span", () => {
  test("a struck session leaves the index at the next refresh, and recall no longer finds it", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-gone", A, [typed("The walrus contract terms are confidential.", T0, A)]);
    const s = server(c, () => now.t, A);
    expect((await recall(s, { mode: "transcripts", question: "walrus contract" }))["reason"]).toBe("found");
    const report = strikeSpans(c.spans, { scope: A, sessions: ["sess-gone"], by: "retention" });
    expect(report).toBeDefined();
    // The worker's refresh (the same call `runner.ts` makes after retention).
    const r = refreshTranscripts({ dataDir: storeDir, wiring: { buffer: c.spans }, budgetMs: 2000, now: now.t });
    if (r.index !== null) {
      expect(r.report.dropped).toBe(1);
      r.index.close();
    }
    expect((await recall(s, { mode: "transcripts", question: "walrus contract" }))["reason"]).toBe("no-match");
  });
});

describe("what the first meeting says is kept (`onboarding.ts#RETENTION_LINE`)", () => {
  test("a Claude Code conversation: its text goes 3 days after the session ends written up, and the search copy stays while Claude Code keeps its file", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, iso(T0));
    live(c, now, "sess-a", A, [typed("The walrus contract is signed on Tuesday.", T0, A)]);
    const wrote = await new McpServer({ counterpart: c, session: "sess-a", scope: A, now: () => now.t }).call("session_end", { session: "sess-a", memories: [{ text: "The walrus contract is signed on Tuesday." }] });
    expect(wrote.isError).not.toBe(true);
    const file = join(projects, projectSlug(A), "sess-a.jsonl");
    const pass = (days: number): void => {
      now.t = T0 + days * DAY;
      retentionJob({ counterpart: c, date: iso(now.t).slice(0, 10) });
    };
    const held = (): boolean => c.spans.spans(A).some((x) => x.text.includes("walrus"));
    const found = async (): Promise<unknown> => (await recall(server(c, () => now.t, A, { host: true }), { mode: "transcripts", question: "walrus contract" }))["reason"];
    // Still open: written up, and past 3 days.
    pass(4);
    expect(held()).toBe(true);
    recordSession(storeDir, { sessionId: "sess-a", scope: A, phase: "end", at: now.t });
    pass(6);
    expect(held()).toBe(true);
    pass(8);
    expect(held()).toBe(false);
    // Past 14 days, the search copy is still there; it goes with Claude Code's file.
    pass(20);
    expect(await found()).toBe("found");
    rmSync(file);
    expect(await found()).toBe("no-match");
  });
});

describe("the hooks", () => {
  test("the one-time notice rides the first typed prompt's systemMessage and is claimed once", () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    const h = hooks(c, () => now.t, A);
    recordSession(storeDir, { sessionId: "s-1", scope: A, phase: "start", at: now.t });
    // Nothing of this folder's in Claude Code's directory yet: nothing to tell.
    const input0 = { sessionId: "s-1", scope: A, prompt: "hello there", at: "2026-12-03", interactive: true, entrypoint: "cli" } as unknown as HookInput;
    expect(JSON.stringify(deliverTurn("user-prompt-submit", h.userPromptSubmit(input0), {}, null, h, input0))).not.toContain("Claude Code transcripts");
    mkdirSync(join(projects, projectSlug(A)), { recursive: true });
    const input = { sessionId: "s-1", scope: A, prompt: "hello there", at: "2026-12-03", interactive: true, entrypoint: "cli" } as unknown as HookInput;
    const first = h.userPromptSubmit(input);
    const out = deliverTurn("user-prompt-submit", first, {}, null, h, input);
    expect(JSON.stringify(out)).toContain("Claude Code transcripts");
    expect(c.store.getMeta(TRANSCRIPTS_NOTICE_KEY)).toBeDefined();
    const again = deliverTurn("user-prompt-submit", h.userPromptSubmit(input), {}, null, h, input);
    expect(JSON.stringify(again)).not.toContain(TRANSCRIPTS_NOTICE.slice(0, 40));
  });

  test("the wake's check line appears only once an index exists", () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    live(c, now, "sess-a", A, [typed("hello", T0, A)]);
    const start = (id: string): string => {
      c.rebrief({ budgetBytes: 9000, at: "2026-12-03" });
      return hooks(c, () => now.t, A).sessionStart({ sessionId: id, scope: A, at: "2026-12-03", source: "startup", interactive: true, entrypoint: "cli" } as unknown as HookInput).injection ?? "";
    };
    expect(transcriptIndexExists(storeDir)).toBe(false);
    expect(start("s-2")).not.toContain(CHECK_LOG_WAKE_LINE);
    const r = refreshTranscripts({ dataDir: storeDir, wiring: { buffer: c.spans }, budgetMs: 2000, now: now.t });
    if (r.index !== null) r.index.close();
    expect(start("s-3")).toContain(CHECK_LOG_WAKE_LINE);
    // An observer folder's wake leaves the line out: recall's transcripts mode stands down there.
    const watching = Counterpart.open({ dir: storeDir, budgetBytes: 9000, now: () => now.t, timeZone: ZONE, observer: true });
    opened.push(watching);
    const woke = hooks(watching, () => now.t, A).sessionStart({ sessionId: "s-4", scope: A, at: "2026-12-03", source: "startup", interactive: true, entrypoint: "cli" } as unknown as HookInput).injection ?? "";
    expect(woke.length).toBeGreaterThan(0);
    expect(woke).not.toContain(CHECK_LOG_WAKE_LINE);
  });

  test("doctor's line: counts, and the way off", () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    const [f] = transcriptsFindings({ config: {}, dir: storeDir, install: "npm", env: {} }, c.store);
    expect(f!.title).toBe("Transcripts");
    expect(f!.detail).toContain("not read yet");
    expect(f!.fix).toContain("counterparts transcripts --off");
    expect(transcriptIndexExists(storeDir)).toBe(false);
    const [p] = transcriptsFindings({ config: {}, dir: storeDir, install: "plugin", env: {} }, c.store);
    expect(p!.detail).toContain("plugin");
  });
});

// The claude-code reader is exercised above through `claudeCodeHost`; this keeps its import honest.
void claudeCodeTranscripts;
