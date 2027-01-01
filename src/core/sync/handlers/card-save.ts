/** A person's record, or any card, born on another computer (`card.save`). Builder D. */
import { notBuilt } from "./not-built.js";
import type { Handler } from "../apply.js";

export const cardSave: Handler<"card.save"> = notBuilt;
