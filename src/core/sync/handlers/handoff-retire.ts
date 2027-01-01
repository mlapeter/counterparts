/** A handoff retired on another computer (`handoff.retire`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const handoffRetire: Handler<"handoff.retire"> = notBuilt;
