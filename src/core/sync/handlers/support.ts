/** What a belief rests on on another computer (`support`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const support: Handler<"support"> = notBuilt;
