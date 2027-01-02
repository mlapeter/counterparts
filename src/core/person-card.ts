/**
 * A PERSON'S CARD (2026-12-23, an experiment, off by default): a few standing
 * facts about someone and up to three memories that come to mind first, written
 * by the night (`dream/cards.ts`) and read here.
 *
 * A FACT is an ordinary memory: source `dreamed`, `meta.card = {person, run,
 * at}` with the sources' revisions under `at`, `meta.sources` the original
 * memories it was written from. So correcting, fading and deleting one work as
 * they do for any memory. OR IT IS A MEMORY THE COUNTERPART WROTE IN A SESSION
 * (2026-12-29, `dream/cards.ts#sayOnCard`): that row carries no mark, the
 * record's list is what puts it on the card, and it stays an ordinary memory
 * everywhere else. A BEST MEMORY is a link: an id in the person's
 * record, never a copy.
 *
 * THE RECORD is one meta row a person, `person.card.<id>`: ids and times only,
 * no words. No schema change; an older build ignores it.
 *
 * NOTHING IS HELD BACK (2026-12-28). A card is shown as it is, and when a note
 * or the record suggests they have died, that it is over, that the owner asked
 * not to bring them up, or that something was told in confidence, one line at
 * the top says so (`topLine`). The reader decides what is fitting to say. Unsure
 * of a loss, there is no line; a night can say it, or take a wrong one off.
 */
import { HOLD_REACH_DAYS, holdAsk, notPublicOnly, soundsConfided } from "./confided.js";
import { SAME_SAID_SOURCES, unsettledAmong } from "./recall/standing.js";
import { kinWords, mayMean, maySayTurn, namesPerson, tellsOfEnding, unfair, wayOut } from "./card-words.js";
import type { Whom } from "./card-words.js";
import { cardFactOf } from "./store/card-fact.js";
import type { SaidBy, Store } from "./store/index.js";
import type { ContradictionRow, MemoryRow } from "./store/index.js";
import { saidByOf } from "./store/index.js";
import { isDay, localDate } from "./time.js";
import { isTold } from "./told.js";
import { strength } from "./physics/index.js";

export { cardFactOf, isCardFact } from "./store/card-fact.js";

// ── the writing switch ─────────────────────────────────────────────────────

/** Does the night write cards? The store's meta key. `on`, or anything else is off. */
export const CARDS_WRITING_KEY = "dream.cards";
export type CardsWriting = "on" | "off";

export function cardsWriting(store: Pick<Store, "getMeta">): CardsWriting {
  try {
    return store.getMeta(CARDS_WRITING_KEY) === "on" ? "on" : "off";
  } catch {
    return "off";
  }
}

/** Sets it; returns what it was. Off keeps the cards already written, and writes no more. */
export function setCardsWriting(store: Pick<Store, "getMeta" | "setMeta">, value: CardsWriting): CardsWriting {
  const before = cardsWriting(store);
  store.setMeta(CARDS_WRITING_KEY, value);
  return before;
}

// ── what is read ───────────────────────────────────────────────────────────

/** The owner's own card. `ownerCard` says which other ids mean it. */
export const OWNER_CARD_ID = "owner";
/** One person's record: `person.card.<id>`. */
export const PERSON_CARD_PREFIX = "person.card.";
/** The store's own word for the showing switch (`person-cards-show.ts`); anything but the two modes reads as off. */
export const CARDS_SHOW_KEY = "people.cards.show";
/** Memories the night judged confided that the words alone don't show (a JSON list of ids). */
export const HELD_KEY = "person.held";
/**
 * WHAT A FACT FROM A PERSONAL MEMORY ENDS WITH (2026-12-31, `dream/cards.ts#withNote`): the fact's own last
 * sentence, so it is there wherever the fact is read.
 */
export const NOT_PUBLIC_NOTE = "Not for public sharing.";
/** A fact's words without the note, in whatever form it was put: for its length, and for saying it once. */
export function withoutNote(text: string): string {
  return text.replace(/(?:[\s.]*[([]?\bnot for public sharing\b[)\]]?\.?)+\s*$/iu, "").trim();
}
/** Who is kept out of sight, by person id (decision 16): `Out`. */
export const OUT_KEY = "person.out";

export interface PersonCardFact {
  /** The fact's own memory id: it opens, is corrected and is deleted as any memory. */
  readonly id: string;
  readonly text: string;
  /** Who said it, from its sources: `owner`, `self` (the counterpart), `inferred`, or null when they don't say. */
  readonly saidBy: SaidBy | null;
  /** The day the newest source was learned, `YYYY-MM-DD`; null when unknown. */
  readonly date: string | null;
  /** It says who they are: said first, whatever the talk is about. */
  readonly who?: true;
  /** How much it weighs (`factWeight`): the order after the who-they-are fact, heaviest first. */
  readonly weight?: number;
}

export interface PersonCardMemory {
  readonly id: string;
  readonly title: string;
}

/**
 * WHO THEY ARE TO THE OWNER. A closed list, so the record never holds anyone's
 * words. Kept here and not in the card row's `meta.role`: that key says which
 * sort of schema row it is (`entity`, `belief`, `page`), and every reader of
 * cards depends on it.
 */
export const RELATIONS = ["partner", "child", "parent", "sibling", "grandparent", "grandchild", "relative", "former-partner", "friend", "colleague", "neighbour", "client", "professional"] as const;
export type Relation = (typeof RELATIONS)[number];

