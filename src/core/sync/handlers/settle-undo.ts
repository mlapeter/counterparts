/** That, undone on another computer (`settle.undo`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const settleUndo: Handler<"settle.undo"> = notBuilt;
