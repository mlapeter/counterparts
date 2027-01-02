/**
 * "THE LAST ONE IN THE LOG STANDS", for a decision that replaces the one before
 * it: what a memory is about, the owner's keep or let-go, a setting. Entries
 * arrive in the log's order but for two: this computer's own, which it did
 * before reading, and one that waited. Both are asked for here. Which settle or
 * replacement stands doesn't go by the log (`stands.ts`). Builder D.
 */
import { noteNightTold, noteUndoTaken } from "../delete-state.js";
import { causeBack, momentOf, nameOf, noteBackSent, noteCoreWord } from "../named.js";
import { noteTags } from "../tag-words.js";
import { readJson } from "../tables.js";
import { normalizeTag } from "../../store/wave2.js";
import type { ApplyContext } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { Action, ActionId, ActionKind, AnyAction, Instant, Ref } from "../types.js";

const lastKey = (kind: string, what: string): string => `last.${kind}.${what}`;

/** What a decision is about, by kind. */
const ABOUT: Readonly<Record<string, string>> = { "mark.about": "id", setting: "key", "project.join": "address" };

/** The log took one of this computer's own: after this its words are gone from the queue, and this is how it is known. */
export function noteSent(tables: SyncTables, a: AnyAction, seq: number): void {
  noteNightTold(tables, a);
  const undo = a.kind === "release" ? (a as Action<"release">).payload : null;
  if (undo !== null) noteUndoTaken(tables, undo.id, undo.heldAt, a.at);
  // Its words go once it is sent, and with them what sort of undo it was.
  if (a.kind === "settle.undo" && (a as Action<"settle.undo">).payload?.withdrawn === true) tables.set(withdrewKey(a.id), "1");
  const marks = a.kind === "mark.tags" ? (a as Action<"mark.tags">).payload : null;
  if (marks !== null) {
    const id = tables.here(marks.id);
    for (const t of marks.added) tables.set(tagKey(id, t.tag), `${String(seq)} on`);
    for (const t of marks.removed) tables.set(tagKey(id, t), `${String(seq)} off`);
  }
  noteTags(tables, a, seq);
  noteBackSent(tables, a);
  noteCoreWord(tables, a, seq);
  const field = ABOUT[a.kind];
  const what = field === undefined ? undefined : (a.payload as Record<string, unknown> | null)?.[field];
  if (typeof what !== "string") return;
  const key = lastKey(a.kind, tables.here(what));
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
  if (saidSince(tables, ownAfter(tables, action.kind, at).filter(names), action)) return true;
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

/** A row read again as an entry (`../merge/rows.ts`): it tells what was so when `at` says, to everybody, by a computer that may not have heard what came after. */
export const isRow = (a: AnyAction): boolean => a.id.startsWith("mrg_");

/** Of this computer's own (`ownAfter`), is one a word since `other`? A row it read again tells what was so before; at one instant its own stands. */
/** By when the account had it where a clock runs ahead (`momentOf`): one of its own, read again after sync was off, is no later than that. */
export const saidSince = (tables: SyncTables, own: readonly AnyAction[], other: AnyAction): boolean => own.some((a) => !isRow(a) || momentOf(tables, nameOf(a)) >= momentOf(tables, nameOf(other)));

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
    if (a === null || a.payload === null || tables.here(a.payload.old) !== old || !causeBack(tables, old, { ...nameOf(a), by: tables.here(a.payload.by) })) continue;
    tables.letGo(id);
    tables.markApplied(id, r.seq, now, TAKEN_BACK);
  }
}

// ── questions between two memories ──────────────────────────────────────────

const withdrewKey = (own: ActionId): string => lastKey("withdrew", own);

/** Did this computer itself withdraw a question between two memories that the log has, or will have, after `seq`? */
export function ownUnsettled(tables: SyncTables, seq: number | null, names: (a: AnyAction) => boolean): { readonly question: boolean } {
  const question = (a: AnyAction): boolean => (a as Action<"settle.undo">).payload?.withdrawn === true || tables.get(withdrewKey(a.id)) !== undefined;
  return { question: ownAfter(tables, "settle.undo", seq ?? 0).filter(names).some(question) };
}

/** A question is withdrawn for good, under its own id: one that comes after that is finished with. */
const withdrawnKey = (pair: Ref): string => `withdrawn.${pair}`;
export const noteWithdrawn = (tables: SyncTables, pair: Ref): void => tables.set(withdrawnKey(pair), "1");
export const isWithdrawn = (tables: SyncTables, pair: Ref): boolean => tables.get(withdrawnKey(pair)) !== undefined;

// ── tags ────────────────────────────────────────────────────────────────────

/** How the keys of a memory's tags begin. An erase clears them (`delete-state.ts#forgetWords`). */
export const tagsOf = (id: Ref): string => lastKey("mark.tags", `${id}.`);
const tagKey = (id: Ref, tag: string): string => `${tagsOf(id)}${normalizeTag(tag)}`;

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
