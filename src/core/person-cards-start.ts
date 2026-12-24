/**
 * PERSON CARDS AT THE START (PEOPLE-2, 2026-12-23; `people.cards.show` =
 * `named-and-start`, an experiment, off by default): the owner and up to five
 * people close by, up to three facts each, in the wake.
 *
 * THEIR OWN ROOM (ROADMAP, 12-23). A start is nearly always full, so cards that
 * waited for spare room would never show. They get up to `START_BYTES`: spare
 * room first, then "Still open" lines and other folders' news, and nothing else.
 * The page, the handoff, anything due, a reminder, and the item waiting on the
 * owner keep every byte. What the cards don't use stays where it was, and what
 * they took is on the measuring row.
 *
 * The composers do the placing (`counterpart-wake-shape.ts`, and
 * `counterpart.ts#wake` for the road without the shape); this says who, what,
 * and how much.
 */
import type { Counterpart } from "./counterpart.js";
import type { CardsAtStart } from "./counterpart-types.js";
import { laneHeading, moreLine, resealed } from "./self/briefing.js";
import { OWNER_CARD_ID, cardPeople, cardRecord, confidenceRow, isCardFact, nameWords, ownerCoreId, quietPeople, readPersonCard } from "./person-card.js";
import type { PersonCard, PersonCardFact, QuietPeople, Relation } from "./person-card.js";
import { FAMILY, Holds, cardsStart, holding } from "./person-hold.js";
import { unfair } from "./card-words.js";
import { CARDS_START_HEADER, CARD_LIMITS, contentWords, factLine, openHere, shared, usable } from "./person-cards-show.js";
import type { Picked } from "./person-cards-show.js";
import { byteLength } from "./self/identity.js";

// ── who ─────────────────────────────────────────────────────────────────────

export type ClosestRule = "recent" | "all-time";

export interface ClosePerson {
  readonly id: string;
  readonly name: string;
  readonly role: Relation | null;
  /** Memories about them written or used in the last `RECENT_DAYS` lived days, and all of them. */
  readonly recent: number;
  readonly all: number;
  readonly card: PersonCard;
}

/**
 * WHO IS CLOSE, nearest first: partner and children, then the people most of
 * the memories are about, by one of two rules a replay can compare: `recent`
 * (written or used in the last four weeks; the default) or `all-time`. Only
 * people whose card has a fact `keep` lets through, so someone with nothing to
 * say gives up the seat. Never an AI, and never the owner, who has a line of
 * their own. A tie goes to the other count, then the id.
 */
export function closestPeople(
  cp: Counterpart,
  opts: { readonly rule?: ClosestRule; readonly limit?: number; readonly allow?: (id: string) => boolean; readonly keep?: (f: PersonCardFact, name: string) => boolean; readonly quiet?: QuietPeople } = {},
): ClosePerson[] {
  const { rule = "recent", limit = CARD_LIMITS.START_PEOPLE } = opts;
  const owner = ownerCoreId(cp.store);
  const quiet = opts.quiet ?? quietPeople(cp.store, { atStart: true });
  const use = new Map(cp.store.peopleUse(cp.store.livedDay() - CARD_LIMITS.RECENT_DAYS).map((p) => [p.id, p]));
  const read = (id: string): ClosePerson | null => {
    const name = cp.schemas.entity(id)?.name.trim() ?? "";
    const card = name.length === 0 ? null : readPersonCard(cp.store, id, { quiet, ...(opts.allow === undefined ? {} : { allow: opts.allow }) });
    // Nobody it has ended with, and nobody who has died: not here, where nobody asked (decision 17).
    if (card === null || card.kind !== "person" || card.over) return null;
    const facts = card.facts.filter((f) => usable(f) && unfair(f.text, f.saidBy) === null && opts.keep?.(f, name) !== false);
    if (facts.length === 0) return null;
    return { id, name, role: card.role, recent: use.get(id)?.recent ?? 0, all: use.get(id)?.all ?? 0, card: { ...card, facts } };
  };
  const first = (id: string): number => (rule === "recent" ? use.get(id)?.recent : use.get(id)?.all) ?? 0;
  const second = (id: string): number => (rule === "recent" ? use.get(id)?.all : use.get(id)?.recent) ?? 0;
  const ids = cardPeople(cp.store)
    .filter((id) => id !== OWNER_CARD_ID && id !== owner)
    .sort((a, b) => first(b) - first(a) || second(b) - second(a) || (a < b ? -1 : 1));
  // The relation is asked of the checked card: one whose sources were deleted or confided no longer counts.
  const family = ids.filter((id) => FAMILY.includes(cardRecord(cp.store, id).role?.is ?? null)).flatMap((id) => read(id) ?? []).filter((p) => FAMILY.includes(p.role));
  family.sort((a, b) => FAMILY.indexOf(a.role) - FAMILY.indexOf(b.role));
  const out = family.slice(0, limit);
  for (const id of ids) {
    if (out.length >= limit || first(id) === 0) break;
    if (out.some((p) => p.id === id)) continue;
    const p = read(id);
    if (p !== null) out.push(p);
  }
  return out;
}

