/**
 * ONE MEMORY TAKEN INTO ANOTHER, ONCE, both on this machine as two stores: what
 * a move-in does when the online memory has been lived in. The one that is
 * taken is only read. Nothing is sent anywhere.
 *
 * It is the same merge a log makes: the rows read as actions (`rows.ts`), and
 * applied by the one way in (`apply.ts`), under a log that exists only here.
 * So running it again with the same memory, or a newer copy of it, adds only
 * what is new.
 *
 * NOTHING CHANGES BEFORE THERE IS A COPY: `backup` is called first and must say
 * the store is safe somewhere. If it throws, or says no, nothing was touched.
 *
 * SYNC IS LEFT AS IT WAS. Where it was off it is off again after: only ids are
 * kept (what was taken, and which two ids are one memory), no words.
 */
import { createHash } from "node:crypto";

import { exactCopiesOf } from "../../store/joined-copies.js";
import { applyIncoming } from "../apply.js";
import { mergeActionId } from "../record.js";
import { STATE } from "../tables.js";
import { strayIn } from "../travel.js";
import { envelope, queueRows } from "./queue.js";
import { readRows } from "./rows.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { ActionDraft, AnyAction, ComputerId, LogId, Ref } from "../types.js";
import type { LeftBehind } from "./rows.js";

export interface MergeStoresOptions {
  /** Whose rows these are: the same for every copy of that store (`computerOf`). */
  readonly computer: ComputerId;
  /** Make a copy of `into` that outlives this, and say so. Anything but true: nothing is changed. */
  readonly backup: () => boolean;
  /** Only these actions. The way back carries over only what was done since (`undo.ts`). */
  readonly only?: (draft: ActionDraft) => boolean;
  readonly pageSize?: number;
}

export type MergeStoresReport =
  | {
      readonly ok: true;
      /** Live memories in `into`, before and after. */
      readonly before: number;
      readonly after: number;
      /** Memories that both had under different ids and are one now. */
      readonly joined: number;
      /** What couldn't be placed: the kind and why. It is still where it came from. */
      readonly aside: readonly { readonly id: string; readonly kind: string; readonly why: string }[];
      readonly left: readonly LeftBehind[];
      /** Pairs to look at: both sides had changed one thing. */
      readonly clashes: number;
    }
  | { readonly ok: false; readonly reason: "no-backup" };

/** One store's own id for this: every copy of it gives the same. By its first row, which no delete removes. */
export function computerOf(store: Store): ComputerId {
  const first = store.syncRead((t) => t.db.get<{ id: string; at: number | null }>("SELECT id, created_at AS at FROM memories ORDER BY rowid LIMIT 1"));
  return `cmp_${createHash("sha256").update(`${first?.id ?? "empty"} ${String(first?.at ?? 0)}`).digest("hex").slice(0, 18)}`;
}

