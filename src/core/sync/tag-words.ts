/**
 * TWO TAGS READ AS ONE, SAID ON SEVERAL COMPUTERS (`tag.merge`; builder C,
 * 2027-01-01). For each tag the last word in the log stands (`last-word.ts`).
 * But one word touches another: "a reads as b" and "b reads as a", said apart,
 * can't both hold, and the store refuses whichever comes second
 * (`wave2.ts#recordTagMerge`). So the store's merges are made from the words that
 * stand, in the log's order, each time one comes: the same on every computer,
 * and of two that can't both hold the earlier does, as on one computer.
 *
 * Tags come here as the store spells them (`normalizeTag`: `describe.ts`,
 * `marks.ts#tagMerge`). Nothing of the store's is loaded here: `tables.ts` loads
 * this file, and the store loads `tables.ts`.
 */
import { inLog, lastWord, noteWord, wordsOn } from "./last-word.js";
import { momentOf } from "./named.js";
import type { Store } from "../store/index.js";
import type { Word } from "./last-word.js";
import type { SyncTables } from "./tables.js";
import type { Action, AnyAction, Instant } from "./types.js";

const PREFIX = "last.tags.";
interface Says {
  readonly tag: string;
  readonly via: string;
  readonly undone: boolean;
}

/** Said here (`seq` null), sent, or come. */
export function noteTags(t: SyncTables, a: AnyAction, seq: number | null): void {
  if (a.kind !== "tag.merge" || a.payload === null) return;
  const p = (a as Action<"tag.merge">).payload as { alias: string } & Says;
  const says: Says = { tag: p.tag, via: p.via, undone: p.undone };
  noteWord(t, `${PREFIX}${p.alias}`, a, JSON.stringify(says), seq);
}

interface Standing extends Says {
  readonly alias: string;
  readonly word: Word;
}
/** The last word on each tag, in the log's order. */
function standing(t: SyncTables, counts: (w: Word) => boolean = () => true): Standing[] {
  return t.db
    .all<{ key: string }>("SELECT key FROM sync_state WHERE key >= ? AND key < ?", PREFIX, `${PREFIX}\uffff`)
    .flatMap(({ key }) => {
      const word = lastWord(t, wordsOn(t, key).filter(counts));
      return word === null ? [] : [{ alias: key.slice(PREFIX.length), word, ...(JSON.parse(word.says) as Says) }];
    })
    .sort((x, y) => inLog(x.word, y.word) || (x.alias < y.alias ? -1 : 1));
}

/** One from another computer. True: it changed what reads as what here. */
export function landTags(store: Store, t: SyncTables, a: Action<"tag.merge">, seq: number): boolean {
  noteTags(t, a, seq);
  const now = (): string => JSON.stringify(store.tagMerges().map((m) => [m.alias, m.tag]));
  const before = now();
  const all = standing(t);
  for (const x of all) store.undoTagMerge(x.alias);
  for (const x of all) {
    if (!x.undone && store.recordTagMerge(x.alias, x.tag, x.via)) t.db.run("UPDATE tag_merges SET created_at = ? WHERE alias = ?", momentOf(t, x.word), x.alias);
  }
  return now() !== before;
}

/** Joined by every word there is, and not in the store: undone while sync was off. `since`: when it went off. */
export function undoneApart(store: Store, t: SyncTables, since: Instant | null): (Says & { readonly alias: string; readonly at: Instant })[] {
  const here = new Set(store.tagMerges().map((m) => m.alias));
  const made = new Map<string, string>();
  const gone: (Says & { alias: string; at: Instant })[] = [];
  // What an earlier reading of the rows queued is being read again.
  for (const x of standing(t, (w) => w.seq !== null || !w.row)) {
    if (x.undone) continue;
    // One the store refuses, as it would close a ring, was never there to undo.
    let end: string | undefined = x.tag;
    for (const seen = new Set<string>(); end !== undefined && end !== x.alias && !seen.has(end); end = made.get(end)) seen.add(end);
    if (end === x.alias) continue;
    made.set(x.alias, x.tag);
    if (!here.has(x.alias)) gone.push({ alias: x.alias, tag: x.tag, via: x.via, undone: true, at: Math.max(since ?? 0, momentOf(t, x.word) + 1) });
  }
  return gone;
}
