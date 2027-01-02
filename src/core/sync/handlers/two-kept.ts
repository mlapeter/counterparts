/**
 * TWO MEMORIES TOOK ONE'S PLACE, APART (builder C, 2027-01-02): one corrected
 * on two computers that hadn't heard of each other, or replaced on both. One
 * computer never takes both, so which is right is a question: every computer
 * finds it by itself and gives it one id, and it never travels.
 *
 * Which of several `changed` is the latest state is no question: one computer
 * takes that twice as well.
 *
 * ONE QUESTION AT A TIME for one memory, however many took its place: the two
 * that did so first, and after an answer the next. One that was itself
 * corrected since is asked about as what it became. None between two that say
 * the same words, and none with one that is erased or on a delete: an undo brings
 * the question back.
 *
 * Worked out from what stands, at the end of each page and each time what waits
 * is tried again: an erase, an undo and an answer given here need say nothing.
 */
import { TWO, TWO_SOURCE, causesStanding, momentOf, nameInTrail } from "../named.js";
import { pairId, questionsOn } from "./stands.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { Instant, Ref } from "../types.js";

interface Took {
  readonly by: Ref;
  readonly at: Instant;
}
/** A settle that stands, of a pair it closed itself. */
const STANDS = "FROM contradictions c JOIN contradiction_settles s ON s.pair_id = c.id AND s.action = 'settle' AND s.undone = 0 WHERE c.state = 'settled' AND c.via IS NULL AND c.over IS NOT NULL AND c.holds IS NOT NULL";

/** What took this one's place and stands: what replaced it, and what it was corrected to. Of an erased one nothing is asked: not every computer knows. */
function tookIts(store: Store, t: SyncTables, old: Ref): readonly Took[] {
  if (store.isErased(old)) return [];
  return [
    ...causesStanding(store, t, old).flatMap((c) => (c.by === null || c.by === old ? [] : [{ by: c.by, at: momentOf(t, c) }])),
    ...t.db.all<{ by: Ref; at: number; detail: string }>(`SELECT c.holds AS by, s.at, s.detail ${STANDS} AND c.how = 'corrected' AND c.over = ?`, old).map((s) => ({ by: s.by, at: momentOf(t, nameInTrail(s)) })),
  ];
}

/** The ones with more than one, or that may have. */
function candidates(t: SyncTables): Ref[] {
  const more = t.db.all<{ id: Ref }>(
    `SELECT over AS id FROM contradictions WHERE state = 'settled' AND via IS NULL AND how = 'corrected' AND over IS NOT NULL GROUP BY over
     HAVING COUNT(*) > 1 OR EXISTS (SELECT 1 FROM sync_state WHERE key = 'stand.out.' || over)
     UNION SELECT substr(key, 11) FROM sync_state WHERE key >= 'stand.out.' AND key < 'stand.out/' AND instr(value, '},{') > 0`,
  );
  return more.map((r) => r.id);
}

/** What stands in its place in the end, in the order they took it. */
function inItsPlace(store: Store, t: SyncTables, old: Ref): readonly Took[] {
  const ends = new Map<Ref, Instant>();
  const seen = new Set<Ref>([old]);
  for (const at of seen) {
    for (const x of tookIts(store, t, at)) {
      if (!seen.has(x.by) && tookIts(store, t, x.by).length === 0) {
        if (store.row(x.by) !== undefined && !store.isErased(x.by) && store.holdState(x.by) === null) ends.set(x.by, Math.max(x.at, ends.get(x.by) ?? 0));
      } else seen.add(x.by);
    }
  }
  // Said to be the earlier state of another of them: no question is left about it.
  const earlier = (x: Ref): boolean => t.db.all<{ by: Ref }>(`SELECT c.holds AS by ${STANDS} AND c.how = 'changed' AND c.over = ?`, x).some((s) => ends.has(s.by));
  return [...ends].filter(([x]) => !earlier(x)).map(([by, at]) => ({ by, at })).sort((x, y) => x.at - y.at || (x.by < y.by ? -1 : 1));
}

const words = (store: Store, id: Ref): string => (store.row(id)?.body ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** The questions there are now: new ones asked, and one that is none any more withdrawn. */
export function askWhichIsRight(store: Store, t: SyncTables): void {
  const had = new Map(t.db.all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE key >= 'stand.two.' AND key < 'stand.two/'").map((r) => [r.key.slice(TWO.length), JSON.parse(r.value) as Ref[]]));
  const live = candidates(t).filter((old) => store.row(old) !== undefined && !store.isErased(old));
  if (had.size === 0 && live.length === 0) return;
  const all = live.map((old) => ({ old, took: inItsPlace(store, t, old) })).filter((g) => g.took.length > 1).sort((x, y) => y.took.length - x.took.length || (x.old < y.old ? -1 : 1));
  // One corrected twice whose corrections are among another's: one question, not two.
  const groups = all.filter((g, n) => !all.slice(0, n).some((m) => g.took.every((x) => m.took.some((y) => y.by === x.by))));
  const now = new Map(groups.map(({ old, took }) => [old, ask(store, t, old, took)]));
  for (const [old, pairs] of had) {
    if (!now.has(old)) t.set(`${TWO}${old}`, null);
    for (const id of pairs) if (now.get(old)?.includes(id) !== true) questionsOn(store, t, store.contradiction(id)?.a ?? "");
  }
}

/** The first two without an answer, and those before them that have one. */
function ask(store: Store, t: SyncTables, old: Ref, took: readonly Took[]): readonly Ref[] {
  const ids: Ref[] = [];
  const keep = (): void => {
    const value = ids.length === 0 ? null : JSON.stringify(ids);
    if (t.get(`${TWO}${old}`) !== value) t.set(`${TWO}${old}`, value);
  };
  for (const [j, y] of took.entries()) {
    for (const x of took.slice(0, j)) {
      if (words(store, x.by) === words(store, y.by)) continue;
      const id = pairId(x.by, y.by);
      const at = Math.max(x.at, y.at);
      const other = store.contradictionBetween(x.by, y.by);
      if (other !== undefined && other.source !== TWO_SOURCE) {
        if (other.state === "settled") continue;
        keep();
        return ids;
      }
      ids.push(id);
      keep();
      if (store.contradiction(id) === undefined) store.flagContradiction({ id, x: x.by, y: y.by, source: TWO_SOURCE, day: store.livedDay() });
      t.db.run("UPDATE contradictions SET state = 'unsettled', source = ?, how = NULL, via = NULL, settled_day = NULL WHERE id = ? AND state = 'withdrawn'", TWO_SOURCE, id);
      t.db.run("UPDATE contradictions SET created_at = ? WHERE id = ? AND source = ? AND created_at != ?", at, id, TWO_SOURCE, at);
      questionsOn(store, t, x.by);
      if (store.contradiction(id)?.state === "unsettled") return ids;
    }
  }
  keep();
  return ids;
}
