/**
 * "THE LAST ONE IN THE LOG STANDS", for a decision that replaces the one before
 * it: what a memory is about, the owner's keep or let-go, a setting. Entries
 * arrive in the log's order but for two: this computer's own, which it did
 * before reading, and one that waited. Both are asked for here. Builder D.
 */
import { readJson } from "../tables.js";
import type { ApplyContext } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { ActionKind, AnyAction, Ref } from "../types.js";

/**
 * Is a later word on this already here? If not, this one is now the last.
 * `what`: the thing decided on. `names`: is this own action about it? An
 * envelope is all that is left of one the log has taken, so where the payload
 * alone could tell, one of the kind counts only while it is still to send.
 */
export function spokenOver<K extends ActionKind>({ tables, action, seq }: ApplyContext<K>, what: string, names: (a: AnyAction) => boolean): boolean {
  const key = `last.${action.kind}.${what}`;
  const at = seq ?? 0;
  if (Number(tables.get(key) ?? -1) > at) return true;
  if (ownAfter(tables, action.kind, at).some(names)) return true;
  tables.set(key, String(at));
  return false;
}

/** This computer's own of a kind that the log has, or will have, after `seq`. */
export function ownAfter(tables: SyncTables, kind: ActionKind, seq: number): AnyAction[] {
  return tables.db
    .all<{ action: string }>("SELECT action FROM sync_queue WHERE kind = ? AND (state = 'queued' OR (state = 'sent' AND seq > ?)) ORDER BY n", kind, seq)
    .flatMap((r) => readJson(r.action) ?? []);
}

export const needing = (...ids: readonly Ref[]) => (a: AnyAction): boolean => ids.every((id) => a.needs.includes(id));
/** An own action whose payload has this value under `key`. */
export const saying = (key: string, value: string) => (a: AnyAction): boolean => (a.payload as Record<string, unknown> | null)?.[key] === value;
