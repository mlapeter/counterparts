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
import { Confidences, HOLD_REACH_DAYS, holdAsk, soundsConfided, tellingWords } from "./confided.js";
import { SAME_SAID_SOURCES, unsettledAmong } from "./recall/standing.js";
import { asksToLeaveOut, heardFrom, maySayTurn, pastTense, saysDied, saysEnded, saysTheyArePartners, sensitive, unfair } from "./card-words.js";
import { cardFactOf } from "./store/card-fact.js";
import type { SaidBy, Store } from "./store/index.js";
import type { ContradictionRow, MemoryRow } from "./store/index.js";
import { saidByOf } from "./store/index.js";
import { isDay, localDate } from "./time.js";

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

/** What the night keeps for one person. */
export interface CardRecord {
  readonly facts: readonly string[];
  readonly best: readonly { readonly id: string; readonly since: number }[];
  /** Who the night judged this to be; `no` is nobody with a card (invented, famous, unsure). Null: not judged yet. */
  readonly who: "person" | "ai" | "no" | null;
  /** The relation, and the memories that said it with their revisions: gone when they are. */
  readonly role: { readonly is: Relation; readonly at: SourcesAt } | null;
  /**
   * An ending (decision 17), and the memories that tell of it. `died`; `ended`:
   * a break-up, a divorce, an estrangement; `no`: a night read them and nothing
   * had ended. Until a night has looked (`sure` false) the card shows nothing.
   */
  readonly over: { readonly how: "died" | "ended" | "no"; readonly sure: boolean; readonly at: SourcesAt } | null;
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
}

type CardStore = Pick<Store, "getMeta" | "row" | "deniedIds" | "contradictionsOf" | "memoryTextsSince" | "subjectsOf" | "metaWithPrefix" | "sessionBefore" | "zone" | "list">;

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
      over: over !== null && ["died", "ended", "no"].includes(over.how) && over.at !== null && typeof over.at === "object" ? { how: over.how, sure: over.sure === true, at: over.at } : null,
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
 * A PERSON KEPT OUT OF SIGHT, card only; the memories stay. `asked`: the owner
 * said so in a memory (`card-words.ts#asksToLeaveOut`), and it holds while that
 * memory stands; `night`: the night read it so; `command`. `shown`: brought back
 * by command, so what was asked before then no longer counts.
 */
