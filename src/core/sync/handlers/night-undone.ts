/** A night taken back by the computer that ran it on another computer (`night.undone`). Builder E. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const nightUndone: Handler<"night.undone"> = notBuilt;
