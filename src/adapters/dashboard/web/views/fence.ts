/**
 * ANOTHER FOLDER'S WORDS STAY IN ITS FOLDER ON HOME (DB7, 2026-12-09): the
 * dashboard's Home is the window people screenshot and post, and its "Today"
 * opened with two hiring items from another folder, applicants' names and
 * all. A memory written in a folder is shown on Home by its folder only:
 * never its words, never its title (titles carry names).
 *
 * BY FOLDER ALONE, WHATEVER ITS MARK (the review of #975, the coordinator's
 * call): a memory marked about me, us or the owner crosses folders in the wake,
 * but a screenshot isn't the wake: "Mike liked <applicant> best" is marked
 * owner and still a stranger's name.
 *
 * The folder is read as Elsewhere reads it, not by a second rule: the folder a
 * memory was written in is `dream/slices.ts#memoryFolder` (its own
 * `origin_scope`, else its chapter's); a folder is a directory scope
 * (`self/work.ts#isDirectoryScope`; a host's name scope such as
 * `claude-desktop:` has no folder); and the store's own directory is no other
 * folder (Elsewhere's gate refuses it too; a dashboard note is filed under it).
 * A night's merge, gist or reflection entry written with no folder (none, or a
 * host's name scope) is fenced when any memory it was made from is
 * (`mergedFrom`, `sources`, `cites` in its meta, as `folderLeaves` reads them). The folder is named
 * as Elsewhere names it (`handoff/last-here.ts#placeWords`), the home
 * directory itself as "~".
 *
 * Pure reads; never throws (a row it cannot read is not fenced by folder,
 * since it has none to name).
 */
import { memoryFolder } from "../../../../core/dream/slices.js";
import { placeWords } from "../../../../core/handoff/last-here.js";
import { isDirectoryScope } from "../../../../core/self/work.js";
import type { MemoryRow, ReadOnlyStore, Store } from "../../../../core/store/index.js";
import { reveal } from "../reveal.js";

const norm = (scope: string): string => scope.trim().replace(/\/+$/, "");

/**
 * The folder a fenced row was written in, normalized (no trailing slash); null when its words may show. The
 * store's own directory is no other folder (Elsewhere's gate refuses it too): a note from the dashboard is
 * filed under it (`actions.ts`, `scope: ctx.dir`).
 */
export function fencedFolder(store: Pick<Store, "row" | "dir">, row: MemoryRow | undefined, depth = 0): string | null {
  if (row === undefined) return null;
  let folder: string | null;
  try {
    folder = memoryFolder(store, row);
  } catch {
    return null;
  }
  if (folder !== null && isDirectoryScope(folder)) {
    const key = norm(folder);
    return key.length === 0 || key === norm(store.dir) ? null : key;
  }
  // A night's merge, gist or reflection entry with no folder of its own (none, or a host's name scope such as
  // `claude-desktop:`): fenced as the first of its sources that is.
  if (depth < SOURCE_DEPTH) {
    for (const id of madeFrom(row)) {
      if (id === row.id) continue;
      const f = fencedFolder(store, store.row(id), depth + 1);
      if (f !== null) return f;
    }
  }
  return null;
}

/** How far back through merges of merges the sources are read. */
const SOURCE_DEPTH = 3;

/** The ids a night's merge (`mergedFrom`), gist (`sources`) or reflection entry (`cites`) was made from, by its
 *  meta, as `dream/slices.ts#folderLeaves` reads them; none for any other row. */
function madeFrom(row: MemoryRow): string[] {
  const meta = row.meta;
  if (typeof meta !== "string" || (!meta.includes("mergedFrom") && !meta.includes("sources") && !meta.includes("cites"))) return [];
  try {
    const m = JSON.parse(meta) as Record<string, unknown>;
    const out: string[] = [];
    for (const k of ["mergedFrom", "sources", "cites"]) {
      const v = m[k];
      if (Array.isArray(v)) for (const x of v) if (typeof x === "string") out.push(x);
    }
    return out;
  } catch {
    return [];
  }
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

/** A folder as Home names it: as Elsewhere does, its last part, its path only when another in `among` shares it;
 *  the home directory itself is "~", never the account's name. */
export function folderWords(folder: string, among: Iterable<string> = []): string {
  if (/^(?:\/(?:Users|home)|[A-Za-z]:[\\/]Users)[\\/][^\\/]+[\\/]*$/.test(folder.trim())) return "~";
  return placeWords(folder, among);
}
