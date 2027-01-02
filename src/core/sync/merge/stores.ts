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
import { createHash, randomBytes } from "node:crypto";

import { releaseHold } from "../../removal-hold.js";
import { exactCopiesOf } from "../../store/joined-copies.js";
import { applyIncoming } from "../apply.js";
import { HELD_ERASE_WHY, asksOf } from "../delete-state.js";
import { mergeActionId } from "../record.js";
import { STATE } from "../tables.js";
import { strayIn } from "../travel.js";
import { envelope, queueRows, whatOf } from "./queue.js";
import { addedAt, isLaterPart, readRows, secretOf } from "./rows.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { ActionDraft, AnyAction, ComputerId, Instant, LogId, MemoryAsWritten, Ref } from "../types.js";
import type { LeftBehind } from "./rows.js";

export interface MergeStoresOptions {
  /** Whose rows these are: the same for every copy of that store (`computerOf`). */
  readonly computer: ComputerId;
  /** Make a copy of `into` that outlives this, and say so. Anything but true: nothing is changed. */
  readonly backup: () => boolean;
  /** Only these actions. The way back carries over only what was done since (`unmerge`). */
  readonly only?: (draft: ActionDraft) => boolean;
  /** What `markOf` is keyed with, when not `into`'s own secret. */
  readonly key?: string;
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
      /**
       * Memories here that were corrected from words the other side has since deleted: the deleted words are one of
       * their earlier versions. In one memory a delete names these and leaves them; so does this.
       */
      readonly alsoEarlier: readonly Ref[];
      /** What use had linked there, memory to memory and word to memory. None of it is brought: each store learns its own (CONTRACT §4). */
      readonly links: number;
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
  const folders = nameFolders(from, into);
  const read = readRows(from, { computer: opts.computer, key: opts.key ?? secretOf(into) });
  const left = [...read.left];
  const drafts = opts.only === undefined ? [...read.drafts] : read.drafts.filter(opts.only);
  const deletes = drafts.filter((d) => d.kind === "hold" || d.kind === "erase" || d.kind === "release").length;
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
  const undone = drafts.flatMap((d) => (d.kind === "release" ? [d.payload] : []));
  let aside: { id: string; kind: string; why: string }[] = [];
  try {
    unerase(into, undone, actions);
    takeAgain(into, actions);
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
      // Applied, and in no log: if the one it came into syncs, its other computers have still to hear of them (`queueRows`).
      for (const id of ours) t.db.run("UPDATE sync_applied SET seq = NULL WHERE action_id = ?", id);
      restore(t, had.state);
      folders.forget(t);
    });
  }
  // An account whose log has begun: what came in goes to its other computers.
  if (had.on) left.push(...queueRows(into).left);
  const now = into.syncRead((t) => ({ same: count(t, "sync_same"), clashes: count(t, "sync_clashes") }))!;
  return { ok: true, before, after: into.countMemories({ type: "memory", archived: false }), joined: now.same - had.same, aside, left, alsoEarlier: earlierOfDeleted(from, into), links: linksOf(from), clashes: now.clashes - had.clashes };
}

/**
 * TAKEN BACK THERE, AND ERASED HERE WHEN ITS DAY WAS OVER: this store heard of the delete in one merge and never of the
 * undo. Its words are in the one being taken in, so the erase is lifted and it is applied again from its row. Only where
 * every delete of it that stands here was undone there, and never an erase made at once, which is final.
 * (`deletes.ts#bringBack` does it from a log.)
 */
function unerase(into: Store, undone: readonly { readonly id: Ref; readonly heldAt: Instant | null }[], actions: readonly AnyAction[]): void {
  for (const id of new Set(undone.map((u) => u.id))) {
    if (!into.isErased(id) || into.removalRecord(id).filter((r) => r.stage === "dark").at(-1)?.reason?.startsWith(HELD_ERASE_WHY) !== true) continue;
    const its = actions.filter((a) => a.words.includes(id));
    const there = new Set(undone.filter((u) => u.id === id).map((u) => u.heldAt));
    const { standing } = asksOf(into, id);
    const makesIt = its.some((a) => a.kind === "save" || a.kind === "card.save" || a.kind === "handoff.write");
    if (!makesIt || standing.length === 0 || !standing.every((at) => there.has(at))) continue;
    into.syncStep((t) => {
      if (!into.liftDenial(id, standing[0] as Instant)) return;
      for (const a of its) t.db.run("DELETE FROM sync_applied WHERE action_id = ?", a.id);
    });
  }
}

/**
 * AN ID THAT WAS HERE BEFORE, WITH OTHER WORDS: two copies of one store give the same `computerOf`, and corrections made
 * in both at one instant the same action id. What this store has neither as it stands nor as an earlier wording is taken.
 */
