#!/usr/bin/env bun
/**
 * same-eval — run the SAME checker (`src/core/sleep/same.ts`) over a store
 * copy, read-only. Offline gauntlet tool; nothing here writes a store.
 *
 *   bun tools/same-eval.ts --store-dir <dir> --pairs <ids.jsonl> --out <preds.jsonl>
 *   bun tools/same-eval.ts --store-dir <dir> --all [--since YYYY-MM-DD] --out <verdicts.jsonl>
 *   either mode: [--judge off|haiku] [--judge-cache <cache.jsonl>] [--judge-limit N]
 *
 * --judge haiku asks a small model about the pairs arithmetic left judgeable
 * (no hard particular decided them) and the candidate source nominated. It
 * runs `claude -p --model haiku` one process at a time from an empty temp dir,
 * several pairs per call. The cache keeps verdict, a deciding KIND, tokens and
 * cost per pair, keyed by the pair ids and the prompt version; never text.
 *
 * <dir> holds counterparts.sqlite (+ cache.sqlite for neighbours/vectors).
 * Opened with bun:sqlite `{ readonly: true }`, never through the repo's store
 * opener (which may migrate). Output rows carry ids, verdicts and the short
 * deciding rule only, never memory text.
 */
import { Database } from "bun:sqlite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { JudgeCache, runJudge, type JudgeAsk } from "./same-judge.js";
import {
  SAME_TUNABLES,
  compareParticulars,
  extractParticulars,
  notACandidate,
  sameVerdict,
  type Particulars,
  type SameMemory,
} from "../src/core/sleep/same.js";

/** Neighbour cosine floor for nomination. */
const NEIGHBOUR_FLOOR = 0.7;
/** A shared token held by more rows than this is boilerplate, not an anchor. */
const ANCHOR_GROUP_CAP = 25;

interface Args {
  storeDir: string;
  pairs: string | null;
  all: boolean;
  since: string | null;
  out: string;
  judge: "off" | "haiku";
  judgeCache: string | null;
  judgeLimit: number | null;
}

function parseArgs(argv: string[]): Args {
  const get = (k: string): string | null => {
    const i = argv.indexOf(k);
    return i >= 0 ? (argv[i + 1] ?? null) : null;
  };
  const storeDir = get("--store-dir");
  const out = get("--out");
  if (storeDir === null || out === null) {
    console.error("usage: same-eval --store-dir <dir> (--pairs <ids.jsonl> | --all [--since YYYY-MM-DD]) --out <file>");
    process.exit(2);
  }
  const judge = get("--judge") ?? "off";
  if (judge !== "off" && judge !== "haiku") {
    console.error("--judge takes off or haiku");
    process.exit(2);
  }
  const limit = get("--judge-limit");
  return {
    storeDir,
    out,
    pairs: get("--pairs"),
    all: argv.includes("--all"),
    since: get("--since"),
    judge,
    judgeCache: get("--judge-cache"),
    judgeLimit: limit === null ? null : Number(limit),
  };
}

interface Row {
  id: string;
  type: string;
  kind: string;
  source: string | null;
  title: string | null;
  body: string;
  said_by: string | null;
  origin_scope: string | null;
  origin_session: string | null;
  created_at: number | null;
  happened_on: string | null;
  event_date: string | null;
  occurred_on: string | null;
  meta: string;
  archived: number;
  superseded_by: string | null;
}

class StoreReader {
  readonly db: Database;
  readonly cache: Database | null;
  private readonly mem = new Map<string, SameMemory | null>();
  private readonly parts = new Map<string, Particulars>();
  private readonly metaCache = new Map<string, Record<string, unknown>>();
  private readonly rowCache = new Map<string, Row | null>();
  private readonly qRow;
  private readonly qPeople;
  private readonly qNb;
  private readonly qVec;

