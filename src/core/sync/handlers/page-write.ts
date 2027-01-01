/** The self page written on another computer (`page.write`). Builder E. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const pageWrite: Handler<"page.write"> = notBuilt;