function takeAgain(into: Store, actions: readonly AnyAction[]): void {
  into.syncStep((t) => {
    for (const a of actions) {
      if ((a.kind !== "save" && a.kind !== "card.save" && a.kind !== "handoff.write") || isLaterPart(a.id) || !t.seen(a.id)) continue;
      const m = (a.payload as { memory: MemoryAsWritten }).memory;
      const id = t.here(m.id);
      const row = into.row(id);
      if (row === undefined || into.isErased(id) || into.holdState(id) !== null) continue;
      const same = (x: { title: string | null; body: string }): boolean => x.body === m.body && (a.kind === "handoff.write" || x.title === m.title);
      const has = same(row) || into.versions(id).some(same) || (row.type === "episode" && row.body.includes(m.body)) || (a.kind === "handoff.write" && into.earlierHandoffs(id).some((e) => into.row(e.id)?.body === m.body));
      if (!has) t.db.run("DELETE FROM sync_applied WHERE action_id = ?", a.id);
    }
  });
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

/** How many links use has made between memories still in recall, and from words to them. */
function linksOf(store: Store): number {
  const live = (col: string): string => `EXISTS (SELECT 1 FROM memories m WHERE m.id = ${col} AND m.archived = 0)`;
  return store.syncRead((t) => t.db.get<{ n: number }>(`SELECT (SELECT COUNT(*) FROM edges WHERE ${live("src")} AND ${live("dst")}) + (SELECT COUNT(*) FROM cue_edges WHERE ${live("memory_id")}) AS n`)?.n) ?? 0;
}

/** Live memories here with a deleted memory's words as an earlier version. */
function earlierOfDeleted(from: Store, into: Store): Ref[] {
  const out = new Set<Ref>();
  for (const h of from.holds()) {
    const body = from.heldProse(h.id)?.body ?? "";
    if (body === "") continue;
    for (const r of into.syncRead((t) => t.db.all<{ id: Ref }>("SELECT DISTINCT memory_id AS id FROM versions WHERE body = ?", body)) ?? []) {
      if (r.id !== h.id && into.holdState(r.id) === null && into.row(r.id)?.archived === 0) out.add(r.id);
    }
  }
  return [...out];
}

/**
 * ONE PERSON'S FOLDERS, ON THE WAY TO ANOTHER STORE OF THEIRS. Between computers
 * a folder goes as its project's git address, and one without an address stays.
 * Here the same paths are kept on both sides, as a move into an empty memory
 * keeps them, so each folder with no address has a made-up one for as long as
 * this takes: a handoff, and a memory's folder, arrive under the path they had.
 * It is random, in no action's id, and on neither side once this ends.
 */
function nameFolders(from: Store, into: Store): { forget(t: SyncTables): void } {
  const folders = new Set<string>(from.folderProjects().map((f) => f.folder));
  for (const r of from.syncRead((t) => t.db.all<{ f: string }>("SELECT DISTINCT origin_scope AS f FROM memories WHERE origin_scope IS NOT NULL")) ?? []) folders.add(r.f);
  const added: string[] = [];
  const made: string[] = [];
  const at = into.now();
  for (const folder of folders) {
    const known = from.syncRead((t) => t.addressOf(folder)) ?? into.syncRead((t) => t.addressOf(folder)) ?? null;
    const address = known ?? `${MADE_UP}${randomBytes(12).toString("hex")}`;
    if (known === null) made.push(folder);
    from.syncStep((t) => t.setAddress(folder, address, at));
    if (into.syncRead((t) => t.addressOf(folder)) !== address) {
      into.syncStep((t) => t.setAddress(folder, address, at));
      added.push(folder);
    }
  }
  return {
    forget: (t) => {
      from.syncStep((x) => made.forEach((f) => x.db.run("DELETE FROM sync_folders WHERE folder = ?", f)));
      for (const f of added) t.db.run("DELETE FROM sync_folders WHERE folder = ?", f);
      for (const table of ["memories", "versions"]) t.db.run(`UPDATE ${table} SET meta = json_remove(meta, '$.projectAddress') WHERE json_valid(meta) AND json_extract(meta, '$.projectAddress') LIKE ?`, `${MADE_UP}%`);
      t.db.run("DELETE FROM sync_state WHERE key LIKE ?", `project.${MADE_UP}%`);
    },
  };
}
const MADE_UP = "same-person.invalid/";

const KEYS: readonly string[] = [STATE.ON, STATE.COMPUTER, STATE.LOG, STATE.CURSOR, STATE.WRITER_LEVEL, STATE.GAP_SINCE];
const stateOf = (t: SyncTables): ReadonlyMap<string, string | undefined> => new Map(KEYS.map((k) => [k, t.get(k)]));
function restore(t: SyncTables, was: ReadonlyMap<string, string | undefined>): void {
  for (const [k, v] of was) t.set(k, v ?? null);
}
const count = (t: SyncTables, table: string): number => t.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)?.n ?? 0;

