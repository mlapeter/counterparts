/**
 * WHAT STANDS IN THE END, between two memories that disagree and of a memory
 * that gave way (builder C, 2027-01-01). Worked out each time from what was said
 * and not taken back, never from what this store happens to have at the moment,
 * so the same things said end the same on every computer, in whatever order they
 * come, and on one that reads the log from its start.
 *
 * BETWEEN TWO MEMORIES: the person's answer before a session's, a session's
 * before a dream's (and before what the engine worked out by itself). Between
 * equals, the one given later, by the moment it was given and not by when it
 * arrived: an answer from a computer that was away for weeks doesn't overturn a
 * later one. A clock that runs ahead counts as no later than when the account
 * took it. At one moment, the larger computer id.
 *
 * ONE THAT IS BEATEN IS KEPT, in the trail, with its reason: taken back is only
 * what somebody took back, by its name (`named.ts`). If the one that stands is
 * taken back, the one it beat stands again.
 *
 * OUT OF RECALL: as long as one thing that put it there stands. It names the
 * latest that took its place. What a store's own librarian put away is its own.
 */
import { createHash } from "node:crypto";

import { CORRECTED_REASON, SETTLE_ACTORS, SLOT_SOURCE, supersede, undo } from "../../reconsolidation.js";
import { band, changedFade } from "../../physics/index.js";
import { TWO, TWO_SOURCE, stillTwo, causesOf, causesStanding, coreWord, isBeaten, momentOf, nameInTrail, noteCause, sameName, settleBack } from "../named.js";
import type { SettleActor } from "../../reconsolidation.js";
import type { ContradictionRow, MemoryRow, Store } from "../../store/index.js";
import type { SettleHow } from "../../types.js";
import type { Cause, Name } from "../named.js";
import type { SyncTables } from "../tables.js";
import type { ComputerId, Instant, Ref } from "../types.js";

/** Made from its two memories, so every computer that finds the pair gives it one id. */
export function pairId(x: Ref, y: Ref): Ref {
  return `ctr_${createHash("sha256").update([x, y].sort().join(" ")).digest("hex").slice(0, 12)}`;
}

/** Who said so, in the store's own list. One of a newer build's counts as the engine's: nobody is promoted. */
export const actorOf = (said: string): SettleActor => SETTLE_ACTORS.find((a) => a === said) ?? "detector";
const rank = (actor: string): number => (actor === "owner" ? 2 : actor === "session" ? 1 : 0);

// ── two memories that disagree ──────────────────────────────────────────────

