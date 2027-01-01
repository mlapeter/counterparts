/** A delete asked for: hidden, for 24 hours on another computer (`hold`). Builder E. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const hold: Handler<"hold"> = notBuilt;
