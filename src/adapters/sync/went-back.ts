/**
 * BACK TO AN OLDER COPY (2027-01-02): `import` puts one in place of a memory
 * that syncs, or did. The one set aside is the only one that knows what its
 * account hasn't heard, and what comes next if sync is turned on again: both
 * are said before the yes.
 */
import { accountOf } from "./account.js";
import type { Store } from "../../core/store/index.js";
import { STATE } from "../../core/sync/tables.js";
import type { SyncTables } from "../../core/sync/tables.js";

/** In `sync_state`, which is never sent: the id of the account this memory was in when an older copy took its place. Gone once sync is on. */
export const WENT_BACK = "round.wentBack";

export interface Leaves {
  /** The account it is in, or was. */
  readonly account: string;
  readonly on: boolean;
  /** Made here and not in the account yet, as far as the queue knows with sync on: memories deleted, deletes undone, and other changes. */
  readonly deletes: number;
  readonly undos: number;
  readonly others: number;
  /** More may be unsent than is in the queue: its rows are still to be read into it. */
  readonly more: boolean;
}

/** What an older copy would take the place of. Null: this memory is in no account. */
export function leaves(store: Pick<Store, "syncRead">): Leaves | null {
  return store.syncRead((t) => {
    const account = accountOf(t)?.id ?? t.get(WENT_BACK);
    if (account === undefined || account === null) return null;
    // Those the account refused aren't counted: no round would send them, and what they were about may have gone another way.
    const rows = t.db.all<{ kind: string; state: string; id: string | null; heldAt: number | null; on: string | null }>(
      "SELECT kind, state, json_extract(action, '$.payload.id') AS id, json_extract(action, '$.payload.heldAt') AS heldAt, json_extract(action, '$.payload.with') AS \"on\" FROM sync_queue WHERE json_valid(action) AND (state IN ('queued', 'night') OR (kind = 'hold' AND state = 'refused'))",
    ).map((q) => ({ ...q, id: q.id === null ? null : t.here(q.id) }));
    const queued = rows.filter((q) => q.state !== "refused");
    // One ask to delete: an undo takes back that one, and not a later one of the same memory.
    const ask = (q: { readonly id: string | null; readonly heldAt: number | null }): string => `${String(q.id)} ${String(q.heldAt)}`;
    const asks = (of: typeof rows, kind: string): Set<string> => new Set(of.filter((q) => q.kind === kind).map(ask));
    // One undone before it was sent never goes, and its undo is no news to the account.
    const [neverSent, back] = [asks(rows, "hold"), asks(queued, "release")];
    // The erase after 24 hours is the end of its delete; one asked for outright is a delete of its own.
    // What goes with one that is deleted is that same delete.
    const deletes = new Set(queued.filter((q) => (q.kind === "hold" && q.on === null && !back.has(ask(q))) || (q.kind === "erase" && q.heldAt === null)).map((q) => q.id));
    // By their moment: all that came back with one undo was deleted at that one.
    const undos = new Set(queued.filter((q) => q.kind === "release" && !neverSent.has(ask(q)) && !deletes.has(q.id)).map((q) => q.heldAt));
    // That a memory was used is nothing a person did.
    const others = queued.filter((q) => !["hold", "release", "erase", "delete.found", "use"].includes(q.kind)).length;
    const more = t.get(STATE.ROWS_OWED) !== undefined || t.get(STATE.GAP_SINCE) !== undefined;
    return { account, on: t.on(), deletes: deletes.size, undos: undos.size, others, more };
  }) ?? null;
}

/** Is there something a round could still tell the account? */
export const unsent = (l: Leaves): boolean => l.on && (l.more || l.deletes + l.undos + l.others > 0);

const count = (n: number, one: string, many: string): string[] => (n === 0 ? [] : [`${String(n)} ${n === 1 ? one : many}`]);
const list = (of: readonly string[]): string => (of.length < 2 ? of.join("") : `${of.slice(0, -1).join(", ")} and ${of[of.length - 1]!}`);

/** Said before the older copy takes its place. With sync on, a round has just tried to send it all. */
export function leavesWords(l: Leaves): readonly string[] {
  if (!l.on)
    return [
      "Sync is off here. Your online account and your other computers don't know of what was saved, corrected or deleted here since it was turned off, nor of a delete undone since, and won't if you go on.",
      "What you deleted here in that time is still there, and you would have to delete it again. To send it all first, stop here and run `counterparts sync --on`.",
    ];
  if (!unsent(l)) return [];
  const asked = [...count(l.deletes, "delete", "deletes"), ...count(l.undos, "undone delete", "undone deletes")];
  const one = l.deletes + l.undos + l.others === 1;
  const what = [...asked, ...(asked.length === 0 ? count(l.others, "change", "changes") : count(l.others, "other change", "other changes"))];
  return [
    l.more
      ? `Not everything done here has reached your online account${asked.length === 0 ? "" : ` (${list(asked)} among it)`}: it couldn't all be sent just now. What hasn't never will if you go on.`
      : `${list(what)} made here ${one ? "hasn't" : "haven't"} reached your online account: ${one ? "it" : "they"} couldn't be sent just now, and never will be if you go on.`,
    ...(l.deletes === 0 && !l.more ? [] : ["What you deleted and couldn't be sent is still online and on your other computers, and you would have to delete it again."]),
    ...(l.undos === 0 ? [] : ["What you brought back with an undo that couldn't be sent is deleted there all the same, 24 hours after you deleted it."]),
    "To send it first, stop here, and come back once `counterparts sync --now` gets through.",
  ];
}

/** In the older copy, before it is put in place. Null too for a file that isn't known for this memory's own: it goes by the ordinary words. */
export const noteWentBack = (t: SyncTables, l: Leaves | null): void => t.set(WENT_BACK, l === null ? null : l.account);
export const wentBackDone = (t: SyncTables): void => t.set(WENT_BACK, null);

export interface WentBack {
  /** The account signed in to is the one it was in. */
  readonly same: boolean;
  /** Said before the yes to turning sync on. */
  readonly words: string;
}
export function wentBack(store: Pick<Store, "syncRead">, account: string): WentBack | null {
  const was = store.syncRead((t) => t.get(WENT_BACK)) ?? null;
  if (was === null) return null;
  return was === account
    ? { same: true, words: "This is an older copy of a memory that is in this account. Turning sync on brings it up to date: what was saved and corrected since comes back here, and what was deleted since goes from here again." }
    : { same: false, words: "This is an older copy of a memory that was in another account. Going on puts what it holds into this one." };
}
