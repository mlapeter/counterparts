/** A correction in place on another computer (`revise`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const revise: Handler<"revise"> = notBuilt;
