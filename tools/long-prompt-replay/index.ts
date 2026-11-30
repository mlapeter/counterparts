/**
 * LONG-PROMPT REPLAY — does ambient recall miss the request inside a long
 * prompt, on the owner's real use? A diagnosis tool: it reads a store COPY and
 * the owner's Claude Code transcripts, never writes either, and prints ids,
 * counts, lengths, positions and scores only.
 *
 *   bun tools/long-prompt-replay/index.ts <command> --store <copy dir> --work <private work dir>
 *       [--transcripts <root>] [--scopes <scopes.json>] [--limit N]
 *
 *   join      align each ambient `recall.decision` row to the prompt it answered,
 *             validated by recomputing the turn's cue words (writes work/aligned.jsonl)
 *   describe  lengths, origins, cue eligibility and cue positions of aligned turns
 *   replay    the real `recallForTurn` (observer) over each long aligned turn,
 *             born-before filtered, for the text variants (writes work/replay.jsonl);
 *             with --body, on the prompt's body (host frame and shared footer cut;
 *             writes work/replay-body.jsonl, which `report --body` reads)
 *             with --as NAME, `whole` only, on the baseline's turns (pinned by seq),
 *             into work/replay-NAME.jsonl: a strip change measured against the baseline
 *             --tunables JSON sets recall tunables (keys this build has; others refuse);
 *             --short (with --as) replays a fixed sample of 1,000 short turns instead
 *   report    reproduction, the rated denominator and the variant overlaps
 *             (with --as NAME, NAME's rows beside the baseline's)
 *   scanreport --as NAME [--against base] [--short]: NAME beside another --as run on
 *             the same turns (rated shown, lost/gained, changed turns, new unrated
 *             ids, kept-cue positions, call ms); stage 2 step 2's cue-scan read
 *   framing   the share of kept cue terms the host's peer frame takes (counts only)
 *   handread  the PRIVATE hand-read sheet (writes the path given by --out)
 *
 * PRIVACY: the work dir holds prompt text (aligned.jsonl, mode 0600) and must
 * live outside the repo; `--work` inside a git checkout is refused. Nothing the
 * tool prints carries text, except `handread`, whose output goes only to --out.
 *
 * SAFETY: the store must be a copy. A store dir under ~/.counterparts is refused,
 * the Counterpart is opened as an observer, and the store's event and memory
 * counts are checked unchanged at the end of `replay`.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Counterpart } from "../../src/core/counterpart.js";
import { STRIPPERS, stripBoilerplate } from "../../src/core/recall/cues.js";
import { openStaticEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { startedByHost } from "../../src/adapters/claude-code/transcript.js";
import { stemTerm, type Store } from "../../src/core/store/index.js";
import { analyseCues, keptTerms, scanCues, tokensWithOffsets } from "./cues.js";
import { TUNABLES as RECALL_TUNABLES, withTunables, type RecallTunables } from "../../src/core/recall/tunables.js";
import { readStoreData, type DecisionRow, type StoreData } from "./data.js";
import { locateTranscripts, readTranscript, type PromptEntry } from "./transcripts.js";
import { wrapBornBefore } from "./born-before.js";

// ── arguments and guards ─────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const command = argv[0] ?? "";
function arg(name: string, fallback?: string): string {
  const i = argv.indexOf(`--${name}`);
  const v = i >= 0 ? argv[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is required`);
  return v;
}
const storeDir = resolve(arg("store"));
const workDir = resolve(arg("work"));
const limit = Number(arg("limit", "0")) || Infinity;

/** The real path, case-folded (macOS volumes are case-insensitive), for comparing against the live store. A path that does not exist yet resolves through its nearest existing parent. */
function realFolded(p: string): string {
  let head = resolve(p);
  const rest: string[] = [];
  while (!existsSync(head) && head !== "/") {
    rest.unshift(basename(head));
    head = dirname(head);
  }
  return join(realpathSync(head), ...rest).toLowerCase();
}
const liveStore = realFolded(resolve(homedir(), ".counterparts"));
const storeReal = realFolded(storeDir);
if (storeReal === liveStore || storeReal.startsWith(`${liveStore}/`)) throw new Error("refusing: --store is the live store ~/.counterparts or under it (use a copy)");
for (let d = workDir; d !== "/" && d.length > 1; d = resolve(d, "..")) {
  if (existsSync(join(d, ".git"))) throw new Error("refusing: --work is inside a git checkout (it holds private text)");
}
mkdirSync(workDir, { recursive: true });

/** Long-prompt thresholds (stripped characters). */
const THRESHOLDS = [2000, 5000, 10000] as const;
const LONG = 2000;
/** A recorded cue row is matched when at least this share of its terms is in the recomputed window. */
const ALIGN_SHARE = 0.8;

const pct = (n: number, d: number): string => (d === 0 ? "-" : `${((100 * n) / d).toFixed(1)}%`);
function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))] as number;
}

// ── the store copy, opened once ──────────────────────────────────────────────

/**
 * `--tunables JSON` (stage 2 step 2): recall tunables for the replay's
 * Counterpart, e.g. '{"CUE_SCAN_LONG":true,"CUE_SCAN_HEAD":"Infinity"}'
 * ("Infinity" reads as Infinity). Absent: the shipped defaults.
 */
const TUNABLE_OVERRIDES: Partial<RecallTunables> = argv.includes("--tunables")
  ? (JSON.parse(arg("tunables"), (_k, v) => (v === "Infinity" ? Infinity : v)) as Partial<RecallTunables>)
  : {};
for (const k of Object.keys(TUNABLE_OVERRIDES)) if (!(k in RECALL_TUNABLES)) throw new Error(`--tunables: ${k} is not a recall tunable on this build`);
const RECALL_T = withTunables(TUNABLE_OVERRIDES);

function openCopy(): { cp: Counterpart; store: Store } {
  const emb = openStaticEmbedder({});
  const cp = Counterpart.open({ dir: storeDir, observer: true, embed: emb.embed, recallTunables: TUNABLE_OVERRIDES } as Parameters<typeof Counterpart.open>[0]);
  if (Object.keys(TUNABLE_OVERRIDES).length > 0) console.log(`recall tunables set: ${JSON.stringify(TUNABLE_OVERRIDES)}`);
  const store = (cp as unknown as { store: Store }).store;
  const opened = resolve((store as unknown as { dir: string }).dir);
  console.log(`opened data dir: ${opened} (copy: ${opened === storeDir ? "yes" : "NO"}) observer: ${cp.observer}`);
  if (opened !== storeDir || !cp.observer) throw new Error("refusing: the opened store is not the named copy as an observer");
  return { cp, store };
}

// ── aligned turns (private file) ─────────────────────────────────────────────

