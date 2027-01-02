/** A delete asked for on another computer: hidden here at once (`../deletes.ts`). Builder E. */
import { takeHold } from "../deletes.js";
import type { Handler } from "../apply.js";

export const hold: Handler<"hold"> = ({ store, tables, payload, receivedAt, action }) => takeHold(store, tables, payload, receivedAt, action.id);