export interface Answer extends Name {
  readonly how: string;
  readonly holds: Ref | null;
  readonly over: Ref | null;
  readonly actor: string;
  readonly why: string | null;
}
/** One the trail has. */
interface Said extends Answer {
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

const sameAnswer = (x: Answer, y: Answer): boolean => x.how === y.how && x.holds === y.holds && x.over === y.over;
/** Is this the same settle, told again? Where a computer isn't known, what was answered must be the same too. */
export const sameSettle = (x: Answer, y: Answer): boolean => sameName(x, y) && ((x.computer !== null && y.computer !== null) || sameAnswer(x, y));

function beats(t: SyncTables, x: Answer, y: Answer): boolean {
  const key = (a: Answer): readonly (number | string)[] => [rank(a.actor), momentOf(t, a), a.computer ?? "", `${a.how} ${a.holds ?? ""}`];
  const [p, q] = [key(x), key(y)];
  const i = p.findIndex((v, n) => v !== q[n]);
  return i >= 0 && (p[i] as number) > (q[i] as number);
}

/** One heard of and not applied: in the trail as beaten, for `settleStands` to weigh. */
export function keepAnswer(t: SyncTables, pair: Ref, s: Answer, day: number): void {
  t.db.run(
    "INSERT INTO contradiction_settles (pair_id, action, how, holds, over, actor, actor_id, why, day, at, undone, detail) VALUES (?, 'settle', ?, ?, ?, ?, NULL, ?, ?, ?, 1, ?)",
    pair, s.how, s.holds, s.over, s.actor, s.why, day, s.at, JSON.stringify({ first: { at: s.at, computer: s.computer }, beaten: true }),
  );
}

/** A memory that may be touched: not on a delete, nor erased. */
const isHere = (store: Store, id: Ref): boolean => store.row(id) !== undefined && store.holdState(id) === null && !store.isErased(id);

/** The pair these two are, made if need be: also when one of them never came here, or is erased. */
export function pairFor(store: Store, t: SyncTables, id: Ref, a: Ref, b: Ref, source: string, at: Instant): Ref {
  const there = store.contradictionBetween(a, b);
  if (there !== undefined) return there.id;
  // Withdrawn here, which its author hadn't heard: the answer stands, under an id of its own.
  const name = store.contradiction(id) === undefined ? id : pairId(`${id}.${String(at)}`, `${a}.${b}`);
  if (isHere(store, a) && isHere(store, b)) return store.flagContradiction({ id: name, x: a, y: b, source, day: store.livedDay() }).id;
  t.db.run(
    "INSERT INTO contradictions (id, a, b, state, source, flagged_day, created_at, updated_at) VALUES (?, ?, ?, 'unsettled', ?, ?, ?, ?)",
    name, a, b, source, store.livedDay(), at, at,
  );
  return name;
}

export interface Settled {
  /** It changed what the store holds. */
  readonly changed: boolean;
  /** Said and now beaten by another answer, and the one that stands. */
  readonly beaten: Answer | null;
  readonly stands: Answer | null;
  /** The store's own door said no. */
  readonly refused?: string;
}

/** Bring the store to the answer that stands between these two. Whether each of them is in recall is asked next (`outStands`). */
export function settleStands(store: Store, t: SyncTables, x: Ref, y: Ref): Settled {
  const said = saidOf(t, x, y);
  const now = said.find((s) => s.stands) ?? null;
  const best = said.filter((s) => s.counts).reduce<Said | null>((m, s) => (m === null || beats(t, s, m) ? s : m), null);
  if (now === best) return { changed: false, beaten: null, stands: now };
  if (now !== null) {
    const pair = store.contradiction(now.pair);
    const back = undo(store, { pair: pair?.via ?? now.pair, actor: "detector", why: null });
    if (!back.ok) return { changed: false, beaten: null, stands: now, refused: back.reason };
    // Beaten, not taken back; and its undo is nobody's.
    if (now.counts) t.db.run("UPDATE contradiction_settles SET detail = json_set(detail, '$.beaten', json('true')) WHERE seq = ?", now.seq);
    t.db.run("DELETE FROM contradiction_settles WHERE action = 'undo' AND pair_id = ? AND json_extract(detail, '$.undoes') = ? AND actor = 'detector'", now.pair, now.seq);
  }
  if (best !== null) {
    const pair = pairFor(store, t, best.pair, x, y, "settle", best.at);
    apply(store, t, pair, best);
    t.db.run("DELETE FROM contradiction_settles WHERE seq = ?", best.seq);
  }
  return { changed: true, beaten: now !== null && now.counts && best !== null && !sameAnswer(now, best) ? now : null, stands: best };
}

/** Through the one door every settle goes by (`reconsolidation.ts#supersede`): its effect here is this store's own arithmetic. */
function apply(store: Store, t: SyncTables, id: Ref, s: Said): void {
  const pair = store.contradiction(id) as ContradictionRow;
  // Closed through another's settle: it has an answer of its own now.
  if (pair.state === "settled") t.db.run("UPDATE contradictions SET state = 'unsettled', how = NULL, via = NULL, settled_day = NULL WHERE id = ?", id);
  const [holds, over] = [s.holds ?? pair.b, s.over ?? pair.a];
  const both = [holds, over].every((m) => isHere(store, m));
  const out = both ? supersede(store, { holds, over, how: s.how as SettleHow, source: "settle", actor: actorOf(s.actor), why: s.why, pair: store.contradiction(id) as ContradictionRow }) : null;
  if (out?.ok !== true) {
    // Its own computer allowed it, and here a guard doesn't or the other memory is gone: the answer stands all the same, with what it does to the one that gives way.
    const row = s.over === null ? undefined : store.row(s.over);
    const live = row !== undefined && isHere(store, row.id);
    const cut = live && s.how === "changed" ? changedFade(store.physicsOf(row.id), store.livedDay()) : null;
    const goes = live && s.how === "corrected" && row.archived === 0;
    store.settleContradiction({
      pairId: id, how: s.how, holds: s.holds, over: s.over, actor: actorOf(s.actor), actorId: null, why: s.why, day: store.livedDay(),
      fade: cut === null ? null : { id: (row as MemoryRow).id, fade: cut.fade },
      archive: goes ? { id: (row as MemoryRow).id, reason: CORRECTED_REASON } : null,
      detail: {
        ...(out === null ? {} : { refusedHere: out.reason }),
        ...(cut === null ? {} : { fade: { id: (row as MemoryRow).id, factor: cut.factor, before: cut.before, after: cut.after } }),
        ...(goes ? { archived: (row as MemoryRow).id, archivedReason: CORRECTED_REASON } : {}),
      },
    });
  }
  t.db.run(
    "UPDATE contradiction_settles SET at = ?, actor = ?, detail = json_set(detail, '$.first', json(?)) WHERE seq = (SELECT MAX(seq) FROM contradiction_settles WHERE pair_id = ? AND action = 'settle')",
    s.at, s.actor, JSON.stringify({ at: s.at, computer: s.computer }), id,
  );
}

// ── questions nobody has answered ───────────────────────────────────────────

/**
 * A question on a memory is answered by what settles over that memory after it
 * was asked (`reconsolidation.ts#supersede`). A settle that arrives, one taken
 * back and a question that comes late all end there. The engine's own proposals
 * have their own way.
 */
export function questionsOn(store: Store, t: SyncTables, x: Ref): void {
  const pairs = t.db.all<ContradictionRow>("SELECT * FROM contradictions WHERE (a = ? OR b = ?) AND (state = 'unsettled' OR (state = 'settled' AND via IS NOT NULL))", x, x);
  for (const q of pairs) {
    if (q.source === SLOT_SOURCE) continue;
    if (q.source === TWO_SOURCE && !stillTwo(t, q.id)) {
      t.db.run("UPDATE contradictions SET state = 'withdrawn', how = NULL, via = NULL, settled_day = NULL WHERE id = ?", q.id);
      continue;
    }
    const answer = [q.a, q.b]
      .flatMap((m) => t.db.all<{ id: string; how: string; at: number; detail: string }>("SELECT c.id, c.how, s.at, s.detail FROM contradictions c JOIN contradiction_settles s ON s.pair_id = c.id AND s.action = 'settle' AND s.undone = 0 WHERE c.state = 'settled' AND c.via IS NULL AND c.over = ? AND c.how != 'open' AND c.id != ?", m, q.id))
      .map((s) => ({ ...s, at: momentOf(t, nameInTrail(s)) }))
      .filter((s) => s.at >= q.created_at)
      .sort((p, r) => p.at - r.at || (p.id < r.id ? -1 : 1))[0];
    if (answer === undefined ? q.state === "unsettled" : q.via === answer.id) continue;
    t.db.run("UPDATE contradictions SET state = ?, how = ?, via = ?, settled_day = ? WHERE id = ?", answer === undefined ? "unsettled" : "settled", answer?.how ?? null, answer?.id ?? null, answer === undefined ? null : store.livedDay(), q.id);
  }
}

// ── a memory that gave way ──────────────────────────────────────────────────

export interface Out {
  readonly changed: boolean;
  /** Two replacements made apart: the one that lost its place, and the one that has it. */
  readonly beaten: Cause | null;
  readonly stands: Cause | null;
}

/** Put this memory where what stands says: out of recall, naming what took its place, or back in it. */
export function outStands(store: Store, t: SyncTables, old: Ref): Out {
  const row = store.row(old);
  if (row === undefined || !isHere(store, old)) return { changed: false, beaten: null, stands: null };
  const known = causesOf(t, old);
  const standing = causesStanding(store, t, old);
  for (const c of standing) if (!known.includes(c)) noteCause(t, old, c);
  const successors = [...new Set(standing.flatMap((c) => c.by ?? []))].filter((b) => store.row(b) !== undefined && !store.isErased(b) && b !== old);
  twoSuccessors(store, t, old, standing, successors);
  const last = [...standing].reverse().find((c) => c.by !== null) ?? standing.at(-1) ?? null;
  // One on a delete, or erased by now, is still what took its place, as it is where the delete came after.
  const by = last === null || last.by === null || store.row(last.by) === undefined ? null : last.by;
  const corrected = t.db.get("SELECT 1 FROM contradictions WHERE state = 'settled' AND via IS NULL AND how = 'corrected' AND over = ?", old) !== undefined;
  const why = last?.why ?? (corrected ? CORRECTED_REASON : null);
  const was = row.archived === 1 ? standing.find((c) => c.by !== null && c.by === row.superseded_by) ?? null : null;
  const done = { changed: true, beaten: was !== null && last !== null && was.by !== last.by ? was : null, stands: last };
  if (why === null) {
    // Back: only what one of these had taken out. Anything else that holds it back is this store's own.
    if (row.archived !== 1 || (row.archived_reason !== CORRECTED_REASON && !known.some((c) => c.why === row.archived_reason))) return { ...done, changed: false };
    const back = store.restoreSuperseded(old, row.archived_reason ?? "");
    coreStands(store, t, old);
    return { ...done, changed: back };
  }
  if (row.archived === 1 && row.superseded_by === by) return { ...done, changed: false };
  // Put away by this store itself, and now by somebody as well: theirs is the reason.
  if (row.archived === 1) store.restoreSuperseded(old, row.archived_reason ?? "");
  const at = last?.at ?? store.now();
  if (by !== null && isHere(store, by)) store.supersedeInto(old, by, why, { authoredAt: at });
  else store.archive(old, why, { authoredAt: at });
  if (by !== null && !isHere(store, by)) t.db.run("UPDATE memories SET superseded_by = ? WHERE id = ?", by, old);
  return done;
}

/**
 * Two memories took one's place, apart: both are kept, and are a question for as
 * long as both stand, asked when the later of the two was made. Every computer
 * finds it by itself, so it never travels.
 */
function twoSuccessors(store: Store, t: SyncTables, old: Ref, standing: readonly Cause[], successors: readonly Ref[]): void {
  const had = JSON.parse(t.get(`${TWO}${old}`) ?? "[]") as Ref[];
  const since = (x: Ref): Instant => Math.max(...standing.filter((c) => c.by === x).map((c) => momentOf(t, c)));
  const want = successors.flatMap((x, i) => successors.slice(i + 1).map((y) => ({ id: pairId(x, y), x, y, at: Math.max(since(x), since(y)) })));
  if (want.length > 0 || had.length > 0) t.set(`${TWO}${old}`, want.length === 0 ? null : JSON.stringify(want.map((w) => w.id)));
  for (const { id, x, y, at } of want) {
    if (store.contradictionBetween(x, y) === undefined && isHere(store, x) && isHere(store, y)) {
      if (store.contradiction(id) === undefined) store.flagContradiction({ id, x, y, source: TWO_SOURCE, day: store.livedDay() });
      else t.db.run("UPDATE contradictions SET state = 'unsettled', how = NULL, via = NULL, settled_day = NULL WHERE id = ? AND state = 'withdrawn'", id);
    }
    t.db.run("UPDATE contradictions SET created_at = ? WHERE id = ? AND source = ? AND created_at != ?", at, id, TWO_SOURCE, at);
  }
  for (const x of new Set([...had.flatMap((id) => store.contradiction(id)?.a ?? []), ...want.map((w) => w.x)])) questionsOn(store, t, x);
}
// ── its place in the core ───────────────────────────────────────────────────

/**
 * Somebody kept it in the core, or let it go, and a settle over it takes it out
 * (`reconsolidation.ts#supersede`): whichever was said later, as on one computer,
 * whatever order the two came in. With nobody's word each store goes by its own
 * count, and this does nothing.
 */
export function coreStands(store: Store, t: SyncTables, id: Ref): boolean {
  const word = coreWord(t, id);
  const row = store.row(id);
  if (word === null || row === undefined || row.archived === 1 || !isHere(store, id)) return false;
  const over = t.db
    .all<{ at: number; detail: string }>("SELECT s.at, s.detail FROM contradictions c JOIN contradiction_settles s ON s.pair_id = c.id AND s.action = 'settle' AND s.undone = 0 WHERE c.state = 'settled' AND c.via IS NULL AND c.over = ? AND c.how != 'open'", id)
    .map((s) => momentOf(t, nameInTrail(s)));
  const into = word.kept && !over.some((at) => at > momentOf(t, word));
  if (into === (row.promoted_identity === 1)) return false;
  const day = store.livedDay();
  store.updatePhysics(id, into ? { promotedIdentity: true } : { promotedIdentity: false, lastUsedDay: Math.max(row.last_used_day, day) });
  store.setBand(id, band(store.physicsOf(id), day), day);
  return true;
}

// ── whose it was ────────────────────────────────────────────────────────────

/** Was this said here? Then the person is told when another takes its place. In a move-in there is no other side to tell them. */
export function saidHere(t: SyncTables, n: Name): boolean {
  const me: ComputerId | null = t.computer();
  return n.computer === null || n.computer === me || (t.log() ?? "").startsWith("log_merge_");
}
