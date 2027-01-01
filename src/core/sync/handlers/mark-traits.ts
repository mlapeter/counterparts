/** Trait nudges recorded later on another computer (`mark.traits`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const markTraits: Handler<"mark.traits"> = notBuilt;
