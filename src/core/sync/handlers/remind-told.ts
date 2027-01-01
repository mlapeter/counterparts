/** A reminder said on another computer (`remind.told`), so this one doesn't say it again. Builder D. */
import { Prospective } from "../../prospective/index.js";
import { parseWindowKey } from "../../prospective/windows.js";
import type { Handler } from "../apply.js";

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
