/**
 * A PERSON'S CARD (2026-12-23, an experiment, off by default): a few standing
 * facts about someone and up to three memories that come to mind first, written
 * by the night (`dream/cards.ts`) and read here.
 *
 * A FACT is an ordinary memory: source `dreamed`, `meta.card = {person, run,
 * at}` with the sources' revisions under `at`, `meta.sources` the original
 * memories it was written from. So correcting, fading and deleting one work as
 * they do for any memory. A BEST MEMORY is a link: an id in the person's
 * record, never a copy.
 *
 * THE RECORD is one meta row a person, `person.card.<id>`: ids and times only,
 * no words. No schema change; an older build ignores it.
 *
 * EVERYTHING IS CHECKED WHEN IT IS READ, so nothing has to be marked when a
 * memory is corrected, deleted or confided: the card is right on the next read.
 */
import { CONFIDED_RULES, Confidences, HOLD_REACH_DAYS, holdAsk, soundsConfided, tellingWords } from "./confided.js";
import { SAME_SAID_SOURCES, unsettledAmong } from "./recall/standing.js";
import { heardFrom, intimate, looksLikeLoss, mayMean, mayMeanIn, maySayOf, maySayTurn, namesKin, namesPerson, namesStranger, saysHe, pastTense, sensitive, unfair, wayOut, unsureWhose } from "./card-words.js";
import type { Whom } from "./card-words.js";
import { cardFactOf } from "./store/card-fact.js";
import type { SaidBy, Store } from "./store/index.js";
import type { ContradictionRow, MemoryRow } from "./store/index.js";
import { saidByOf } from "./store/index.js";
import { isDay, localDate } from "./time.js";
import { SHARED_SESSIONS } from "./types.js";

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
/** Things said lately that the night read as "don't repeat that", in words of no list (a JSON list of ids). */
export const ASKED_KEY = "person.asked";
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
  /** They have died: every fact here is about then. */
  readonly died: boolean;
  /** It is over between them and the owner (or they have died): never among the people close by. */
  readonly over: boolean;
  /** Newest first. */
  readonly facts: readonly PersonCardFact[];
  /** The night's order, at most three. */
  readonly best: readonly PersonCardMemory[];
}

/** The memories something was written from, each with the hash of its words then (or its revision number, as the first days wrote it). */
export type SourcesAt = Readonly<Record<string, string | number>>;

/** `since`: when a night read it so. `known`: one has, once, or what told it changed or went before any could; only a memory brings the person back (decision 21). */
export interface Ending {
  /** `held`: what looked like a loss was erased before any night read it. No word of it is kept; the card waits for something newer than `heldAt`. Or, with `at` and not `gone`, only a guess (`heldByGuess`): said of nobody by name, or in a note that names others too. */
  readonly how: "died" | "ended" | "no" | "held";
  readonly heldAt?: number;
  readonly sure: boolean;
  readonly at: SourcesAt;
  readonly since?: number;
  readonly known?: true;
  /** What looked like a loss and a night read as none, while something else still holds them. */
  readonly cleared?: SourcesAt;
  /** Something that told of a loss was erased or deleted before any night read it. While this stands no line of memory can be found harmless and free them: only something newer, or the owner. */
  readonly gone?: true;
  /** What a night named as its reason to bring them back, against a death told in plain words: a night on another of the owner's days has to say the same. */
  /** The parting a night had read, while a death told since waits for one: found not to be theirs, it stands again. */
  readonly earlier?: { readonly at: SourcesAt; readonly since: number };
  readonly doubted?: Readonly<Record<string, { readonly hash: string; readonly run: string; readonly day: string; readonly says: string }>>;
  /** When a night was last asked about it and couldn't settle it, and how many have been. */
  readonly asked?: number;
  readonly asks?: number;
}

/** What the night keeps for one person. */
export interface CardRecord {
  readonly facts: readonly string[];
  readonly best: readonly { readonly id: string; readonly since: number }[];
  /** Who the night judged this to be; `no` is nobody with a card (invented, famous, unsure). Null: not judged yet. */
  readonly who: "person" | "ai" | "no" | null;
  /** The relation, and the memories that said it with their revisions: gone when all of them are. */
  readonly role: { readonly is: Relation; readonly at: SourcesAt } | null;
  /**
   * An ending (decision 17), and the memories that tell of it. `died`; `ended`:
   * a break-up, a divorce, an estrangement; `no`: a night read them and nothing
   * had ended. Until a night has looked (`sure` false) the card shows nothing.
   */
  readonly over: Ending | null;
  /**
   * Facts and best memories a later confidence may cover (`confided.ts#mayCover`):
   * not shown until a night has looked, and taken off then unless it says they may stay.
   */
  readonly doubt: readonly string[];
  /** For each of those, the confidences and requests that may cover it, by id: what the night has to see before it may keep it. */
  readonly why: Readonly<Record<string, readonly string[]>>;
  /** The memories the cards step has already shown the night in full, so the next night reads others. */
  readonly read: readonly string[];
  /** When every memory was last looked through for a confidence that covers this card (epoch ms). */
  readonly checkedAt: number;
}

