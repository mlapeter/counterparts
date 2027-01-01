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
 */
import { parseMeta } from "../../store/prose.js";
import type { MemoryStatus, SaidBy } from "../../store/marks.js";
import type { Store } from "../../store/index.js";
import type { ApplyContext } from "../apply.js";
import type { SyncTables } from "../tables.js";
import type { ActionKind, ComputerId, Instant, Ref } from "../types.js";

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

/** When, and on which computer. Later wins; at the same instant the larger id. */
export type Stamp = readonly [at: Instant, computer: ComputerId];
type Stamps = Record<string, Stamp>;

const COLUMNS = {
  title: "title", body: "body", learnedOn: "learned_on", happenedOn: "happened_on", eventDate: "event_date", occurredOn: "occurred_on", saidBy: "said_by", status: "status",
} as const;
type Column = keyof typeof COLUMNS;
/** Whose loss is somebody's words or date, so the losing side is kept as a version. */
const WORTH_KEEPING: ReadonlySet<string> = new Set(["title", "body", "eventDate", "occurredOn", "happenedOn"]);

/** Not a field of the row: when it was last replaced by another memory. */
export const REPLACED = "$replaced";

const stampKey = (id: Ref): string => `stamp.${id}`;

export function later(a: Stamp, b: Stamp | undefined): boolean {
  return b === undefined || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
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

/** When each field that ever changed here last did. One that isn't named is as it was born. */
export function stampsOf(store: Store, tables: SyncTables, id: Ref): Stamps {
  const row = store.row(id);
  const { rev, f } = readStamps(tables, id);
  if (row === undefined) return f;
  const own = tables.computer() ?? "";
  const since = store.versions(id).filter((v) => v.seq > rev);
  const was = [...since.map((v) => fieldsOf(id, v)), fieldsOf(id, row)];
  const mark = (k: string, at: number): void => {
    // Made here after whatever stood before it, even where that came from a computer whose clock runs ahead.
    f[k] = [Math.max(at, (f[k]?.[0] ?? -1) + 1), own];
  };
  since.forEach((v, i) => {
    if (v.successor_id !== null) mark(REPLACED, v.archived_at);
    const before = was[i] as Record<string, unknown>;
    const after = was[i + 1] as Record<string, unknown>;
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (!same(before[k], after[k])) mark(k, v.archived_at);
  });
  return f;
}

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
  how: { readonly stamp: Stamp; readonly saw: string; readonly model: string | null; readonly reason: string },
): Landed {
  const { store, tables } = ctx;
  const row = store.row(id);
  if (row === undefined) return { changed: false, contested: false };
  const now = fieldsOf(id, row);
  const stamps = stampsOf(store, tables, id);
  const born: Stamp = [row.created_at ?? 0, ""];
  const wins: Record<string, unknown> = {};
  const loses: Record<string, unknown> = {};
  const incoming: Record<string, unknown> = {};
  for (const f of Object.keys(COLUMNS) as Column[]) if (patch[f] !== undefined) incoming[f] = patch[f];
  for (const [k, v] of Object.entries(patch.meta ?? {})) incoming[`meta.${k}`] = v;

  // ITS AUTHOR HAD READ THE WORDS THAT STAND HERE, so it came after them, whatever the two clocks say.
  const after = how.saw !== "" && how.saw === row.content_hash ? (stamps["body"] ?? born)[0] + 1 : 0;
  const stamp: Stamp = [Math.max(how.stamp[0], after), how.stamp[1]];
  for (const [f, v] of Object.entries(incoming)) {
    const wonBy = later(stamp, stamps[f] ?? born);
    if (!same(now[f], v)) (wonBy ? wins : loses)[f] = v;
    if (wonBy) stamps[f] = stamp;
  }
  const seen = how.saw === "" || how.saw === row.content_hash;
  const contested = !seen && "body" in incoming && !same(now["body"], incoming["body"]);

  const keep = Object.keys(loses).some((f) => WORTH_KEEPING.has(f));
  const archivedAs = row.archived === 1 ? row.archived_reason : null;
  const model = how.model ?? undefined;
  if (keep) {
    // No door writes a version without moving the live words, so they go to what
    // lost and back again: one extra version, and nothing lost.
    store.revise(id, { ...asPatch({ ...wins, ...loses }), ...(model === undefined ? {} : { model }), reason: how.reason, authoredAt: how.stamp[0] });
    const back = Object.fromEntries(Object.keys(loses).map((f) => [f, now[f] ?? null]));
    const at = Math.max(...Object.keys(loses).map((f) => (stamps[f] ?? born)[0]));
    const wrote = "body" in loses ? row.model : how.model;
    store.revise(id, { ...asPatch(back), ...(wrote === null ? {} : { model: wrote }), reason: "sync-later-stands", authoredAt: at });
  } else if (Object.keys(wins).length > 0) {
    store.revise(id, { ...asPatch(wins), ...(model === undefined ? {} : { model }), reason: how.reason, authoredAt: how.stamp[0] });
  }
  setStamps(store, tables, id, stamps);
  const changed = keep || Object.keys(wins).length > 0;
  // A revise puts the row in the word index; one out of recall goes back out of it.
  if (changed && archivedAs !== null) store.archive(id, archivedAs);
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
