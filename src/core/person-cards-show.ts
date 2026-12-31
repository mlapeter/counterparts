/**
 * PERSON CARDS, SHOWN (PEOPLE-2, 2026-12-23; an experiment, off by default).
 * What the night keeps about a person (a few standing facts, and the memories
 * that would come to mind first) put in front of the model at two moments:
 *
 *   - NAMED: the first time a session's prompt names someone. Up to three
 *     facts, the ones closest to what was just said first, then up to three of
 *     the newest notes about them since a night read them, then up to three
 *     memories by title and id.
 *   - AT THE START: the owner and the few closest people, three facts each.
 *
 * One switch for the store (`CARDS_SHOW_KEY`, `counterparts person-cards-show`):
 * off, `named`, or `named-and-start`. Off reads one meta row and nothing else.
 *
 * The host places both LAST, in room nothing else took, so a card never costs a
 * footnote, a wake line, a reminder or an ask its place.
 *
 * SHOWING IS NOT USING. What a card showed is its own gate record (`CARD_KIND`),
 * never `surfaced`: the credit pass, the ratings and habituation don't read it.
 * Opening a memory by id credits it, as anywhere.
 *
 * NOTHING IS HELD BACK. What may have to be known first (they may have died, the
 * owner asked not to bring them up) is one line at the top (`person-card.ts#topLine`).
 */
import type { Counterpart } from "./counterpart.js";
import type { FolderOn } from "./dream/slices.js";
import { memoryClosedTo } from "./dream/slices.js";
import { namesPerson } from "./card-words.js";
import { CARDS_SHOW_KEY, Heard, NOTES_PER_PERSON, OWNER_CARD_ID, cardPeople, nameWords, outOfSight, ownerCoreId, readPersonCard, topLine, withoutNote } from "./person-card.js";
import type { PersonCard, PersonCardFact as CardFact, PersonCardMemory as CardMemory, PersonCardNote as CardNote } from "./person-card.js";
import { stripBoilerplate } from "./recall/cues.js";
import { STOPWORDS } from "./recall/reference.js";
import { byteLength, clipTitle } from "./recall/render.js";
import { CARD_KIND } from "./recall/session.js";
import type { Store } from "./store/index.js";
import { stemTerm } from "./store/stem.js";
import type { StartCardsShown } from "./person-cards-start.js";
import { isKnownSession } from "./types.js";

export { CARDS_SHOW_KEY };
export const CARDS_SHOW_MODES = ["off", "named", "named-and-start"] as const;
export type CardsShow = (typeof CARDS_SHOW_MODES)[number];

/** Every number here, in one place. All CAL. */
export const CARD_LIMITS = {
  FACTS: 3,
  MEMORIES: 3,
  /** Named: bytes a person's lines may take, and people a turn. */
  NAMED_BYTES: 800,
  NAMED_PEOPLE: 2,
  /** At the start: the whole block with its blank line, and people beside the owner. */
  START_BYTES: 1_075,
  /** What the block asks for less by, each try, when the wake can't make that room. */
  START_STEP: 50,
  START_PEOPLE: 5,
  /** A fact longer than this is passed over for the next one, never cut: a cut can drop a "not". */
  FACT_BYTES: 200,
  TITLE_BYTES: 60,
  /** A newer note, by its opening words. */
  NOTE_BYTES: 130,
  /** How near a fact is to the prompt before it counts as fitting it, when they share no word. */
  FIT_COSINE: 0.45,
  /** What each shared word adds to a fact's rank. */
  SHARED_WORD: 0.2,
  /** The share of a fact's words one sentence must hold for the fact to be said there already. */
  SAID_SHARE: 0.8,
  /** Lived days "recent use" looks back: four weeks. */
  RECENT_DAYS: 28,
} as const;

export const CARDS_NAMED_HEADER = "Who you just named, from memory:";
export const CARDS_START_HEADER = "People close by, from memory (background; no need to bring it up):";

/** A turn or a session start that had a card to give: who, what, by id, and whether it fitted. */
export const CARDS_SHOWN_EVENT = "person.cards.shown";

export function cardsShow(store: Pick<Store, "getMeta">): CardsShow {
  try {
    const said = (store.getMeta(CARDS_SHOW_KEY) ?? "").trim();
    return said === "named" || said === "named-and-start" ? said : "off";
  } catch {
    return "off";
  }
}

// ── who ─────────────────────────────────────────────────────────────────────

/** Who a card id means: the owner's own row is the owner's card. */
function cardIdOf(ownerRow: string | null, id: string): string {
  return id === ownerRow ? OWNER_CARD_ID : id;
}

