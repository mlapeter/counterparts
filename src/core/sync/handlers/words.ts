/** WHAT IS SAID AND CORRECTED: saves, corrections, replacements, archives, two that say one thing, a journal's additions, and what was settled. */
import { createHash } from "node:crypto";

import { SETTLE_ACTORS, supersede as supersedeHere, undo, withdrawSlot } from "../../reconsolidation.js";
import { hashText } from "../../store/prose.js";
import { meet } from "../merge/meet.js";
import { noteAboutGiven } from "./about.js";
import { asItStands, bear, byAnyName, metaHere, some } from "./birth.js";
import { REPLACED, landFields, later, setStamps, stampsOf } from "./land.js";
import { TAKEN_BACK, dropTakenBack, givenBack, isWithdrawn, needing, noteUndone, noteUnsettled, noteWithdrawn, ownAfter, ownUnsettled, saidSince, takenBack, unsettledSince } from "./order.js";
import type { SettleActor } from "../../reconsolidation.js";
import type { SettleHow } from "../../types.js";
import type { Handler, Outcome } from "../apply.js";
import type { Ref } from "../types.js";
import type { Stamp } from "./land.js";

/** A memory saved on another computer (`save`): one that is here already (`merge/meet.ts`), or a new one (`birth.ts`). Builder D. */
export const save: Handler<"save"> = (sent) => {
  const ctx = asItStands(sent);
  const born = (): Outcome => {
    const out = bear(ctx, ctx.payload.memory, { earlier: ctx.payload.earlier, strength: ctx.payload.strength, archived: ctx.payload.archived });
    if (out.is === "applied" && ctx.payload.aboutAt !== undefined) noteAboutGiven(ctx.tables, ctx.here(ctx.payload.memory.id), ctx.payload.aboutAt);
    return out;
  };
  return byAnyName(ctx, () => meet(ctx) ?? born());
};

/** A correction in place, made on another computer (`revise`). The later change of each field stands (`land.ts`). Builder D. */
export const revise: Handler<"revise"> = (ctx) => {
  const { action, payload: p } = ctx;
  const id = ctx.here(p.id);
  const over = ctx.store.row(id)?.superseded_by ?? null;
  const landed = landFields(ctx, id, p.meta === undefined ? p : { ...p, meta: metaHere(p.meta, ctx.here) }, { stamp: [action.at, action.computer], saw: p.saw, model: p.model, reason: p.reason });
  // Corrected on one computer while another replaced it: both are kept, and the person hears of it.
  if (landed.changed && over !== null) return { is: "applied", clash: { what: "corrected-and-replaced", stands: over, other: id } };
  if (landed.contested) return { is: landed.changed ? "applied" : "already", clash: { what: "two-corrections", stands: id } };
  return { is: landed.changed ? "applied" : "already" };
};

/**
 * An old memory gave way to a newer one on another computer (`supersede`). Two
 * successors made apart are both kept and flagged as a pair that disagrees;
 * the old memory points at the later one, on every computer. Builder D.
 */

/** Made from its two memories, so every computer that finds the pair gives it one id. */
export function pairId(x: Ref, y: Ref): Ref {
  return `ctr_${createHash("sha256").update([x, y].sort().join(" ")).digest("hex").slice(0, 12)}`;
}

export const supersede: Handler<"supersede"> = ({ store, tables, action, payload, seq, here, gone }) => {
  const old = here(payload.old);
  const by = here(payload.by);
  // The newer one was erased here: the old one stays as it is, and its own fate is its own action.
  if (gone.length > 0 || old === by) return { is: "already" };
  const row = store.row(old);
  if (row === undefined) return { is: "waiting", reason: "not-here-yet" };
  const stood = row.superseded_by;
  if (stood === by) return { is: "already" };
  if (takenBack(tables, action, old, by, seq)) return { is: "already", why: TAKEN_BACK };

  const stamps = stampsOf(store, tables, old);
  const mine: Stamp = [action.at, action.computer];
  const wins = stood === null || later(mine, stamps[REPLACED]);
  if (wins) {
    store.supersedeInto(old, by, payload.reason, { authoredAt: action.at });
    setStamps(store, tables, old, { ...stamps, [REPLACED]: mine });
  }
  if (stood !== null) {
    if (store.row(stood)?.archived === 0 && store.row(by)?.archived === 0) store.flagContradiction({ id: pairId(stood, by), x: stood, y: by, source: "sync", day: store.livedDay() });
    return { is: wins ? "applied" : "already", clash: { what: "two-replacements", stands: wins ? by : stood, other: wins ? stood : by } };
  }
  // Corrected here while it was being replaced there. Both are kept.
  if (payload.saw !== "" && payload.saw !== row.content_hash) return { is: "applied", clash: { what: "corrected-and-replaced", stands: by, other: old } };
  return { is: "applied" };
};

