/**
 * THE LAST WORD IN THE LOG STANDS, on a tag's join (`tag-words.ts`) and on a
 * memory's place in the core (`handlers/marks.ts#markCore`): builder C,
 * 2027-01-01. Everything said on it is kept, each with its place in the log, and
 * what stands is worked out from all of it, so it is the same whenever each came.
 *
 * A ROW READ AGAIN (`merge/rows.ts`) TELLS WHAT WAS SO WHEN IT SAYS, and may be
 * told long after: by a computer that had sync off for a week and hasn't heard
 * what was said since. So it stands only over what is no later than it, and one
 * that tells again what was told before is no news.
 *
 * Under `last.`, like all that goes by a place in a log: a new log starts over.
 */
import { momentOf, nameOf } from "./named.js";
import type { Name } from "./named.js";
import type { SyncTables } from "./tables.js";
import type { ActionId, AnyAction, Instant } from "./types.js";

export interface Word extends Name {
  readonly id: ActionId;
  /** Its place in the log. Null: this computer's own, still to send, so after all that has come. */
  readonly seq: number | null;
  /** Which of its own came first. */
  readonly n: number;
  readonly row: boolean;
  /** What it says, as the kind reads it. */
  readonly says: string;
}
/** More than anybody says of one thing; beyond it the oldest go. */
const MOST = 60;

export const wordsOn = (t: SyncTables, key: string): readonly Word[] => JSON.parse(t.get(key) ?? "[]") as Word[];

/** One said here (`seq` null), sent from here, or come from another computer. */
export function noteWord(t: SyncTables, key: string, a: AnyAction, says: string, seq: number | null): void {
  const had = wordsOn(t, key);
  const known = had.find((w) => w.id === a.id);
  if (known !== undefined && known.seq !== null) return;
  const word: Word = { id: a.id, ...nameOf(a), seq, n: known?.n ?? 1 + Math.max(0, ...had.map((w) => w.n)), row: a.id.startsWith("mrg_"), says };
  t.set(key, JSON.stringify([...had.filter((w) => w !== known), word].slice(-MOST)));
}

/** Never said after all. */
export function dropWord(t: SyncTables, key: string, id: string): void {
  const left = wordsOn(t, key).filter((w) => w.id !== id);
  t.set(key, left.length === 0 ? null : JSON.stringify(left));
}

export const inLog = (x: Word, y: Word): number => (x.seq === y.seq ? x.n - y.n : (x.seq ?? Infinity) - (y.seq ?? Infinity));

/** The one that stands. */
export function lastWord(t: SyncTables, words: readonly Word[]): Word | null {
  let last: { readonly word: Word; readonly at: Instant } | null = null;
  const told = new Set<string>();
  for (const word of [...words].sort(inLog)) {
    const at = momentOf(t, word);
    const key = `${String(at)} ${word.says}`;
    if (last === null || !word.row || (at >= last.at && !told.has(key))) last = { word, at };
    told.add(key);
  }
  return last?.word ?? null;
}
