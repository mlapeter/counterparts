/**
 * A night taken back on the computer that ran it (`night.undone`). What that
 * put right came as entries of its own; its feelings have no entry to take
 * them back, so they go here. Its journal stays, marked undone. Builder E.
 */
import type { Handler } from "../apply.js";

export const nightUndone: Handler<"night.undone"> = ({ store, payload: p }) => {
  const d = store.dream(p.id);
  if (d === undefined || d.state === "undone") return { is: "already" };
  const until = d.finished_at ?? d.started_at;
  const felt = (JSON.parse(d.shown) as string[]).flatMap((id) => store.feelingsFor(id).filter((f) => f.source === "dream" && f.created_at >= d.started_at && f.created_at <= until).map((f) => f.id));
  if (felt.length > 0) store.retractFeelings(felt);
  store.updateDream(p.id, { state: "undone" });
  return { is: "applied" };
};
