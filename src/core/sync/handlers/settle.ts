/** Which of the two holds on another computer (`settle`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const settle: Handler<"settle"> = notBuilt;
