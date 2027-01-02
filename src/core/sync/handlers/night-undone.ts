/**
 * A night taken back on the computer that ran it (`night.undone`). What that
 * put right came as entries of its own; its feelings have no entry to take
 * them back, so they go here. Its journal stays, marked undone. Builder E.
 *
 * SOME OF IT MAY BE LATE: waiting for a memory that isn't here yet, or after
 * this in the log; or the night's own entry may have been emptied, and never
 * come (a computer that joined later). So the night is noted whether it is here
 * or not, with its computer and its time; what waits is finished with now,
 * `mark.feelings` asks it of what comes, and the night itself lands undone.
 * What the person did in that time isn't the dream's, and lands.
 */
import { NIGHT } from "../night-door.js";
import { readJson } from "../tables.js";
import { TAKEN_BACK } from "./order.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { Action, AnyAction, ComputerId, FeelingAsWritten, Instant, Ref } from "../types.js";
import type { Handler } from "../apply.js";

/** What a dream's feelings carry as their source. */
const DREAMT = "dream";
const UNDONE = "night.undone.";
interface Night {
  readonly computer: ComputerId;
  readonly from: Instant;
  readonly until: Instant;
  /** Its entry never came: from the start of its date, anywhere, to when it was taken back. Another night known here has its own time. */
  readonly roughly?: true;
}
const within = (n: Night, computer: ComputerId, at: Instant): boolean => n.computer === computer && at >= n.from && at <= n.until;
/** A date begins fourteen hours earlier at the far end of the world than in UTC. */
const FIRST_MIDNIGHT_MS = 14 * 60 * 60_000;

const undoneNights = (tables: SyncTables): Night[] => tables.db.all<{ value: string }>("SELECT value FROM sync_state WHERE key LIKE ?", `${UNDONE}%`).map((r) => JSON.parse(r.value) as Night);

/** Was this night taken back already, when its own entry comes? */
export const isUndone = (tables: SyncTables, dream: Ref): boolean => tables.get(`${UNDONE}${dream}`) !== undefined;

/** Is this moment in another computer's night that stands? */
function inAnother(tables: SyncTables, computer: ComputerId, at: Instant): boolean {
  return tables.db.get("SELECT 1 FROM dreams d JOIN sync_state s ON s.key = ? || d.id WHERE d.state = 'journaled' AND s.value = ? AND d.started_at <= ? AND COALESCE(d.finished_at, d.started_at) >= ?", NIGHT.BY, computer, at, at) !== undefined;
}

/** Of these feelings, the ones no undone night recorded. */
export function stillFelt(tables: SyncTables, computer: ComputerId, feelings: readonly FeelingAsWritten[]): readonly FeelingAsWritten[] {
  if (!feelings.some((f) => f.source === DREAMT)) return feelings;
  const nights = undoneNights(tables);
  return feelings.filter((f) => f.source !== DREAMT || !nights.some((n) => within(n, computer, f.at) && (n.roughly !== true || !inAnother(tables, computer, f.at))));
}

/** The same for a memory told whole, which doesn't say whose night it was: by the undone nights here that were shown it. */
export function notOfAnUndoneNight(store: Store, id: Ref, feelings: readonly FeelingAsWritten[]): readonly FeelingAsWritten[] {
  if (!feelings.some((f) => f.source === DREAMT)) return feelings;
  const nights = store.dreams({ limit: 1_000_000_000 }).filter((d) => (d.state === "undone" || d.undone_at !== null) && (JSON.parse(d.shown) as string[]).includes(id));
  return feelings.filter((f) => f.source !== DREAMT || !nights.some((d) => f.at >= d.started_at && f.at <= (d.finished_at ?? d.started_at)));
}

export const nightUndone: Handler<"night.undone"> = ({ store, tables, action, payload: p }) => {
  const d = store.dream(p.id);
  if (d?.state === "undone" || (d === undefined && isUndone(tables, p.id))) return { is: "already" };
  const night: Night = d === undefined ? { computer: action.computer, from: Date.parse(p.date) - FIRST_MIDNIGHT_MS, until: action.at, roughly: true } : { computer: action.computer, from: d.started_at, until: d.finished_at ?? d.started_at };
  takeBackNight(store, tables, p.id, night);
  return { is: "applied" };
};

/** What an undone night left here goes, and what comes of it later with it. Its own entry, late, brings its exact time. */
export function takeBackNight(store: Store, tables: SyncTables, id: Ref, night: Night): void {
  tables.set(`${UNDONE}${id}`, JSON.stringify(night));
  const d = store.dream(id);
  if (d !== undefined) {
    const felt = (JSON.parse(d.shown) as string[]).flatMap((m) => store.feelingsFor(m).filter((f) => f.source === DREAMT && f.created_at >= night.from && f.created_at <= night.until).map((f) => f.id));
    if (felt.length > 0) store.retractFeelings(felt);
  }
  for (const r of tables.db.all<{ action_id: string; seq: number | null; action: string }>("SELECT action_id, seq, action FROM sync_aside WHERE kind = 'mark.feelings'")) {
    const a = readJson(r.action);
    if (a === null || a.payload === null || !allUndone(tables, a)) continue;
    tables.letGo(r.action_id);
    tables.markApplied(r.action_id, r.seq, store.now(), TAKEN_BACK);
  }
  if (d !== undefined) store.updateDream(id, { state: "undone" });
}

/** Nothing in it but what an undone night did. */
function allUndone(tables: SyncTables, a: AnyAction): boolean {
  const feelings = (a as Action<"mark.feelings">).payload?.feelings ?? [];
  return feelings.length > 0 && stillFelt(tables, a.computer, feelings).length === 0;
}
