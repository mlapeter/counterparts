/** Tags put on or taken off on another computer (`mark.tags`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const markTags: Handler<"mark.tags"> = notBuilt;
