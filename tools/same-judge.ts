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
 * Any failure (spawn, timeout, parse, count mismatch) caches nothing, and a
 * judgeable pair without its samples stays apart (`applyJudges`).
 *
 * Two samples: a merge (or newer) needs two independent calls that both say
 * so with high confidence. Sample 2 is asked only where sample 1 said
 * merge/high or newer/high, in a separate call, with the two notes swapped
 * (A is B) and the batch in another order.
 *
 * Timeout: the call runs in its own process group; when the timer fires the
 * whole group gets SIGKILL and the call counts as failed at once, without
 * waiting for its pipes to close (a child holding stdout once hung a
 * synchronous spawn for ~20 minutes past its timeout).
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Particulars, SameJudgeOpinion, SameMemory } from "../src/core/sleep/same.js";

/** Bump on any edit to the prompt or the parsing: old cache rows stop matching. */
export const PROMPT_VERSION = "same-judge-v5";
const MODEL = "haiku";
const BATCH = 4;
const TEXT_CAP = 1500;
/** Per call. SAME_JUDGE_TIMEOUT_MS overrides (tests). */
const TIMEOUT_MS = Number(process.env["SAME_JUDGE_TIMEOUT_MS"] ?? 180_000);
/** The CLI to run, read at each call. SAME_JUDGE_BIN overrides (tests use a fake script; none calls the real model). */
function bin(): string {
  return process.env["SAME_JUDGE_BIN"] ?? "claude";
}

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
  /** Which sample this ask is for (1, or 2 after a merge/high or newer/high). */
  readonly sample?: number;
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
  /** 1 or 2: which independent sample this is. */
  sample: number;
  at: string;
}

function pairKey(a: string, b: string, sample: number): string {
  const [x, y] = a < b ? [a, b] : [b, a];
  return `${x}|${y}|${PROMPT_VERSION}|s${sample}`;
}

export class JudgeCache {
  private readonly rows = new Map<string, CacheRow>();
  /** Calls made and spend this run (cached rows cost nothing now). */
  calls = 0;
  failures = 0;
  retries = 0;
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

  /** One sample's opinion, or null when that sample was never taken. */
  sample(a: string, b: string, sample: number): SameJudgeOpinion | null {
    const r = this.rows.get(pairKey(a, b, sample));
    if (r === undefined) return null;
    return { verdict: r.verdict, confidence: r.confidence, keep: r.keep, decidedBy: r.decided_by };
  }