  constructor(dir: string) {
    this.db = new Database(join(dir, "counterparts.sqlite"), { readonly: true });
    const cachePath = join(dir, "cache.sqlite");
    this.cache = existsSync(cachePath) ? new Database(cachePath, { readonly: true }) : null;
    this.qRow = this.db.query<Row, [string]>(
      `select id,type,kind,source,title,body,said_by,origin_scope,origin_session,created_at,happened_on,event_date,
              occurred_on,meta,archived,superseded_by from memories where id=?`,
    );
    this.qPeople = this.db.query<{ subject_id: string }, [string]>(
      `select s.subject_id from memory_subjects s join memories p on p.id=s.subject_id
        where s.memory_id=? and p.subject_kind='person'`,
    );
    this.qNb = this.cache?.query<{ cosine: number }, [string, string, string, string]>(
      `select cosine from neighbours where (memory_id=? and neighbour_id=?) or (memory_id=? and neighbour_id=?) limit 1`,
    );
    this.qVec = this.cache?.query<{ dim: number; vec: Uint8Array }, [string]>(`select dim, vec from embeddings where memory_id=?`);
  }

  row(id: string): Row | null {
    let r = this.rowCache.get(id);
    if (r === undefined) {
      r = this.qRow.get(id) ?? null;
      this.rowCache.set(id, r);
    }
    return r;
  }

  meta(id: string): Record<string, unknown> {
    let m = this.metaCache.get(id);
    if (m === undefined) {
      const r = this.row(id);
      try {
        m = r === null ? {} : (JSON.parse(r.meta) as Record<string, unknown>);
      } catch {
        m = {};
      }
      this.metaCache.set(id, m);
    }
    return m;
  }

  memory(id: string): SameMemory | null {
    const hit = this.mem.get(id);
    if (hit !== undefined) return hit;
    const r = this.row(id);
    if (r === null) {
      this.mem.set(id, null);
      return null;
    }
    const meta = this.meta(id);
    const m: SameMemory = {
      id: r.id,
      type: r.type,
      kind: r.kind,
      source: r.source,
      title: r.title,
      body: r.body,
      saidBy: r.said_by,
      folder: r.origin_scope,
      session: r.origin_session,
      createdAt: r.created_at,
      eventDay: r.happened_on ?? r.event_date ?? r.occurred_on ?? null,
      people: this.qPeople.all(id).map((x) => x.subject_id),
      updates: typeof meta["updates"] === "string" ? (meta["updates"] as string) : null,
      experience: "chapter" in meta || "chapterSummary" in meta || "reflection" in meta || "dreamed" in meta,
    };
    this.mem.set(id, m);
    return m;
  }

  particulars(m: SameMemory): Particulars {
    let p = this.parts.get(m.id);
    if (p === undefined) {
      p = extractParticulars(m.title !== null && m.title.length > 0 ? `${m.title}\n${m.body}` : m.body);
      this.parts.set(m.id, p);
    }
    return p;
  }

  cosine(a: string, b: string): number | null {
    const nb = this.qNb?.get(a, b, b, a);
    if (nb) return nb.cosine;
    const va = this.vector(a);
    const vb = this.vector(b);
    if (va === null || vb === null || va.length !== vb.length) return null;
    let dot = 0;
    let na = 0;
    let nbb = 0;
    for (let i = 0; i < va.length; i++) {
      const x = va[i] ?? 0;
      const y = vb[i] ?? 0;
      dot += x * y;
      na += x * x;
      nbb += y * y;
    }
    return na === 0 || nbb === 0 ? null : dot / Math.sqrt(na * nbb);
  }

  private vector(id: string): Float32Array | null {
    const r = this.qVec?.get(id);
    if (!r) return null;
    const bytes = new Uint8Array(r.vec);
    return new Float32Array(bytes.buffer, bytes.byteOffset, r.dim);
  }

  isNeighbour(a: string, b: string): boolean {
    const nb = this.qNb?.get(a, b, b, a);
    return nb !== undefined && nb !== null && nb.cosine >= NEIGHBOUR_FLOOR;
  }