export function mergeStores(from: Store, into: Store, opts: MergeStoresOptions): MergeStoresReport {
  if (!opts.backup()) return { ok: false, reason: "no-backup" };
  const before = into.countMemories({ type: "memory", archived: false });
  const read = readRows(from, { computer: opts.computer });
  const left = [...read.left];
  const drafts = opts.only === undefined ? [...read.drafts] : read.drafts.filter(opts.only);
  const deletes = drafts.filter((d) => d.kind === "hold" || d.kind === "erase").length;
  drafts.splice(deletes, 0, ...twinsOfDeleted(from, into, opts.computer));
  const actions: AnyAction[] = [];
  for (const d of drafts) {
    const a = envelope(d, opts.computer, from.now());
    const stray = strayIn(a.payload);
    if (stray === null) actions.push(a);
    else left.push({ id: a.id, why: `must-not-travel:${stray}` });
  }

  const log = `log_merge_${opts.computer.slice(4)}` as LogId;
  const had = into.syncRead((t) => ({ on: t.on(), state: stateOf(t), same: count(t, "sync_same"), clashes: count(t, "sync_clashes") }))!;
  const ours = new Set(actions.map((a) => a.id));
  const queued = new Set(into.syncRead((t) => t.db.all<{ id: string }>("SELECT action_id AS id FROM sync_queue").map((r) => r.id)));
  into.syncStep((t) => {
    t.turnOn();
    t.follow(log);
  });
  let aside: { id: string; kind: string; why: string }[] = [];
  try {
    const size = opts.pageSize ?? 500;
    for (let i = 0; i < actions.length; i += size) {
      const page = actions.slice(i, i + size);
      const r = applyIncoming(into, {
        ok: true, log, after: i, through: i + page.length, more: i + size < actions.length, head: actions.length,
        entries: page.map((action, n) => ({ seq: i + n + 1, receivedAt: into.now(), action })),
      });
      if (!r.ok) throw new Error(`merge: ${r.reason}`);
    }
  } finally {
    into.syncStep((t) => {
      const kept = [...t.aside(), ...t.waiting()].filter((r) => ours.has(r.action_id));
      aside = kept.map((r) => ({ id: r.action_id, kind: r.kind ?? "unknown", why: r.reason }));
      // Their words aren't kept here twice over: they are still in the store they came from, and a later try sends them again.
      if (!had.on) for (const r of kept) t.letGo(r.action_id);
      // Said to a log that isn't there.
      if (!had.on) for (const q of t.unsent(1_000_000)) if (!queued.has(q.action_id)) t.db.run("DELETE FROM sync_queue WHERE action_id = ?", q.action_id);
      restore(t, had.state);
    });
  }
  // An account whose log has begun: what came in goes to its other computers.
  if (had.on) left.push(...queueRows(into).left);
  const now = into.syncRead((t) => ({ same: count(t, "sync_same"), clashes: count(t, "sync_clashes") }))!;
  return { ok: true, before, after: into.countMemories({ type: "memory", archived: false }), joined: now.same - had.same, aside, left, clashes: now.clashes - had.clashes };
}

/**
 * WHAT A DELETE ON ITS 24 HOURS ALSO COVERS ON THE OTHER SIDE: the same words
 * saved there on their own, before the delete. They go with it, and come back
 * with its undo. One already erased left no words to look for, here or there.
 */
function twinsOfDeleted(from: Store, into: Store, computer: ComputerId): ActionDraft[] {
  const out: ActionDraft[] = [];
  const holds = from.holds();
  if (holds.length === 0) return out;
  for (const h of holds) {
    const doc = from.heldProse(h.id);
    if (doc === null || doc.body === "") continue;
    const same = into.syncRead((t) => t.db.all<{ id: Ref; at: number | null }>("SELECT id, created_at AS at FROM memories WHERE type = 'memory' AND body = ? AND id != ?", doc.body, h.id)) ?? [];
    for (const r of same) {
      // Kept apart on the deleting side too: the person was told of it there and left it.
      if ((r.at ?? 0) > h.at || into.holdState(r.id) !== null || (from.row(r.id)?.body ?? "") === doc.body) continue;
      for (const id of [r.id, ...exactCopiesOf(into, r.id)]) out.push({ id: mergeActionId(computer, `twin_${id}_${String(h.at)}`), at: h.at, kind: "hold", payload: { id, heldAt: h.at, with: h.id, unnamed: false } });
    }
  }
  return out;
}

const KEYS: readonly string[] = [STATE.ON, STATE.COMPUTER, STATE.LOG, STATE.CURSOR, STATE.WRITER_LEVEL, STATE.GAP_SINCE];
const stateOf = (t: SyncTables): ReadonlyMap<string, string | undefined> => new Map(KEYS.map((k) => [k, t.get(k)]));
function restore(t: SyncTables, was: ReadonlyMap<string, string | undefined>): void {
  for (const [k, v] of was) t.set(k, v ?? null);
}
const count = (t: SyncTables, table: string): number => t.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)?.n ?? 0;