// ── what ────────────────────────────────────────────────────────────────────

/** Whether a fact is in the text already: by its id, or most of its words in one sentence. */
function saidIn(text: string): (fact: PersonCardFact, name: string) => boolean {
  const sentences = text.split(/[.!?;\n]+/u).map((s) => contentWords(s)).filter((s) => s.size > 0);
  return (fact, name) => {
    if (text.includes(fact.id)) return true;
    const own = contentWords(fact.text, contentWords(name));
    return own.size > 0 && sentences.some((s) => shared(own, s) >= Math.ceil(own.size * CARD_LIMITS.SAID_SHARE));
  };
}

export interface StartCards {
  /** The header and one line a person, no blank line after. */
  readonly block: string;
  readonly picked: readonly Picked[];
}

/** Who may be shown at this start and which facts, before anyone asks how much room there is. */
export interface StartSeats {
  readonly people: readonly { readonly id: string; readonly name: string; readonly facts: readonly PersonCardFact[] }[];
}

/** The owner's seat and the close people's, without a fact `wake` or the whole page already says. */
export function startSeats(cp: Counterpart, wake: string, at: CardsAtStart & { readonly scope?: string }): StartSeats {
  const allow = openHere(cp.store, at.scope, at.foldersOn);
  const said = saidIn(`${wake}\n${cp.selfPage()?.body ?? ""}`);
  const keep = (f: PersonCardFact, name: string): boolean => !said(f, name) && fresh?.(f, name) !== true;
  const row = ownerCoreId(cp.store);
  const name = row === null ? "" : (cp.schemas.entity(row)?.name.trim() ?? "");
  const quiet = new Map(quietPeople(cp.store, { atStart: true }));
  let news: ((f: PersonCardFact, card: string) => boolean) | null = null;
  if (holding(cp.store)) {
    const holds = new Holds(cp.store);
    const carded = holds.carded();
    // Held: left out whole, and off everybody else's card, as someone is whose loss no night has read.
    for (const id of carded) {
      if (!quiet.has(id) && holds.of(id, true).length > 0) quiet.set(id, { state: "waiting", names: nameWords(cp.store.row(id)), since: 0, why: [], read: false, loss: [], held: false });
    }
    news = (f, card) => toldSince(cp, f, card, new Set([...carded, row ?? ""]));
  }
  const fresh = news;
  // Nobody but the owner before the nights have read what was told of the people here before the switch (decision 24).
  const early = news !== null && cardsStart(cp.store).ready === undefined;
  const own = name.length === 0 ? [] : (readPersonCard(cp.store, OWNER_CARD_ID, { allow, quiet })?.facts ?? []).filter((f) => usable(f) && keep(f, name));
  return {
    people: [...(own.length === 0 ? [] : [{ id: OWNER_CARD_ID, name, facts: own }]), ...(early ? [] : closestPeople(cp, { allow, keep, quiet })).map((p) => ({ id: p.id, name: p.name, facts: p.card.facts }))],
  };
}

/** Does this fact name someone with no card of their own, of whom something was told since it was written? No night reads that for them. */
function toldSince(cp: Counterpart, f: PersonCardFact, name: string, cards: ReadonlySet<string>): boolean {
  const at = cp.store.row(f.id)?.created_at ?? 0;
  return cp.schemas.subjectsIn(f.text).some((id) => {
    const row = cp.store.row(id);
    if (cards.has(id) || row === undefined || cardRecord(cp.store, id).who === "no" || (row.kind !== "person" && row.subject_kind !== "person") || cp.schemas.entity(id)?.name.trim() === name) return false;
    return cp.store.memoriesNaming(id).some((m) => {
      const told = cp.store.row(m);
      return told !== undefined && confidenceRow(told) && told.source !== "episode" && !isCardFact(told) && Math.max(told.created_at ?? 0, told.updated_at ?? 0) > at;
    });
  });
}

/**
 * The block inside `room` bytes, blank line and all, or null when no fact fits:
 * everyone's first fact, then everyone's second, then the third, so a long
 * first person never costs the last one their line. A fact is whole or not there.
 */
