/**
 * WHAT A REFLECTION'S `detail` SAYS IN WORDS, and the clean-up of what an erase
 * used to leave there (2027-01-01). Until then an erase redacted a reflection's
 * entry, its share and its own line (`detail.line`), and left `detail.title`,
 * which is often the entry's first sentence, and the reasons given for what
 * it closed.
 *
 * Apart from `owner-op-seam.ts`, which few files may import, because nothing
 * here can erase a memory.
 */
import type { Db } from "./db.js";

/** What a redacted reflection says instead, entry and share. */
export const REDACTED_REFLECTION =
  "[This reflection was redacted: it was shown, cited or quoted a memory the owner removed.]";

/** Words whatever they hold, a single plain word too. */
const SAID = new Set(["title", "line", "why", "weak", "statement", "closeLine", "coreLine", "joinLine", "subjects", "refusedCites"]);

/** Never words, though a folder's path can hold a space: which folders a share asked to join, and the version that wrote the row. */
const NOT_SAID = new Set(["into", "folder", "intoProject", "folderProject", "project", "build"]);

/** A belief's `subject` when it is no word: me, us or an id. Any other is a name. */
const NO_NAME = /^(?:me|us|[a-z]+_[0-9a-f]+)$/;

/**
 * The words in a `detail`, or null when it says nothing. `without`: the same
 * `detail` with them emptied (out of a list, left out). A key named in neither
 * set is read by its value: ids, dates and codes are plain ASCII with no space,
 * and stay. `keep`: keys to leave as they are. `goes`: only the words it is true of (left out: all).
 */
export function saidInDetail(json: string, keep?: ReadonlySet<string>, goes: (words: string) => boolean = () => true): { readonly words: string; readonly without: string } | null {
  const words: string[] = [];
  const clean = (v: unknown, key: string): unknown => {
    if (NOT_SAID.has(key) || keep?.has(key) === true) return v;
    if (typeof v === "string") {
      if (v === "" || (key === "subject" ? NO_NAME.test(v) : !SAID.has(key) && /^[\x21-\x7e]*$/.test(v))) return v;
      if (!goes(v)) return v;
      words.push(v);
      return "";
    }
    if (Array.isArray(v)) return v.map((x) => clean(x, key)).filter((x, i) => x !== "" || v[i] === "");
    return v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x, k)])) : v;
  };
  try {
    const without = JSON.stringify(clean(JSON.parse(json), ""));
    return words.length === 0 ? null : { words: words.join("\n"), without };
  } catch {
    return null;
  }
}

/** Earlier erases emptied `line` already, so one there now was written after the erase. */
const WRITTEN_SINCE: ReadonlySet<string> = new Set(["line"]);

const listed = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const parsed = (json: string): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(json);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/**
 * THE BELIEFS A DREAM PROPOSED (`belief-candidate`), the one change of a
 * dream's whose `detail` holds words: a statement, and who it is about. It
 * names no memory in `ref`, so an erase used to pass it by. The reflection that
 * was shown it keeps a copy. Both lose their words, whatever was decided about
 * it, when `gone` says so of a memory it rests on or of the belief it became,
 * or `quoted` of what it says. The erased id leaves its `sources`; the rows, the
 * other ids and the decision stay.
 * What a change's `detail`, or a reflection's, becomes: null when it stays as it is. Asked by the erase, which stores it,
 * and as a night is read while the erase can still be undone (`night-words.ts`).
 */
export function candidatesWithout(db: Db, gone: (id: string) => boolean, quoted: (text: string) => boolean = () => false): { readonly change: (id: string, detail: string) => string | null; readonly reflection: (detail: string) => string | null } {
  const became = new Set<unknown>();
  for (const r of db.all<{ detail: string }>("SELECT detail FROM reflections WHERE detail LIKE '%\"candidatesDecided\"%'")) {
    for (const [candidate, belief] of listed(parsed(r.detail)["candidatesDecided"]).map(listed)) if (typeof belief === "string" && gone(belief)) became.add(candidate);
  }
  const goes = (candidate: unknown, d: Record<string, unknown>): boolean =>
    became.has(candidate) || listed(d["sources"]).some((x) => typeof x === "string" && gone(x)) || (typeof d["statement"] === "string" && quoted(d["statement"]));
  const emptied = (d: Record<string, unknown>): Record<string, unknown> => {
    const without = parsed(saidInDetail(JSON.stringify(d))?.without ?? JSON.stringify(d));
    return Array.isArray(without["sources"]) ? { ...without, sources: without["sources"].filter((x) => typeof x !== "string" || !gone(x)) } : without;
  };
  return {
    change: (id, detail) => {
      const d = parsed(detail);
      if (!goes(id, d)) return null;
      became.add(id);
      const now = JSON.stringify(emptied(d));
      return now === JSON.stringify(d) ? null : now;
    },
    reflection: (detail) => {
      const d = parsed(detail);
      const kept = listed(d["beliefCandidates"]).map((pair) => {
        const [candidate, x] = listed(pair) as [unknown, Record<string, unknown> | undefined];
        return x !== null && typeof x === "object" && goes(candidate, x) ? [candidate, emptied(x)] : pair;
      });
      const now = JSON.stringify({ ...d, beliefCandidates: kept });
      return kept.length === 0 || now === JSON.stringify(d) ? null : now;
    },
  };
}

