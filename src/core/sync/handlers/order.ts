/**
 * "THE LAST ONE IN THE LOG STANDS", for a decision that replaces the one before
 * it: what a memory is about, the owner's keep or let-go, a setting. Entries
 * arrive in the log's order but for two: this computer's own, which it did
 * before reading, and one that waited. Both are asked for here. Builder D.
 */
import { readJson } from "../tables.js";
import { normalizeTag } from "../../store/wave2.js";
import type { ApplyContext } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { Action, ActionId, ActionKind, AnyAction, ComputerId, Instant, Ref } from "../types.js";

const lastKey = (kind: string, what: string): string => `last.${kind}.${what}`;

/** What a decision is about, by kind. */
const ABOUT: Readonly<Record<string, string>> = { "mark.about": "id", "mark.core": "id", setting: "key", "tag.merge": "alias", "project.join": "address" };

/** The log took one of this computer's own: after this its words are gone from the queue, and this is how it is known. */
export function noteSent(tables: SyncTables, a: AnyAction, seq: number): void {
  if (a.kind === "supersede.undo") noteUndone(tables, a as Action<"supersede.undo">, seq);
  // Its words go once it is sent, and with them what sort of undo it was.
  if (a.kind === "settle.undo" && (a as Action<"settle.undo">).payload?.withdrawn === true) tables.set(withdrewKey(a.id), "1");
  const marks = a.kind === "mark.tags" ? (a as Action<"mark.tags">).payload : null;
  if (marks !== null) {
    const id = tables.here(marks.id);
    for (const t of marks.added) tables.set(tagKey(id, t.tag), `${String(seq)} on`);
    for (const t of marks.removed) tables.set(tagKey(id, t), `${String(seq)} off`);
  }
  const field = ABOUT[a.kind];
  const what = field === undefined ? undefined : (a.payload as Record<string, unknown> | null)?.[field];
  if (typeof what !== "string") return;
  const key = lastKey(a.kind, a.kind === "tag.merge" ? normalizeTag(what) : tables.here(what));
  if (Number(tables.get(key) ?? -1) < seq) tables.set(key, String(seq));
}

/**
 * Is a later word on this already here? If not, this one is now the last.
 * `what`: the thing decided on. `names`: is this own action about it? An
 * envelope is all that is left of one the log has taken, so where the payload
 * alone could tell, one of the kind counts only while it is still to send.
 */
export function spokenOver<K extends ActionKind>({ tables, action, seq }: ApplyContext<K>, what: string, names: (a: AnyAction) => boolean): boolean {
  const key = lastKey(action.kind, what);
  const at = seq ?? 0;
  if (Number(tables.get(key) ?? -1) > at) return true;
  if (ownAfter(tables, action.kind, at).some(names)) return true;
  tables.set(key, String(at));
  return false;
}

/** This computer's own of a kind that the log has, or will have, after `seq`. */
export function ownAfter(tables: SyncTables, kind: ActionKind, seq: number): AnyAction[] {
  return tables.db
    .all<{ action: string }>("SELECT action FROM sync_queue WHERE kind = ? AND (state IN ('queued', 'night') OR (state = 'sent' AND seq > ?)) ORDER BY n", kind, seq)
    .flatMap((r) => readJson(r.action) ?? []);
}

export const needing = (...ids: readonly Ref[]) => (a: AnyAction): boolean => ids.every((id) => a.needs.includes(id));
/** An own action whose payload has this value under `key`. */
export const saying = (key: string, value: string) => (a: AnyAction): boolean => (a.payload as Record<string, unknown> | null)?.[key] === value;

// ── taken back ──────────────────────────────────────────────────────────────

/** What a replacement or an archive that was taken back is finished with, in `sync_applied`. */
export const TAKEN_BACK = "taken-back";

interface Undone {
  readonly seq: number;
  readonly at: Instant;
  readonly computer: ComputerId;
  readonly reason: string;
}

/** `by` null: an archive. */
const undoneKey = (old: Ref, by: Ref | null): string => lastKey("supersede.undo", `${old}.${by ?? ""}`);

/**
 * AN UNDO IS REMEMBERED, whether or not there was anything to undo: what it
 * takes back may still be on its way, or wait here for the newer memory. The
 * last one of a pair is enough.
 */
export function noteUndone(tables: SyncTables, a: Action<"supersede.undo">, seq: number | null): void {
  if (a.payload === null) return;
  const key = undoneKey(tables.here(a.payload.old), a.payload.by === null ? null : tables.here(a.payload.by));
  const had = JSON.parse(tables.get(key) ?? "null") as Undone | null;
  if (had !== null && had.seq > (seq ?? 0)) return;
  tables.set(key, JSON.stringify({ seq: seq ?? 0, at: a.at, computer: a.computer, reason: a.payload.reason } satisfies Undone));
}

