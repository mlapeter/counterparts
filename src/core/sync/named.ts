/**
 * WHICH ONE IS MEANT (2027-01-01). A settle, a replacement and an archive each
 * have a NAME: the moment they were made and the computer that made them. An
 * undo says the name of the one it takes back, so it never hits another that
 * was made since, or apart. A row read again from a store (`merge/rows.ts`) is
 * a new entry by whoever reads it, and keeps the name the first one had (`first`).
 *
 * `computer` null: made before its store synced, so nobody knows. Such a name
 * is told apart by its moment and its two memories: a store that began as a copy of another has the same ones.
 *
 * WHAT IS TAKEN BACK IS TAKEN BACK FOR GOOD, whatever order the two come in: the
 * names are kept with the store, not with the log it follows.
 *
 * Ids, moments and reasons. A reason somebody wrote goes with the erase of either of the two (`forgetStands`, `blankCauses`).
 */
import { mergeDayArchive } from "./defaults.js";
import { NO_LONGER_KEPT } from "./kinds.js";
import { dropWord, lastWord, noteWord, wordsOn } from "./last-word.js";
import { noteTags } from "./tag-words.js";
import { correctedOrChanged } from "../store/joined-copies.js";
import type { Db } from "../store/db.js";
import type { ContradictionRow, MemoryRow, Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { ActionDraft, AnyAction, ComputerId, Instant, Ref } from "./types.js";

export interface Name {
  readonly at: Instant;
  readonly computer: ComputerId | null;
}
/** A name as it was first given, and when the account took it if its moment was still to come: a clock that runs ahead. */
export interface First extends Name {
  readonly came?: Instant;
}

export const sameName = (x: Name, y: Name): boolean => x.at === y.at && (x.computer === y.computer || x.computer === null || y.computer === null);

/** The name of what this entry did. */
export function nameOf(a: AnyAction): Name {
  const first = (a.payload as { readonly first?: First } | null)?.first;
  return first === undefined ? { at: a.at, computer: a.computer } : { at: first.at, computer: first.computer };
}

/** Out of recall: what put it there. `by` null: nothing took its place. */
export interface Cause extends Name {
  readonly by: Ref | null;
  readonly why: string;
}

const pairKey = (x: Ref, y: Ref): string => `stand.back.${[x, y].sort().join(".")}`;
const endedKey = (x: Ref, y: Ref): string => `stand.ended.${[x, y].sort().join(".")}`;
const outKey = (old: Ref): string => `${OUT}${old}`;
const backKey = (old: Ref): string => `stand.in.${old}`;
const cameKey = (n: Name): string => `stand.came.${String(n.at)}.${n.computer ?? ""}`;
/** How the keys of what put a memory out of recall begin. */
export const OUT = "stand.out.";

const list = <T>(t: SyncTables, key: string): T[] => JSON.parse(t.get(key) ?? "[]") as T[];

// ── settles ─────────────────────────────────────────────────────────────────

/** Was this settle of these two taken back? */
export const settleBack = (t: SyncTables, x: Ref, y: Ref, n: Name): boolean => list<Name>(t, pairKey(x, y)).some((b) => sameName(b, n));
function noteSettleBack(t: SyncTables, x: Ref, y: Ref, n: Name): void {
  const had = list<Name>(t, pairKey(x, y));
  if (!had.some((b) => b.at === n.at && b.computer === n.computer)) t.set(pairKey(x, y), JSON.stringify([...had, { at: n.at, computer: n.computer }]));
}

export interface Answer extends Name {
  readonly how: string;
  readonly holds: Ref | null;
  readonly over: Ref | null;
  readonly actor: string;
  readonly why: string | null;
}
/** One the trail has. */
export interface Said extends Answer {
  readonly seq: number;
  readonly pair: Ref;
  /** Not taken back. */
  readonly counts: boolean;
  /** It is what the store holds now. */
  readonly stands: boolean;
}

interface Row {
  seq: number; pair_id: string; how: string; holds: string | null; over: string | null; actor: string; why: string | null; at: number; undone: number; detail: string;
}
/** Every settle of these two the trail has, whichever pair it was made under. */
export function saidOf(t: SyncTables, x: Ref, y: Ref): Said[] {
  return t.db
    .all<Row>("SELECT s.* FROM contradiction_settles s JOIN contradictions c ON c.id = s.pair_id WHERE s.action = 'settle' AND ((c.a = ? AND c.b = ?) OR (c.a = ? AND c.b = ?)) ORDER BY s.seq", x, y, y, x)
    .map((r) => {
      const name = nameInTrail(r);
      return { ...name, seq: r.seq, pair: r.pair_id, how: r.how, holds: r.holds, over: r.over, actor: r.actor, why: r.why, stands: r.undone === 0, counts: (r.undone === 0 || isBeaten(r.detail)) && !settleBack(t, x, y, name) };
    });
}

/** An answer about a pair that ended, without its reason. `stands`: it was the one that stood. */
export interface Ended extends Omit<Answer, "why"> {
  readonly stands: boolean;
}
/**
 * AN ANSWER ABOUT TWO MEMORIES ENDS WITH THE ERASE OF EITHER (2027-01-02; K-17): the pair goes, and with it who had said
 * what. One it had beaten would then stand, told by a computer that was away. So what was answered is noted here, by ids,
 * and what still waits to be sent of it, and stood no more, is not sent. Where the erased one had changed or corrected
 * the other that stays so, and the pair with it: nothing ended. Before its rows are cleaned; afterwards there is nothing to note.
 */
export function noteEnded(t: SyncTables, id: Ref): void {
  for (const p of t.db.all<ContradictionRow>("SELECT * FROM contradictions WHERE a = ? OR b = ?", id, id)) {
    if (leftStanding(t, p, [id])) continue;
    const said = saidOf(t, p.a, p.b).filter((s) => s.counts);
    if (said.length === 0) continue;
    t.set(endedKey(p.a, p.b), JSON.stringify(said.map(({ at, computer, how, holds, over, actor, stands }): Ended => ({ at, computer, how, holds, over, actor, stands }))));
    const waits = t.notGone(["settle"]).filter((r) => {
      const a = JSON.parse(r.action) as AnyAction;
      const q = a.payload as { readonly a: Ref; readonly b: Ref } | null;
      return q !== null && [t.here(q.a), t.here(q.b)].sort().join() === [p.a, p.b].sort().join() && !said.some((s) => s.stands && sameName(s, nameOf(a)));
    });
    t.takeOut(waits, null);
  }
}
/** What the erased one of these had changed or corrected, and that stands: it stays so. */
export const leftStanding = (t: SyncTables, p: ContradictionRow, erased: readonly Ref[]): boolean =>
  p.state === "settled" && p.via === null && erased.length === 1 && erased.some((id) => correctedOrChanged(p, id)) && saidOf(t, p.a, p.b).some((s) => s.stands && s.pair === p.id);
export const endedOf = (t: SyncTables, x: Ref, y: Ref): readonly Ended[] => list<Ended>(t, endedKey(x, y)).filter((e) => !settleBack(t, x, y, e));
/** Every pair that ended so, with what was answered. */
export const allEnded = (t: SyncTables): { readonly x: Ref; readonly y: Ref; readonly was: readonly Ended[] }[] =>
  t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key >= 'stand.ended.' AND key < 'stand.ended/'").map(({ key }) => {
    const [x, y] = key.slice("stand.ended.".length).split(".") as [Ref, Ref];
    return { x, y, was: endedOf(t, x, y) };
  });

