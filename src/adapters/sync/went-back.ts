/**
 * BACK TO AN OLDER COPY (2027-01-02): `import` puts one in place of a memory
 * that syncs, or did. The one set aside is the only one that knows what its
 * account hasn't heard, and what comes next if sync is turned on again: both
 * are said before the yes.
 */
import { accountOf } from "./account.js";
import type { Store } from "../../core/store/index.js";
import type { SyncTables } from "../../core/sync/tables.js";

/** In `sync_state`, which is never sent: the id of the account this memory was in when an older copy took its place. Gone once sync is on. */
export const WENT_BACK = "round.wentBack";

export interface Leaves {
  /** The account it is in, or was. */
  readonly account: string;
  readonly on: boolean;
  /** Made here and not in the account yet, as far as is known with sync on: memories deleted, and other changes. */
  readonly deletes: number;
  readonly others: number;
}

/** What an older copy would take the place of. Null: this memory is in no account. */
export function leaves(store: Pick<Store, "syncRead">): Leaves | null {
  return store.syncRead((t) => {
    const account = accountOf(t)?.id ?? t.get(WENT_BACK);
    if (account === undefined || account === null) return null;
    // That a memory was used is nothing a person did.
    const queued = t.db.all<{ kind: string; id: string | null; heldAt: number | null; on: string | null }>(
      "SELECT kind, json_extract(action, '$.payload.id') AS id, json_extract(action, '$.payload.heldAt') AS heldAt, json_extract(action, '$.payload.with') AS \"on\" FROM sync_queue WHERE state IN ('queued', 'night') AND kind <> 'use' AND json_valid(action)",
    ).map((q) => ({ ...q, id: q.id === null ? null : t.here(q.id) }));
    const back = new Set(queued.filter((q) => q.kind === "release").map((q) => q.id));
    // What goes with one that is deleted is that same delete; the erase after 24 hours is its end, and one asked for outright a delete of its own.
    const held = queued.filter((q) => q.kind === "hold" && !back.has(q.id));
    const gone = new Set([...held.filter((q) => q.on === null), ...queued.filter((q) => q.kind === "erase" && q.heldAt === null)].map((q) => q.id));
    const others = queued.filter((q) => !["hold", "release", "erase", "delete.found"].includes(q.kind)).length;
    return { account, on: t.on(), deletes: gone.size, others };
  }) ?? null;
}

const count = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`;

/** Said before the older copy takes its place. */
export function leavesWords(l: Leaves): readonly string[] {
  if (!l.on)
    return [
      "Sync is off here. Your online account and your other computers don't know of what was saved, corrected or deleted here since it was turned off, and won't if you go on.",
      "What you deleted here in that time is still there, and you would have to delete it again. To send it all first, stop here and run `counterparts sync --on`.",
    ];
  if (l.deletes + l.others === 0) return [];
  const what = [l.deletes === 0 ? [] : [count(l.deletes, "delete", "deletes")], l.others === 0 ? [] : [l.deletes === 0 ? count(l.others, "change", "changes") : count(l.others, "other change", "other changes")]].flat().join(" and ");
  const one = l.deletes + l.others === 1;
  return [
    `${what} made here ${one ? "hasn't" : "haven't"} reached your online account, and won't if you go on. To send ${one ? "it" : "them"} first, stop here and run \`counterparts sync --now\`.`,
    ...(l.deletes === 0 ? [] : ["If your account can't be reached, that won't help: what you deleted is then still online and on your other computers, and you would have to delete it again."]),
  ];
}

/** In the older copy, before it is put in place. */
export const noteWentBack = (t: SyncTables, l: Leaves | null): void => t.set(WENT_BACK, l === null ? null : l.account);
export const wentBackDone = (t: SyncTables): void => t.set(WENT_BACK, null);

/** Said before the yes to turning sync on, where the account is the one it was in. */
export const wentBackWords = (store: Pick<Store, "syncRead">, account: string): string | null =>
  store.syncRead((t) => t.get(WENT_BACK)) === account
    ? "This is an older copy of a memory that is in this account. Turning sync on brings it up to date: what was saved and corrected since comes back here, and what was deleted since goes from here again."
    : null;
