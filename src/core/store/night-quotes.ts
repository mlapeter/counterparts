/**
 * WHICH NIGHTS QUOTE A MEMORY: reading only, so it isn't in `owner-op-seam.ts`, which exports what destroys and nothing
 * else (`test/store.test.ts`). The erase there asks the same question of the same words (`quotes`).
 */
import { DELETE_KEY, onAccount } from "../sync/delete-keys.js";
import { saidInDetail } from "./reflection-words.js";
import type { Store } from "./index.js";

/** What a redacted dream journal says instead, title and entry. */
export const REDACTED_JOURNAL_TITLE = "(redacted)";
export const REDACTED_JOURNAL =
  "[This dream's journal was redacted: it was shown, changed or quoted a memory the owner removed.]";

/** Lowercase words, the one normalization the quote check uses on both sides. */
function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
}

/** Does `journal` carry a run of `window` consecutive words of `body`? */
export function quotes(body: string, journal: string, window = 6): boolean {
  const b = wordsOf(body);
  const j = wordsOf(journal);
  if (b.length < window || j.length < window) return false;
  const seen = new Set<string>();
  for (let i = 0; i + window <= j.length; i += 1) seen.add(j.slice(i, i + window).join(" "));
  for (let i = 0; i + window <= b.length; i += 1) if (seen.has(b.slice(i, i + window).join(" "))) return true;
  return false;
}

/**
 * The dreams and reflections that quote this memory and say nowhere that they had it, by id: a computer it never reached
 * can't find them by its words, and is told (`sync/delete-state.ts#eraseDrafts`). Asked before the words go.
 */
export function quotedByNights(store: Store, id: string): string[] {
  const row = store.row(id);
  if (row === undefined) return [];
  const named = row.title !== null && row.title.trim().length >= 8 ? row.title.trim().toLowerCase() : null;
  const quoted = (text: string): boolean => quotes(row.body, text) || (named !== null && text.toLowerCase().includes(named));
  // One that stays on this computer is nobody else's, and isn't named. The account keeps nothing to itself.
  const told = (x: string): boolean => onAccount(store) || store.syncRead((t) => t.get(`${DELETE_KEY.NIGHT_TOLD}${x}`)) !== undefined;
  const nights = [
    ...store.dreams({ limit: EVERY }).filter((d) => d.journal !== REDACTED_JOURNAL && quoted(`${d.title ?? ""}\n${d.journal ?? ""}`)),
    ...store.reflections({ limit: EVERY }).filter((r) => quoted(`${r.entry ?? ""}\n${r.share ?? ""}\n${saidInDetail(r.detail)?.words ?? ""}`)),
  ].filter((x) => !`${x.shown} ${"cites" in x ? `${x.cites} ${x.share_cites}` : ""}`.includes(JSON.stringify(id)) && told(x.id));
  return nights.flatMap((x) => {
    // The reflection's own memory as well, while what it says now quotes it: it may have been rewritten since.
    const entry = "entry_id" in x && x.entry_id !== null && store.heldBack(String(x.entry_id)) === null ? store.row(String(x.entry_id)) : undefined;
    return entry !== undefined && quoted(entry.body) ? [x.id, entry.id] : [x.id];
  });
}
const EVERY = 1_000_000;
