/** Somebody's card made on another computer (`card.save`): one that is here already, by id or by name (`merge/meet.ts`), or a new one. Builder D. */
import { meetCard } from "../merge/meet.js";
import { bear } from "./birth.js";
import type { Handler } from "../apply.js";

export const cardSave: Handler<"card.save"> = (ctx) => meetCard(ctx) ?? bear(ctx, ctx.payload.memory, { earlier: ctx.payload.earlier, strength: ctx.payload.strength });
