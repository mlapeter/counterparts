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

/** Meta: `log` once the words are out of the rows and maybe still in the write-ahead log, `done` after. */
export const OLD_REFLECTION_WORDS_KEY = "erase.reflection-words";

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
