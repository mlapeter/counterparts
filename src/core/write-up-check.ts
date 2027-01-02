/**
 * THE WRITE-UP CHECK (W2, 2026-12-20; lightly held, loose-first).
 *
 * A write-up (the write-up door on `session_end`) is written after the fact, from an
 * ended session's words, by a session that reads the transcript and not the
 * store as it stands. The 12-19 backlog walk found two ways that goes wrong:
 *
 *   - **stale at birth**: the transcript says "waiting on X", and by the time
 *     it is written up a newer memory already says X was done, so the entry is
 *     born asked or open after its answer, and the wake asks again;
 *   - **a copy**: another seat already saved the same thing (or a replayed old
 *     notice is retold as today's event), and the write-up adds a second row.
 *
 * So before a write-up mints an entry that would be OPEN (`status` asked,
 * planned or proposed, or `unresolved: true`) or DONE, it is read against the
 * store:
 *
 *   - **saved**: a live memory of the same kind (open beside open, done beside
 *     done; a done beside no status is only named) clears `SAVED_SKIP` AND
 *     tells the same thing word by word, title and body
 *     (`reconsolidation.ts#sameTelling`, C1's own test: "at ten" is not "at
 *     nine"; and `particularsDiffer`), and loses nothing by the skip
 *     (`copyOf`: no feelings, traits, date, trigger, reminder, repeat,
 *     happened day, `about` or `kind` of its own; an open twin in this
 *     folder's project; a done twin from about the same time): not minted,
 *     and the result names it; otherwise a `maybe`. Open beside an open
 *     twin is skipped too: C1 never fades an open twin because that would take
 *     the task off Still open, and here the twin stays open;
 *   - **settled** (`SETTLE`, OFF until measured; off, it is a `maybe`): an open entry, and a `done` memory that is NEWER than the
 *     part (`newerThan`) clears `SETTLED_SKIP`, and the two name no different
 *     days or numbers (`particularsDiffer`: the 13th's order is not the
 *     20th's): minted as history, without its open status or flag — so a
 *     wrong match costs the flag, never the words, which a headless write-up
 *     could not save again — and the result names that memory;
 *   - **maybe**: a done memory that is newer or may be (same day, no clock to
 *     go on) clears only `MAYBE` (the save-time neighbours' lexical bar), or
 *     clears the settled bar but fails one of its other tests: minted as sent,
 *     and the result says which memory may settle it. When unsure, mint and
 *     say so.
 *
 * Never checked: an entry that names `updates` (it is already a close or a
 * revision the writer chose), anything else (a plain fact is no debt), and
 * an empty answer (it mints nothing). Never names a memory the folder setting
 * closes (`closed`). Reads only: no model call, one token-index probe per
 * entry.
 */
import { particularsDiffer, sameTelling } from "./reconsolidation.js";
import { similarity } from "./remember/index.js";
import { notCurrent, isHandoff } from "./recall/index.js";
import { RECURRING_META, rowTombstoned, statusOf } from "./store/index.js";
import type { MemoryRow, Store } from "./store/index.js";
import { isCardFact } from "./store/card-fact.js";
import { UNRESOLVED_META_KEY } from "./mint.js";
import { SECOND_HAND_META_KEY, SETTLES_WHEN_META_KEY } from "./types.js";

