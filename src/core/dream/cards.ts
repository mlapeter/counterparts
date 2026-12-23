/**
 * THE NIGHT WRITES PERSON CARDS (2026-12-23, an experiment, off unless the
 * store's `dream.cards` is `on`; `person-card.ts` has the record, the read and
 * the switch). A child of its own after the tagging, as `tags.ts` is: the
 * dream's room and words are untouched, and with the switch off nothing here
 * runs.
 *
 * One ask, one answer. The ask picks up to `PEOPLE` people whose memories no
 * cards night has read yet (the owner first), and shows those memories whole,
 * originals only, within one tool result (`ROOM_CHARS`). The answer says who
 * each one is, and gives standing facts and best memories.
 *
 * HELD BY CODE, whatever the answer says:
 *   - a fact cites only memories this ask showed for that person, and those
 *     are never a summary, a night's own words, a corrected memory, or one
 *     told in confidence (`confided.ts`);
 *   - nothing that gives away what a confided memory holds is kept, though it
 *     cites another memory; the whole store is looked through each night, and
 *     what is already on a card is looked at again;
 *   - who said it is read off the sources, the weakest one's;
 *   - the owner's words are never replaced by a guess, nor a newer statement
 *     by an older one;
 *   - at most `FACTS_PER_NIGHT` facts a night, `BEST_PER_PERSON` best
 *     memories, and one of those changed a night;
 *   - a relation only when a memory that isn't a guess says it;
 *   - the self page is read, to leave out what it already says, never written.
 */
import { Associate } from "../associate/index.js";
import { givesAway, heldWords, soundsConfided, tellingWords } from "../confided.js";
import {
  BEST_PER_PERSON,
  CardChecks,
  OWNER_CARD_ID,
  HELD_KEY,
  PERSON_CARD_PREFIX,
  RELATIONS,
  aboutWhom,
  cardFactOf,
  cardPeople,
  cardRecord,
  cardTitle,
  cardsWriting,
  heldIds,
  isCardFact,
  nameWords,
  ownerCoreId,
} from "../person-card.js";
import type { CardRecord, Relation } from "../person-card.js";
import { TUNABLES as PHYSICS, strength } from "../physics/index.js";
import { wireChars } from "../fit/index.js";
import { ownerNames } from "../sleep/index.js";
import { isReaderHostRow, saidByOf } from "../store/index.js";
import type { MemoryRow, SaidBy, Store } from "../store/index.js";
import { isTold } from "../told.js";
import { isNightRow } from "./slices.js";

export const CARDS_TUNABLES = {
  PEOPLE: 5,
  FACTS_PER_NIGHT: 6,
  /** Live facts one card holds; past it a new one must replace one. */
  FACTS_PER_PERSON: 10,
  FACT_CHARS: 220,
  /** The memories' share of the one tool result, in characters. */
  ROOM_CHARS: 26_000,
  /** The whole ask, as it crosses the wire, under the host's 40,000 for one result. */
  WIRE_CHARS: 36_000,
  /** A longer memory is not offered: its fact would be read from a part. */
  MEMORY_CHARS: 4_000,
  /** Memories to choose best ones from, a person. */
  CANDIDATES: 8,
  /** Nobody with fewer memories than this is asked about. */
  MIN_MEMORIES: 2,
  /** Someone judged not to have a card is asked about again after this many new memories. */
  ASK_AGAIN: 10,
  RECENT_DAYS: 7,
};

/** What tonight's ask showed (one row, the latest run's), and what each night did. */
export const CARDS_ASK_KEY = "cards.ask";
export const CARDS_NIGHT_PREFIX = "cards.night.";
/** A card fact the night took off: replaced, or its source changed. */
export const CARD_FACT_REASON = "card-fact-replaced";

export interface CardsContext {
  readonly store: Store;
  readonly gate: (text: string, sessionId: string) => { ok: true; text: string } | { ok: false; reason: string };
  readonly page: () => string | null;
  readonly wake: () => string | null;
  readonly ownerName?: () => string | null;
  readonly closed?: () => ReadonlySet<string>;
}

interface AskPerson {
  /** Memories shown whole: what a fact may cite. */
  readonly shown: readonly string[];
  /** What a best memory may be. */
  readonly best: readonly string[];
}
interface AskRecord {
  readonly run: string;
  readonly people: Readonly<Record<string, AskPerson>>;
}

export interface CardsPerson extends AskPerson {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
}
export interface CardsBundle {
  readonly on: boolean;
  readonly people: readonly CardsPerson[];
}

