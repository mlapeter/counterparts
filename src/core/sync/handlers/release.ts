/** A delete undone in time on another computer (`release`). Builder E. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const release: Handler<"release"> = notBuilt;
