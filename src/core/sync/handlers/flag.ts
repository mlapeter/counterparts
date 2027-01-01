/** Two memories flagged as disagreeing on another computer (`flag`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const flag: Handler<"flag"> = notBuilt;
