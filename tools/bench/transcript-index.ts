/**
 * THE TRANSCRIPT INDEX ON A SYNTHETIC MONTH (P8 lane S, dev-only). Builds 30
 * days of invented Claude Code `.jsonl` transcripts in a temp directory (typed
 * prompts, replies, tool calls and their results, thinking, attachments,
 * hook context), then times what lane S does with them: the first full
 * refresh, a worker refresh after a few sessions grew, a query-time refresh
 * with nothing new, and a search. Prints sizes and times. Reads and writes
 * only its own temp directory, removed at the end. No model, no network.
 *
 *   bun tools/bench/transcript-index.ts [--days 30] [--folders 10] [--sessions-per-day 10] [--turns 120]
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { claudeCodeTranscripts, projectSlug } from "../../src/adapters/claude-code/host-transcripts.js";
import { parseTranscript } from "../../src/adapters/claude-code/transcript.js";
import { openTranscriptIndex } from "../../src/core/transcripts/search.js";

const { values } = parseArgs({
  options: {
    days: { type: "string", default: "30" },
    folders: { type: "string", default: "10" },
    "sessions-per-day": { type: "string", default: "10" },
    turns: { type: "string", default: "120" },
  },
});
const DAYS = Number(values.days);
const FOLDERS = Number(values.folders);
const PER_DAY = Number(values["sessions-per-day"]);
const TURNS = Number(values.turns);
const DAY = 86_400_000;
const NOW = Date.now();

const WORDS =
  "release index cursor folder session memory wake recall worker night dream reflection kiln glaze orchard ferry ledger invoice deadline merge branch review test suite timezone budget notice switch plugin search snippet window retention span strike fence boundary harbour lantern meadow copper violet saffron basalt quarry ".split(
    " ",
  );
let seed = 42;
const rnd = (): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const words = (n: number): string => Array.from({ length: n }, () => WORDS[Math.floor(rnd() * (WORDS.length - 1))]).join(" ");
let uuid = 0;
const line = (o: Record<string, unknown>): string => `${JSON.stringify({ uuid: `u${String(++uuid)}`, ...o })}\n`;

/** Each session's on-markers, as UserPromptSubmit would have written them in an on folder (lane S3): one per typed prompt. */
const MARKS = new Map<string, { key: string; from: number }[]>();
const markAll = (file: string, session: string): void => {
  const turns = parseTranscript(readFileSync(file, "utf8")).turns;
  MARKS.set(session, turns.flatMap((t, i) => (t.prompt === undefined ? [] : [{ key: t.prompt.key, from: i }])));
};

