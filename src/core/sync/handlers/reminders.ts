/** REMINDERS: moved, done, told. */
import { DATE_MOVED_TO_META, Prospective, dateWasPatch } from "../../prospective/index.js";
import { parseWindowKey } from "../../prospective/windows.js";
import { metaHere } from "./birth.js";
import { landFields, setStamps, stampsOf } from "./land.js";
import { needing, ownAfter } from "./order.js";
import type { ApplyContext, Handler } from "../apply.js";
import type { ActionKind, Ref } from "../types.js";

/**
 * A reminder moved or cancelled on another computer (`remind.move`). With a
 * `successor` the date is that memory's, and leaves this one. A reminder that
 * is DONE stays done, and the one it was moved to is done with it. Builder D.
 */
export const remindMove: Handler<"remind.move"> = (ctx) => {
  const { store, action, payload: p, here } = ctx;
  const id = here(p.id);
  const next = p.successor === null ? null : here(p.successor);
  const meta = metaHere(p.meta, here);
  if (isDone(ctx, id)) {
    if (next !== null && store.row(next) !== undefined) endDate(ctx, next, id);
    return { is: "already", clash: { what: "moved-and-done", stands: id, other: next } };
  }
  const landed = landFields(ctx, id, { eventDate: next === null ? p.to : null, meta }, { stamp: [action.at, action.computer], saw: "", model: null, reason: "reminder-moved" });
  return { is: landed.changed ? "applied" : "already" };
};

/**
 * A reminder done on another computer (`remind.done`): done stands, whatever
 * else was done to it, and on the memory it was moved to as well. Builder D.
 */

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

/** A reminder said on another computer (`remind.told`), so this one doesn't say it again. Builder D. */

/** What can't go back: once over it stays over, once quieted it isn't "said" again. */
const RANK: Readonly<Record<string, number>> = { armed: 0, fired: 1, suppressed: 2, expired: 3 };

export const remindTold: Handler<"remind.told"> = ({ store, payload: p, here }) => {
  const id = here(p.id);
  const window = parseWindowKey(p.window);
  if (window === null) return { is: "aside", reason: "window-unreadable", retry: false };
  // One said outright is a latch and not a count.
  if (p.beat !== undefined) return { is: Prospective.toldElsewhere(store, { memoryId: id, windowKey: p.window, beat: p.beat, on: p.on }) ? "applied" : "already" };
  const had = store.prospectiveFor(id).find((r) => r.window_key === p.window);
  const day = p.on === store.today() ? store.livedDay() : store.livedDayOn(p.on);
  const state = had !== undefined && (RANK[had.state] ?? 0) > (RANK[p.state] ?? 0) ? (had.state as typeof p.state) : p.state;
  // Said on both computers the same day is said once.
  const said = p.state === "fired" && had?.last_fired_day !== day;
  if (had !== undefined && had.state === state && !said) return { is: "already" };
  const last = said ? Math.max(had?.last_fired_day ?? day, day) : (had?.last_fired_day ?? null);
  store.setProspective({ memoryId: id, windowKey: p.window, eventDate: window.eventDate, precision: window.precision, state, fires: (had?.fires ?? 0) + (said ? 1 : 0), lastFiredDay: last });
  return { is: "applied" };
};