/**
 * Was this replacement (`by`), or this archive (null), taken back after it was
 * made? After: later in the log, or later on the one computer that did both,
 * whose undo may overtake it (a night's entries wait for the whole night).
 * One made again after the undo is neither, and stands.
 */
export function takenBack(tables: SyncTables, a: Action<"supersede"> | Action<"archive">, old: Ref, by: Ref | null, seq: number | null): boolean {
  const reason = by === null ? (a.payload?.reason ?? "") : null;
  const u = JSON.parse(tables.get(undoneKey(old, by)) ?? "null") as Undone | null;
  if (u !== null && (reason === null || u.reason === reason) && ((seq !== null && seq < u.seq) || (a.computer === u.computer && a.at < u.at))) return true;
  // This computer's own, still to send.
  return ownAfter(tables, "supersede.undo", seq ?? 0).some((x) => {
    const p = (x as Action<"supersede.undo">).payload;
    return p !== null && tables.here(p.old) === old && (p.by === null ? null : tables.here(p.by)) === by && (reason === null || p.reason === reason);
  });
}

/** The replacements of `old` that wait for the newer memory and were taken back: finished with, and why is kept. Any other goes on waiting. */
export function dropTakenBack(tables: SyncTables, old: Ref, now: Instant): void {
  const rows = new Map<ActionId, { readonly seq: number | null; readonly action: string }>();
  for (const name of [old, ...tables.otherNames(old)]) {
    for (const r of tables.db.all<{ action_id: string; seq: number | null; action: string }>(
      "SELECT a.action_id, a.seq, a.action FROM sync_refs r JOIN sync_aside a ON a.action_id = r.action_id WHERE r.place = 'aside' AND r.how = 'needs' AND r.ref = ? AND a.kind = 'supersede'",
      name,
    )) rows.set(r.action_id, r);
  }
  for (const [id, r] of rows) {
    const a = readJson(r.action) as Action<"supersede"> | null;
    if (a === null || a.payload === null || tables.here(a.payload.old) !== old || !takenBack(tables, a, old, tables.here(a.payload.by), r.seq)) continue;
    tables.letGo(id);
    tables.markApplied(id, r.seq, now, TAKEN_BACK);
  }
}

// ── questions between two memories ──────────────────────────────────────────

const withdrewKey = (own: ActionId): string => lastKey("withdrew", own);

/** What this computer itself took back between two memories that the log has, or will have, after `seq`: the settle, or a question nobody had settled. */
export function ownUnsettled(tables: SyncTables, seq: number | null, names: (a: AnyAction) => boolean): { readonly settle: boolean; readonly question: boolean } {
  const own = ownAfter(tables, "settle.undo", seq ?? 0).filter(names);
  const question = (a: AnyAction): boolean => (a as Action<"settle.undo">).payload?.withdrawn === true || tables.get(withdrewKey(a.id)) !== undefined;
  return { settle: own.some((a) => !question(a)), question: own.some(question) };
}

/** A question is withdrawn for good, under its own id: one that comes after that is finished with. */
const withdrawnKey = (pair: Ref): string => `withdrawn.${pair}`;
export const noteWithdrawn = (tables: SyncTables, pair: Ref): void => tables.set(withdrawnKey(pair), "1");
export const isWithdrawn = (tables: SyncTables, pair: Ref): boolean => tables.get(withdrawnKey(pair)) !== undefined;

// ── tags ────────────────────────────────────────────────────────────────────

const tagKey = (id: Ref, tag: string): string => lastKey("mark.tags", `${id}.${normalizeTag(tag)}`);

/** What this computer itself did with a tag of this memory that the log has, or will have, after `seq`: that stands. */
export function ownTagsAfter(tables: SyncTables, id: Ref, seq: number): (tag: string) => "on" | "off" | null {
  const queued = new Map<string, "on" | "off">();
  for (const a of ownAfter(tables, "mark.tags", seq) as Action<"mark.tags">[]) {
    if (a.payload === null || tables.here(a.payload.id) !== id) continue;
    for (const t of a.payload.added) queued.set(normalizeTag(t.tag), "on");
    for (const t of a.payload.removed) queued.set(normalizeTag(t), "off");
  }
  return (tag) => {
    const had = queued.get(normalizeTag(tag));
    if (had !== undefined) return had;
    const [at, which] = (tables.get(tagKey(id, tag)) ?? "").split(" ");
    return Number(at) > seq ? (which as "on" | "off") : null;
  };
}
