/** WHAT IS SAID AND CORRECTED: saves, corrections, replacements, archives, two that say one thing, a journal's additions, and what was settled. */
import { CORRECTED_REASON, undo, withdrawSlot } from "../../reconsolidation.js";
import { bringBackForgotten, higherSalience } from "../../bring-back.js";
import { FORGOTTEN_REASONS } from "../../recall/standing.js";
import { mergeDayArchive } from "../defaults.js";
import { SAME_SAID } from "../../store/joined-copies.js";
import { hashText } from "../../store/prose.js";
import { rowToSalience } from "../../store/operational.js";
import { meet, meetStarter } from "../merge/meet.js";
import { aboutOfRow, landAbout } from "./about.js";
import { asItStands, bear, byAnyName, metaHere, some } from "./birth.js";
import { STANDS_AGAIN, TWO_REPLACEMENTS, TWO_SETTLES, UNDO_UNKNOWN, UNDO_UNNAMED } from "../stand-news.js";
import { MADE_BY_A_SETTLE, TWO_SOURCE, causeBack, causesStanding, nameOf, noteCame, noteCause, noteCauseBack, noteHeard, noteSettleUndone, sameName, saidOf, settleBack, settlesBack, waitedFor } from "../named.js";
import { landFields, bornThere, noteBorn, ownLanded, ownSent } from "./land.js";
import { TAKEN_BACK, dropTakenBack, isRow, isWithdrawn, needing, noteWithdrawn, ownAfter, ownUnsettled } from "./order.js";
import { actorOf, coreStands, keepAnswer, outStands, pairFor, questionsOn, saidHere, sameSettle, settleStands, withEnded } from "./stands.js";
import { correctsDeleted, namedBefore } from "../deletes.js";
import type { ContradictionRow, Store } from "../../store/index.js";
import type { Handler, Outcome } from "../apply.js";
import type { Answer, Cause, Name } from "../named.js";
import type { SyncTables } from "../tables.js";
import type { Salience } from "../../types.js";
import type { AnyAction, Instant, Payloads, Ref } from "../types.js";

/** A memory saved on another computer (`save`): one that is here already (`merge/meet.ts`), or a new one (`birth.ts`). Builder D. */
export const save: Handler<"save"> = (sent) => {
  const ctx = asItStands(sent);
  const known = ctx.here(ctx.payload.memory.id);
  bornThere(ctx);
  const out = meetStarter(ctx) ?? byAnyName(ctx, () => meet(ctx) ?? bear(ctx, ctx.payload.memory, { earlier: ctx.payload.earlier, strength: ctx.payload.strength, archived: ctx.payload.archived, changed: ctx.payload.changed }));
  if (out.is === "applied") namedBefore(ctx.store, ctx.tables, ctx.payload.memory.id);
  if (out.is === "applied") correctsDeleted(ctx.store, ctx.tables, ctx.action, ctx.here(ctx.payload.memory.id));
  // And what it took the place of names it now.
  if (out.is === "applied") for (const old of waitedFor(ctx.tables, ctx.here(ctx.payload.memory.id))) outStands(ctx.store, ctx.tables, old);
  // One that was here under another name: what had been taken back under this one is, of the two.
  const id = ctx.here(ctx.payload.memory.id);
  if (id !== known) for (const p of settlesBack(ctx.tables)) if (p.x === id || p.y === id) settled(ctx.store, ctx.tables, p.x, p.y, null);
  // A row says where it was when it was read, and a word or a settle since may say otherwise.
  if (out.is === "applied" || out.is === "already") coreStands(ctx.store, ctx.tables, ctx.here(ctx.payload.memory.id));
  return out;
};

/** A correction in place, made on another computer (`revise`). The later change of each field stands (`land.ts`). Builder D. */
export const revise: Handler<"revise"> = (ctx) => {
  const { action, payload: p } = ctx;
  const id = ctx.here(p.id);
  const over = ctx.store.row(id)?.superseded_by ?? null;
  const landed = landFields(ctx, id, p.meta === undefined ? p : { ...p, meta: metaHere(p.meta, ctx.here) }, { stamp: [action.at, action.computer], after: p.after, saw: p.saw, model: p.model, reason: p.reason });
  // Corrected on one computer while another replaced it: both are kept, and the person hears of it.
  if (landed.changed && over !== null) return { is: "applied", clash: { what: "corrected-and-replaced", stands: over, other: id } };
  if (landed.contested) return { is: landed.changed ? "applied" : "already", clash: { what: "two-corrections", stands: id } };
  return { is: landed.changed ? "applied" : "already" };
};