/** Working defaults, held lightly (2026-12-20), unmeasured on a real store. Read at use. */
export const WRITE_UP_CHECK_TUNABLES = {
  /** The switch. Off: every entry is minted as before. */
  ON: true as boolean,
  /**
   * THE SETTLED ARM (review of #1066: 8 of 11 realistic pairs settled, at
   * least 7 wrongly — a month on one side, half the task done, "did NOT
   * confirm", another person, another booking, another question, "sent" read
   * as "paid"; the true pair scored inside the false range, so no one bar
   * parts them). Off: a would-be settle is a `maybe`, the entry keeps its
   * status and flag. Stays off until a store-copy dry run with every would-be
   * settle labelled by hand (the backlog walk's closure, test 5).
   */
  SETTLE: false as boolean,
  /** A done twin is a copy only when written within this long of the part's last word. */
  SAVED_NEAR_MS: 2 * 24 * 3_600_000 as number,
  /** A newer `done` memory at or past this word overlap settles an open entry: minted as history, not open. */
  SETTLED_SKIP: 0.6 as number,
  /** A memory at or past this overlap, the same kind of thing and the same telling, is already saved: skipped. */
  SAVED_SKIP: 0.85 as number,
  /** A newer `done` memory at or past this (and under `SETTLED_SKIP`) may settle it: minted, and said. `NEIGHBOUR_LEXICAL`'s value. */
  MAYBE: 0.4 as number,
  /** Token-index candidates read per entry. */
  CANDIDATES: 20 as number,
};

const OPEN_STATUSES: ReadonlySet<string> = new Set(["asked", "planned", "proposed"]);

export interface WriteUpCheckEntry {
  readonly title: string | null;
  readonly content: string;
  readonly status: string | null;
  readonly unresolved: boolean | null;
  readonly updates: string | null;
  /** Fields a copy must carry the same (review of #1066): absent when not sent. */
  readonly eventDate?: string | null;
  readonly settlesWhen?: unknown;
  readonly remind?: string | null;
  readonly occurredOn?: string | null;
  /** As sent: a repeat, its `about` mark and `kind`, and how many feelings and traits it carries. */
  readonly recurring?: unknown;
  readonly about?: string | null;
  readonly kind?: string | null;
  readonly feelings?: number;
  readonly traits?: number;
}

export interface WriteUpCheckOptions {
  /** The part's last word (UTC ms). */
  readonly since: number;
  /** The day the part was lived (`YYYY-MM-DD`, the write-up's `happenedOn`); null when unknown. */
  readonly day: string | null;
  /** The folder setting's fence: true for a row whose folder may not be named here. */
  readonly closed?: (row: MemoryRow) => boolean;
  /** Ids never matched: this call's own earlier entries. */
  readonly exclude?: readonly string[];
  /** A row's folder when it is outside the writer's project folders, else null (`server.ts#askFolders`). An open twin elsewhere is not a copy: skipping this entry would leave this folder's Still open without it. */
  readonly elsewhere?: (row: MemoryRow) => string | null;
}

export interface WriteUpMatch {
  readonly id: string;
  readonly title: string | null;
}

/** `skip`: already saved, not minted. `settled`: minted without its open status or flag. `maybe`: minted, and said. */
export type WriteUpCheck = { readonly skip: WriteUpMatch } | { readonly settled: WriteUpMatch } | { readonly maybe: WriteUpMatch } | null;

/** What the entry would be minted as: open, done, or neither (not checked). */
function entryKind(e: WriteUpCheckEntry): "open" | "done" | null {
  if (e.updates !== null) return null;
  const status = statusOf(e.status);
  if (status === "done") return "done";
  if (e.unresolved === true || (status !== null && OPEN_STATUSES.has(status))) return "open";
  return null;
}

function rowOpen(row: MemoryRow, meta: Readonly<Record<string, unknown>>): boolean {
  if (meta[UNRESOLVED_META_KEY] === true) return true;
  const status = statusOf(row.status);
  return status !== null && OPEN_STATUSES.has(status);
}

/** The last day a `happened_on` names (a day, a month, a year or `a..b`), as a sortable prefix. */
function lastDayOf(happened: string): string {
  const parts = happened.split("..");
  return (parts[parts.length - 1] ?? happened).trim();
}

/**
 * IS THIS MEMORY NEWER THAN THE PART? By when it HAPPENED (`occurred_on`, else
 * a write-up's `happened_on`), not when it was
 * written: a night's catch-up writes sessions up oldest first, minutes apart,
 * so an older session's `done` is written after the next session's words.
 * A first-hand memory (written live) is newer when it was written after the
 * part's last word, unless it says it happened before the part's day. A
 * second-hand one (another write-up) is newer only when it happened on a later
 * day; on the same day, or with no day on either, it may be.
 */