  /** Every sample taken for the pair, in sample order (empty when none). */
  get(a: string, b: string): SameJudgeOpinion[] {
    const out: SameJudgeOpinion[] = [];
    for (let i = 1; i <= 2; i++) {
      const o = this.sample(a, b, i);
      if (o === null) break;
      out.push(o);
    }
    return out;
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
    for (const r of all) verdicts[`s${r.sample}:${r.verdict}/${r.confidence}`] = (verdicts[`s${r.sample}:${r.verdict}/${r.confidence}`] ?? 0) + 1;
    // Sample agreement: of the pairs with both samples, how many differ in verdict/confidence.
    let both = 0;
    let differ = 0;
    for (const r of all) {
      if (r.sample !== 2) continue;
      const one = this.rows.get(pairKey(r.a, r.b, 1));
      if (one === undefined) continue;
      both += 1;
      if (one.verdict !== r.verdict || one.confidence !== r.confidence) differ += 1;
    }
    const pairsJudged = all.filter((r) => r.sample === 1).length;
    console.error(
      `judge: ${pairs} pairs in, ${this.judgedNow} judged now in ${this.calls} calls (${this.failures} failed calls, ${this.retries} split retries), ` +
        `${all.length} cached opinions ${JSON.stringify(verdicts)}; this run ` +
        `in/out/cache-read/cache-create tokens ${this.spend.input}/${this.spend.output}/${this.spend.cacheRead}/${this.spend.cacheCreation}, ` +
        `$${this.spend.cost.toFixed(4)}; per cached pair: in ${Math.round(sum((r) => r.input_tokens) / n)}, ` +
        `out ${Math.round(sum((r) => r.output_tokens) / n)}, cache-read ${Math.round(sum((r) => r.cache_read_tokens) / n)}, ` +
        `cache-create ${Math.round(sum((r) => r.cache_creation_tokens) / n)} tokens, $${(cost / n).toFixed(5)} ` +
        `(~$${((cost / n) * 1000).toFixed(2)} per 1000 samples); per judged pair (both samples) ` +
        `$${(cost / Math.max(1, pairsJudged)).toFixed(5)} (~$${((cost / Math.max(1, pairsJudged)) * 1000).toFixed(2)} per 1000 pairs); ` +
        `second samples ${both}, of which ${differ} disagreed with the first`,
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
- merge: a UNION. Both notes record the SAME single event, decision or fact, usually the same moment told by two sessions in different words, and each note may add details OF that one event: its time, place, numbers, ids, files or links; its cause; who did it, reported, relayed or was told; what it means or the lesson drawn; the next step it leads to. Every particular both name agrees (who, when, how many, which, where, yes/no, who said it).
- newer: the same thing at a later state. A status moved (asked then answered, not done then done, scheduled then happened, waiting then replied), or a value or headline wording was replaced minutes later. The earlier note is now stale.
- apart: anything else. A BUNDLE: either note also carries a SEPARATE item, one that would be a note of its own even if the shared event had never happened (another decision, ask, finding about something else, event or topic), is apart even when they share that event exactly. Context that rides along with a relay is NOT a separate item: who was told or relayed it, what the writer did next about this same event, what else was running at that moment, a caveat, the lesson or what it means, a status line of the same work. A separate item is something new that someone would look up on its own: another decision, another ask, another finding, another event. Two similar but separate events (two letters from one sender, another letter, two sessions each closing, two runs or weeks of one report, two days). A measurement vs a decision made from it. An owner's statement vs an agent's guess or reading. Different people, pets, times, numbers, amounts or places. A general rule vs one instance of it.

Invented examples (not from this store):
- A "Release 2.1.0 published to npm 03-04 14:10; smoke install passed." / B "03-04 ~14:10: 2.1.0 is out on npm (PR #88). Relayed to the owner; the docs builder is still running beside it." -> merge, same-event (the relay, the PR and what else was running are context of the one release).
- A "Owner said yes at 16:15 to the kitchen quote." / B "Owner 16:15: yes to the kitchen quote. He also wants the gutters cleaned before the snow and a second plumber's bid." -> apart, bundle (B carries a new ask of its own).
- A "Trial 3 scored 41 of 50 at low heat; lesson: the timer drifts." / B "Trial 3 at low heat: 41/50, the timer drift again. Wrote it up for the owner and queued trial 4 for tonight." -> merge, same-fact-union (queuing the next trial is the writer's next step on the same work).
- A "Dentist moved the cleaning to 03-12." / B "Dentist cleaning is now 03-12; separately the eye exam was booked for 03-20." -> apart, bundle (a second booking).
- A "PR #90 waiting on review." (written 10:00) / B "PR #90 merged at 11:20." (written 11:30) -> newer, status-moved, keep B.

When unsure, answer apart. Answer merge or newer only with high confidence; otherwise give confidence low.

decided_by must be exactly one of: ${JUDGE_KINDS.join(", ")}. "same-event" or "same-fact-union" only for merge; "status-moved" or "wording-replaced" only for newer.
keep: for merge the fuller note; for newer the note that holds the current state, which may be the earlier-written one when the later note relays a stale state ("A" or "B"); for apart null.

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

export interface CliResult {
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
    // A separate item on either side is a bundle, whatever verdict came with it.
    const sep = x["separate_item"];
    if (sep === "A" || sep === "B") out.push({ verdict: "apart", confidence: c, keep: null, decidedBy: "bundle" });
    else out.push({ verdict: v, confidence: c, keep: k, decidedBy: d });
  }
  return out;
}

/**
 * Run the CLI once with the prompt on stdin. Resolves null on any failure.
 * The child leads its own process group; on timeout the group is SIGKILLed
 * and the promise resolves at once (it does not wait for pipes to close).
 */
export function callModel(prompt: string, timeoutMs: number = TIMEOUT_MS): Promise<CliResult | null> {
  const cwd = mkdtempSync(join(tmpdir(), "same-judge-"));
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: CliResult | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
      resolve(r);
    };
    const cli = bin();
    const child = spawn(
      cli,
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
      { cwd, detached: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    const killGroup = (): void => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }
      }
    };
    const timer = setTimeout(() => {
      console.error(`judge: call passed ${timeoutMs} ms; killed its process group`);
      killGroup();
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
      finish(null);
    }, timeoutMs);
    let out = "";
    let err = "";
    child.stdout?.setEncoding("utf8").on("data", (d: string) => {
      out += d;
    });
    child.stderr?.setEncoding("utf8").on("data", (d: string) => {
      err += d;
    });
    child.on("error", (e) => {
      console.error(`judge: call failed: ${String(e).slice(0, 200)}`);
      finish(null);
    });
    child.on("exit", (code) => {
      if (done) return;
      // Give the pipes a moment to drain, then read what came; never wait on them for long.
      setTimeout(() => {
        if (code !== 0) {
          console.error(`judge: ${cli} exited ${code ?? "on a signal"}: ${err.slice(0, 300)}`);
          killGroup();
          finish(null);
          return;
        }
        try {
          finish(JSON.parse(out) as CliResult);
        } catch {
          console.error("judge: unreadable CLI output");
          finish(null);
        }
      }, 200);
    });
    child.stdin?.on("error", () => {
      // the child may exit before reading everything
    });
    child.stdin?.end(prompt);
  });
}

