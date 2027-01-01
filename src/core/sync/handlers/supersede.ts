/**
 * An old memory gave way to a newer one on another computer (`supersede`). Two
 * successors made apart are both kept and flagged as a pair that disagrees;
 * the old memory points at the later one, on every computer. Builder D.
 */
import { createHash } from "node:crypto";

import { REPLACED, later, setStamps, stampsOf } from "./land.js";
import type { Stamp } from "./land.js";
import type { Handler } from "../apply.js";
import type { Ref } from "../types.js";

/** Made from its two memories, so every computer that finds the pair gives it one id. */
export function pairId(x: Ref, y: Ref): Ref {
  return `ctr_${createHash("sha256").update([x, y].sort().join(" ")).digest("hex").slice(0, 12)}`;
}

export const supersede: Handler<"supersede"> = ({ store, tables, action, payload, here, gone }) => {
  const old = here(payload.old);
  const by = here(payload.by);
  // The newer one was erased here: the old one stays as it is, and its own fate is its own action.
  if (gone.length > 0 || old === by) return { is: "already" };
  const row = store.row(old);
  if (row === undefined) return { is: "waiting", reason: "not-here-yet" };
  const stood = row.superseded_by;
  if (stood === by) return { is: "already" };

  const stamps = stampsOf(store, tables, old);
  const mine: Stamp = [action.at, action.computer];
  const wins = stood === null || later(mine, stamps[REPLACED]);
  if (wins) {
    store.supersedeInto(old, by, payload.reason, { authoredAt: action.at });
    setStamps(store, tables, old, { ...stamps, [REPLACED]: mine });
  }
  if (stood !== null) {
    if (store.row(stood)?.archived === 0 && store.row(by)?.archived === 0) store.flagContradiction({ id: pairId(stood, by), x: stood, y: by, source: "sync", day: store.livedDay() });
    return { is: wins ? "applied" : "already", clash: { what: "two-replacements", stands: wins ? by : stood, other: wins ? stood : by } };
  }
  // Corrected here while it was being replaced there. Both are kept.
  if (payload.saw !== "" && payload.saw !== row.content_hash) return { is: "applied", clash: { what: "corrected-and-replaced", stands: by, other: old } };
  return { is: "applied" };
};
