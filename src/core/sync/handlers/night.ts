/**
 * A night dreamed on another computer (`night`): its journal and what it was
 * shown, so nothing is dreamed twice and the person can ask about it here.
 * What it did to memories came as entries of its own, before this; nothing is
 * worked out again. Builder E.
 */
import { NIGHT } from "../night-door.js";
import { isUndone, takeBackNight } from "./night-undone.js";
import type { Handler } from "../apply.js";

export const night: Handler<"night"> = ({ store, tables: t, action, payload: p, here }) => {
  if (store.dream(p.id) !== undefined) return { is: "already" };
  store.openDream({ id: p.id, day: store.livedDayOn(p.date), date: p.date, model: p.model, shown: p.shown.map(here) });
  store.updateDream(p.id, { state: "journaled", title: p.title, journal: p.journal, startedAt: p.startedAt, finishedAt: p.finishedAt ?? p.startedAt });
  t.set(`${NIGHT.BY}${p.id}`, action.computer);
  // On the account the row is the night's claim, and only its keeper says whose it is.
  if (t.db.get("SELECT 1 FROM sync_nights WHERE date = ?", p.date) !== undefined) t.db.run("UPDATE sync_nights SET dream_id = ?, steps = ? WHERE date = ?", p.id, p.steps, p.date);
  // Taken back before it came.
  if (isUndone(t, p.id)) takeBackNight(store, t, p.id, { computer: action.computer, from: p.startedAt, until: p.finishedAt ?? p.startedAt });
  return { is: "applied" };
};
