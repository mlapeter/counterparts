/** A memory used on another computer (`use`). The mark is shared; what it comes to is this store's arithmetic (`Store#creditMark`). Builder D. */
import type { Handler } from "../apply.js";

export const use: Handler<"use"> = ({ store, action, payload: p, here }) => {
  const out = store.creditMark({ memoryId: here(p.id), date: p.on, tier: p.tier, at: action.at, computer: action.computer, session: p.session, cued: p.cued });
  return { is: out.changed ? "applied" : "already" };
};
