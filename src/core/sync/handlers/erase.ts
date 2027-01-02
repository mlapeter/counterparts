/** An erase another computer finished (`../deletes.ts`). Builder E. */
import { takeErase } from "../deletes.js";
import type { Handler } from "../apply.js";

export const erase: Handler<"erase"> = ({ store, tables, payload, action }) => takeErase(store, tables, payload, action.at, action.id);
