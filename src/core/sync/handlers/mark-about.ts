/** Who or what a memory is about on another computer (`mark.about`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const markAbout: Handler<"mark.about"> = notBuilt;
