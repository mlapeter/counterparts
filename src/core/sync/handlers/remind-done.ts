/**
 * A reminder done on another computer (`remind.done`): done stands, whatever
 * else was done to it, and on the memory it was moved to as well. Builder D.
 */
import { DATE_MOVED_TO_META, dateWasPatch } from "../../prospective/index.js";
import { metaHere } from "./birth.js";
import { setStamps, stampsOf } from "./land.js";
import { needing, ownAfter } from "./order.js";
import type { ApplyContext, Handler } from "../apply.js";
import type { ActionKind, Ref } from "../types.js";

const key = (id: Ref): string => `done.${id}`;

/** Done anywhere: the note this handler leaves, or an action of this computer's own. */
export function isDone<K extends ActionKind>({ tables }: ApplyContext<K>, id: Ref): boolean {
  return tables.get(key(id)) !== undefined || ownAfter(tables, "remind.done", 0).some(needing(id));
}

/** Its date goes, and what the date was is kept on it. True when it had one. */
export function endDate<K extends ActionKind>({ store, tables, action }: ApplyContext<K>, id: Ref, by: Ref, meta: Readonly<Record<string, unknown>> = {}): boolean {
  const row = store.row(id);
  if (row === undefined) return false;
  tables.set(key(id), "1");
  const patch = { ...dateWasPatch(store, id, "done", by), ...meta };
  if (row.event_date === null && Object.keys(patch).length === 0) return false;
  const stamps = stampsOf(store, tables, id);
  store.revise(id, { ...(row.event_date === null ? {} : { eventDate: null }), meta: patch, reason: "reminder-spent", authoredAt: action.at });
  // Done outlasts any later move of the date.
  setStamps(store, tables, id, { ...stamps, eventDate: [Number.MAX_SAFE_INTEGER, action.computer] });
  if (row.archived === 1 && row.archived_reason !== null) store.archive(id, row.archived_reason, { authoredAt: row.updated_at ?? action.at });
  return row.event_date !== null;
}

export const remindDone: Handler<"remind.done"> = (ctx) => {
  const { store, tables, payload: p, here } = ctx;
  const id = here(p.id);
  if (tables.get(key(id)) !== undefined) return { is: "already" };
  const movedTo = (of: Ref): unknown => store.readProse(of).meta[DATE_MOVED_TO_META];
  let next = movedTo(id);
  endDate(ctx, id, id, metaHere(p.meta, here));
  // Moved here while it was being done there: the one that holds the date now is done too.
  const seen = new Set<Ref>([id]);
  let other: Ref | null = null;
  while (typeof next === "string" && !seen.has(next) && store.row(next) !== undefined) {
    const at = next;
    seen.add(at);
    next = movedTo(at);
    if (endDate(ctx, at, id)) other = at;
  }
  return { is: "applied", ...(other === null ? {} : { clash: { what: "moved-and-done", stands: id, other } }) };
};
