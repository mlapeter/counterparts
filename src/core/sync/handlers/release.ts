/** The undo of a delete, in time (`../deletes.ts`). Builder E. */
import { takeRelease } from "../deletes.js";
import type { Handler } from "../apply.js";

export const release: Handler<"release"> = ({ store, tables, payload }) => takeRelease(store, tables, payload);
