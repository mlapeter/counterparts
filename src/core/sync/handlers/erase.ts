/** A memory erased for good on another computer (`erase`). Builder E. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const erase: Handler<"erase"> = notBuilt;
