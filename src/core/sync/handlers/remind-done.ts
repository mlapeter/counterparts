/** A reminder done on another computer (`remind.done`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const remindDone: Handler<"remind.done"> = notBuilt;