export interface ReadCardOptions {
  /**
   * May this memory be shown here? Asked of each fact, of every source it was
   * written from, and of each best memory: a folder kept to itself, say. One
   * no leaves the item out.
   */
  readonly allow?: (memoryId: string) => boolean;
  /** Who isn't to be spoken of, when the caller reads several cards: `quietPeople`, read once. */
  readonly quiet?: QuietPeople;
}

type CardStore = Pick<Store, "now" | "memoriesNaming" | "getMeta" | "row" | "deniedIds" | "contradictionsOf" | "memoryTextsSince" | "subjectsOf" | "metaWithPrefix" | "sessionBefore" | "zone" | "list">;

export const BEST_PER_PERSON = 3;
const BEST_TITLE_CHARS = 100;

function metaOf(row: Pick<MemoryRow, "meta">): Record<string, unknown> {
  try {
    const m = JSON.parse(row.meta) as unknown;
    return m !== null && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function cardRecord(store: Pick<Store, "getMeta">, personId: string): CardRecord {
  const none: CardRecord = { who: null, role: null, over: null, facts: [], best: [], doubt: [], why: {}, read: [], checkedAt: 0 };
  try {
    const raw = store.getMeta(`${PERSON_CARD_PREFIX}${personId}`);
    if (raw === undefined) return none;
    const r = JSON.parse(raw) as Partial<CardRecord>;
    const role = r.role ?? null;
    const over = r.over ?? null;
    return {
      who: r.who === "person" || r.who === "ai" || r.who === "no" ? r.who : null,
      role: role !== null && (RELATIONS as readonly string[]).includes(role.is) && role.at !== null && typeof role.at === "object" ? role : null,
      over: over !== null && ["died", "ended", "no", "held"].includes(over.how) && over.at !== null && typeof over.at === "object" ? { how: over.how, sure: over.sure === true, at: over.at, ...(typeof over.since === "number" ? { since: over.since } : {}), ...(over.known === true ? { known: true as const } : {}), ...(typeof over.heldAt === "number" ? { heldAt: over.heldAt } : {}), ...(over.cleared !== null && typeof over.cleared === "object" ? { cleared: over.cleared } : {}), ...(over.gone === true ? { gone: true as const } : {}), ...(over.doubted !== null && typeof over.doubted === "object" ? { doubted: over.doubted } : {}), ...(over.earlier !== null && typeof over.earlier === "object" && over.earlier.at !== null && typeof over.earlier.at === "object" ? { earlier: { at: over.earlier.at, since: typeof over.earlier.since === "number" ? over.earlier.since : 0 } } : {}), ...(typeof over.asked === "number" ? { asked: over.asked } : {}), ...(typeof over.asks === "number" ? { asks: over.asks } : {}) } : null,
      doubt: Array.isArray(r.doubt) ? r.doubt.filter((x): x is string => typeof x === "string") : [],
      why: r.why !== null && typeof r.why === "object" ? r.why : {},
      read: Array.isArray(r.read) ? r.read.filter((x): x is string => typeof x === "string") : [],
      facts: Array.isArray(r.facts) ? r.facts.filter((x): x is string => typeof x === "string") : [],
      best: Array.isArray(r.best) ? r.best.filter((b): b is { id: string; since: number } => typeof b?.id === "string") : [],
      checkedAt: typeof r.checkedAt === "number" ? r.checkedAt : 0,
    };
  } catch {
    return none;
  }
}

/** The people who have a card, as `readPersonCard` takes them. */
export function cardPeople(store: Pick<Store, "metaWithPrefix">): string[] {
  return [...store.metaWithPrefix(PERSON_CARD_PREFIX).keys()].map((k) => k.slice(PERSON_CARD_PREFIX.length)).sort();
}

/** Ids the night judged confided; with `ASKED_KEY`, ids it read as a request to hold something. */
export function heldIds(store: Pick<Store, "getMeta">, key: typeof HELD_KEY | typeof ASKED_KEY = HELD_KEY): Set<string> {
  try {
    const v = JSON.parse(store.getMeta(key) ?? "[]") as unknown;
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

export function setOut(store: Pick<Store, "updateMeta">, personId: string, out: Out): void {
  store.updateMeta(OUT_KEY, (now) => JSON.stringify({ ...outOfSight({ getMeta: () => now }), [personId]: out }));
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

/** Longer than this, coming back unasked would be abrupt; "tonight" and "this week" aren't. */
const A_WHILE_MS = 8 * 86_400_000;
/** Asked for a while, the while is over, and the owner hasn't spoken of them since. */
function notYet(store: Pick<Store, "row" | "deniedIds" | "memoriesNaming">, personId: string, o: Out): boolean {
  const { until } = o;
  if (o.by === "shown" || until === undefined || until - o.at < A_WHILE_MS || !stands(store, o)) return false;
  return !store.memoriesNaming(personId).some((id) => {
    const row = store.row(id);
    return row !== undefined && (row.created_at ?? 0) > until && row.said_by !== "inferred" && row.source !== "dreamed";
  });
}

/**
 * What was said in a memory that names nobody. `before`: the names of those the store linked it to, for its "he".
 * `guess`: linked to nobody, or saying "he" beside a name, the people last named before it, who it may be about. A guess only holds, till a night has
 * said (`mayGuess`): nothing is written of a death or a request on a card for having been named last.
 */
export type Said = Told & { readonly before: string | null; readonly guess: readonly string[] };
/** How long after a note its people may still be who "he" is: in one chat, or under the label many share, in one folder. */
const HE_MS = 2 * 3_600_000;
/** Oldest first, each with whom it may mean. One that names somebody means them; where it says "he" too, it may also mean whoever was named before. */
export function inOrder<T extends Told>(store: Pick<Store, "list" | "row" | "subjectsOf" | "getMeta">, rows: readonly T[]): (T & Pick<Said, "before" | "guess"> & { readonly turn: boolean })[] {
  let people: { readonly id: string; readonly names: ReadonlySet<string> }[] | null = null;
  let own: string | null = null;
  const everyone = (): NonNullable<typeof people> => {
    if (people === null) {
      own = ownerCoreId(store);
      people = store.list({ type: "schema", kind: "person", archived: false }).filter((id) => id !== own).map((id) => ({ id, names: nameWords(store.row(id)) }));
    }
    return people;
  };
  const named = (text: string): string[] => {
    const low = text.toLowerCase();
    return everyone().filter((p) => [...p.names].some((n) => n.length > 2 && low.includes(n)) && namesPerson(text, p.names)).map((p) => p.id);
  };
  // Each is asked for again by every "he" after it.
  const whose = new Map<string, readonly string[]>();
  const whoIn = (m: T): readonly string[] => {
    const known = whose.get(m.id) ?? [...new Set([...named(wordsOf(m)), ...linked(m)])];
    whose.set(m.id, known);
    return known;
  };
  const linked = (m: T): string[] => store.subjectsOf(m.id).filter((id) => id !== own);
  const sorted = [...rows].sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || (a.id < b.id ? -1 : 1));
  const chat = (m: T): string | null => (m.origin_session === null ? null : SHARED_SESSIONS.includes(m.origin_session) ? `${m.origin_session} ${m.origin_scope ?? ""}` : m.origin_session);
  const looked = lastLookAt(store);
  // The people last named: in this chat within the window, or else in this folder since the last night.
  const guess = (at: number): readonly string[] => {
    const m = sorted[at] as T;
    const now = m.created_at ?? 0;
    const since = looked !== null && looked < now ? looked : now - 86_400_000;
    let folder: readonly string[] = [];
    for (let k = at - 1; k >= 0; k -= 1) {
      const b = sorted[k] as T;
      const then = b.created_at ?? 0;
      const near = now - then <= HE_MS;
      if (!near && (folder.length > 0 || then <= since)) break;
      const here = near && chat(m) !== null && chat(b) === chat(m);
      if (!here && (folder.length > 0 || then <= since || b.origin_scope !== m.origin_scope)) continue;
      const who = whoIn(b);
      if (who.length === 0) continue;
      if (here) return who;
      folder = who;
    }
    return folder;
  };
  return sorted.map((m, at) => {
    const text = wordsOf(m);
    if (!maySayTurn(text)) return { ...m, turn: false, before: null, guess: [] };
    const by = named(text);
    const of = linked(m);
    // "Odalind told me he passed away": he may be Odalind, or whoever was spoken of before. Both wait for a night.
    if (by.length + of.length > 0) return { ...m, turn: true, before: by.length > 0 ? null : of.map((id) => [...nameWords(store.row(id))].join(" ")).join(". "), guess: saysHe(text) ? guess(at).filter((id) => !by.includes(id) && !of.includes(id)) : [] };
    return { ...m, turn: true, before: null, guess: namesStranger(text) && !saysHe(text) ? [] : guess(at) };
  });
}
/** Held only by a guess: not a loss a night has read, nor one whose words were erased. */
export const heldByGuess = (over: Ending | null): boolean => over?.sure === false && over.how === "held" && over.gone !== true && over.known !== true;
/** Said of nobody by name, and last named was this person: does it hold them, and what for? Not once it is answered for as it reads now. */
export function mayGuess(rec: Pick<CardRecord, "over">, m: Said, id: string, whom: Omit<Whom, "before">, hash: string): "loss" | "ask" | null {
  if (!m.guess.includes(id) || rec.over?.cleared?.[m.id] === hash || rec.over?.at[m.id] === hash || (rec.over?.sure === true && rec.over.how !== "no")) return null;
  const [name] = whom.names;
  return name === undefined ? null : maySayOf(wordsOf(m), `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`, whom);
}
/** Of what holds them by a guess, what asked only for a while that is over ("not tonight"): it holds nobody any more, whoever it was of. */
export function guessOver(store: Pick<Store, "row" | "now">, over: Ending | null, whom: Omit<Whom, "before">): string[] {
  const [name] = whom.names;
  if (over === null || name === undefined || !heldByGuess(over)) return [];
  const as = `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
  return Object.keys(over.at).filter((x) => {
    const row = store.row(x);
    if (row === undefined || maySayOf(wordsOf(row), as, whom) !== "ask") return false;
    const lasts = (wayOut(wordsOf(row), { ...whom, before: as }) ?? wayOut(`${as}. ${wordsOf(row)}`, whom))?.lasts ?? null;
    return lasts !== null && (row.created_at ?? 0) + lasts <= store.now();
  });
}
/** When the last night looked, whatever rules it read by. */
function lastLookAt(store: Pick<Store, "getMeta">): number | null {
  try {
    const at = (JSON.parse(store.getMeta(CARDS_READ_KEY) ?? "null") as { at?: unknown } | null)?.at;
    return typeof at === "number" ? at : null;
  } catch {
    return null;
  }
}

/** The mark after these, oldest first: each ask and each "you can mention her again", over the mark there was. */
export function outAfter(store: Pick<Store, "row" | "deniedIds">, mark: Out | undefined, told: readonly Said[], whom: Omit<Whom, "before">): Out | undefined {
  let now = mark !== undefined && stands(store, mark) ? mark : undefined;
  for (const m of told) {
    const at = m.created_at ?? 0;
    if (now !== undefined && (at < now.at || (at === now.at && now.from === undefined))) continue;
    const way = wayOut(wordsOf(m), { ...whom, before: m.before });
    if (way === null || (!way.out && (now === undefined || now.by === "shown")) || store.row(m.id)?.said_by === "inferred") continue;
    // A shorter ask never shortens a longer one: "not tonight" after "never again".
    if (way.out && now !== undefined && now.by !== "shown" && (now.until ?? Infinity) > at && (now.until ?? Infinity) >= (way.lasts === null ? Infinity : at + way.lasts)) continue;
    now = { by: way.out ? "asked" : "shown", at, from: m.id, ...(way.lasts === null ? {} : { until: at + way.lasts }) };
  }
  return now;
}

/** Someone not to be spoken of, or only of then. */
export interface Quiet {
  /** `out`: as asked. `waiting`: it looks like a loss, or what told of one changed, and no night has read it. Then as a night read it. */
  readonly state: "out" | "waiting" | "died" | "ended";
  readonly names: ReadonlySet<string>;
  /** When the night read it so: what was written before is of the living, or of a couple. */
  readonly since: number;
  /** The memories that say so, by id: what asked, or what looks like a loss. */
  readonly why: readonly string[];
  /** Has a night read the ending? Until then `waiting` is a guess, and `clearGuess` drops it. */
  readonly read: boolean;
  /** What looks like a loss and no night has read, whatever the state. */
  readonly loss: readonly string[];
  /** Held since a memory was erased or deleted. */
  readonly held: boolean;
  /** When that was, or when a night was last asked and couldn't say. */
  readonly heldAt?: number;
  readonly asked?: number;
  /** A night read it in what was told in confidence: nothing is said of them, not that either. */
  readonly secret?: true;
  /** One night has read it as no loss; a second has to agree. */
  readonly doubted?: true;
  /** `out`, for a while: until then. */
  readonly until?: number;
}
export type QuietPeople = ReadonlyMap<string, Quiet>;

/**
 * WHO ISN'T TO BE SPOKEN OF NOW (decisions 16, 17 and 21 to 23), once for every
 * card: it follows the person, not the card. What the last night kept, and what
 * was told since. `atStart`: where nobody asked, someone left out "for a while"
 * stays out when the while is over, until the owner has spoken of them again.
 */
export function quietPeople(store: CardStore, opts: { readonly atStart?: boolean } = {}): QuietPeople {
  const out = new Map<string, Quiet>();
  const checks = new CardChecks(store);
  const marks = outOfSight(store);
  const owners = ownerWords(store);
  const own = ownerCoreId(store);
  const people = new Map<string, { rec: CardRecord; names: ReadonlySet<string>; said: Said[] }>();
  const add = (id: string): { rec: CardRecord; names: ReadonlySet<string>; said: Said[] } | null => {
    const known = people.get(id);
    if (known !== undefined) return known;
    const row = store.row(id);
    if (row === undefined || row.type !== "schema" || row.body === "" || id === own) return null;
    const p = { rec: cardRecord(store, id), names: nameWords(row), said: [] };
    if (p.names.size === 0) return null;
    people.set(id, p);
    return p;
  };
  const cards = cardPeople(store).filter((id) => id !== OWNER_CARD_ID);
  for (const id of [...cards, ...Object.keys(marks)]) add(id);
  const looked = cards.map((id) => cardRecord(store, id).checkedAt);
  const waiting = new Map<string, string[]>();
  for (const m of looked.length === 0 ? [] : inOrder(store, store.memoryTextsSince(Math.min(...looked)).filter(confidenceRow))) {
    if (!m.turn) continue;
    const row = store.row(m.id);
    if (row === undefined) continue;
    const fell = checks.fell(m.id);
    if (row.archived === 1 && !fell) continue;
    for (const id of store.subjectsOf(m.id)) add(id);
    const means = mayMeanIn(wordsOf(m));
    for (const [id, p] of people) {
      if ((fell ? (row.created_at ?? 0) : Math.max(row.created_at ?? 0, row.updated_at ?? 0)) <= p.rec.checkedAt) continue;
      if (!fell && mayGuess(p.rec, m, id, { names: p.names, role: p.rec.role?.is ?? null, owners }, row.content_hash) !== null) waiting.set(id, [...(waiting.get(id) ?? []), m.id]);
      if (!means({ names: p.names, role: p.rec.role?.is ?? null, before: m.before })) continue;
      if (!fell) p.said.push(m);
      if (lossIn(p.rec, m, { names: p.names, role: p.rec.role?.is ?? null, owners }, row.content_hash) !== null) waiting.set(id, [...(waiting.get(id) ?? []), m.id]);
    }
  }
  for (const [id, p] of people) {
    const role = p.rec.role?.is ?? null;
    const past = guessOver(store, p.rec.over, { names: p.names, role, owners });
    const over = past.length > 0 && past.length === Object.keys(p.rec.over?.at ?? {}).length ? null : p.rec.over;
    const read = over !== null && over.how !== "no" && (over.sure || over.since !== undefined);
    const held = over?.how === "held" || over?.gone === true;
    const loss = [...new Set([...(over !== null && over.how !== "no" && !read ? Object.keys(over.at) : []), ...(waiting.get(id) ?? [])])];
    const more = { ...(over?.heldAt === undefined ? {} : { heldAt: over.heldAt }), ...(over?.asked === undefined ? {} : { asked: over.asked }), ...(over?.doubted === undefined ? {} : { doubted: true as const }), ...(over?.sure === true && read && !lostIts(checks, over.at) && checks.sourcesBlocked(Object.keys(over.at), over.at) !== null ? { secret: true as const } : {}) };
    const put = (state: Quiet["state"], why: readonly string[], since = 0): void => void out.set(id, { state, names: p.names, since, why, read, loss, held, ...more });
    const mark = outAfter(store, marks[id], p.said, { names: p.names, role, owners });
    const told = [...new Set([...(over !== null && over.how !== "no" ? Object.keys(over.at) : []), ...(waiting.get(id) ?? [])])];
    if (mark !== undefined && (isOut(store, id, mark) || (opts.atStart === true && notYet(store, id, mark)))) out.set(id, { state: "out", names: p.names, since: 0, why: mark.from === undefined ? [] : [mark.from], read, loss, held, ...(mark.until === undefined ? {} : { until: mark.until }) });
    else if (waiting.has(id)) put("waiting", told);
    else if (over !== null && over.how !== "no") {
      if (!over.sure || checks.sourcesBlocked(Object.keys(over.at), over.at) !== null) put("waiting", told);
      else put(over.how === "died" ? "died" : "ended", told, over.since ?? p.rec.checkedAt);
    }
  }
  return out;
}

/**
 * THE OWNER SAYS IT IS NO LOSS (`unhide --not-a-loss`): whatever holds them for one is lifted, read by a night or
 * not, and stays lifted until something new is told. Only this and a night's `no` release anyone. `listed`: the ids the
 * owner was shown. Another telling, that no list named, holds them still.
 */
export function clearLoss(store: Store, personId: string, listed?: ReadonlySet<string>): void {
  const q = quietPeople(store).get(personId);
  const rec = cardRecord(store, personId);
  if (q === undefined || (q.loss.length === 0 && (rec.over === null || rec.over.how === "no"))) return;
  // Every telling of it, a second one the record never listed too: what stands lifted is what was told, not what is told next.
  const whom = { names: q.names, role: rec.role?.is ?? null, owners: ownerWords(store) };
  const told = inOrder(store, store.memoryTextsSince(0).filter(confidenceRow)).filter((m) => m.turn && mayMean(wordsOf(m), { ...whom, before: m.before }) && looksLikeLoss(wordsOf(m), { ...whom, before: m.before }) !== null);
  const before = { ...(rec.over?.how === "no" ? rec.over.at : {}), ...(rec.over?.cleared ?? {}) };
  // Those that hold them only by a guess, too: not named, they hold still, and as a guess.
  const guessed = heldByGuess(rec.over) ? Object.keys(rec.over?.at ?? {}).filter((id) => !told.some((m) => m.id === id)) : [];
  // Told again in newer words, it is what was listed still.
  const known = new Set([...(listed ?? [])].flatMap((id) => [id, standing(store, id)]));
  const rest = listed === undefined ? [] : [...told.map((m) => m.id), ...guessed].filter((x) => !known.has(x) && before[x] !== store.row(x)?.content_hash);
  if (rest.length > 0) {
    const hashes = (ids: readonly string[]): Record<string, string> => Object.fromEntries(ids.flatMap((id) => (store.row(id) === undefined ? [] : [[id, store.row(id)?.content_hash as string]])));
    store.setMeta(`${PERSON_CARD_PREFIX}${personId}`, JSON.stringify({ ...rec, over: { how: rest.every((x) => guessed.includes(x) || unsureWhose(wordsOf(store.row(x) as MemoryRow), whom)) ? "held" : "died", sure: false, at: hashes(rest), cleared: { ...before, ...hashes([...known]) } } } as CardRecord));
    return;
  }
  const at = Object.fromEntries([...told.map((m) => m.id), ...q.loss].flatMap((id) => (store.row(id) === undefined ? [] : [[id, store.row(id)?.content_hash as string]])));
  store.setMeta(`${PERSON_CARD_PREFIX}${personId}`, JSON.stringify({ ...rec, over: { how: "no", sure: true, at: { ...(rec.over?.at ?? {}), ...at }, ...answered(rec.over) } } satisfies CardRecord));
}

export const CARDS_READ_KEY = "cards.read";
/** WHAT THE LAST LOOK FOUND, ids only, so a night reads each memory's words for a condition once and not at every step. Null after the rules changed. */
export function wordsRead(store: Pick<Store, "getMeta">): { readonly at: number; readonly said: ReadonlySet<string> } | null {
  try {
    const v = JSON.parse(store.getMeta(CARDS_READ_KEY) ?? "null") as { rules?: unknown; at?: unknown; said?: unknown } | null;
    return v !== null && v.rules === CONFIDED_RULES && typeof v.at === "number" && Array.isArray(v.said) ? { at: v.at, said: new Set(v.said as string[]) } : null;
  } catch {
    return null;
  }
}

/**
 * AFTER THE RULES CHANGED (an update), every memory is read for a condition again: in the job after a reply, never
 * while somebody waits. As of when the last night looked, not now: what was told since is still news to the next one.
 * True when it wrote the list; with no night yet, or a list of today's rules, there is nothing to do.
 */
export function readWordsAgain(store: Pick<Store, "getMeta" | "updateMeta" | "memoryTextsForCards">): boolean {
  const was = store.getMeta(CARDS_READ_KEY);
  if (was === undefined || wordsRead(store) !== null) return false;
  let at: unknown;
  try {
    at = (JSON.parse(was) as { at?: unknown } | null)?.at;
  } catch {
    return false;
  }
  if (typeof at !== "number") return false;
  const said = store.memoryTextsForCards().flatMap((m) => (confidenceRow(m) && soundsConfided(wordsOf(m)) ? [m.id] : []));
  // A night that looked meanwhile knows more.
  return store.updateMeta(CARDS_READ_KEY, (now) => (now === was ? JSON.stringify({ rules: CONFIDED_RULES, at, said }) : undefined)) !== undefined;
}

/**
 * EVERY CONFIDENCE AS IT STANDS NOW, for what is said between nights: those the last one found, by id, and any told
 * since. Null with no list to go by: reading every memory here would keep somebody waiting (`readWordsAgain`).
 */
export function confidencesNow(store: CardStore): Confidences | null {
  const known = wordsRead(store);
  if (known === null) return null;
  const out = new Confidences();
  const checks = new CardChecks(store);
  const since = store.memoryTextsSince(known.at).filter(confidenceRow).map((m) => m.id);
  const seen = new Set<string>();
  for (const id of [...known.said, ...heldIds(store), ...since]) {
    // What it reads as now, too: a confidence doesn't wear off with an update.
    for (const at of new Set([id, standing(store, id)])) {
      const row = seen.has(at) ? undefined : store.row(at);
      seen.add(at);
      if (row !== undefined && row.body !== "" && checks.confided(at)) out.add({ id: at, text: wordsOf(row), at: 1, subjects: aboutWhom(store, at) });
    }
  }
  return out;
}

/** What stands in a record for the memory that raised a doubt, once that is erased: no id, and the night judges it once more. */
export const ERASED_CAUSE = "erased";

/** Does a relation still stand? While any one memory that told it does, as it was told. */
export function relationStands(checks: CardChecks, at: SourcesAt, allow?: (id: string) => boolean): boolean {
  return Object.keys(at).some((id) => checks.sourcesBlocked([id], at, allow) === null);
}

/** Has what told of an ending been changed, replaced or deleted since? Told in confidence isn't that: it still stands. */
export function lostIts(checks: CardChecks, at: SourcesAt): boolean {
  return Object.keys(at).some((id) => !["confided", null].includes(checks.sourcesBlocked([id], at)));
}

/** What an ending has already answered, for the next one to keep: nobody is held twice for the same words. */
export function answered(over: Ending | null): Pick<Ending, "cleared"> {
  const cleared = { ...(over?.cleared ?? {}), ...(over?.how === "no" ? over.at : {}) };
  return Object.keys(cleared).length === 0 ? {} : { cleared };
}

/** `answered`, and what was erased or deleted unread: every next reading of the same person keeps both. */
export const carried = (over: Ending | null): Pick<Ending, "cleared" | "gone" | "heldAt"> => ({ ...answered(over), ...(over?.how === "no" || over?.gone !== true ? {} : { gone: true as const, ...(over.heldAt === undefined ? {} : { heldAt: over.heldAt }) }) });

/** The parting to come back to, if what is told now turns out not to be theirs. */
export const earlierOf = (over: Ending | null): Pick<Ending, "earlier"> => (over?.how === "ended" && over.sure ? { earlier: { at: over.at, since: over.since ?? 0 } } : over?.earlier === undefined ? {} : { earlier: over.earlier });
/**
 * WHAT AN ENDING NOT YET READ IS HELD AS, with what was held before it. A death that may be somebody else's who is named
 * in the same note is only `held`: one note naming two people says "died" of neither, till a night has said of each.
 */
export function heldAs(was: Ending | null, how: "died" | "ended", text: string, whom: Whom): "died" | "ended" | "held" {
  if (was?.how === "died" || (was?.how === "held" && !heldByGuess(was))) return "died";
  const as = how === "died" && unsureWhose(text, whom) ? "held" : how;
  return was?.how === "held" && as === "ended" ? "held" : as;
}

/** Does this tell of a loss this card hasn't been read for? `hash`: its words now, since a night may have read others there. */
export function lossIn(rec: Pick<CardRecord, "over">, m: { readonly id: string; readonly title: string | null; readonly body: string; readonly before?: string | null }, whom: Whom, hash: string): "died" | "ended" | null {
  const { over } = rec;
  if (over?.cleared?.[m.id] === hash) return null;
  if (over !== null && over.how !== "held" && (over.at[m.id] === hash || (over.how === "died" && over.sure))) return null;
  const how = looksLikeLoss(wordsOf(m), { ...whom, before: m.before ?? null });
  return how === "ended" && over?.how === "ended" ? null : how;
}

/**
 * WHOM ELSE THIS SPEAKS OF that isn't to be spoken of: by name, or as "her son"
 * when what it was written from names them. On anybody's card but their own.
 */
export function speaksOfQuiet(store: Pick<Store, "subjectsOf">, quiet: QuietPeople, onCard: string, text: string, item: { readonly from: readonly string[]; readonly at: number; readonly best: boolean }): Quiet | null {
  for (const [id, q] of quiet) {
    if (id === onCard) continue;
    if (!namesPerson(text, q.names) && !(namesKin(text) && item.from.some((s) => store.subjectsOf(s).includes(id)))) continue;
    if (q.state === "out" || q.state === "waiting" || item.best || item.at < q.since || (q.state === "died" && !pastTense(text))) return q;
  }
  return null;
}

const SAME = (p: ContradictionRow): boolean => p.source !== null && SAME_SAID_SOURCES.has(p.source);
export const wordsOf = (r: { readonly title: string | null; readonly body: string }): string => (r.title === null || r.title.length === 0 ? r.body : `${r.title}\n${r.body}`);

/** Archived because it was joined to a near-copy, by a night or by the duplicate check: the same thing, said once. */
const joined = (row: MemoryRow): boolean => row.archived === 1 && ["merged", "dream-merge"].includes(row.archived_reason ?? "");

/** A memory as it stands now: itself, or what replaced it, however many times. */
export function standing(store: Pick<Store, "row" | "contradictionsOf">, id: string): string {
  let now = id;
  for (let k = 0; k < 12; k += 1) {
    const next = store.row(now)?.superseded_by ?? (store.contradictionsOf([now]).get(now) ?? []).find((p) => p.state === "settled" && p.how !== "open" && p.via === null && p.over === now && p.holds !== null)?.holds ?? null;
    if (next === null) break;
    now = next;
  }
  return now;
}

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
  private words: ReturnType<typeof wordsRead> | undefined;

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

  /** Replaced by newer words, or deleted and not yet erased: a loss it told still waits for a night (decision 21). What it asked no longer holds. */
  fell(id: string): boolean {
    const row = this.store.row(id);
    return row !== undefined && row.body !== "" && (this.denied.has(id) || (row.archived === 1 && row.superseded_by !== null));
  }

  /** Do its own words say it was? What a night has read since they last changed, by these rules, isn't read again: this is asked on every message that names someone. */
  saysSo(row: MemoryRow): boolean {
    if (this.words === undefined) this.words = wordsRead(this.store);
    return this.words !== null && row.type === "memory" && row.source !== "told" && confidenceRow(row) && Math.max(row.created_at ?? 0, row.updated_at ?? 0) < this.words.at ? this.words.said.has(row.id) : soundsConfided(wordsOf(row));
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
      if (this.held.has(at) || (row !== undefined && this.saysSo(row)) || this.verdicts.get(at) === true) {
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

  /** Why a card fact may not be shown, or null when it may. */
  factBlocked(id: string, allow: (id: string) => boolean = () => true): string | null {
    const row = this.store.row(id);
    if (row === undefined || this.gone(id)) return "gone";
    if (row.archived === 1) return "archived";
    const card = cardFactOf(row);
    if (card === null || card.sources.length === 0) return "not-a-card-fact";
    if (this.overtaken(id)) return "corrected";
    if (this.confided(id)) return "confided";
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
      if (this.confided(s)) return "confided";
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
    if (this.confided(id)) return "confided";
    return allow(id) ? null : "not-allowed";
  }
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
  private readonly asked: ReadonlySet<string>;

  constructor(store: Pick<Store, "sessionBefore" | "subjectsOf" | "zone" | "getMeta">, owners: ReadonlySet<string> = new Set()) {
    this.store = store;
    this.zone = store.zone();
    this.asked = heldIds(store, ASKED_KEY);
    this.owners = owners;
  }

  /** `at`: when it counts from, against a card's last look. True when it is one, by its words or as a night read it. */
  add(m: Told, at: number, confided?: boolean): boolean {
    const zone = this.zone;
    const told = m.created_at ?? 0;
    const said = m.learned_on !== null && isDay(m.learned_on) ? m.learned_on : localDate(told, zone);
    const ask = holdAsk(wordsOf(m), { day: said, zone }, this.owners, this.asked.has(m.id), confided);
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

/** The memories an item on a card stands on: a fact's sources, or the best memory itself. */
export function standsOn(store: Pick<Store, "row">, id: string): (MemoryRow | undefined)[] {
  const row = store.row(id);
  return cardFactOf(row)?.sources.map((s) => store.row(s)) ?? [row];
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
 * CONFIDED SINCE THE NIGHT LOOKED: "don't tell anyone about that" said this
 * morning covers what the card has held for a week, and what was told since.
 * `rows`: the memories it stands on; `text`: what it says.
 */
export function confidedSince(store: CardStore, personId: string, at: number, checks: CardChecks = new CardChecks(store)): (rows: readonly (MemoryRow | undefined)[], text: string) => boolean {
  const since = new Confidences();
  const asked = new Requests(store, ownerWords(store));
  const names = personId === OWNER_CARD_ID ? new Set<string>() : nameWords(store.row(personId));
  for (const m of store.memoryTextsSince(at)) {
    if (!confidenceRow(m)) continue;
    const row = store.row(m.id);
    asked.add(m, 1, row === undefined ? undefined : checks.saysSo(row));
    if (checks.confided(m.id)) since.add({ id: m.id, text: wordsOf(m), at: 1, subjects: aboutWhom(store, m.id) });
  }
  return (rows, text) => {
    if (asked.covering(rows, personId, 0).length > 0) return true;
    if (since.all.length === 0) return false;
    const words = tellingWords(text, names);
    return since.givesAway(words, personId) || since.mayCover(words, personId, names, 0).length > 0;
  };
}

/**
 * A PERSON'S CARD, ready to show: nothing corrected, deleted, archived or
 * confided is on it, nor anything a confidence told since the night looked
 * would give away. `personId` is the person's card row id, or `OWNER_CARD_ID`.
 * Null when there is nothing to show. Writes nothing, and credits no memory.
 * Never throws: a store that won't answer has no card.
 */
export function readPersonCard(store: CardStore, personId: string, opts: ReadCardOptions = {}): PersonCard | null {
  try {
    const rec = cardRecord(store, personId);
    if (rec.facts.length === 0 && rec.best.length === 0) return null;
    if (personId !== OWNER_CARD_ID && rec.who !== "person" && rec.who !== "ai") return null;
    // The person's own card retired or deleted: nothing is said under it.
    if (personId !== OWNER_CARD_ID) {
      const person = store.row(personId);
      if (person === undefined || person.body === "" || person.archived === 1 || store.deniedIds().includes(personId)) return null;
    }
    const quiet = opts.quiet ?? quietPeople(store);
    const me = quiet.get(personId)?.state;
    // Asked to be left out, or a loss no night has read yet: nothing.
    if (me === "out" || me === "waiting") return null;
    const checks = new CardChecks(store);
    const allow = opts.allow ?? ((): boolean => true);
    const owners = ownerWords(store);
    const known = personId === OWNER_CARD_ID ? new Set<string>() : nameWords(store.row(personId));
    const covered = confidedSince(store, personId, rec.checkedAt, checks);
    const doubt = new Set(rec.doubt);
    const died = me === "died";
    const ended = me === "ended";
    const givenAway = (id: string, text: string): boolean => covered(standsOn(store, id), text);
    const facts: PersonCardFact[] = [];
    for (const id of rec.facts) {
      if (doubt.has(id) || checks.factBlocked(id, allow) !== null) continue;
      const row = store.row(id) as MemoryRow;
      if (givenAway(id, row.body) || unfair(row.body, row.said_by) !== null || (died && !pastTense(row.body, known)) || (ended && intimate(row.body))) continue;
      if (speaksOfQuiet(store, quiet, personId, row.body, { from: cardFactOf(row)?.sources ?? [], at: row.created_at ?? 0, best: false }) !== null) continue;
      facts.push({ id, text: row.body, saidBy: saidByOf(row.said_by), date: row.learned_on ?? null });
    }
    facts.sort((a, b) => (a.date === b.date ? 0 : (a.date ?? "") < (b.date ?? "") ? 1 : -1));
    const best: PersonCardMemory[] = [];
    // An ex's card is plain facts: a memory is a moment between them.
    for (const b of ended ? [] : rec.best) {
      if (best.length >= BEST_PER_PERSON) break;
      if (doubt.has(b.id) || checks.bestBlocked(b.id, allow) !== null) continue;
      const title = cardTitle(store.row(b.id) as MemoryRow);
      if (title.length === 0 || givenAway(b.id, title)) continue;
      // Its title is on the card like a fact: as fair to them, and after a death not of someone living.
      if (unfair(title, store.row(b.id)?.said_by ?? null) !== null || (died && !pastTense(title, known)) || (known.size > 0 && sensitive(title) && heardFrom(title, known, owners) !== null)) continue;
      if (speaksOfQuiet(store, quiet, personId, title, { from: [b.id], at: 0, best: true }) !== null) continue;
      best.push({ id: b.id, title });
    }
    if (facts.length === 0 && best.length === 0) return null;
    const role = personId !== OWNER_CARD_ID && rec.role !== null && relationStands(checks, rec.role.at, allow) ? rec.role.is : null;
    return { personId, kind: rec.who === "ai" ? "ai" : "person", role, died, over: died || ended, facts, best };
  } catch {
    return null;
  }
}

/**
 * IS THIS A CARD FACT ITS OWN CARD WOULD NOT SHOW? What opening one by its id
 * asks, so a fact hidden from the card is hidden from its id too. False for any
 * other memory.
 */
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
export function nameWords(row: Pick<MemoryRow, "title" | "body" | "meta"> | undefined): Set<string> {
  if (row === undefined) return new Set();
  const meta = metaOf(row);
  const names = [meta["name"], ...(Array.isArray(meta["aliases"]) ? meta["aliases"] : [])].filter((x): x is string => typeof x === "string");
  return new Set(names.flatMap((n) => n.toLowerCase().split(/[^\p{L}\p{N}']+/u)).filter((w) => w.length > 0));
}