/** Every settle that was taken back, by its two memories. */
export const settlesBack = (t: SyncTables): { readonly x: Ref; readonly y: Ref; readonly names: readonly Name[] }[] =>
  t.db.all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE key >= 'stand.back.' AND key < 'stand.back/'").map((r) => {
    const [x, y] = r.key.slice("stand.back.".length).split(".") as [Ref, Ref];
    return { x, y, names: JSON.parse(r.value) as Name[] };
  });

/**
 * ONE MEMORY UNDER TWO NAMES: what was noted under `other` before it came here (an undo is heard of before what it takes
 * back can land) is about `here` now. Called as the two become one.
 */
export function carryNotes(t: SyncTables, other: Ref, here: Ref): void {
  for (const { key, value } of t.db.all<{ key: string; value: string }>(
    "SELECT key, value FROM sync_state WHERE ((key >= 'stand.back.' AND key < 'stand.back/') OR (key >= 'stand.ended.' AND key < 'stand.ended/') OR (key >= 'stand.in.' AND key < 'stand.in/') OR (key >= 'stand.out.' AND key < 'stand.out/')) AND (instr(key, ?) > 0 OR instr(value, ?) > 0)", other, JSON.stringify(other),
  )) {
    const two = /^stand\.(?:back|ended)\./.exec(key)?.[0];
    const ids = two === undefined ? null : (key.slice(two.length).split(".") as [Ref, Ref]).map((x) => (x === other ? here : x));
    const to = ids !== null ? (two === "stand.back." ? pairKey : endedKey)(ids[0] as Ref, ids[1] as Ref) : key.endsWith(`.${other}`) ? `${key.slice(0, -other.length)}${here}` : key;
    const said = (JSON.parse(value) as Record<string, unknown>[]).map((x) => ({ ...x, ...Object.fromEntries(["by", "holds", "over"].filter((k) => x[k] === other).map((k) => [k, here])) }));
    t.set(key, null);
    const had = list<Record<string, unknown>>(t, to);
    t.set(to, JSON.stringify([...had, ...said.filter((x) => !had.some((h) => JSON.stringify(h) === JSON.stringify(x)))]));
  }
}

