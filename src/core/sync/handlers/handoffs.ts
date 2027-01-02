/** HANDOFFS: written and retired. */
import { handoffAuthorship, handoffTitle } from "../../handoff/index.js";
import { EARLIER_OF_META } from "../../store/operational.js";
import { localDate } from "../../time.js";
import { STATE, readJson } from "../tables.js";
import { folderOf, input } from "./birth.js";
import type { PutInput, Store } from "../../store/index.js";
import type { Handler } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { Action, ActionId, Instant, MemoryAsWritten, Ref } from "../types.js";

/**
 * THE ONLINE MEMORY HAS NO FOLDERS, so no handoff is ever its own. It carries
 * the live ones for computers that join later: until one is retired or written
 * over, and `CARRIED_DAYS` at most. Then its words go. Carried is not waiting:
 * nothing is counted, shown or tried again.
 */
export const CARRIED = "for-other-computers";
export const CARRIED_DAYS = 30;
/** On a computer: it waits for its project to be opened here, as long as the online memory would carry it. */
export const NO_FOLDER = "no-folder-for-project";

/** What is carried is the handoff as it stands, without what it was written over. */
export function asCarried(a: Action<"handoff.write">): Action<"handoff.write"> {
  return a.payload === null ? a : { ...a, words: [a.payload.memory.id], payload: { ...a.payload, rewrite: null } };
}

/** The writes of one handoff that are kept here unapplied, but for `but`: finished with. */
export function dropWrites(store: Store, tables: SyncTables, handoff: Ref, but?: ActionId): number {
  const rows = tables.db.all<{ action_id: string; seq: number | null; action: string }>(
    "SELECT a.action_id, a.seq, a.action FROM sync_refs r JOIN sync_aside a ON a.action_id = r.action_id WHERE r.place = 'aside' AND r.how = 'words' AND r.ref = ? AND a.kind = 'handoff.write'",
    handoff,
  );
  const its = rows.filter((r) => r.action_id !== but && (readJson(r.action) as Action<"handoff.write"> | null)?.payload?.memory.id === handoff);
  for (const r of its) {
    tables.letGo(r.action_id);
    tables.markApplied(r.action_id, r.seq, store.now(), "finished");
  }
  return its.length;
}

/** Let go of what has been carried, or has waited for a project that was never opened here, long enough, whether or not anything else happens. When the next is due, or null. */
export function endCarried(store: Store): { readonly ended: number; readonly next: Instant | null } {
  const stay = CARRIED_DAYS * 86_400_000;
  return store.syncStep((tables) => {
    const old = tables.db.all<{ action_id: string; seq: number | null }>("SELECT action_id, seq FROM sync_aside WHERE (state = 'carried' OR (state = 'waiting' AND reason = ?)) AND since <= ?", NO_FOLDER, store.now() - stay);
    for (const r of old) {
      tables.letGo(r.action_id);
      tables.markApplied(r.action_id, r.seq, store.now(), "finished");
    }
    const first = tables.db.get<{ since: number | null }>("SELECT MIN(since) AS since FROM sync_aside WHERE state = 'carried'")?.since ?? null;
    return { ended: old.length, next: first === null ? null : first + stay };
  });
}

/** Noted for a handoff retired before it could be one here, so that it doesn't come back with rows sent again. */
const retiredKey = (handoff: Ref): string => `retired_${handoff}`;

/**
 * A handoff written on another computer (`handoff.write`), filed under this
 * computer's folder for the same project. One with no folder here waits for
 * one, or is carried. Its title is made again here: the store's own names a path. Builder D.
 */
export const handoffWrite: Handler<"handoff.write"> = (ctx) => {
  const { store, tables, action, payload: p, here } = ctx;
  const id = here(p.memory.id);
  const over = tables.db.get<{ at: number }>("SELECT at FROM sync_applied WHERE action_id = ?", retiredKey(id))?.at;
  if (over !== undefined && action.at <= over) return { is: "already" };
  const folder = folderOf(tables, p.project);
  if (folder === null) return { is: "waiting", reason: tables.get(STATE.LOG_IDENTITY) === undefined ? NO_FOLDER : CARRIED };
  if (store.holdState(id) !== null) return { is: "waiting", reason: "on-a-delete" };
  // The day it was written, in this store's own count: how long it shows is counted from it.
  const day = store.livedDayOn(localDate(action.at, store.zone()));
  const local = (m: MemoryAsWritten, more: Record<string, unknown> = {}): PutInput => {
    const put = input(ctx, { ...m, project: p.project });
    return { ...put, title: handoffTitle(folder), meta: { ...put.meta, scope: folder, writtenDay: day, ...more } };
  };
  const had = store.row(id);
  const now = local(p.memory);
  const kept = p.rewrite?.earlier ?? null;
  if (had === undefined) {
    store.put(now);
    if (kept !== null && store.row(kept.id) === undefined) {
      store.put(local(kept, { [EARLIER_OF_META]: id }));
      store.archive(kept.id, "handoff-cleared");
    }
  } else {
    // An older wording, sent again.
    if (had.body === p.memory.body || action.at < (handoffAuthorship(store, id)?.at ?? 0)) return { is: "already" };
    store.reviseKeeping(
      id,
      { body: now.body, title: handoffTitle(folder), meta: now.meta ?? {}, ...(now.model === undefined ? {} : { model: now.model }), reason: "handoff", authoredAt: action.at },
      () => (kept === null || store.row(kept.id) !== undefined ? null : local(kept, { [EARLIER_OF_META]: id })),
      "handoff-cleared",
    );
  }
  store.updatePhysics(id, { lastUsedDay: day });
  return { is: "applied" };
};

/** A handoff finished with on another computer (`handoff.retire`). Builder D. */
export const handoffRetire: Handler<"handoff.retire"> = ({ store, tables, action, payload, here }) => {
  const id = here(payload.id);
  if (store.holdState(id) !== null) return { is: "waiting", reason: "on-a-delete" };
  if (store.row(id) === undefined) {
    // Never one here: what waited to be, or was carried, is finished with.
    dropWrites(store, tables, payload.id);
    tables.markApplied(retiredKey(id), null, action.at, "finished");
    return { is: "already" };
  }
  if (store.row(id)?.archived === 1) return { is: "already" };
  store.archive(id, payload.reason, { authoredAt: action.at });
  return { is: "applied" };
};
