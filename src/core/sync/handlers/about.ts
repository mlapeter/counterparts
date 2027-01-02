/**
 * WHOSE A MEMORY IS, said differently on two computers while neither heard the
 * other, ends the same everywhere: the person's word before a session's, a
 * session's before a night's, and between equals the one given later. Given in
 * the same moment, or at a moment nobody knows: the mark that comes first by
 * name, which every computer finds too.
 *
 * The store writes down when a mark was set HERE. One that came from elsewhere
 * keeps the moment it was given there, in `sync_state`, with the number of the
 * store's own line about it: a later line is a later word.
 */
import type { AboutMark, AboutSetter } from "../../store/marks.js";
import type { MemoryRow, Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { ChangedThere, Instant, Ref } from "../types.js";
import { ABOUT, bornOf } from "./land.js";

const rank = (by: string | null): number => (by === "owner" ? 2 : by === "writer" || by === "self" ? 1 : 0);
const key = (id: Ref): string => `about.${id}`;

type Line = { readonly seq: number; readonly at: Instant };
const lastLine = (t: SyncTables, id: Ref): Line | undefined => t.db.get<Line>("SELECT seq, at FROM core_events WHERE memory_id = ? AND action = 'about' ORDER BY seq DESC LIMIT 1", id);

/** When the mark that stands was given. Null: with the memory itself. */
export function aboutGiven(t: SyncTables, id: Ref): Instant | null {
  const line = lastLine(t, id);
  const [seq, at] = (t.get(key(id)) ?? "").split(" ").map(Number);
  return line === undefined ? (at ?? null) : line.seq === seq && at !== undefined ? at : line.at;
}

/** The mark here came from elsewhere, and was given then. */
export function noteAboutGiven(t: SyncTables, id: Ref, at: Instant): void {
  t.set(key(id), `${String(lastLine(t, id)?.seq ?? 0)} ${String(at)}`);
}

/** No later than the account had it: a clock may run ahead. */
export const noLater = (at: Instant, came: Instant | null | undefined): Instant => Math.min(at, came ?? Infinity);

/** What a row says of its changes, and when its mark was given. */
export function withAbout(t: SyncTables, row: MemoryRow, changed: ChangedThere): ChangedThere {
  const at = (row.about ?? null) === null ? null : aboutGiven(t, row.id);
  return at === null ? changed : { ...changed, fields: [...changed.fields, { field: ABOUT, at, computer: null }] };
}
export function aboutThere(changed: ChangedThere | undefined, came: Instant | null | undefined): Instant | undefined {
  const at = changed?.fields.find((x) => x.field === ABOUT)?.at;
  return at === undefined ? undefined : noLater(at, came);
}

/** The mark that stands here was given elsewhere as well: the later of the two counts, on both. */
export function aboutSaid(store: Store, t: SyncTables, id: Ref, at: Instant): void {
  const row = store.row(id);
  if (row !== undefined && at > (aboutGiven(t, id) ?? bornOf(t, row))) noteAboutGiven(t, id, at);
}
/** This computer's own, read back: it counts from no later than the account had it. */
export function ownAboutCame(t: SyncTables, id: Ref, said: Instant | undefined, came: Instant): void {
  if (said !== undefined && came < said && aboutGiven(t, id) === said) noteAboutGiven(t, id, came);
}

/** Another computer's row says whose this is. Taken where its word stands over the one here. */
export function landAbout(store: Store, t: SyncTables, id: Ref, said: { readonly about: AboutMark | null; readonly by: AboutSetter | null; readonly at: Instant }): void {
  const row = store.row(id);
  if (row === undefined || row.type !== "memory" || said.about === null || said.by === null) return;
  const here = (row.about ?? null) as AboutMark | null;
  if (here !== null) {
    const ours = [rank(row.about_by ?? null), aboutGiven(t, id) ?? bornOf(t, row)] as const;
    const theirs = [rank(said.by), said.at] as const;
    const over = theirs[0] - ours[0] || theirs[1] - ours[1] || (said.about < here ? 1 : said.about > here ? -1 : 0);
    if (over <= 0) return;
  }
  if (here !== said.about || row.about_by !== said.by) store.setAbout(id, said.about, { by: said.by });
  noteAboutGiven(t, id, said.at);
}
