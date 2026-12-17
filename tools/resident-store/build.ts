#!/usr/bin/env bun
/**
 * `tools/resident-store/build` — a resident's FIRST STORE, built from a harness transcript in which it was the
 * person (WREN-STORE, 2026-12-17; brief `2026-12-17-briefs/WREN-store-build.md`).
 *
 *   ~/.bun/bin/bun tools/resident-store/build.ts --transcript <transcript.jsonl> --dir <new store dir>
 *                                                [--other Reel] [--zone America/Boise] [--scope <folder>] [--told <note.json>]
 *                                                [--json <report.json>]
 *
 * Wren lived 37 days in a simulated month as the PERSON (the harness's `owner` rows), talking with Reel (its `reply`
 * rows). She had no store of her own. This builds one from her words, the way the engine writes memories for anyone,
 * so it can move into a resident's store on hosted (`hosted/src/main.ts import resident:<name> <file>`).
 *
 * WHAT IT CARRIES, AND AS WHOSE:
 *   - every line she said, word for word, as a memory said by her (`saidBy: self`: in her store she is the
 *     counterpart, the "I"), dated on its own local day (`occurredOn`), written at the moment she said it;
 *   - the reply she was shown to each (the reply row's `text`: every text block of that turn, what the person saw),
 *     word for word after "<other> said: ", with no `saidBy` (the store's three speakers are owner, self and inferred,
 *     and the other side is none of them): what was said TO her, never one of her own memories;
 *   - each harness session as a session, each day she spoke as the days the store lived, in order.
 * Nothing else: the harness's wakes, injections, tool calls, stop asks and their replies, and its own counts stay
 * behind. Names and dates in her memories come only from what was said.
 *
 * ONE TOLD NOTE, optional (`--told <note.json>`, `{ "title": "Told: ...", "body": "Told, not lived: ..." }`): what
 * the story she was played from said about her life, written before her first day exactly as a starter memory is
 * (`told.ts#plantTold`'s row: source `told`, kind `fact`, `TOLD_CLAIM`, never lived), its meta `told: "story"` so it
 * reads apart from the starter set. Its words are the caller's, checked only for the two prefixes every told row has.
 *
 * THROUGH THE ENGINE'S DOORS, as `tools/demo/seed.ts` does: an injected clock, `advanceClock` per day, a wake per
 * session, each memory through `submitSessionEnd` (its gates, its idempotency by content, its screens), and a real
 * `sessionEnd` boundary after each session (decay, consolidation, the wake re-rendered). No SQL, no `store.put` but the
 * told note's (below), and NO MODEL: nights are a later, separate step. A deposit a door refuses is counted with its reason, never hidden:
 * written + refused = lines read.
 *
 * The target must be a new directory outside every live store (`tools/demo/seed.ts#assertDemoTarget`). The
 * transcript is only read.
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CLAUDE_CODE_BUDGET_BYTES } from "../../src/adapters/config.js";
import { Counterpart } from "../../src/core/counterpart.js";
import { localDate } from "../../src/core/time.js";
import { TOLD_BODY_PREFIX, TOLD_CLAIM, TOLD_SOURCE, TOLD_TITLE_PREFIX } from "../../src/core/told.js";
import { assertDemoTarget } from "../demo/seed.js";

/** One thing she said and the reply she was shown, as the transcript recorded them. */
export interface Exchange {
  readonly day: number;
  /** Her local calendar day (the transcript's `date`, in the run's zone). */
  readonly date: string;
  /** The moment she said it (the owner row's `ts`, UTC ISO). */
  readonly ts: string;
  /** The harness's session label (`d1s1`). */
  readonly label: string;
  /** Where the line came from in the harness: `persona`, `follow-up`, `verbatim` (a scripted line), `meeting`. */
  readonly source: string;
  readonly said: string;
  readonly reply: string;
}

export interface Extracted {
  readonly exchanges: readonly Exchange[];
  /** The run's zone, from its first `runStart` row (null when there is none). */
  readonly zone: string | null;
  /** Rows left behind, by kind. */
  readonly skipped: Readonly<Record<string, number>>;
}

interface Row {
  readonly kind?: unknown;
  readonly day?: unknown;
  readonly date?: unknown;
  readonly ts?: unknown;
  readonly label?: unknown;
  readonly session?: unknown;
  readonly source?: unknown;
  readonly text?: unknown;
  readonly timeZone?: unknown;
}

const str = (v: unknown, what: string, line: number): string => {
  if (typeof v !== "string" || v.length === 0) throw new Error(`transcript line ${String(line)}: ${what} is missing`);
  return v;
};

/**
 * The exchanges, in the transcript's order. Each `owner` row is paired with the next `reply` row of the same session;
 * anything else between them (the injected recall, tool calls) is skipped. An owner row with no reply, a reply with
 * no owner row, or a pair across sessions is an error: the transcript is not what this reads.
 */
