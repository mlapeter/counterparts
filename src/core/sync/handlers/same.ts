/** Two tellings linked as one thing on another computer (`same`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const same: Handler<"same"> = notBuilt;