export interface Out {
  readonly by: "asked" | "night" | "command" | "shown";
  readonly at: number;
  readonly from?: string;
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

/** Is this person kept out of sight now? A request whose memory was deleted no longer holds. */
export function isOut(store: Pick<Store, "getMeta" | "row" | "deniedIds">, personId: string): boolean {
  const o = outOfSight(store)[personId];
  if (o === undefined || o.by === "shown") return false;
  if (o.from === undefined) return true;
  const row = store.row(o.from);
  return row !== undefined && row.body !== "" && !store.deniedIds().includes(o.from);
}

/** Did the owner ask, in this memory, to leave this person out, and not take it back since? */
export function asksOut(store: Pick<Store, "getMeta" | "row">, m: { readonly id: string; readonly title: string | null; readonly body: string; readonly created_at: number | null }, personId: string, names: ReadonlySet<string>, owners: ReadonlySet<string>): boolean {
  const o = outOfSight(store)[personId];
  return !(o?.by === "shown" && (m.created_at ?? 0) <= o.at) && asksToLeaveOut(wordsOf(m), names, owners) && store.row(m.id)?.said_by !== "inferred";
}

const SAME = (p: ContradictionRow): boolean => p.source !== null && SAME_SAID_SOURCES.has(p.source);
const wordsOf = (r: { readonly title: string | null; readonly body: string }): string => (r.title === null || r.title.length === 0 ? r.body : `${r.title}\n${r.body}`);

/** Archived because it was joined to a near-copy, by a night or by the duplicate check: the same thing, said once. */
const joined = (row: MemoryRow): boolean => row.archived === 1 && ["merged", "dream-merge"].includes(row.archived_reason ?? "");

/**
 * ONE READER OVER ONE STORE, for a card and for the night: the removed and held
 * ids are read once. Make a new one for each read.
 */
export class CardChecks {
  private readonly denied: ReadonlySet<string>;
  private readonly held: ReadonlySet<string>;
  private readonly verdicts = new Map<string, boolean>();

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
  add(m: Told, at: number): boolean {
    const zone = this.zone;
    const told = m.created_at ?? 0;
    const said = m.learned_on !== null && isDay(m.learned_on) ? m.learned_on : localDate(told, zone);
    const ask = holdAsk(wordsOf(m), { day: said, zone }, this.owners, this.asked.has(m.id));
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

/** Is one of these names anywhere in it? The cheapest look there is, before the close ones. */
function namesAny(m: { readonly title: string | null; readonly body: string }, names: ReadonlySet<string>): boolean {
  const text = wordsOf(m).normalize("NFKC").toLowerCase();
  for (const n of names) if (text.includes(n)) return true;
  return false;
}

/** Does this memory tell of an ending the card doesn't know of: they died, or it is over? Null when not, or a night has read it already. */
export function endingIn(rec: Pick<CardRecord, "over">, m: { readonly id: string; readonly title: string | null; readonly body: string }, names: ReadonlySet<string>): "died" | "ended" | null {
  if ((rec.over !== null && Object.hasOwn(rec.over.at, m.id)) || (rec.over?.how === "died" && rec.over.sure)) return null;
  if (saysDied(wordsOf(m), names)) return "died";
  return rec.over?.how !== "ended" && saysEnded(wordsOf(m), names) ? "ended" : null;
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
    if (isOut(store, personId)) return null;
    const checks = new CardChecks(store);
    const allow = opts.allow ?? ((): boolean => true);
    // CONFIDED SINCE THE NIGHT LOOKED: "don't tell anyone about that" said this
    // morning covers what the card has held for a week.
    const since = new Confidences();
    const owners = ownerWords(store);
    const asked = new Requests(store, owners);
    const known = personId === OWNER_CARD_ID ? new Set<string>() : nameWords(store.row(personId));
    // AN ENDING nobody has looked at yet: nothing, until a night has. One told in confidence isn't given away either.
    let over = rec.over;
    if (over !== null && over.how !== "no") {
      const why = checks.sourcesBlocked(Object.keys(over.at), over.at);
      if (why === "confided") return null;
      if (why !== null) over = null;
      else if (!over.sure) return null;
    }
    for (const m of store.memoryTextsSince(rec.checkedAt)) {
      if (!confidenceRow(m)) continue;
      if (known.size > 0 && namesAny(m, known) && maySayTurn(wordsOf(m))) {
        if (asksOut(store, m, personId, known, owners)) return null;
        if (endingIn(rec, m, known) !== null && store.row(m.id)?.archived === 0) return null;
      }
      asked.add(m, 1);
      if (checks.confided(m.id)) since.add({ id: m.id, text: wordsOf(m), at: 1, subjects: aboutWhom(store, m.id) });
    }
    const doubt = new Set(rec.doubt);
    const names = known;
    const died = over?.how === "died";
    const givenAway = (id: string, text: string): boolean => {
      if (asked.covering(standsOn(store, id), personId, 0).length > 0) return true;
      if (since.all.length === 0) return false;
      const words = tellingWords(text, names);
      return since.givesAway(words, personId) || since.mayCover(words, personId, names, 0).length > 0;
    };
    const facts: PersonCardFact[] = [];
    for (const id of rec.facts) {
      if (doubt.has(id) || checks.factBlocked(id, allow) !== null) continue;
      const row = store.row(id) as MemoryRow;
      if (givenAway(id, row.body) || unfair(row.body, row.said_by) !== null || (died && !pastTense(row.body, known))) continue;
      facts.push({ id, text: row.body, saidBy: saidByOf(row.said_by), date: row.learned_on ?? null });
    }
    facts.sort((a, b) => (a.date === b.date ? 0 : (a.date ?? "") < (b.date ?? "") ? 1 : -1));
    const best: PersonCardMemory[] = [];
    for (const b of rec.best) {
      if (best.length >= BEST_PER_PERSON) break;
      if (doubt.has(b.id) || checks.bestBlocked(b.id, allow) !== null) continue;
      const title = cardTitle(store.row(b.id) as MemoryRow);
      if (title.length === 0 || givenAway(b.id, title)) continue;
      // Its title is on the card like a fact: as fair to them, and after a death not of someone living.
      if (unfair(title, store.row(b.id)?.said_by ?? null) !== null || (died && !pastTense(title, known)) || (over?.how === "ended" && saysTheyArePartners(title)) || (known.size > 0 && sensitive(title) && heardFrom(title, known, owners) !== null)) continue;
      best.push({ id: b.id, title });
    }
    if (facts.length === 0 && best.length === 0) return null;
    const role = personId !== OWNER_CARD_ID && rec.role !== null && checks.sourcesBlocked(Object.keys(rec.role.at), rec.role.at, allow) === null ? rec.role.is : null;
    return { personId, kind: rec.who === "ai" ? "ai" : "person", role, died, over: over !== null && over.how !== "no", facts, best };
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
