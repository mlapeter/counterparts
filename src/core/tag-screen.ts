/**
 * THE ONE SCREEN A TAG PASSES (wave 2 lane B, 2026-10-21; review of #570):
 * every door that hands the core tags — the MCP door (`mcp/server-args.ts
 * #readTags`) and an embedder calling `submitJot` or `submitSessionEnd`
 * directly (`counterpart-deposit.ts#carryTags`) — screens them here, so the
 * rule cannot differ by door.
 *
 * Loose first: nothing here refuses a memory. A tag that is not text, or
 * carries a secret (`containsSecret`, read on the words AS SENT: lowercasing
 * hides some keys from the battery, and nothing of a secret is echoed back),
 * or is longer than `TAG_MAX_CHARS`, or comes past `TAGS_PER_MEMORY`, is
 * dropped and said; the rest are normalized (`normalizeTag`) and
 * deduplicated. A tag that repeats a value taken out of the memory's own text
 * (`beside`) is a secret too, though it looks like one only there. A blank one is skipped silently. Not stemmed: the stored word
 * is the word as sent; stems are the night's merge key.
 */
import { containsSecret, scanSecrets } from "./encode/index.js";
import { normalizeTag } from "./store/index.js";

/** Loose limits (lightly held): a tag is a few words, and a memory has a few. */
export const TAG_MAX_CHARS = 48;
export const TAGS_PER_MEMORY = 8;

export interface ScreenedTags {
  readonly kept: readonly string[];
  /** What was dropped, said plainly (never a secret's words). */
  readonly dropped: readonly string[];
}

/** Is `tag` a value the scan takes out of `text`, in the same or another grouping of its digits? */
function takenOutOf(text: string, tag: string): boolean {
  if (text === "" || tag.trim() === "") return false;
  const scan = scanSecrets(text);
  if (!scan.fired) return false;
  const words = (t: string): string[] => t.toLowerCase().split(/\s+/);
  const kept = new Set(words(scan.redacted).map(bare));
  if (words(tag).map(bare).some((w) => w.length >= 4 && !kept.has(w) && words(text).some((t) => bare(t) === w))) return true;
  const digits = (t: string): string => t.replace(/\D/g, "");
  const d = digits(tag);
  return d.length >= 9 && digits(text).includes(d) && !digits(scan.redacted).includes(d);
}
const bare = (w: string): string => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

export function screenTags(items: readonly unknown[], beside = ""): ScreenedTags {
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") {
      dropped.push("a tag that was not text");
      continue;
    }
    if (containsSecret(item) || takenOutOf(beside, item)) {
      dropped.push("a tag that looked like a secret");
      continue;
    }
    const t = normalizeTag(item);
    if (t.length === 0) continue;
    if (t.length > TAG_MAX_CHARS) dropped.push(`"${t.slice(0, 24)}…" (longer than ${String(TAG_MAX_CHARS)} characters; a tag is a few words)`);
    else if (!kept.includes(t)) kept.push(t);
  }
  if (kept.length > TAGS_PER_MEMORY) {
    dropped.push(`${kept.slice(TAGS_PER_MEMORY).map((t) => `"${t}"`).join(", ")} (past ${String(TAGS_PER_MEMORY)} tags)`);
    kept.length = TAGS_PER_MEMORY;
  }
  return { kept, dropped };
}