/** Stores it, every dream's and reflection's. Inside the caller's transaction. Returns how many rows it emptied. */
export function clearCandidates(db: Db, gone: (id: string) => boolean, quoted?: (text: string) => boolean): number {
  const without = candidatesWithout(db, gone, quoted);
  let n = 0;
  for (const c of db.all<{ dream_id: string; seq: number; detail: string }>("SELECT dream_id, seq, detail FROM dream_changes WHERE action = 'belief-candidate'")) {
    const now = without.change(`${c.dream_id}#${String(c.seq)}`, c.detail);
    if (now === null) continue;
    db.run("UPDATE dream_changes SET detail = ? WHERE dream_id = ? AND seq = ?", now, c.dream_id, c.seq);
    n += 1;
  }
  for (const r of db.all<{ id: string; detail: string }>("SELECT id, detail FROM reflections WHERE detail LIKE '%\"beliefCandidates\"%'")) {
    const now = without.reflection(r.detail);
    if (now === null) continue;
    db.run("UPDATE reflections SET detail = ? WHERE id = ?", now, r.id);
    n += 1;
  }
  return n;
}

/** The same, for what earlier erases passed by: known by the ids, which they left. One that only quoted an erased memory can't be told. */
export function clearErasedCandidates(db: Db): number {
  const erased = new Set(db.all<{ memory_id: string }>("SELECT memory_id FROM removal_tombstone").map((r) => r.memory_id));
  return erased.size === 0 ? 0 : clearCandidates(db, (id) => erased.has(id));
}

/**
 * Meta: how many memories had been erased when the last one went by a build that takes those words along, as long as no
 * other build erased one before it. A store can go back to an older version for a while (0.4.18 and before leave them):
 * then there are more than this says, and the clean-up is done once again.
 */
export const ERASED_TO_KEY = "erase.night-words-to";
export const erasedSoFar = (db: Db): string => String(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM removal_tombstone")?.n ?? 0);

/** Meta: `log` once the words are out of the rows and maybe still in the write-ahead log, `done` after. */
export const OLD_REFLECTION_WORDS_KEY = "erase.night-words";

/**
 * Empty the `detail` of every reflection an earlier erase redacted, known by
 * the line that stands for its entry; no other row is touched. All of its words
 * go, as its entry's did: which memory each came from is not kept anywhere.
 * Inside the caller's transaction. Returns how many.
 */
export function clearRedactedDetails(db: Db): number {
  let n = 0;
  for (const r of db.all<{ id: string; detail: string }>("SELECT id, detail FROM reflections WHERE entry = ?", REDACTED_REFLECTION)) {
    const said = saidInDetail(r.detail, WRITTEN_SINCE);
    if (said === null) continue;
    db.run("UPDATE reflections SET detail = ? WHERE id = ?", said.without, r.id);
    n += 1;
  }
  return n;
}

/**
 * Meta: the files are to be written anew though no erase waits for it. Set here, by the clean-up above; whoever sweeps
 * erases does it and takes the note away (the console's removal, `FILES_OWED_KEY`). A value of its own each time, so that what was asked
 * for meanwhile isn't taken as done.
 */
export const FILES_OWED_KEY = "erase.files";

/** Meta: this store was asked once whether its clean-up calls for that. */
export const FILES_ASKED_KEY = "erase.files-asked";

/** The mark's first name, in a store cleaned by the build of #1237: it emptied reflections, and this clean-up finds those done. */
export const FIRST_MARK_KEY = "erase.reflection-words";

/** For a store cleaned by a build that didn't ask: is there a row an erase has emptied? */
export function emptiedBefore(db: Db): boolean {
  return (
    db.get("SELECT 1 FROM reflections WHERE entry = ? LIMIT 1", REDACTED_REFLECTION) !== undefined ||
    db.get(`SELECT 1 FROM dream_changes WHERE action = 'belief-candidate' AND detail LIKE '%"statement":""%' LIMIT 1`) !== undefined
  );
}
