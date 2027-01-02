/**
 * TWO PEOPLE'S CHANGES TO ONE MEMORY END THE SAME ON EVERY COMPUTER, whatever
 * order they arrive in (builder D, 2027-01-01). The rule is per FIELD: the later
 * change stands, by the author's instant and then the computer's id. A change
 * that lost is kept as an earlier version, never dropped.
 *
 * Per field and not per memory, because a correction names only what it
 * changed: one that moved the date and one that fixed the title both hold.
 *
 * WHEN A FIELD LAST CHANGED is read off the memory's versions (each says when
 * it stopped being current) and, for changes that came from elsewhere, off a
 * small note of instants kept under `stamp.<id>` in `sync_state`. Ids and
 * instants only, never words.
 *
 * CLOCKS. A change says when the one it was written over was made (`after`), so
 * it comes after that one also where its own computer's clock is behind. And
 * none counts as later than the account took it, so a clock that runs ahead
 * doesn't win for ever. Both are in the entry and the log, and the same for every reader.
 */
import { parseMeta } from "../../store/prose.js";
import { REDACTED_REFLECTION } from "../../store/reflection-words.js";
import type { MemoryStatus, SaidBy } from "../../store/marks.js";
import type { Store } from "../../store/index.js";
import type { ApplyContext } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { ActionKind, ChangedThere, ComputerId, Instant, Ref } from "../types.js";

/** What a change can carry. Absent keeps; null clears (a null `meta` value is a value). */
export interface FieldPatch {
  readonly title?: string | null;
  readonly body?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
  readonly learnedOn?: string;
  readonly happenedOn?: string;
  readonly eventDate?: string | null;
  readonly occurredOn?: string | null;
  readonly saidBy?: SaidBy | null;
  readonly status?: MemoryStatus | null;
}

/** When, and on which computer. Later wins; at the same instant the larger id. `said`: the moment by its own computer's clock, where `at` is another: it orders that computer's own changes. */
export type Stamp = readonly [at: Instant, computer: ComputerId, said?: Instant];
type Stamps = Record<string, Stamp>;

const COLUMNS = {
  title: "title", body: "body", learnedOn: "learned_on", happenedOn: "happened_on", eventDate: "event_date", occurredOn: "occurred_on", saidBy: "said_by", status: "status",
} as const;
type Column = keyof typeof COLUMNS;
/** Whose loss is somebody's words or date, so the losing side is kept as a version. */
const WORTH_KEEPING: ReadonlySet<string> = new Set(["title", "body", "eventDate", "occurredOn", "happenedOn"]);

const stampKey = (id: Ref): string => `stamp.${id}`;

export function later(a: Stamp, b: Stamp | undefined): boolean {
  return b === undefined || a[0] > b[0] || (a[0] === b[0] && (a[1] === b[1] ? (a[2] ?? a[0]) > (b[2] ?? b[0]) : a[1] > b[1]));
}

function readStamps(tables: SyncTables, id: Ref): { rev: number; f: Stamps } {
  try {
    const v = JSON.parse(tables.get(stampKey(id)) ?? "") as { rev: number; f: Stamps };
    return { rev: v.rev, f: { ...v.f } };
  } catch {
    return { rev: 0, f: {} };
  }
}

/** A row's or a version's fields, `meta` opened into `meta.<key>`. */
function fieldsOf(id: Ref, row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [f, col] of Object.entries(COLUMNS)) out[f] = row[col] ?? null;
  for (const [k, v] of Object.entries(parseMeta(String(row["meta"]), id))) out[`meta.${k}`] = v;
  return out;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The moment a change counts from: its own, after what it was written over, and not after the account had it. */
function counted(at: Instant, after: Instant | undefined, came: Instant | null): Instant {
  const cap = came ?? Infinity;
  return Math.max(Math.min(at, cap), after === undefined ? 0 : Math.min(after, cap) + 1);
}
function stampOf(at: Instant, computer: ComputerId, after: Instant | undefined, came: Instant | null): Stamp {
  const [is, said] = [counted(at, after, came), counted(at, after, null)];
  return is === said ? [is, computer] : [is, computer, said];
}

const bornKey = (id: Ref): string => `stand.born.${id}`;
/** When it was born, or the account had it if its computer's clock ran ahead. */
export function noteBorn(tables: SyncTables, id: Ref, at: Instant, came: Instant | null): void {
  if (came !== null && came < at && came < Number(tables.get(bornKey(id)) ?? Infinity)) tables.set(bornKey(id), String(came));
}
export function bornThere<K extends "save" | "card.save">(ctx: ApplyContext<K>): void {
  const { memory, changed } = ctx.payload;
  const id = ctx.here(memory.id);
  noteBorn(ctx.tables, id, ctx.action.at, ctx.receivedAt);
  // Its sender knew already that the account had it before the moment it says.
  if (changed !== undefined && changed.born < ctx.action.at) noteBorn(ctx.tables, id, ctx.action.at, changed.born);
}
export const bornOf = (tables: SyncTables, row: { readonly id: Ref; readonly created_at: number | null }): Instant => Math.min(row.created_at ?? 0, Number(tables.get(bornKey(row.id)) ?? Infinity));