export function extract(jsonl: string): Extracted {
  const exchanges: Exchange[] = [];
  const skipped: Record<string, number> = {};
  let zone: string | null = null;
  let pending: { row: Row; line: number } | null = null;
  const lines = jsonl.split("\n");
  for (const [i, raw] of lines.entries()) {
    if (raw.trim() === "") continue;
    const row = JSON.parse(raw) as Row;
    const n = i + 1;
    if (row.kind === "runStart" && zone === null && typeof row.timeZone === "string") zone = row.timeZone;
    if (row.kind === "owner") {
      if (pending !== null) throw new Error(`transcript line ${String(n)}: a line said before the last one (line ${String(pending.line)}) was answered`);
      pending = { row, line: n };
      continue;
    }
    if (row.kind === "reply") {
      if (pending === null) throw new Error(`transcript line ${String(n)}: a reply with nothing said before it`);
      const o = pending.row;
      if (o.session !== row.session) throw new Error(`transcript line ${String(n)}: the reply is in another session than the line it follows`);
      const day = o.day;
      if (typeof day !== "number" || !Number.isInteger(day) || day < 1) throw new Error(`transcript line ${String(pending.line)}: day is missing`);
      const date = str(o.date, "date", pending.line);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`transcript line ${String(pending.line)}: date is not a day`);
      const ts = str(o.ts, "ts", pending.line);
      if (!Number.isFinite(Date.parse(ts))) throw new Error(`transcript line ${String(pending.line)}: ts is not a moment`);
      exchanges.push({
        day,
        date,
        ts,
        label: str(o.label, "label", pending.line),
        source: typeof o.source === "string" ? o.source : "unknown",
        said: str(o.text, "the line's text", pending.line),
        reply: str(row.text, "the reply's text", n),
      });
      pending = null;
      continue;
    }
    const k = typeof row.kind === "string" ? row.kind : "unknown";
    skipped[k] = (skipped[k] ?? 0) + 1;
  }
  if (pending !== null) throw new Error(`transcript line ${String(pending.line)}: the last line has no reply`);
  return { exchanges, zone, skipped };
}

export interface BuildOptions {
  readonly transcript: string;
  readonly dir: string;
  /** Who replied (default `Reel`). */
  readonly other?: string;
  /** The store's zone (default: the run's, else America/Denver). */
  readonly zone?: string;
  /** The folder the memories are filed under (default empty: a hosted store with no place). */
  readonly scope?: string;
  /** One told note (`--told`): what the story said about her life. */
  readonly told?: ToldNote;
}

export interface ToldNote {
  readonly title: string;
  readonly body: string;
}

/** A told note as `--told` reads it: a title and a body with the starter memories' prefixes. */
export function readToldNote(json: string): ToldNote {
  const o = JSON.parse(json) as { title?: unknown; body?: unknown };
  if (typeof o.title !== "string" || !o.title.startsWith(TOLD_TITLE_PREFIX)) throw new Error(`the told note's title must start "${TOLD_TITLE_PREFIX}"`);
  if (typeof o.body !== "string" || !o.body.startsWith(TOLD_BODY_PREFIX)) throw new Error(`the told note's body must start "${TOLD_BODY_PREFIX}"`);
  return { title: o.title, body: o.body };
}

export interface Refusal {
  readonly day: number;
  readonly label: string;
  readonly who: "self" | "other";
  readonly reason: string;
}

export interface BuildReport {
  readonly dir: string;
  readonly zone: string;
  readonly exchanges: number;
  /** Lines per day she spoke: `{ "1 2026-09-28": 23 }`. */
  readonly linesPerDay: Readonly<Record<string, number>>;
  readonly bySource: Readonly<Record<string, number>>;
  readonly days: number;
  readonly sessions: number;
  readonly written: { readonly self: number; readonly other: number; readonly told: number };
  readonly refused: readonly Refusal[];
  readonly skipped: Readonly<Record<string, number>>;
}

/** What a reply's memory says first: the words are the other's, said to her. */
export function otherSaid(other: string, reply: string): string {
  return `${other} said: ${reply}`;
}