interface Aligned {
  seq: number;
  session: string;
  turn: number;
  day: number;
  at: number;
  budgetBytes: number | null;
  footnotes: string[];
  surfaced: string[];
  startedBy: string | null;
  origin: PromptEntry["origin"];
  isMeta: boolean;
  promptIndex: number;
  cwd: string | null;
  dtMs: number;
  share: number;
  text: string;
}
const alignedPath = join(workDir, "aligned.jsonl");
/** `--body`: replay the prompt's BODY (host frame and shared footer cut, `bodyOf`) into its own file. */
const BODY = argv.includes("--body");
/**
 * `--as NAME` (stage 2): replay `whole` only, on exactly the turns of the baseline
 * `replay.jsonl` (pinned by seq, since a changed strip changes which turns are
 * "long"), into `replay-NAME.jsonl`; `report --as NAME` then adds those rows as the
 * variant NAME beside the baseline's, compared against its `whole`.
 */
const AS = argv.includes("--as") ? arg("as") : null;
if (AS !== null && !/^[a-z0-9-]+$/.test(AS)) throw new Error("--as takes a short lowercase name");
/**
 * `--short` (stage 2 step 2, with `--as NAME`): replay a FIXED SAMPLE of short
 * aligned turns instead of the long ones, into `replay-short-NAME.jsonl`. The
 * rule, fixed before any run: aligned turns whose text, stripped as now, is
 * 2,000 chars or fewer and whose seq is not among the baseline's pinned long
 * turns, ordered by FNV-1a of `session:turn`, the first 1,000.
 */
const SHORT = argv.includes("--short");
const SHORT_SAMPLE = 1000;
const replayPath = join(workDir, BODY ? "replay-body.jsonl" : "replay.jsonl");
const asPath = AS === null ? null : join(workDir, `replay-${SHORT ? "short-" : ""}${AS}.jsonl`);
/** `--against NAME`: the run a `scanreport` compares with (default `base`, current master's replay). */
const AGAINST = argv.includes("--against") ? arg("against") : "base";
function readJsonl<T>(path: string): T[] {
  return readFileSync(path, "utf8").split("\n").filter((l) => l.length > 0).map((l) => JSON.parse(l) as T);
}

function excludedFolders(scopesPath: string): string[] {
  try {
    const s = JSON.parse(readFileSync(scopesPath, "utf8")) as { scopes?: Record<string, { mode?: string }> };
    return Object.entries(s.scopes ?? {}).filter(([, v]) => v.mode === "observer" || v.mode === "off").map(([k]) => k);
  } catch {
    console.log("scopes: not read (none excluded by setting; the 'books' rule still applies)");
    return [];
  }
}

function join_(): void {
  const { cp, store } = openCopy();
  const data = readStoreData(storeDir);
  const root = arg("transcripts", join(homedir(), ".claude", "projects"));
  const off = excludedFolders(arg("scopes", join(homedir(), ".counterparts", "scopes.json")));
  const sessions = new Set(data.decisions.map((d) => d.session));
  const where = locateTranscripts(root, sessions);
  const counts = { decisions: data.decisions.length, observerRows: 0, noTranscript: 0, excludedFolder: 0, noEntry: 0, noCueRow: 0, noCueRowNearestLong: 0, nearestMatched: 0, fallbackMatched: 0, mismatched: 0, mismatchedNearestLong: 0 };
  const sharesNearest: number[] = [];
  const out: Aligned[] = [];
  let turnIsIndex = 0;
  let turnIsPromptRank = 0;
  const bySession = new Map<string, DecisionRow[]>();
  for (const d of data.decisions) {
    if (d.observer) {
      counts.observerRows += 1;
      continue;
    }
    const list = bySession.get(d.session) ?? [];
    list.push(d);
    bySession.set(d.session, list);
  }
  let sessionsSeen = 0;
  for (const [session, rows] of bySession) {
    if (sessionsSeen++ >= limit) break;
    const path = where.get(session);
    if (path === undefined) {
      counts.noTranscript += rows.length;
      continue;
    }
    const entries = readTranscript(path, session);
    const cwd = entries.find((e) => e.cwd !== null)?.cwd ?? "";
    if (/books/i.test(path) || /books/i.test(cwd) || off.some((f) => cwd === f || cwd.startsWith(`${f}/`))) {
      counts.excludedFolder += rows.length;
      continue;
    }
    const nonMeta = entries.filter((e) => !e.isMeta);
    const used = new Set<number>();
    for (const d of rows.sort((a, b) => a.at - b.at)) {
      const recorded = data.cueRows.get(`${session}\u0000t${d.turn}`);
      // Candidate entries: written up to 5 s after the row, or up to 10 min before it.
      const near = entries.filter((e) => e.at <= d.at + 5_000 && e.at >= d.at - 600_000 && !used.has(e.index)).sort((a, b) => Math.abs(d.at - a.at) - Math.abs(d.at - b.at));
      if (near.length === 0) {
        counts.noEntry += 1;
        continue;
      }
      if (recorded === undefined || recorded.length === 0) {
        counts.noCueRow += 1;
        // Unvalidated, so unused; counted by the nearest entry's length to show what the sample loses.
        if (stripBoilerplate((near[0] as PromptEntry).text).text.length > LONG) counts.noCueRowNearestLong += 1;
        continue;
      }
      const shareOf = (e: PromptEntry): number => {
        const terms = new Set(keptTerms(analyseCues(store, stripBoilerplate(e.text).text), "window"));
        return recorded.filter((t) => terms.has(t)).length / recorded.length;
      };
      const first = near[0] as PromptEntry;
      let pick: PromptEntry | null = null;
      let share = shareOf(first);
      sharesNearest.push(share);
      if (share >= ALIGN_SHARE) {
        pick = first;
        counts.nearestMatched += 1;
      } else {
        for (const e of near.slice(1, 6)) {
          const s = shareOf(e);
          if (s >= ALIGN_SHARE) {
            pick = e;
            share = s;
            counts.fallbackMatched += 1;
            break;
          }
        }
      }
      if (pick === null) {
        counts.mismatched += 1;
        if (stripBoilerplate(first.text).text.length > LONG) counts.mismatchedNearestLong += 1;
        continue;
      }
      used.add(pick.index);
      if (pick.index + 1 === d.turn) turnIsIndex += 1;
      if (nonMeta.indexOf(pick) + 1 === d.turn) turnIsPromptRank += 1;
      out.push({
        seq: d.seq,
        session,
        turn: d.turn,
        day: d.day,
        at: d.at,
        budgetBytes: d.budgetBytes,
        footnotes: d.footnotes,
        surfaced: d.surfaced,
        startedBy: d.startedBy,
        origin: pick.origin,
        isMeta: pick.isMeta,
        promptIndex: pick.index,
        cwd: pick.cwd,
        dtMs: d.at - pick.at,
        share,
        text: pick.text,
      });
    }
  }
  writeFileSync(alignedPath, out.map((a) => JSON.stringify(a)).join("\n") + "\n", { mode: 0o600 });
  chmodSync(alignedPath, 0o600);
  const attempted = counts.nearestMatched + counts.fallbackMatched + counts.mismatched;
  console.log("JOIN", JSON.stringify(counts));
  console.log(`sessions with decisions: ${bySession.size}, with a transcript found: ${[...bySession.keys()].filter((s) => where.has(s)).length}`);
  console.log(`validated (had entry + cue row): ${attempted}; aligned ${out.length} = ${pct(out.length, attempted)} (nearest-in-time ${counts.nearestMatched}, next-nearest ${counts.fallbackMatched}); mismatched ${counts.mismatched}`);
  console.log(`nearest-entry share of recorded terms found: p10 ${quantile(sharesNearest, 0.1).toFixed(2)} p50 ${quantile(sharesNearest, 0.5).toFixed(2)}`);
  console.log(`turn number == 1 + entry index: ${pct(turnIsIndex, out.length)}; == rank among non-meta entries: ${pct(turnIsPromptRank, out.length)}`);
  const dts = out.map((a) => a.dtMs);
  console.log(`row time minus entry time (ms): p10 ${quantile(dts, 0.1)} p50 ${quantile(dts, 0.5)} p90 ${quantile(dts, 0.9)}`);
  cp.close();
}

