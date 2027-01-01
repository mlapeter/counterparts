/** A session's journal, added to on another computer (`journal.append`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const journalAppend: Handler<"journal.append"> = notBuilt;