export interface PersonCard {
  /** `owner`, or the person's card row id. */
  readonly personId: string;
  /** A person, or an AI they deal with. The night's judgement; anyone it isn't sure of has no card. */
  readonly kind: "person" | "ai";
  /** Who they are to the owner, only when someone said so; else null. Always null on the owner's own card. */
  readonly role: Relation | null;
  /** What to know before speaking of them. */
  readonly signs: Signs;
  /** Who they are first, then the heaviest (`factWeight`), the newest of equals; or, read in full, as that night ordered them (`writtenOrder`). */
  readonly facts: readonly PersonCardFact[];
  /** Told of them since a night last read them, newest first, at most `NOTES_PER_PERSON`. */
  readonly notes: readonly PersonCardNote[];
  /** The night's order, at most three. */
  readonly best: readonly PersonCardMemory[];
}
export interface PersonCardNote {
  readonly id: string;
  readonly text: string;
  /** The day it was learned, `YYYY-MM-DD`; null when unknown. */
  readonly date: string | null;
}

/** What may have to be said first (`topLine`). */
export interface Signs {
  /** `hidden`: by command, so there is no card at all. `asked`: the owner said not to bring them up. */
  readonly out: "hidden" | "asked" | null;
  /** They have died, or it is over between them and the owner; `sure` once a night has read it so. */
  readonly ending: { readonly how: "died" | "ended"; readonly sure: boolean; readonly date: string | null } | null;
  /** Something the card shows was told in confidence. */
  readonly confided: boolean;
}

/** The memories something was written from, each with the hash of its words then (or its revision number, as the first days wrote it). */
export type SourcesAt = Readonly<Record<string, string | number>>;

/** An ending, and the memories that tell of it. `no`: a night, or the owner, says they tell of none. `held`: an older build's; read as nothing. */
export interface Ending {
  readonly how: "died" | "ended" | "no" | "held";
  /** A night read it so. Until then it is a guess from the words. */
  readonly sure: boolean;
  readonly at: SourcesAt;
  /** Guessed by `tellsOfEnding`, not by an older build's wider words. */
  readonly plain?: true;
  /** A night was asked about this guess and didn't say. */
  readonly asked?: number;
}

/** What the night keeps for one person. What an older build kept beside it stays in the row, unread. */
export interface CardRecord {
  /** Every fact on the card: the night's, and the ones written in a session (`said`). */
  readonly facts: readonly string[];
  /**
   * Which of `facts` are memories the counterpart wrote on the card in a session. KEPT UNDER ITS OWN KEY IN THE ROW,
   * out of the row's `facts` (`saveRecord`): a build before 2026-12-29 archives whatever it finds in `facts` that
   * is no night-written fact, and that would be an ordinary memory. It keeps a key it doesn't know, unread.
   */
  readonly said?: readonly string[];
  /** The one of `said` that says who they are, when it took the place of the fact that did (`dream/cards.ts#heirOf`). */
  readonly saidWho?: string;
  readonly best: readonly { readonly id: string; readonly since: number }[];
  /** Who the night judged this to be; `no` is nobody with a card (invented, famous, unsure). Null: not judged yet. */
  readonly who: "person" | "ai" | "no" | null;
  /** The relation, and the memories that said it with their revisions: gone when all of them are. */
  readonly role: { readonly is: Relation; readonly at: SourcesAt } | null;
  readonly over: Ending | null;
  /** The memories the cards step has already shown the night in full, so the next night reads others. */
  readonly read: readonly string[];
  /** When a night last looked through what was told, for everyone (epoch ms). */
  readonly checkedAt: number;
  /** When a night was last asked about this person. */
  readonly askedAt?: number;
  /**
   * A FULL READ (2026-12-29, `dream/cards.ts#askCardFull`): when a night last skimmed every memory of theirs and
   * wrote the whole card, how many memories that was, and the order it wrote the facts in, what matters most first.
   * Under its own key because `facts` cannot hold a session fact's place (`said`). An older build keeps all three, unread.
   */
  readonly readAt?: number;
  readonly readOf?: number;
  readonly ordered?: readonly string[];
}

export interface ReadCardOptions {
  /**
   * May this memory be shown here? Asked of each fact, of every source it was
   * written from, of each note and of each best memory: a folder kept to
   * itself, say. One no leaves the item out.
   */
  readonly allow?: (memoryId: string) => boolean;
  /** One reader for several cards. */
  readonly heard?: Heard;
}

type CardStore = Pick<Store, "physicsOf" | "livedDay" | "now" | "memoriesNamingAs" | "getMeta" | "row" | "deniedIds" | "contradictionsOf" | "memoryTextsSince" | "metaWithPrefix" | "list" | "subjectsOf">;

export const BEST_PER_PERSON = 3;
export const NOTES_PER_PERSON = 3;
/** A memory naming more people than this is news of none of them. */
export const NOTE_NAMES_MOST = 3;
const BEST_TITLE_CHARS = 100;