function newerThan(row: MemoryRow, meta: Readonly<Record<string, unknown>>, opts: WriteUpCheckOptions): "newer" | "maybe" | "no" {
  // When it happened: `occurred_on` (the writer's `occurredOn`), else a write-up's lived day.
  const day = [row.occurred_on, row.happened_on].find((d): d is string => typeof d === "string" && d.trim() !== "") ?? null;
  const happened = day === null ? null : lastDayOf(day);
  if (meta[SECOND_HAND_META_KEY] === true) {
    if (happened === null || opts.day === null) return (row.created_at ?? 0) > opts.since ? "maybe" : "no";
    const theirs = happened.slice(0, Math.min(happened.length, opts.day.length));
    const ours = opts.day.slice(0, theirs.length);
    return theirs > ours ? "newer" : theirs === ours ? "maybe" : "no";
  }
  if ((row.created_at ?? 0) <= opts.since) return "no";
  if (happened !== null && opts.day !== null) {
    const theirs = happened.slice(0, Math.min(happened.length, opts.day.length));
    if (theirs < opts.day.slice(0, theirs.length)) return "no";
  }
  return "newer";
}

/** The check for one entry (see the head of this file). Never throws: a store that won't answer checks nothing. */
export function writeUpCheck(store: Store, entry: WriteUpCheckEntry, opts: WriteUpCheckOptions): WriteUpCheck {
  const T = WRITE_UP_CHECK_TUNABLES;
  if (!T.ON || !(opts.since > 0)) return null;
  const kind = entryKind(entry);
  if (kind === null) return null;
  const text = `${entry.title ?? ""}\n${entry.content}`;
  if (text.trim().length === 0) return null;
  const skip = new Set(opts.exclude ?? []);
  let saved: { row: MemoryRow; sim: number } | null = null;
  let settled: { row: MemoryRow; sim: number } | null = null;
  let maybe: { row: MemoryRow; sim: number } | null = null;
  try {
    for (const h of store.search(text, T.CANDIDATES)) {
      if (skip.has(h.id)) continue;
      const row = store.row(h.id);
      if (row === undefined || row.type !== "memory" || row.archived === 1 || row.superseded_by !== null || rowTombstoned(row) || isCardFact(row)) continue;
      if (notCurrent(store, h.id)) continue;
      let meta: Readonly<Record<string, unknown>>;
      try {
        const prose = store.readProse(h.id);
        if (isHandoff(prose)) continue;
        meta = prose.meta;
      } catch {
        continue;
      }
      if (opts.closed?.(row) === true) continue;
      const theirs = `${row.title ?? ""}\n${row.body}`;
      const sim = similarity(text, theirs);
      if (sim < T.MAYBE) continue;
      const status = statusOf(row.status);
      const open = rowOpen(row, meta);
      // Saved: the same kind of thing, nearly the same words, the same telling
      // (title and body both, and no day, number or negation on one side only).
      const sameKind = kind === "open" ? open : !open && (status === null || status === "done");
      if (sameKind && sim >= T.SAVED_SKIP && sameTelling(text, theirs) && !particularsDiffer(text, theirs)) {
        // Not a copy, only named, when skipping it would lose something (review of #1066).
        if (copyOf(row, meta, entry, kind, opts)) {
          if (saved === null || sim > saved.sim) saved = { row, sim };
        } else if (maybe === null || sim > maybe.sim) maybe = { row, sim };
        continue;
      }
      // Settled: an open entry, a newer done memory.
      if (kind !== "open" || status !== "done") continue;
      const when = newerThan(row, meta, opts);
      if (when === "no") continue;
      if (T.SETTLE && when === "newer" && sim >= T.SETTLED_SKIP && !particularsDiffer(text, theirs)) {
        if (settled === null || sim > settled.sim) settled = { row, sim };
      } else if (maybe === null || sim > maybe.sim) maybe = { row, sim };
    }
  } catch {
    return null;
  }
  const match = (row: MemoryRow): WriteUpMatch => ({ id: row.id, title: store.asShown().row(row.id)?.title ?? null });
  if (saved !== null) return { skip: match(saved.row) };
  if (settled !== null) return { settled: match(settled.row) };
  if (maybe !== null) return { maybe: match(maybe.row) };
  return null;
}

