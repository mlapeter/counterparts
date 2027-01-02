/**
 * A night taken back on the computer that ran it (`night.undone`). What that
 * put right came as entries of its own; its feelings have no entry to take
 * them back, so they go here, and the questions it raised that nobody has
 * settled. Its journal stays, marked undone. Builder E.
 *
 * SOME OF IT MAY BE LATE: waiting for a memory that isn't here yet, or after
 * this in the log. So the night's time is noted with its computer, what waits
 * is finished with now, and `mark.feelings` and `flag` ask it of what comes.
 * What the person did in that time isn't the dream's, and lands.
 */
import { readJson } from "../tables.js";
import { TAKEN_BACK } from "./order.js";
import type { SyncTables } from "../tables.js";
import type { Action, AnyAction, ComputerId, FeelingAsWritten, Instant } from "../types.js";
import type { Handler } from "../apply.js";

/** What a dream's feelings and the pairs it flagged carry as their source. */
const DREAMT = "dream";
const UNDONE = "night.undone.";
/** + a pair's id here: `<computer> <instant>`, when a dream on another computer flagged it. */
const FLAGGED = "night.flag.";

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

/** Did an undone night raise this question? */
export const raisedByUndone = (tables: SyncTables, a: Action<"flag">): boolean => a.payload?.source === DREAMT && undoneNights(tables).some((n) => within(n, a.computer, a.at));

/** A dream elsewhere raised it, as this pair here: for when its night is taken back. */
export function noteRaised(tables: SyncTables, a: Action<"flag">, pair: string): void {
  if (a.payload?.source === DREAMT) tables.set(`${FLAGGED}${pair}`, `${a.computer} ${String(a.at)}`);
}

export const nightUndone: Handler<"night.undone"> = ({ store, tables, action, payload: p }) => {
  const d = store.dream(p.id);
  if (d === undefined || d.state === "undone") return { is: "already" };
  const until = d.finished_at ?? d.started_at;
  const night: Night = { computer: action.computer, from: d.started_at, until };
  tables.set(`${UNDONE}${p.id}`, JSON.stringify(night));
  const felt = (JSON.parse(d.shown) as string[]).flatMap((id) => store.feelingsFor(id).filter((f) => f.source === DREAMT && f.created_at >= d.started_at && f.created_at <= until).map((f) => f.id));
  if (felt.length > 0) store.retractFeelings(felt);
  for (const r of tables.db.all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE key LIKE ?", `${FLAGGED}%`)) {
    const [computer, at] = r.value.split(" ") as [ComputerId, string];
    if (!within(night, computer, Number(at))) continue;
    // One settled since stands.
    store.withdrawContradiction(r.key.slice(FLAGGED.length));
    tables.set(r.key, null);
  }
  for (const r of tables.db.all<{ action_id: string; seq: number | null; action: string }>("SELECT action_id, seq, action FROM sync_aside WHERE kind IN ('mark.feelings', 'flag')")) {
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
  if (a.kind === "flag") return raisedByUndone(tables, a as Action<"flag">);
  const feelings = (a as Action<"mark.feelings">).payload?.feelings ?? [];
  return feelings.length > 0 && stillFelt(tables, a.computer, feelings).length === 0;
}
