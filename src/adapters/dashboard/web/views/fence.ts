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
import type { MemoryRow, Store } from "../../../../core/store/index.js";

/** The folder a fenced memory was written in, normalized (no trailing slash); null when its words may show. */
export function fencedFolder(store: Pick<Store, "row">, row: MemoryRow | undefined): string | null {
  if (row === undefined) return null;
  if (row.about !== null && row.about !== undefined && (CORE_ABOUT_MARKS as readonly string[]).includes(row.about)) return null;
  let folder: string | null;
  try {
    folder = memoryFolder(store, row);
  } catch {
    return null;
  }
  if (folder === null || !isDirectoryScope(folder)) return null;
  return folder.trim().replace(/\/+$/, "") || folder.trim();
}

/** A folder as Home names it: as Elsewhere does, its last part, its path only when another in `among` shares it. */
export function folderWords(folder: string, among: Iterable<string> = []): string {
  return placeWords(folder, among);
}
