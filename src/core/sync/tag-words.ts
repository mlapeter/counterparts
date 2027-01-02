/**
 * TWO TAGS READ AS ONE, SAID ON SEVERAL COMPUTERS (`tag.merge`; builder C,
 * 2027-01-01). For each tag the last word in the log stands. But one word
 * touches another: "a reads as b" and "b reads as a", said apart, can't both
 * hold, and the store refuses whichever comes second (`wave2.ts#recordTagMerge`).
 * So the last words are kept, each with its place in the log, and the store's
 * merges are made from them in that order each time one comes: the same on
 * every computer, and the later of the two gives way, as on one computer.
 *
 * Under `last.`, like every word that goes by its place in a log: a new log starts them over.
 */
import { normalizeTag } from "../store/wave2.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { Action, AnyAction, Instant } from "./types.js";

interface Word {
  /** Its place in the log. Null: this computer's own, still to send, so after all that has come. */
  readonly seq: number | null;
  readonly n: number;
  readonly tag: string;
  readonly undone: boolean;
  readonly via: string;
  readonly at: Instant;
  /** Told off a row read again (`merge/rows.ts`). */
  readonly row: boolean;
}
const PREFIX = "last.tags.";
const words = (t: SyncTables): Map<string, Word> =>
  new Map(t.db.all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE key >= ? AND key < ?", PREFIX, `${PREFIX}\uffff`).map((r) => [r.key.slice(PREFIX.length), JSON.parse(r.value) as Word]));
const wordOf = (a: Action<"tag.merge">, seq: number | null, n: number): Word => {
  const p = a.payload as NonNullable<typeof a.payload>;
  return { seq, n, tag: normalizeTag(p.tag), undone: p.undone, via: p.via, at: a.at, row: a.id.startsWith("mrg_") };
};
const put = (t: SyncTables, a: Action<"tag.merge">, w: Word): void => t.set(`${PREFIX}${normalizeTag((a.payload as { alias: string }).alias)}`, JSON.stringify(w));

/** This computer's own, as it is queued. */
export function noteOwnTags(t: SyncTables, a: AnyAction): void {
  if (a.kind !== "tag.merge" || a.payload === null) return;
  put(t, a as Action<"tag.merge">, wordOf(a as Action<"tag.merge">, null, 1 + Math.max(0, ...[...words(t).values()].map((w) => w.n))));
}
/** And as the log takes it. One said since keeps its place at the end. */
export function noteTagsSent(t: SyncTables, a: AnyAction, seq: number): void {
  if (a.kind !== "tag.merge" || a.payload === null) return;
  const own = a as Action<"tag.merge">;
  const alias = normalizeTag((a.payload as { alias: string }).alias);
  const had = words(t).get(alias);
  const is = wordOf(own, seq, 0);
  if (had === undefined || (had.tag === is.tag && had.undone === is.undone && (had.seq === null || had.seq < seq))) put(t, own, is);
}

/** One from another computer. True: it changed what reads as what here. */
export function landTags(store: Store, t: SyncTables, a: Action<"tag.merge">, seq: number): boolean {
  const all = words(t);
  const alias = normalizeTag((a.payload as { alias: string }).alias);
  const had = all.get(alias);
  // A row read again here tells what was so before; at one instant this computer's own stands.
  if (had !== undefined && (had.seq === null ? !had.row || had.at >= a.at : had.seq > seq)) return false;
  const word = wordOf(a, seq, 0);
  put(t, a, word);
  all.set(alias, word);
  const now = (): string => JSON.stringify(store.tagMerges().map((m) => [m.alias, m.tag]));
  const before = now();
  for (const x of all.keys()) store.undoTagMerge(x);
  for (const [x, w] of [...all].sort(([, p], [, q]) => (p.seq ?? Infinity) - (q.seq ?? Infinity) || p.n - q.n || 0)) {
    if (!w.undone && store.recordTagMerge(x, w.tag, w.via)) t.db.run("UPDATE tag_merges SET created_at = ? WHERE alias = ?", w.at, x);
  }
  return now() !== before;
}
