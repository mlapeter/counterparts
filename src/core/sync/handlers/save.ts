/** A memory saved on another computer (`save`): one that is here already (`merge/meet.ts`), or a new one (`birth.ts`). Builder D. */
import { meet } from "../merge/meet.js";
import { bear } from "./birth.js";
import type { Handler } from "../apply.js";

export const save: Handler<"save"> = (ctx) => meet(ctx) ?? bear(ctx, ctx.payload.memory, { earlier: ctx.payload.earlier, strength: ctx.payload.strength });
