/** Nudges recorded on another computer after the save (`mark.traits`). Builder D. */
import { addTraits } from "./birth.js";
import type { Handler } from "../apply.js";

export const markTraits: Handler<"mark.traits"> = ({ store, payload, here }) => ({
  is: addTraits(store, here(payload.id), payload.traits) > 0 ? "applied" : "already",
});