function metaOf(row: Pick<MemoryRow, "meta">): Record<string, unknown> {
  try {
    const m = JSON.parse(row.meta) as unknown;
    return m !== null && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * HOW MUCH A FACT WEIGHS (2026-12-29): the mean strength today of the memories it was written from that still
 * stand, or its own row's when that is more, so a fact that is used rises. The mean, not the strongest: one loud
 * memory that merely mentions the person does not carry a fact. One with no source left to read weighs what its
 * own row does. A card forms from the strength of the memories about the person.
 */
export function factWeight(own: number, sources: readonly number[]): number {
  const read = sources.filter((x) => Number.isFinite(x));
  const mean = read.length === 0 ? 0 : read.reduce((a, b) => a + b, 0) / read.length;
  return Math.max(Number.isFinite(own) ? own : 0, mean, 0);
}

/** A memory's strength on a day; 0 for one that can't be read. */
export function strengthOf(store: Pick<Store, "physicsOf">, id: string, day: number): number {
  try {
    return strength(store.physicsOf(id), day);
  } catch {
    return 0;
  }
}

/** `factWeight` of a fact on a card, read from the store: its sources that are neither removed nor replaced. */
export function weightOf(store: Pick<Store, "row" | "physicsOf">, checks: CardChecks, id: string, day: number): number {
  const sources = (cardFactOf(store.row(id))?.sources ?? []).filter((s) => !checks.gone(s) && !checks.overtaken(s));
  return factWeight(strengthOf(store, id, day), sources.map((s) => strengthOf(store, s, day)));
}

export function cardRecord(store: Pick<Store, "getMeta">, personId: string): CardRecord {
  const none: CardRecord = { who: null, role: null, over: null, facts: [], best: [], read: [], checkedAt: 0 };
  try {
    const raw = store.getMeta(`${PERSON_CARD_PREFIX}${personId}`);
    if (raw === undefined) return none;
    const { readAt, readOf, ordered, ...r } = JSON.parse(raw) as Partial<CardRecord>;
    const role = r.role ?? null;
    const over = r.over ?? null;
    const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    return {
      ...r,
      who: r.who === "person" || r.who === "ai" || r.who === "no" ? r.who : null,
      role: role !== null && (RELATIONS as readonly string[]).includes(role.is) && role.at !== null && typeof role.at === "object" ? role : null,
      over: over !== null && ["died", "ended", "no", "held"].includes(over.how) && over.at !== null && typeof over.at === "object" ? { ...over, sure: over.sure === true } : null,
      read: ids(r.read),
      facts: [...new Set([...ids(r.facts), ...ids(r.said)])],
      said: ids(r.said),
      ...(typeof readAt === "number" ? { readAt, ordered: ids(ordered), ...(typeof readOf === "number" ? { readOf } : {}) } : {}),
      best: Array.isArray(r.best) ? r.best.filter((b): b is { id: string; since: number } => typeof b?.id === "string") : [],
      checkedAt: typeof r.checkedAt === "number" ? r.checkedAt : 0,
    };
  } catch {
    return none;
  }
}
export function saveRecord(store: Pick<Store, "setMeta">, personId: string, r: CardRecord): void {
  const said = (r.said ?? []).filter((x) => r.facts.includes(x));
  const { said: _was, saidWho, ...rest } = r;
  store.setMeta(`${PERSON_CARD_PREFIX}${personId}`, JSON.stringify({ ...rest, facts: r.facts.filter((x) => !said.includes(x)), ...(said.length === 0 ? {} : { said }), ...(saidWho !== undefined && said.includes(saidWho) ? { saidWho } : {}) }));
}

/** Does this fact say who they are? The night's mark on its row, or the record's for one written in a session. */
export function saysWho(r: Pick<CardRecord, "saidWho">, row: Pick<MemoryRow, "id" | "meta"> | undefined): boolean {
  return row !== undefined && (cardFactOf(row)?.who === true || r.saidWho === row.id);
}

/**
 * THE ORDER A CARD SHOWS ITS FACTS IN, once a night has read the person in full (`readAt`): who they are; then what
 * the counterpart wrote on the card in a session since, the newest first (it just judged that worth saying); then
 * the full read's own order; then what a later night added, as added. Null for a card never read in full: by weight.
 */
export function writtenOrder(rec: Pick<CardRecord, "readAt" | "ordered" | "said" | "saidWho" | "facts">): ((a: string, b: string, whoA: boolean, whoB: boolean) => number) | null {
  if (rec.readAt === undefined) return null;
  const ordered = rec.ordered ?? [];
  const said = rec.said ?? [];
  const place = (id: string, who: boolean): number => {
    if (who) return -2;
    const at = ordered.indexOf(id);
    if (at >= 0) return at;
    return said.includes(id) ? -1 : ordered.length + rec.facts.indexOf(id);
  };
  return (a, b, whoA, whoB) => {
    const [x, y] = [place(a, whoA), place(b, whoB)];
    // Two written in a session since: the later one first.
    return x === -1 && y === -1 ? said.indexOf(b) - said.indexOf(a) : x - y;
  };
}

/** The people who have a card, as `readPersonCard` takes them. */
export function cardPeople(store: Pick<Store, "metaWithPrefix">): string[] {
  return [...store.metaWithPrefix(PERSON_CARD_PREFIX).keys()].map((k) => k.slice(PERSON_CARD_PREFIX.length)).sort();
}

/** Ids the night judged confided. */
export function heldIds(store: Pick<Store, "getMeta">): Set<string> {
  try {
    const v = JSON.parse(store.getMeta(HELD_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

// ── out of sight ────────────────────────────────────────────────────────────

/**
 * A PERSON KEPT OUT OF SIGHT, on every card; the memories stay. `asked`: the
 * owner said so in a memory (`card-words.ts#wayOut`), and it holds while that
 * memory stands; `night`: the night read it so; `command`. `shown`: brought back,
 * by command or in the owner's words, so what was asked before no longer counts.
 */
export interface Out {
  readonly by: "asked" | "night" | "command" | "shown";
  /** When it was said. */
  readonly at: number;
  readonly from?: string;
  /** Read by a night: which one, and what stood before it, for its undo. */
  readonly run?: string;
  readonly was?: Out;
  /** Asked for a while: until then. */
  readonly until?: number;
}

export function outOfSight(store: Pick<Store, "getMeta">): Record<string, Out> {
  try {
    const v = JSON.parse(store.getMeta(OUT_KEY) ?? "{}") as unknown;
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Out>) : {};
  } catch {
    return {};
  }
}

export function setOut(store: Pick<Store, "updateMeta">, personId: string, out: Out | null): void {
  store.updateMeta(OUT_KEY, (now) => {
    const { [personId]: _was, ...rest } = outOfSight({ getMeta: () => now });
    return JSON.stringify(out === null ? rest : { ...rest, [personId]: out });
  });
}

/** Does this mark still count? One whose memory was deleted doesn't. */
function stands(store: Pick<Store, "row" | "deniedIds">, o: Out): boolean {
  if (o.from === undefined) return true;
  const row = store.row(o.from);
  return row !== undefined && row.body !== "" && !store.deniedIds().includes(o.from);
}

/** Is this person kept out of sight now? */
export function isOut(store: Pick<Store, "now" | "getMeta" | "row" | "deniedIds">, personId: string, o: Out | undefined = outOfSight(store)[personId]): boolean {
  return o !== undefined && o.by !== "shown" && (o.until === undefined || o.until > store.now()) && stands(store, o);
}

/** What was said in a memory, with what was said just before it in the same conversation. */
export type Said = Told & { readonly before: string | null };
/** Oldest first, each with the one before it. */
export function inOrder<T extends Told>(rows: readonly T[]): (T & { readonly before: string | null })[] {
  const last = new Map<string, string>();
  return [...rows]
    .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || (a.id < b.id ? -1 : 1))
    .map((m) => {
      const before = m.origin_session === null ? null : (last.get(m.origin_session) ?? null);
      if (m.origin_session !== null) last.set(m.origin_session, wordsOf(m));
      return { ...m, before };
    });
}

/** The mark after these, oldest first: each ask and each "you can mention her again", over the mark there was. */
export function outAfter(store: Pick<Store, "row" | "deniedIds">, mark: Out | undefined, told: readonly Said[], whom: (row: MemoryRow | undefined) => Omit<Whom, "before">): Out | undefined {
  let now = mark !== undefined && stands(store, mark) ? mark : undefined;
  for (const m of told) {
    const at = m.created_at ?? 0;
    if (now !== undefined && (at < now.at || (at === now.at && now.from === undefined))) continue;
    const way = wayOut(wordsOf(m), { ...whom(store.row(m.id)), before: m.before });
    if (way === null || (!way.out && (now === undefined || now.by === "shown")) || store.row(m.id)?.said_by === "inferred") continue;
    // A shorter ask never shortens a longer one: "not tonight" after "never again".
    if (way.out && now !== undefined && now.by !== "shown" && (now.until ?? Infinity) > at && (now.until ?? Infinity) >= (way.lasts === null ? Infinity : at + way.lasts)) continue;
    now = { by: way.out ? "asked" : "shown", at, from: m.id, ...(way.lasts === null ? {} : { until: at + way.lasts }) };
  }
  return now;
}

/**
 * WHAT WAS TOLD OF SOMEONE SINCE THE LAST NIGHT that may be a loss, or an ask not to bring them up: by name, as "my
 * son", or as "he" just after them (`card-words.ts`). What came before is in their record and `person.out`
 * (`dream/cards.ts#sweepCards`). One reader over one store: make a new one for each prompt, start or night.
 */
export class Heard {
  readonly checks: CardChecks;
  private readonly store: CardStore;
  private readonly marks: Record<string, Out>;
  private readonly owners: ReadonlySet<string>;
  private from = Infinity;
  private turns: readonly Said[] = [];

  /** `all`: also read everything ever told for someone no night has looked at yet; the night's, since it reads the whole store. */
  private readonly all: boolean;

  constructor(store: CardStore, opts: { readonly all?: boolean } = {}) {
    this.store = store;
    this.all = opts.all === true;
    this.checks = new CardChecks(store);
    this.marks = outOfSight(store);
    this.owners = ownerWords(store);
  }

  private since(at: number): readonly Said[] {
    if (at < this.from) {
      this.from = at;
      this.turns = inOrder(this.store.memoryTextsSince(at).filter(confidenceRow)).filter((m) => maySayTurn(wordsOf(m)) && !this.checks.gone(m.id));
    }
    return this.turns.filter((m) => (this.store.row(m.id)?.updated_at ?? m.created_at ?? 0) > at || (m.created_at ?? 0) > at);
  }

  private partners = 0;
  private kin: Map<string, Set<string>> | null = null;
  /** The family words that are this person's alone, among everyone with a card. */
  private called(id: string): string[] {
    if (this.kin === null) {
      this.kin = new Map();
      for (const p of cardPeople(this.store)) {
        const { role } = cardRecord(this.store, p);
        if (role?.is === "partner") this.partners += 1;
        const names = nameWords(this.store.row(p));
        for (const x of Object.keys(role?.at ?? {})) for (const w of kinWords(wordsOf(this.store.row(x) ?? { title: null, body: "" }), role?.is ?? "", names, this.owners)) this.kin.set(w, (this.kin.get(w) ?? new Set()).add(p));
      }
    }
    return [...this.kin].filter(([, ids]) => ids.size === 1 && ids.has(id)).map(([w]) => w);
  }

  /** Whom a memory may mean without the name: in the owner's own words, and where it can be nobody else. Else the night says. */
  private whom(id: string, row: MemoryRow | undefined, whom: Whom): Whom {
    if (row?.said_by !== "owner" || whom.role == null) return whom;
    const called = this.called(id);
    return { ...whom, called, sole: whom.role === "partner" && this.partners === 1 };
  }

  /** The mark and the ending as they stand now. Neither is written. */
  now(id: string): { readonly mark: Out | undefined; readonly over: Ending | null } {
    const rec = cardRecord(this.store, id);
    const names = nameWords(this.store.row(id));
    if (id === OWNER_CARD_ID || names.size === 0) return { mark: undefined, over: null };
    const whom = { names, role: rec.role?.is ?? null, owners: this.owners };
    const said = (rec.checkedAt === 0 && !this.all ? [] : this.since(rec.checkedAt)).filter((m) => mayMean(wordsOf(m), { ...whom, before: m.before }));
    let over = rec.over?.how === "held" ? null : rec.over;
    // A GUESS FROM AN OLDER BUILD took any word of death near the name: what doesn't say so by today's reading is let go.
    if (over?.sure === false && over.plain !== true) {
      const at = Object.fromEntries(Object.entries(over.at).filter(([x]) => {
        const row = this.store.row(x);
        return row !== undefined && tellsOfEnding(wordsOf(row), this.whom(id, row, whom)) !== null;
      }));
      over = Object.keys(at).length === 0 ? null : { how: over.how, sure: false, plain: true, at };
    }
    // "The session died" is no death, and an AI's note is full of such: of an AI, only a night says it.
    if (rec.who === "ai" && over?.sure === false) over = null;
    for (const m of said) {
      const row = this.store.row(m.id);
      const how = row === undefined || row.archived === 1 || rec.who === "ai" || [over, rec.over].some((o) => o?.at[m.id] === row.content_hash) ? null : tellsOfEnding(wordsOf(row), this.whom(id, row, whom));
      if (row === undefined || how === null || (over?.sure === true && (over.how === "died" || over.how === how))) continue;
      const was = over?.sure === false ? over : null;
      over = { how: was?.how === "died" ? "died" : how, sure: false, plain: true, at: { ...(was?.at ?? {}), [m.id]: row.content_hash } };
    }
    return { mark: outAfter(this.store, this.marks[id], said, (row) => this.whom(id, row, whom)), over };
  }

  /** The same, to say on a card. */
  signs(id: string, allow: (memoryId: string) => boolean = () => true): Omit<Signs, "confided"> {
    const { mark, over } = this.now(id);
    const out = !isOut(this.store, id, mark) ? null : mark?.by === "command" ? "hidden" : "asked";
    if (over === null || over.how === "no" || over.how === "held") return { out, ending: null };
    // Changed or deleted since: what a night read may not be so, and a guess has nothing to stand on.
    const stands = Object.keys(over.at).filter((x) => this.checks.sourcesBlocked([x], over.at) === null);
    if (stands.length === 0 ? !over.sure : !stands.some(allow)) return { out, ending: null };
    return { out, ending: { how: over.how, sure: over.sure && stands.length > 0, date: stands.map((x) => this.store.row(x)?.learned_on ?? "").sort().at(-1) || null } };
  }
}

/** THE ONE LINE AT THE TOP OF A CARD, or null when there is nothing to say first. `owner`: what the owner is called. */
export function topLine(s: Signs, owner: string): string | null {
  const e = s.ending;
  const on = e?.date == null ? "" : ` (${e.date.slice(5)})`;
  const says = [
    e === null ? null : e.how === "died" ? (e.sure ? "Has died." : `May have died${on}: check before speaking of them as living.`) : e.sure ? "You have parted ways." : `You may have parted ways${on}.`,
    s.out === "asked" ? `${owner} asked not to bring them up.` : null,
    s.confided ? "Some of this was told in confidence." : null,
  ].filter((x) => x !== null);
  return says.length === 0 ? null : says.join(" ");
}

/**
 * THE OWNER BRINGS THEM BACK (`unhide`): what was asked before no longer counts, only what is told from now on. Nor does
 * a loss guessed or read, unless the card was hidden by command: then only that is lifted, and the line is there to see.
 */
export function bringBack(store: Store, id: string): void {
  const { over } = new Heard(store).now(id);
  const rec = cardRecord(store, id);
  const was = outOfSight(store)[id];
  setOut(store, id, { by: "shown", at: store.now() });
  const hidden = isOut(store, id, was) && was?.by === "command";
  if (over !== null && !hidden) saveRecord(store, id, { ...rec, over: { how: "no", sure: true, at: over.at } });
}

/** Does a relation still stand? While any one memory that told it does, as it was told. */
export function relationStands(checks: CardChecks, at: SourcesAt, allow?: (id: string) => boolean): boolean {
  return Object.keys(at).some((id) => checks.sourcesBlocked([id], at, allow) === null);
}

const SAME = (p: ContradictionRow): boolean => p.source !== null && SAME_SAID_SOURCES.has(p.source);
export const wordsOf = (r: { readonly title: string | null; readonly body: string }): string => (r.title === null || r.title.length === 0 ? r.body : `${r.title}\n${r.body}`);

/** Archived because it was joined to a near-copy, by a night or by the duplicate check: the same thing, said once. */
const joined = (row: MemoryRow): boolean => row.archived === 1 && ["merged", "dream-merge"].includes(row.archived_reason ?? "");

export const NOT_SURNAMES = new Set("I Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December".split(" "));

/**
 * IS THIS CLEARLY ABOUT THEM? A card called by one name ("Theo") is linked to
 * every Theo. A memory that gives that name a surname the card doesn't have
 * ("Theo Vance's new record") may be about somebody else: left out.
 */
export function clearlyAbout(text: string, name: string, aliases: readonly string[]): boolean {
  if (/\s/u.test(name.trim())) return true;
  const known = new Set(aliases.flatMap((a) => a.toLowerCase().split(/\s+/u)));
  const esc = name.trim().replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${esc}[^\\S\\n]+(\\p{Lu}[\\p{L}'’-]+)`, "gu"))) {
    const next = (m[1] as string).replace(/['’]s$/u, "");
    if (!NOT_SURNAMES.has(next) && !known.has(next.toLowerCase())) return false;
  }
  return true;
}

/**
 * ONE READER OVER ONE STORE, for a card and for the night: the removed and held
 * ids are read once. Make a new one for each read.
 */
export class CardChecks {
  private readonly denied: ReadonlySet<string>;
  private readonly held: ReadonlySet<string>;
  private readonly verdicts = new Map<string, boolean>();
  private readonly secrets = new Map<string, boolean>();

  private readonly store: Pick<Store, "row" | "getMeta" | "deniedIds" | "contradictionsOf">;

  constructor(store: Pick<Store, "row" | "getMeta" | "deniedIds" | "contradictionsOf">) {
    this.store = store;
    this.denied = new Set(store.deniedIds());
    this.held = heldIds(store);
  }

  private pairs(id: string): readonly ContradictionRow[] {
    return (this.store.contradictionsOf([id]).get(id) ?? []).filter((p) => p.state === "settled" && p.how !== "open" && p.via === null);
  }

  /** Removed, or held for removal. */
  gone(id: string): boolean {
    const row = this.store.row(id);
    return row === undefined || row.body === "" || this.denied.has(id);
  }

  /** Told in confidence: its own words, the night's judgement, or a memory it is the newer version of. */
  confided(id: string, read?: { readonly own: boolean; readonly later: number }): boolean {
    const known = this.verdicts.get(id);
    if (known !== undefined) return known;
    // Read already, with no earlier version behind it: its own words are all there is.
    if (read !== undefined && (read.own || read.later === 0)) {
      const own = this.held.has(id) || read.own;
      this.verdicts.set(id, own);
      return own;
    }
    // Every earlier version, however many: a confidence doesn't wear off with updates.
    const seen = new Set([id]);
    let said = false;
    for (const at of seen) {
      const row = this.store.row(at);
      if (this.held.has(at) || (row !== undefined && soundsConfided(wordsOf(row))) || this.verdicts.get(at) === true) {
        said = true;
        break;
      }
      if (row === undefined) continue;
      const updates = metaOf(row)["updates"];
      if (typeof updates === "string") seen.add(updates);
      for (const p of this.pairs(at)) if (p.holds === at && p.over !== null) seen.add(p.over);
    }
    this.verdicts.set(id, said);
    return said;
  }

  /**
   * A SECRET, WHICH NO CARD FACT COMES FROM (2026-12-31): confided, and more than "not for the public". The night's
   * own judgement (`person.held`) is always one, and so is any earlier version that was. What only says it is
   * private or not public (`confided.ts#notPublicOnly`) may be a fact, with its note kept
   * (`dream/cards.ts#NOT_PUBLIC_NOTE`). What can't be told apart is a secret.
   */
  secret(id: string): boolean {
    const known = this.secrets.get(id);
    if (known !== undefined) return known;
    let said = false;
    if (this.confided(id)) {
      const seen = new Set([id]);
      for (const at of seen) {
        const row = this.store.row(at);
        const words = row === undefined ? "" : wordsOf(row);
        if (this.held.has(at) || (soundsConfided(words) && !notPublicOnly(words))) {
          said = true;
          break;
        }
        if (row === undefined) continue;
        const updates = metaOf(row)["updates"];
        if (typeof updates === "string") seen.add(updates);
        for (const p of this.pairs(at)) if (p.holds === at && p.over !== null) seen.add(p.over);
      }
    }
    this.secrets.set(id, said);
    return said;
  }

  /** Personal, not secret: it may be on a card, and the card says it is not for the public. */
  notPublic(id: string): boolean {
    return this.confided(id) && !this.secret(id);
  }

  /**
   * Has something newer replaced or corrected this memory, or is it in doubt?
   * A fold, a merge or a retelling over it says the same thing again and is
   * not a change — unless the merged one was itself changed since. Faded is
   * not changed: the fact outlives the day it came from.
   */
  overtaken(id: string, seen: Set<string> = new Set()): boolean {
    if (seen.has(id) || seen.size > 12) return false;
    seen.add(id);
    const row = this.store.row(id);
    if (row === undefined) return true;
    // Joined into a copy that was deleted since: these words were deleted with it.
    if (row.superseded_by !== null && joined(row) && this.gone(row.superseded_by)) return true;
    if (row.superseded_by !== null && !(joined(row) && !this.overtaken(row.superseded_by, seen))) return true;
    if (row.archived === 1 && row.archived_reason !== "pruned" && !joined(row)) return true;
    if (unsettledAmong(this.store, [id]).has(id)) return true;
    for (const p of this.pairs(id)) {
      if (p.over !== id || p.holds === null) continue;
      if (!SAME(p)) return true;
      if (p.source !== "fold" && this.overtaken(p.holds, seen)) return true;
    }
    return false;
  }

  /** Why a card fact may not be shown, or null when it may. Asked only of what a card's record lists as a fact. */
  factBlocked(id: string, allow: (id: string) => boolean = () => true): string | null {
    const row = this.store.row(id);
    if (row === undefined || this.gone(id)) return "gone";
    if (row.archived === 1) return "archived";
    const card = cardFactOf(row);
    // WRITTEN ON THE CARD IN A SESSION (`dream/cards.ts#sayOnCard`): a memory of its own, with no sources to stand on.
    if (card === null && ownFact(row)) return this.overtaken(id) ? "corrected" : allow(id) ? null : "not-allowed";
    if (card === null || card.sources.length === 0) return "not-a-card-fact";
    if (this.overtaken(id)) return "corrected";
    if (!allow(id)) return "not-allowed";
    return this.sourcesBlocked(card.sources, card.at, allow);
  }

  /** Why something written from these memories may not be shown, or null when they all still stand as they were read. */
  sourcesBlocked(sources: readonly string[], at: SourcesAt, allow: (id: string) => boolean = () => true): string | null {
    for (const s of sources) {
      if (this.gone(s)) return "source-deleted";
      // The words, not the revision: closing a thread or joining a copy changes no words.
      const row = this.store.row(s);
      const then = at[s];
      if (this.overtaken(s) || row === undefined || (typeof then === "number" ? row.revision !== then : row.content_hash !== then)) return "source-corrected";
      if (!allow(s)) return "not-allowed";
    }
    return null;
  }

  /** Why a memory may not be a best memory, or null when it may. */
  bestBlocked(id: string, allow: (id: string) => boolean = () => true): string | null {
    const row = this.store.row(id);
    if (row === undefined || this.gone(id)) return "gone";
    if (row.type !== "memory" || row.archived === 1) return "archived";
    if (this.overtaken(id)) return "corrected";
    return allow(id) ? null : "not-allowed";
  }
}

/**
 * COULD THIS ROW BE A FACT THE COUNTERPART WROTE ON A CARD ITSELF? A memory it or the owner told, never the night's
 * own words, a starter memory or a journal. Whether it IS one is its card's record's to say (`CardRecord.facts`).
 */
export function ownFact(row: Pick<MemoryRow, "type" | "source" | "origin_ref" | "meta" | "body">): boolean {
  return row.type === "memory" && row.body !== "" && cardFactOf(row) === null && confidenceRow(row) && row.source !== "episode" && row.source !== "told";
}

/** One telling, as `Requests` reads it. */
export interface Told {
  readonly id: string;
  readonly title: string | null;
  readonly body: string;
  readonly created_at: number | null;
  readonly origin_session: string | null;
  readonly origin_scope: string | null;
  readonly learned_on: string | null;
}

/**
 * THE REQUESTS THAT SAY ONLY "THAT" ("don't repeat what I told you yesterday",
 * `confided.ts#holdAsk`; PEOPLE-2, decision 13), and which memories each may
 * mean: the ones learned on the day it points to; with no day in it, in its own
 * session or the one before (the last days of each). Only what was told before it. A doubt, never a verdict.
 */
export class Requests {
  readonly all: { readonly id: string; readonly at: number; readonly told: number; readonly covers: (row: MemoryRow, person: string) => boolean }[] = [];
  private readonly store: Pick<Store, "sessionBefore" | "subjectsOf">;
  private readonly owners: ReadonlySet<string>;
  private readonly zone: string;

  constructor(store: Pick<Store, "sessionBefore" | "subjectsOf" | "zone">, owners: ReadonlySet<string> = new Set()) {
    this.store = store;
    this.zone = store.zone();
    this.owners = owners;
  }

  /** `at`: when it counts from, against a card's last look. True when it is one, by its words. */
  add(m: Told, at: number, confided?: boolean): boolean {
    const zone = this.zone;
    const told = m.created_at ?? 0;
    const said = m.learned_on !== null && isDay(m.learned_on) ? m.learned_on : localDate(told, zone);
    const ask = holdAsk(wordsOf(m), { day: said, zone }, this.owners, confided);
    if (ask === null) return false;
    const days = ask.days;
    // Which sessions, and from when in each: one that runs for weeks isn't all of it.
    let sessions: Map<string, number> | null = null;
    // "About Pell": Pell's card, and what else was told of Pell. "About her", with nobody known: anyone's.
    const of = ask.about === null ? null : new Set(this.store.subjectsOf(m.id));
    const whose = of === null || (of.size === 0 && ask.about === "them") ? null : of;
    this.all.push({
      id: m.id,
      at,
      told,
      covers: (row, person) => {
        const learned = row.created_at ?? 0;
        if (row.id === m.id || learned > told) return false;
        if (whose !== null && !whose.has(person) && !this.store.subjectsOf(row.id).some((x) => whose.has(x))) return false;
        if (days !== null) {
          const on = row.learned_on !== null && isDay(row.learned_on) ? row.learned_on : localDate(learned, zone);
          return on >= days.from && on <= days.to;
        }
        if (sessions === null) {
          const from = (last: number): number => last - HOLD_REACH_DAYS * 86_400_000;
          sessions = new Map(m.origin_session === null ? [] : [[m.origin_session, from(told)]]);
          // The one before, wherever it was, and the one before in the same folder.
          for (const b of [this.store.sessionBefore(told, m.origin_session), m.origin_scope === null ? null : this.store.sessionBefore(told, m.origin_session, m.origin_scope)]) if (b !== null) sessions.set(b.session, from(b.at));
        }
        return learned >= (sessions.get(row.origin_session ?? "") ?? Infinity);
      },
    });
    return true;
  }

  /** The requests told after `since` that may mean any of these, on this person's card. */
  covering(rows: readonly (MemoryRow | undefined)[], person: string, since: number): string[] {
    return this.all.filter((q) => q.at > since && rows.some((r) => r !== undefined && q.covers(r, person))).map((q) => q.id);
  }
}

/** A best memory's title, or its opening words. */
export function cardTitle(row: Pick<MemoryRow, "title" | "body">): string {
  const line = (row.title ?? "").trim() || (row.body.split("\n").find((l) => l.trim().length > 0) ?? "");
  const flat = line.replace(/\s+/gu, " ").trim();
  return flat.length > BEST_TITLE_CHARS ? `${flat.slice(0, BEST_TITLE_CHARS - 1)}…` : flat;
}

/** The ids that mean the owner's card: the identity core's row. Null when the store has none. */
export function ownerCoreId(store: Pick<Store, "list" | "row">): string | null {
  for (const id of store.list({ type: "schema", kind: "self", archived: false })) {
    const row = store.row(id);
    if (row !== undefined && metaOf(row)["role"] === "entity") return id;
  }
  return null;
}

/**
 * A PERSON'S CARD, ready to show: no fact that was corrected or deleted, or
 * whose sources were. `personId` is the person's card row id, or
 * `OWNER_CARD_ID`. Null when there is nothing to show, or `hide` put it away.
 * Writes nothing, and credits no memory. Never throws: a store that won't
 * answer has no card.
 */
export function readPersonCard(store: CardStore, personId: string, opts: ReadCardOptions = {}): PersonCard | null {
  try {
    const rec = cardRecord(store, personId);
    const owner = personId === OWNER_CARD_ID;
    if (!owner && rec.who !== "person" && rec.who !== "ai") return null;
    const heard = opts.heard ?? new Heard(store);
    const { checks } = heard;
    // The person's own card retired or deleted: nothing is said under it.
    if (!owner && (checks.gone(personId) || store.row(personId)?.archived === 1)) return null;
    const allow = opts.allow ?? ((): boolean => true);
    const signs = heard.signs(personId, allow);
    if (signs.out === "hidden") return null;
    let confided = false;
    const day = store.livedDay();
    const facts: PersonCardFact[] = [];
    for (const id of rec.facts) {
      const row = store.row(id);
      if (row === undefined || checks.factBlocked(id, allow) !== null || unfair(row.body, row.said_by) !== null) continue;
      // A fact that is only not for the public says so in its own words: the line at the top is for a confidence.
      confided ||= [id, ...(cardFactOf(row)?.sources ?? [])].some((x) => checks.secret(x));
      facts.push({ id, text: row.body, saidBy: saidByOf(row.said_by), date: row.learned_on ?? null, ...(saysWho(rec, row) ? { who: true as const } : {}), weight: weightOf(store, checks, id, day) });
    }
    // Who they are comes first, then what weighs most; the newest of equals. Read in full: as that night wrote it.
    const written = writtenOrder(rec);
    if (written !== null) facts.sort((a, b) => written(a.id, b.id, a.who === true, b.who === true));
    else facts.sort((a, b) => Number(b.who === true) - Number(a.who === true) || (b.weight ?? 0) - (a.weight ?? 0) || (a.date === b.date ? 0 : (a.date ?? "") < (b.date ?? "") ? 1 : -1));
    const notes: PersonCardNote[] = [];
    const since = rec.askedAt ?? rec.checkedAt;
    const told = (owner ? [] : store.memoriesNamingAs(personId))
      .filter((x) => x.at > since && x.archived === 0)
      .sort((a, b) => b.at - a.at)
      .map((m) => store.row(m.id))
      .filter((row): row is MemoryRow => row !== undefined && (row.created_at ?? 0) > since && !rec.read.includes(row.id) && !rec.facts.includes(row.id) && confidenceRow(row) && row.source !== "episode" && !isTold(row) && cardFactOf(row) === null);
    // One whose title names them is about them; the rest may only mention them.
    const names = nameWords(store.row(personId));
    const titled = new Set(told.filter((row) => row.title !== null && namesPerson(row.title, names)));
    for (const row of [...titled, ...told.filter((x) => !titled.has(x))]) {
      if (notes.length >= NOTES_PER_PERSON) break;
      if (checks.bestBlocked(row.id, allow) !== null || crowd(store, row.id)) continue;
      // "I don't want you to mention Pell" keeps nothing secret: that is the line above.
      confided ||= checks.confided(row.id) && wayOut(wordsOf(row), { names, owners: ownerWords(store) })?.out !== true;
      notes.push({ id: row.id, text: row.body, date: row.learned_on ?? null });
    }
    const place = new Map(told.map((row, i) => [row.id, i]));
    notes.sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0));
    const best: PersonCardMemory[] = [];
    for (const b of rec.best) {
      if (best.length >= BEST_PER_PERSON) break;
      if (checks.bestBlocked(b.id, allow) !== null || notes.some((n) => n.id === b.id)) continue;
      const row = store.row(b.id) as MemoryRow;
      const title = cardTitle(row);
      if (title.length === 0 || unfair(title, row.said_by) !== null) continue;
      confided ||= checks.confided(b.id);
      best.push({ id: b.id, title });
    }
    if (facts.length + notes.length + best.length === 0) return null;
    const role = !owner && rec.role !== null && relationStands(checks, rec.role.at, allow) ? rec.role.is : null;
    return { personId, kind: rec.who === "ai" ? "ai" : "person", role, signs: { ...signs, confided }, facts, notes, best };
  } catch {
    return null;
  }
}

/** Is this a card fact its own card would not show? What opening one by its id asks. False for any other memory. */
export function cardFactHidden(store: CardStore, id: string, allow?: (memoryId: string) => boolean): boolean {
  const fact = cardFactOf(store.row(id));
  if (fact === null) return false;
  const card = readPersonCard(store, fact.person, allow === undefined ? {} : { allow });
  return card === null || !card.facts.some((f) => f.id === id);
}

/** May a confidence be read off this row? The counterpart's own dreams and reflections only say again what an original holds. */
export function confidenceRow(row: { readonly source: string | null; readonly origin_ref: string | null }): boolean {
  const ref = row.origin_ref ?? "";
  return row.source !== "dreamed" && row.source !== "reflection" && !ref.startsWith("dream:") && !ref.startsWith("reflection:");
}

/** The cards a confided memory may be about: those it names, and always the owner's ("I'm leaving, don't tell X" names only X). */
export function aboutWhom(store: Pick<Store, "subjectsOf">, id: string): Set<string> {
  return new Set([...store.subjectsOf(id), OWNER_CARD_ID]);
}

/** The owner's names in lower-case words: who asks, never what about. */
export function ownerWords(store: Pick<Store, "list" | "row">): Set<string> {
  const core = ownerCoreId(store);
  return core === null ? new Set() : nameWords(store.row(core));
}

/** The words of a person's name and other names, lower case: they say who, not what. */
/** A person's row, or one born of a mention that nobody has yet said is a place or a thing. */
export const maybePerson = (row: Pick<MemoryRow, "kind" | "subject_kind"> | undefined): boolean =>
  row !== undefined && (row.subject_kind === "person" || (row.subject_kind === null && (row.kind === "person" || row.kind === "entity")));

/** Does it name a crowd? The owner, whose row is no person's, isn't counted. */
function crowd(store: Pick<Store, "subjectsOf" | "row">, id: string): boolean {
  return store.subjectsOf(id).filter((x) => maybePerson(store.row(x))).length > NOTE_NAMES_MOST;
}

export function nameWords(row: Pick<MemoryRow, "title" | "body" | "meta"> | undefined): Set<string> {
  if (row === undefined) return new Set();
  const meta = metaOf(row);
  const names = [meta["name"], ...(Array.isArray(meta["aliases"]) ? meta["aliases"] : [])].filter((x): x is string => typeof x === "string");
  return new Set(names.flatMap((n) => n.toLowerCase().split(/[^\p{L}\p{N}']+/u)).filter((w) => w.length > 0));
}
