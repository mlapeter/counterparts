/** A folder's project, by its git address on another computer (`project.join`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const projectJoin: Handler<"project.join"> = notBuilt;
