/**
 * A reminder moved or cancelled on another computer (`remind.move`). With a
 * `successor` the date is that memory's, and leaves this one. A reminder that
 * is DONE stays done, and the one it was moved to is done with it. Builder D.
 */
import { metaHere } from "./birth.js";
import { landFields } from "./land.js";
import { endDate, isDone } from "./remind-done.js";
import type { Handler } from "../apply.js";

export const remindMove: Handler<"remind.move"> = (ctx) => {
  const { store, action, payload: p, here } = ctx;
  const id = here(p.id);
  const next = p.successor === null ? null : here(p.successor);
  const meta = metaHere(p.meta, here);
  if (isDone(ctx, id)) {
    if (next !== null && store.row(next) !== undefined) endDate(ctx, next, id);
    return { is: "already", clash: { what: "moved-and-done", stands: id, other: next } };
  }
  const landed = landFields(ctx, id, { eventDate: next === null ? p.to : null, meta }, { stamp: [action.at, action.computer], saw: "", model: null, reason: "reminder-moved" });
  return { is: landed.changed ? "applied" : "already" };
};
