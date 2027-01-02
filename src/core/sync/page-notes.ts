/**
 * WHAT IS WRITTEN DOWN OF THE PAGES THAT WENT, by the print of each version (`page-cut.ts` says why), and what an erase
 * does to it. Apart from it, so that the erase of one memory (`store/owner-op-seam.ts`), which sits below nearly
 * everything, can keep these in step with the words it cuts.
 */
import { readJson } from "./tables.js";
import type { SyncTables } from "./tables.js";
import type { WordsHash } from "./types.js";

/** What went of one version. `of`: the print of the copy the others have by then; `""`: they have none. */
export interface SentCopy {
  readonly of: WordsHash;
  /** Keys of the sentences that stayed here. */
  readonly held: readonly string[];
  /** That copy said an erased memory's words: once it no longer stands, `of` is `""`, a print nobody keeps. */
  readonly erased?: true;
  /** An erase took sentences from it since, and nobody was sent it so: the next round does (`page-copy-again.ts`). */
  readonly cut?: true;
}

export const COPY = "page.copy.";
/** What a night reads the page without (`page-cut.ts`), by the print of the page. */
export const NIGHT = "night.page";

/** Null where nothing is written down, or nothing that can be read: then what stays is asked of the folders. */
export function sentCopy(t: SyncTables, full: WordsHash): SentCopy | null {
  return readCopy(t.get(`${COPY}${full}`));
}
export function readCopy(json: string | undefined): SentCopy | null {
  const c = json === undefined ? null : (readJson(json) as unknown as Partial<SentCopy> | null);
  return c !== null && typeof c === "object" && typeof c.of === "string" && Array.isArray(c.held) && c.held.every((k) => typeof k === "string") ? (c as SentCopy) : null;
}
export const noteCopy = (t: SyncTables, full: WordsHash, copy: SentCopy | null): void => t.set(`${COPY}${full}`, copy === null ? null : JSON.stringify(copy));

/** One text of the page that an erase cut, by its prints before and after. */
export interface PageRecut {
  readonly was: WordsHash;
  readonly now: WordsHash;
  /** The page as it stands, not an earlier version. */
  readonly stands: boolean;
}

/**
 * AN ERASE CUT MY PAGE HERE, in the write this is called in. The others know it by the print of what went, and that stays
 * written down of the page as it stands: so what comes next follows it, and a page cut on another computer isn't one
 * written apart. An earlier version is known by no print any more.
 */
export function pageRecut(t: SyncTables, cuts: readonly PageRecut[]): void {
  for (const { was, now, stands } of cuts) {
    const copy = sentCopy(t, was);
    if (stands) {
      noteCopy(t, now, { of: copy?.of ?? was, held: copy?.held ?? [], cut: true });
      const night = readJson(t.get(NIGHT) ?? "") as unknown as { readonly of?: unknown } | null;
      if (night !== null && night.of === was) t.set(NIGHT, JSON.stringify({ ...night, of: now }));
    } else if (copy !== null && copy.held.length > 0) noteCopy(t, now, { of: "", held: copy.held, erased: true });
  }
  // A version may have been the page's very text, and then its note is the page's too.
  const left = new Set(cuts.map((c) => c.now));
  for (const { was } of cuts) if (!left.has(was)) noteCopy(t, was, null);
}

/**
 * PAGES THAT WAITED TO GO AND WENT EMPTY, for an erase (`quoted.ts`): `waited` has the print of each and of the one it was
 * written over. Nobody will know them, so the page as it stands follows what they followed.
 */
export function pageNeverWent(t: SyncTables, stands: WordsHash, waited: ReadonlyMap<WordsHash, WordsHash | null>): void {
  const copy = sentCopy(t, stands);
  if (copy === null || !waited.has(copy.of)) return;
  let of: WordsHash | null = copy.of;
  for (const seen = new Set<string>(); of !== null && waited.has(of) && !seen.has(of); of = waited.get(of) ?? null) seen.add(of);
  noteCopy(t, stands, { ...copy, of: of ?? "" });
}

/** Did an erase cut my page here, with nobody told yet? */
export const pageCutWaits = (t: SyncTables): boolean => t.db.get(`SELECT 1 FROM sync_state WHERE key LIKE '${COPY}%' AND value LIKE '%"cut":true%' LIMIT 1`) !== undefined;
