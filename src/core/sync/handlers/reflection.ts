/** A reflection's own record on another computer (`reflection`). Builder E. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const reflection: Handler<"reflection"> = notBuilt;