/** A deterministic shuffle (sample 2 batches pairs in another order). */
function shuffled<T>(xs: readonly T[], seed: number): T[] {
  const out = [...xs];
  let s = seed >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Ask the model about every pair, a batch per call, one call at a time; cache
 * what parses as the given sample. Sample 2 swaps the two notes and reorders
 * the batches, so it is an independent draw, not a repeat of the same prompt.
 */
export async function runJudge(asks: readonly JudgeAsk[], cache: JudgeCache, sample = 1): Promise<void> {
  const order = sample === 1 ? [...asks] : shuffled(asks, 20261219 + sample);
  for (let i = 0; i < order.length; i += BATCH) {
    const batch = order.slice(i, i + BATCH);
    const ok = await judgeBatch(batch, cache, sample);
    // A failed call (timeout, unreadable answer) is tried once more, split in halves.
    if (!ok && batch.length > 1) {
      const half = Math.ceil(batch.length / 2);
      cache.retries += 1;
      await judgeBatch(batch.slice(0, half), cache, sample);
      await judgeBatch(batch.slice(half), cache, sample);
    }
    console.error(`judge: sample ${sample} batch ${i / BATCH + 1}/${Math.ceil(order.length / BATCH)} ${ok ? "ok" : "failed (retried split)"}`);
  }
}

/** One call for one batch; true when every pair in it got a cached opinion. */
async function judgeBatch(batch: readonly JudgeAsk[], cache: JudgeCache, sample: number): Promise<boolean> {
  const swap = sample % 2 === 0;
  {
    const shown = swap ? batch.map((q) => ({ ...q, a: q.b, b: q.a, pa: q.pb, pb: q.pa })) : batch;
    const res = await callModel(buildPrompt(shown));
    if (res === null || res.is_error === true || typeof res.result !== "string") {
      cache.failures += 1;
      return false;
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
      return false;
    }
    const share = (x: number): number => x / batch.length;
    shown.forEach((q, j) => {
      const p = parsed[j]!;
      const keep = p.keep === "A" ? q.a.id : p.keep === "B" ? q.b.id : null;
      cache.put({
        key: pairKey(q.a.id, q.b.id, sample),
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
        sample,
        at: new Date().toISOString(),
      });
    });
    return true;
  }
}
