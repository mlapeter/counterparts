/** A reminder moved or cancelled on another computer (`remind.move`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const remindMove: Handler<"remind.move"> = notBuilt;