/** A replacement taken back on another computer (`supersede.undo`): the old memory is live again. Builder D. */
export const supersedeUndo: Handler<"supersede.undo"> = ({ store, tables, action, payload, seq, here }) => {
  const old = here(payload.old);
  noteUndone(tables, action, seq);
  dropTakenBack(tables, old, store.now());
  // Done again here since: that one is behind this in the log, and stands everywhere.
  const by = payload.by === null ? null : here(payload.by);
  if (saidSince(ownAfter(tables, "archive", seq ?? 0).filter((a) => needing(old)(a) || needing(payload.old)(a)), action)) return { is: "already" };
  if (by !== null && saidSince(ownAfter(tables, "supersede", seq ?? 0).filter((a) => needing(old, by)(a) || needing(payload.old, payload.by as Ref)(a)), action)) return { is: "already" };
  const row = store.row(old);
  if (row === undefined || row.archived_reason === null) return { is: "already" };
  // Nothing took its place here, or it arrived out of recall, which doesn't say what did: taken back when it went for that reason.
  // Replaced by another since: that one is not what was taken back.
  if (row.superseded_by === null ? row.archived_reason !== payload.reason : payload.by === null || row.superseded_by !== by) return { is: "already" };
  const stamps = stampsOf(store, tables, old);
  if (!store.restoreSuperseded(old, row.archived_reason, { authoredAt: action.at })) return { is: "already" };
  setStamps(store, tables, old, { ...stamps, [REPLACED]: [action.at, action.computer] });
  return { is: "applied" };
};

