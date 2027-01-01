/** Two tags read as one, or not any more, on another computer (`tag.merge`). Builder D. */
import { normalizeTag } from "../../store/wave2.js";
import { saying, spokenOver } from "./order.js";
import type { Handler } from "../apply.js";

export const tagMerge: Handler<"tag.merge"> = (ctx) => {
  const { store, payload: p } = ctx;
  const alias = normalizeTag(p.alias);
  if (spokenOver(ctx, alias, (a) => saying("alias", p.alias)(a) || saying("alias", alias)(a))) return { is: "already" };
  if (p.undone) return { is: store.undoTagMerge(alias) ? "applied" : "already" };
  const stands = store.tagMerges().some((m) => m.alias === alias && m.tag === normalizeTag(p.tag));
  return { is: !stands && store.recordTagMerge(alias, p.tag, p.via) ? "applied" : "already" };
};
