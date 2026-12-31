/**
 * WHICH ROWS ARE A PERSON CARD'S FACTS (`../person-card.ts`). Here because the
 * nightly duplicate check asks too, and `sleep/` reads nothing above the store.
 */
import type { MemoryRow } from "./index.js";

/**
 * PERSON CARDS' TWO SWITCHES, by their settings' names (`../person-card.ts#CARDS_WRITING_KEY`, `CARDS_SHOW_KEY`):
 * does a night write cards, and are they shown. A store opened with `personCards: "off"` reads both as unset
 * (`Store#getMeta`), so every reader of either finds them off there, whatever the store holds.
 */
export const PERSON_CARD_SWITCHES: readonly string[] = ["dream.cards", "people.cards.show"];

/** What a card fact's own row says of itself, or null when the row is not one. */
export function cardFactOf(row: Pick<MemoryRow, "meta"> | undefined | null): { person: string; run: string; at: Record<string, string | number>; sources: string[]; who: boolean } | null {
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
  return { person: c["person"], run: typeof c["run"] === "string" ? c["run"] : "", at, sources, who: c["who"] === true };
}

/** Is this row a fact the night wrote for a card? Never merged, folded or summarised (`dream/index.ts#showable`). */
export function isCardFact(row: Pick<MemoryRow, "meta"> | undefined | null): boolean {
  return cardFactOf(row) !== null;
}

/**
 * EVERY ID A PERSON'S CARD LISTS AS A FACT (2026-12-29): the night's, and the memories the counterpart wrote on a
 * card in a session (`dream/cards.ts#sayOnCard`). Those are ordinary memories with no mark of their own (their
 * card's record is what says so), recalled as any memory is; the night's duplicate check, a dream and a reflection
 * leave them be, as they do the night's own facts. Read off the records: ids only. `shows`: is this record's
 * person still there to have a card?
 */
export function idsOnCards(records: ReadonlyMap<string, string>, shows: (key: string) => boolean = () => true): Set<string> {
  const out = new Set<string>();
  for (const [key, raw] of records) {
    try {
      const r = JSON.parse(raw) as { facts?: unknown; said?: unknown; who?: unknown } | null;
      // ONLY A RECORD THAT CAN SHOW A CARD: one a night answered "no" on, or whose person is gone, protects nothing.
      if ((r?.who !== "person" && r?.who !== "ai" && !key.endsWith(".owner")) || !shows(key)) continue;
      for (const list of [r?.facts, r?.said]) if (Array.isArray(list)) for (const x of list) if (typeof x === "string") out.add(x);
    } catch {
      // Unreadable: it lists nothing.
    }
  }
  return out;
}

/** The same in SQL, for a read of many: not a card fact. Unambiguous over `memories` alone or joined to a table with no `meta` or `source`. */
export const NOT_CARD_FACT = `NOT (COALESCE(source, '') = 'dreamed' AND instr(meta, '"card":{') > 0)`;
