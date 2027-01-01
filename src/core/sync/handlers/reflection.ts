/**
 * A reflection made on another computer (`reflection`). Its entry is a memory
 * that came by itself; this is the row that says what was asked, what it drew
 * on, and how far its share has got. It comes again when the share is told, and
 * the furthest it got anywhere stands: the person hears it once. Builder E.
 */
import { NIGHT } from "../night-door.js";
import type { Handler } from "../apply.js";

const FAR = ["none", "offered", "carried", "told"] as const;
const far = (s: string): number => FAR.indexOf(s as (typeof FAR)[number]);

export const reflection: Handler<"reflection"> = ({ store, tables: t, action, payload: p, here }) => {
  const row = store.reflection(p.id);
  const share = row !== undefined && far(row.share_state) >= far(p.shareState) ? (row.share_state as typeof p.shareState) : p.shareState;
  const from = `${NIGHT.BY}${p.id}`;
  // What it says is its own computer's to change (a second `finish`); any other only tells how far the share got.
  if (row !== undefined && t.get(from) !== action.computer) {
    if (share === row.share_state) return { is: "already" };
    store.updateReflection(p.id, { shareState: share });
    return { is: "applied" };
  }
  if (row === undefined) {
    store.openReflection({
      id: p.id, dreamId: p.dream !== null && store.dream(p.dream) !== undefined ? p.dream : null, day: p.date === null ? store.livedDay() : store.livedDayOn(p.date), date: p.date, model: p.model,
      questions: p.questions, shown: p.shown.map(here), startedAt: p.startedAt,
    });
    t.set(from, action.computer);
  }
  store.updateReflection(p.id, {
    state: "reflected", finishedAt: p.finishedAt ?? p.startedAt, entry: p.entry, entryId: p.entryId === null ? null : here(p.entryId), cites: p.cites.map(here),
    share: p.share, shareCites: p.shareCites.map(here), shareState: share,
  });
  return { is: "applied" };
};
