/** That, undone on another computer (`supersede.undo`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const supersedeUndo: Handler<"supersede.undo"> = notBuilt;
