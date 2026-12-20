/**
 * THE WRITE-UP CHECK (W2, 2026-12-20; lightly held, loose-first).
 *
 * A write-up (`adapters/mcp/write-up.ts`) is written after the fact, from an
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
 *   - **settled**: an open entry, and a live memory born after the part's last
 *     word that says it was done (`status: done`) clears `SETTLED_SKIP`: the
 *     entry is minted as history, without its open status or flag (so a
 *     wrong match loses nothing: a headless write-up can't save it again),
 *     and the result names that memory;
 *   - **saved**: a live memory says nearly the same thing (`SAVED_SKIP`), and
 *     is the same kind of thing (open beside open, done beside done or
 *     no status): skipped, the result names it;
 *   - **maybe**: a newer done memory clears only `MAYBE` (the save-time
 *     neighbours' own lexical bar): the entry is minted, and the result says
 *     which memory may settle it. When unsure, mint and say so.
 *
 * Never checked: an entry that names `updates` (it is already a close or a
 * revision the writer chose), anything else (a plain fact is no debt), and
 * an empty session (nothing reaches here: an empty answer mints nothing).
 * Never names a memory the folder setting closes (`closed`). Reads only: no
 * model call, one token-index probe per entry.
 */
import { similarity } from "./remember/index.js";
import { headOf, isHandoff } from "./recall/index.js";
import { rowTombstoned, statusOf } from "./store/index.js";
import type { MemoryRow, Store } from "./store/index.js";
import { UNRESOLVED_META_KEY } from "./mint.js";

/** Working defaults, held lightly (2026-12-20). Read at use. */
export const WRITE_UP_CHECK_TUNABLES = {
  /** The switch. Off: every entry is minted as before. */
  ON: true as boolean,
  /** A newer `done` memory at or past this word overlap settles an open entry: minted as history, not open. */
  SETTLED_SKIP: 0.6 as number,
  /** A memory at or past this overlap, the same kind of thing, is already saved: skipped. */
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
}

export interface WriteUpCheckOptions {
  /** The part's last word (UTC ms): "newer" means born after it. */
  readonly since: number;
  /** The folder setting's fence: true for a row whose folder may not be named here. */
  readonly closed?: (row: MemoryRow) => boolean;
  /** Ids never matched: this call's own earlier entries. */
  readonly exclude?: readonly string[];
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

/** The check for one entry (see the head of this file). Never throws: a store that won't answer checks nothing. */
export function writeUpCheck(store: Store, entry: WriteUpCheckEntry, opts: WriteUpCheckOptions): WriteUpCheck {
  const T = WRITE_UP_CHECK_TUNABLES;
  if (!T.ON) return null;
  const kind = entryKind(entry);
  if (kind === null) return null;
  const text = `${entry.title ?? ""}\n${entry.content}`;
  if (text.trim().length === 0) return null;
  const skip = new Set(opts.exclude ?? []);
  let best: { settled: { row: MemoryRow; sim: number } | null; saved: { row: MemoryRow; sim: number } | null } = { settled: null, saved: null };
  try {
    for (const h of store.search(text, T.CANDIDATES)) {
      if (skip.has(h.id)) continue;
      const row = store.row(h.id);
      if (row === undefined || row.type !== "memory" || row.archived === 1 || row.superseded_by !== null || rowTombstoned(row)) continue;
      if (headOf(store, h.id) !== null) continue;
      let meta: Readonly<Record<string, unknown>>;
      try {
        const prose = store.readProse(h.id);
        if (isHandoff(prose)) continue;
        meta = prose.meta;
      } catch {
        continue;
      }
      if (opts.closed?.(row) === true) continue;
      const sim = similarity(text, `${row.title ?? ""}\n${row.body}`);
      const status = statusOf(row.status);
      const open = rowOpen(row, meta);
      const newer = (row.created_at ?? 0) > opts.since;
      // Settled: an open entry, a newer done memory.
      if (kind === "open" && status === "done" && newer && sim >= T.MAYBE && (best.settled === null || sim > best.settled.sim)) best = { ...best, settled: { row, sim } };
      // Saved: the same kind of thing, nearly the same words.
      const sameKind = kind === "open" ? open : !open && (status === null || status === "done");
      if (sameKind && sim >= T.SAVED_SKIP && (best.saved === null || sim > best.saved.sim)) best = { ...best, saved: { row, sim } };
    }
  } catch {
    return null;
  }
  const match = (row: MemoryRow): WriteUpMatch => ({ id: row.id, title: row.title });
  if (best.saved !== null) return { skip: match(best.saved.row) };
  if (best.settled !== null && best.settled.sim >= T.SETTLED_SKIP) return { settled: match(best.settled.row) };
  if (best.settled !== null) return { maybe: match(best.settled.row) };
  return null;
}

/** The detail beside a skipped entry. */
export function writeUpSkippedDetail(id: string): string {
  return `Not saved: ${id} already says nearly the same, so this would be a second copy.`;
}

/** The note beside an entry minted as history because a newer memory settled it. */
export function writeUpSettledNote(id: string): string {
  return `Saved as history, not open: ${id}, written after this session's words, already says it was done, so this would have been born waiting after its answer.`;
}

/** The note beside an entry minted while a newer done memory may settle it. */
export function writeUpMaybeNote(id: string): string {
  return `Saved, but ${id}, written after this session's words, may already settle it. If it does, close this one: remember with only settle {holds: "${id}", over: this id, how: changed, why: "answered"}.`;
}