/** When each field that ever changed here last did. One that isn't named is as it was born. */
export const stampsOf = (store: Store, tables: SyncTables, id: Ref): Stamps => history(store, tables, id).f;

/** When what the last change here was written over had been made: it goes in the entry (`describe.ts`). */
export function writtenAfter(store: Store, tables: SyncTables, id: Ref): { after?: Instant } {
  const { over } = history(store, tables, id);
  return over === null ? {} : { after: over };
}

/** This computer's own change, read back from the log: it counts from no later than the account had it. */
export function ownLanded(store: Store, tables: SyncTables, id: Ref, at: Instant, after: Instant | undefined, came: Instant): void {
  const own = tables.computer() ?? "";
  const was = counted(at, after, null);
  const is = stampOf(at, own, after, came);
  if (was === is[0]) return;
  const f = stampsOf(store, tables, id);
  for (const [k, s] of Object.entries(f)) if (s[0] === was && s[1] === own) f[k] = is;
  setStamps(store, tables, id, f);
}

/** `over`: the latest of what the last change here was written over. */
function history(store: Store, tables: SyncTables, id: Ref): { readonly f: Stamps; readonly over: Instant | null } {
  const row = store.row(id);
  let over: Instant | null = null;
  const { rev, f } = readStamps(tables, id);
  if (row === undefined) return { f, over };
  const born = bornOf(tables, row);
  const own = tables.computer() ?? "";
  const since = store.versions(id).filter((v) => v.seq > rev);
  const was = [...since.map((v) => fieldsOf(id, v)), fieldsOf(id, row)];
  since.forEach((v, i) => {
    const before = was[i] as Record<string, unknown>;
    const after = was[i + 1] as Record<string, unknown>;
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !same(before[k], after[k]));
    if (changed.length === 0) return;
    over = Math.max(...changed.map((k) => f[k]?.[0] ?? born));
    for (const k of changed) f[k] = [counted(v.archived_at, over, null), own];
  });
  return { f, over };
}

/** What a memory sent whole says of its changes: a later reader counts them as this computer does. */
export function changedAsWritten(store: Store, tables: SyncTables, id: Ref): ChangedThere {
  const row = store.row(id);
  const own = tables.computer();
  return {
    born: row === undefined ? 0 : bornOf(tables, row),
    fields: Object.entries(stampsOf(store, tables, id)).map(([field, [at, computer, said]]) => ({ field, at, computer: computer === "" ? own : computer, ...(said === undefined ? {} : { said }) })),
  };
}

/** The same, read: nothing counts from later than the account had it. */
export function stampsThere(changed: ChangedThere, by: ComputerId, came: Instant | null): Stamps {
  const at = (t: Instant): Instant => (t === ALWAYS ? t : Math.min(t, came ?? Infinity));
  return Object.fromEntries(changed.fields.map((x): [string, Stamp] => {
    const is = at(x.at);
    return [x.field, is === x.at && x.said === undefined ? [is, x.computer ?? by] : [is, x.computer ?? by, x.said ?? x.at]];
  }));
}

/** This computer's own memory, sent whole and read back: its changes count from no later than the account had them. */
export function ownSent(store: Store, tables: SyncTables, id: Ref, changed: ChangedThere, came: Instant): void {
  const f = stampsOf(store, tables, id);
  const own = tables.computer() ?? "";
  const there = stampsThere(changed, own, came);
  let moved = false;
  for (const x of changed.fields) {
    const [now, is] = [f[x.field], there[x.field] as Stamp];
    if (now === undefined || now[0] !== x.at || now[1] !== (x.computer ?? own) || now[0] === is[0]) continue;
    f[x.field] = is;
    moved = true;
  }
  if (moved) setStamps(store, tables, id, f);
}

/** A field that no later change takes (`reminders.ts`). */
export const ALWAYS: Instant = Number.MAX_SAFE_INTEGER;

export function setStamps(store: Store, tables: SyncTables, id: Ref, f: Stamps): void {
  tables.set(stampKey(id), JSON.stringify({ rev: store.row(id)?.revision ?? 0, f }));
}

export interface Landed {
  readonly changed: boolean;
  /** Both sides had changed the words: which field lost, or won over something the author hadn't seen. */
  readonly contested: boolean;
}

