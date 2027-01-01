/** Two tags read as one, or not any more on another computer (`tag.merge`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const tagMerge: Handler<"tag.merge"> = notBuilt;
