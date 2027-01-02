/**
 * WHAT NEVER LEAVES A COMPUTER, taken out in one place: lived-day numbers and
 * folder paths. A memory's `meta` is an open bag stored as it was given, so
 * both get into it. `travelMeta` is what a door passes a bag through, and
 * `strayIn` is the recorder's own look at the finished draft, so a door that
 * forgot is refused instead of trusted.
 */

/** Keys that hold a folder, wherever they sit in a bag. The project travels in their place, as its git address. */
const FOLDER_KEYS = new Set(["scope", "folder", "cwd", "dir", "path"]);

/** `writtenDay`, `revisedDay`, `craftBornDay`, `usedDay`, `statedOnDay`, `livedDay`: every lived-day key the code writes ends so, or is `day` itself (a night's close, `open-close.ts`), and holds a number. */
const isLivedDay = (key: string, value: unknown): boolean => /(?:Day|_day|^day)$/.test(key) && typeof value === "number";

/** A value that is a path from a drive's or a home's root, whole. Words that merely mention one are words. */
const isPath = (value: unknown): boolean => typeof value === "string" && !/\s/.test(value) && (/^(?:\/|~\/)[^/]/.test(value) || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\"));

/** What a card or a tag is called: somebody's word, even one that looks like a path (`/loop`, `~/dotfiles`). */
const NAMES = ["name", "aliases", "tag", "alias"] as const;
const NAMED: ReadonlySet<string> = new Set(NAMES);

const stays = (key: string, value: unknown): boolean => FOLDER_KEYS.has(key) || isLivedDay(key, value) || isPath(value);

/** `threadReopenedBy: "night:37"`: whose close it was, and a lived day that means another date elsewhere. The colon stays: `open-close.ts#reopenedFromNight` reads it, so no other computer's night closes the thread again. */
const NIGHT_OF = /^night:\d+$/;

function strip(value: unknown): unknown {
  if (typeof value === "string" && NIGHT_OF.test(value)) return "night:";
  if (Array.isArray(value)) return value.filter((v) => !isPath(v)).map(strip);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (NAMED.has(k) ? [[k, v]] : stays(k, v) ? [] : [[k, strip(v)]])));
}

/** A memory's `meta`, without what stays. A new bag; the one given is untouched. */
export function travelMeta(meta: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return strip(meta) as Record<string, unknown>;
}

/** Fields whose text is somebody's words, where a path is a word like any other. `removed`: the tags a `mark.tags` took off. */
const WORDS = new Set(["body", "title", "added", "journal", "entry", "share", "why", "reason", "carriedBy", "otherWord", "questions", ...NAMES, "removed"]);

/** Where the first thing that must not travel sits in a payload (`memory.meta.scope`), or null. Names the place, never the value. */
export function strayIn(value: unknown, at = ""): string | null {
  if (typeof value !== "object" || value === null) return null;
  for (const [k, v] of Object.entries(value)) {
    const here = at === "" ? k : `${at}.${k}`;
    if (WORDS.has(k)) continue;
    if (stays(k, v)) return here;
    const inside = strayIn(v, here);
    if (inside !== null) return inside;
  }
  return null;
}
