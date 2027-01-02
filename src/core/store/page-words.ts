/**
 * MY PAGE WITHOUT WHAT SAYS A DELETED MEMORY (2027-01-02): the page as it stands and every earlier version of it, and day's
 * end's account of each day, sent with the page (`dayOn`). Treated
 * as a night's text is (`night-words.ts`): stored whole while the delete can be undone, read cut at every door
 * (`shown.ts`), and cut by the erase as it was shown. Only the sentences that say it go, by the word test a reason is
 * asked (`quotedOnPage`), and no mark stays: the page is read every day, and its versions are what I was.
 *
 * What only mentions the memory in other words is `self/mentions.ts`'s: hidden the same hour, cut by the night.
 */
import { cutNight, putBack } from "../cut-night.js";
import type { Db } from "./db.js";
import { hashText } from "./prose.js";

/** The page's row (`self/page.ts#SELF_PAGE_ROLE`, spelled here because store/ imports no page from self/). */
export const PAGE_ROWS = `SELECT id FROM memories WHERE type = 'schema' AND kind = 'self'
         AND json_valid(meta) AND json_extract(meta, '$.role') = 'page'`;
/** What a page says that told only of the deleted memory. */
export const PAGE_CUT_BODY = "(Cut: it told only of a memory since deleted.)";
/** The page's two lanes: a heading the nights find their part by. */
const LANE = /^\s*#{1,6}\s*(?:core|lately)\s*#*\s*$/iu;

/** In its meta, what holds for one text of it: its short version, what its claims rest on, and two marks of sync's (`sync/page-cut.ts`). */
const BOUND = ["short", "trace", "arrived", "unseen"] as const;

/** The words of a page, or of an earlier version. */
export interface PageWords {
  readonly body: string;
  /** JSON: its short version, and what its claims rest on, each bound to the body's hash. */
  readonly meta: string;
}

/** Is this row the page, or a version of it? */
export const isPage = (r: { readonly type?: string; readonly kind?: string | null; readonly meta: string }): boolean => {
  if (r.type !== "schema" || r.kind !== "self" || !r.meta.includes('"role"')) return false;
  try {
    return (JSON.parse(r.meta) as Record<string, unknown>)["role"] === "page";
  } catch {
    return false;
  }
};

/** One text of the page without what `says` finds; null when it finds nothing. */
export function pageTextWithout(text: string, says: (words: string) => boolean): string | null {
  if (text.trim() === "") return null;
  return cutNight(text, says, undefined, { mark: false, back: false, empty: true, stays: LANE })?.text ?? null;
}

/** The page, or a version, without it; null when it stays as it is. */
export function pageWithout(p: PageWords, without: (text: string) => string | null): PageWords | null {
  const cut = without(p.body);
  const body = cut === null ? p.body : cut.trim() === "" ? PAGE_CUT_BODY : cut;
  let meta: Record<string, unknown>;
  try {
    meta = JSON.parse(p.meta) as Record<string, unknown>;
  } catch {
    meta = {};
  }
  let changed = cut !== null;
  const was = hashText(p.body);
  // Each is bound to the text it was written with, and stays bound to what is left of it.
  for (const key of BOUND) {
    const bound = meta[key] as Record<string, unknown> | null | undefined;
    if (bound === null || typeof bound !== "object") continue;
    let now = bound;
    if (key === "short" && typeof bound["body"] === "string") {
      const short = without(bound["body"]);
      if (short !== null) {
        if (short.trim() === "") {
          meta[key] = null;
          changed = true;
          continue;
        }
        now = { ...now, body: short };
      }
    }
    if (cut !== null && bound["of"] === was) now = { ...now, of: hashText(body) };
    if (now !== bound) {
      meta[key] = now;
      changed = true;
    }
  }
  return changed ? { body, meta: changed ? JSON.stringify(meta) : p.meta } : null;
}

