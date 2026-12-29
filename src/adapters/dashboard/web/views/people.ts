/**
 * `/api/people` — the people tab (2026-12-29, a first reading page): every
 * person card, as a card is shown anywhere else.
 *
 * ONLY WHAT `readPersonCard` RETURNS. A card here is that function's answer and
 * `topLine` over its signs, nothing more: the record itself (`cardRecord`) also
 * lists facts that were corrected, deleted or put out of sight, and is never
 * read for display. Someone whose card reads as null (hidden, retired, nothing
 * left to show) is not listed.
 *
 * Looking only: nothing is written and no memory is credited. One `Heard` is
 * made per request and shared by every card, as the core means it to be.
 *
 * One home per thing: this is where a card's own content is shown. Beliefs
 * about a person and the memories that mention them stay on their subject page
 * (`views/subjects.ts`); each card carries the link.
 */
import { Heard, OWNER_CARD_ID, cardPeople, cardsWriting, ownerCoreId, readPersonCard, topLine } from "../../../../core/person-card.js";
import type { PersonCard, Relation } from "../../../../core/person-card.js";
import type { SaidBy } from "../../../../core/store/index.js";
import type { DashboardSource } from "../../source.js";
import { ownerName } from "./overview.js";

export interface PersonFactLine {
  /** An ordinary memory id: it opens, is corrected and is removed like any memory. */
  readonly id: string;
  readonly text: string;
  readonly saidBy: SaidBy | null;
  /** `YYYY-MM-DD`, or null when unknown. */
  readonly date: string | null;
  /** It says who they are; these come first. */
  readonly who: boolean;
}

export interface PersonCardView {
  /** The person's subject id, or `owner` for the owner's own card. */
  readonly id: string;
  readonly name: string;
  readonly owner: boolean;
  readonly kind: "person" | "ai";
  readonly relation: Relation | null;
  /** What to know first, or null. */
  readonly top: string | null;
  /** Their subject page's id (`#subjects/<id>`), or null when there is none. */
  readonly subject: string | null;
  readonly facts: readonly PersonFactLine[];
  readonly notes: readonly { readonly id: string; readonly text: string; readonly date: string | null }[];
  readonly best: readonly { readonly id: string; readonly title: string }[];
}

export interface PeopleView {
  /** Does the night write cards? Off keeps the ones already written. */
  readonly writing: "on" | "off";
  /** The owner first, then people by name, then AIs by name. */
  readonly people: readonly PersonCardView[];
}

function nameOf(row: { readonly title: string | null; readonly meta: string } | undefined): string {
  if (row === undefined) return "";
  try {
    const meta = JSON.parse(row.meta) as { name?: unknown } | null;
    if (meta !== null && typeof meta.name === "string" && meta.name.trim().length > 0) return meta.name.trim();
  } catch {
    /* the title, then */
  }
  return (row.title ?? "").trim();
}

function shown(card: PersonCard, name: string, top: string | null, subject: string | null): PersonCardView {
  return {
    id: card.personId,
    name,
    owner: card.personId === OWNER_CARD_ID,
    kind: card.kind,
    relation: card.role,
    top,
    subject,
    facts: card.facts.map((f) => ({ id: f.id, text: f.text, saidBy: f.saidBy, date: f.date, who: f.who === true })),
    notes: card.notes.map((n) => ({ id: n.id, text: n.text, date: n.date })),
    best: card.best.map((b) => ({ id: b.id, title: b.title })),
  };
}

export function peopleView(src: DashboardSource): PeopleView {
  const store = src.store;
  const writing = cardsWriting(store);
  const called = ownerName(src);
  const core = ownerCoreId(store);
  const heard = new Heard(store);
  const people: PersonCardView[] = [];
  // The owner's card is `owner`; their own row is not a second card (as `closestPeople` reads it).
  for (const id of new Set([OWNER_CARD_ID, ...cardPeople(store)])) {
    if (id === core) continue;
    const card = readPersonCard(store, id, { heard });
    if (card === null) continue;
    const owner = id === OWNER_CARD_ID;
    const name = owner ? (called ?? "You") : nameOf(store.row(id)) || "(no name)";
    people.push(shown(card, name, topLine(card.signs, called ?? "The owner"), owner ? core : id));
  }
  const rank = (p: PersonCardView): number => (p.owner ? 0 : p.kind === "person" ? 1 : 2);
  people.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  return { writing, people };
}
