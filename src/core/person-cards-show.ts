/**
 * PERSON CARDS, SHOWN (PEOPLE-2, 2026-12-23; an experiment, off by default).
 * What the night keeps about a person (a few standing facts, and the memories
 * that would come to mind first) put in front of the model at two moments:
 *
 *   - NAMED: the first time a session's prompt names someone. Up to three
 *     facts, the ones closest to what was just said first, then up to three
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
 * NOTHING TOLD IN CONFIDENCE OR WITH A CONDITION. `readPersonCard` leaves those
 * off, by the words of the fact, its sources and anything told since. `readsAsHeld`
 * asks once more here, of the words about to be shown: a second guard, not the first.
 */
import type { Counterpart } from "./counterpart.js";
import type { FolderOn } from "./dream/slices.js";
import { memoryClosedTo } from "./dream/slices.js";
import { intimate, judges, namesKin, namesPerson, rumoured, secondHand, sensitive } from "./card-words.js";
import { soundsConfided, tellingWords } from "./confided.js";
import { CARDS_SHOW_KEY, OWNER_CARD_ID, cardFactOf, cardRecord, confidedSince, confidencesNow, nameWords, ownerCoreId, ownerWords, quietPeople, readPersonCard, speaksOfQuiet } from "./person-card.js";
import type { PersonCard, PersonCardFact as CardFact, PersonCardMemory as CardMemory, QuietPeople } from "./person-card.js";
import { stripBoilerplate } from "./recall/cues.js";
import { STOPWORDS } from "./recall/reference.js";
import { byteLength, clipTitle } from "./recall/render.js";
import { CARD_KIND } from "./recall/session.js";
import { saidByOf } from "./store/index.js";
import type { MemoryRow, Store } from "./store/index.js";
import { stemTerm } from "./store/stem.js";
import { Holds, holding } from "./person-hold.js";
import type { News } from "./person-hold.js";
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
  NAMED_BYTES: 500,
  NAMED_PEOPLE: 2,
  /** What was told of someone since a night read them, whole: bytes for one person (decision 24). */
  NEWS_BYTES: 2_500,
  /** At the start: the whole block with its blank line, and people beside the owner. */
  START_BYTES: 1_075,
  /** What the block asks for less by, each try, when the wake can't make that room. */
  START_STEP: 50,
  START_PEOPLE: 5,
  /** A fact longer than this is passed over for the next one, never cut: a cut can drop a "not". */
  FACT_BYTES: 200,
  TITLE_BYTES: 60,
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
/** The one line for someone told of what can't all be shown, the same whatever it was (decision 24): it gives nothing away. */
export const notCurrent = (name: string): string => `- What I have on ${name} may not be current. Don't rely on it, ask about it or guess why.`;
/** Between a card and all that was told since a night read them, when all of it is shown. */
export const TOLD_SINCE = "  Told since, so what I have above may no longer be so:";
/** The same with no card above it: all that was on it has been corrected, or can't be shown. */
export const TOLD_LATELY = "  Told lately:";
/** Under a card when something told since can't be said, the same whatever it was: as little as `notCurrent` gives away. */
export const MAY_NOT_BE_CURRENT = "  Some of this may not be current. Don't rely on it, ask about it or guess why.";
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

/** Do these words say they were told in confidence, or put a condition on who may hear them? The one list (`confided.ts`), asked of what is about to be shown. */
export function readsAsHeld(text: string): boolean {
  return soundsConfided(text);
}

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

/** The facts, nearest to what was said first, each with whether it fits it at all. A tie keeps the card's own order. */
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
    .sort((a, b) => b.score - a.score || a.i - b.i);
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

