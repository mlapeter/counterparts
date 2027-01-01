/** A settle taken back on another computer (`settle.undo`), through the same door an undo here goes by. Builder D. */
import { undo } from "../../reconsolidation.js";
import { actorOf } from "./settle.js";
import type { Handler } from "../apply.js";

export const settleUndo: Handler<"settle.undo"> = ({ store, payload: p, here, gone }) => {
  if (gone.length > 0) return { is: "already" };
  const pair = store.contradictionBetween(here(p.a), here(p.b));
  if (pair?.state !== "settled") return { is: "already" };
  const out = undo(store, { pair: pair.via ?? pair.id, actor: actorOf(p.actor), why: p.why });
  return out.ok ? { is: "applied" } : { is: "aside", reason: `undo:${out.reason}`, retry: true };
};
