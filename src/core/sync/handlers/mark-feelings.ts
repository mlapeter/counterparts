/** Feelings recorded on another computer after the save (`mark.feelings`). Builder D. */
import { addFeelings } from "./birth.js";
import type { Handler } from "../apply.js";

export const markFeelings: Handler<"mark.feelings"> = ({ store, payload, here }) => ({
  is: addFeelings(store, here(payload.id), payload.feelings) > 0 ? "applied" : "already",
});