// ── what may be shown ───────────────────────────────────────────────────────

/**
 * MAY THIS MEMORY'S FOLDER BE READ HERE? `readPersonCard` asks it of each fact,
 * its sources and each best memory. A row that won't read is a no.
 */
export function openHere(store: Store, scope: string | undefined, foldersOn: FolderOn | undefined): (id: string) => boolean {
  if (foldersOn === undefined) return () => true;
  return (id) => {
    try {
      const row = store.row(id);
      return row !== undefined && !memoryClosedTo(store, row, foldersOn, scope);
    } catch {
      return false;
    }
  };
}

// ── which facts ─────────────────────────────────────────────────────────────

/** A text's content words, stemmed, without the names in `without`. */
export function contentWords(text: string, without: ReadonlySet<string> = new Set()): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (w.length < 2 || STOPWORDS.has(w)) continue;
    const s = stemTerm(w);
    if (!without.has(s)) out.add(s);
  }
  return out;
}

export function shared(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n += 1;
  return n;
}

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as number;
    const y = b[i] as number;
    dot += x * y;
    aa += x * x;
    bb += y * y;
  }
  return aa === 0 || bb === 0 ? 0 : dot / Math.sqrt(aa * bb);
}

/** The facts, who they are first, then nearest to what was said, each with whether it fits it at all. A tie keeps the card's own order. */
function byFit(store: Store, facts: readonly CardFact[], said: string, names: ReadonlySet<string>): { fact: CardFact; fits: boolean }[] {
  const words = contentWords(said, names);
  const vector = words.size === 0 ? null : store.textVector([...words].join(" "));
  return facts
    .map((fact, i) => {
      const own = contentWords(fact.text, names);
      const n = shared(own, words);
      const v = vector === null || own.size === 0 ? null : store.textVector([...own].join(" "));
      const near = vector === null || v === null ? 0 : cosine(vector, v);
      return { fact, i, fits: n > 0 || near >= CARD_LIMITS.FIT_COSINE, score: near + n * CARD_LIMITS.SHARED_WORD };
    })
    .sort((a, b) => Number(b.fact.who === true) - Number(a.fact.who === true) || b.score - a.score || a.i - b.i);
}

// ── the lines ───────────────────────────────────────────────────────────────