/** What a pair's source says when a settle made the pair, and nobody had asked. */
export const MADE_BY_A_SETTLE: ReadonlySet<string> = new Set(["settle", "write", "fulfilled", "dream-merge", "reminder-moved", "fold", "interference", "retell"]);

/** And when a core memory gave way to what had built up against it (`revision.ts`). */
export const PRESSURE_SOURCE = "pressure";

// ── out of recall, and back ─────────────────────────────────────────────────

/** What took its place is asked only where a computer isn't known: a chain is told by the next in it that goes (`merge/rows.ts`), and is the same one. */
const sameCause = (x: Name & { readonly by: Ref | null }, y: Name & { readonly by: Ref | null }): boolean => sameName(x, y) && (x.by === y.by || (x.computer !== null && y.computer !== null));

export const causesOf = (t: SyncTables, old: Ref): readonly Cause[] => list<Cause>(t, outKey(old));
export function noteCause(t: SyncTables, old: Ref, c: Cause): void {
  const had = list<Cause>(t, outKey(old));
  const known = had.find((x) => sameCause(x, c));
  // The same one, told by a computer that no longer had what took its place, and now by one that does.
  if (known !== undefined && (known.by !== null || c.by === null)) return;
  t.set(outKey(old), JSON.stringify([...had.filter((x) => x !== known), { at: c.at, computer: c.computer, by: c.by, why: c.why }]));
}
/** This one is erased: what somebody wrote about why another gave way to it goes, here as on the other's row (`tables.ts#blankReasonsOn`). */
export function blankCauses(db: Db, by: Ref, free: (why: string) => boolean): void {
  if (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sync_state'") === undefined) return;
  for (const { key, value } of db.all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE key >= 'stand.out.' AND key < 'stand.out/' AND instr(value, ?) > 0", JSON.stringify(by))) {
    const had = JSON.parse(value) as Cause[];
    db.run("UPDATE sync_state SET value = ? WHERE key = ?", JSON.stringify(had.map((c) => (c.by === by && free(c.why) ? { ...c, why: NO_LONGER_KEPT } : c))), key);
  }
}
/** The same reasons as they are noted here: of which memory, and out with one that says an erased memory's words. */
export function causeReasons(db: Db): { readonly of: Ref; readonly why: string; takeOut(to: string): void }[] {
  if (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sync_state'") === undefined) return [];
  const read = (key: string): Cause[] => JSON.parse(db.get<{ value: string }>("SELECT value FROM sync_state WHERE key = ?", key)?.value ?? "[]") as Cause[];
  return db.all<{ key: string }>("SELECT key FROM sync_state WHERE key >= 'stand.out.' AND key < 'stand.out/'").flatMap(({ key }) =>
    read(key).map(({ why }) => ({
      of: key.slice(OUT.length),
      why,
      takeOut: (to) => void db.run("UPDATE sync_state SET value = ? WHERE key = ?", JSON.stringify(read(key).map((c) => (c.why === why ? { ...c, why: to } : c))), key),
    })));
}
/** Taken back. `why`: only one that went for that reason, for a settle's own name on both its memories. */
type Back = Name & { readonly by: Ref | null; readonly why?: string; /** Said by this entry of its own, still to send: its id. */ readonly unsent?: string };
export const causeBack = (t: SyncTables, old: Ref, c: Back): boolean => list<Back>(t, backKey(old)).some((b) => sameCause(b, c) && (b.why === undefined || b.why === c.why));
export function noteCauseBack(t: SyncTables, old: Ref, c: Back): void {
  const had = list<Back>(t, backKey(old));
  const known = had.find((x) => x.at === c.at && x.computer === c.computer && x.by === c.by && x.why === c.why);
  if (known !== undefined && (known.unsent === undefined || c.unsent !== undefined)) return;
  t.set(backKey(old), JSON.stringify([...had.filter((x) => x !== known), { at: c.at, computer: c.computer, by: c.by, ...(c.why === undefined ? {} : { why: c.why }), ...(c.unsent === undefined ? {} : { unsent: c.unsent }) }]));
}
/** Its entry was taken out of the queue: the rows, read again, say it. */
const NEVER_SENT = "mrg_taken-out";
/** Known to the others as taken back, or on its way as it was done: not only read from the rows, which are being read again. */
export const backIsTold = (t: SyncTables, old: Ref, c: Back): boolean => list<Back>(t, backKey(old)).some((b) => sameCause(b, c) && (b.why === undefined || b.why === c.why) && b.unsent?.startsWith("mrg_") !== true);
/** The log took it. */
export function noteBackSent(t: SyncTables, a: AnyAction): void {
  const p = a.payload as { readonly old?: Ref; readonly by?: Ref | null; readonly of?: Name } | null;
  if (a.kind === "supersede.undo" && p?.old !== undefined && p.of !== undefined) noteCauseBack(t, t.here(p.old), { at: p.of.at, computer: p.of.computer, by: p.by == null ? null : t.here(p.by) });
}
/** A settle is taken back. Where its other memory stayed on its computer, it came as an archive under the same name (`merge/rows.ts`). */
export function noteSettleUndone(t: SyncTables, x: Ref, y: Ref, n: Name): void {
  noteSettleBack(t, x, y, n);
  for (const m of [x, y]) noteCauseBack(t, m, { ...n, by: null, why: CORRECTED });
}

/** The question two successors of one memory are (`handlers/two-kept.ts`): its source, and where each memory's are kept. */
export const TWO_SOURCE = "sync";
export const TWO = "stand.two.";
/** Does anything still have two successors that these are? */
export const stillTwo = (t: SyncTables, id: Ref): boolean => t.db.get("SELECT 1 FROM sync_state WHERE key >= 'stand.two.' AND key < 'stand.two/' AND instr(value, ?) > 0", id) !== undefined;
/** A memory is erased: what put it away, and what took its place, is asked no more. */
export function forgetStands(t: SyncTables, id: Ref): void {
  noteEnded(t, id);
  const pairs = list<Ref>(t, `${TWO}${id}`);
  for (const key of [`${TWO}${id}`, outKey(id), backKey(id), coreKey(id)]) t.set(key, null);
  for (const p of pairs) if (!stillTwo(t, p)) t.db.run("UPDATE contradictions SET state = 'withdrawn', how = NULL, via = NULL, settled_day = NULL WHERE id = ? AND source = ? AND (state = 'unsettled' OR via IS NOT NULL)", p, TWO_SOURCE);
}

// ── when ────────────────────────────────────────────────────────────────────

/** The account took it, or had taken it, at `came`: before the moment it says, where its clock ran ahead. */
export function noteCame(t: SyncTables, n: Name, came: Instant | null | undefined): void {
  if (came === null || came === undefined || came >= n.at || came >= Number(t.get(cameKey(n)) ?? Infinity)) return;
  t.set(cameKey(n), String(came));
}
/** When it counts as made: when it says, and never later than the account took it. */
export const momentOf = (t: SyncTables, n: Name): Instant => Math.min(n.at, Number(t.get(cameKey(n)) ?? Infinity));
/**
 * AN ANSWER HEARD FROM THIS LOG, and why, is known there: it isn't told again from the row here. What its reason quotes may
 * have been erased here before it came, and then nothing here could tell, and the words would go back in after their erase.
 * Under `told.`, which goes with the log (`tables.ts#follow`): another one is told everything.
 */
const heardKey = (n: Name): string => `told.answer.${String(n.at)}.${n.computer ?? ""}`;
export const noteHeard = (t: SyncTables, n: Name): void => t.set(heardKey(n), "1");
export const heardHere = (t: SyncTables, d: ActionDraft): boolean =>
  d.kind === "settle" && d.payload.why !== null && d.payload.first !== undefined && t.get(heardKey(d.payload.first)) !== undefined;

/** As it goes in an entry made from a row. */
export function firstOf(t: SyncTables, n: Name): First {
  const came = momentOf(t, n);
  return { at: n.at, computer: n.computer, ...(came < n.at ? { came } : {}) };
}

/**
 * THIS COMPUTER'S OWN, WRITTEN DOWN AS IT IS QUEUED (`tables.ts#enqueue`): what it put out of recall, what it took back,
 * and, on the settle's own row, whose it is.
 */
export function noteOwn(t: SyncTables, a: AnyAction): void {
  if (a.payload === null) return;
  const p = a.payload as unknown as Record<string, unknown>;
  const id = (k: string): Ref => t.here(p[k] as Ref);
  const by = typeof p["by"] === "string" ? id("by") : null;
  const of = p["of"] as Name | undefined;
  noteCame(t, nameOf(a), (p["first"] as First | undefined)?.came);
  if (a.kind === "supersede") noteCause(t, id("old"), { ...nameOf(a), by, why: p["reason"] as string });
  if (a.kind === "archive") noteCause(t, id("id"), { ...nameOf(a), by: null, why: p["reason"] as string });
  if (a.kind === "supersede.undo" && of !== undefined) noteCauseBack(t, id("old"), { ...of, by, unsent: a.id });
  if (a.kind === "settle.undo" && of !== undefined) noteSettleUndone(t, id("a"), id("b"), of);
  noteTags(t, a, null);
  noteCoreWord(t, a, null);
  if (a.kind === "settle" && p["first"] === undefined) {
    t.db.run("UPDATE contradiction_settles SET detail = json_set(detail, '$.first', json(?)) WHERE pair_id = ? AND action = 'settle' AND at = ? AND json_extract(detail, '$.first') IS NULL", JSON.stringify(nameOf(a)), id("pair"), a.at);
  }
}

// ── the core ────────────────────────────────────────────────────────────────

const coreKey = (id: Ref): string => `last.core.${id}`;
/** Somebody's word on a memory's place in the core (`mark.core`): said here (`seq` null), sent, or come. */
export function noteCoreWord(t: SyncTables, a: AnyAction, seq: number | null): void {
  if (a.kind !== "mark.core" || a.payload === null) return;
  const p = a.payload as { readonly id: Ref; readonly action: string };
  noteWord(t, coreKey(t.here(p.id)), a, p.action === "demoted" ? "out" : "in", seq);
}
/** The one that stands: which, and whether it keeps it there. */
export function coreWord(t: SyncTables, id: Ref): (Name & { readonly id: string; readonly kept: boolean }) | null {
  const word = lastWord(t, wordsOn(t, coreKey(id)));
  return word === null ? null : { at: word.at, computer: word.computer, id: word.id, kept: word.says === "in" };
}

/**
 * One of its own that never went is taken out of the queue (`tables.ts#takeOut`), to be read again from the rows or not to
 * go at all. So it was never said: no word of it stands, and a memory brought back here is still to be told.
 */
export function unnoteOwn(t: SyncTables, a: { readonly id: string; readonly kind: string; readonly payload: unknown }): void {
  // Only these leave such a word, and a range of keys is found by the index: a queue of thousands comes by here.
  if (a.kind === "mark.core" || a.kind === "tag.merge") for (const { key } of t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key >= 'last.' AND key < 'last/' AND instr(value, ?) > 0", a.id)) dropWord(t, key, a.id);
  const p = a.payload as { readonly old?: Ref } | null;
  if (a.kind !== "supersede.undo" || p?.old === undefined) return;
  const old = t.here(p.old);
  const had = list<Back>(t, backKey(old));
  // Taken back all the same: the cause doesn't stand again here.
  if (had.some((b) => b.unsent === a.id)) t.set(backKey(old), JSON.stringify(had.map((b) => (b.unsent === a.id ? { ...b, unsent: NEVER_SENT } : b))));
}

// ── read off a store's own rows ─────────────────────────────────────────────

/** The name in a settle's own row. Without one it was made here before this store synced, or is a copy of another store's. */
export function nameInTrail(row: { readonly at: number; readonly detail: string }): Name {
  const first = (JSON.parse(row.detail) as { first?: Name }).first;
  return first === undefined ? { at: row.at, computer: null } : { at: first.at, computer: first.computer };
}
/** A settle that another beat: undone in the store, and by nobody. */
export const isBeaten = (detail: string): boolean => (JSON.parse(detail) as { beaten?: boolean }).beaten === true;

/** `reconsolidation.ts#CORRECTED_REASON`, spelled here because the store reads this file. */
const CORRECTED = "corrected";
/** What its row says put it there, when nothing was written down of it: before this store synced, or in a store that doesn't. */
export function causeInRow(store: Pick<Store, "versions">, row: MemoryRow): Cause | null {
  if (row.archived !== 1 || row.archived_reason === null) return null;
  const why = row.archived_reason;
  if (row.superseded_by === null) return why === CORRECTED || mergeDayArchive(why) !== "travels" ? null : { at: row.updated_at ?? row.created_at ?? 0, computer: null, by: null, why };
  const at = [...store.versions(row.id)].sort((x, y) => y.seq - x.seq).find((v) => v.successor_id === row.superseded_by)?.archived_at;
  return { at: at ?? row.updated_at ?? 0, computer: null, by: row.superseded_by, why };
}

/** What gave way to this one before it came here. */
export const waitedFor = (t: SyncTables, by: Ref): readonly Ref[] =>
  t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key >= 'stand.out.' AND key < 'stand.out/' AND instr(value, ?) > 0", JSON.stringify(by)).map((r) => r.key.slice(OUT.length));

/**
 * A correction whose other memory is on a delete, or stays on its computer, is told as an archive too, under the settle's own
 * name (`merge/rows.ts`). Where that settle is beaten, the archive is: it is the same word.
 */
function settleBeaten(t: SyncTables, old: Ref, c: Cause): boolean {
  if (c.by !== null || c.why !== CORRECTED) return false;
  const beaten = t.db.all<{ at: number; detail: string }>("SELECT at, detail FROM contradiction_settles WHERE over = ? AND action = 'settle' AND how = ? AND undone = 1", old, CORRECTED).map(nameInTrail);
  const ended = allEnded(t).flatMap((e) => e.was.filter((s) => s.over === old && s.how === CORRECTED && !s.stands));
  return [...beaten, ...ended].some((s) => sameName(s, c));
}

/** What put it out of recall and stands, the latest last. */
export function causesStanding(store: Pick<Store, "versions" | "row">, t: SyncTables, old: Ref): readonly Cause[] {
  const known = causesOf(t, old);
  const row = store.row(old);
  const seen = row === undefined ? null : causeInRow(store, row);
  // One whose new memory hadn't come yet is in the row without it, under the cause's own moment: the same cause, not another.
  const told = (c: Cause, s: Cause): boolean => (s.by === null ? c.why === s.why && (c.by === null || c.at === s.at || store.row(c.by) === undefined) : c.by === s.by);
  const all = seen === null || known.some((c) => told(c, seen)) ? known : [...known, seen];
  return all.filter((c) => !causeBack(t, old, c) && !(known.includes(c) && settleBeaten(t, old, c))).sort((x, y) => momentOf(t, x) - momentOf(t, y) || ((x.computer ?? "") < (y.computer ?? "") ? -1 : (x.computer ?? "") > (y.computer ?? "") ? 1 : (x.by ?? "") < (y.by ?? "") ? -1 : 1));
}