function sessionText(cwd: string, start: number, turns: number, session: string): string {
  let out = "";
  let t = start;
  void session;
  for (let i = 0; i < turns; i++) {
    t += 20_000;
    const ts = new Date(t).toISOString();
    out += line({ type: "user", cwd, timestamp: ts, origin: { kind: "human" }, message: { role: "user", content: `${words(25)}?` } });
    out += line({ type: "attachment", cwd, timestamp: ts, attachment: { type: "hook_additional_context", content: words(80) } });
    out += line({ type: "assistant", cwd, timestamp: ts, message: { role: "assistant", content: [{ type: "thinking", thinking: words(60) }] } });
    for (let k = 0; k < 3; k++) {
      out += line({ type: "assistant", cwd, timestamp: ts, message: { role: "assistant", content: [{ type: "tool_use", id: `t${String(uuid)}`, name: "Bash", input: { command: words(8) } }] } });
      out += line({ type: "user", cwd, timestamp: ts, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${String(uuid)}`, content: words(400) }] } });
    }
    out += line({ type: "assistant", cwd, timestamp: ts, message: { role: "assistant", content: [{ type: "text", text: `${words(120)}.` }] } });
  }
  return out;
}

const root = mkdtempSync(join(tmpdir(), "cp-tindex-bench-"));
try {
  const projects = join(root, "projects");
  const folders = Array.from({ length: FOLDERS }, (_, i) => join(root, "work", `folder-${String(i)}`));
  for (const f of folders) mkdirSync(join(projects, projectSlug(f)), { recursive: true });
  const files: string[] = [];
  let made = 0;
  const builtAt = Date.now();
  for (let d = DAYS - 1; d >= 0; d--) {
    for (let k = 0; k < PER_DAY; k++) {
      const f = folders[(d * PER_DAY + k) % FOLDERS]!;
      const id = `sess-${String(made++).padStart(5, "0")}`;
      const file = join(projects, projectSlug(f), `${id}.jsonl`);
      writeFileSync(file, sessionText(f, NOW - (d + 1) * DAY + k * 3_600_000, Math.max(10, Math.round(TURNS * (0.3 + rnd() * 1.4))), id));
      files.push(file);
      markAll(file, id);
    }
  }
  let rawBytes = 0;
  for (const dir of readdirSync(projects)) for (const n of readdirSync(join(projects, dir))) rawBytes += statSync(join(projects, dir, n)).size;
  const opened = openTranscriptIndex(join(root, "cache", "transcripts.sqlite"));
  if (!opened.ok) throw new Error(opened.detail);
  const ix = opened.index;
  const heads = ix.headCache();
  const src = (): ReturnType<typeof claudeCodeTranscripts> => claudeCodeTranscripts({
      projectsDir: projects,
      wantDir: () => true,
      heads,
      // Lane S3: every stretch checked against its on-marker, as the wiring does.
      promptMarks: (session) => MARKS.get(session) ?? [],
    });
  const mb = (b: number): string => (b / (1024 * 1024)).toFixed(1);
  const timed = <T>(f: () => T): { r: T; ms: number } => {
    const s = performance.now();
    const r = f();
    return { r, ms: Math.round(performance.now() - s) };
  };
  // A query on an empty index: the listing and the heads are read, then 150 ms of reading.
  const firstQuery = timed(() => ix.refresh([src()], { now: NOW, deadline: Date.now() + 150 }));
  // The worker's runs, 3 s each, until nothing is pending.
  let runs = 0;
  let workerMs = 0;
  for (;;) {
    const r = timed(() => ix.refresh([src()], { now: NOW, deadline: Date.now() + 3000 }));
    runs += 1;
    workerMs += r.ms;
    if (r.r.pending === 0 || runs > 2000) break;
  }
  const stats = ix.stats();
  const quiet = timed(() => ix.refresh([src()], { now: NOW, deadline: Date.now() + 150 }));
  for (const f of files.slice(-3)) {
    const id = f.replace(/^.*\/(sess-\d+)\.jsonl$/, "$1");
    appendFileSync(f, sessionText(folders[0]!, NOW - 60_000, 5, id));
    markAll(f, id);
  }
  const grew = timed(() => ix.refresh([src()], { now: NOW, deadline: Date.now() + 3000 }));
  const search = timed(() => ix.search("kiln glaze deadline", () => true, { limit: 20, allowCwd: () => true }));
  ix.close();
  console.log(
    JSON.stringify(
      {
        corpus: { days: DAYS, folders: FOLDERS, sessions: files.length, rawJsonlMB: mb(rawBytes), builtMs: Date.now() - builtAt },
        index: { sessions: stats.sessions, turns: stats.turns, fileMB: mb(stats.bytes) },
        firstQueryOnEmptyIndex150ms: { ms: firstQuery.ms, read: firstQuery.r.read, pending: firstQuery.r.pending },
        workerCatchUp3sRuns: { runs, totalMs: workerMs },
        queryRefreshNothingNew: { ms: quiet.ms, read: quiet.r.read, pending: quiet.r.pending },
        workerRefreshThreeSessionsGrew: { ms: grew.ms, read: grew.r.read, added: grew.r.added },
        search: { ms: search.ms, hits: search.r.hits.length },
      },
      null,
      1,
    ),
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