/**
 * An old memory gave way to a newer one on another computer (`supersede`). Out
 * of recall it goes, also when the newer one is erased by now or never came
 * here: that one's end says nothing of this one (ruled 2026-12-23). Two
 * successors made apart are both kept and are a question; the old memory names
 * the later one, on every computer (`stands.ts`). Builders C and D.
 */
export const supersede: Handler<"supersede"> = ({ store, tables, action, payload, receivedAt, here }) => {
  const old = here(payload.old);
  const by = here(payload.by);
  if (old === by) return { is: "already" };
  const row = store.row(old);
  if (row === undefined) return { is: "waiting", reason: "not-here-yet" };
  const cause: Cause = { ...nameOf(action), by, why: payload.reason };
  noteCame(tables, cause, receivedAt);
  noteCame(tables, cause, payload.first?.came);
  noteCause(tables, old, cause);
  if (causeBack(tables, old, cause)) return { is: "already", why: TAKEN_BACK };
  const saw = row.content_hash;
  const out = outStands(store, tables, old);
  const lost = out.beaten !== null && saidHere(tables, out.beaten) ? { what: TWO_REPLACEMENTS, stands: out.stands?.by ?? null, other: out.beaten.by } : null;
  // Corrected here while it was being replaced there. Both are kept.
  const both = out.changed && payload.first === undefined && payload.saw !== "" && payload.saw !== saw ? { what: "corrected-and-replaced", stands: by, other: old } : null;
  const clash = lost ?? both;
  return { is: out.changed ? "applied" : "already", ...(clash === null ? {} : { clash }) };
};

/** The higher of the two, dimension by dimension, as the door that heard it has it (`higherSalience`): in any order, and twice, the same. Only for one in recall. */
function matterMore(store: Store, id: Ref, said: Salience): boolean {
  const row = store.row(id);
  if (row === undefined || row.archived !== 0) return false;
  const had = rowToSalience(row);
  const now = higherSalience(had, said);
  if ((Object.keys(now) as (keyof Salience)[]).every((k) => (had[k] ?? null) === (now[k] ?? null))) return false;
  store.updatePhysics(id, { salience: now });
  return true;
}

/** A replacement or an archive taken back on another computer (`supersede.undo`), by its name. The memory is live again if nothing else keeps it out. Builders C and D. */
export const supersedeUndo: Handler<"supersede.undo"> = ({ store, tables, action, payload, here }) => {
  const old = here(payload.old);
  const by = payload.by === null ? null : here(payload.by);
  // Each store puts these away by itself and nobody is told, so there is none to name: what went for that reason comes back.
  // One that was forgotten there and said again is as strong here as it is there, whether or not it was forgotten here.
  if (by === null && FORGOTTEN_REASONS.has(payload.reason)) {
    const back = bringBackForgotten(store, old, { via: "sync" }).ok;
    return { is: (payload.salience !== undefined && matterMore(store, old, payload.salience)) || back ? "applied" : "already" };
  }
  if (by === null && mergeDayArchive(payload.reason) !== "travels") return { is: store.row(old)?.superseded_by === null && store.restoreSuperseded(old, payload.reason, { authoredAt: action.at }) ? "applied" : "already" };
  if (payload.of === undefined) return { is: "already", clash: { what: UNDO_UNNAMED, stands: old, other: by } };
  const of = { ...payload.of, by };
  const known = causesStanding(store, tables, old).some((c) => c.by === by && sameName(c, of));
  noteCauseBack(tables, old, of);
  dropTakenBack(tables, old, store.now());
  const out = outStands(store, tables, old);
  if (out.changed) return { is: "applied" };
  // Out of recall since it came here, as the librarian there had left it: with the reason, and not what it gave way to (`merge/rows.ts`, `archived`).
  if (mergeDayArchive(payload.reason) !== "travels" && store.row(old)?.superseded_by === null && store.restoreSuperseded(old, payload.reason, { authoredAt: action.at })) return { is: "applied" };
  return { is: "already", ...(known || isRow(action) ? {} : { clash: { what: UNDO_UNKNOWN, stands: old, other: by } }) };
};

