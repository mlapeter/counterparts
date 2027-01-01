/** An old memory giving way to a newer one on another computer (`supersede`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const supersede: Handler<"supersede"> = notBuilt;