/** A row's day value, trimmed; null when none. */
function dayOf(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/**
 * IS THE TWIN A COPY THIS ENTRY MAY BE DROPPED FOR? (review of #1066 and its
 * delta review: a skip must lose nothing.) Not when the entry carries
 * feelings or traits, or a date, a trigger, a reminder, a repeat, a happened
 * day, an `about` mark or a `kind` the twin lacks or holds otherwise
 * (dropping it drops them); not a done beside a twin with no status (the twin
 * never says it was done); not when an open twin is
 * another folder's (this folder's Still open would lose it); not when a done
 * twin happened before the part's day or was written far from it (a recurring
 * event, done again).
 */
function copyOf(row: MemoryRow, meta: Readonly<Record<string, unknown>>, entry: WriteUpCheckEntry, kind: "open" | "done", opts: WriteUpCheckOptions): boolean {
  const same = (mine: unknown, theirs: unknown): boolean => mine === undefined || mine === null || JSON.stringify(mine) === JSON.stringify(theirs ?? null);
  // Feelings or traits ride on the entry alone: skipping it would drop them.
  if ((entry.feelings ?? 0) > 0 || (entry.traits ?? 0) > 0) return false;
  if (!same(entry.recurring, meta[RECURRING_META])) return false;
  if (!same(entry.about, row.about)) return false;
  if (!same(entry.kind, row.kind)) return false;
  // A done beside a twin with no status: the twin never says it was done.
  if (kind === "done" && statusOf(row.status) !== "done") return false;
  if (!same(dayOf(entry.eventDate), dayOf(row.event_date))) return false;
  if (!same(entry.settlesWhen, meta[SETTLES_WHEN_META_KEY])) return false;
  if (!same(dayOf(entry.remind), dayOf(meta["remind"]))) return false;
  if (!same(dayOf(entry.occurredOn), dayOf(row.occurred_on))) return false;
  if (kind === "open") return (opts.elsewhere?.(row) ?? null) === null;
  const happened = dayOf(row.occurred_on) ?? dayOf(row.happened_on);
  if (happened !== null && opts.day !== null) {
    const last = lastDayOf(happened);
    if (last < opts.day.slice(0, last.length)) return false;
  }
  return Math.abs((row.created_at ?? 0) - opts.since) <= WRITE_UP_CHECK_TUNABLES.SAVED_NEAR_MS;
}

/** The detail beside a skipped entry. */
export function writeUpSkippedDetail(id: string): string {
  return `Not saved: ${id} already says the same, so this would be a second copy.`;
}

/** The meta key a settled entry records its settler under (`SETTLE` on). */
export const WRITE_UP_SETTLED_BY_META = "writeUpSettledBy";

/** The note beside an entry minted as history because a newer memory settled it (`SETTLE` on). */
export function writeUpSettledNote(id: string): string {
  return `Saved as history, not open: ${id}, newer than this session's words, already says it was done, so this would have been born waiting after its answer.`;
}

/**
 * The note beside an entry minted while a done memory may settle it.
 * `headless`: a granted runner, to which `remember` is refused, is told no
 * step it can't take.
 */
export function writeUpMaybeNote(id: string, headless: boolean): string {
  const head = `Saved as sent, but ${id} may already settle it.`;
  return headless ? head : `${head} If it does, close this one: remember with only settle {holds: "${id}", over: this id, how: changed, why: "answered"}.`;
}
