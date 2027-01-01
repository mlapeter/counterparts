/** A replacement taken back on another computer (`supersede.undo`): the old memory is live again. Builder D. */
import { REPLACED, setStamps, stampsOf } from "./land.js";
import type { Handler } from "../apply.js";

export const supersedeUndo: Handler<"supersede.undo"> = ({ store, tables, action, payload, here }) => {
  const old = here(payload.old);
  const row = store.row(old);
  // Replaced by another since: that one is not what was taken back.
  if (row?.superseded_by !== here(payload.by) || row.archived_reason === null) return { is: "already" };
  const stamps = stampsOf(store, tables, old);
  if (!store.restoreSuperseded(old, row.archived_reason, { authoredAt: action.at })) return { is: "already" };
  setStamps(store, tables, old, { ...stamps, [REPLACED]: [action.at, action.computer] });
  return { is: "applied" };
};
