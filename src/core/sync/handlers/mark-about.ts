/** What a memory is about, marked on another computer (`mark.about`): the last in the log stands. Builder D. */
import { needing, spokenOver } from "./order.js";
import type { Handler } from "../apply.js";

export const markAbout: Handler<"mark.about"> = (ctx) => {
  const { store, payload: p } = ctx;
  const id = ctx.here(p.id);
  if (spokenOver(ctx, id, (a) => needing(id)(a) || needing(p.id)(a))) return { is: "already" };
  const row = store.row(id);
  if (row?.about === p.about && row.about_by === p.by) return { is: "already" };
  store.setAbout(id, p.about, { by: p.by, why: p.why });
  return { is: "applied" };
};