function flat(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

const MONTHS = ["Jan", "Feb", "March", "April", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"];

/** A fact as it is said: whole, closed, with who it is from and when (decision 20): never the card's own verdict. "You" is the owner, as in recall. */
export function factLine(f: CardFact): string {
  const text = flat(f.text).replace(/[.]+$/u, "");
  const by = f.saidBy === "owner" ? "you said" : f.saidBy === "self" ? "I said" : f.saidBy === "inferred" ? "inferred" : "";
  const when = f.date === null || !/^\d{4}-\d{2}/u.test(f.date) ? "" : `${MONTHS[Number(f.date.slice(5, 7)) - 1] ?? ""} ${f.date.slice(0, 4)}`.trim();
  const from = [by, when].filter((x) => x.length > 0).join(", ");
  return from.length > 0 ? `${text} (${from}).` : /[!?…]$/u.test(text) ? text : `${text}.`;
}

/** A newer note: the day, and its opening words. */
export const noteLine = (n: CardNote): string => `${n.date === null ? "" : `${n.date.slice(5)} `}"${clipTitle(flat(n.text), CARD_LIMITS.NOTE_BYTES)}"`;
/**
 * Does a text name somebody whom the owner hid or asked not to hear about? For a card that isn't theirs (`but`). Their
 * names are looked for first: working out how somebody stands reads what was told of late, too much to do for every card.
 */
export function speaksOfOut(store: Store, heard: Heard): (text: string, but?: string) => boolean {
  const people = new Map([...cardPeople(store), ...Object.keys(outOfSight(store))].map((id) => [id, nameWords(store.row(id))]));
  const out = new Map<string, boolean>();
  const isOut = (id: string): boolean => {
    const known = out.get(id) ?? heard.signs(id).out !== null;
    out.set(id, known);
    return known;
  };
  return (text, but) => [...people].some(([id, names]) => id !== but && namesPerson(text, names) && isOut(id));
}

/** How a card names them: an AI is said to be one ("Quill, an AI friend"). */
export const calledOnCard = (name: string, card: Pick<PersonCard, "kind" | "role">): string => (card.kind === "ai" ? `${name}, an AI${card.role === null ? "" : ` ${card.role.replace("-", " ")}`}` : name);
/** What the owner is called on a card. */
export const ownerNamed = (cp: Counterpart): string => cp.ownerDisplayName() ?? "The owner";

/** Short enough to say whole. */
export function usable(f: CardFact): boolean {
  // The note that it is not for the public is not counted: it never costs a fact its place, and is never cut off.
  const t = withoutNote(flat(f.text));
  return t.length > 0 && byteLength(t) <= CARD_LIMITS.FACT_BYTES;
}

// ── what this session was shown ─────────────────────────────────────────────

type ShownVia = "start" | "named";
interface ShownCard {
  readonly via: ShownVia;
  readonly facts: readonly string[];
}

function shownCards(store: Store, session: string): Map<string, ShownCard> {
  const out = new Map<string, ShownCard>();
  for (const r of store.gateRecords(session, CARD_KIND)) {
    try {
      const v = JSON.parse(r.value ?? "") as { via?: unknown; facts?: unknown };
      out.set(r.ref, { via: v.via === "start" ? "start" : "named", facts: Array.isArray(v.facts) ? v.facts.filter((x): x is string => typeof x === "string") : [] });
    } catch {
      // Unread is shown: said too little, never twice.
      out.set(r.ref, { via: "named", facts: [] });
    }
  }
  return out;
}

export interface Picked {
  readonly id: string;
  readonly facts: readonly string[];
  readonly memories: readonly string[];
}

/** The session's record of what a card showed, then the measuring row. False when the record didn't land. */
function record(cp: Counterpart, session: string, via: ShownVia, picked: readonly Picked[], turn: number, bytes: number, room: number, more: Record<string, unknown> = {}): boolean {
  if (cp.observer) return false;
  const day = cp.store.livedDay();
  if (picked.length > 0) {
    try {
      cp.store.setGateRecords(picked.map((p) => ({ sessionId: session, kind: CARD_KIND, ref: p.id, turn, lastDay: day, value: JSON.stringify({ via, facts: p.facts }) })));
    } catch {
      return false;
    }
  }
  try {
    cp.store.appendEvent({
      name: CARDS_SHOWN_EVENT,
      day,
      payload: {
        session,
        via,
        reason: picked.length > 0 ? "shown" : "no-room",
        turn,
        people: picked.map((p) => p.id),
        facts: picked.flatMap((p) => p.facts),
        memories: picked.flatMap((p) => p.memories),
        bytes,
        room,
        ...more,
      },
    });
  } catch {
    /* it still showed, or did not */
  }
  return true;
}

/**
 * A START'S CARDS, once the wake that carries them is delivered: who was shown
 * what, so a prompt that names them doesn't say it again, and what gave way for
 * them. Nothing under observer, or for a session with no name.
 */
export function recordStartCards(cp: Counterpart, session: string, s: StartCardsShown): void {
  if (!isKnownSession(session)) return;
  record(cp, session, "start", s.picked, 0, s.bytes, s.room, { displaced: s.displaced });
}

// ── named ───────────────────────────────────────────────────────────────────

export interface NamedCardsInput {
  readonly text: string;
  readonly session: string;
  /** Bytes nothing else on this turn took. */
  readonly room: number;
  /** The recall turn, for the record. */
  readonly turn: number;
  /** The turn's recall block: a fact or a memory it already has in front of the model isn't said again under it. */
  readonly beside?: string;
  readonly scope?: string;
  readonly foldersOn?: FolderOn;
}

/** Where a person's name first comes in the text, so the first named goes first. */
function firstNamed(text: string, terms: readonly string[]): number {
  const low = text.toLowerCase();
  const at = terms.map((t) => low.indexOf(t.toLowerCase())).filter((i) => i >= 0);
  return at.length === 0 ? Infinity : Math.min(...at);
}

/**
 * THE CARDS OF WHO THIS PROMPT NAMES, or "". Once a session a person; someone the
 * start showed comes back only for a fact they haven't been shown that fits what
 * was said. Never under observer, which can't remember it did. Never throws.
 */
export function namedCards(cp: Counterpart, input: NamedCardsInput): string {
  try {
    if (cp.observer || !isKnownSession(input.session) || cardsShow(cp.store) === "off") return "";
    const said = stripBoilerplate(input.text).text;
    const ownerRow = ownerCoreId(cp.store);
    const people = cp.schemas
      .subjectsIn(said, { typed: true })
      .flatMap((id) => {
        const e = cp.schemas.entity(id);
        // Their name, and not somebody else's or a word that looks like it ("Sam Vance", "will this work").
        return e === undefined || !namesPerson(said, [e.name, ...e.aliases]) ? [] : [{ id: cardIdOf(ownerRow, id), name: e.name.trim(), terms: [e.name, ...e.aliases] }];
      });
    if (people.length === 0) return "";
    const before = shownCards(cp.store, input.session);
    const allow = openHere(cp.store, input.scope, input.foldersOn);
    const names = new Set(people.flatMap((p) => p.terms.flatMap((t) => [...contentWords(t)])));
    people.sort((a, b) => firstNamed(said, a.terms) - firstNamed(said, b.terms) || (a.id < b.id ? -1 : 1));

    const lines: string[] = [];
    const picked: Picked[] = [];
    let had = false;
    const heard = new Heard(cp.store);
    const speaks = speaksOfOut(cp.store, heard);
    for (const p of people) {
      if (picked.length >= CARD_LIMITS.NAMED_PEOPLE) break;
      const was = before.get(p.id);
      if (was?.via === "named") continue;
      // Null: nobody with a card (a project, someone famous), or nothing on it.
      const card = readPersonCard(cp.store, p.id, { allow, heard });
      if (card === null) continue;
      const beside = flat(input.beside ?? "");
      const facts = byFit(cp.store, card.facts.filter((f) => usable(f) && !speaks(f.text, p.id) && was?.facts.includes(f.id) !== true && !beside.includes(flat(f.text))), said, names).filter((x) => was === undefined || x.fits);
      const memories = card.best.filter((m) => !beside.includes(m.id) && !speaks(m.title, p.id));
      const notes = was !== undefined ? [] : card.notes.filter((n) => !speaks(n.text, p.id));
      const top = topLine(card.signs, ownerNamed(cp));
      if (facts.length + (was === undefined ? notes.length + memories.length + (top === null ? 0 : 1) : 0) === 0) continue;
      had = true;
      const head = [...(lines.length === 0 ? [CARDS_NAMED_HEADER] : lines)].join("\n");
      const fit = personLines(calledOnCard(p.name, card), top, facts.map((x) => x.fact), notes, memories, Math.min(CARD_LIMITS.NAMED_BYTES, input.room - byteLength(`${head}\n`)));
      if (fit === null) continue;
      if (lines.length === 0) lines.push(CARDS_NAMED_HEADER);
      lines.push(...fit.lines);
      picked.push({ id: p.id, facts: fit.facts, memories: fit.memories });
    }
    if (!had) return "";
    const block = lines.join("\n");
    return record(cp, input.session, "named", picked, input.turn, byteLength(block), input.room) ? block : "";
  } catch {
    return "";
  }
}

/** One person's lines inside `room`: what to know first, then facts, newer notes, and what memories still fit. Null when nothing does. */
function personLines(name: string, top: string | null, facts: readonly CardFact[], notes: readonly CardNote[], memories: readonly CardMemory[], room: number): { lines: string[]; facts: string[]; memories: string[] } | null {
  const lines: string[] = [];
  const add = <T extends { readonly id: string }>(lead: string, between: string, items: readonly T[], most: number, say: (x: T) => string): string[] => {
    const kept: string[] = [];
    let line = lead;
    for (const x of items) {
      if (kept.length >= most) break;
      const next = `${line}${kept.length === 0 ? " " : between}${say(x)}`;
      if (byteLength([...lines, next].join("\n")) > room) continue;
      line = next;
      kept.push(x.id);
    }
    if (kept.length > 0) lines.push(line);
    return kept;
  };
  // Said first, or nothing is: the facts alone would speak of someone who may have died as living.
  if (top !== null) {
    if (byteLength(`- ${name}: ${top}`) > room) return null;
    lines.push(`- ${name}: ${top}`);
  }
  const begin = (label: string): string => (lines.length === 0 ? `- ${name}${label.length === 0 ? ":" : `. ${label}`}` : ` ${label.length === 0 ? "" : ` ${label}`}`);
  const keptFacts = add(begin(""), " ", facts, CARD_LIMITS.FACTS, factLine);
  const keptNotes = add(begin("Newer:"), " · ", notes, NOTES_PER_PERSON, (n) => `${noteLine(n)} [${n.id}]`);
  const keptMemories = add(begin("Best remembered:"), " · ", memories, CARD_LIMITS.MEMORIES, (m) => `${clipTitle(m.title, CARD_LIMITS.TITLE_BYTES)} [${m.id}]`);
  return lines.length === 0 ? null : { lines, facts: keptFacts, memories: [...keptNotes, ...keptMemories] };
}