/**
 * Land a change on a memory that is here. `saw`: the hash of the words its
 * author had read; empty when nobody knows.
 */
export function landFields<K extends ActionKind>(
  ctx: ApplyContext<K>,
  id: Ref,
  patch: FieldPatch,
  how: { readonly stamp: Stamp; readonly after?: Instant | undefined; readonly counted?: boolean; readonly saw: string; readonly model: string | null; readonly reason: string },
): Landed {
  const { store, tables } = ctx;
  const row = store.row(id);
  if (row === undefined) return { changed: false, contested: false };
  const now = fieldsOf(id, row);
  const stamps = stampsOf(store, tables, id);
  const born: Stamp = [bornOf(tables, row), ""];
  const wins: Record<string, unknown> = {};
  const loses: Record<string, unknown> = {};
  const incoming: Record<string, unknown> = {};
  for (const f of Object.keys(COLUMNS) as Column[]) if (patch[f] !== undefined) incoming[f] = patch[f];
  for (const [k, v] of Object.entries(patch.meta ?? {})) incoming[`meta.${k}`] = v;
  // WHAT AN ERASE EMPTIED STAYS EMPTY (2027-01-02), whatever became of the row since. Its line is nobody's wording, so it
  // replaces nobody's; and the row has the stamp of the words that were taken out, so that those, told again by a
  // computer that was away, are no later than they were, and only what somebody wrote after them lands below.
  if (incoming["body"] === REDACTED_REFLECTION) for (const f of ["title", "body"]) delete incoming[f];

  // An entry that doesn't say what it was written over, by someone who had read the words that stand here: over those.
  const read = how.after === undefined && how.saw !== "" && how.saw === row.content_hash;
  const after = how.after ?? (read ? Math.max(...Object.keys(incoming).map((f) => (stamps[f] ?? born)[0])) : undefined);
  const stamp: Stamp = how.counted === true ? how.stamp : stampOf(how.stamp[0], how.stamp[1], after, ctx.receivedAt);
  for (const [f, v] of Object.entries(incoming)) {
    const wonBy = later(stamp, stamps[f] ?? born);
    if (!same(now[f], v)) (wonBy ? wins : loses)[f] = v;
    if (wonBy) stamps[f] = stamp;
  }
  const seen = how.saw === "" || how.saw === row.content_hash;
  const contested = !seen && "body" in incoming && !same(now["body"], incoming["body"]);

  // Nor are they kept beside it as an earlier wording.
  if (row.body === REDACTED_REFLECTION) for (const f of ["title", "body"]) delete loses[f];
  const keep = Object.keys(loses).some((f) => WORTH_KEEPING.has(f));
  const archivedAs = row.archived === 1 ? row.archived_reason : null;
  const changed = Object.keys(wins).length > 0;
  if (changed) store.revise(id, { ...asPatch(wins), ...(how.model === null ? {} : { model: how.model }), reason: how.reason, authoredAt: how.stamp[0] });
  if (keep) {
    // What it would have read, had nobody changed it since.
    const was = { ...now, ...loses } as Record<string, never>;
    store.keepVersion(id, {
      reason: how.reason, title: was["title"] ?? null, body: was["body"] ?? row.body, meta: parseMeta(row.meta, id), learnedOn: was["learnedOn"] ?? row.learned_on, happenedOn: was["happenedOn"] ?? null,
      eventDate: was["eventDate"] ?? null, occurredOn: was["occurredOn"] ?? null, saidBy: was["saidBy"] ?? null, status: was["status"] ?? null,
      model: "body" in loses ? how.model : row.model, writtenAt: how.stamp[0], archivedAt: Math.max(how.stamp[0], ...Object.keys(loses).map((f) => (stamps[f] ?? born)[0])),
    });
  }
  setStamps(store, tables, id, stamps);
  // A revise puts the row in the word index; one out of recall goes back out of it.
  if (changed && archivedAs !== null) store.archive(id, archivedAs, { authoredAt: row.updated_at ?? how.stamp[0] });
  return { changed, contested };
}

function asPatch(fields: Readonly<Record<string, unknown>>): Parameters<Store["revise"]>[1] {
  const out: Record<string, unknown> = {};
  const meta: Record<string, unknown> = {};
  for (const [f, v] of Object.entries(fields)) {
    if (f.startsWith("meta.")) meta[f.slice(5)] = v;
    // The store's door can't clear this one; nothing in the code ever clears it either.
    else if (f !== "happenedOn" || v !== null) out[f] = v;
  }
  if (Object.keys(meta).length > 0) out["meta"] = meta;
  return out as Parameters<Store["revise"]>[1];
}