/** A memory a person or a session took out of recall on another computer (`archive`). Builders C and D. */
export const archive: Handler<"archive"> = ({ store, tables, action, payload, receivedAt, here }) => {
  const id = here(payload.id);
  const cause: Cause = { ...nameOf(action), by: null, why: payload.reason };
  noteCame(tables, cause, receivedAt);
  noteCame(tables, cause, payload.first?.came);
  noteCause(tables, id, cause);
  if (causeBack(tables, id, cause)) return { is: "already", why: TAKEN_BACK };
  return { is: outStands(store, tables, id).changed ? "applied" : "already" };
};

/** Two tellings of one thing (`same`). A pair linked either way round is left as it is. Builder D. */
export const same: Handler<"same"> = ({ store, payload, here, gone }) => {
  if (gone.length > 0) return { is: "already" };
  return { is: store.linkSame(here(payload.later), here(payload.earlier), payload.via) ? "applied" : "already" };
};

/** What was added at the end of a session's journal (`journal.append`). One session writes it, so one computer. Builder D. */
export const journalAppend: Handler<"journal.append"> = ({ store, action, payload, here }) => {
  const id = here(payload.id);
  const body = store.readProse(id).body;
  const inOrder = hashText(body) === payload.before;
  if (payload.added === "" || (!inOrder && body.endsWith(payload.added))) return { is: "already" };
  store.appendBody(id, { body: body + payload.added, meta: metaHere(payload.meta, here), ...some("model", payload.model), authoredAt: action.at });
  // Not the words it was added to: an earlier part was set aside, or cut by a delete. These are kept, at the end.
  // No print of what it was added to (an erase took it): nothing to compare.
  return inOrder || payload.before === "" ? { is: "applied" } : { is: "applied", clash: { what: "journal-out-of-order", stands: id } };
};

/** Two memories that disagree, found on another computer (`flag`). One pair of memories is one question. Builder D. */
export const flag: Handler<"flag"> = ({ store, tables, action, payload, seq, here, gone }) => {
  const [a, b] = [here(payload.a), here(payload.b)];
  // No question: it says what sort of settle comes next, and a pair without one would ask what nobody asked. Also where one of the two is erased by now.
  if (MADE_BY_A_SETTLE.has(payload.source)) {
    tables.set(sourceKey(payload.pair), payload.source);
    return { is: "already" };
  }
  if (gone.length > 0 || a === b) return { is: "already" };
  // Withdrawn already, there or here.
  if (isWithdrawn(tables, payload.pair) || store.contradiction(payload.pair)?.state === "withdrawn" || ownUnsettled(tables, seq, (x) => needing(a, b)(x) || needing(payload.a, payload.b)(x)).question) return { is: "already", why: TAKEN_BACK };
  // Each computer finds these itself (`two-kept.ts`).
  if (payload.source === TWO_SOURCE) return { is: "already" };
  const out = store.flagContradiction({ id: payload.pair, x: a, y: b, source: payload.source, day: store.livedDay() });
  if (out.id !== payload.pair) tables.join(payload.pair, out.id, "same-pair", store.now());
  // When it was asked, not when it came. A pair that a settle made here is a question too, now.
  const had = store.contradiction(out.id) as ContradictionRow;
  if (out.created || had.source === TWO_SOURCE || MADE_BY_A_SETTLE.has(had.source)) tables.db.run("UPDATE contradictions SET created_at = ?, source = ? WHERE id = ?", action.at, payload.source, out.id);
  else if (action.at < had.created_at) tables.db.run("UPDATE contradictions SET created_at = ? WHERE id = ?", action.at, out.id);
  questionsOn(store, tables, a);
  return { is: out.created ? "applied" : "already" };
};

const sourceKey = (pair: Ref): string => `stand.source.${pair}`;

/**
 * Two memories that disagreed were settled on another computer (`settle`).
 * Which answer stands is `stands.ts`'s rule: the person's first, then the one
 * given later. The one it beats is kept, and the person is told where theirs
 * was given, with the way to put it back. Builders C and D.
 */
