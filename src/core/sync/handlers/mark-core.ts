/**
 * A memory kept in the core, or let go, on another computer (`mark.core`): the
 * last in the log stands. Each store promotes by its own count, so one that is
 * not in the core here is put in by a keep, and a let-go is remembered even
 * where there was nothing to take out. Builder D.
 */
import { band } from "../../physics/index.js";
import { needing, spokenOver } from "./order.js";
import type { Handler } from "../apply.js";

export const markCore: Handler<"mark.core"> = (ctx) => {
  const { store, payload: p } = ctx;
  const id = ctx.here(p.id);
  if (spokenOver(ctx, id, (a) => needing(id)(a) || needing(p.id)(a))) return { is: "already" };
  const row = store.row(id);
  if (row === undefined) return { is: "waiting", reason: "not-here-yet" };
  const day = store.livedDay();
  const event = { memoryId: id, day, reason: p.reason, actor: p.actor };
  const into = p.action !== "demoted" && row.promoted_identity !== 1 && row.archived === 0;
  const out = p.action === "demoted" && row.promoted_identity === 1;
  if (into && p.action === "reaffirmed") store.appendCoreEvent({ ...event, action: "promoted", lane: "restored" });
  if (into) store.updatePhysics(id, { promotedIdentity: true });
  if (out) store.updatePhysics(id, { promotedIdentity: false, lastUsedDay: Math.max(row.last_used_day, day) });
  if (into || out) store.setBand(id, band(store.physicsOf(id), day), day);
  store.appendCoreEvent({ ...event, action: p.action });
  return { is: "applied" };
};
