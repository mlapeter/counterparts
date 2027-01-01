/** A correction in place, made on another computer (`revise`). The later change of each field stands (`land.ts`). Builder D. */
import { metaHere } from "./birth.js";
import { landFields } from "./land.js";
import type { Handler } from "../apply.js";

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
