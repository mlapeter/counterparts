/** A reminder said today on another computer (`remind.told`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const remindTold: Handler<"remind.told"> = notBuilt;
