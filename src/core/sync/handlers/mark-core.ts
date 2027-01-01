/** The owner's keep or let-go for the core on another computer (`mark.core`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const markCore: Handler<"mark.core"> = notBuilt;
