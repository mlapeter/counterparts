/** A night's own record and a reflection's, as entries (`night-door.ts`, `dream/reflect.ts`). Builder E. */
import { parseMeta } from "../store/prose.js";
import { handedAtNight, nightDays } from "./handed.js";
import { mayStay } from "./note-handed.js";
import type { ActionDraft, CalendarDate, Ref } from "./types.js";
import type { Store } from "../store/index.js";

const list = (json: string): string[] => {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** What the night opened itself was before it too, so a journal stays with it (`handed.ts`). What it made is not: that rests on what it was made from. */
function before(store: Store, shown: readonly Ref[], date: CalendarDate | null, night: readonly (Ref | null)[]): Ref[] {
  const made = (id: Ref): boolean => {
    const row = store.row(id);
    const bag = row === undefined ? {} : parseMeta(row.meta, row.id);
    return [bag["dream"], bag["reflection"]].some((x) => typeof x === "string" && night.includes(x));
  };
  return [...new Set([...shown, ...handedAtNight(store, nightDays(date)).filter((id) => !made(id) && mayStay(store, id))])];
}

/** A finished dream: its journal, and what it was shown. `steps`: how many entries came before it. */
export function draftsOfNight(store: Store, dream: Ref, date: CalendarDate | null, steps: number): readonly ActionDraft[] {
  const d = store.dream(dream);
  if (d === undefined || d.state !== "journaled") return [];
  // Not what was erased meanwhile: the account lets in nothing that names it, and the journal says so itself (`shownErased`).
  return [{ kind: "night", at: d.started_at, payload: { id: d.id, date: date ?? d.date ?? store.today(), startedAt: d.started_at, finishedAt: d.finished_at, title: d.title, journal: d.journal, shown: before(store, list(d.shown), d.date ?? store.today(), [d.id]).filter((id) => !store.isErased(id)), model: d.model, steps } }];
}

/** A reflection as it stands. Sent again once its share has been passed on, so that nobody is told it twice. */
export function draftsOfReflection(store: Store, id: Ref): readonly ActionDraft[] {
  const r = store.reflection(id);
  if (r === undefined || r.state !== "reflected") return [];
  const dream = r.dream_id === null ? undefined : store.dream(r.dream_id);
  return [{
    kind: "reflection",
    at: r.started_at,
    payload: {
      id: r.id, dream: dream?.state === "journaled" ? dream.id : null, date: r.date, startedAt: r.started_at, finishedAt: r.finished_at,
      questions: list(r.questions), shown: before(store, list(r.shown), r.date, [r.id, r.dream_id]), entry: r.entry, entryId: r.entry_id, cites: list(r.cites), share: r.share, shareCites: list(r.share_cites),
      shareState: r.share_state === "offered" || r.share_state === "carried" || r.share_state === "told" ? r.share_state : "none", model: r.model,
    },
  }];
}
