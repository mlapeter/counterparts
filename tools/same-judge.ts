/**
 * same-judge — the model judge for the SAME checker's borderline pairs
 * (offline gauntlet tool, used by `tools/same-eval.ts --judge haiku`).
 *
 * Arithmetic decides first: a pair reaches the judge only when no hard
 * particular (number, time, day, place, person, version, run, yes/no, source)
 * decided it. The judge's opinion is folded in by `applyJudge` in
 * `src/core/sleep/same.ts`; a merge needs its high confidence.
 *
 * The model runs through the Claude Code CLI, one process at a time, from an
 * empty temp dir, with project/local settings only and no MCP servers (so no
 * user hooks or memory server run), several pairs per call. The cache stores,
 * per pair: the verdict, confidence, keep side, a deciding KIND from a fixed
 * list, tokens and cost. Never memory text: the model's words are not kept.
 * Any failure (spawn, timeout, parse, count mismatch) caches nothing and
 * leaves the arithmetic verdict standing.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Particulars, SameJudgeOpinion, SameMemory } from "../src/core/sleep/same.js";

/** Bump on any edit to the prompt or the parsing: old cache rows stop matching. */
export const PROMPT_VERSION = "same-judge-v1";
const MODEL = "haiku";
const BATCH = 6;
const TEXT_CAP = 1500;
const TIMEOUT_MS = 180_000;

/** The deciding kinds the judge may name; anything else is stored as "other". */
export const JUDGE_KINDS = [
  "same-event",
  "same-fact-union",
  "status-moved",
  "wording-replaced",
  "which-instance",
  "bundle",
  "different-topic",
  "different-particular",
  "different-source",
  "unsure",
] as const;

export interface JudgeAsk {
  readonly a: SameMemory;
  readonly b: SameMemory;
  readonly pa: Particulars;
  readonly pb: Particulars;
  readonly cos: number | null;
  /** The arithmetic's own verdict reason (a rule name). */
  readonly arithmetic: string;
}

interface CacheRow {
  key: string;
  a: string;
  b: string;
  prompt: string;
  model: string;
  verdict: "merge" | "newer" | "apart";
  confidence: "high" | "low";
  keep: string | null;
  decided_by: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  cost_usd: number;
  batch: number;
  at: string;
}

function pairKey(a: string, b: string): string {
  const [x, y] = a < b ? [a, b] : [b, a];
  return `${x}|${y}|${PROMPT_VERSION}`;
}

export class JudgeCache {
  private readonly rows = new Map<string, CacheRow>();
  /** Calls made and spend this run (cached rows cost nothing now). */
  calls = 0;
  failures = 0;
  judgedNow = 0;
  private spend = { input: 0, output: 0, cacheRead: 0, cacheCreation: 0, cost: 0 };

  readonly path: string | null;

  constructor(path: string | null) {
    this.path = path;
    if (path !== null && existsSync(path)) {
      for (const line of readFileSync(path, "utf8").split("\n")) {
        if (line.trim().length === 0) continue;
        try {
          const r = JSON.parse(line) as CacheRow;
          if (r.prompt === PROMPT_VERSION) this.rows.set(r.key, r);
        } catch {
          // a torn line: ignore it
        }
      }
    }
  }

  get(a: string, b: string): SameJudgeOpinion | null {
    const r = this.rows.get(pairKey(a, b));
    if (r === undefined) return null;
    return { verdict: r.verdict, confidence: r.confidence, keep: r.keep, decidedBy: r.decided_by };
  }

  put(r: CacheRow): void {
    this.rows.set(r.key, r);
    this.judgedNow += 1;
    if (this.path !== null) appendFileSync(this.path, `${JSON.stringify(r)}\n`);
  }

  addSpend(input: number, output: number, cacheRead: number, cacheCreation: number, cost: number): void {
    this.calls += 1;
    this.spend.input += input;
    this.spend.output += output;
    this.spend.cacheRead += cacheRead;
    this.spend.cacheCreation += cacheCreation;
    this.spend.cost += cost;
  }