const wordsOf = (r: { readonly title: string | null; readonly body: string }): string => (r.title === null || r.title.length === 0 ? r.body : `${r.title}\n${r.body}`);
const flat = (s: string): string => s.replace(/\s+/gu, " ").trim();
const felt = (r: MemoryRow): number => (typeof r.feeling_peak === "number" ? r.feeling_peak : 0);
const metaOf = (row: Pick<MemoryRow, "meta">): Record<string, unknown> => {
  try {
    return (JSON.parse(row.meta) as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
};

const NOT_SURNAMES = new Set("I Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December".split(" "));

/**
 * IS THIS CLEARLY ABOUT THEM? A card called by one name ("Theo") is linked to
 * every Theo. A memory that gives that name a surname the card doesn't have
 * ("Theo Vance's new record") may be about somebody else: left out.
 */
export function clearlyAbout(body: string, name: string, aliases: readonly string[]): boolean {
  if (/\s/u.test(name.trim())) return true;
  const known = new Set(aliases.flatMap((a) => a.toLowerCase().split(/\s+/u)));
  const esc = name.trim().replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  for (const m of body.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${esc}[^\\S\\n]+(\\p{Lu}[\\p{L}'’-]+)`, "gu"))) {
    const next = (m[1] as string).replace(/['’]s$/u, "");
    if (!NOT_SURNAMES.has(next) && !known.has(next.toLowerCase())) return false;
  }
  return true;
}

/** One night's view of the store: what may be read for a card, and what is held. */
class Night {
  readonly store: Store;
  readonly checks: CardChecks;
  private readonly closed: ReadonlySet<string>;
  private readonly heldTexts: { readonly id: string; readonly words: Set<string>[]; readonly subjects: ReadonlySet<string> }[] = [];

  constructor(ctx: CardsContext) {
    this.store = ctx.store;
    this.checks = new CardChecks(ctx.store);
    this.closed = ctx.closed?.() ?? new Set();
    // Every memory ever kept, faded and replaced ones too: a confidence doesn't end because the memory of it did.
    for (const m of ctx.store.memoryTexts()) {
      if (this.checks.confided(m.id)) this.heldTexts.push({ id: m.id, words: heldWords(wordsOf(m)), subjects: aboutWhom(ctx.store, m.id) });
    }
  }

  /** Would this text give away something told in confidence? */
  givenAway(text: string, person: string, names: ReadonlySet<string>): boolean {
    if (this.heldTexts.length === 0) return false;
    const words = tellingWords(text, names);
    return this.heldTexts.some((h) => givesAway(words, h.words, h.subjects.has(person)));
  }

  /** An original: lived, still standing, readable tonight, not confided. */
  original(row: MemoryRow | undefined): row is MemoryRow {
    if (row === undefined || row.type !== "memory" || row.archived === 1 || row.body === "") return false;
    if (isNightRow(row) || row.source === "episode" || isTold(row) || isReaderHostRow(row) || isCardFact(row)) return false;
    if (this.closed.has(row.id) || this.checks.gone(row.id) || this.checks.overtaken(row.id)) return false;
    return !this.checks.confided(row.id);
  }
}

interface Known {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly names: ReadonlySet<string>;
  readonly memories: readonly string[];
}

/** Everyone a card could be for: the owner, and each named card that is or may be a person's. */
function everyone(ctx: CardsContext): Known[] {
  const { store } = ctx;
  const owner = new Set(ownerNames(store));
  const core = ownerCoreId(store);
  const mine = new Set<string>();
  for (const id of store.list({ type: "memory", archived: false })) if (store.row(id)?.about === "owner") mine.add(id);
  const others: Known[] = [];
  for (const id of store.list({ type: "schema", archived: false })) {
    const row = store.row(id);
    if (row === undefined || id === core || row.body === "" || row.subject_kind === "self") continue;
    if (row.kind !== "person" && !(row.kind === "entity" && (row.subject_kind === null || row.subject_kind === "person"))) continue;
    if (row.subject_kind !== null && row.subject_kind !== "person") continue;
    const meta = metaOf(row);
    if (meta["role"] !== "entity" || typeof meta["name"] !== "string" || meta["name"].trim().length === 0) continue;
    const memories = store.memoriesNaming(id);
    if (owner.has(meta["name"].trim().toLowerCase())) {
      for (const m of memories) if (store.row(m)?.about === "owner") mine.add(m);
      continue;
    }
    const aliases = Array.isArray(meta["aliases"]) ? meta["aliases"].filter((x): x is string => typeof x === "string") : [];
    others.push({ id, name: meta["name"].trim(), aliases, names: nameWords(row), memories });
  }
  const name = ctx.ownerName?.() ?? "the owner";
  return [{ id: OWNER_CARD_ID, name, aliases: [], names: new Set([...owner].flatMap((n) => n.split(/\s+/u))), memories: [...mine] }, ...others];
}

function saveRecord(store: Store, person: string, r: CardRecord): void {
  store.setMeta(`${PERSON_CARD_PREFIX}${person}`, JSON.stringify(r));
}

/** What no longer stands comes off every card, before anyone is asked anything; its sources are read again. */
export function sweepCards(ctx: CardsContext, night: { givenAway(text: string, person: string, names: ReadonlySet<string>): boolean; checks: CardChecks } = new Night(ctx)): number {
  const { store } = ctx;
  let off = 0;
  for (const person of cardPeople(store)) {
    const r = cardRecord(store, person);
    const names = person === OWNER_CARD_ID ? new Set<string>() : nameWords(store.row(person));
    const again = new Set<string>();
    const facts = r.facts.filter((id) => {
      const row = store.row(id);
      const blocked = night.checks.factBlocked(id) !== null || row === undefined || night.givenAway(row.body, person, names);
      if (!blocked) return true;
      for (const s of cardFactOf(row)?.sources ?? []) again.add(s);
      if (row !== undefined && row.archived === 0) store.archive(id, CARD_FACT_REASON);
      off += 1;
      return false;
    });
    const best = r.best.filter((b) => {
      const row = store.row(b.id);
      return row !== undefined && night.checks.bestBlocked(b.id) === null && !night.givenAway(cardTitle(row), person, names);
    });
    const role = r.role !== null && night.checks.sourcesBlocked(Object.keys(r.role.at), r.role.at) === null ? r.role : null;
    if (role === null && r.role !== null) for (const s of Object.keys(r.role.at)) again.add(s);
    saveRecord(store, person, { ...r, facts, best, role, read: r.read.filter((id) => !again.has(id) && store.row(id) !== undefined), checkedAt: store.now() });
  }
  return off;
}

/** Who is asked about tonight, with what. Reads only. */
export function cardsBundle(ctx: CardsContext, night: Night = new Night(ctx)): CardsBundle {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  if (cardsWriting(store) !== "on") return { on: false, people: [] };
  const day = store.livedDay();
  const power = (r: MemoryRow): number => {
    try {
      return strength(store.physicsOf(r.id), day);
    } catch {
      return 0;
    }
  };
  const waiting: { who: Known; rows: MemoryRow[]; unread: MemoryRow[]; rank: number }[] = [];
  for (const who of everyone(ctx)) {
    const r = cardRecord(store, who.id);
    const read = new Set(r.read);
    const rows = who.memories
      .map((id) => store.row(id))
      .filter((row): row is MemoryRow => night.original(row))
      .filter((row) => (who.id === OWNER_CARD_ID || clearlyAbout(row.body, who.name, who.aliases)) && !night.givenAway(row.body, who.id, who.names));
    const unread = rows.filter((row) => !read.has(row.id) && row.body.length <= T.MEMORY_CHARS);
    if (unread.length === 0 || rows.length < T.MIN_MEMORIES) continue;
    // One with a card already is asked about again as anyone is: a single "no" may be a slip.
    if (r.who === "no" && r.facts.length + r.best.length === 0 && unread.length < T.ASK_AGAIN) continue;
    // The people of the last days first, then whoever has most nobody has read.
    const recent = unread.filter((row) => day - row.birth_day < T.RECENT_DAYS).length;
    waiting.push({ who, rows, unread, rank: who.id === OWNER_CARD_ID ? Infinity : recent * 3 + Math.min(unread.length, 30) });
  }
  waiting.sort((a, b) => b.rank - a.rank || (a.who.id < b.who.id ? -1 : 1));
  const tonight = waiting.slice(0, T.PEOPLE);
  const people: CardsPerson[] = [];
  let room = T.ROOM_CHARS;
  for (const [i, p] of tonight.entries()) {
    let share = Math.floor(room / (tonight.length - i));
    // Their own words first, then the strongest; half the places to the newest.
    const strong = [...p.unread].sort((a, b) => Number(b.said_by === "owner") - Number(a.said_by === "owner") || power(b) - power(a) || (a.id < b.id ? -1 : 1));
    const newest = [...p.unread].sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0) || (a.id < b.id ? -1 : 1));
    const shown = new Set<string>();
    for (let k = 0; k < p.unread.length; k += 1) {
      for (const row of [newest[k], strong[k]]) {
        if (row === undefined || shown.has(row.id)) continue;
        const cost = wordsOf(row).length + 60;
        if (cost > share) continue;
        shown.add(row.id);
        share -= cost;
        room -= cost;
      }
    }
    // Moments, not tasks: two each by strength, feeling, use and newness, round and round.
    const moments = p.rows.filter((r) => r.about !== "work" && r.status !== "planned" && r.status !== "proposed" && r.status !== "asked" && !night.givenAway(cardTitle(r), p.who.id, p.who.names));
    const lists = [
      [...moments].sort((a, b) => power(b) - power(a)),
      moments.filter((r) => felt(r) > 0).sort((a, b) => felt(b) - felt(a)),
      moments.filter((r) => store.physicsOf(r.id).uses > 0).sort((a, b) => store.physicsOf(b.id).uses - store.physicsOf(a.id).uses),
      moments.filter((r) => day - r.birth_day < T.RECENT_DAYS).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0)),
    ];
    const best = new Set(cardRecord(store, p.who.id).best.map((b) => b.id));
    const cap = best.size + T.CANDIDATES;
    for (let k = 0; k < moments.length && best.size < cap; k += 1) for (const l of lists) if (l[k] !== undefined && best.size < cap) best.add((l[k] as MemoryRow).id);
    people.push({ id: p.who.id, name: p.who.name, aliases: p.who.aliases, shown: [...shown], best: [...best] });
  }
  return { on: true, people };
}

/** Is there anyone to ask about? With the switch off, no, and nothing is read. */
export function cardsWaiting(ctx: CardsContext): boolean {
  if (cardsWriting(ctx.store) !== "on") return false;
  return cardsBundle(ctx).people.length > 0;
}

/** The ask, with what it showed kept under the run so the answer is bounded by it. */
export function askCards(ctx: CardsContext, run: string): { readonly on: boolean; readonly people: number; readonly read: string } {
  const { store } = ctx;
  if (cardsWriting(store) !== "on") return { on: false, people: 0, read: "Person cards are switched off. Nothing to do." };
  if (store.getMeta(`${CARDS_NIGHT_PREFIX}${run}`) !== undefined) return { on: true, people: 0, read: "Tonight's cards are already written." };
  const night = new Night(ctx);
  let bundle = cardsBundle(ctx, night);
  let read = renderCards(ctx, bundle);
  // ONE TOOL RESULT: what doesn't fit isn't shown, and isn't counted as read. The person with most gives up the last.
  while (wireChars(read) > CARDS_TUNABLES.WIRE_CHARS) {
    const most = bundle.people.reduce((a, b) => (b.shown.length > a.shown.length ? b : a));
    if (most.shown.length === 0) break;
    bundle = { ...bundle, people: bundle.people.map((p) => (p === most ? { ...p, shown: p.shown.slice(0, -1) } : p)) };
    read = renderCards(ctx, bundle);
  }
  store.setMeta(CARDS_ASK_KEY, JSON.stringify({ run, people: Object.fromEntries(bundle.people.map((p) => [p.id, { shown: p.shown, best: p.best }])) } satisfies AskRecord));
  return { on: true, people: bundle.people.length, read };
}

function saidWords(v: SaidBy | null, owner: string): string {
  return v === "owner" ? `${owner} said` : v === "self" ? "I said" : v === "inferred" ? "a guess" : "not marked who said it";
}

function renderCards(ctx: CardsContext, b: CardsBundle): string {
  if (b.people.length === 0) return "Nobody to write about tonight.";
  const { store } = ctx;
  const owner = ctx.ownerName?.() ?? "the owner";
  const lines: string[] = [];
  for (const p of b.people) {
    const r = cardRecord(store, p.id);
    lines.push(`## ${flat(p.name)} (id: ${p.id})${p.id === OWNER_CARD_ID ? ", the owner" : p.aliases.length > 0 ? `, also ${p.aliases.map(flat).join(", ")}` : ""}`);
    if (p.id !== OWNER_CARD_ID) lines.push(`So far: ${r.who === null ? "not judged yet" : r.who === "no" ? "judged to need no card" : `${r.who}${r.role === null ? "" : `, ${owner}'s ${r.role.is}`}`}.`);
    if (r.facts.length > 0) {
      lines.push("On the card:");
      for (const id of r.facts) {
        const row = store.row(id);
        if (row !== undefined) lines.push(`- ${id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)} | ${flat(row.body)}`);
      }
    }
    lines.push(`Best memories to choose from${r.best.length > 0 ? ` (now: ${r.best.map((x) => x.id).join(", ")})` : ""}:`);
    for (const id of p.best) {
      const row = store.row(id);
      if (row !== undefined) lines.push(`- ${id} | ${row.learned_on ?? "no date"} | ${cardTitle(row)}`);
    }
    lines.push("Memories, whole:");
    for (const id of p.shown) {
      const row = store.row(id);
      if (row === undefined) continue;
      lines.push(`- ${id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)}${row.title === null ? "" : ` | ${flat(row.title)}`} | ${flat(row.body)}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

/** The words that say a relation, in a memory about them. */
const RELATION_WORDS: Readonly<Record<Relation, RegExp>> = {
  partner: /\b(?:wife|husband|partner|spouse|girlfriend|boyfriend|fianc[eé]e?|married to|marry)\b/iu,
  "former-partner": /\b(?:ex|ex-?(?:wife|husband|partner|girlfriend|boyfriend)|former (?:wife|husband|partner)|divorced)\b/iu,
  child: /\b(?:(?:step)?(?:son|daughter)s?|kids?|child(?:ren)?|(?:my|his|her|our|their) (?:boys?|girls?|youngest|oldest|eldest|baby))\b/iu,
  parent: /\b(?:(?:step)?(?:mother|father)|mom|mum|dad|mama|papa|parents?|mommy|mummy|daddy)\b/iu,
  sibling: /\b(?:(?:step|half-?)?(?:brother|sister)s?|siblings?|twin)\b/iu,
  grandparent: /\bgrand(?:mother|father|ma|pa|parents?)\b|\b(?:granny|gran|nana)\b/iu,
  grandchild: /\bgrand(?:son|daughter|child|children|kids?)\b/iu,
  relative: /\b(?:aunt|uncle|auntie|cousins?|niece|nephew|[a-z]+-in-law|relatives?|godmother|godfather|goddaughter|godson)\b/iu,
  friend: /\b(?:friends?|buddy|pal|mates?)\b/iu,
  colleague: /\b(?:colleagues?|co-?workers?|boss|manager|teammates?|works? (?:with|for)|co-?founder|business partner|employees?)\b/iu,
  neighbour: /\b(?:neighbou?rs?|next door|across the (?:street|road|hall))\b/iu,
  client: /\b(?:clients?|customers?|tenants?|guests?)\b/iu,
  professional: /\b(?:doctor|dentist|lawyer|attorney|therapist|accountant|bookkeeper|nurse|vet|teacher|coach|tutor|plumber|electrician|contractor|mechanic|landlord|agent|surgeon|physio(?:therapist)?|barber|hairdresser|babysitter|nanny)\b/iu,
};

const wordSource = (names: ReadonlySet<string>): string => [...names].map((n) => n.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|");

/**
 * DOES THIS SAY SO? One sentence that names them and says the relation as
 * somebody's: "my brother", "Tove's son", "is a friend", "married to". "Picks
 * up the children" says nothing about whose child anyone is. "My" is the
 * owner's only in what the owner said (`theirs`): in the counterpart's own
 * words it is the counterpart's family, and the card says who someone is to the owner.
 */
export function statesRelation(text: string, is: string, names: ReadonlySet<string>, owners: ReadonlySet<string>, theirs = true): boolean {
  const said = Object.hasOwn(RELATION_WORDS, is) ? RELATION_WORDS[is as Relation].source : null;
  if (said === null || names.size === 0) return false;
  if (!theirs && /\b(?:my|our)\b/iu.test(text)) return false;
  const whose = `(?:\\b(?:my|our${owners.size === 0 ? "" : `|(?:${wordSource(owners)})['’]s`})|(?:\\b(?:is|was|are|were|as|became)|[,(:—-])\\s*(?:his|her|their|an?|the))`;
  const claim = new RegExp(`${whose}\\s+(?:[\\p{L}'’-]+\\s+){0,2}?(?:${said})|\\b(?:married to|divorced|friends with|works? with|worked with|next door|across the)\\b`, "iu");
  const named = new RegExp(`(?<![\\p{L}\\p{N}])(?:${wordSource(names)})(?![\\p{L}\\p{N}])`, "iu");
  return text.split(/(?<=[.!?])\s+|\n+/u).some((s) => named.test(s) && claim.test(s) && RELATION_WORDS[is as Relation].test(s));
}

export interface CardsAnswer {
  readonly people?: unknown;
  readonly confided?: unknown;
}
export interface CardsApplied {
  readonly on: boolean;
  readonly people: number;
  readonly facts: number;
  readonly best: number;
  /** Not taken, each with why: ids and reasons, never the words. */
  readonly refused: readonly string[];
}

const objects = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x)) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim()))] : typeof v === "string" && v.trim().length > 0 ? [v.trim()] : []);

/** The least sure of them: a fact drawn from their words and a guess is a guess. */
const SURE: readonly (SaidBy | null)[] = ["inferred", null, "self", "owner"];
const sureness = (v: SaidBy | null): number => SURE.indexOf(v);
const weakest = (rows: readonly MemoryRow[]): SaidBy | null => rows.map((r) => saidByOf(r.said_by)).reduce<SaidBy | null>((a, b) => (sureness(b) < sureness(a) ? b : a), "owner");

/** The answer, written: every item taken or refused on its own. One answer a run. */
export function applyCards(ctx: CardsContext, answer: CardsAnswer, opts: { readonly run: string; readonly session: string }): CardsApplied {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  const nothing = (why: string, on = true): CardsApplied => ({ on, people: 0, facts: 0, best: 0, refused: [why] });
  if (cardsWriting(store) !== "on") return nothing("person cards are switched off", false);
  if (store.getMeta(`${CARDS_NIGHT_PREFIX}${opts.run}`) !== undefined) return nothing("tonight's cards are already written: one answer a night");
  let ask: AskRecord | null = null;
  try {
    ask = JSON.parse(store.getMeta(CARDS_ASK_KEY) ?? "null") as AskRecord | null;
  } catch {
    ask = null;
  }
  if (ask === null || ask.run !== opts.run) return nothing('nothing was asked in this run: read the ask first (phase "cards" with no answer)');
  const refused: string[] = [];

  // WHAT THE NIGHT SAYS WAS CONFIDED is held first, so nothing below can use it, and no later card can.
  const showable = new Set(Object.values(ask.people).flatMap((p) => [...p.shown, ...p.best]));
  const told = strings(answer.confided).filter((id) => showable.has(id));
  if (told.length > 0) store.setMeta(HELD_KEY, JSON.stringify([...new Set([...heldIds(store), ...told])]));

  const night = new Night(ctx);
  const day = store.livedDay();
  const known = new Map(everyone(ctx).map((k) => [k.id, k]));
  // One line of the page or the wake at a time: what the owner's card needn't repeat.
  const page = `${ctx.page() ?? ""}\n${ctx.wake() ?? ""}`.split(/(?<=[.!?])\s+|\n+/u).map((s) => tellingWords(s));
  const owners = known.get(OWNER_CARD_ID)?.names ?? new Set<string>();
  const links: { a: string; b: string }[] = [];
  let facts = 0;
  let bestSet = 0;
  let people = 0;
  const added: string[] = [];
  const done = new Set<string>();

  for (const item of objects(answer.people)) {
    const id = typeof item["id"] === "string" ? item["id"].trim() : "";
    const shown = Object.hasOwn(ask.people, id) ? ask.people[id] : undefined;
    const who = known.get(id);
    if (shown === undefined || who === undefined || done.has(id)) {
      refused.push(`${id.length === 0 ? "(no id)" : id}: not a person this ask showed`);
      continue;
    }
    done.add(id);
    people += 1;
    const isOwner = id === OWNER_CARD_ID;
    // What only the night's limit kept off is read again another night.
    const again = new Set<string>();
    let r: CardRecord = cardRecord(store, id);
    r = { ...r, read: [...new Set([...r.read, ...shown.shown])], who: isOwner ? "person" : item["kind"] === "person" || item["kind"] === "ai" ? item["kind"] : "no" };
    const usable = (mid: string): MemoryRow | null => {
      const row = store.row(mid);
      return shown.shown.includes(mid) && night.original(row) ? row : null;
    };
    if (r.who !== "no") {
      // WHO THEY ARE TO THE OWNER, only as said.
      if (!isOwner && typeof item["relation"] === "string" && item["relation"].length > 0) {
        const is = item["relation"] as Relation;
        const from = strings(item["relationFrom"]).map(usable);
        const rows = from.filter((x): x is MemoryRow => x !== null);
        const says = rows.filter((x) => x.said_by !== "inferred" && statesRelation(wordsOf(x), is, who.names, owners, x.said_by === "owner"));
        const before = r.role === null ? null : weakest(Object.keys(r.role.at).map((x) => store.row(x)).filter((x): x is MemoryRow => x !== undefined));
        if (!(RELATIONS as readonly string[]).includes(is)) refused.push(`${id}: relation is one of ${RELATIONS.join(", ")}`);
        else if (rows.length !== from.length || says.length === 0) refused.push(`${id}: relation left empty, no memory shown says it`);
        else if (r.role !== null && r.role.is !== is && sureness(weakest(says)) < sureness(before)) refused.push(`${id}: relation kept, the one on the card is better founded`);
        else r = { ...r, role: { is, at: Object.fromEntries(says.map((x) => [x.id, x.revision])) } };
      }
      for (const f of objects(item["facts"])) {
        const no = (why: string): void => void refused.push(`${id}: a fact from ${strings(f["from"]).join(", ") || "nothing"}: ${why}`);
        if (facts >= T.FACTS_PER_NIGHT) {
          for (const x of strings(f["from"])) again.add(x);
          no(`${String(T.FACTS_PER_NIGHT)} facts a night is the most`);
          continue;
        }
        const raw = typeof f["text"] === "string" ? flat(f["text"]) : "";
        if (raw.length === 0 || raw.length > T.FACT_CHARS) {
          no(`text is one line of at most ${String(T.FACT_CHARS)} characters`);
          continue;
        }
        const from = strings(f["from"]);
        const rows = from.map(usable).filter((x): x is MemoryRow => x !== null);
        if (from.length === 0 || rows.length !== from.length) {
          no("cite only memories shown whole for this person, still standing and not told in confidence");
          continue;
        }
        if (soundsConfided(raw) || night.givenAway(raw, id, who.names)) {
          no("told in confidence, or gives away something that was");
          continue;
        }
        const words = tellingWords(raw, who.names);
        if (isOwner && givesAway(words, page, false)) {
          no("the self page or the wake already says it: use another");
          continue;
        }
        const saidBy = weakest(rows);
        const date = rows.map((x) => x.learned_on ?? "").reduce((a, b) => (b > a ? b : a), "");
        const live = r.facts.map((x) => store.row(x)).filter((x): x is MemoryRow => x !== undefined && x.archived === 0);
        const over = typeof f["replaces"] === "string" && f["replaces"].length > 0 ? live.find((x) => x.id === f["replaces"]) : undefined;
        if (typeof f["replaces"] === "string" && f["replaces"].length > 0 && over === undefined) {
          no("replaces is not a fact on this card");
          continue;
        }
        if (over !== undefined && sureness(saidBy) < sureness(saidByOf(over.said_by))) {
          no("a less sure memory doesn't replace what they said");
          continue;
        }
        if (over !== undefined && date < (over.learned_on ?? "")) {
          no("the fact on the card is newer");
          continue;
        }
        if (live.some((x) => x !== over && flat(x.body).toLowerCase() === raw.toLowerCase())) {
          no("already on the card");
          continue;
        }
        if (over === undefined && live.length >= T.FACTS_PER_PERSON) {
          no(`the card is full (${String(T.FACTS_PER_PERSON)}): say which fact it replaces`);
          continue;
        }
        const gated = ctx.gate(raw, opts.session);
        if (!gated.ok) {
          no(gated.reason);
          continue;
        }
        const cap = PHYSICS.DREAMED_CLAIM_CEILING;
        const scopes = new Set(rows.map((x) => x.origin_scope ?? ""));
        const scope = scopes.size === 1 ? ([...scopes][0] as string) : "";
        const fid = store.put({
          type: "memory",
          kind: "person",
          body: gated.text,
          salience: { novelty: null, relevance: cap, emotional: 0, predictive: cap, claimed: cap },
          physics: { birthDay: day, lastUsedDay: day },
          source: "dreamed",
          meta: { dreamed: true, sources: from, card: { person: id, run: opts.run, at: Object.fromEntries(rows.map((x) => [x.id, x.revision])) } },
          origin: { session: opts.session, ref: `dream:cards:${opts.run}`, ...(scope.length > 0 ? { scope } : {}) },
          ...(date.length > 0 ? { learnedOn: date } : {}),
          ...(saidBy === null ? {} : { saidBy }),
          ...(isOwner ? { about: "owner" as const } : {}),
        });
        if (!isOwner) store.linkSubjects([{ memoryId: fid, subjectId: id }], "write");
        for (const s of from) links.push({ a: fid, b: s });
        if (over !== undefined) store.archive(over.id, CARD_FACT_REASON);
        r = { ...r, facts: [...r.facts.filter((x) => x !== over?.id), fid] };
        added.push(fid);
        facts += 1;
      }
      // BEST MEMORIES CHANGE SLOWLY: empty places fill, and one of three may change a night.
      const wanted = strings(item["best"]).filter((b) => {
        const row = store.row(b);
        const why = !shown.best.includes(b) || row === undefined ? "not a memory offered for this person" : night.checks.bestBlocked(b) !== null || night.givenAway(cardTitle(row), id, who.names) ? "corrected, gone or told in confidence" : null;
        if (why !== null) refused.push(`${id}: best ${b}: ${why}`);
        return why === null;
      });
      const best = [...r.best];
      let swapped = false;
      for (const b of wanted) {
        if (best.some((x) => x.id === b)) continue;
        if (best.length >= BEST_PER_PERSON) {
          const out = best.map((x) => x.id).filter((x) => !wanted.includes(x)).pop();
          if (swapped || out === undefined) {
            refused.push(`${id}: best ${b}: ${out === undefined ? `${String(BEST_PER_PERSON)} is the most` : "one change a night"}`);
            continue;
          }
          best.splice(best.findIndex((x) => x.id === out), 1);
          swapped = true;
        }
        best.push({ id: b, since: store.now() });
        bestSet += 1;
      }
      r = { ...r, best: best.sort((a, b) => order(wanted, a.id) - order(wanted, b.id)) };
    }
    saveRecord(store, id, { ...r, read: r.read.filter((x) => !again.has(x)), checkedAt: store.now() });
  }
  // What the ask showed was read, whether or not the answer spoke of them: the next night reads others.
  for (const [id, p] of Object.entries(ask.people)) {
    if (done.has(id)) continue;
    const r = cardRecord(store, id);
    saveRecord(store, id, { ...r, read: [...new Set([...r.read, ...p.shown])], checkedAt: store.now() });
  }
  if (links.length > 0) {
    try {
      new Associate({ store }).propose(links, undefined, day);
    } catch {
      /* the sources stay named on the fact */
    }
  }
  store.setMeta(`${CARDS_NIGHT_PREFIX}${opts.run}`, JSON.stringify({ at: store.now(), date: store.today(), people, facts: added, best: bestSet, refused: refused.length }));
  return { on: true, people, facts, best: bestSet, refused };
}

const order = (list: readonly string[], id: string): number => (list.includes(id) ? list.indexOf(id) : list.length);

/** The cards child's prompt. */
export function cardsPrompt(input: { readonly session: string; readonly ownerName: string | null }): string {
  const who = input.ownerName ?? "the owner";
  return [
    `You are the counterpart of ${who}, at night, keeping a small card on each person you both know: what someone close would just know about them.`,
    "",
    `1. Call the dream tool with phase "cards" and session: ${input.session}. It shows a few people, with memories of them you may not have read before.`,
    `2. Call the dream tool once more with phase "cards", session: ${input.session}, and your answer:`,
    '   - `people`: one entry for each person: {"id", "kind", "relation", "relationFrom", "facts", "best"}.',
    `     - \`kind\`: "person" or "ai" for a real person or AI that ${who} or you actually know or deal with. "no" for anyone else: an invented character, an author, a historical or famous person, yourself. If you aren't sure, "no". For a "no", leave the rest out.`,
    `       Your own life counts as much as ${who}'s: if your memories treat someone as family, a friend or anyone else in your life, they are real to this card. Judge "invented" by how the memories themselves speak of someone: as part of a life being lived, or as part of a story, a game or a test that is being talked about.`,
    `     - \`relation\` (not for ${who}): who they are to ${who}, only if a memory says so, with that memory's id in \`relationFrom\`. One of: ${RELATIONS.join(", ")}. Never guess it: leave it out if nobody said it. Someone else's son is not ${who}'s child.`,
    `     - \`facts\`: [{"text", "from", "replaces"}]. At most ${String(CARDS_TUNABLES.FACTS_PER_NIGHT)} tonight for everyone together, so choose. Standing things: health, food, family, work, how they like things done, a plan that names them. Not a passing event.`,
    `       \`text\`: one short sentence, up to ${String(CARDS_TUNABLES.FACT_CHARS)} characters, in their own words where you have them. Seen twice or more: "usually". Seen once: say "once". If they corrected something about themselves, name the wrong form too.`,
    "       `from`: the ids of the memories it comes from, from the whole ones only. `replaces`: the id of a fact on the card that this one updates.",
    "       What someone said outranks what you worked out, and their newest word wins. Leave out a guess that disagrees with them.",
    `     - \`best\`: up to ${String(BEST_PER_PERSON)} ids from the list, best first: the ones that would come to mind first about them. Moments and turning points, not the newest and not tasks. Keep what is there unless another is clearly better.`,
    "   - `confided`: the ids of any memory here that was told in confidence, or with a condition on who may hear it, however it was put.",
    "   Nothing told in confidence goes on a card, in a fact or as a best memory, and nothing that would give it away. Nor a best memory whose title tells something sensitive about someone else. If you are unsure, leave it out.",
    "   People can share a first name. Use a memory only if it is clearly about this person; if you can't tell, leave it out.",
    `   For ${who}'s own card, leave out what your page already says.`,
    "   An empty list is a good answer.",
    "3. Then end with one line saying how many cards you wrote on.",
  ].join("\n");
}
