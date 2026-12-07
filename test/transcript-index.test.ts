/**
 * THE TRANSCRIPT INDEX AND ITS SOURCES (P8 lane S): the FTS5 index in a temp
 * cache file, source (a) over a temp span buffer, source (b) over synthetic
 * Claude Code `.jsonl` files in a temp projects directory, and the fence.
 * Every fixture is invented; every directory is a fresh temp one, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fenced, memoryTranscripts } from "../src/core/transcripts/index.js";
import type { TranscriptSource, TranscriptTurn } from "../src/core/transcripts/index.js";
import { openTranscriptIndex, searchTerms } from "../src/core/transcripts/search.js";
import type { TranscriptIndex } from "../src/core/transcripts/search.js";
import { spanTranscripts } from "../src/core/transcripts/spans-source.js";
import { OUR_MARKERS } from "../src/core/transcripts/strip.js";
import { SpanBuffer } from "../src/core/remember/spans.js";
import { strikeSpans } from "../src/core/remember/owner-strike-seam.js";
import { claudeCodeTranscripts, entryTurn, projectSlug } from "../src/adapters/claude-code/host-transcripts.js";
import { capturedFolders, folderRule, hostTranscripts, transcriptFence, transcriptSources } from "../src/adapters/transcripts.js";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-06T18:00:00Z");
const all = (): boolean => true;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cp-transcripts-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function index(): TranscriptIndex {
  const o = openTranscriptIndex(join(dir, "cache", "transcripts.sqlite"));
  if (!o.ok) throw new Error(o.detail);
  return o.index;
}

const turn = (session: string, seq: number, at: number, who: "owner" | "me", text: string): Omit<TranscriptTurn, "src"> => ({ session, seq, at, who, text });

describe("the index", () => {
  test("indexes, searches with dates and snippets, and drops a session its source no longer holds", () => {
    const ix = index();
    const turns = [
      turn("s1", 0, NOW - 2 * DAY, "owner", "Can we move the kiln firing to Friday?"),
      turn("s1", 1, NOW - 2 * DAY + 1000, "me", "Friday works; the celadon glaze needs a slow cool."),
      turn("s2", 0, NOW - DAY, "owner", "The quarterly invoice for the glaze supplier is due."),
    ];
    const r = ix.refresh([memoryTranscripts("t", turns, { s1: "/w/a", s2: "/w/a" })], { now: NOW, deadline: Date.now() + 5000 });
    expect(r.added).toBe(3);
    const found = ix.search("celadon glaze", all);
    expect(found.hits.length).toBe(2);
    expect(found.hits[0]!.snippet).toContain("[celadon]");
    expect(found.hits[0]!.at).toBe(NOW - 2 * DAY + 1000);
    // Source no longer holds s1 (a struck span, a deleted file): its rows go in the next refresh.
    const r2 = ix.refresh([memoryTranscripts("t", turns.filter((t) => t.session !== "s1"), { s2: "/w/a" })], { now: NOW, deadline: Date.now() + 5000 });
    expect(r2.dropped).toBe(1);
    expect(ix.search("celadon", all).hits).toEqual([]);
    expect(ix.search("invoice", all).hits.length).toBe(1);
    ix.close();
  });

  test("the fence is applied at search, and who/date filters hold", () => {
    const ix = index();
    ix.refresh([memoryTranscripts("t", [turn("a", 0, NOW - DAY, "owner", "pelican report"), turn("b", 0, NOW - 3 * DAY, "me", "pelican summary")], { a: "/w/a", b: "/w/b" })], { now: NOW, deadline: Date.now() + 5000 });
    expect(ix.search("pelican", (s) => s.folder === "/w/a").hits.map((h) => h.session)).toEqual(["a"]);
    expect(ix.search("pelican", all, { who: "me" }).hits.map((h) => h.session)).toEqual(["b"]);
    expect(ix.search("pelican", all, { from: NOW - 2 * DAY }).hits.map((h) => h.session)).toEqual(["a"]);
    ix.close();
  });

  test("a session past the caller's age goes whole; with no age given nothing ages out; a deadline already passed leaves sessions pending and says how many", () => {
    const ix = index();
    const src = memoryTranscripts("t", [turn("old", 0, NOW - 100 * DAY, "owner", "ancient walrus"), turn("new", 0, NOW - DAY, "owner", "fresh walrus")], { old: "/w", new: "/w" });
    const cold = ix.refresh([src], { now: NOW, deadline: 0, maxAgeMs: 30 * DAY });
    expect(cold.pending).toBe(1);
    expect(cold.read).toBe(0);
    ix.refresh([src], { now: NOW, deadline: Date.now() + 5000, maxAgeMs: 30 * DAY });
    expect(ix.search("walrus", all).hits.map((h) => h.session)).toEqual(["new"]);
    // No age of the index's own: the old session is kept while its source holds it.
    ix.refresh([src], { now: NOW, deadline: Date.now() + 5000 });
    expect(ix.search("walrus", all).hits.map((h) => h.session).sort()).toEqual(["new", "old"]);
    // A long session whose first turn is past the age but whose last is not stays whole.
    const long = memoryTranscripts("t", [turn("long", 0, NOW - 40 * DAY, "owner", "early narwhal"), turn("long", 1, NOW - DAY, "owner", "late narwhal")], { long: "/w" });
    ix.refresh([long], { now: NOW, deadline: Date.now() + 5000, maxAgeMs: 30 * DAY });
    expect(ix.search("narwhal", all).hits.length).toBe(2);
    ix.close();
  });

  test("a session an earlier source holds is not indexed from a later one", () => {
    const ix = index();
    const full = memoryTranscripts("claude-code", [turn("s", 0, NOW - DAY, "owner", "heron counts")], { s: "/w" });
    const spans = memoryTranscripts("spans", [turn("s", 0, NOW - DAY, "owner", "heron counts"), turn("only", 0, NOW - DAY, "owner", "heron alone")], { s: "/w", only: "/w" });
    ix.refresh([full, spans], { now: NOW, deadline: Date.now() + 5000 });
    expect(ix.search("heron", all).hits.map((h) => `${h.src}:${h.session}`).sort()).toEqual(["claude-code:s", "spans:only"]);
    ix.close();
  });

  test("the size cap keeps the newest sessions, and a full index doesn't re-read what it dropped", () => {
    const ix = index();
    const mk = (n: number): Omit<TranscriptTurn, "src">[] => {
      const t: Omit<TranscriptTurn, "src">[] = [];
      for (let s = 0; s < n; s++) for (let i = 0; i < 40; i++) t.push(turn(`s${String(s)}`, i, NOW - (60 - s) * 3_600_000 + i, "owner", `${"lorem ipsum dolor ".repeat(200)}${String(s)}`));
      return t;
    };
    const marked = (src: TranscriptSource): TranscriptSource => ({ ...src, sessions: (w) => src.sessions(w).map((x) => ({ ...x, mark: "m" })), session: (id) => { const x = src.session(id); return x === undefined ? undefined : { ...x, mark: "m" }; } });
    const cap = 2 * 1024 * 1024;
    const first = ix.refresh([marked(memoryTranscripts("t", mk(50), {}))], { now: NOW, deadline: Date.now() + 60_000, maxBytes: cap });
    expect(first.capped).toBeGreaterThan(0);
    expect(ix.liveBytes()).toBeLessThanOrEqual(cap);
    const again = ix.refresh([marked(memoryTranscripts("t", mk(50), {}))], { now: NOW, deadline: Date.now() + 60_000, maxBytes: cap });
    expect(again.read).toBe(0);
    ix.refresh([marked(memoryTranscripts("t", mk(52), {}))], { now: NOW, deadline: Date.now() + 60_000, maxBytes: cap });
    expect(ix.sessions(all)[0]!.session).toBe("s51");
    ix.close();
  });

  test("no FTS5: unavailable, and no file is made", () => {
    const o = openTranscriptIndex(join(dir, "cache", "x.sqlite"), { fts: () => false });
    expect(o.ok).toBe(false);
    if (!o.ok) expect(o.reason).toBe("fts5-unavailable");
  });

  test("question words: stop words out; FTS5 syntax tried as written", () => {
    expect(searchTerms("What did we decide about the Kiln schedule?")).toEqual(["decide", "kiln", "schedule"]);
    const ix = index();
    ix.refresh([memoryTranscripts("t", [turn("s", 0, NOW - DAY, "owner", "release 0.4.6 shipped today")], { s: "/w" })], { now: NOW, deadline: Date.now() + 5000 });
    expect(ix.search('"0.4.6"', all).hits.length).toBe(1);
    expect(ix.search("unbalanced \"quote", all).hits).toEqual([]);
    ix.close();
  });
});

// ── source (a) ───────────────────────────────────────────────────────────────

describe("source (a): the span buffer", () => {
  test("owner words and replies, host text stripped, markers dropped, secrets redacted; jots are not turns", () => {
    const buffer = new SpanBuffer({ dir, now: () => NOW });
    buffer.capture({
      session: "sess-a",
      scope: "/w/a",
      turns: [
        { role: "user", text: "Please book the ferry for the 14th <system-reminder>host words</system-reminder>" },
        { role: "assistant", text: "Booked the ferry for the 14th. The key is " + "sk-ant-api03-" + "A".repeat(92) },
      ],
    });
    buffer.capture({ session: "sess-a", scope: "/w/a", turns: [{ role: "user", text: "x" }, { role: "assistant", text: "y" }, { role: "user", text: "<!-- counterparts:wake --> injected" }] });
    buffer.jot({ session: "sess-a", scope: "/w/a", text: "a note being written" });
    const src = spanTranscripts(buffer);
    const turns = src.turns("sess-a");
    expect(turns.map((t) => t.who)).toEqual(["owner", "me"]);
    expect(turns[0]!.text).toBe("Please book the ferry for the 14th");
    expect(turns[1]!.text).not.toContain("sk-ant-");
    expect(turns.map((t) => t.seq)).toEqual([0, 1]);
    expect(src.sessions()[0]!.folder).toBe("/w/a");
    for (const t of turns) for (const m of OUR_MARKERS) expect(t.text.includes(m)).toBe(false);
  });
});

describe("a span struck by hash leaves the index even when the refresh has no time", () => {
  test("partial strike, deadline already passed: the struck words are not found; the rest are read again when there is time", () => {
    let t = NOW - DAY;
    const buffer = new SpanBuffer({ dir, now: () => t });
    buffer.capture({ session: "s", scope: "/w/a", turns: [{ role: "user", text: "The heliotrope passcode is in the drawer." }] });
    t += 1000;
    buffer.capture({ session: "s", scope: "/w/a", turns: [{ role: "user", text: "The heliotrope passcode is in the drawer." }, { role: "user", text: "Water the ferns on Sunday." }] });
    const ix = index();
    ix.refresh([spanTranscripts(buffer)], { now: NOW, deadline: Date.now() + 5000 });
    expect(ix.search("heliotrope", all).hits.length).toBe(1);
    const doomed = buffer.spans("/w/a").find((x) => x.text.includes("heliotrope"))!;
    strikeSpans(buffer, { scope: "/w/a", hashes: [doomed.hash] });
    const r = ix.refresh([spanTranscripts(buffer)], { now: NOW, deadline: 0 });
    expect(r.pending).toBe(1);
    expect(ix.search("heliotrope", all).hits).toEqual([]);
    ix.refresh([spanTranscripts(buffer)], { now: NOW, deadline: Date.now() + 5000 });
    expect(ix.search("heliotrope", all).hits).toEqual([]);
    expect(ix.search("ferns", all).hits.length).toBe(1);
    ix.close();
  });

  test("a session the fuller source has not caught up on stays answered by the spans meanwhile", () => {
    const ix = index();
    const marked = (src: TranscriptSource): TranscriptSource => ({ ...src, sessions: (w) => src.sessions(w).map((x) => ({ ...x, mark: "m1" })), session: (id) => { const x = src.session(id); return x === undefined ? undefined : { ...x, mark: "m1" }; } });
    const spans = marked(memoryTranscripts("spans", [turn("s", 0, NOW - DAY, "owner", "the gannet colony count")], { s: "/w" }));
    const full = memoryTranscripts("claude-code", [turn("s", 0, NOW - DAY, "owner", "the gannet colony count")], { s: "/w" });
    ix.refresh([spans], { now: NOW, deadline: Date.now() + 5000 });
    // The fuller source arrives with no time to read: the spans still answer.
    ix.refresh([full, spans], { now: NOW, deadline: 0 });
    expect(ix.search("gannet", all).hits.map((h) => h.src)).toEqual(["spans"]);
    ix.close();
  });
});

// ── source (b) ───────────────────────────────────────────────────────────────

const iso = (at: number): string => new Date(at).toISOString();
let uuidN = 0;
function entry(type: string, at: number, content: unknown, extra: Record<string, unknown> = {}): string {
  uuidN += 1;
  return JSON.stringify({ type, uuid: `u-${String(uuidN)}`, timestamp: iso(at), cwd: "/w/a", sessionId: "x", message: { role: type, content }, ...extra });
}

describe("source (b): Claude Code's jsonl", () => {
  test("keeps typed user text and assistant prose; drops everything build_corpus.py drops", () => {
    const at = NOW - DAY;
    const keep: string[] = [
      entry("user", at, "Typed by the person: plan the lighthouse visit"),
      entry("assistant", at + 1, [{ type: "thinking", thinking: "hm" }, { type: "text", text: "Here is the lighthouse plan." }]),
    ];
    const drop: string[] = [
      entry("user", at, [{ type: "tool_result", tool_use_id: "t1", content: "file contents" }]),
      entry("assistant", at, [{ type: "tool_use", id: "t1", name: "Read", input: {} }]),
      entry("assistant", at, [{ type: "thinking", thinking: "only thinking" }]),
      entry("user", at, "meta words", { isMeta: true }),
      entry("user", at, "sidechain words", { isSidechain: true }),
      entry("user", at, "<command-name>/clear</command-name>"),
      entry("user", at, "This session is being continued from a previous conversation"),
      entry("user", at, "<task-notification>done</task-notification>"),
      entry("user", at, "<system-reminder>only a reminder</system-reminder>"),
      entry("user", at, "before <!-- counterparts:wake --> after"),
      entry("assistant", at, [{ type: "text", text: "Quietly available (ignorable): a memory" }]),
      entry("assistant", at, [{ type: "text", text: "No response requested." }]),
      JSON.stringify({ type: "attachment", timestamp: iso(at), attachment: { type: "hook_additional_context", content: "hook words" } }),
      JSON.stringify({ type: "system", timestamp: iso(at), content: "SessionStart hook said" }),
      "{not json",
    ];
    const kept = keep.map((l, i) => entryTurn(l, "s", i));
    expect(kept.map((t) => t?.text)).toEqual(["Typed by the person: plan the lighthouse visit", "Here is the lighthouse plan."]);
    for (const [i, l] of drop.entries()) expect([i, entryTurn(l, "s", i)]).toEqual([i, null]);
  });

  test("lists only wanted folder directories and top-level files; reads incrementally, never past a partial line; starts over when the file shrinks", () => {
    const projects = join(dir, "projects");
    const folderDir = join(projects, projectSlug("/w/a"));
    mkdirSync(join(folderDir, "sess-1", "subagents"), { recursive: true });
    mkdirSync(join(projects, projectSlug("/w/never")), { recursive: true });
    const file = join(folderDir, "sess-1.jsonl");
    writeFileSync(file, `${entry("user", NOW - DAY, "first ask about the canal")}\n${entry("assistant", NOW - DAY + 5, [{ type: "text", text: "canal answer" }])}\n`);
    writeFileSync(join(folderDir, "sess-1", "subagents", "agent-1.jsonl"), `${entry("user", NOW - DAY, "subagent canal words")}\n`);
    writeFileSync(join(projects, projectSlug("/w/never"), "sess-9.jsonl"), `${entry("user", NOW - DAY, "never captured canal")}\n`);
    const opened: string[] = [];
    const src = claudeCodeTranscripts({ projectsDir: projects, wantDir: (d) => { opened.push(d); return d === projectSlug("/w/a"); } });
    expect(src.sessions().map((s) => [s.session, s.folder])).toEqual([["sess-1", "/w/a"]]);
    const first = src.readFrom!("sess-1", null);
    expect(first.turns.map((t) => t.seq)).toEqual([0, 1]);
    expect(first.done).toBe(true);
    // A partial last line: not read, and the cursor does not pass it.
    appendFileSync(file, `${entry("user", NOW, "second canal ask")}\n${entry("user", NOW, "half").slice(0, 20)}`);
    const src2 = claudeCodeTranscripts({ projectsDir: projects, wantDir: (d) => d === projectSlug("/w/a") });
    const second = src2.readFrom!("sess-1", first.cursor);
    expect(second.restart).toBe(false);
    expect(second.turns.map((t) => [t.seq, t.text])).toEqual([[2, "second canal ask"]]);
    // Rewritten shorter: starts over.
    writeFileSync(file, `${entry("user", NOW, "rewritten")}\n`);
    const src3 = claudeCodeTranscripts({ projectsDir: projects, wantDir: (d) => d === projectSlug("/w/a") });
    const third = src3.readFrom!("sess-1", second.cursor);
    expect(third.restart).toBe(true);
    expect(third.turns.map((t) => t.text)).toEqual(["rewritten"]);
  });

  test("into the index: a resumed copy of an entry (same uuid) is kept once", () => {
    const projects = join(dir, "projects");
    const folderDir = join(projects, projectSlug("/w/a"));
    mkdirSync(folderDir, { recursive: true });
    const shared = entry("user", NOW - DAY, "the otter census");
    writeFileSync(join(folderDir, "s-1.jsonl"), `${shared}\n`);
    writeFileSync(join(folderDir, "s-2.jsonl"), `${shared}\n${entry("user", NOW, "otter follow-up")}\n`);
    const ix = index();
    ix.refresh([claudeCodeTranscripts({ projectsDir: projects, wantDir: () => true })], { now: NOW, deadline: Date.now() + 5000 });
    expect(ix.search("otter", all).hits.length).toBe(2);
    ix.close();
  });
});

// ── the boundary and the switch ─────────────────────────────────────────────

describe("the fence", () => {
  test("captured and on only; off, paused, observer, never captured, null, pseudo and an unreadable registry refuse", () => {
    mkdirSync(join(dir, "a"));
    mkdirSync(join(dir, "b"));
    mkdirSync(join(dir, "c"));
    const a = join(dir, "a");
    const b = join(dir, "b");
    const c = join(dir, "c");
    const scopes = join(dir, "scopes.json");
    writeFileSync(scopes, JSON.stringify({ version: 1, scopes: { [b]: { mode: "off", since: "2026-12-01T00:00:00Z" } } }));
    const buffer = new SpanBuffer({ dir, now: () => NOW });
    for (const s of [a, b]) buffer.capture({ session: `s-${s}`, scope: s, turns: [{ role: "user", text: "hello" }] });
    const fence = transcriptFence({ scopesFile: scopes, captured: capturedFolders(buffer) });
    const f = (folder: string | null): boolean => fence({ src: "x", session: "s", folder });
    expect([f(a), f(b), f(c), f(null), f("claude-desktop:")]).toEqual([true, false, false, false, false]);
    writeFileSync(scopes, "{broken");
    expect(transcriptFence({ scopesFile: scopes, captured: capturedFolders(buffer) })({ src: "x", session: "s", folder: a })).toBe(false);
  });

  test("transcriptSources: an uncaptured folder's jsonl is neither listed nor opened", () => {
    const a = join(dir, "a");
    const u = join(dir, "u");
    mkdirSync(a);
    mkdirSync(u);
    const projects = join(dir, "projects");
    for (const [folder, id] of [[a, "sa"], [u, "su"]] as const) {
      mkdirSync(join(projects, projectSlug(folder)), { recursive: true });
      writeFileSync(join(projects, projectSlug(folder), `${id}.jsonl`), `${JSON.stringify({ type: "user", uuid: id, timestamp: iso(NOW - DAY), cwd: folder, message: { content: `marmot in ${id}` } })}\n`);
    }
    const buffer = new SpanBuffer({ dir, now: () => NOW });
    buffer.capture({ session: "live", scope: a, turns: [{ role: "user", text: "hi" }] });
    // "sa" lived here (a boundary); "sa-observer" ran in the same captured folder
    // under another configuration and left none: never listed.
    buffer.boundary({ session: "sa", scope: a, kind: "stop" });
    // And it has an on-marker: Claude Code's file is read only for a marked session (lane S3).
    buffer.markPrompt({ session: "sa", scope: a, key: "k", from: 0 });
    writeFileSync(join(projects, projectSlug(a), "sa-observer.jsonl"), `${JSON.stringify({ type: "user", uuid: "obs", timestamp: iso(NOW - DAY), cwd: a, message: { content: "marmot in observer" } })}\n`);
    const opened: string[] = [];
    const { sources } = transcriptSources({
      buffer,
      host: (captured) => claudeCodeTranscripts({ projectsDir: projects, wantDir: (d) => { const ok = captured.map(projectSlug).includes(d); if (ok) opened.push(d); return ok; } }),
    });
    expect(sources[0]!.sessions().map((s) => s.session)).toEqual(["sa"]);
    expect(sources[0]!.session("su")).toBeUndefined();
    expect(sources[0]!.session("sa-observer")).toBeUndefined();
    expect(sources[0]!.turns("su")).toEqual([]);
    expect(opened.every((d) => d !== projectSlug(u))).toBe(true);
  });

  test("this folder only, unless everywhere", () => {
    const rule = folderRule("/w/a", false);
    expect([rule("/w/a"), rule("/w/a/sub"), rule("/w/ab"), rule("/w/b"), rule(null)]).toEqual([true, false, false, false, false]);
    expect(folderRule("/w/a", true)("/w/b")).toBe(true);
    expect(folderRule(null, false)("/w/a")).toBe(false);
  });
});

describe("the switch", () => {
  const env = {};
  test("on for the npm install; off in every plugin build, by env, by config, when asked, under observer", () => {
    expect(hostTranscripts({ config: {}, env, route: "npm", transpiled: false }).on).toBe(true);
    expect(hostTranscripts({ config: {}, env, route: "npm", transpiled: true }).why).toBe("plugin-build");
    expect(hostTranscripts({ config: {}, env, route: "plugin", transpiled: false }).why).toBe("plugin-build");
    expect(hostTranscripts({ config: {}, env, route: "either", transpiled: false }).why).toBe("plugin-build");
    expect(hostTranscripts({ config: {}, env: { COUNTERPARTS_TRANSCRIPTS: "off" }, route: "npm", transpiled: false }).why).toBe("env-off");
    expect(hostTranscripts({ config: { transcripts: { claudeCode: false } }, env, route: "npm", transpiled: false }).why).toBe("config-off");
    expect(hostTranscripts({ config: {}, env, route: "npm", transpiled: false, asked: "off" }).why).toBe("asked-off");
    expect(hostTranscripts({ config: { observer: true }, env, route: "npm", transpiled: false }).why).toBe("observer");
  });
});

// Keep `fenced` imported for the source-level fence check above.
void fenced;