  /** How the store already links the pair, or null. */
  linkedBy(a: string, b: string): string | null {
    const ra = this.row(a);
    const rb = this.row(b);
    if (ra === null || rb === null) return null;
    if (ra.superseded_by === b || rb.superseded_by === a) return "superseded";
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const m = this.meta(x);
      if (m["updates"] === y) return "updates";
      for (const k of ["mergedFrom", "sources", "cites", "groundedIn"]) {
        const v = m[k];
        if (Array.isArray(v) && v.includes(y)) return k;
      }
    }
    const ctr = this.db
      .query<{ n: number }, [string, string, string, string]>(
        `select count(*) n from contradictions where (a=? and b=?) or (a=? and b=?)`,
      )
      .get(a, b, b, a);
    if (ctr && ctr.n > 0) return "contradiction";
    const dc = this.db
      .query<{ action: string }, [string, string, string, string]>(
        `select action from dream_changes where undone=0 and ((ref=? and ref2=?) or (ref=? and ref2=?)) limit 1`,
      )
      .get(a, b, b, a);
    if (dc) return `dream-${dc.action}`;
    const dm = this.db
      .query<{ ref: string | null; detail: string }, [string, string]>(
        `select ref, detail from dream_changes where undone=0 and action = 'merge' and detail like ? and detail like ?`,
      )
      .get(`%${a}%`, `%${b}%`);
    if (dm) return "dream-merge";
    const dr = this.db
      .query<{ n: number }, [string, string, string, string]>(
        `select count(*) n from derivations where (child=? and parent=?) or (child=? and parent=?)`,
      )
      .get(a, b, b, a);
    if (dr && dr.n > 0) return "derivation";
    return null;
  }
}

const STRONG_KEYS = ["shas", "storeIds", "refs", "versions", "paths", "runs"] as const;

function anchorTokens(p: Particulars): string[] {
  const out: string[] = [];
  for (const k of STRONG_KEYS) for (const v of p[k]) out.push(`${k}:${v}`);
  return out;
}

function sharesAnchor(pa: Particulars, pb: Particulars): boolean {
  const ta = new Set(anchorTokens(pa));
  return anchorTokens(pb).some((t) => ta.has(t));
}

interface OutRow {
  a: string;
  b: string;
  verdict: string;
  keep: string | null;
  carry: string | null;
  decided_by: string;
  nominated: boolean;
  cos: number | null;
}