  /** Spend over every cached row (this run and earlier ones). */
  report(pairs: number): void {
    const all = [...this.rows.values()];
    const sum = (f: (r: CacheRow) => number): number => all.reduce((n, r) => n + f(r), 0);
    const n = Math.max(1, all.length);
    const cost = sum((r) => r.cost_usd);
    const verdicts: Record<string, number> = {};
    for (const r of all) verdicts[`${r.verdict}/${r.confidence}`] = (verdicts[`${r.verdict}/${r.confidence}`] ?? 0) + 1;
    console.error(
      `judge: ${pairs} pairs in, ${this.judgedNow} judged now in ${this.calls} calls (${this.failures} failed calls), ` +
        `${all.length} cached opinions ${JSON.stringify(verdicts)}; this run ` +
        `in/out/cache-read/cache-create tokens ${this.spend.input}/${this.spend.output}/${this.spend.cacheRead}/${this.spend.cacheCreation}, ` +
        `$${this.spend.cost.toFixed(4)}; per cached pair: in ${Math.round(sum((r) => r.input_tokens) / n)}, ` +
        `out ${Math.round(sum((r) => r.output_tokens) / n)}, cache-read ${Math.round(sum((r) => r.cache_read_tokens) / n)}, ` +
        `cache-create ${Math.round(sum((r) => r.cache_creation_tokens) / n)} tokens, $${(cost / n).toFixed(5)} ` +
        `(~$${((cost / n) * 1000).toFixed(2)} per 1000 pairs)`,
    );
  }
}

