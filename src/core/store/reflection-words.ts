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

/** Always words, however short: a title can be one. */
const SAID = new Set(["title", "line"]);

/**
 * The words in a `detail`, or null when it says nothing. `without`: the same
 * `detail` with them emptied. Ids, counts, dates and codes hold no space, and stay.
 */
export function saidInDetail(json: string): { readonly words: string; readonly without: string } | null {
  const words: string[] = [];
  const clean = (v: unknown, key?: string): unknown => {
    if (typeof v === "string") {
      if (v === "" || (!SAID.has(key ?? "") && /^[\x21-\x7e]*$/.test(v))) return v;
      words.push(v);
      return "";
    }
    if (Array.isArray(v)) return v.map((x) => clean(x));
    return v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x, k)])) : v;
  };
  try {
    const without = JSON.stringify(clean(JSON.parse(json)));
    return words.length === 0 ? null : { words: words.join("\n"), without };
  } catch {
    return null;
  }
}

/** Meta: `pages` once the words are out of the rows and not yet out of the file, `done` after. */
export const OLD_REFLECTION_WORDS_KEY = "erase.reflection-words";

/** Empty the `detail` of every reflection an earlier erase redacted. Inside the caller's transaction. Returns how many. */
export function clearRedactedDetails(db: Db): number {
  let n = 0;
  for (const r of db.all<{ id: string; detail: string }>("SELECT id, detail FROM reflections WHERE entry = ? OR share = ?", REDACTED_REFLECTION, REDACTED_REFLECTION)) {
    const said = saidInDetail(r.detail);
    if (said === null) continue;
    db.run("UPDATE reflections SET detail = ? WHERE id = ?", said.without, r.id);
    n += 1;
  }
  return n;
}
