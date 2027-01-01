/** A handoff written or written again on another computer (`handoff.write`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const handoffWrite: Handler<"handoff.write"> = notBuilt;