function evaluate(s: StoreReader, a: string, b: string, nominated: boolean | null, judges: JudgeCache | null): Evaluated {
  const ma = s.memory(a);
  const mb = s.memory(b);
  if (ma === null || mb === null) {
    return { row: { a, b, verdict: "skip", keep: null, carry: null, decided_by: "missing-row", nominated: false, cos: null }, ask: null };
  }
  const cos = s.cosine(a, b);
  const pa = s.particulars(ma);
  const pb = s.particulars(mb);
  const linkedBy = s.linkedBy(a, b);
  const gap =
    ma.createdAt !== null && mb.createdAt !== null ? Math.abs(ma.createdAt - mb.createdAt) : Number.POSITIVE_INFINITY;
  const nom =
    nominated ?? (s.isNeighbour(a, b) || (gap <= SAME_TUNABLES.MERGE_WINDOW_MS && sharesAnchor(pa, pb)));
  const opinions = judges?.get(a, b) ?? [];
  const v = sameVerdict({ a: ma, b: mb, cosine: cos, linkedBy, judge: nom ? opinions : null }, pa, pb);
  // A judgeable, nominated pair: ask for sample 1 when it has none, and for
  // sample 2 when sample 1 said merge/high or newer/high (only then can it count).
  const s1 = opinions[0];
  const wantSample =
    judges === null || !nom || v.judgeable !== true
      ? 0
      : s1 === undefined
        ? 1
        : opinions.length < 2 && s1.confidence === "high" && s1.verdict !== "apart"
          ? 2
          : 0;
  const ask: JudgeAsk | null = wantSample > 0 ? { a: ma, b: mb, pa, pb, cos, arithmetic: v.decidedBy, sample: wantSample } : null;
  const dbg = DEBUG
    ? (() => {
        const c = compareParticulars(pa, pb);
        const la = (ma.title ?? "").length + ma.body.length;
        const lb = (mb.title ?? "").length + mb.body.length;
        return {
          dbg: {
            conflict: c.conflict,
            sharedStrong: c.sharedStrong,
            sharedAll: c.sharedAll,
            coverage: Math.round(c.coverage * 100) / 100,
            onlyStrongA: c.onlyStrongA,
            onlyStrongB: c.onlyStrongB,
            lenRatio: Math.round((Math.max(la, lb) / Math.max(1, Math.min(la, lb))) * 100) / 100,
            gapMin: Math.round(gap / 60000),
            sameSeat: ma.session !== null && ma.session === mb.session,
            sameFolder: ma.folder === mb.folder,
            ...(() => {
              const aFirst = (ma.createdAt ?? 0) <= (mb.createdAt ?? 0);
              const e = aFirst ? pa : pb;
              const l = aFirst ? pb : pa;
              return { eOpen: e.open, eDone: e.done, lOpen: l.open, lDone: l.done };
            })(),
            whoPerson: ma.people.length > 0 && mb.people.length > 0 && !ma.people.some((x) => mb.people.includes(x)),
            evDay: ma.eventDay !== null && mb.eventDay !== null && ma.eventDay.slice(0, 10) !== mb.eventDay.slice(0, 10),
          },
        };
      })()
    : {};
  return {
    row: {
      ...dbg,
      a,
      b,
      verdict: v.verdict,
      keep: v.keep,
      carry: v.carry,
      decided_by: v.decidedBy,
      nominated: nom,
      cos: cos === null ? null : Math.round(cos * 10000) / 10000,
    },
    ask,
  };
}

interface Evaluated {
  row: OutRow;
  ask: JudgeAsk | null;
}

/**
 * Evaluate every pair; with a judge on, ask it about the judgeable pairs it
 * has no cached opinion on (up to the limit), then evaluate those again.
 */
async function evaluateAll(
  s: StoreReader,
  pairs: Array<{ a: string; b: string; nominated: boolean | null }>,
  args: Args,
): Promise<OutRow[]> {
  const judges = args.judge === "haiku" ? new JudgeCache(args.judgeCache) : null;
  let cur = pairs.map((p) => evaluate(s, p.a, p.b, p.nominated, judges));
  if (judges === null) return cur.map((e) => e.row);
  // Sample 1 for the pairs with none (closest in meaning first, so a
  // --judge-limit spends on the likeliest pairs), then sample 2 where sample 1
  // said merge/high or newer/high. Unasked or failed pairs stay apart.
  let limit = args.judgeLimit ?? Number.POSITIVE_INFINITY;
  for (const sample of [1, 2]) {
    let asks = cur.map((e) => e.ask).filter((x): x is JudgeAsk => x !== null && x.sample === sample);
    asks.sort((x, y) => (y.cos ?? 0) - (x.cos ?? 0));
    const judgeable = asks.length;
    if (sample === 1) {
      asks = asks.slice(0, limit);
      limit = asks.length;
    }
    console.error(`judge: sample ${sample}: ${judgeable} judgeable nominated pairs need it; asking ${asks.length}`);
    await runJudge(asks, judges, sample);
    cur = pairs.map((p, i) => ((cur[i]?.ask ?? null) === null ? cur[i]! : evaluate(s, p.a, p.b, p.nominated, judges)));
  }
  judges.report(pairs.length);
  return cur.map((e) => e.row);
}

