/** HANDOFFS: written and retired. */
import { handoffTitle } from "../../handoff/index.js";
import { EARLIER_OF_META } from "../../store/operational.js";
import { localDate } from "../../time.js";
import { folderOf, input } from "./birth.js";
import type { PutInput } from "../../store/index.js";
import type { Handler } from "../apply.js";
import type { MemoryAsWritten } from "../types.js";

/**
 * A handoff written on another computer (`handoff.write`), filed under this
 * computer's folder for the same project. One with no folder here waits for
 * one. Its title is made again here: the store's own names a path. Builder D.
 */
export const handoffWrite: Handler<"handoff.write"> = (ctx) => {
  const { store, tables, action, payload: p, here } = ctx;
  const folder = folderOf(tables, p.project);
  if (folder === null) return { is: "waiting", reason: "no-folder-for-project" };
  const id = here(p.memory.id);
  if (store.holdState(id) !== null) return { is: "waiting", reason: "on-a-delete" };
  // The day it was written, in this store's own count: how long it shows is counted from it.
  const day = store.livedDayOn(localDate(action.at, store.zone()));
  const local = (m: MemoryAsWritten, more: Record<string, unknown> = {}): PutInput => {
    const put = input(ctx, { ...m, project: p.project });
    return { ...put, title: handoffTitle(folder), meta: { ...put.meta, scope: folder, writtenDay: day, ...more } };
  };
  const had = store.row(id);
  const now = local(p.memory);
  if (had === undefined) {
    store.put(now);
  } else {
    if (had.body === p.memory.body) return { is: "already" };
    const kept = p.rewrite?.earlier ?? null;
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
export const handoffRetire: Handler<"handoff.retire"> = ({ store, action, payload, here }) => {
  const id = here(payload.id);
  if (store.row(id)?.archived === 1) return { is: "already" };
  store.archive(id, payload.reason, { authoredAt: action.at });
  return { is: "applied" };
};