export const settle: Handler<"settle"> = (ctx) =>
  withEnded(ctx.store, ctx.tables, ctx.here(ctx.payload.a), ctx.here(ctx.payload.b), () => settleOne(ctx));
const settleOne: Handler<"settle"> = ({ store, tables, action, receivedAt, payload: p, seq, here, gone }) => {
  const [a, b] = [here(p.a), here(p.b)];
  if (a === b) return { is: "already" };
  const answer: Answer = { ...nameOf(action), how: p.how, holds: p.holds === null ? null : here(p.holds), over: p.over === null ? null : here(p.over), actor: p.actor, why: p.why };
  if (seq != null) noteHeard(tables, answer);
  noteCame(tables, answer, receivedAt);
  noteCame(tables, answer, p.first?.came);
  if (settleBack(tables, a, b, answer) || backUnderAnotherName(store, tables, answer)) return { is: "already", why: TAKEN_BACK };
  // The same said again corrected nothing, and the erase of either undid it where it was known (`describe.ts`, "settled").
  const source = tables.get(sourceKey(p.pair)) ?? "settle";
  if (gone.length > 0 && SAME_SAID.has(source)) return { is: "already" };
  const before = saidOf(tables, a, b);
  const waits = waitsForHeld(store, answer.over, before.find((s) => s.stands)?.over);
  if (waits !== null) return waits;
  const had = before.find((s) => sameSettle(s, answer));
  if (had !== undefined && !had.counts) return { is: "already", why: TAKEN_BACK };
  if (had === undefined) {
    const pair = pairFor(store, tables, p.pair, a, b, source, answer.at);
    if (pair !== p.pair) tables.join(p.pair, pair, "same-pair", store.now());
    keepAnswer(tables, pair, answer, store.livedDay());
  }
  return settled(store, tables, a, b, answer);
};

/**
 * What took its place had two names, and was erased before this computer could hear they were one: the same correction is
 * told under one of them and taken back under the other. Its own name says it is the same.
 */
const backUnderAnotherName = (store: Store, tables: SyncTables, x: Answer): boolean =>
  x.how === "corrected" && x.over !== null && x.holds !== null && goneHere(store, x.holds) && causeBack(tables, x.over, { at: x.at, computer: x.computer, by: null, why: CORRECTED_REASON });
const goneHere = (store: Store, id: Ref): boolean => store.row(id) === undefined || store.isErased(id);
/** The other way round: the one standing here under another name. */
const underAnotherName = (store: Store, tables: SyncTables, ids: readonly Ref[], of: Name): { readonly a: Ref; readonly b: Ref } | null => {
  for (const over of ids) {
    const rows = tables.db.all<{ holds: Ref }>("SELECT holds FROM contradictions WHERE over = ? AND state = 'settled' AND how = 'corrected' AND holds IS NOT NULL", over);
    for (const { holds } of rows) if (!ids.includes(holds) && goneHere(store, holds) && ids.some((x) => x !== over && goneHere(store, x)) && saidOf(tables, over, holds).some((s) => s.stands && sameName(s, of))) return { a: over, b: holds };
  }
  return null;
};

/** One that gives way, or comes back, can't be touched while it waits on a delete: this lands when it is back. Of the one that stays nothing is asked. */
function waitsForHeld(store: Store, ...ids: readonly (Ref | null | undefined)[]): Outcome | null {
  const held = ids.filter((x): x is Ref => x !== null && x !== undefined && store.holdState(x) !== null && !store.isErased(x));
  return held.length === 0 ? null : { is: "waiting", reason: "on-a-delete", on: held };
}