function iso(ms: number | null): string {
  return ms === null ? "unknown" : new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

function particularLine(p: Particulars): string {
  const parts: string[] = [];
  const add = (name: string, xs: Iterable<string>): void => {
    const v = [...xs];
    if (v.length > 0) parts.push(`${name} ${v.slice(0, 8).join(", ")}`);
  };
  add("days", p.days);
  add("weekdays", p.weekdays);
  add("times", p.times);
  add("years", p.years);
  add("versions", p.versions);
  add("numbered items", [...p.refs].map((r) => `#${r}`));
  add("commits", p.shas);
  add("runs", p.runs);
  add("counts", [...p.quantities].flatMap(([u, vs]) => [...vs].map((v) => `${v} ${u}`)));
  add("fractions", p.fractions);
  add("money", [...p.money].map((m) => `$${m}`));
  add("percents", [...p.percents].map((x) => `${x}%`));
  add("places", p.places);
  add("people words", [...p.kin, ...p.roles]);
  add("negated", p.negated);
  if (p.done) parts.push("done-words");
  if (p.open) parts.push("open-words");
  if (p.hedged) parts.push("hedged");
  return parts.length > 0 ? parts.join("; ") : "none";
}

function side(label: string, m: SameMemory, p: Particulars): string {
  const body = m.body.length > TEXT_CAP ? `${m.body.slice(0, TEXT_CAP)} [...]` : m.body;
  return [
    `${label} (written ${iso(m.createdAt)} UTC; session ${(m.session ?? "unknown").slice(0, 8)}; folder ${m.folder ?? "unknown"}; said_by ${m.saidBy ?? "unknown"}; kind ${m.kind}${m.eventDay !== null ? `; event day ${m.eventDay.slice(0, 10)}` : ""})`,
    `title: ${m.title ?? "(none)"}`,
    `text: ${body}`,
    `particulars: ${particularLine(p)}`,
  ].join("\n");
}

export function buildPrompt(asks: readonly JudgeAsk[]): string {
  const head = `You judge pairs of notes from one person's AI memory store. Several AI sessions ("seats") write notes at once, so one event is often written two or more times in different words. Decide for each numbered pair whether the two notes record the same thing.

Verdicts:
- merge: both notes record the SAME single event or fact, usually the same moment told by two sessions in different words. Every particular both name agrees (who, when, how many, which, where, yes/no, who said it). A union, where each note adds a detail the other lacks about that same event, is a merge.
- newer: the same thing at a later state. A status moved (asked then answered, not done then done, planned then done, waiting then replied), or a value or headline wording was replaced minutes later. The earlier note is now stale.
- apart: anything else. Two similar but separate events (two letters from one sender, two sessions each closing, two runs or weeks of one report, two days). A bundle: one note carries a second topic of its own that the other does not mention, even when they share one topic. A measurement vs a decision made from it. An owner's statement vs an agent's guess. Different people, times, numbers or places. A general rule vs one instance of it.

When unsure, answer apart. Answer merge or newer only with high confidence; otherwise give confidence low.

decided_by must be exactly one of: ${JUDGE_KINDS.join(", ")}.
keep: for merge the fuller note, for newer the later note ("A" or "B"); for apart null.

Answer with ONLY a JSON array, one object per pair, in order, nothing else:
[{"pair":1,"verdict":"merge|newer|apart","confidence":"high|low","keep":"A|B|null","decided_by":"..."}]
`;
  const body = asks
    .map((q, i) => {
      const cos = q.cos === null ? "unknown" : q.cos.toFixed(2);
      return `=== Pair ${i + 1} (meaning similarity ${cos})\n${side("A", q.a, q.pa)}\n\n${side("B", q.b, q.pb)}`;
    })
    .join("\n\n");
  return `${head}\n${body}\n`;
}

interface CliResult {
  result?: string;
  is_error?: boolean;
  total_cost_usd?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
}

interface Parsed {
  verdict: "merge" | "newer" | "apart";
  confidence: "high" | "low";
  keep: "A" | "B" | null;
  decidedBy: string;
}

export function parseAnswer(text: string, n: number): Parsed[] | null {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  let arr: unknown;
  try {
    arr = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(arr) || arr.length !== n) return null;
  const out: Parsed[] = [];
  for (let i = 0; i < n; i++) {
    const x = arr[i] as Record<string, unknown>;
    if (typeof x !== "object" || x === null) return null;
    if (x["pair"] !== undefined && Number(x["pair"]) !== i + 1) return null;
    const v = x["verdict"];
    if (v !== "merge" && v !== "newer" && v !== "apart") return null;
    const c = x["confidence"] === "high" ? "high" : "low";
    const k = x["keep"] === "A" || x["keep"] === "B" ? x["keep"] : null;
    const d = typeof x["decided_by"] === "string" && (JUDGE_KINDS as readonly string[]).includes(x["decided_by"]) ? x["decided_by"] : "other";
    out.push({ verdict: v, confidence: c, keep: k, decidedBy: d });
  }
  return out;
}

function callModel(prompt: string): CliResult | null {
  const cwd = mkdtempSync(join(tmpdir(), "same-judge-"));
  try {
    const r = spawnSync(
      "claude",
      [
        "-p",
        "--model",
        MODEL,
        "--setting-sources",
        "project,local",
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
        "--tools",
        "",
        "--output-format",
        "json",
        "--no-session-persistence",
      ],
      { cwd, input: prompt, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );
    if (r.status !== 0 || typeof r.stdout !== "string") {
      console.error(`judge: claude exited ${r.status ?? "on a signal"}: ${(r.stderr ?? "").slice(0, 300)}`);
      return null;
    }
    return JSON.parse(r.stdout) as CliResult;
  } catch (e) {
    console.error(`judge: call failed: ${String(e).slice(0, 200)}`);
    return null;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

/** Ask the model about every pair, a batch per call, one call at a time; cache what parses. */
export function runJudge(asks: readonly JudgeAsk[], cache: JudgeCache): void {
  for (let i = 0; i < asks.length; i += BATCH) {
    const batch = asks.slice(i, i + BATCH);
    const res = callModel(buildPrompt(batch));
    if (res === null || res.is_error === true || typeof res.result !== "string") {
      cache.failures += 1;
      continue;
    }
    const u = res.usage ?? {};
    const inTok = u.input_tokens ?? 0;
    const outTok = u.output_tokens ?? 0;
    const cr = u.cache_read_input_tokens ?? 0;
    const cc = u.cache_creation_input_tokens ?? 0;
    const cost = res.total_cost_usd ?? 0;
    cache.addSpend(inTok, outTok, cr, cc, cost);
    const parsed = parseAnswer(res.result, batch.length);
    if (parsed === null) {
      cache.failures += 1;
      continue;
    }
    const share = (x: number): number => x / batch.length;
    batch.forEach((q, j) => {
      const p = parsed[j]!;
      const keep = p.keep === "A" ? q.a.id : p.keep === "B" ? q.b.id : null;
      cache.put({
        key: pairKey(q.a.id, q.b.id),
        a: q.a.id,
        b: q.b.id,
        prompt: PROMPT_VERSION,
        model: MODEL,
        verdict: p.verdict,
        confidence: p.confidence,
        keep,
        decided_by: p.decidedBy,
        input_tokens: share(inTok),
        output_tokens: share(outTok),
        cache_read_tokens: share(cr),
        cache_creation_tokens: share(cc),
        cost_usd: share(cost),
        batch: batch.length,
        at: new Date().toISOString(),
      });
    });
    console.error(`judge: batch ${i / BATCH + 1}/${Math.ceil(asks.length / BATCH)} ok ($${cost.toFixed(4)})`);
  }
}
