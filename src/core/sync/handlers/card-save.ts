/** Somebody's card made on another computer (`card.save`). Builder D. */
import { bear } from "./birth.js";
import type { Handler } from "../apply.js";

// Owed: `merge/meet.ts#meetCard` (builder C) first, which knows a card of the same name.
export const cardSave: Handler<"card.save"> = (ctx) => bear(ctx, ctx.payload.memory, ctx.payload);