export function startCards(seats: StartSeats, room: number): StartCards | null {
  const lines = seats.people.map((p) => ({ p, line: `- ${p.name}:`, facts: [] as string[], next: 0 }));
  let used = byteLength(`${CARDS_START_HEADER}\n\n`);
  for (let round = 0; round < CARD_LIMITS.FACTS; round++) {
    for (const l of lines) {
      while (l.next < l.p.facts.length) {
        const f = l.p.facts[l.next] as PersonCardFact;
        l.next += 1;
        const add = ` ${factLine(f)}`;
        const cost = byteLength(add) + (l.facts.length === 0 ? byteLength(`${l.line}\n`) : 0);
        if (used + cost > Math.min(room, CARD_LIMITS.START_BYTES)) continue;
        used += cost;
        l.line += add;
        l.facts.push(f.id);
        break;
      }
    }
  }
  const shown = lines.filter((l) => l.facts.length > 0);
  if (shown.length === 0) return null;
  return { block: [CARDS_START_HEADER, ...shown.map((l) => l.line)].join("\n"), picked: shown.map((l) => ({ id: l.p.id, facts: l.facts, memories: [] })) };
}

// ── what gave way ───────────────────────────────────────────────────────────

/** What the cards took from one section: lines, the ids those lines named, and bytes. */
export interface Displaced {
  readonly items: number;
  readonly ids: readonly string[];
  readonly bytes: number;
}

/** What a start's cards came to, for the host to record once the wake is delivered (`person-cards-show.ts#recordStartCards`). */
export interface StartCardsShown {
  readonly picked: readonly Picked[];
  /** The block as placed, so a host that must fit the wake again can take it out first. */
  readonly block: string;
  readonly bytes: number;
  /** What they could have had: spare, and what the two sections could give. */
  readonly room: number;
  readonly displaced: { readonly open: Displaced; readonly elsewhere: Displaced };
}

/** The heading "Still open" prints under. */
export const OPEN_HEADING = laneHeading("threads");

export const NOTHING_DISPLACED: Displaced = { items: 0, ids: [], bytes: 0 };

// ── the road without the shape ──────────────────────────────────────────────

const MORE_OPEN = /^\((\d+)( more open, .*)$/u;

/**
 * THE SAME ROOM ON A WAKE ALREADY COMPOSED (`WAKE_SHAPE` off, or the published
 * bundle): "Today, elsewhere"'s line goes, then "Still open"'s lines from the
 * last up, counted in its "N more open", until `need` bytes are free. `ids` are
 * the memories those lines are, in order; one `held` names stays. Null when they can't give that much. Every other line is
 * left as it is, and the head and the end tag say the new counts and bytes.
 */
export function makeRoom(
  text: string,
  need: number,
  ids: readonly string[],
  headings: { readonly open: string; readonly elsewhere: string },
  held: (id: string) => boolean,
): { readonly text: string; readonly open: Displaced; readonly elsewhere: Displaced } | null {
  let lines = text.split("\n");
  const was = byteLength(text);
  let left = [...ids];
  let elsewhere = NOTHING_DISPLACED;
  let open: { items: number; ids: string[]; bytes: number } = { items: 0, ids: [], bytes: 0 };
  const now = (): string => resealed(lines.join("\n"), open.items);
  // Below the page: a page's own words are never read as a section.
  const pageEnd = Math.max(0, lines.findIndex((l) => l.startsWith("(End of my page")));
  if (need > 0) {
    const at = lines.findIndex((l, i) => i > pageEnd && l.startsWith(headings.elsewhere));
    if (at >= 0) {
      const gone = lines[at] as string;
      lines = [...lines.slice(0, at), ...lines.slice(lines[at + 1] === "" ? at + 2 : at + 1)];
      elsewhere = { items: 1, ids: [...gone.matchAll(/\b(?:mem|sch|epi)_[0-9a-f]+\b/gu)].map((m) => m[0]), bytes: was - byteLength(now()) };
    }
  }
  while (was - byteLength(now()) < need) {
    const head = lines.findIndex((l, i) => i > pageEnd && l === headings.open);
    if (head < 0) return null;
    let end = head + 1;
    while (end < lines.length && lines[end] !== "") end += 1;
    const items = lines.slice(head + 1, end).filter((l) => l.startsWith("- ")).length;
    const nth = left.length === items ? left.map((x) => !held(x)).lastIndexOf(true) : -1;
    if (nth < 0) return null;
    const id = left[nth] as string;
    const at = head + 1 + nth;
    if (lines[at]?.startsWith("- ") !== true) return null;
    left = left.filter((_, i) => i !== nth);
    const last = lines[end - 1] as string;
    const more = MORE_OPEN.exec(last);
    const tail = more === null ? moreLine("threads", [id]) : `(${String(Number(more[1]) + 1)}${more[2] as string}`;
    const body = lines.slice(head + 1, more === null ? end : end - 1).filter((_, i) => i !== at - head - 1);
    lines = [...lines.slice(0, head + 1), ...body, tail, ...lines.slice(end)];
    open = { items: open.items + 1, ids: [...open.ids, id], bytes: 0 };
  }
  const out = now();
  return { text: out, elsewhere, open: { ...open, bytes: was - byteLength(out) - elsewhere.bytes } };
}
