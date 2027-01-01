/** Feelings recorded later on another computer (`mark.feelings`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const markFeelings: Handler<"mark.feelings"> = notBuilt;
