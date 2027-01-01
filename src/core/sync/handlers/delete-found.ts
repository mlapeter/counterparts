/** What another computer found that still says a deleted memory (`../deletes.ts`). Builder E. */
import { takeFound } from "../deletes.js";
import type { Handler } from "../apply.js";

export const deleteFound: Handler<"delete.found"> = ({ store, tables, payload, action }) => takeFound(store, tables, payload, action.id);