// ── describe ─────────────────────────────────────────────────────────────────

/** Who or what started a prompt, by a mechanical rule on the entry and its text. */
export function startedKind(a: Pick<Aligned, "origin" | "isMeta" | "text">): string {
  const probe = a.text.trimStart();
  if (/^<command-(name|message|args)>/.test(probe)) return "slash-command";
  if (a.origin === "task-notification" || /^<task-notification>/.test(probe)) return "task-notification";
  if (a.origin === "peer" || startedByHost(a.text)) return "peer-or-hand-back";
  if (a.isMeta || a.origin === "meta") return "host-meta";
  // Typed by the person: "pasted" when 40%+ of it is inside ``` fences or "> " lines, or one blank-line-free block is 1,500+ chars.
  const t = a.text;
  let fenced = 0;
  for (const m of t.matchAll(/```[\s\S]*?```/g)) fenced += m[0].length;
  for (const m of t.matchAll(/^> .*$/gm)) fenced += m[0].length;
  const longestBlock = Math.max(0, ...t.split(/\n\s*\n/).map((b) => b.length));
  return fenced >= 0.4 * t.length || longestBlock >= 1500 ? "typed-with-pasted-block" : "typed";
}

function describe(): void {
  const { cp, store } = openCopy();
  const rows = readJsonl<Aligned>(alignedPath);
  const lens = rows.map((r) => stripBoilerplate(r.text).text.length);
  console.log(`ALIGNED TURNS ${rows.length}, sessions ${new Set(rows.map((r) => r.session)).size}`);
  console.log(`stripped length: p50 ${quantile(lens, 0.5)} p90 ${quantile(lens, 0.9)} p99 ${quantile(lens, 0.99)} max ${Math.max(...lens)}`);
  for (const t of THRESHOLDS) console.log(`  over ${t}: ${lens.filter((l) => l > t).length} (${pct(lens.filter((l) => l > t).length, lens.length)})`);
  const long = rows.filter((_, i) => (lens[i] as number) > LONG);
  const kinds = new Map<string, number[]>();
  for (const r of long) {
    const k = startedKind(r);
    const l = stripBoilerplate(r.text).text.length;
    kinds.set(k, [...(kinds.get(k) ?? []), l]);
  }
  console.log(`LONG (>${LONG}) by origin rule:`);
  for (const [k, ls] of [...kinds].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${k}: ${ls.length} (>5000: ${ls.filter((l) => l > 5000).length}, >10000: ${ls.filter((l) => l > 10000).length})`);
  }
  const sb = new Map<string, number>();
  for (const r of long) sb.set(r.startedBy ?? "unrecorded", (sb.get(r.startedBy ?? "unrecorded") ?? 0) + 1);
  console.log(`  recorded startedBy: ${JSON.stringify(Object.fromEntries(sb))}`);

  const eligibleWhole: number[] = [];
  const eligibleWindow: number[] = [];
  const distinct: number[] = [];
  const windowEnd: number[] = [];
  const beyond: number[] = [];
  const keptLostToWindow: number[] = [];
  const deciles = new Array<number>(10).fill(0);
  let keptTotal = 0;
  let wholeTopAfterWindow = 0;
  let wholeTopTotal = 0;
  for (const r of long) {
    const text = stripBoilerplate(r.text).text;
    const a = analyseCues(store, text);
    distinct.push(a.distinctTerms);
    eligibleWhole.push(a.eligibleWhole);
    eligibleWindow.push(a.eligibleWindow);
    windowEnd.push(a.windowEndChar);
    beyond.push(Math.max(0, text.length - 2000) / text.length);
    const kept = new Set(keptTerms(a, "kept"));
    const top24Whole = keptTerms(a, "whole").slice(0, 24);
    keptLostToWindow.push(top24Whole.filter((t) => !kept.has(t)).length);
    for (const t of kept) {
      const at = a.firstAt.get(t);
      if (at === undefined) continue;
      deciles[Math.min(9, Math.floor((10 * at) / text.length))]! += 1;
      keptTotal += 1;
    }
    for (const t of top24Whole) {
      wholeTopTotal += 1;
      if ((a.firstAt.get(t) ?? 0) >= a.windowEndChar) wholeTopAfterWindow += 1;
    }
  }
  const q = (xs: number[]): string => `p50 ${quantile(xs, 0.5)} p90 ${quantile(xs, 0.9)}`;
  console.log(`LONG TURNS: ${long.length}`);
  console.log(`  distinct index terms: ${q(distinct)}`);
  console.log(`  eligible as cues, whole text: ${q(eligibleWhole)}; inside the 72-token window: ${q(eligibleWindow)}; kept: 24 at most`);
  console.log(`  token window ends at char: ${q(windowEnd)} (of lengths ${q(long.map((r) => stripBoilerplate(r.text).text.length))})`);
  console.log(`  share of each prompt beyond the first 2,000 chars: ${q(beyond.map((x) => Math.round(100 * x)))} (percent)`);
  console.log(`  kept cue words, first occurrence by char decile (0 = head): ${deciles.map((n) => pct(n, keptTotal)).join(" ")}`);
  console.log(`  of a no-window top 24, terms first seen after the window ends: ${pct(wholeTopAfterWindow, wholeTopTotal)}; per turn, top-24 terms the window loses: ${q(keptLostToWindow)}`);
  cp.close();
}

// ── replay ───────────────────────────────────────────────────────────────────

/**
 * The brief's four text variants. What each one exercises, given the 72-token cue
 * window (cues come from roughly the first 750 chars of WHATEVER text is passed)
 * and the 2,000-char vector clip:
 *   whole              as shipped: cues from the head ~750, vector from the head 2,000
 *   head2000           the same cue window and the same vector as whole; differs only
 *                      through term counts past char 2,000 and anything reading the whole text
 *   tail2000           cues from chars -2,000..~-1,250 (NOT the closing lines), vector from the tail
 *   head1000+tail1000  cues from the head ~750 only, vector from head 1,000 + tail 1,000
 */
const VARIANTS = ["whole", "head2000", "tail2000", "head1000+tail1000"] as const;
/**
 * Diagnostic variants, each answering one question:
 *   tail700            the closing lines alone: cues AND vector from the last 700 chars
 *                      (inside the window), the nearest thing to "the ask itself"
 *   cues-tail700       cues from the last 700 chars, the shipped head vector: the cue channel alone moved
 *   vector-tail        the shipped cues, the vector from the last 2,000 chars: the vector alone moved
 *   whole-repeat       whole again under another session id: the noise floor
 *   whole-unfiltered   whole with no born-before filter: for the reproduction check
 */
const ISOLATING = ["tail700", "cues-tail700", "vector-tail", "whole-repeat"] as const;
type Variant = (typeof VARIANTS)[number] | (typeof ISOLATING)[number] | "whole-unfiltered";
const ALL: readonly Variant[] = [...VARIANTS, ...ISOLATING, "whole-unfiltered"];
function variantText(text: string, v: Variant): string {
  if (v === "whole" || v === "whole-repeat" || v === "whole-unfiltered" || v === "vector-tail") return text;
  if (v === "tail700" || v === "cues-tail700") return text.slice(-700);
  if (text.length <= 2000) return text;
  if (v === "head2000") return text.slice(0, 2000);
  if (v === "tail2000") return text.slice(-2000);
  return `${text.slice(0, 1000)}\n${text.slice(-1000)}`;
}
/** Which lane brought a candidate, from its verdict's own fields. */
function laneOf(v: { cue: number; semantic: number; hops: number; via?: string; standsFor?: string; temporal: number }): string {
  const parts: string[] = [];
  if (v.cue - v.temporal > 0) parts.push("cue");
  if (v.temporal > 0) parts.push("temporal");
  if (v.semantic > 0) parts.push("semantic");
  if (v.hops > 0) parts.push("hop");
  if (v.via !== undefined) parts.push(v.via);
  if (v.standsFor !== undefined) parts.push("stands-for");
  return parts.length === 0 ? "other" : parts.join("+");
}
interface ReplayRow {
  /** With `--as`: the kept cue terms, their first char (`cues.ts#scanCues`), the call's unrounded ms; `scanned`/`scanMs` only in runs made on the experiment branch. */
  kept?: string[];
  keptAt?: number[];
  scanned?: number;
  scanMs?: number;
  callMs?: number;
  seq: number;
  session: string;
  turn: number;
  day: number;
  len: number;
  variant: Variant;
  shown: string[];
  surfaced: string[];
  candidates: string[];
  candidateCount: number;
  semantic: string;
  leaks: number;
  /** Later-born ids among the candidates, and the lanes that brought them. */
  leakCandidates: number;
  leakLanes: string[];
  ms: number;
}

function counts(store: Store): string {
  const db = (store as unknown as { ops?: { all: (sql: string) => { n: number }[] } }).ops;
  if (db === undefined) return "unknown";
  return `${db.all("SELECT max(seq) AS n FROM events")[0]?.n}/${db.all("SELECT count(*) AS n FROM memories")[0]?.n}`;
}

/**
 * A SHARED FOOTER, found from the data rather than written down: long prompts are
 * grouped by their last 200 chars, and any group of 20+ identical tails gives its
 * longest common suffix (on the owner's use, the host's fixed text after a peer
 * message). Text is never printed; only lengths and counts.
 */
function sharedFooters(texts: readonly string[]): string[] {
  const groups = new Map<string, string[]>();
  for (const t of texts) groups.set(t.slice(-200), [...(groups.get(t.slice(-200)) ?? []), t]);
  const out: string[] = [];
  for (const g of groups.values()) {
    if (g.length < 20) continue;
    const a = g[0] as string;
    let k = 0;
    outer: for (; k < a.length; k++) for (const t of g) if (t[t.length - 1 - k] !== a[a.length - 1 - k]) break outer;
    out.push(a.slice(a.length - k));
  }
  return out;
}
/** The body: the host's peer-message opening (through its tag's `>`) and a shared footer cut. */
function bodyOf(text: string, footers: readonly string[]): string {
  let t = text;
  const f = footers.find((x) => t.endsWith(x));
  if (f !== undefined) t = t.slice(0, t.length - f.length);
  const open = /^\s*(Another Claude session sent a message:\s*)?<(cross-session-message|agent-message)\b[^>]*>/.exec(t);
  if (open !== null) t = t.slice(open[0].length);
  return t.trim();
}

function replay(): void {
  const { cp, store } = openCopy();
  const before = counts(store);
  const data: StoreData = readStoreData(storeDir);
  const filter = wrapBornBefore(store, data.birthDay);
  const pinned = AS === null ? null : new Set(readJsonl<ReplayRow>(replayPath).map((r) => r.seq));
  const rows = SHORT ? shortSample(pinned ?? new Set()) : readJsonl<Aligned>(alignedPath).filter((r) => (pinned === null ? stripBoilerplate(r.text).text.length > LONG : pinned.has(r.seq)));
  if (SHORT && AS === null) throw new Error("--short needs --as NAME");
  const outPath = asPath ?? replayPath;
  const out: string[] = [];
  let n = 0;
  const footers = sharedFooters(rows.map((r) => stripBoilerplate(r.text).text));
  if (BODY) console.log(`body mode: ${footers.length} shared footers (${footers.map((f) => f.length).join(", ")} chars)`);
  const runs: readonly Variant[] = AS !== null ? ["whole"] : BODY ? ["whole", "tail700", "cues-tail700", "vector-tail"] : ALL;
  let bodyShorter = 0;
  for (const r of rows.slice(0, limit === Infinity ? undefined : limit)) {
    const stripped = stripBoilerplate(r.text).text;
    const text = BODY ? bodyOf(stripped, footers) : stripped;
    if (text.length < stripped.length) bodyShorter += 1;
    for (const v of runs) {
      filter.setDay(v === "whole-unfiltered" ? null : r.day);
      const sessionId = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
      const t0 = performance.now();
      // The vector as `session.ts#inLineSemantic` makes it, from the head or (vector-tail) the tail.
      const vecText = v === "cues-tail700" ? text.trim().slice(0, 2000) : v === "vector-tail" ? text.trim().slice(-2000) : null;
      const vector = vecText === null ? null : store.textVector(vecText);
      const res = cp.recallForTurn({
        sessionId,
        text: variantText(text, v),
        day: r.day,
        ...(vector === null || vector.length === 0 ? {} : { vector, semanticSource: "in-line" }),
        ...(r.budgetBytes === null ? {} : { budgetBytes: r.budgetBytes }),
      } as Parameters<Counterpart["recallForTurn"]>[0], r.cwd === null ? {} : { scope: r.cwd });
      const d = res.decision;
      const shown = [...d.surfaced, ...d.footnotes].map((x) => (typeof x === "string" ? x : (x as { id: string }).id));
      const row: ReplayRow = {
        seq: r.seq,
        session: r.session,
        turn: r.turn,
        day: r.day,
        len: text.length,
        variant: v,
        shown,
        surfaced: d.surfaced.map((x) => (typeof x === "string" ? x : (x as { id: string }).id)),
        candidates: d.verdicts.map((x) => x.id),
        candidateCount: d.candidates,
        semantic: String((d as { semanticSource?: unknown }).semanticSource ?? ""),
        leaks: v === "whole-unfiltered" ? 0 : shown.filter((id) => (data.birthDay.get(id) ?? Infinity) >= r.day).length,
        leakCandidates: v === "whole-unfiltered" ? 0 : d.verdicts.filter((x) => (data.birthDay.get(x.id) ?? Infinity) >= r.day).length,
        leakLanes: v === "whole-unfiltered" ? [] : d.verdicts.filter((x) => (data.birthDay.get(x.id) ?? Infinity) >= r.day).map((x) => `${laneOf(x)}${shown.includes(x.id) ? ":shown" : ""}`),
        ms: Math.round(performance.now() - t0),
      };
      if (AS !== null) {
        const callMs = performance.now() - t0;
        const sc = scanCues(store, variantText(text, v), RECALL_T);
        Object.assign(row, { kept: sc.kept, keptAt: sc.firstAt, callMs });
      }
      out.push(JSON.stringify(row));
    }
    if ((out.length / runs.length) % 50 === 0) {
      writeFileSync(outPath, out.join("\n") + "\n");
      console.log(`  replayed ${out.length / runs.length} of ${rows.length}`);
    }
  }
  filter.restore();
  writeFileSync(outPath, out.join("\n") + "\n");
  const after = counts(store);
  if (BODY) console.log(`body shorter than the stripped prompt on ${bodyShorter} turns`);
  console.log(`REPLAY ${out.length / runs.length} long turns x ${runs.length} variants; copy events/memories before ${before} after ${after} (${before === "unknown" || after === "unknown" ? "unknown" : before === after ? "unchanged" : "CHANGED"})`);
  data.close();
  cp.close();
}

// ── report ───────────────────────────────────────────────────────────────────

function report(): void {
  const data = readStoreData(storeDir);
  const aligned = readJsonl<Aligned>(alignedPath);
  const lenOf = new Map(aligned.map((a) => [a.seq, stripBoilerplate(a.text).text.length]));
  const live = new Map(aligned.map((a) => [a.seq, a]));
  const reps = readJsonl<ReplayRow>(replayPath);
  if (asPath !== null) for (const r of readJsonl<ReplayRow>(asPath)) reps.push({ ...r, variant: AS as Variant });
  const by = new Map<string, ReplayRow>(reps.map((r) => [`${r.seq}:${r.variant}`, r]));
  const allSeqs = [...new Set(reps.map((r) => r.seq))];
  /** Who started it: the row's own `startedBy` says unattended (a headless or scheduled run); else typed (with or without a pasted block) is the person; else the host. */
  const groupOf = (s: number): "person" | "unattended" | "host" => {
    const a = live.get(s)!;
    if (a.startedBy === "unattended") return "unattended";
    return startedKind(a).startsWith("typed") ? "person" : "host";
  };
  const groups: [string, number[]][] = [
    ["all", allSeqs],
    ["host-started", allSeqs.filter((s) => groupOf(s) === "host")],
    ["person-typed", allSeqs.filter((s) => groupOf(s) === "person")],
    ["unattended", allSeqs.filter((s) => groupOf(s) === "unattended")],
  ];

  // 4 first (5 needs it): ratings joined to the decision that showed the id (since < turn <= rated turn)
  const decisionsBySession = new Map<string, DecisionRow[]>();
  // Observer rows show nothing anyone rated: never a join target.
  for (const d of data.decisions) if (!d.observer) decisionsBySession.set(d.session, [...(decisionsBySession.get(d.session) ?? []), d]);
  const ratedOn = new Map<number, Map<string, number>>(); // decision seq -> id -> score
  let ratingsJoined = 0;
  // A rating covers the turns (since, turn] of its session; it lands on the one decision there that showed the id.
  // More than one such decision would make the join a choice, so those are counted and NOT joined (0 on the 11-28 copy).
  let ratingsAmbiguous = 0;
  for (const x of data.ratings) {
    const cands = (decisionsBySession.get(x.session) ?? []).filter((d) => d.turn > x.since && d.turn <= x.turn && (d.footnotes.includes(x.id) || d.surfaced.includes(x.id)));
    if (cands.length > 1) {
      ratingsAmbiguous += 1;
      continue;
    }
    const d = cands[0];
    if (d === undefined) continue;
    ratingsJoined += 1;
    const m = ratedOn.get(d.seq) ?? new Map<string, number>();
    m.set(x.id, x.score);
    ratedOn.set(d.seq, m);
  }

  // 3. reproduction
  for (const [g, seqs] of groups) {
    for (const v of ["whole", "whole-unfiltered"] as const) {
      let liveIds = 0, reCand = 0, reShown = 0, sameDay = 0, sameDayCand = 0, sameDayShown = 0, turnsAll = 0, turnsAny = 0, liveEmpty = 0, replayEmptyToo = 0;
      for (const s of seqs) {
        const a = live.get(s)!;
        const r = by.get(`${s}:${v}`);
        if (r === undefined) continue;
        const ids = [...a.footnotes, ...a.surfaced];
        if (ids.length === 0) {
          liveEmpty += 1;
          if (r.shown.length === 0) replayEmptyToo += 1;
          continue;
        }
        const shown = new Set(r.shown);
        const cand = new Set(r.candidates);
        let hit = 0;
        for (const id of ids) {
          liveIds += 1;
          const late = (data.birthDay.get(id) ?? Infinity) >= a.day;
          if (late) sameDay += 1;
          if (cand.has(id)) {
            reCand += 1;
            if (late) sameDayCand += 1;
          }
          if (shown.has(id)) {
            reShown += 1;
            hit += 1;
            if (late) sameDayShown += 1;
          }
        }
        if (hit === ids.length) turnsAll += 1;
        if (hit > 0) turnsAny += 1;
      }
      console.log(`REPRODUCTION ${g} [${v}] long turns ${seqs.length}: live shown ids ${liveIds}; of those, replay CANDIDATES ${reCand} (${pct(reCand, liveIds)}), replay SHOWN ${reShown} (${pct(reShown, liveIds)}); live ids born on/after the turn's day ${sameDay} (candidates ${sameDayCand}, shown ${sameDayShown}); excluding those: candidates ${pct(reCand - sameDayCand, liveIds - sameDay)}, shown ${pct(reShown - sameDayShown, liveIds - sameDay)}; turns fully reshown ${turnsAll}, any ${turnsAny}; live-empty turns ${liveEmpty} (replay empty too ${replayEmptyToo})`);
    }
  }
  const filtered = reps.filter((r) => r.variant !== "whole-unfiltered");
  const lanes = new Map<string, number>();
  for (const r of filtered) for (const l of r.leakLanes ?? []) lanes.set(l, (lanes.get(l) ?? 0) + 1);
  console.log(`  born-before leaks (filtered calls ${filtered.length}): shown ${filtered.reduce((n, r) => n + r.leaks, 0)}, candidates ${filtered.reduce((n, r) => n + (r.leakCandidates ?? 0), 0)}; by lane ${JSON.stringify(Object.fromEntries([...lanes].sort((x, y) => y[1] - x[1])))}`);
  console.log(`  semantic sources: ${JSON.stringify(Object.fromEntries([...new Set(reps.map((r) => r.semantic))].map((k) => [k, reps.filter((r) => r.semantic === k).length])))}; replay ms per call p50 ${quantile(reps.map((r) => r.ms), 0.5)} p90 ${quantile(reps.map((r) => r.ms), 0.9)}`);

  console.log(`DENOMINATOR: rating items ${data.ratings.length} (in ${new Set(data.ratings.map((x) => `${x.session}:${x.turn}`)).size} rows), joined to the decision that showed the id ${ratingsJoined}; shown on more than one covered turn (not joined) ${ratingsAmbiguous}; observer decision rows excluded ${data.decisions.filter((d) => d.observer).length}; decisions with any rating ${ratedOn.size}`);
  for (const [g, pick] of [["all", (_: Aligned) => true], ["host-started", (a: Aligned) => groupOf(a.seq) === "host"], ["person-typed", (a: Aligned) => groupOf(a.seq) === "person"], ["unattended", (a: Aligned) => groupOf(a.seq) === "unattended"]] as const) {
    for (const t of [0, ...THRESHOLDS]) {
      const turns = aligned.filter((a) => (lenOf.get(a.seq) ?? 0) > t && ratedOn.has(a.seq) && (t === 0 || g === "all" || pick(a)));
      if (t === 0 && g !== "all") continue;
      const byScore = [0, 1, 2, 3].map((sc) => turns.filter((a) => [...ratedOn.get(a.seq)!.values()].includes(sc)).length);
      const ids = turns.flatMap((a) => [...ratedOn.get(a.seq)!.values()]);
      const total = aligned.filter((a) => (lenOf.get(a.seq) ?? 0) > t && (t === 0 || g === "all" || pick(a))).length;
      console.log(`  ${g} aligned turns over ${t} chars: ${total}; with a rated footnote ${turns.length} (turns holding a 0/1/2/3: ${byScore.join("/")}; rated ids 0/1/2/3: ${[0, 1, 2, 3].map((sc) => ids.filter((x) => x === sc).length).join("/")})`);
    }
  }

  // 5. variants
  for (const [g, seqs] of groups) {
    console.log(`VARIANTS ${g} (${seqs.length} long turns; born-before filtered):`);
    for (const v of [...VARIANTS, ...ISOLATING, ...(AS === null ? [] : [AS as Variant])].filter((x) => reps.some((r) => r.variant === x))) {
      let good = 0, zero = 0, goodCand = 0, zeroCand = 0, diffShown = 0, diffCand = 0, sizeShown = 0, sizeCand = 0, goodTotal = 0, zeroTotal = 0, turnsChanged = 0;
      for (const s of seqs) {
        const r = by.get(`${s}:${v}`);
        const b = by.get(`${s}:whole`);
        if (r === undefined || b === undefined) continue;
        for (const [id, sc] of ratedOn.get(s) ?? []) {
          if (sc >= 2) {
            goodTotal += 1;
            if (r.shown.includes(id)) good += 1;
            if (r.candidates.includes(id)) goodCand += 1;
          } else if (sc === 0) {
            zeroTotal += 1;
            if (r.shown.includes(id)) zero += 1;
            if (r.candidates.includes(id)) zeroCand += 1;
          }
        }
        const bs = new Set(b.shown), bc = new Set(b.candidates), rs = new Set(r.shown);
        const d = r.shown.filter((id) => !bs.has(id)).length + b.shown.filter((id) => !rs.has(id)).length;
        diffShown += d;
        if (d > 0) turnsChanged += 1;
        diffCand += r.candidates.filter((id) => !bc.has(id)).length;
        sizeShown += r.shown.length;
        sizeCand += r.candidates.length;
      }
      console.log(`  ${v.padEnd(18)} shown ${sizeShown} (cand ${sizeCand}); rated-2/3: shown ${good}/${goodTotal}, candidates ${goodCand}; rated-0: shown ${zero}/${zeroTotal}, candidates ${zeroCand}; shown ids differing from whole ${diffShown} on ${turnsChanged} turns; candidates not in whole's ${diffCand}`);
    }
  }
  data.close();
}

// ── hand-read (PRIVATE output) ───────────────────────────────────────────────

/** FNV-1a, for the fixed selection rule and the per-turn shuffle. */
function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

function handread(): void {
  const outPath = resolve(arg("out"));
  if (!outPath.startsWith(resolve(homedir(), "counterparts-notes"))) throw new Error("refusing: the hand-read sheet goes under ~/counterparts-notes only");
  const { cp, store } = openCopy();
  const data = readStoreData(storeDir);
  const aligned = new Map(readJsonl<Aligned>(alignedPath).map((a) => [a.seq, a]));
  const reps = readJsonl<ReplayRow>(replayPath);
  const by = new Map(reps.map((r) => [`${r.seq}:${r.variant}`, r]));
  // THE RULE, fixed before looking: long turns ordered by FNV-1a of `${session}:${turn}`, the first 25.
  const picked = [...new Set(reps.map((r) => r.seq))].map((s) => aligned.get(s)!).sort((a, b) => fnv(`${a.session}:${a.turn}`) - fnv(`${b.session}:${b.turn}`)).slice(0, 25);
  const lines: string[] = [
    "# Long-prompt hand-read, 2026-11-28 (PRIVATE)",
    "",
    "Selection rule (fixed before reading): long aligned turns (>2,000 stripped chars) sorted by FNV-1a of `session:turn`, first 25.",
    "Variant labels A-D are shuffled per turn (FNV of `seq:variant`). The key at the bottom names each label and lists what live showed on that turn (kept out of the lists, so they stay blind).",
    "",
  ];
  const key: string[] = [];
  picked.forEach((a, i) => {
    const text = stripBoilerplate(a.text).text;
    const an = analyseCues(store, text);
    const kept = keptTerms(an, "kept");
    const dropped = keptTerms(an, "whole").filter((t) => !kept.includes(t)).slice(0, 10);
    const liveIds = new Set([...a.footnotes, ...a.surfaced]);
    lines.push(`## ${i + 1}. turn ${a.turn} of session ${a.session.slice(0, 8)}, day ${a.day}, ${text.length} chars, ${startedKind(a)}`, "");
    lines.push("First 300:", "", "```", text.slice(0, 300), "```", "", "Last 300:", "", "```", text.slice(-300), "```", "");
    lines.push(`Kept cues (24): ${kept.join(", ")}`, "", `Top dropped cues (10): ${dropped.join(", ")}`, "");
    const order = [...VARIANTS].sort((x, y) => fnv(`${a.seq}:${x}`) - fnv(`${a.seq}:${y}`));
    order.forEach((v, j) => {
      const label = "ABCD"[j] as string;
      const r = by.get(`${a.seq}:${v}`);
      lines.push(`Shown under ${label}:`);
      for (const id of r?.shown ?? []) lines.push(`- ${data.title(id)}`);
      if ((r?.shown.length ?? 0) === 0) lines.push("- (nothing)");
      lines.push("");
    });
    key.push(`${i + 1}: ${order.map((v, j) => `${"ABCD"[j]}=${v}`).join(" ")}; live showed: ${[...liveIds].map((id) => data.title(id)).join(" | ") || "(nothing)"}`);
  });
  lines.push("---", "", "## Key", "", ...key.map((k) => `- ${k}`), "");
  writeFileSync(outPath, lines.join("\n"), { mode: 0o600 });
  console.log(`hand-read: ${picked.length} turns written to the private sheet`);
  data.close();
  cp.close();
}

// ── framing (stage 2): the share of cue slots the host's frame takes ─────────

/** The strippers stage 2 step 1 added for the host's peer frame (`recall/cues.ts`). */
const FRAME_STRIPPERS = new Set(["peer-message-open", "peer-message-close", "handback-preamble", "harness-note", "task-notification"]);
/** The strip as it was before them (the attribute-tolerant reminder is kept: no prompt here carried one). */
function stripWithoutFrames(text: string): string {
  let out = text;
  for (const s of STRIPPERS) {
    if (FRAME_STRIPPERS.has(s.name)) continue;
    out = out.replace(s.pattern, " ");
  }
  return out;
}

/**
 * On the pinned long turns: of the 24 kept cue terms on the text as it was
 * stripped before (frames in), how many are FRAMING-ONLY — the term is not in
 * the text stripped now (frames out, every message body kept), so it came from
 * the frame alone. After the strip that count is 0 by construction; what is
 * measured after is that no frame string survives. Counts only.
 */
function framing(): void {
  const { store } = openCopy();
  const pinned = new Set(readJsonl<ReplayRow>(replayPath).map((r) => r.seq));
  const rows = readJsonl<Aligned>(alignedPath).filter((r) => pinned.has(r.seq));
  let kept = 0, frameOnly = 0, turnsWith = 0, survived = 0;
  const perTurn: number[] = [];
  const termsOf = (t: string): Set<string> => new Set(tokensWithOffsets(t).map((x) => stemTerm(x.tok)));
  for (const r of rows) {
    const before = stripWithoutFrames(r.text);
    const after = stripBoilerplate(r.text).text;
    const afterTerms = termsOf(after);
    const k = keptTerms(analyseCues(store, before), "kept");
    const f = k.filter((t) => !afterTerms.has(t)).length;
    kept += k.length;
    frameOnly += f;
    perTurn.push(f);
    if (f > 0) turnsWith += 1;
    if (/<\/?(?:cross-session-message|agent-message|task-notification)\b|\[Subagent hand-back\]|\[harness: |permission laundering/.test(after)) survived += 1;
  }
  console.log(`FRAMING ${rows.length} pinned long turns: kept cue terms before ${kept}, framing-only ${frameOnly} (${pct(frameOnly, kept)}); turns with any ${turnsWith} (per turn p50 ${quantile(perTurn, 0.5)}, p90 ${quantile(perTurn, 0.9)}); after the strip, turns where a frame string survives ${survived}`);
}

// ── the cue scan (stage 2 step 2) ────────────────────────────────────────────

/** The short sample (rule in `SHORT`'s comment), in sample order. */
function shortSample(pinnedLong: ReadonlySet<number>): Aligned[] {
  return readJsonl<Aligned>(alignedPath)
    .filter((a) => !pinnedLong.has(a.seq) && stripBoilerplate(a.text).text.length <= LONG)
    .sort((a, b) => fnv(`${a.session}:${a.turn}`) - fnv(`${b.session}:${b.turn}`) || a.seq - b.seq)
    .slice(0, SHORT_SAMPLE);
}

/** Ratings joined to the decision that showed the id (the rule in `report`): decision seq -> id -> score. */
function ratedOnOf(data: StoreData): Map<number, Map<string, number>> {
  const bySession = new Map<string, DecisionRow[]>();
  for (const d of data.decisions) if (!d.observer) bySession.set(d.session, [...(bySession.get(d.session) ?? []), d]);
  const out = new Map<number, Map<string, number>>();
  for (const x of data.ratings) {
    const cands = (bySession.get(x.session) ?? []).filter((d) => d.turn > x.since && d.turn <= x.turn && (d.footnotes.includes(x.id) || d.surfaced.includes(x.id)));
    if (cands.length !== 1) continue;
    const d = cands[0] as DecisionRow;
    const m = out.get(d.seq) ?? new Map<string, number>();
    m.set(x.id, x.score);
    out.set(d.seq, m);
  }
  return out;
}

/**
 * `scanreport --as NAME [--against base] [--short]`: NAME's replay beside the
 * comparison run's, on the same turns. Counts only: rated-2/3 and rated-0 shown,
 * turns whose shown set changed, shown ids new against the comparison and rated
 * by nobody on that turn, kept cue terms first seen past char 750 and past the
 * text's half, turns whose kept cues are identical, and the scan's and the
 * call's ms. With --short, the short sample's files.
 */
function scanreport(): void {
  if (AS === null) throw new Error("scanreport needs --as NAME");
  const data = readStoreData(storeDir);
  const ratedOn = ratedOnOf(data);
  const aligned = new Map(readJsonl<Aligned>(alignedPath).map((a) => [a.seq, a]));
  const mine = readJsonl<ReplayRow>(asPath as string);
  const base = new Map(readJsonl<ReplayRow>(join(workDir, `replay-${SHORT ? "short-" : ""}${AGAINST}.jsonl`)).map((r) => [r.seq, r]));
  let good = 0, goodTotal = 0, zero = 0, zeroTotal = 0, goodCand = 0, zeroCand = 0, changed = 0, newUnrated = 0, newShown = 0, shownTotal = 0;
  let keptTotal = 0, past750 = 0, pastHalf = 0, turnsPast750 = 0, keptSame = 0, bothSame = 0, sizeCand = 0;
  let followLong = 0, followLongDiffer = 0, keptCompared = 0;
  const lostGood = new Map<string, number>(), gainedGood = new Map<string, number>();
  const groupKind = (a: Aligned | undefined): string => (a === undefined ? "unknown" : a.startedBy === "unattended" ? "unattended" : startedKind(a).startsWith("typed") ? "person" : "host");
  const scanMs: number[] = [], baseScanMs: number[] = [], callMs: number[] = [], baseCallMs: number[] = [], scanned: number[] = [];
  const long = new Set(readJsonl<ReplayRow>(replayPath).map((r) => r.seq));
  // For the carry hole: the LONG runs of both, whose kept cues a following short turn would carry live.
  const keptLong = (name: string): Map<number, string> => {
    const p = join(workDir, `replay-${name}.jsonl`);
    return existsSync(p) ? new Map(readJsonl<ReplayRow>(p).map((r) => [r.seq, JSON.stringify(r.kept ?? null)])) : new Map();
  };
  const [mineLong, baseLong] = SHORT ? [keptLong(AS), keptLong(AGAINST)] : [new Map<number, string>(), new Map<number, string>()];
  const turnsBySession = new Map<string, Map<number, number>>();
  for (const a of aligned.values()) {
    const m = turnsBySession.get(a.session) ?? new Map<number, number>();
    m.set(a.turn, a.seq);
    turnsBySession.set(a.session, m);
  }
  for (const r of mine) {
    const b = base.get(r.seq);
    if (b === undefined) continue;
    const rated = ratedOn.get(r.seq) ?? new Map<string, number>();
    for (const [id, sc] of rated) {
      if (sc >= 2) {
        goodTotal += 1;
        if (r.shown.includes(id)) good += 1;
        if (r.candidates.includes(id)) goodCand += 1;
      } else if (sc === 0) {
        zeroTotal += 1;
        if (r.shown.includes(id)) zero += 1;
        if (r.candidates.includes(id)) zeroCand += 1;
      }
    }
    const grp = groupKind(aligned.get(r.seq));
    for (const [id, sc] of rated) {
      if (sc < 2) continue;
      const was = b.shown.includes(id), now = r.shown.includes(id);
      if (was && !now) lostGood.set(grp, (lostGood.get(grp) ?? 0) + 1);
      if (!was && now) gainedGood.set(grp, (gainedGood.get(grp) ?? 0) + 1);
    }
    const bs = new Set(b.shown);
    const fresh = r.shown.filter((id) => !bs.has(id));
    const sameShown = fresh.length === 0 && b.shown.every((id) => r.shown.includes(id));
    if (!sameShown) changed += 1;
    newShown += fresh.length;
    newUnrated += fresh.filter((id) => !rated.has(id)).length;
    shownTotal += r.shown.length;
    sizeCand += r.candidates.length;
    const sameKept = r.kept !== undefined && b.kept !== undefined && JSON.stringify(r.kept) === JSON.stringify(b.kept);
    if (r.kept !== undefined && b.kept !== undefined) keptCompared += 1;
    if (sameKept) keptSame += 1;
    if (sameKept && JSON.stringify(r.shown) === JSON.stringify(b.shown) && JSON.stringify(r.candidates) === JSON.stringify(b.candidates)) bothSame += 1;
    const len = r.len;
    let any = false;
    for (const at of r.keptAt ?? []) {
      keptTotal += 1;
      if (at >= 750) {
        past750 += 1;
        any = true;
      }
      if (at >= len / 2) pastHalf += 1;
    }
    if (any) turnsPast750 += 1;
    if (r.scanMs !== undefined) scanMs.push(r.scanMs);
    if (b.scanMs !== undefined) baseScanMs.push(b.scanMs);
    if (r.callMs !== undefined) callMs.push(r.callMs);
    if (b.callMs !== undefined) baseCallMs.push(b.callMs);
    if (r.scanned !== undefined) scanned.push(r.scanned);
    // The carry hole: a short turn whose previous aligned turn in its session was a long one.
    const a = aligned.get(r.seq);
    if (SHORT && a !== undefined) {
      const prev = turnsBySession.get(a.session)?.get(a.turn - 1);
      if (prev !== undefined && long.has(prev)) {
        followLong += 1;
        const m = mineLong.get(prev), o = baseLong.get(prev);
        if (m !== undefined && o !== undefined && m !== "null" && m !== o) followLongDiffer += 1;
      }
    }
  }
  const q = (xs: number[]): string => `p50 ${quantile(xs, 0.5).toFixed(1)} p99 ${quantile(xs, 0.99).toFixed(1)} max ${Math.max(...xs).toFixed(1)}`;
  console.log(`SCAN ${AS} against ${AGAINST}${SHORT ? " (short sample)" : ""}: turns ${mine.length}`);
  console.log(`  shown ${shownTotal} (cand ${sizeCand}); rated-2/3 shown ${good}/${goodTotal} (cand ${goodCand}); rated-0 shown ${zero}/${zeroTotal} (cand ${zeroCand})`);
  console.log(`  rated-2/3 shown lost against ${AGAINST} ${JSON.stringify(Object.fromEntries(lostGood))}, gained ${JSON.stringify(Object.fromEntries(gainedGood))}`);
  console.log(`  turns whose shown set changed ${changed}; shown ids new against ${AGAINST} ${newShown}, of them unrated on that turn ${newUnrated}`);
  console.log(`  kept cue terms ${keptTotal}: first seen at char 750+ ${past750} (on ${turnsPast750} turns), in the second half ${pastHalf}; turns with kept cues identical ${keptSame} of ${keptCompared} with both recorded, kept + candidates + shown identical ${bothSame}`);
  if (scanned.length > 0) console.log(`  words scanned ${q(scanned)}`);
  if (scanMs.length > 0) console.log(`  scan ms ${q(scanMs)}; ${AGAINST} ${baseScanMs.length > 0 ? q(baseScanMs) : "-"}`);
  if (callMs.length > 0) console.log(`  call ms ${q(callMs)}; ${AGAINST} ${baseCallMs.length > 0 ? q(baseCallMs) : "-"}`);
  if (SHORT) console.log(`  short turns whose previous aligned turn was long: ${followLong} (of them, the long turn's kept cues differ between the runs on ${followLongDiffer}: live, those short turns would carry other words; not replayed)`);
  data.close();
}

if (command === "join") join_();
else if (command === "scanreport") scanreport();
else if (command === "framing") framing();
else if (command === "describe") describe();
else if (command === "replay") replay();
else if (command === "report") report();
else if (command === "handread") handread();
else console.log("commands: join | describe | replay | report | scanreport | framing | handread (see the header)");
