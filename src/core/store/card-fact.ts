/**
 * WHICH ROWS ARE A PERSON CARD'S FACTS (`../person-card.ts`). Here because the
 * nightly duplicate check asks too, and `sleep/` reads nothing above the store.
 */
import type { MemoryRow } from "./index.js";

/** What a card fact's own row says of itself, or null when the row is not one. */
export function cardFactOf(row: Pick<MemoryRow, "meta"> | undefined | null): { person: string; run: string; at: Record<string, string | number>; sources: string[]; safety: boolean } | null {
  if (row === undefined || row === null || !row.meta.includes('"card"')) return null;
  let meta: Record<string, unknown>;
  try {
    meta = (JSON.parse(row.meta) as Record<string, unknown> | null) ?? {};
  } catch {
    return null;
  }
  const card = meta["card"];
  if (card === null || typeof card !== "object") return null;
  const c = card as Record<string, unknown>;
  if (typeof c["person"] !== "string") return null;
  const at = c["at"] !== null && typeof c["at"] === "object" ? (c["at"] as Record<string, string | number>) : {};
  const sources = Array.isArray(meta["sources"]) ? meta["sources"].filter((x): x is string => typeof x === "string") : [];
  return { person: c["person"], run: typeof c["run"] === "string" ? c["run"] : "", at, sources, safety: c["safety"] === true };
}

/** Is this row a fact the night wrote for a card? Never merged, folded or summarised (`dream/index.ts#showable`). */
export function isCardFact(row: Pick<MemoryRow, "meta"> | undefined | null): boolean {
  return cardFactOf(row) !== null;
}

/** The same in SQL, for a read of many: not a card fact. Unambiguous over `memories` alone or joined to a table with no `meta` or `source`. */
export const NOT_CARD_FACT = `NOT (COALESCE(source, '') = 'dreamed' AND instr(meta, '"card":{') > 0)`;