/** Short enough to say whole, and nothing in it reads as held. */
export function usable(f: CardFact): boolean {
  const t = flat(f.text);
  return t.length > 0 && byteLength(t) <= CARD_LIMITS.FACT_BYTES && !readsAsHeld(t);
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

/** A card without what it says of somebody else who is held (decision 24): what this has of them may not be so any more. */
function withoutHeld(cp: Counterpart, card: PersonCard, holds: Holds): PersonCard {
  const held = new Map<string, boolean>();
  const speaks = (text: string, from: readonly string[]): boolean =>
    [...new Set([...cp.schemas.subjectsIn(text), ...(namesKin(text) ? from.flatMap((s) => cp.store.subjectsOf(s)) : [])])].some((id) => {
      if (id === card.personId || cardIdOf(ownerCoreId(cp.store), id) === card.personId) return false;
      if (!held.has(id)) held.set(id, cardRecord(cp.store, id).facts.length > 0 && holds.of(id, true).length > 0);
      return held.get(id) === true;
    });
  return { ...card, facts: card.facts.filter((f) => !speaks(f.text, cardFactOf(cp.store.row(f.id))?.sources ?? [])), best: card.best.filter((m) => !speaks(m.title, [])) };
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
      .subjectsIn(said)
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
    let quiet: QuietPeople | undefined;
    const holds = holding(cp.store) ? new Holds(cp.store) : null;
    for (const p of people) {
      if (picked.length >= CARD_LIMITS.NAMED_PEOPLE) break;
      const was = before.get(p.id);
      if (was?.via === "named") continue;
      // Null: nobody with a card (a project, someone famous), or nothing on it may be shown.
      quiet ??= quietPeople(cp.store);
      // Emptied (every fact from a memory corrected today): what was told since is still said, by the same rules.
      const whole = readPersonCard(cp.store, p.id, { allow, quiet, ...(holds === null ? {} : { empty: true as const }) });
      if (whole === null) continue;
      const card = holds === null ? whole : withoutHeld(cp, whole, holds);
      const beside = flat(input.beside ?? "");
      const facts = byFit(cp.store, card.facts.filter((f) => usable(f) && was?.facts.includes(f.id) !== true && !beside.includes(flat(f.text))), said, names).filter((x) => was === undefined || x.fits);
      const memories = card.best.filter((m) => !beside.includes(m.id) && !readsAsHeld(m.title));
      // TOLD OF SINCE (decision 24): the card with it beside it, and a word when some of it can't be said, a confidence too.
      const news = holds === null || card.died || p.id === OWNER_CARD_ID ? [] : holds.toAnswer(p.id);
      if (news.length > 0) {
        had = true;
        const top = [...(lines.length === 0 ? [CARDS_NAMED_HEADER] : lines)].join("\n");
        const fit = newsLines(cp.store, p.id, p.name, card, news, { quiet, allow, beside, room: input.room - byteLength(`${top}\n`), facts: facts.map((x) => x.fact), memories: was === undefined ? memories : [] });
        if (fit === null) continue;
        if (lines.length === 0) lines.push(CARDS_NAMED_HEADER);
        lines.push(...fit.lines);
        picked.push({ id: p.id, facts: fit.facts, memories: fit.memories });
        continue;
      }
      if (was !== undefined && facts.length === 0) continue;
      if (facts.length === 0 && memories.length === 0) continue;
      had = true;
      const head = [...(lines.length === 0 ? [CARDS_NAMED_HEADER] : lines)].join("\n");
      const fit = personLines(card.died ? `${p.name} (has died)` : p.name, facts.map((x) => x.fact), memories, Math.min(CARD_LIMITS.NAMED_BYTES, input.room - byteLength(`${head}\n`)));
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

/**
 * WHOSE WORDS THE NEWS IS, as it is said: nothing for the owner's own, or null when it isn't to be said at all: talk,
 * and illness, trouble or a judgement of them on any word but the owner's or their own. What was only inferred says
 * so, as a fact on the card does: one guess that they like the new kayak kept five facts from being said.
 */
function whoseNews(row: MemoryRow, names: ReadonlySet<string>, owners: Iterable<string>): string | null {
  const by = saidByOf(row.said_by);
  const text = `${row.title ?? ""}\n${row.body}`;
  // "I heard from Marta" is Marta's own word, not talk.
  const from = [...names].filter((n) => n.length > 1).map((n) => n.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|");
  if (rumoured(from.length === 0 ? text : text.replace(new RegExp(`\\bheard (?:back )?from (?:${from})(?![\\p{L}\\p{N}'’])`, "giu"), "spoke to them"))) return null;
  if ((sensitive(text) || judges(text)) && (by !== "owner" || secondHand(text, names, owners))) return null;
  return by === "owner" ? "" : by === "self" ? " (I said)" : by === "inferred" ? " (inferred)" : " (speaker unknown)";
}

/**
 * Someone told of since a night read them. The card as ever (`facts`, `memories`), and under it what was told, which may
 * change it. What can't be said (a confidence, a hint at one, talk, a closed folder, too much) is left out, and one line
 * says the card may not be current, the same whatever the reason. THE LINE ALONE, and no card, when what can't be said
 * may be a loss or a request (`News.grave`), when a night said it changes something or couldn't tell, or when there is
 * nothing else to show. Null when not even the line fits.
 */
function newsLines(store: Store, id: string, name: string, card: PersonCard, news: readonly News[], o: { readonly quiet: QuietPeople; readonly allow: (id: string) => boolean; readonly beside: string; readonly room: number; readonly facts: readonly CardFact[]; readonly memories: readonly CardMemory[] }): { lines: string[]; facts: string[]; memories: string[] } | null {
  const line = notCurrent(name);
  if (byteLength(line) > o.room) return null;
  const alone = { lines: [line], facts: [], memories: [] };
  const held = confidencesNow(store);
  if (held === null || news.some((n) => n.said !== null)) return alone;
  const names = nameWords(store.row(id));
  const owners = ownerWords(store);
  const covered = confidedSince(store, id, Math.min(cardRecord(store, id).checkedAt, ...news.map((n) => (n.row.created_at ?? 0) - 1)));
  /** As it is said, or null when it isn't to be: no hint at a confidence, and as fair as the card it stands under. */
  const asSaid = (n: News): string | null => {
    const { row } = n;
    const text = `${row.title ?? ""}\n${row.body}`;
    if (!n.plain || readsAsHeld(text) || held.givesAway(tellingWords(row.body, names), id) || covered([row], text)) return null;
    if (!o.allow(n.id) || (card.over && intimate(row.body)) || speaksOfQuiet(store, o.quiet, id, row.body, { from: [n.id], at: row.created_at ?? 0, best: false }) !== null) return null;
    const whose = whoseNews(row, names, owners);
    // One recall just said, on this same turn, is pointed at and not said twice.
    return whose === null ? null : `  Told ${row.learned_on ?? "since"}${whose} [${n.id}]: ${o.beside.includes(flat(row.body)) ? "said above" : flat(row.body)}`;
  };
  // The newest first, as much as fits; said oldest first.
  const said: { id: string; line: string }[] = [];
  let left = false;
  const top = `- ${name}:`;
  const above = card.facts.length + card.best.length === 0 ? TOLD_LATELY : TOLD_SINCE;
  const bytesOf = (l: readonly string[]): number => byteLength(l.join("\n")) + 1;
  const spare = o.room - bytesOf([top, above, MAY_NOT_BE_CURRENT]);
  for (const n of [...news].reverse()) {
    const words = asSaid(n);
    if (words !== null && bytesOf([...said.map((x) => x.line), words]) <= Math.min(CARD_LIMITS.NEWS_BYTES + 1, spare)) said.unshift({ id: n.id, line: words });
    // LEFT OUT, and it may be a loss: nothing of the card, as someone living.
    else if (n.grave) return alone;
    else left = true;
  }
  const under = [...(said.length === 0 ? [] : [above, ...said.map((x) => x.line)]), ...(left ? [MAY_NOT_BE_CURRENT] : [])];
  const own = personLines(name, o.facts, o.memories, Math.min(CARD_LIMITS.NAMED_BYTES, o.room - (under.length === 0 ? 0 : bytesOf(under))));
  if (own === null && said.length === 0) return alone;
  return { lines: [...(own?.lines ?? [top]), ...under], facts: own?.facts ?? [], memories: [...(own?.memories ?? []), ...said.map((x) => x.id)] };
}

/** One person's lines inside `room`: facts first, then what memories still fit. Null when nothing does. */
function personLines(name: string, facts: readonly CardFact[], memories: readonly CardMemory[], room: number): { lines: string[]; facts: string[]; memories: string[] } | null {
  let one = `- ${name}:`;
  const keptFacts: string[] = [];
  for (const f of facts) {
    if (keptFacts.length >= CARD_LIMITS.FACTS) break;
    const next = `${one} ${factLine(f)}`;
    if (byteLength(next) > room) continue;
    one = next;
    keptFacts.push(f.id);
  }
  // With no fact the memories share the name's line.
  const lead = keptFacts.length === 0 ? `- ${name}. Best remembered:` : "  Best remembered:";
  const above = keptFacts.length === 0 ? "" : `${one}\n`;
  let two = lead;
  const keptMemories: string[] = [];
  for (const m of memories) {
    if (keptMemories.length >= CARD_LIMITS.MEMORIES) break;
    const next = `${two}${keptMemories.length === 0 ? " " : " · "}${clipTitle(m.title, CARD_LIMITS.TITLE_BYTES)} [${m.id}]`;
    if (byteLength(`${above}${next}`) > room) continue;
    two = next;
    keptMemories.push(m.id);
  }
  if (keptFacts.length === 0 && keptMemories.length === 0) return null;
  return { lines: [...(keptFacts.length === 0 ? [] : [one]), ...(keptMemories.length === 0 ? [] : [two])], facts: keptFacts, memories: keptMemories };
}
