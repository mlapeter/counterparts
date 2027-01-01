/** A memory saved on another computer (`save`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const save: Handler<"save"> = notBuilt;
