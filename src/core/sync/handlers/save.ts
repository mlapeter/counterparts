/** A memory saved on another computer (`save`). `birth.ts` says what lands. Builder D. */
import { bear } from "./birth.js";
import type { Handler } from "../apply.js";

// Owed: `merge/meet.ts#meet` (builder C) first, which knows one that is here already, or its words under another id.
export const save: Handler<"save"> = (ctx) => bear(ctx, ctx.payload.memory, { earlier: ctx.payload.earlier, strength: ctx.payload.strength });
