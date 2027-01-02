/**
 * A night taken back on the computer that ran it (`night.undone`). What that
 * put right came as entries of its own; its feelings have no entry to take
 * them back, so they go here. Its journal stays, marked undone. Builder E.
 *
 * SOME OF IT MAY BE LATE: waiting for a memory that isn't here yet, or after
 * this in the log. So the night's time is noted with its computer, what waits
 * is finished with now, and `mark.feelings` asks it of what comes.
 * What the person did in that time isn't the dream's, and lands.
 */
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
}
const within = (n: Night, computer: ComputerId, at: Instant): boolean => n.computer === computer && at >= n.from && at <= n.until;

const undoneNights = (tables: SyncTables): Night[] => tables.db.all<{ value: string }>("SELECT value FROM sync_state WHERE key LIKE ?", `${UNDONE}%`).map((r) => JSON.parse(r.value) as Night);

/** Of these feelings, the ones no undone night recorded. */
export function stillFelt(tables: SyncTables, computer: ComputerId, feelings: readonly FeelingAsWritten[]): readonly FeelingAsWritten[] {
  if (!feelings.some((f) => f.source === DREAMT)) return feelings;
  const nights = undoneNights(tables);
  return feelings.filter((f) => f.source !== DREAMT || !nights.some((n) => within(n, computer, f.at)));
}

/** The same for a memory told whole, which doesn't say whose night it was: by the undone nights here that were shown it. */
export function notOfAnUndoneNight(store: Store, id: Ref, feelings: readonly FeelingAsWritten[]): readonly FeelingAsWritten[] {
  if (!feelings.some((f) => f.source === DREAMT)) return feelings;
  const nights = store.dreams({ limit: 1_000_000_000 }).filter((d) => (d.state === "undone" || d.undone_at !== null) && (JSON.parse(d.shown) as string[]).includes(id));
  return feelings.filter((f) => f.source !== DREAMT || !nights.some((d) => f.at >= d.started_at && f.at <= (d.finished_at ?? d.started_at)));
}

export const nightUndone: Handler<"night.undone"> = ({ store, tables, action, payload: p }) => {
  const d = store.dream(p.id);
  if (d === undefined || d.state === "undone") return { is: "already" };
  const until = d.finished_at ?? d.started_at;
  const night: Night = { computer: action.computer, from: d.started_at, until };
  tables.set(`${UNDONE}${p.id}`, JSON.stringify(night));
  const felt = (JSON.parse(d.shown) as string[]).flatMap((id) => store.feelingsFor(id).filter((f) => f.source === DREAMT && f.created_at >= d.started_at && f.created_at <= until).map((f) => f.id));
  if (felt.length > 0) store.retractFeelings(felt);
  for (const r of tables.db.all<{ action_id: string; seq: number | null; action: string }>("SELECT action_id, seq, action FROM sync_aside WHERE kind = 'mark.feelings'")) {
    const a = readJson(r.action);
    if (a === null || a.payload === null || !allUndone(tables, a)) continue;
    tables.letGo(r.action_id);
    tables.markApplied(r.action_id, r.seq, store.now(), TAKEN_BACK);
  }
  store.updateDream(p.id, { state: "undone" });
  return { is: "applied" };
};

/** Nothing in it but what an undone night did. */
function allUndone(tables: SyncTables, a: AnyAction): boolean {
  const feelings = (a as Action<"mark.feelings">).payload?.feelings ?? [];
  return feelings.length > 0 && stillFelt(tables, a.computer, feelings).length === 0;
}