export async function build(opts: BuildOptions): Promise<BuildReport> {
  const dir = assertDemoTarget(resolve(opts.dir));
  const other = opts.other ?? "Reel";
  const { exchanges, zone: runZone, skipped } = extract(readFileSync(opts.transcript, "utf8"));
  if (exchanges.length === 0) throw new Error("the transcript holds no exchanges");
  const zone = opts.zone ?? runZone ?? "America/Denver";
  const scope = opts.scope ?? "";
  const budgetBytes = CLAUDE_CODE_BUDGET_BYTES;
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  let clock = Date.parse(exchanges[0]?.ts ?? "");
  const now = (): number => clock;
  // Her starter notes in hosted's words: she has only ever lived on hosted.
  const c = Counterpart.open({ dir, budgetBytes, now, timeZone: zone, toldSurface: "hosted" });
  const refused: Refusal[] = [];
  const written = { self: 0, other: 0, told: 0 };
  const linesPerDay: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  const days = new Set<string>();
  const sessions = new Set<string>();
  try {
    if (opts.told !== undefined) {
      // As `plantTold` writes a starter memory: given before the first day, weak, never lived. The one written
      // straight to the store, because a told row has no other door (`types.ts#MEMORY_SOURCES`: "told").
      const day = c.store.livedDay();
      c.store.put({
        type: "memory",
        kind: "fact",
        title: opts.told.title,
        body: opts.told.body,
        salience: { novelty: null, relevance: TOLD_CLAIM, emotional: 0, predictive: TOLD_CLAIM, claimed: TOLD_CLAIM },
        physics: { birthDay: day, lastUsedDay: day },
        source: TOLD_SOURCE,
        meta: { told: "story" },
      });
      written.told += 1;
    }
    // Sessions in transcript order; each one's exchanges together.
    const order: string[] = [];
    const bySession = new Map<string, Exchange[]>();
    for (const x of exchanges) {
      const list = bySession.get(x.label);
      if (list === undefined) {
        order.push(x.label);
        bySession.set(x.label, [x]);
      } else list.push(x);
    }
    let lastDate: string | null = null;
    for (const label of order) {
      const list = bySession.get(label) ?? [];
      const first = list[0];
      if (first === undefined) continue;
      clock = Date.parse(first.ts);
      // Her day, as the transcript dated it, must be the store's day in its zone at that moment.
      if (localDate(clock, zone) !== first.date) throw new Error(`${label}: ${first.ts} is not on ${first.date} in ${zone}`);
      if (first.date !== lastDate) {
        c.store.advanceClock(first.date);
        lastDate = first.date;
      }
      const session = `transcript-${label}`;
      sessions.add(label);
      days.add(first.date);
      c.wake(budgetBytes);
      for (const x of list) {
        const key = `${String(x.day)} ${x.date}`;
        linesPerDay[key] = (linesPerDay[key] ?? 0) + 1;
        bySource[x.source] = (bySource[x.source] ?? 0) + 1;
        clock = Date.parse(x.ts);
        const mine = await c.submitSessionEnd({ content: x.said }, { session, scope, at: x.date, facts: { occurredOn: x.date, saidBy: "self" } });
        if (mine.deposited) written.self += 1;
        else refused.push({ day: x.day, label, who: "self", reason: `${mine.reason}${mine.gate === null ? "" : ` (${mine.gate})`}` });
        // The reply came after the line: a second later on the clock, so the store keeps their order.
        clock = Date.parse(x.ts) + 1000;
        const theirs = await c.submitSessionEnd({ content: otherSaid(other, x.reply) }, { session, scope, at: x.date, facts: { occurredOn: x.date } });
        if (theirs.deposited) written.other += 1;
        else refused.push({ day: x.day, label, who: "other", reason: `${theirs.reason}${theirs.gate === null ? "" : ` (${theirs.gate})`}` });
      }
      clock += 60_000;
      await c.sessionEnd({ date: first.date, at: first.date, budgetBytes, session });
    }
  } finally {
    c.close();
  }
  return { dir, zone, exchanges: exchanges.length, linesPerDay, bySource, days: days.size, sessions: sessions.size, written, refused, skipped };
}

function flagsOf(args: readonly string[]): Map<string, string> {
  const m = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i] ?? "";
    const v = args[i + 1];
    if (!k.startsWith("--") || v === undefined) throw new Error(`expected --flag value pairs, got ${k}`);
    m.set(k.slice(2), v);
  }
  return m;
}

/** Run as a command (bun or node), not imported by a test. */
function isEntry(): boolean {
  const argv1 = process.argv[1];
  if (argv1 === undefined) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) {
  try {
    const f = flagsOf(process.argv.slice(2));
    const transcript = f.get("transcript");
    const dir = f.get("dir");
    if (transcript === undefined || dir === undefined) throw new Error("--transcript <file> and --dir <new store dir> are required");
    const report = await build({
      transcript,
      dir,
      ...(f.has("other") ? { other: f.get("other") ?? "Reel" } : {}),
      ...(f.has("zone") ? { zone: f.get("zone") ?? "" } : {}),
      ...(f.has("scope") ? { scope: f.get("scope") ?? "" } : {}),
      ...(f.has("told") ? { told: readToldNote(readFileSync(f.get("told") ?? "", "utf8")) } : {}),
    });
    const json = f.get("json");
    if (json !== undefined) writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
    // Counts only: never a word of what was said.
    process.stdout.write(
      `built ${report.dir} (${report.zone}): ${String(report.exchanges)} exchanges over ${String(report.days)} days, ${String(report.sessions)} sessions; written ${String(report.written.self)} of hers, ${String(report.written.other)} said to her, ${String(report.written.told)} told; refused ${String(report.refused.length)}\n`,
    );
  } catch (err) {
    process.stderr.write(`[resident-store] ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}