/** The store brought to what stands between these two, and whoever's answer was given here and gave way is told. */
function settled(store: Store, tables: SyncTables, a: Ref, b: Ref, came: Answer | null): Outcome {
  const out = settleStands(store, tables, a, b);
  if (out.refused !== undefined) return { is: "aside", reason: `undo:${out.refused}`, retry: true };
  let moved = false;
  for (const m of [a, b]) {
    // Taken back at the keyboard, and another correction over it stands.
    moved = outStands(store, tables, m).changed || moved;
    questionsOn(store, tables, m);
    moved = coreStands(store, tables, m) || moved;
  }
  const pair = store.contradictionBetween(a, b)?.id ?? null;
  // In a move-in the one that came and gave way has nobody else to tell of it.
  const lost = out.beaten ?? (came !== null && out.stands !== null && !sameSettle(out.stands, came) && !(out.stands.how === came.how && out.stands.holds === came.holds) ? came : null);
  // Theirs after all, before they were told otherwise.
  if (out.stands !== null && saidHere(tables, out.stands)) tables.db.run("DELETE FROM sync_clashes WHERE what = ? AND told_at IS NULL AND stands IN (SELECT id FROM contradictions WHERE (a = ? AND b = ?) OR (a = ? AND b = ?))", TWO_SETTLES, a, b, b, a);
  const told = lost !== null && saidHere(tables, lost) ? { what: TWO_SETTLES, stands: pair, other: lost.holds } : null;
  return { is: out.changed || moved ? "applied" : "already", ...(told === null ? {} : { clash: told }) };
}

/**
 * A settle taken back on another computer (`settle.undo`), by its name. If it is
 * the one that stands, it goes through the same door an undo here goes by, and
 * an answer it had beaten stands again. `withdrawn`: nobody had settled it, and
 * the question itself is gone; one settled here stands. Builders C and D.
 */
export const settleUndo: Handler<"settle.undo"> = (ctx) =>
  withEnded(ctx.store, ctx.tables, ctx.here(ctx.payload.a), ctx.here(ctx.payload.b), () => undoOne(ctx));
const undoOne: Handler<"settle.undo"> = (ctx) => {
  const { store, tables, action, payload: p, seq, here, gone } = ctx;
  const [a, b] = [here(p.a), here(p.b)];
  const pair = store.contradictionBetween(a, b);
  if (p.withdrawn === true) {
    if (gone.length > 0) return { is: "already" };
    noteWithdrawn(tables, p.pair);
    // Raised here too, unheard of there: that one is behind this in the log, and is a question still. So is an answer given since.
    // And another question between the two, asked since.
    if (pair?.state !== "unsettled" || (pair.id !== here(p.pair) && pair.created_at > action.at) || pair.source === TWO_SOURCE || ownAfter(tables, "flag", seq ?? 0).some((x) => needing(a, b)(x) || needing(p.a, p.b)(x))) return { is: "already" };
    // A proposal made here as well has its own way out, which puts back what it took.
    const out = withdrawSlot(store, { pair: pair.id, actor: actorOf(p.actor), why: p.why });
    return { is: out.ok || store.withdrawContradiction(pair.id) ? "applied" : "already" };
  }
  if (p.of === undefined) return { is: "already", clash: { what: UNDO_UNNAMED, stands: p.pair } };
  const of = p.of;
  const before = saidOf(tables, a, b);
  const waits = waitsForHeld(store, ...before.map((s) => s.over));
  if (waits !== null) return waits;
  const had = before.find((s) => sameName(s, of));
  noteSettleUndone(tables, a, b, of);
  const other = had === undefined ? underAnotherName(store, tables, [a, b], of) : null;
  if (other !== null) return undoOne({ ...ctx, payload: { ...p, ...other } });
  // A row read again says so to everybody, also to who never had it.
  if (had === undefined) return { is: "already", ...(isRow(action) ? {} : { clash: { what: UNDO_UNKNOWN, stands: p.pair } }) };
  if (had.stands) {
    const out = undo(store, { pair: store.contradiction(had.pair)?.via ?? had.pair, actor: actorOf(p.actor), why: null });
    if (!out.ok) return { is: "aside", reason: `undo:${out.reason}`, retry: true };
  } else tables.db.run("UPDATE contradiction_settles SET detail = json_remove(detail, '$.beaten') WHERE seq = ?", had.seq);
  const out = settled(store, tables, a, b, null);
  const again = had.stands ? standsAgain(store, tables, a, b, false) : null;
  const done: Outcome = out.is === "already" && had.stands ? { is: "applied" } : out;
  return again !== null && (done.is === "applied" || done.is === "already") && done.clash === undefined ? { ...done, clash: again } : done;
};