// ── the way back ────────────────────────────────────────────────────────────

/**
 * THE WAY BACK FROM A MERGE: the copy made just before it, with what was done
 * since carried over to it. So a wrong merge is taken out whole, and the two
 * things a plain restore would do don't happen: nothing said since is lost, and
 * nothing deleted since comes back.
 *
 * CARRIED: memories, people, chapters and handoffs made since; corrections,
 * feelings and chapters added to ones from before; deletes made since and
 * deletes taken back since; the page, nights and what was settled since.
 *
 * NOT CARRIED: what a second move-in brought, though it was written after the first (`broughtSince`): it is on the
 * computer still. A delete it brought is carried all the same, since nothing deleted comes back. Nor tags and links added since to a memory from before, and what its
 * use since added to its strength. None of those says when it was made.
 *
 * `before`: a copy of the copy, changed in place. `now`: the merged store, only read. `mergedAt`: when they were put together.
 */
export function unmerge(now: Store, before: Store, opts: Omit<MergeStoresOptions, "only"> & { readonly mergedAt: Instant }): MergeStoresReport {
  // Read first: what was there then, against what it has become.
  const grown = (m: MemoryAsWritten): boolean => {
    const was = before.row(m.id)?.body;
    return m.type === "episode" && was !== undefined && was !== m.body && m.body.startsWith(was);
  };
  const brought = broughtSince(now, opts.mergedAt);
  const out = mergeStores(now, before, { ...opts, key: secretOf(now), only: (d) => since(d, opts.mergedAt, grown) && !brought(d) });
  // A delete that was waiting then, and that the person has taken back since, would be erased at its old time.
  if (out.ok) for (const h of before.holds()) if (takenBack(now, h.id, opts.mergedAt)) releaseHold(before, h.id);
  return out;
}

/**
 * DID A MOVE-IN AFTER `at` BRING THIS, as it stands, with nothing done to it here since? By the ids it was applied under
 * (`seq` null: no log's). A memory that was here before keeps its own count of changes, so for a correction to one it is
 * the moment of the change that has to be the same. Where it can't be told, the answer is no: it is carried.
 */
function broughtSince(now: Store, at: Instant): (d: ActionDraft) => boolean {
  const whole = new Map<string, Instant>();
  const changes = new Map<string, Instant>();
  const changeOf = (what: string, as: (id: Ref) => Ref): string | null => {
    const m = /^(?:save|card)_([a-z]{3}_[A-Za-z0-9-]+)\.\d+-([0-9a-z]+)/.exec(what);
    return m === null ? null : `${as(m[1] as Ref)} ${m[2] as string}`;
  };
  now.syncRead((t) => {
    for (const r of t.db.all<{ id: string; at: Instant }>("SELECT action_id AS id, at FROM sync_applied WHERE seq IS NULL AND outcome != 'own' AND action_id LIKE 'mrg%' AND at > ?", at)) {
      const what = whatOf(r.id);
      whole.set(what, r.at);
      const change = changeOf(what, (id) => t.here(id));
      if (change !== null) changes.set(change, r.at);
    }
  });
  return (d) => {
    if (d.kind === "hold" || d.kind === "erase" || d.kind === "release") return false;
    const what = whatOf(d.id as string);
    const p = d.payload as { memory?: MemoryAsWritten; earlier?: readonly { archivedAt: Instant }[] };
    const same = whole.get(what);
    if (p.memory === undefined) return same !== undefined;
    // Changed at two moments since: one of them may be this store's own. At one, both sides' wordings from before it may be here.
    const change = new Set((p.earlier ?? []).map((v) => v.archivedAt).filter((x) => x >= at)).size === 1 ? changes.get(changeOf(what, (id) => id) ?? "") : undefined;
    const came = same ?? change;
    return came !== undefined && addedAt(now, p.memory.id) <= came;
  };
}

function takenBack(now: Store, id: Ref, since: Instant): boolean {
  return now.holdState(id) === null && !now.isErased(id) && now.removalRecord(id).some((r) => r.stage === "released" && r.at >= since);
}

/** Was this made, or made different, after the merge? */
function since(d: ActionDraft, at: Instant, grown: (m: MemoryAsWritten) => boolean): boolean {
  if ((d.at ?? 0) >= at) return true;
  const p = d.payload as { memory?: MemoryAsWritten; earlier?: readonly { archivedAt: Instant }[] };
  // A memory from before, corrected since: its last earlier wording stopped standing when it was.
  if ((p.earlier ?? []).some((v) => v.archivedAt >= at)) return true;
  const m = p.memory;
  return m !== undefined && ([...m.feelings, ...m.traits].some((f) => f.at >= at) || grown(m));
}
