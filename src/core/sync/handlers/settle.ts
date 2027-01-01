/**
 * Two memories that disagreed were settled on another computer (`settle`). The
 * FIRST settle of a pair in the log stands on every computer; a different one
 * after it is told to the person. What the settle does here (the fade, leaving
 * recall, the reminder it carries) is this store's own arithmetic, through the
 * one door every settle goes by (`reconsolidation.ts#supersede`). Builder D.
 */
import { SETTLE_ACTORS, supersede, undo } from "../../reconsolidation.js";
import { needing, ownAfter } from "./order.js";
import type { SettleActor } from "../../reconsolidation.js";
import type { SettleHow } from "../../types.js";
import type { Handler } from "../apply.js";

export const settle: Handler<"settle"> = ({ store, tables, seq, payload: p, here, gone }) => {
  const [a, b] = [here(p.a), here(p.b)];
  if (gone.length > 0 || a === b) return { is: "already" };
  const holds = p.holds === null ? null : here(p.holds);
  const over = p.over === null ? null : here(p.over);
  const actor = actorOf(p.actor);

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
  const id = store.flagContradiction({ id: p.pair, x: a, y: b, source: "settle", day }).id;
  if (id !== p.pair) tables.join(p.pair, id, "same-pair", store.now());
  const pair = store.contradiction(id);
  const out = supersede(store, { holds: holds ?? a, over: over ?? b, how: p.how as SettleHow, source: "settle", actor, why: p.why, ...(pair === undefined ? {} : { pair }) });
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