/** An answer was taken back and one it had beaten stands again. Told where it was taken back, and to whoever had heard that theirs gave way. */
function standsAgain(store: Store, tables: SyncTables, a: Ref, b: Ref, all: boolean): { what: string; stands: Ref; other: Ref | null } | null {
  const s = saidOf(tables, a, b).find((x) => x.stands);
  if (s === undefined) return null;
  const heard = tables.db.get("SELECT 1 FROM sync_clashes WHERE what = ? AND told_at IS NOT NULL AND stands IN (SELECT id FROM contradictions WHERE (a = ? AND b = ?) OR (a = ? AND b = ?))", TWO_SETTLES, a, b, b, a) !== undefined;
  return all || (heard && saidHere(tables, s)) ? { what: STANDS_AGAIN, stands: s.pair, other: s.holds } : null;
}

/**
 * THIS COMPUTER'S OWN, READ BACK FROM THE LOG: the account says when it took it, which may make it the earlier of two; and
 * what was done here at the keyboard meanwhile (an undo of the answer that had beaten another) is brought to what stands.
 */
export function ownCame(store: Store, tables: SyncTables, a: AnyAction, receivedAt: Instant): Outcome | null {
  // Emptied before it was read back: when the account had it is known all the same, and a clock that runs ahead wins nothing by it.
  if ((a.kind === "save" || a.kind === "card.save") && a.payload === null) for (const x of a.words) noteBorn(tables, tables.here(x), a.at, receivedAt);
  if ((a.kind === "save" || a.kind === "card.save") && a.payload !== null) {
    const p = a.payload as Payloads["save"];
    const id = tables.here(p.memory.id);
    noteBorn(tables, id, p.changed?.born ?? a.at, receivedAt);
    if (p.changed !== undefined) ownSent(store, tables, id, p.changed, receivedAt);
    landAbout(store, tables, id, aboutOfRow(p.memory, p.marks, a.at), receivedAt);
  }
  if ((a.kind === "revise" || a.kind === "card.revise") && a.payload !== null) {
    const p = a.payload as { readonly id: Ref; readonly after?: Instant };
    ownLanded(store, tables, tables.here(p.id), a.at, p.after, receivedAt);
  }
  if (a.kind === "mark.about" && a.payload !== null) {
    const p = a.payload as Payloads["mark.about"];
    if (p.marks !== undefined) landAbout(store, tables, tables.here(p.id), p.marks, receivedAt);
  }
  if (a.kind === "mark.core" && a.payload !== null) {
    noteCame(tables, nameOf(a), receivedAt);
    coreStands(store, tables, tables.here((a.payload as { readonly id: Ref }).id));
  }
  if (a.kind === "tag.merge") noteCame(tables, nameOf(a), receivedAt);
  if (!OF_WHAT_STANDS.has(a.kind)) return null;
  const name = nameOf(a);
  if (a.kind !== "settle.undo" && a.kind !== "supersede.undo") noteCame(tables, name, receivedAt);
  const ids = a.needs.map((x) => tables.here(x));
  const p = a.payload as { readonly pair?: Ref; readonly a?: Ref; readonly b?: Ref } | null;
  if (a.kind === "settle" || a.kind === "settle.undo") {
    const [x, y] = p?.a !== undefined && p.b !== undefined ? [tables.here(p.a), tables.here(p.b)] : ids;
    if (x === undefined || y === undefined || x === y || waitsForHeld(store, x, y) !== null) return null;
    const out = settled(store, tables, x, y, null);
    // Undone at the keyboard, and said then which one stands (`stand-news.ts#afterUndo`), unless the other came only since.
    const again = a.kind === "settle.undo" && out.is === "applied" && out.clash === undefined ? standsAgain(store, tables, x, y, true) : null;
    return again === null ? out : { ...out, clash: again } as Outcome;
  }
  const old = ids[0];
  if (old === undefined) return null;
  const out = outStands(store, tables, old);
  // Brought back at the keyboard: a word on its place in the core may have come while it was out.
  coreStands(store, tables, old);
  return out.beaten !== null && saidHere(tables, out.beaten) ? { is: "applied", clash: { what: TWO_REPLACEMENTS, stands: out.stands?.by ?? null, other: out.beaten.by } } : null;
}
const OF_WHAT_STANDS: ReadonlySet<string> = new Set(["settle", "settle.undo", "supersede", "supersede.undo", "archive"]);