async function runPairs(s: StoreReader, pairsPath: string, out: string, args: Args): Promise<void> {
  const input: Array<{ a: string; b: string; nominated: boolean | null }> = [];
  for (const line of readFileSync(pairsPath, "utf8").split("\n")) {
    if (line.trim().length === 0) continue;
    const p = JSON.parse(line) as { a: string; b: string };
    input.push({ a: p.a, b: p.b, nominated: null });
  }
  const rows = await evaluateAll(s, input, args);
  writeFileSync(out, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length > 0 ? "\n" : ""));
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
  console.error(`pairs ${rows.length}: ${JSON.stringify(counts)} -> ${out}`);
}

async function runAll(s: StoreReader, since: string | null, out: string, args: Args): Promise<void> {
  const sinceMs = since === null ? 0 : Date.parse(`${since}T00:00:00Z`);
  const ids = s.db
    .query<{ id: string }, [number]>(
      `select id from memories where archived=0 and type='memory' and coalesce(created_at,0) >= ? order by created_at`,
    )
    .all(sinceMs)
    .map((r) => r.id);
  const live = new Set(
    s.db
      .query<{ id: string }, []>(`select id from memories where archived=0 and type='memory'`)
      .all()
      .map((r) => r.id),
  );
  const candidates = ids.filter((id) => {
    const m = s.memory(id);
    return m !== null && notACandidate(m) === null;
  });
  const pairs = new Map<string, { a: string; b: string }>();
  const add = (x: string, y: string): void => {
    if (x === y) return;
    const [a, b] = x < y ? [x, y] : [y, x];
    pairs.set(`${a}|${b}`, { a, b });
  };
  // (1) meaning neighbours from the cache.
  if (s.cache !== null) {
    const qn = s.cache.query<{ neighbour_id: string }, [string, number]>(
      `select neighbour_id from neighbours where memory_id=? and cosine>=?`,
    );
    for (const id of candidates) {
      for (const r of qn.all(id, NEIGHBOUR_FLOOR)) {
        if (!live.has(r.neighbour_id)) continue;
        const m = s.memory(r.neighbour_id);
        if (m === null || notACandidate(m) !== null) continue;
        add(id, r.neighbour_id);
      }
    }
  }
  // (2) shared particulars: a strong anchor held by a few rows written close together.
  const byToken = new Map<string, string[]>();
  for (const id of candidates) {
    const m = s.memory(id);
    if (m === null) continue;
    for (const t of anchorTokens(s.particulars(m))) {
      const list = byToken.get(t) ?? [];
      list.push(id);
      byToken.set(t, list);
    }
  }
  for (const list of byToken.values()) {
    if (list.length < 2 || list.length > ANCHOR_GROUP_CAP) continue;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = s.memory(list[i] ?? "");
        const y = s.memory(list[j] ?? "");
        if (x === null || y === null || x.createdAt === null || y.createdAt === null) continue;
        if (Math.abs(x.createdAt - y.createdAt) <= SAME_TUNABLES.MERGE_WINDOW_MS) add(x.id, y.id);
      }
    }
  }
  const rows: OutRow[] = [];
  const counts: Record<string, number> = {};
  for (const r of await evaluateAll(s, [...pairs.values()].map((p) => ({ ...p, nominated: true })), args)) {
    counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
    if (r.verdict === "merge" || r.verdict === "newer") rows.push(r);
  }
  writeFileSync(out, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length > 0 ? "\n" : ""));
  console.error(
    `candidates ${candidates.length} rows, ${pairs.size} pairs nominated: ${JSON.stringify(counts)}; wrote ${rows.length} -> ${out}`,
  );
}

const DEBUG = process.argv.includes("--debug");
const args = parseArgs(process.argv.slice(2));
const reader = new StoreReader(args.storeDir);
if (args.pairs !== null) await runPairs(reader, args.pairs, args.out, args);
else if (args.all) await runAll(reader, args.since, args.out, args);
else {
  console.error("give --pairs <file> or --all");
  process.exit(2);
}
