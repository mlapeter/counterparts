/** One of the few named settings that travel on another computer (`setting`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const setting: Handler<"setting"> = notBuilt;