/** A memory a person or a session took out of recall on another computer (`archive`). Builder D. */
export const archive: Handler<"archive"> = ({ store, tables, action, payload, seq, here }) => {
  const id = here(payload.id);
  // Out of recall already, whatever took it out: the first reason is its own.
  if (store.row(id)?.archived === 1) return { is: "already" };
  if (givenBack(tables, action, id, seq)) return { is: "already", why: TAKEN_BACK };
  store.archive(id, payload.reason, { authoredAt: action.at });
  return { is: "applied" };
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
export const flag: Handler<"flag"> = ({ store, tables, payload, seq, here, gone }) => {
  const [a, b] = [here(payload.a), here(payload.b)];
  if (gone.length > 0 || a === b) return { is: "already" };
  // Withdrawn already, there or here.
  if (isWithdrawn(tables, payload.pair) || store.contradiction(payload.pair)?.state === "withdrawn" || ownUnsettled(tables, seq, (x) => needing(a, b)(x) || needing(payload.a, payload.b)(x)).question) return { is: "already", why: TAKEN_BACK };
  const out = store.flagContradiction({ id: payload.pair, x: a, y: b, source: payload.source, day: store.livedDay() });
  if (out.id !== payload.pair) tables.join(payload.pair, out.id, "same-pair", store.now());
  return { is: out.created ? "applied" : "already" };
};

/**
 * Two memories that disagreed were settled on another computer (`settle`). The
 * FIRST settle of a pair in the log stands on every computer; a different one
 * after it is told to the person. What the settle does here (the fade, leaving
 * recall, the reminder it carries) is this store's own arithmetic, through the
 * one door every settle goes by (`reconsolidation.ts#supersede`). Builder D.
 */
export const settle: Handler<"settle"> = ({ store, tables, action, seq, payload: p, here, gone }) => {
  const [a, b] = [here(p.a), here(p.b)];
  if (gone.length > 0 || a === b) return { is: "already" };
  const holds = p.holds === null ? null : here(p.holds);
  const over = p.over === null ? null : here(p.over);
  const actor = actorOf(p.actor);

  // Taken back here since, and maybe settled again: that is behind this one in the log, and what it came to stands everywhere.
  // A question withdrawn is no answer, and this is one.
  if (ownUnsettled(tables, seq, (x) => needing(a, b)(x) || needing(p.a, p.b)(x)).settle || unsettledSince(tables, action, a, b, seq)) return { is: "already", why: TAKEN_BACK };
  const stood = store.contradictionBetween(a, b);
  let clash: { what: string; stands: string | null; other: string | null } | null = null;
  if (stood?.state === "settled") {
    if (stood.how === p.how && stood.holds === holds && stood.over === over) return { is: "already" };
    // This computer's own is behind it in the log, or not there yet: theirs was first.
    const ours = ownAfter(tables, "settle", seq ?? 0).some((x) => needing(a, b)(x) || needing(p.a, p.b)(x));
    clash = { what: "two-settles", stands: ours ? holds : stood.holds, other: ours ? stood.holds : holds };
    if (!ours) return { is: "already", clash };
    const back = undo(store, { pair: stood.via ?? stood.id, actor, why: "sync: the first one stands" });
    if (!back.ok) return { is: "aside", reason: `undo:${back.reason}`, retry: true };
  }

  // Flagged first under the pair's own id, so a settle and its undo name one pair on every computer.
  const day = store.livedDay();
  // Withdrawn here, which its author hadn't heard: the answer stands, under an id of its own.
  const name = store.contradiction(p.pair)?.state === "withdrawn" ? pairId(action.id, p.pair) : p.pair;
  const id = store.flagContradiction({ id: name, x: a, y: b, source: "settle", day }).id;
  if (id !== p.pair) tables.join(p.pair, id, "same-pair", store.now());
  const pair = store.contradiction(id);
  const out = supersedeHere(store, { holds: holds ?? a, over: over ?? b, how: p.how as SettleHow, source: "settle", actor, why: p.why, ...(pair === undefined ? {} : { pair }) });
  if (!out.ok) {
    // Its own computer allowed it and a guard here doesn't (a date of its own since, say): the answer still stands, and what it takes out of recall goes.
    const gives = over === null ? undefined : store.row(over);
    store.settleContradiction({
      pairId: id, how: p.how, holds, over, actor, actorId: null, why: p.why, day, detail: { refusedHere: out.reason },
      ...(p.archived && gives?.archived === 0 ? { archive: { id: gives.id, reason: "corrected" } } : {}),
    });
  }
  return { is: "applied", ...(clash === null ? {} : { clash }) };
};

export function actorOf(said: string): SettleActor {
  return SETTLE_ACTORS.find((a) => a === said) ?? "session";
}

/**
 * A settle taken back on another computer (`settle.undo`), through the same
 * door an undo here goes by. `withdrawn`: nobody had settled it, and the
 * question itself is gone; one settled here stands. Builder D.
 */
export const settleUndo: Handler<"settle.undo"> = ({ store, tables, action, payload: p, seq, here, gone }) => {
  if (gone.length > 0) return { is: "already" };
  const [a, b] = [here(p.a), here(p.b)];
  noteUnsettled(tables, action, seq);
  // Settled again here since.
  if (saidSince(ownAfter(tables, "settle", seq ?? 0).filter((x) => needing(a, b)(x) || needing(p.a, p.b)(x)), action)) return { is: "already" };
  const pair = store.contradictionBetween(a, b);
  if (p.withdrawn === true) {
    noteWithdrawn(tables, p.pair);
    // Raised here too, unheard of there: that one is behind this in the log, and is a question still. So is an answer given since.
    if (pair?.state !== "unsettled" || ownAfter(tables, "flag", seq ?? 0).some((x) => needing(a, b)(x) || needing(p.a, p.b)(x))) return { is: "already" };
    // A proposal made here as well has its own way out, which puts back what it took.
    const out = withdrawSlot(store, { pair: pair.id, actor: actorOf(p.actor), why: p.why });
    return { is: out.ok || store.withdrawContradiction(pair.id) ? "applied" : "already" };
  }
  if (pair?.state !== "settled") return { is: "already" };
  const out = undo(store, { pair: pair.via ?? pair.id, actor: actorOf(p.actor), why: p.why });
  // Again, now that what it had taken out of recall can be told.
  noteUnsettled(tables, action, seq);
  return out.ok ? { is: "applied" } : { is: "aside", reason: `undo:${out.reason}`, retry: true };
};
