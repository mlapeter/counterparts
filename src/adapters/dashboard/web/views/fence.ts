/**
 * ANOTHER FOLDER'S WORDS STAY IN ITS FOLDER ON HOME (DB7, 2026-12-09): the
 * dashboard's Home is the window people screenshot and post, and its "Today"
 * opened with two hiring items from another folder, applicants' names and
 * all. A memory written in a folder, and not about me, us or the owner, is
 * shown on Home by its folder only: never its words, never its title (titles
 * carry names).
 *
 * The rule is the wake's Elsewhere's, not a second one: the folder a memory
 * was written in is `dream/slices.ts#memoryFolder` (its own `origin_scope`,
 * else its chapter's), a folder is a directory scope
 * (`self/work.ts#isDirectoryScope`; a host's name scope such as
 * `claude-desktop:` has no folder to be another's), and a memory marked me, us
 * or owner (`CORE_ABOUT_MARKS`) crosses folders, as Elsewhere leaves it out of
 * another folder's titles (`store/reads-memories.ts#memoryTitlesByScopeSince`)
 * and the wake's news carries it everywhere. Everything else written in a
 * folder (work, world, unmarked) is fenced: Elsewhere only names a folder's
 * work, but Home has no reader folder to call "here", so nothing written in
 * one is shown by its words. The folder is named as Elsewhere names it
 * (`handoff/last-here.ts#placeWords`).
 *
 * Lightly held: the owner-marked pass-through is a choice (an owner memory
 * written in a hiring folder would still show its words), pinned by a test.
 *
 * Pure reads; never throws (a row it cannot read is not fenced by folder,
 * since it has none to name).
 */
import { memoryFolder } from "../../../../core/dream/slices.js";
import { placeWords } from "../../../../core/handoff/last-here.js";
import { isDirectoryScope } from "../../../../core/self/work.js";
import { CORE_ABOUT_MARKS } from "../../../../core/store/index.js";
import type { EventRow, MemoryRow, ReadOnlyStore, Store } from "../../../../core/store/index.js";
import { reveal } from "../reveal.js";

const norm = (scope: string): string => scope.trim().replace(/\/+$/, "");

/**
 * The folder a fenced row was written in, normalized (no trailing slash); null when its words may show. The
 * store's own directory is no other folder (Elsewhere's gate refuses it too): a note from the dashboard is
 * filed under it (`actions.ts`, `scope: ctx.dir`).
 */
export function fencedFolder(store: Pick<Store, "row" | "dir">, row: MemoryRow | undefined): string | null {
  if (row === undefined) return null;
  if (row.about !== null && row.about !== undefined && (CORE_ABOUT_MARKS as readonly string[]).includes(row.about)) return null;
  let folder: string | null;
  try {
    folder = memoryFolder(store, row);
  } catch {
    return null;
  }
  if (folder === null || !isDirectoryScope(folder)) return null;
  const key = norm(folder);
  if (key.length === 0 || key === norm(store.dir)) return null;
  return key;
}

/**
 * The folder that keeps a memory's words, by id: the row's own, else the row its words are read from (`reveal`'s
 * head: a newer version, a merge), since a line shows the head's title or text. Null when neither is fenced.
 */
export function fencedMemory(store: Pick<Store, "row" | "dir"> & ReadOnlyStore, id: string): string | null {
  const own = fencedFolder(store, store.row(id));
  if (own !== null) return own;
  let head: string | null = null;
  try {
    const r = reveal(store, id, 16);
    head = r.present ? r.headId : null;
  } catch {
    return null;
  }
  return head === null || head === id ? null : fencedFolder(store, store.row(head));
}

/** A folder as Home names it: as Elsewhere does, its last part, its path only when another in `among` shares it. */
export function folderWords(folder: string, among: Iterable<string> = []): string {
  return placeWords(folder, among);
}

/** A memory or chapter id as an event carries it, in its ref or anywhere in its payload. */
const ROW_ID = /\b(?:mem|epi)_[0-9a-f]{6,}\b/g;

/**
 * Does this event name a memory another folder keeps (its ref, or any id in its payload)? Its narration would
 * quote that memory's words (`narrate.ts`: the subject, the payload's ids resolved), so Home's feed leaves it out.
 * `seen` memoizes the fence per id across one read.
 */
export function eventTouchesFence(store: Pick<Store, "row" | "dir"> & ReadOnlyStore, row: EventRow, seen: Map<string, boolean> = new Map()): boolean {
  const ids = new Set<string>();
  if (row.ref !== null) for (const m of row.ref.matchAll(ROW_ID)) ids.add(m[0]);
  if (row.payload !== null) for (const m of row.payload.matchAll(ROW_ID)) ids.add(m[0]);
  for (const id of ids) {
    let fenced = seen.get(id);
    if (fenced === undefined) {
      fenced = fencedMemory(store, id) !== null;
      seen.set(id, fenced);
    }
    if (fenced) return true;
  }
  return false;
}