/** The line of the log that keeps day's end's account of the day (`self/writer.ts#SELF_PAGE_WRITER_EVENT`), which the wake prints. */
const DAY_EVENT = "self.page.writer.ran";
/** The line that keeps a page sent back as too long (`self/index.ts#SELF_PAGE_REFUSED_EVENT`). */
const HELD_EVENT = "self.page.refused";

/** A day's account on that line, asked and cut as a page is; null for any other line. `as`: the line with another account. */
export function dayOn(r: { readonly name: string; readonly payload: string | null }): (PageWords & { as(now: PageWords): string }) | null {
  if (r.name !== DAY_EVENT || r.payload?.includes('"summary"') !== true) return null;
  try {
    const was = JSON.parse(r.payload) as Record<string, unknown>;
    if (typeof was["summary"] !== "string" || was["summary"].trim() === "") return null;
    // A day told of nothing else has no account: the wake names its chapters then.
    return { body: was["summary"], meta: "{}", as: (now) => JSON.stringify({ ...was, summary: now.body === PAGE_CUT_BODY ? "" : now.body }) };
  } catch {
    return null;
  }
}

/** A page's row, or a version's, or a day's account, and how its words are stored anew. */
export interface StoredPage extends PageWords {
  readonly is: "page" | "version" | "day";
  put(now: PageWords): void;
}

/** The page and its versions as the erase reads them, newest first, and the accounts of the days. Inside the caller's transaction when it writes. */
export function pagesStored(db: Db): StoredPage[] {
  const days = db.all<{ seq: number; name: string; payload: string }>("SELECT seq, name, payload FROM events WHERE name = ? AND payload IS NOT NULL", DAY_EVENT).flatMap((r) => {
    const day = dayOn(r);
    return day === null ? [] : [{ is: "day" as const, body: day.body, meta: day.meta, put: (now: PageWords) => void db.run("UPDATE events SET payload = ? WHERE seq = ?", day.as(now), r.seq) }];
  });
  const pages = db.all<{ id: string }>(PAGE_ROWS).flatMap(({ id }) => [
    ...db.all<{ body: string; meta: string }>("SELECT body, meta FROM memories WHERE id = ? AND body != ''", id).map((r) => ({
      ...r,
      is: "page" as const,
      // ITS VERSION MOVES, so that whoever read it before can't write the words back (`ifVersion`): a session, or a night
      // that read it an hour ago. A page held as too long waits for the same version (`self/index.ts#keepHeldPage`), and
      // has been asked about by this erase itself (`reasons.ts`), so it goes along.
      put: (now: PageWords) => {
        db.run("UPDATE memories SET body = ?, content_hash = ?, meta = ?, revision = revision + 1 WHERE id = ?", now.body, hashText(now.body), now.meta, id);
        db.run(
          `UPDATE events SET payload = json_set(payload, '$.at', json_extract(payload, '$.at') + 1)
            WHERE name = ? AND json_valid(payload) AND json_extract(payload, '$.held') IS NOT NULL
              AND json_extract(payload, '$.at') = (SELECT revision - 1 FROM memories WHERE id = ?)`,
          HELD_EVENT,
          id,
        );
      },
    })),
    ...db.all<{ seq: number; body: string; meta: string }>("SELECT seq, body, meta FROM versions WHERE memory_id = ? AND body != '' ORDER BY seq DESC", id).map((r) => ({
      is: "version" as const,
      body: r.body,
      meta: r.meta,
      put: (now: PageWords) => void db.run("UPDATE versions SET body = ?, content_hash = ?, meta = ? WHERE memory_id = ? AND seq = ?", now.body, hashText(now.body), now.meta, id, r.seq),
    })),
  ]);
  return [...pages, ...days];
}

/**
 * A PAGE WRITTEN ANEW FROM THE CUT ONE, with what it couldn't know was there: each passage of `stored` that is shown in
 * part or not at all goes back where `sent` has the words around it unchanged; the page sent as it was shown is the stored one. So an undo finds it, unless somebody
 * rewrote that part.
 */
export const withHidden = (sent: string, stored: string, shown: string | null): string => (shown === null ? sent : putBack(sent, stored, shown));
