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
import { CONFIDED_RULES, Confidences, confidedLines, soundsConfided, tellingWords } from "../confided.js";
import {
  BEST_PER_PERSON,
  CardChecks,
  OWNER_CARD_ID,
  OUT_KEY,
  ASKED_KEY,
  HELD_KEY,
  PERSON_CARD_PREFIX,
  NOT_SURNAMES,
  RELATIONS,
  Requests,
  aboutWhom,
  cardFactOf,
  cardPeople,
  cardRecord,
  cardTitle,
  cardsWriting,
  clearlyAbout,
  confidenceRow,
  heldIds,
  isCardFact,
  nameWords,
  ownerCoreId,
  ownerWords,
  earlierOf,
  guessOver,
  heldAs,
  heldByGuess,
  inOrder,
  mayGuess,
  isOut,
  lossIn,
  answered,
  carried,
  lostIts,
  outAfter,
  outOfSight,
  quietPeople,
  setOut,
  speaksOfQuiet,
  standing,
  standsOn,
  CARDS_READ_KEY,
  wordsRead,
  ERASED_CAUSE,
  relationStands,
} from "../person-card.js";
import { CARDS_START_KEY, HOLD_LIMITS, HOLD_PREFIX, Holds, SAYS, cardsStart, holdRecord, holding, saveHold, seatOrder, startFrom } from "../person-hold.js";
import type { Answered, News, Says } from "../person-hold.js";
import type { CardRecord, Ending, Relation, Said, SourcesAt } from "../person-card.js";
import { TUNABLES as PHYSICS, strength } from "../physics/index.js";
import { wireChars } from "../fit/index.js";
import { ownerNames } from "../sleep/index.js";
import { isReaderHostRow, saidByOf } from "../store/index.js";
import type { MemoryRow, SaidBy, Store } from "../store/index.js";
import { isTold } from "../told.js";
import { HEALTH_SAID_BY_OWNER, heardFrom, intimate, leaveLasts, looksLikeLoss, maySayOf, tellsDeath, mayMean, maySayTurn, livesOn, plainLoss, pastTense, saysEnded, saysTogetherAgain, saysWhose, sensitive, unfair } from "../card-words.js";
import type { Whom } from "../card-words.js";
import { isNightRow } from "./slices.js";

export const CARDS_TUNABLES = {
  /** Of the memories that may tell of one ending, how many a night is shown, the newest; the rest hold until it has read them too. */
  ENDING_TELLS: 8,
  /** Someone held whom a night couldn't settle is asked about again the next nights, this many in all, then after this long with nothing new told. */
  ASK_HELD: 3,
  ASK_HELD_MS: 7 * 86_400_000,
  /** How many a night asks about, in the same room: with few notes to read each, five left most of a busy store's held for days. */
  PEOPLE: 12,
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
  /** Memories an earlier night read, shown whole again to choose best ones from, a person: these and the ones there now. */
  AGAIN: 4,
  /** The most of a person's room those may take. */
  AGAIN_SHARE: 0.4,
  /** The confidences listed for the night to keep the cards clear of: characters in all, and for one. */
  CONFIDED_CHARS: 6_000,
  CONFIDED_ONE: 500,
  /** One that raised a doubt is listed whole, up to this; a longer one can't be shown, and what it covers stays off. */
  CONFIDED_CAUSE: 2_000,
  /** What the owner said since the last ask of nobody asked about tonight, shown in case it asks for something to be held. */
  HEARD_CHARS: 2_000,
  HEARD_ONE: 300,
  /** What a request keeps off other people's cards, listed for the night to say. */
  ELSEWHERE_CHARS: 4_000,
  /** One that names nobody asked about is listed when it was told in the last days. */
  CONFIDED_DAYS: 14,
  /** How many of a person's unread memories, newest first, are looked at in one night. */
  LOOK: 300,
  /** Nobody with fewer memories than this is asked about. */
  MIN_MEMORIES: 2,
  /** Someone judged not to have a card is asked about again after this many new memories. */
  ASK_AGAIN: 10,
  RECENT_DAYS: 7,
};

/** What tonight's ask showed (one row, the latest run's), and what each night did. */
export const CARDS_ASK_KEY = "cards.ask";
export { CARDS_READ_KEY };
export const CARDS_NIGHT_PREFIX = "cards.night.";
/** A card fact the night took off: replaced, or its source changed. */
export const CARD_FACT_REASON = "card-fact-replaced";

/** One it wrote, on a night that was taken back. */
export const CARD_UNDONE_REASON = "cards-night-undone";

export interface CardsContext {
  readonly store: Store;
  readonly gate: (text: string, sessionId: string) => { ok: true; text: string } | { ok: false; reason: string };
  readonly page: () => string | null;
  readonly wake: () => string | null;
  readonly ownerName?: () => string | null;
  readonly closed?: () => ReadonlySet<string>;
}

interface AskPerson {
  /** What may tell of an ending, shown whole under their name or in the list of confidences. */
  readonly told?: readonly string[];
  /** Memories shown whole: what a fact may cite. */
  readonly shown: readonly string[];
  /** What a best memory may be. */
  readonly best: readonly string[];
  /** What it is asked of only whether it changes the card (decision 24), with the words each had. */
  readonly asks?: Readonly<Record<string, string>>;
}
interface AskRecord {
  readonly run: string;
  readonly at: number;
  readonly people: Readonly<Record<string, AskPerson>>;
  /** The confidences and requests it showed whole: the only ones a "keep" may answer. */
  readonly seen: readonly string[];
  /** What the owner said of nobody asked about: the night may call one a request. */
  readonly heard: readonly string[];
  /** What a request keeps off the cards of people not written about tonight, and whose card. */
  readonly elsewhere?: Readonly<Record<string, string>>;
  /** The words each memory had when it was shown, by a hash of them. */
  readonly hash?: Readonly<Record<string, string>>;
  /** After the answer: whose `mention` it left out, with what else it answered for those, kept till they are said. */
  readonly again?: Readonly<Record<string, Readonly<Record<string, LeftOut>>>>;
}
interface LeftOut {
  readonly hash: string;
  readonly read?: true;
  readonly says?: Answered;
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

/** The part of a confidence that is one, on one line. */
const held = (row: MemoryRow): string => flat(confidedLines(wordsOf(row)) || wordsOf(row));

/** One night's view of the store: what may be read for a card, and what is held. */
class Night {
  readonly store: Store;
  readonly checks: CardChecks;
  /** Every confidence ever kept, faded and replaced ones too: it doesn't end because the memory of it did. */
  readonly confidences = new Confidences();
  /** Requests that say only "that" (`person-card.ts#Requests`). */
  readonly requests: Requests;
  /** Memories that may ask for someone to be left out or back, or tell of a loss, oldest first: few, looked at closely per person. */
  readonly turns: (Said & { readonly at: number; readonly fell: boolean; readonly hash: string })[] = [];
  /** When the night before this one looked; null the first time. */
  readonly lastLook: number | null;
  /** The live memories marked as about the owner. */
  readonly mine: ReadonlySet<string>;
  /** The memories that may be originals, by what one read of the table says: `original` still has to agree. */
  readonly light = new Map<string, { readonly at: number; readonly day: number; readonly chars: number }>();
  /** When this look at the store began: anything told later is still to be looked at. */
  readonly at: number;
  readonly closed: ReadonlySet<string>;

  /** `flagged`: what the night judged confided just now, news to every card. */
  constructor(ctx: Pick<CardsContext, "store" | "closed">, flagged: ReadonlySet<string> = new Set()) {
    this.store = ctx.store;
    this.at = ctx.store.now();
    this.checks = new CardChecks(ctx.store);
    this.closed = ctx.closed?.() ?? new Set();
    this.requests = new Requests(ctx.store, ownerWords(ctx.store));
    const mine = new Set<string>();
    const known = wordsRead(ctx.store);
    const said: string[] = [];
    this.lastLook = known?.at ?? null;
    for (const m of inOrder(ctx.store, ctx.store.memoryTextsForCards())) {
      if (m.about === "owner" && m.archived === 0) mine.add(m.id);
      if (!confidenceRow(m)) continue;
      if (m.turn) {
        // Asked of the store once here: each is looked at again for everyone with a card.
        const fell = this.checks.fell(m.id);
        if (fell || (m.archived === 0 && !this.checks.gone(m.id))) this.turns.push({ ...m, fell, hash: ctx.store.row(m.id)?.content_hash ?? "" });
      }
      if (m.archived === 0 && m.source !== "episode") this.light.set(m.id, { at: m.created_at ?? 0, day: m.birth_day, chars: m.body.length });
      const own = known !== null && m.at < known.at ? known.said.has(m.id) : soundsConfided(wordsOf(m));
      if (own) said.push(m.id);
      const at = flagged.has(m.id) ? Infinity : m.at;
      this.requests.add(m, at, own);
      if (this.checks.confided(m.id, { own, later: m.later })) this.confidences.add({ id: m.id, text: wordsOf(m), at, subjects: aboutWhom(ctx.store, m.id) });
    }
    this.mine = mine;
    ctx.store.setMeta(CARDS_READ_KEY, JSON.stringify({ rules: CONFIDED_RULES, at: this.at, said }));
  }

  /** Would this text give away something told in confidence? */
  givenAway(text: string, person: string, names: ReadonlySet<string>): boolean {
    return this.confidences.givesAway(tellingWords(text, names), person);
  }

  /** The confidences and requests told after `since` that may cover this: `text` for what it says, `id` for the memories behind it. */
  causes(id: string, text: string, person: string, names: ReadonlySet<string>, since: number): string[] {
    return [...new Set([...this.confidences.mayCover(tellingWords(text, names), person, names, since), ...this.requests.covering(standsOn(this.store, id), person, since)])];
  }

  /** Is each of these over it only as a request that said "that", and none by its words? */
  onlyAsked(id: string, person: string, names: ReadonlySet<string>, by: readonly string[]): boolean {
    const row = this.store.row(id);
    if (row === undefined || by.length === 0) return false;
    const words = new Set(this.confidences.mayCover(tellingWords(isCardFact(row) ? row.body : cardTitle(row), names), person, names, -1));
    const asked = new Set(this.requests.covering(standsOn(this.store, id), person, -1));
    return by.every((c) => asked.has(c) && !words.has(c));
  }

  /** May it be listed for the night to keep the cards clear of? Not one deleted, nor of a folder kept shut. */
  listable(id: string): boolean {
    return !this.closed.has(id) && !this.checks.gone(id);
  }

  /** What a confidence says, whole, as the night may be shown it when it raised a doubt; null when it can't be. */
  whole(id: string): string | null {
    const row = this.store.row(id);
    if (row === undefined || !this.listable(id)) return null;
    const said = held(row);
    return said.length <= CARDS_TUNABLES.CONFIDED_CAUSE ? said : null;
  }

  /** What tells of an ending, as much of it as fits; null when it can't be shown. */
  tells(id: string): string | null {
    const row = this.store.row(id);
    return row === undefined || !this.listable(id) || this.checks.confided(id) ? null : flat(wordsOf(row)).slice(0, CARDS_TUNABLES.CONFIDED_CAUSE);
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
function everyone(ctx: CardsContext, night: Night): Known[] {
  const { store } = ctx;
  const owner = new Set(ownerNames(store));
  const core = ownerCoreId(store);
  const mine = night.mine;
  // MY OWN NAME, as my page says it: I have a page, not a card.
  const me = new Set([...(ctx.page() ?? "").matchAll(/\b(?:I'm|I’m|I am|[Mm]y name is|[Cc]alls? me|[Cc]alled me)\s+(\p{Lu}[\p{L}-]+)(?!['’]s)/gu)].map((m) => (m[1] as string).toLowerCase()));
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
      continue;
    }
    if (me.has(meta["name"].trim().toLowerCase())) continue;
    const aliases = Array.isArray(meta["aliases"]) ? meta["aliases"].filter((x): x is string => typeof x === "string") : [];
    others.push({ id, name: meta["name"].trim(), aliases, names: nameWords(row), memories });
  }
  const name = ctx.ownerName?.() ?? "the owner";
  return [{ id: OWNER_CARD_ID, name, aliases: [], names: new Set([...owner].flatMap((n) => n.split(/\s+/u))), memories: [...mine] }, ...others];
}

function saveRecord(store: Store, person: string, r: CardRecord): void {
  store.setMeta(`${PERSON_CARD_PREFIX}${person}`, JSON.stringify(r));
}

/** HELD BY A GUESS, for a night to say: "he died on Sunday", and they were the last one named. Never "died", nor out of sight, by that alone. */
function guessedOf(over: Ending | null, id: string, hash: string): Ending {
  const was = over?.sure === false ? over : null;
  return { ...carried(over), ...(was ?? {}), how: was?.how ?? "held", sure: false, at: { ...(was?.at ?? {}), [id]: hash } };
}

/** What was told since this record was last looked at and may be a loss: it waits, whatever else is on the card. */
function toldSince(store: Store, night: Night, id: string, r: CardRecord, names: ReadonlySet<string>, owners: ReadonlySet<string>): Ending | null {
  let { over } = r;
  if (names.size === 0) return over;
  const whom = { names, role: r.role?.is ?? null, owners };
  for (const m of night.turns) {
    const { fell, hash } = m;
    if (!fell && m.at > r.checkedAt && mayGuess({ over }, m, id, whom, hash) !== null) over = guessedOf(over, m.id, hash);
    if ((fell ? (m.created_at ?? 0) : m.at) <= r.checkedAt || !mayMean(wordsOf(m), { ...whom, before: m.before })) continue;
    const how = lossIn({ over }, m, whom, hash);
    if (how === null) continue;
    const was = over?.sure === false ? over : null;
    // Changed or deleted before any night read it: what stands now is what the night is shown, and it holds as one that was read.
    const moved = fell || night.checks.sourcesBlocked([m.id], { [m.id]: hash }) === "source-corrected";
    const now = moved ? standsNow(store, night, { [m.id]: hash }) : { [m.id]: hash };
    const from = moved ? Math.max(was?.heldAt ?? 0, m.created_at ?? 0) : was?.heldAt;
    over = { ...carried(over), ...earlierOf(over), ...(was?.doubted === undefined ? {} : { doubted: was.doubted }), ...(Object.keys(now).length === 0 ? { gone: true } : {}), ...(from === undefined ? {} : { heldAt: from }), how: moved ? (was?.how === "died" || was?.how === "held" ? "died" : how) : heldAs(was, how, wordsOf(m), { ...whom, before: m.before }), sure: false, at: { ...(was?.at ?? {}), ...now }, ...(was?.known === true || moved ? { known: true } : {}), ...(was?.since === undefined ? {} : { since: was.since }) };
  }
  return over;
}

/**
 * WHAT NO LONGER STANDS COMES OFF EVERY CARD, with no model: its sources are
 * read again. And what a confidence told since the last look may cover goes in
 * doubt (`person-card.ts#CardRecord.doubt`): off the card, for the night to say.
 * `kept`: what tonight's answer already said may stay, and over which of them.
 */
export function sweepCards(ctx: Pick<CardsContext, "store" | "closed">, night: Night = new Night(ctx), kept: Readonly<Record<string, readonly string[]>> = {}): number {
  const { store } = ctx;
  forgetErased(store);
  let off = 0;
  // WHO THE OWNER ASKED TO LEAVE OUT, or said may be spoken of again: from every memory that stands, also of someone with no card yet.
  const owners = ownerWords(store);
  const core = ownerCoreId(store);
  const turns = night.turns.filter((m) => !m.fell);
  const marks = outOfSight(store);
  const onCards = cardPeople(store).filter((id) => id !== OWNER_CARD_ID);
  type Turn = Night["turns"][number];
  const told = new Map<string, readonly Turn[]>(onCards.map((id) => [id, turns]));
  for (const m of turns) for (const id of store.subjectsOf(m.id)) if (id !== core && !onCards.includes(id)) told.set(id, [...(told.get(id) ?? []), m]);
  for (const [id, said] of told) {
    const row = store.row(id);
    if (row === undefined || row.type !== "schema") continue;
    // What a command or a night set stands, with what was said after it; the rest is read anew.
    const mark = marks[id];
    const whom = { names: nameWords(row), role: cardRecord(store, id).role?.is ?? null, owners };
    const about = said.filter((m) => mayMean(wordsOf(m), { ...whom, before: m.before }));
    const now = outAfter(store, mark?.from === undefined || mark.by === "night" ? mark : undefined, about, whom);
    if (now !== undefined && JSON.stringify(now) !== JSON.stringify(mark)) setOut(store, id, now);
    // A LOSS of someone with no card of their own, spoken of on another's: a record, so a night is asked.
    if (onCards.includes(id) || night.lastLook === null) continue;
    const rec = cardRecord(store, id);
    for (const m of said) {
      const lost = m.at <= night.lastLook ? null : lossIn(rec, m, { names: nameWords(row), owners }, m.hash);
      if (lost === null || !spokenOf(store, id)) continue;
      saveRecord(store, id, { ...rec, over: { ...answered(rec.over), ...earlierOf(rec.over), how: heldAs(null, lost, wordsOf(m), { names: nameWords(row), owners }), sure: false, at: { [m.id]: m.hash } }, checkedAt: night.at });
      break;
    }
  }
  for (const person of cardPeople(store)) {
    const r = cardRecord(store, person);
    const names = person === OWNER_CARD_ID ? new Set<string>() : nameWords(store.row(person));
    const again = new Set<string>();
    const doubt = new Set(r.doubt);
    const why = new Map(Object.entries(r.why));
    const standing = (id: string, text: string): void => {
      const by = night.causes(id, text, person, names, r.checkedAt).filter((c) => kept[id]?.includes(c) !== true);
      if (by.length === 0) return;
      doubt.add(id);
      why.set(id, [...new Set([...(why.get(id) ?? []), ...by])]);
    };
    const facts = r.facts.filter((id) => {
      const row = store.row(id);
      const blocked = night.checks.factBlocked(id) !== null || row === undefined || night.givenAway(row.body, person, names);
      if (!blocked) {
        standing(id, row.body);
        return true;
      }
      for (const s of cardFactOf(row)?.sources ?? []) again.add(s);
      if (row !== undefined && row.archived === 0) store.archive(id, CARD_FACT_REASON);
      off += 1;
      return false;
    });
    const best = r.best.filter((b) => {
      const row = store.row(b.id);
      if (row === undefined || night.checks.bestBlocked(b.id) !== null || night.givenAway(cardTitle(row), person, names)) return false;
      standing(b.id, cardTitle(row));
      return true;
    });
    const role = r.role !== null && relationStands(night.checks, r.role.at) ? r.role : null;
    if (role === null && r.role !== null) for (const s of Object.keys(r.role.at)) again.add(s);
    const on = new Set([...facts, ...best.map((b) => b.id)]);
    // AN ENDING OUTLIVES ITS MEMORY (decision 21): changed, replaced or deleted, the card waits for a night to read it again.
    let over: Ending | null = r.over;
    if (over !== null && over.how !== "no" && lostIts(night.checks, over.at)) {
      const lost = Object.entries(over.at).filter(([id, hash]) => Object.keys(standsNow(store, night, { [id]: hash })).length === 0).map(([id]) => store.row(id)?.created_at ?? 0);
      over = { ...over, sure: false, at: standsNow(store, night, over.at), ...(lost.length > 0 ? { gone: true, heldAt: Math.max(over.heldAt ?? 0, ...lost) } : {}) };
    }
    // A guess at a request that was only for a while, and the while is over.
    const past = guessOver(store, over, { names, role: role?.is ?? null, owners });
    if (over !== null && past.length > 0) {
      const at = Object.fromEntries(Object.entries(over.at).filter(([x]) => !past.includes(x)));
      const cleared = { ...(over.cleared ?? {}), ...Object.fromEntries(past.map((x) => [x, over?.at[x] as string])) };
      over = Object.keys(at).length > 0 ? { ...over, at, cleared } : { how: "no", sure: true, at: cleared };
    }
    // And one told since waits, showing nothing.
    over = toldSince(store, night, person, { ...r, over }, names, owners);
    saveRecord(store, person, { ...r, over, facts, best, role, doubt: [...doubt].filter((id) => on.has(id)), why: Object.fromEntries([...why].filter(([id]) => on.has(id))), read: r.read.filter((id) => !again.has(id) && store.row(id) !== undefined), checkedAt: night.at });
  }
  // THE RULE FOLLOWS THE PERSON (decision 23): what other cards said of them before the loss was read comes off, and is read again.
  const quiet = new Map([...quietPeople(store)].filter(([, q]) => q.state === "died" || q.state === "ended"));
  if (quiet.size > 0) {
    for (const person of cardPeople(store)) {
      const r = cardRecord(store, person);
      const gone = r.facts.filter((id) => {
        const row = store.row(id);
        return row !== undefined && speaksOfQuiet(store, quiet, person, row.body, { from: cardFactOf(row)?.sources ?? [], at: row.created_at ?? 0, best: false }) !== null;
      });
      if (gone.length === 0) continue;
      const again = new Set(gone.flatMap((id) => cardFactOf(store.row(id))?.sources ?? []));
      for (const id of gone) if (store.row(id)?.archived === 0) store.archive(id, CARD_FACT_REASON);
      off += gone.length;
      saveRecord(store, person, { ...r, facts: r.facts.filter((id) => !gone.includes(id)), doubt: r.doubt.filter((id) => !gone.includes(id)), why: Object.fromEntries(Object.entries(r.why).filter(([id]) => !gone.includes(id))), read: r.read.filter((id) => !again.has(id)) });
    }
  }
  return off;
}

/**
 * NO PRINT OF AN ERASED MEMORY'S WORDS STAYS WITH THE CARDS (2026-12-23), nothing to check a guess against: that and
 * its id come out of every record and every night's before and after. What it held still holds, as one that is gone;
 * a relation stays while another memory tells it, and a doubt it raised is judged once more without it. `also`: the one about to go. Cleans what older records kept, too.
 */
function forgetErased(store: Store, also: string | null = null): void {
  const known = new Map<string, boolean>();
  const erased = (id: string): boolean => {
    if (id === also) return true;
    if (!known.has(id)) {
      const row = store.row(id);
      known.set(id, row !== undefined && row.body === "" && row.content_hash === "");
    }
    return known.get(id) === true;
  };
  const cut = <V>(m: Readonly<Record<string, V>>): Record<string, V> => Object.fromEntries(Object.entries(m).filter(([id]) => !erased(id)));
  /** Why something was in doubt: that there was a reason, and no longer which. */
  const causes = (m: Readonly<Record<string, readonly string[]>>): Record<string, readonly string[]> => Object.fromEntries(Object.entries(m).filter(([id]) => !erased(id)).map(([id, by]) => [id, [...new Set(by.map((x) => (erased(x) ? ERASED_CAUSE : x)))]]));
  const clean = <T extends CardThen>(was: T): T => {
    const some = was.best.some((b) => erased(b.id)) || was.doubt.some(erased) || Object.entries(was.why).some(([id, by]) => erased(id) || by.some(erased));
    const c = some ? { ...was, best: was.best.filter((b) => !erased(b.id)), doubt: was.doubt.filter((x) => !erased(x)), why: causes(was.why) } : was;
    const o = c.over ?? null;
    const told = c.role === null ? {} : cut(c.role.at);
    const role = c.role === null || Object.keys(told).length === Object.keys(c.role.at).length ? c.role : Object.keys(told).length === 0 ? null : { ...c.role, at: told };
    if (o === null || !Object.keys({ ...o.at, ...o.cleared, ...o.doubted }).some(erased)) return role === c.role ? c : { ...c, role };
    const lost = Object.keys(o.at).filter(erased);
    const { cleared, doubted, ...rest } = o;
    const left = { cleared: cut(cleared ?? {}), doubted: cut(doubted ?? {}) };
    const held = o.how === "no" || lost.length === 0 ? {} : { sure: false, gone: true as const, heldAt: Math.max(o.heldAt ?? 0, ...lost.map((id) => store.row(id)?.created_at ?? 0)) };
    const over: Ending = { ...rest, ...held, at: cut(o.at), ...(Object.keys(left.cleared).length === 0 ? {} : { cleared: left.cleared }), ...(Object.keys(left.doubted).length === 0 ? {} : { doubted: left.doubted }) };
    return { ...c, role, over };
  };
  for (const id of cardPeople(store)) {
    const r = cardRecord(store, id);
    const now = clean(r);
    const read = now.read.filter((x) => !erased(x));
    if (now !== r || read.length < now.read.length) saveRecord(store, id, { ...now, read });
  }
  // Decision 24's own: what each night read and answered for, and the last ask.
  for (const [key] of store.metaWithPrefix(HOLD_PREFIX)) {
    const id = key.slice(HOLD_PREFIX.length);
    const h = holdRecord(store, id);
    if ([...Object.keys(h.read), ...Object.keys(h.says), ...Object.keys(h.asked ?? {}), ...h.maybe].some(erased)) saveHold(store, id, { read: cut(h.read), says: cut(h.says), ...(h.asked === undefined ? {} : { asked: cut(h.asked) }), maybe: h.maybe.filter((x) => !erased(x)) });
  }
  store.updateMeta(CARDS_ASK_KEY, (v) => {
    if (v === undefined || v === null) return null;
    try {
      const ask = JSON.parse(v) as AskRecord;
      return JSON.stringify({ ...ask, ...(ask.hash === undefined ? {} : { hash: cut(ask.hash) }), people: Object.fromEntries(Object.entries(ask.people).map(([id, p]) => [id, p.asks === undefined ? p : { ...p, asks: cut(p.asks) }])), ...(ask.again === undefined ? {} : { again: Object.fromEntries(Object.entries(ask.again).map(([id, l]) => [id, cut(l)])) }) } satisfies AskRecord);
    } catch {
      // Unreadable, so it answers for nothing.
      return null;
    }
  });
  for (const { run, night } of cardNights(store)) {
    const side = (m: CardsNight["before"]): CardsNight["before"] => Object.fromEntries(Object.entries(m).map(([id, c]) => [id, { ...clean(c), ...(c.read === undefined ? {} : { read: c.read.filter((x) => !erased(x)) }) }]));
    const ids = (l: readonly string[] | undefined): readonly string[] => (l ?? []).filter((x) => !erased(x));
    const now = { ...night, before: side(night.before), after: side(night.after), kept: causes(night.kept), dropped: causes(night.dropped), ...(night.confided === undefined ? {} : { confided: ids(night.confided) }), ...(night.requests === undefined ? {} : { requests: ids(night.requests) }), ...(night.held === undefined ? {} : { held: Object.fromEntries(Object.entries(night.held).map(([id, h]) => [id, { read: cut(h.read), says: cut(h.says), was: cut(h.was) }])) }) };
    if (JSON.stringify(now) !== JSON.stringify(night)) store.setMeta(`${CARDS_NIGHT_PREFIX}${run}`, JSON.stringify(now satisfies CardsNight));
  }
}

/**
 * A MEMORY IS ABOUT TO BE ERASED (2026-12-23), its words still there. If it is
 * why someone's card waits, and no night has read it, the card goes on waiting
 * with nothing kept of what it said: whether it hurt or was wrong, quiet is
 * safe. What a night has read of a death stays as it read it.
 */
export function holdForErased(store: Store, memoryId: string): void {
  try {
    keepHeld(store, memoryId);
  } finally {
    forgetErased(store, memoryId);
  }
}

function keepHeld(store: Store, memoryId: string): void {
  const row = store.row(memoryId);
  if (row === undefined || row.type !== "memory" || row.body === "" || !maySayTurn(wordsOf(row))) return;
  const cards = cardPeople(store);
  const owners = ownerWords(store);
  for (const [id, q] of quietPeople(store)) {
    const r = cardRecord(store, id);
    // Read as a death, it stays as read. After a parting, a death told since is news.
    if (q.read && (r.over?.how === "died" || !q.loss.includes(memoryId))) continue;
    const guess = r.over !== null && r.over.how !== "no";
    const words = guess && looksLikeLoss(wordsOf(row), { names: q.names, role: r.role?.is ?? null, owners }) !== null;
    if (!q.loss.includes(memoryId) && !words) continue;
    if (!cards.includes(id) && !spokenOf(store, id)) continue;
    const { [memoryId]: _gone, ...at } = r.over?.at ?? {};
    // Always written down, whatever else holds them: a "no" to that one must not let go of this. When, and that it was; no word of it.
    const died = looksLikeLoss(wordsOf(row), { names: q.names, role: r.role?.is ?? null, owners }) !== "ended";
    const was = guess ? (r.over as Ending) : null;
    const how = was === null || Object.keys(at).length === 0 ? "held" : died ? "died" : was.how;
    const over: Ending = { ...(was ?? answered(r.over)), how, sure: false, at, gone: true, heldAt: store.now() };
    saveRecord(store, id, { ...r, over, checkedAt: cards.includes(id) ? r.checkedAt : store.now() });
  }
}

/** Is this person named in a fact on anybody's card? */
function spokenOf(store: Store, id: string): boolean {
  const q = new Map([[id, { state: "out" as const, names: nameWords(store.row(id)), since: 0, why: [], read: false, loss: [], held: false }]]);
  return cardPeople(store).some((p) => cardRecord(store, p).facts.some((f) => speaksOfQuiet(store, q, p, store.row(f)?.body ?? "", { from: cardFactOf(store.row(f))?.sources ?? [], at: 0, best: false }) !== null));
}

/** What told of an ending, as it stands now: reworded, the same memory; replaced, the newer one; deleted, nothing. One told in confidence stays named here, for the owner's own list; the night isn't shown it. */
function standsNow(store: Store, night: Night, at: SourcesAt): SourcesAt {
  const out: Record<string, string> = {};
  for (const id of Object.keys(at)) {
    const now = standing(store, id);
    const row = store.row(now);
    if (row !== undefined && !night.checks.gone(now)) out[now] = row.content_hash;
  }
  return out;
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
  const waiting: { who: Known; unread: string[]; doubt: boolean; news: News[]; asks: News[]; rank: number }[] = [];
  // DECISION 24: whoever is held first, those with a place at the start before the rest, by what each memory says now; the owner beside them.
  const hold = holding(store);
  const holds = hold ? holdsAt(store, night) : null;
  const carded = new Set(holds?.carded());
  const seats = hold ? seatOrder(store, SEATS.RECENT_DAYS, SEATS.PEOPLE) : [];
  const from = startFrom(store);
  for (const who of everyone(ctx, night)) {
    const r = cardRecord(store, who.id);
    const then = hold && who.id !== OWNER_CARD_ID ? holdRecord(store, who.id).read : null;
    const words = then === null ? null : new Map(store.memoriesNamingAs(who.id).map((m) => [m.id, m.hash]));
    const read = new Set(then === null ? r.read : Object.keys(then).filter((id) => then[id] === words?.get(id)));
    const news = carded.has(who.id) ? (holds?.toAnswer(who.id) ?? []) : [];
    const asks = toAsk(news, who, night);
    const unread = who.memories.filter((id) => !read.has(id) && (night.light.get(id)?.chars ?? Infinity) <= T.MEMORY_CHARS);
    // Only one whose reason can be shown: what a closed folder holds would have them asked about every night.
    if (isOut(store, who.id)) continue;
    const newest = Math.max(0, ...unread.map((id) => night.light.get(id)?.at ?? 0));
    const doubt = r.who !== "no" && r.over?.sure === false && (r.over.asked === undefined || (r.over.asks ?? 0) < T.ASK_HELD || newest > r.over.asked || night.at - r.over.asked >= T.ASK_HELD_MS) || r.who !== "no" && r.over?.sure === true && r.over.doubted !== undefined || r.who !== "no" && r.doubt.some((x) => (r.why[x] ?? []).length > 0 && (r.why[x] ?? []).every((c) => c === ERASED_CAUSE || night.whole(c) !== null));
    if (!doubt && unread.length === 0 && asks.length === 0) continue;
    // One with a card already is asked about again as anyone is: a single "no" may be a slip.
    if (r.who === "no" && r.facts.length + r.best.length === 0 && unread.length < T.ASK_AGAIN) continue;
    // A card with something in doubt first, then the people of the last days, then whoever has most nobody has read.
    const recent = unread.filter((id) => day - (night.light.get(id)?.day ?? 0) < T.RECENT_DAYS).length;
    const usual = (doubt ? 1_000 : 0) + recent * 3 + Math.min(unread.length, 30);
    const seat = seats.indexOf(who.id);
    // Held by what a night can settle. What was told longest ago holds nobody, so it is read when no one waits.
    const waits = hold && carded.has(who.id) && (doubt || asks.length > 0 || news.some((n) => n.plain));
    // A POSSIBLE LOSS FIRST, whoever it is of: before anyone held by a confidence or by news.
    const grave = waits && (r.over?.sure === false && doubt || asks.some((n) => n.grave));
    // And what last night was asked and left unanswered before that: only an answer releases it.
    const skipped = waits && news.some((n) => n.skipped);
    waiting.push({ who, unread, doubt, news, asks, rank: who.id === OWNER_CARD_ID ? Infinity : waits ? (skipped ? 6_000_000 : 0) + (grave ? 3_000_000 : 0) + (seat >= 0 ? 2_000_000 - seat : 1_000_000 + usual) : usual });
  }
  waiting.sort((a, b) => b.rank - a.rank || (a.who.id < b.who.id ? -1 : 1));
  // Only now is each memory looked at closely, for as many people as a night asks about.
  const newer = (a: string, b: string): number => (night.light.get(b)?.at ?? 0) - (night.light.get(a)?.at ?? 0) || (a < b ? -1 : 1);
  const tonight: { who: Known; unread: MemoryRow[]; seen: MemoryRow[]; first: MemoryRow[]; asks: readonly News[] }[] = [];
  const keysOf = (id: string): ReadonlySet<string> => new Set(holds === null || carded.has(id) ? holdRecord(store, id).keys : holds.keys(id));
  for (const { who, unread, doubt, news, asks } of waiting) {
    if ((hold ? tonight.filter((p) => p.who.id !== OWNER_CARD_ID) : tonight).length >= T.PEOPLE) break;
    const usable = (ids: readonly string[]): MemoryRow[] => {
      const out: MemoryRow[] = [];
      for (const id of ids) {
        if (out.length >= T.LOOK) break;
        const row = store.row(id);
        if (night.original(row) && (who.id === OWNER_CARD_ID || clearlyAbout(wordsOf(row), who.name, who.aliases)) && !night.givenAway(row.body, who.id, who.names)) out.push(row);
      }
      return out;
    };
    const key = keysOf(who.id);
    const skipped = new Set(news.filter((n) => n.skipped).map((n) => n.id));
    const fresh = usable([...unread].sort((a, b) => Number(skipped.has(b)) - Number(skipped.has(a)) || Number(key.has(b)) - Number(key.has(a)) || newer(a, b)));
    const mine = new Set(who.memories);
    const seen = usable(cardRecord(store, who.id).read.filter((id) => mine.has(id) && night.light.has(id)));
    if (!doubt && asks.length === 0 && (fresh.length === 0 || (fresh.length + seen.length < T.MIN_MEMORIES && !carded.has(who.id)))) continue;
    // With no card yet, what will hold them once there is one.
    const holds = new Set(news.filter((n) => n.plain).map((n) => n.id));
    const first = !hold || who.id === OWNER_CARD_ID ? [] : fresh.filter((r) => (carded.has(who.id) ? holds.has(r.id) : (night.light.get(r.id)?.at ?? 0) > from || key.has(r.id)));
    tonight.push({ who, unread: fresh, seen, first, asks });
  }
  // Whoever comes first is asked about first.
  const asks = new Map(askedTonight(tonight.map((p) => p.asks)).map((a, i) => [tonight[i]?.who.id ?? "", a]));
  // Whoever has least to read first, so what they leave goes to who has most.
  const size = (rows: readonly MemoryRow[]): number => rows.reduce((n, r) => n + wordsOf(r).length + 60, 0);
  if (hold) tonight.sort((a, b) => size(a.unread) - size(b.unread));
  const people: CardsPerson[] = [];
  let room = T.ROOM_CHARS;
  // WHAT HOLDS SOMEONE IS READ BEFORE WHAT DOESN'T, everybody's: only then what is older, or the owner's.
  const early = new Map<string, MemoryRow[]>();
  const held = tonight.filter((p) => p.first.length > 0).sort((a, b) => size(a.first) - size(b.first));
  for (const [i, p] of held.entries()) {
    let share = Math.floor(room / (held.length - i));
    const rows: MemoryRow[] = [];
    for (const row of p.first) {
      const cost = size([row]);
      if (cost > share) continue;
      share -= cost;
      room -= cost;
      rows.push(row);
    }
    early.set(p.who.id, rows);
  }
  for (const [i, p] of tonight.entries()) {
    let share = Math.floor(room / (tonight.length - i));
    // Their own words first, then the strongest; half the places to the newest.
    const powers = new Map([...p.unread, ...p.seen].map((row) => [row.id, power(row)]));
    const by = (a: MemoryRow, b: MemoryRow): number => (powers.get(b.id) ?? 0) - (powers.get(a.id) ?? 0);
    const strong = [...p.unread].sort((a, b) => Number(b.said_by === "owner") - Number(a.said_by === "owner") || by(a, b) || (a.id < b.id ? -1 : 1));
    const newest = [...p.unread].sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0) || (a.id < b.id ? -1 : 1));
    const shown = new Set<string>((early.get(p.who.id) ?? []).map((row) => row.id));
    const show = (row: MemoryRow | undefined, room_: number): boolean => {
      if (row === undefined || shown.has(row.id)) return false;
      const cost = wordsOf(row).length + 60;
      if (cost > room_) return false;
      shown.add(row.id);
      share -= cost;
      room -= cost;
      return true;
    };
    // BEST MEMORIES ARE CHOSEN FROM THEIR WHOLE TEXT, conditions and all: the ones there now, and a few an
    // earlier night read, are shown again. Moments, not tasks, by strength, feeling, use and newness in turn.
    const moment = (r: MemoryRow): boolean => r.body.length <= T.MEMORY_CHARS && r.about !== "work" && r.status !== "planned" && r.status !== "proposed" && r.status !== "asked" && !night.givenAway(cardTitle(r), p.who.id, p.who.names);
    const record = cardRecord(store, p.who.id);
    const seen = p.seen.filter(moment);
    const lists = [
      [...seen].sort(by),
      seen.filter((r) => felt(r) > 0).sort((a, b) => felt(b) - felt(a)),
      seen.filter((r) => store.physicsOf(r.id).uses > 0).sort((a, b) => store.physicsOf(b.id).uses - store.physicsOf(a.id).uses),
      seen.filter((r) => day - r.birth_day < T.RECENT_DAYS).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0)),
    ];
    const kept = share * (1 - T.AGAIN_SHARE);
    const news = (): void => {
      for (let k = 0; k < p.unread.length; k += 1) for (const row of [newest[k], strong[k]]) show(row, share);
    };
    // Where unread news holds a card, it goes before what was read already.
    if (hold) news();
    // HELD: what was told since is what may settle it, read before or not.
    if (record.over?.sure === false || record.over?.doubted !== undefined) for (const r of [...p.seen].sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0)).slice(0, T.AGAIN)) show(r, share);
    for (const b of record.best) show(seen.find((r) => r.id === b.id), share - kept);
    for (let k = 0, n = 0; k < seen.length && n < T.AGAIN; k += 1) for (const l of lists) if (n < T.AGAIN && show(l[k], share - kept)) n += 1;
    if (!hold) news();
    const best = [...p.seen, ...p.unread].filter((r) => shown.has(r.id) && moment(r)).map((r) => r.id);
    people.push({ id: p.who.id, name: p.who.name, aliases: p.who.aliases, shown: [...shown], best, ...((asks.get(p.who.id) ?? []).length === 0 ? {} : { asks: Object.fromEntries((asks.get(p.who.id) ?? []).map((n) => [n.id, n.row.content_hash])) }) });
  }
  return { on: true, people };
}

/** The seats at a start (`person-cards-show.ts#CARD_LIMITS`), as the night needs them. */
const SEATS = { PEOPLE: 5, RECENT_DAYS: 28 } as const;

const holdsAt = (store: Store, night: Night): Holds => new Holds(store, { closed: night.closed, givenAway: (text, person, names) => night.givenAway(text, person, names) });

/** What a night can be asked of someone: not answered for yet, or answered other than "nothing" and something newer told since. What holds them first, then those never answered. */
function toAsk(news: readonly News[], who: Known, night: Night): News[] {
  const told = (since: number): boolean => who.memories.some((id) => (night.light.get(id)?.at ?? 0) > since) || news.some((n) => (n.row.created_at ?? 0) > since);
  return news
    .filter((n) => !n.plain && night.listable(n.id) && wordsOf(n.row).length + 60 <= HOLD_LIMITS.ASK_CHARS && (n.said === null || told(n.said.at)))
    .sort((a, b) => Number(b.skipped) - Number(a.skipped) || Number(b.grave) - Number(a.grave) || Number(a.secret) - Number(b.secret) || Number(a.said !== null) - Number(b.said !== null) || (b.row.created_at ?? 0) - (a.row.created_at ?? 0));
}

/** As many of those as fit, one for each person in turn. */
function askedTonight(lists: readonly (readonly News[])[]): News[][] {
  const out: News[][] = lists.map(() => []);
  let room: number = HOLD_LIMITS.ASK_CHARS;
  const most = Math.max(0, ...lists.map((l) => l.length));
  for (let k = 0; k < most; k += 1) {
    for (const [i, l] of lists.entries()) {
      const n = l[k];
      const cost = n === undefined ? Infinity : wordsOf(n.row).length + 60;
      if (n === undefined || cost > room) continue;
      room -= cost;
      out[i]?.push(n);
    }
  }
  return out;
}

/**
 * WHERE THE START'S CARDS STAND, kept by each night while they are switched on:
 * since when, and who may be meant by a name nobody's memory was linked by.
 */
function noteStart(store: Store, night: Night): void {
  if (!holding(store)) return;
  const was = cardsStart(store);
  const since = was.since ?? startFrom(store);
  const holds = new Holds(store, { closed: night.closed, givenAway: (text, person, names) => night.givenAway(text, person, names), texts: store.memoryTextsForCards().filter((m) => m.archived === 0) });
  for (const id of holds.carded()) {
    const r = holdRecord(store, id);
    // Noted once, it stays until it is answered for or linked: the event an unlinked update was found by isn't kept for good.
    const maybe = [...new Set([...holds.unlinked(id, nameWords(store.row(id))), ...r.maybe.filter((x) => store.subjectsOf(x).length === 0)])].filter((x) => r.says[x]?.says !== "nothing" || r.says[x]?.hash !== store.row(x)?.content_hash);
    const newest = maybe.sort((a, b) => (store.row(b)?.created_at ?? 0) - (store.row(a)?.created_at ?? 0) || (a < b ? -1 : 1)).slice(0, HOLD_LIMITS.MAYBE).sort();
    // Chosen once: the same ones hold until they are read, whatever is felt or put away later.
    const keys = r.keys ?? holds.keys(id);
    if (JSON.stringify([newest, keys]) !== JSON.stringify([r.maybe, r.keys])) saveHold(store, id, { ...r, maybe: newest, keys });
  }
  store.setMeta(CARDS_START_KEY, JSON.stringify({ since, looked: night.at }));
}

/** The sweep, then: is there anyone to ask about? With the switch off, no, and nothing is read or written. */
export function cardsDue(ctx: CardsContext): boolean {
  if (cardsWriting(ctx.store) !== "on") return false;
  const night = new Night(ctx);
  sweepCards(ctx, night);
  noteStart(ctx.store, night);
  return cardsBundle(ctx, night).people.length > 0;
}

/** The ask, with what it showed kept under the run so the answer is bounded by it. */
export function askCards(ctx: CardsContext, run: string): { readonly on: boolean; readonly people: number; readonly read: string } {
  const { store } = ctx;
  if (cardsWriting(store) !== "on") return { on: false, people: 0, read: "Person cards are switched off. Nothing to do." };
  if (store.getMeta(`${CARDS_NIGHT_PREFIX}${run}`) !== undefined) return { on: true, people: 0, read: "Tonight's cards are already written." };
  const night = new Night(ctx);
  let bundle = cardsBundle(ctx, night);
  const beside = confidedList(ctx, bundle, night);
  let read = renderCards(ctx, bundle, night, beside);
  // ONE TOOL RESULT: what doesn't fit isn't shown, and isn't counted as read. The person with most gives up the last.
  while (wireChars(read) > CARDS_TUNABLES.WIRE_CHARS) {
    const most = bundle.people.reduce((a, b) => (b.shown.length > a.shown.length ? b : a));
    if (most.shown.length === 0) {
      const asked = bundle.people.reduce((a, b) => (Object.keys(b.asks ?? {}).length > Object.keys(a.asks ?? {}).length ? b : a));
      const fewer = Object.entries(asked.asks ?? {}).slice(0, -1);
      if (Object.keys(asked.asks ?? {}).length === 0) break;
      bundle = { ...bundle, people: bundle.people.map((p) => (p === asked ? { ...p, asks: Object.fromEntries(fewer) } : p)) };
      read = renderCards(ctx, bundle, night, beside);
      continue;
    }
    bundle = { ...bundle, people: bundle.people.map((p) => (p === most ? { ...p, shown: p.shown.slice(0, -1), best: p.best.filter((id) => id !== p.shown.at(-1)) } : p)) };
    read = renderCards(ctx, bundle, night, beside);
  }
  store.setMeta(CARDS_ASK_KEY, JSON.stringify({ run, at: night.at, people: Object.fromEntries(bundle.people.map((p) => [p.id, { shown: p.shown, best: p.best, told: tellsOf(store, p.id).filter((x) => beside.seen.includes(x) || wholeTell(night, x) !== null), ...(p.asks === undefined ? {} : { asks: p.asks }) }])), seen: beside.seen, heard: beside.heard, elsewhere: beside.elsewhere, hash: Object.fromEntries(bundle.people.flatMap((p) => p.shown).map((id) => [id, store.row(id)?.content_hash ?? ""])) } satisfies AskRecord));
  return { on: true, people: bundle.people.length, read };
}

function saidWords(v: SaidBy | null, owner: string): string {
  return v === "owner" ? `${owner} said` : v === "self" ? "I said" : v === "inferred" ? "a guess" : "not marked who said it";
}

interface Beside {
  readonly lines: readonly string[];
  readonly seen: readonly string[];
  readonly heard: readonly string[];
  readonly elsewhere: Readonly<Record<string, string>>;
}

/**
 * WHAT MUST STAY OFF, for the night to read beside the cards. First what raised
 * each doubt, and each request that may mean a memory shown tonight, whole;
 * then the other confidences about tonight's people, and the last days', newest
 * first. After them, what the owner said lately of anyone else, or of nobody: a request in
 * words `confided.ts` doesn't know is in there.
 */
function confidedList(ctx: CardsContext, b: CardsBundle, night: Night): Beside {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  if (b.people.length === 0) return { lines: [], seen: [], heard: [], elsewhere: {} };
  const asked = new Set(b.people.map((p) => p.id).filter((id) => id !== OWNER_CARD_ID));
  const lines: string[] = [];
  const seen: string[] = [];
  const done = new Set<string>();
  let room = T.CONFIDED_CHARS;
  const list = (id: string, most: number): boolean => {
    const row = store.row(id);
    if (done.has(id) || row === undefined) return true;
    const said = held(row);
    const line = `- ${id} | ${row.learned_on ?? "no date"} | ${said.slice(0, most)}`;
    if (line.length > room) return false;
    done.add(id);
    room -= line.length;
    lines.push(line);
    if (said.length <= most) seen.push(id);
    return true;
  };
  const first = (id: string): void => {
    if (night.whole(id) !== null) list(id, T.CONFIDED_CAUSE);
  };
  // What holds someone asked about comes before everything: a night that can't see it can't judge it.
  for (const p of b.people) for (const id of tellsOf(store, p.id)) if (night.checks.confided(id)) first(id);
  for (const p of b.people) for (const by of Object.values(cardRecord(store, p.id).why)) by.forEach(first);
  for (const p of b.people) night.requests.covering(p.shown.map((id) => store.row(id)), p.id, 0).forEach(first);
  // OFF THE CARDS OF PEOPLE NOT ASKED ABOUT, for a request that said "that": listed too, so what it didn't mean is back in one night.
  const elsewhere: Record<string, string> = {};
  const others: string[] = [];
  const asks = new Set(night.requests.all.map((q) => q.id));
  let left = T.ELSEWHERE_CHARS;
  for (const person of cardPeople(store)) {
    if (asked.has(person)) continue;
    const r = cardRecord(store, person);
    if (r.who === "no") continue;
    for (const x of r.doubt) {
      const by = r.why[x] ?? [];
      const row = store.row(x);
      if (row === undefined || by.length === 0 || !by.every((c) => asks.has(c))) continue;
      by.forEach(first);
      const line = `- ${x} | on ${person === OWNER_CARD_ID ? "the owner" : flat(store.row(person)?.title ?? "someone")}'s card | ${isCardFact(row) ? flat(row.body) : cardTitle(row)} | IN DOUBT: see ${by.join(", ")}`;
      if (line.length > left || !by.every((c) => seen.includes(c))) continue;
      left -= line.length;
      elsewhere[x] = person;
      others.push(line);
    }
  }
  const since = night.at - T.CONFIDED_DAYS * 86_400_000;
  const rest = night.confidences.all
    .filter((h) => !done.has(h.id) && night.listable(h.id) && (h.at > since || h.subjects.size === 1 || [...h.subjects].some((x) => asked.has(x))))
    .sort((x, y) => y.at - x.at || (x.id < y.id ? -1 : 1));
  let more = rest.length;
  for (const h of rest) {
    if (!list(h.id, T.CONFIDED_ONE)) break;
    more -= 1;
  }
  const out = lines.length === 0 ? [] : ["## Told in confidence, or asked to be held: never on a card, nor anything that hints at it", ...lines, ...(more > 0 ? [`(${String(more)} older, not listed)`] : []), ""];
  // SAID LATELY, of nobody asked about tonight: what is said of them is shown under their name.
  let last = night.at - RECENT_ASK_MS;
  try {
    const at = (JSON.parse(store.getMeta(CARDS_ASK_KEY) ?? "null") as Partial<AskRecord> | null)?.at;
    if (typeof at === "number") last = Math.max(since, at);
  } catch {
    /* unread: the last days */
  }
  const heard: string[] = [];
  const saying: string[] = [];
  room = T.HEARD_CHARS;
  const lately = [...night.light].filter(([id, m]) => m.at > last && m.chars <= T.HEARD_ONE && !done.has(id)).sort((x, y) => y[1].at - x[1].at || (x[0] < y[0] ? -1 : 1));
  for (const [id] of lately) {
    const row = store.row(id);
    if (row === undefined || row.said_by !== "owner" || !night.listable(id) || store.subjectsOf(id).some((x) => asked.has(x))) continue;
    const line = `- ${id} | ${row.learned_on ?? "no date"} | ${flat(row.body)}`;
    if (line.length > room) break;
    room -= line.length;
    heard.push(id);
    saying.push(line);
  }
  if (saying.length > 0) out.push("## Said lately, of nobody below: does any of it ask for something to be held?", ...saying, "");
  if (others.length > 0) out.push("## In doubt on other cards, only for a request that said \"that\": put in the answer's own `keep` what it clearly didn't mean", ...others, "");
  return { lines: out, seen, heard, elsewhere };
}

/** With no ask before it, what counts as said lately. */
const RECENT_ASK_MS = 3 * 86_400_000;

/** What tells of an ending, whole; null when it is longer than a night is shown, or can't be shown. */
function wholeTell(night: Night, id: string): string | null {
  const row = night.store.row(id);
  return row === undefined || flat(wordsOf(row)).length > CARDS_TUNABLES.CONFIDED_CAUSE ? null : night.tells(id);
}

/** What may tell of an ending no night has settled, as a night is shown it: the newest few. */
function tellsOf(store: Store, person: string): string[] {
  const { over } = cardRecord(store, person);
  if (over?.sure !== false) return [];
  const at = (id: string): number => store.row(id)?.created_at ?? 0;
  return Object.keys(over.at).sort((a, b) => at(b) - at(a) || (a < b ? -1 : 1)).slice(0, CARDS_TUNABLES.ENDING_TELLS);
}

/** Which of what someone is shown with is asked about on its own: does it ask that they not be mentioned? What no night has answered for, as it reads now; not my own guess, nor on the owner's card. */
function mentionAsked(store: Store, person: string, p: Pick<AskPerson, "shown" | "asks" | "told">): string[] {
  if (person === OWNER_CARD_ID) return [];
  const { read } = holdRecord(store, person);
  return [...new Set([...p.shown, ...Object.keys(p.asks ?? {}), ...(heldByGuess(cardRecord(store, person).over) ? (p.told ?? []) : [])])].filter((x) => {
    const row = store.row(x);
    return row !== undefined && row.body !== "" && row.said_by !== "inferred" && read[x] !== row.content_hash;
  });
}

/** The notes to ask of this one, "did they die?": each that tells of a death, whoever's, and that no night has read for them. */
function diedAsked(store: Store, person: string, p: Pick<AskPerson, "shown" | "told">): string[] {
  const { over } = cardRecord(store, person);
  if (person === OWNER_CARD_ID || (over?.how === "died" && over.sure)) return [];
  const { read } = holdRecord(store, person);
  return [...new Set([...p.shown, ...(p.told ?? [])])].filter((x) => {
    const row = store.row(x);
    if (row === undefined || row.body === "" || !tellsDeath(wordsOf(row))) return false;
    const held = over !== null && over.how !== "no" && Object.hasOwn(over.at, x);
    return held || (read[x] !== row.content_hash && over?.cleared?.[x] !== row.content_hash);
  });
}

function renderCards(ctx: CardsContext, b: CardsBundle, night: Night, beside: Beside): string {
  if (b.people.length === 0) return "Nobody to write about tonight.";
  const { store } = ctx;
  const owner = ctx.ownerName?.() ?? "the owner";
  const lines: string[] = [...beside.lines];
  const seen = new Set(beside.seen);
  for (const p of b.people) {
    const r = cardRecord(store, p.id);
    lines.push(`## ${flat(p.name)} (id: ${p.id})${p.id === OWNER_CARD_ID ? ", the owner" : p.aliases.length > 0 ? `, also ${p.aliases.map(flat).join(", ")}` : ""}`);
    if (p.id !== OWNER_CARD_ID) lines.push(`So far: ${r.who === null ? "not judged yet" : r.who === "no" ? "judged to need no card" : `${r.who}${r.role === null ? "" : `, ${owner}'s ${r.role.is}`}`}.`);
    if (r.over?.sure === false) {
      const what = r.over.how === "died" ? "DIED" : "ENDED";
      const told = tellsOf(store, p.id);
      const back = 'To bring them back, see `ended` "no" in your instructions: it must name its reason. If you aren\'t sure, leave `ended` out.';
      if (heldByGuess(r.over) && Object.keys(r.over.at).some((x) => store.row(x) !== undefined && mayMean(wordsOf(store.row(x) as MemoryRow), { names: nameWords(store.row(p.id)), role: r.role?.is ?? null }))) lines.push(`HELD: a death or a parting is told here, and it isn't plain whose: more than one person may be meant. Nothing on this card is shown until you say. Say of each, below, whether ${flat(p.name)} died (\`died\`); if it is over between ${flat(p.name)} and ${owner}, say so (\`ended\`). Each one you don't answer still holds.`);
      else if (heldByGuess(r.over)) lines.push(`HELD: told just after ${flat(p.name)} was spoken of, and not plain of whom. It may be about them, about somebody else, or about nothing of the kind, and nothing on this card is shown until you say. If one tells that they have died, or that it is over with ${owner}, say so (\`ended\`). If one isn't about them, or tells of no such thing, name it in \`endedFrom\` with \`ended\` "no". Each one you don't name still holds, and so does one that may ask not to have them mentioned, until you answer that below.`);
      else if (r.over.how === "held") lines.push(`HELD: a memory about them was erased, and nothing on this card is shown. If a memory tells of an ending, say so. ${back}`);
      else if (r.over.known === true) lines.push(`HAD ${what}, as it was told, but ${told.length === 0 ? "the memory that told it is gone" : "the memory that told it was changed"}. Nothing on this card is shown. Say again if it is so (\`ended\`). ${back}${told.length === 0 ? "" : " Or name what it says now, if that plainly takes it back:"}`);
      else lines.push(`MAY HAVE ${what}, or it may be about someone else, or nothing of the kind: nothing on this card is shown until you say. If it is so, say \`ended\`. If one of these, read whole, plainly tells of no such thing, name it with "no"; each one you don't name still holds. ${back}`);
      for (const id of told) {
        const row = store.row(id);
        lines.push(`- ${id} | ${seen.has(id) ? "told in confidence: see above" : wholeTell(night, id) === null ? "can't be shown tonight" : `${row?.learned_on ?? "no date"} | ${wholeTell(night, id) as string}`}`);
      }
      const rest = Object.keys(r.over.at).length - told.length;
      if (rest > 0) lines.push(`(${String(rest)} older, for another night)`);
    } else if (r.over !== null && r.over.how !== "no") lines.push(r.over.how === "died" ? "They have died." : `It has ended between them and ${owner}.`);
    const inDoubt = (id: string): string => {
      if (!r.doubt.includes(id)) return "";
      const by = r.why[id] ?? [];
      const others = by.filter((x) => x !== ERASED_CAUSE);
      if (by.length > 0 && others.length === 0) return " | IN DOUBT: what raised it was erased. Keep it if nothing else here speaks against it";
      return by.length > 0 && others.every((x) => seen.has(x)) ? ` | IN DOUBT: see ${others.join(", ")}` : " | IN DOUBT: the reason can't be shown tonight, so it stays off";
    };
    if (r.facts.length > 0) {
      lines.push("Facts on the card:");
      for (const id of r.facts) {
        const row = store.row(id);
        if (row !== undefined) lines.push(`- ${id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)} | ${flat(row.body)}${inDoubt(id)}`);
      }
    }
    if (r.best.length > 0) {
      lines.push("Best memories on the card:");
      for (const { id } of r.best) {
        const row = store.row(id);
        if (row !== undefined) lines.push(`- ${id} | ${cardTitle(row)}${inDoubt(id)}`);
      }
    }
    const asks = Object.keys(p.asks ?? {});
    if (asks.length > 0) {
      lines.push("DOES IT CHANGE THIS CARD? Answer each in this person's `changes`. Never write from these: they were told in confidence, or may be about somebody else, or can't be used for a fact.");
      for (const id of asks) {
        const row = store.row(id);
        if (row !== undefined) lines.push(`- ${id} | ${row.learned_on ?? "no date"} | ${flat(wordsOf(row))}`);
      }
    }
    if (p.shown.length > 0 || asks.length === 0) lines.push("Memories, whole (* may be a best memory):");
    for (const id of p.shown) {
      const row = store.row(id);
      if (row === undefined) continue;
      const asks = night.requests.covering([row], p.id, 0);
      lines.push(`${p.best.includes(id) ? "*" : "-"} ${id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)}${row.title === null ? "" : ` | ${flat(row.title)}`} | ${flat(row.body)}${asks.length === 0 ? "" : ` | MAY BE WHAT ${asks.join(", ")} MEANS`}`);
    }
    // ASKED OF EACH, on its own: read for facts, a note that also says "don't name him any more" is taken for its other half.
    const beside_ = { ...p, told: tellsOf(store, p.id).filter((x) => seen.has(x) || wholeTell(night, x) !== null) };
    // So is a death: one note may tell of somebody else's, and name them both.
    const died = diedAsked(store, p.id, beside_);
    if (died.length > 0) lines.push(`DID ${flat(p.name)} DIE? For each of these: does it say that ${flat(p.name)} has died, and not only somebody else it speaks of? Answer every one in this person's \`died\`: ${died.join(", ")}`);
    const mention = mentionAsked(store, p.id, beside_);
    if (mention.length > 0) lines.push(`ASKED NOT TO MENTION ${flat(p.name)}? For each of these, whatever else it says, does ${owner} ask not to hear about ${flat(p.name)}, or not to have them mentioned? Answer every one in this person's \`mention\`: ${mention.join(", ")}`);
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
 * DOES THIS SAY SO? One sentence that names them and says the relation as the
 * owner's: "my brother", "Tove's son", "I'm married to". "Picks up the
 * children" says nothing about whose child anyone is, nor does "married to
 * Pell". "My" and "I" are the owner's only in what the owner said (`theirs`):
 * in the counterpart's own words the sentence has to name the owner.
 */
export function statesRelation(text: string, is: string, names: ReadonlySet<string>, owners: ReadonlySet<string>, theirs = true): boolean {
  if (!Object.hasOwn(RELATION_WORDS, is) || names.size === 0) return false;
  const said = RELATION_WORDS[is as Relation];
  const whole = (words: string): string => `(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`;
  const owner = owners.size === 0 ? "(?!)" : whole(wordSource(owners));
  const me = theirs ? `(?:${owner}|\\b(?:me|us)\\b)` : owner;
  const i = theirs ? `(?:${owner}|\\b(?:I|we)\\b)` : owner;
  const claims = [
    `(?:${theirs ? "\\b(?:my|our)|" : ""}${owner}['’]s)\\s+(?:[\\p{L}'’-]+\\s+){0,2}?(?:${said.source})`,
    ...(theirs ? [`(?:\\b(?:is|was|became|as)|,)\\s+(?:an?|the)\\s+(?:[\\p{L}'’-]+\\s+){0,2}?(?:${said.source})(?!['’]s| (?:of|to) (?!(?:me|us|mine|ours)\\b))`] : []),
    `${i}(?:['’](?:m|re|s|ve)| am| are| is| was| were| have| has)?(?: \\p{L}+)? (?:married to|divorced from|friends with|work(?:s|ed|ing)? with)\\b`,
    `\\b(?:married to|divorced from|friends with|work(?:s|ed|ing)? with) ${me}`,
    ...(theirs ? ["\\bnext door\\b(?! to (?!me\\b|us\\b))", "\\bacross the (?:street|road|hall)\\b(?! from (?!me\\b|us\\b))"] : []),
  ].map((c) => new RegExp(c, "giu"));
  const named = new RegExp(whole(wordSource(names)), "iu");
  // WHOSE: "my daughter's teacher" and "my daughter Pell's teacher" are the teacher; "my business partner" isn't a partner.
  const theirOwn = (s: string, m: RegExpMatchArray): boolean => {
    const rest = s.slice((m.index ?? 0) + m[0].length);
    if (/^['’]|^[- ]in[- ]law\b/iu.test(rest)) return false;
    const next = /^,? (\p{Lu}[\p{L}-]*)/u.exec(rest)?.[1];
    if (next !== undefined && !names.has(next.toLowerCase()) && !NOT_SURNAMES.has(next)) return false;
    const between = m[0].split(/\s+/u).slice(1, -1).join(" ");
    if (/['’]s\b/u.test(between)) return false;
    return !(is === "partner" && /\b(?:business|dance|dancing|tennis|squash|chess|sparring|training|gym|running|climbing|writing|research|lab|law|study|crime|bridge|golf|ex|former|work|project|senior|managing|sales)[- ]?/iu.test(m[0]));
  };
  if (is === "former-partner" && theirs && saysEnded(text, names)) return true;
  if (is === "partner" && theirs && saysTogetherAgain(text, names)) return true;
  return text.split(/(?<=[.!?])\s+|\n+/u).some((s) => named.test(s) && said.test(s) && claims.some((c) => [...s.matchAll(c)].some((m) => theirOwn(s, m))));
}

export interface CardsAnswer {
  readonly people?: unknown;
  readonly confided?: unknown;
  readonly requests?: unknown;
  readonly keep?: unknown;
}
export interface CardsApplied {
  readonly on: boolean;
  readonly people: number;
  readonly facts: number;
  readonly best: number;
  /** How many stayed or were written though something may cover them (`cards.night.<run>` says which, and what). */
  readonly kept: number;
  /** Not taken, each with why: ids and reasons, never the words. */
  readonly refused: readonly string[];
  /** Whom it left a `mention` out for, and of what: asked once more, the same night. */
  readonly again?: readonly { readonly id: string; readonly name: string; readonly mention: readonly string[] }[];
}

const objects = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x)) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim()))] : typeof v === "string" && v.trim().length > 0 ? [v.trim()] : []);

/** Somebody speaking for themselves. "I" alone may be a numeral, "the salt mine" a place, "My Fair Lady" a title. */
const FIRST_PERSON = /\b(?:my|myself|me|our|ours|ourselves|we|us)\b|(?:^|[.!?]\s+)(?:My|Mine|Our|Ours|We)\b|\b(?:of|is|was|are|were|than|like|to|with) mine\b|\bI['’](?:m|ve|d|ll)\b|(?:^|[.!?,;:]\s+|\b(?:and|but|or|that|when|if|because|where|what|who|as|than|since|while)\s+)I\s+\p{Ll}/u;
/** Their own words, in quotation marks of either kind. */
const QUOTED = /"[^"]*"|“[^”]*”|(?<!\p{L})['‘].*?['’](?!\p{L})/gu;

/** The least sure of them: a fact drawn from their words and a guess is a guess. */
const SURE: readonly (SaidBy | null)[] = ["inferred", null, "self", "owner"];
const sureness = (v: SaidBy | null): number => SURE.indexOf(v);
const weakest = (rows: readonly MemoryRow[]): SaidBy | null => rows.map((r) => saidByOf(r.said_by)).reduce<SaidBy | null>((a, b) => (sureness(b) < sureness(a) ? b : a), "owner");

/** The answer, written: every item taken or refused on its own. One answer a run. */
export function applyCards(ctx: CardsContext, answer: CardsAnswer, opts: { readonly run: string; readonly session: string }): CardsApplied {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  const nothing = (why: string, on = true): CardsApplied => ({ on, people: 0, facts: 0, best: 0, kept: 0, refused: [why] });
  if (cardsWriting(store) !== "on") return nothing("person cards are switched off", false);
  let ask: AskRecord | null = null;
  try {
    ask = JSON.parse(store.getMeta(CARDS_ASK_KEY) ?? "null") as AskRecord | null;
  } catch {
    ask = null;
  }
  if (store.getMeta(`${CARDS_NIGHT_PREFIX}${opts.run}`) !== undefined) return ask?.run === opts.run && ask.again !== undefined ? answerAgain(ctx, ask, answer) : nothing("tonight's cards are already written: one answer a night");
  if (ask === null || ask.run !== opts.run) return nothing('nothing was asked in this run: read the ask first (phase "cards" with no answer)');
  const refused: string[] = [];

  // WHAT THE NIGHT SAYS WAS CONFIDED is held first, so nothing below can use it, and no later card can.
  const showable = new Set([...Object.values(ask.people).flatMap((p) => [...p.shown, ...p.best]), ...(ask.heard ?? [])]);
  const told = strings(answer.confided).filter((id) => showable.has(id));
  // What was said lately and asks, in words of no list, for something to be held: read as a request from now on.
  const heard = new Set(ask.heard ?? []);
  const plainly = new Requests(store, ownerWords(store));
  // One whose words say so already counts as it is.
  const requests = strings(answer.requests).filter((id) => {
    const row = heard.has(id) ? store.row(id) : undefined;
    return row !== undefined && !plainly.add(row, 0);
  });
  if (requests.length > 0) store.setMeta(ASKED_KEY, JSON.stringify([...new Set([...heldIds(store, ASKED_KEY), ...requests])]));
  const flagged = new Set([...told, ...requests]);
  const seen = new Set([...(ask.seen ?? []), ...heard]);
  // And what it takes off a card as one: the best memory itself, or the memories the fact was written from.
  for (const item of objects(answer.people)) {
    const id = typeof item["id"] === "string" ? item["id"].trim() : "";
    if (!Object.hasOwn(ask.people, id)) continue;
    const on = cardRecord(store, id);
    for (const x of strings(item["off"])) {
      if (on.best.some((b) => b.id === x)) told.push(x);
      else if (on.facts.includes(x)) told.push(...(cardFactOf(store.row(x))?.sources ?? []));
      else refused.push(`${id}: off ${x}: not on this card`);
    }
  }
  if (told.length > 0) store.setMeta(HELD_KEY, JSON.stringify([...new Set([...heldIds(store), ...told])]));

  const night = new Night(ctx, flagged);
  const day = store.livedDay();
  const known = new Map(everyone(ctx, night).map((k) => [k.id, k]));
  // What each card was before tonight's answer, ids only, so a night can be put back.
  const before = new Map([...Object.keys(ask.people), ...Object.values(ask.elsewhere ?? {})].map((id) => [id, cardRecord(store, id)]));
  // One line of the page or the wake at a time: what the owner's card needn't repeat.
  const page = new Confidences();
  for (const line of `${ctx.page() ?? ""}\n${ctx.wake() ?? ""}`.split(/(?<=[.!?])\s+|\n+/u)) page.add({ id: "", text: line, at: 0, subjects: new Set() });
  const owners = known.get(OWNER_CARD_ID)?.names ?? new Set<string>();
  const links: { a: string; b: string }[] = [];
  let facts = 0;
  let bestSet = 0;
  let people = 0;
  const added: string[] = [];
  /** What stayed or was written though something may cover it, and what that was: ids only. */
  const kept: Record<string, readonly string[]> = {};
  /** What came off because the night didn't say it may stay, and what may cover it. */
  const dropped: Record<string, readonly string[]> = {};
  /** A fact written tonight, and the one it took the place of. */
  const replaced: Record<string, string> = {};
  const done = new Set<string>();
  /** What it answered for, per person: what it read, and what it said of the rest, with what was said before (decision 24). */
  const held24: Record<string, { read: Record<string, string>; says: Record<string, Answered>; was: Record<string, Answered | null> }> = {};
  /** What only the night's own limit left: shown again tomorrow, and still news. */
  const more24 = new Set<string>();
  const again24: Record<string, Record<string, LeftOut>> = {};
  const secret = new Set(told);
  /** Left out of sight tonight. */
  const out: string[] = [];
  const alsoKeep = strings(answer.keep);
  const quiet = quietPeople(store);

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
    const asked24 = mentionAsked(store, id, shown);
    const died24 = diedAsked(store, id, shown);
    // What only the night's limit kept off is read again another night.
    const again = new Set<string>();
    let r: CardRecord = cardRecord(store, id);
    r = { ...r, checkedAt: r.checkedAt === 0 ? ask.at : r.checkedAt, read: [...new Set([...r.read, ...shown.shown])], who: isOwner ? "person" : item["kind"] === "person" || item["kind"] === "ai" ? item["kind"] : "no" };
    const usable = (mid: string): MemoryRow | null => {
      const row = store.row(mid);
      return shown.shown.includes(mid) && night.original(row) ? row : null;
    };
    if (r.who !== "no") {
      // AN ENDING (decision 17), as the night read it. Unsaid, what the words tell of waits.
      const whom = { names: who.names, role: r.role?.is ?? null, owners };
      // WHAT HELD THEM BY A GUESS, answered as a request: "yes" is seen to below. Either settles what only read as one; what may tell of a death too holds until `ended` says.
      if (r.over !== null && heldByGuess(r.over)) {
        const held = r.over;
        const turn = new Map(night.turns.map((m) => [m.id, m]));
        const done_ = objects(item["mention"]).flatMap((m) => {
          const x = typeof m["id"] === "string" ? m["id"].trim() : "";
          const t = turn.get(x);
          if (shown.told?.includes(x) !== true || held.at[x] === undefined || held.at[x] !== t?.hash) return [];
          return (m["unwanted"] === "yes" || m["unwanted"] === "no") && maySayOf(wordsOf(t), who.name, whom) !== "loss" ? [x] : [];
        });
        if (done_.length > 0) {
          const at = Object.fromEntries(Object.entries(held.at).filter(([x]) => !done_.includes(x)));
          const cleared = { ...(held.cleared ?? {}), ...Object.fromEntries(done_.map((x) => [x, held.at[x] as string])) };
          r = { ...r, over: Object.keys(at).length > 0 ? { ...held, at, cleared } : { how: "no", sure: true, at: cleared } };
        }
      }
      const was = r.over;
      const byGuess = heldByGuess(was);
      // DID THIS ONE DIE? Said of each note, on its own, it decides: a death told there of somebody else is never put on them by `ended`.
      const said = new Map(objects(item["died"]).flatMap((d): [string, "yes" | "no"][] => (typeof d["id"] === "string" && died24.includes(d["id"].trim()) && (d["died"] === "yes" || d["died"] === "no") && night.whole(d["id"].trim()) !== null ? [[d["id"].trim(), d["died"]]] : [])));
      const theirs = [...said].filter(([, v]) => v === "yes").map(([x]) => x);
      const notTheirs = [...said].filter(([, v]) => v === "no").map(([x]) => x);
      let ends = item["ended"] === "" ? undefined : item["ended"];
      let endsFrom = strings(item["endedFrom"]);
      const looks = (x: string): "died" | "ended" | null => (usable(x) === null ? null : lossIn(r, store.row(x) as MemoryRow, whom, store.row(x)?.content_hash ?? ""));
      const parts = (x: string): boolean => looksLikeLoss(wordsOf(store.row(x) as MemoryRow), whom, "death") === "ended";
      /** How it reads once the night has said that no death in it is theirs. */
      const seems = (x: string): "died" | "ended" | null => (notTheirs.includes(x) && looks(x) === "died" && !plainLoss(wordsOf(store.row(x) as MemoryRow), whom) ? (parts(x) ? "ended" : null) : looks(x));
      if (theirs.length > 0 && ends === "no") {
        refused.push(`${id}: "no" in ended, and "yes" in died for ${theirs.join(", ")}; still held`);
        ends = undefined;
      } else if (theirs.length > 0) {
        endsFrom = [...theirs, ...(ends === "died" ? endsFrom.filter((x) => !notTheirs.includes(x)) : [])];
        ends = "died";
      } else if (notTheirs.length > 0) {
        if (ends === "died") {
          endsFrom = endsFrom.filter((x) => !notTheirs.includes(x));
          if (endsFrom.length === 0) ends = undefined;
        }
        const held = was !== null && was.how !== "no" && !was.sure ? Object.keys(was.at) : [];
        if (ends === undefined) {
          const over = notTheirs.filter((x) => (held.includes(x) || looks(x) !== null) && parts(x));
          const clean = notTheirs.filter((x) => (held.includes(x) || looks(x) !== null) && !over.includes(x));
          // Told of a parting as well, it waits as that.
          if (was !== null && over.length > 0 && was.gone !== true && was.known !== true && held.length > 0 && held.every((x) => notTheirs.includes(x) && !plainLoss(wordsOf(store.row(x) as MemoryRow), whom))) {
            const at = Object.fromEntries(Object.entries(was.at).filter(([x]) => over.includes(x)));
            r = { ...r, over: { ...was, how: "ended", sure: false, at, cleared: { ...(was.cleared ?? {}), ...Object.fromEntries(Object.entries(was.at).filter(([x]) => !over.includes(x)).map(([x, h]) => [x, h as string])) } } };
          } else if (clean.length > 0) {
            ends = "no";
            endsFrom = clean;
          }
        } else if (ends !== "died") endsFrom = [...new Set([...endsFrom, ...notTheirs.filter((x) => held.includes(x))])];
      }
      const cited = endsFrom.filter((x) => Object.hasOwn(was?.at ?? {}, x) || usable(x) !== null);
      const tells = [...new Set([...Object.keys(was?.sure === false ? was.at : {}), ...cited])];
      const atOf = (ids: readonly string[]): SourcesAt => Object.fromEntries(ids.flatMap((x) => (store.row(x) === undefined ? [] : [[x, store.row(x)?.content_hash as string]])));
      const how = ends === "died" ? "died" : ends === "over" ? "ended" : ends === "no" ? "no" : null;
      const read = (e: Pick<Ending, "how" | "at">): CardRecord => ({ ...r, over: e.how === "no" ? { ...e, sure: true } : { ...carried(was), ...e, sure: true, known: true, since: was?.sure === true && was.how === e.how ? (was.since ?? store.now()) : store.now() } });
      // ONE RULE FOR EVERY HOLD: a "no" releases someone only by a memory it names and was shown whole. Either what
      // holds them, read and found to tell of no loss (not once a night has read one there), or something newer that
      // they did themselves. No answer, none named, one not shown: still held.
      const causes = was !== null && was.how !== "no" ? was.at : {};
      const named = endsFrom.filter((x) => store.row(x) !== undefined);
      // Newer than everything told of it, a second telling no night has read too.
      const tellings = was === null || was.how === "no" ? [] : night.turns.filter((m) => was.cleared?.[m.id] !== m.hash && mayMean(wordsOf(m), { ...whom, before: m.before }) && looksLikeLoss(wordsOf(m), { ...whom, before: m.before }) !== null);
      const since = Math.max(was?.since ?? 0, was?.heldAt ?? 0, ...Object.keys(causes).map((x) => store.row(x)?.created_at ?? 0), ...tellings.map((m) => m.created_at ?? 0));
      const lives = (x: string): boolean => {
        const row = store.row(x);
        if (row === undefined || !night.original(row) || (row.created_at ?? 0) <= since) return false;
        return (was?.how === "ended" ? saysTogetherAgain(wordsOf(row), who.names) : livesOn(wordsOf(row), whom)) && lossIn(r, row, whom, row.content_hash) === null;
      };
      const backs = named.filter((x) => usable(x) !== null && lives(x));
      // A DEATH IN PLAIN WORDS TAKES TWO NIGHTS that agree: one may be a slip. So does one whose words are gone, or that a night has read. Two of the owner's own days, and the same answer.
      const before_ = (x: string): boolean => was?.doubted?.[x] !== undefined && was.doubted[x]?.hash === store.row(x)?.content_hash && was.doubted[x]?.says === how && was.doubted[x]?.day !== store.today();
      const plainly = (x: string): boolean => plainLoss(wordsOf(store.row(x) as MemoryRow), whom);
      const grave = was !== null && was.how !== "ended" && (was.known === true || was.gone === true || was.how === "held" || [...Object.keys(causes).filter((x) => store.row(x) !== undefined), ...tellings.map((m) => m.id)].some(plainly));
      const back = backs.length > 0 && (!grave || Object.keys(was?.doubted ?? {}).some((x) => before_(x) && lives(x)));
      const harmless = Object.keys(causes).filter((x) => was?.sure === false && named.includes(x) && shown.told?.includes(x) === true && store.row(x)?.content_hash === causes[x] && !(was.known === true && looksLikeLoss(wordsOf(store.row(x) as MemoryRow), whom) !== null));
      const settled = harmless.filter((x) => !plainly(x) || before_(x));
      /** Still held, this night's word kept for the next one to agree with. */
      const doubt = (e: Ending, ids: readonly string[]): Ending => {
        const { asked: _again, asks: _times, ...held } = e;
        return { ...held, doubted: { ...(e.doubted ?? {}), ...Object.fromEntries(ids.filter((x) => !before_(x)).map((x) => [x, { hash: store.row(x)?.content_hash as string, run: opts.run, day: store.today(), says: how as string }])) } };
      };
      const newly = [...backs, ...harmless].filter((x) => !settled.includes(x));
      if (isOwner) {
        // The owner's own card has no ending.
      } else if (ends !== undefined && how === null) refused.push(`${id}: ended is died, over or no`);
      else if (how === "no") {
        const left = Object.keys(causes).filter((x) => !settled.includes(x));
        const none = atOf(shown.shown.filter((x) => looks(x) !== null && named.includes(x) && !plainly(x)));
        if (was === null || was.how === "no") r = { ...r, over: { ...answered(was), how, sure: true, at: { ...(was?.at ?? {}), ...none } } };
        // What was erased or deleted can't be found harmless: only something newer lifts that.
        // Not theirs after all: the parting read before it stands again.
        else if (!back && was.earlier !== undefined && settled.length > 0 && left.length === 0 && was.gone !== true) r = { ...r, over: { how: "ended", sure: true, known: true, at: was.earlier.at, since: was.earlier.since, cleared: { ...(was.cleared ?? {}), ...atOf(settled), ...none } } };
        else if (back || (settled.length > 0 && left.length === 0 && was.gone !== true)) r = { ...r, over: { ...answered(was), how, sure: true, at: { ...causes, ...none, ...(back ? Object.fromEntries(tellings.map((m) => [m.id, m.hash])) : {}) } } };
        else if (settled.length > 0) {
          const held = doubt(was, newly);
          r = { ...r, over: { ...held, ...(left.length === 0 && was.known !== true ? { how: "held" as const } : {}), at: Object.fromEntries(left.map((x) => [x, causes[x] as string | number])), cleared: { ...(was.cleared ?? {}), ...atOf(settled) } } };
          refused.push(`${id}: ended "no": still held by ${left.length === 0 ? "a memory since erased" : left.join(", ")}`);
        } else if (newly.length > 0) r = { ...r, over: doubt(was, newly) };
        else refused.push(`${id}: ended "no": name in endedFrom what you read whole that tells of no loss, or a newer memory that plainly shows them living, or together again; still held`);
      } else if (how !== null) {
        const again_ = was?.known === true && was.how === how;
        if (tells.length === 0 && !again_) refused.push(`${id}: ended: name the memory that tells it, in endedFrom`);
        // A death isn't made a parting, whose card is shown when named.
        else if (how === "ended" && was?.known !== true && was?.gone !== true && was?.how !== "held" && !(was?.sure === true && was.how === "ended") && tells.some((x) => plainly(x) && !before_(x))) r = { ...r, over: { ...doubt(was === null || was.how === "no" ? { ...answered(was), how: "died", sure: false, at: {} } : was, tells.filter(plainly)), how: "died", sure: false, at: atOf(tells) } };
        else if (how === "ended" && !byGuess && (was?.how === "died" || was?.how === "held") && !(was.known !== true && was.gone !== true && was.how === "died" && Object.keys(causes).every((x) => settled.includes(x)))) refused.push(`${id}: ended "over": it was read or may be a death; still held`);
        // A death no cited memory has any word for waits for a second night to read it so too: shown wrong, it is the worst a card could say.
        else if (how === "died" && !again_ && was?.how !== "died" && !tells.some((x) => looksLikeLoss(wordsOf(store.row(x) as MemoryRow), byGuess ? { ...whom, before: who.name } : whom) === "died")) r = { ...r, over: { ...carried(was), how, sure: false, at: atOf(tells) } };
        else r = read({ how, at: atOf(tells) });
      }
      const unsaid = how === null || how === "no" ? shown.shown.filter((x) => seems(x) !== null) : [];
      if (!isOwner && unsaid.length > 0 && !(r.over !== null && r.over.how !== "no" && r.over.sure)) {
        const was = r.over?.sure === false ? r.over : null;
        r = { ...r, over: { ...(was ?? answered(r.over)), how: unsaid.reduce<Ending | null>((e, x) => ({ how: heldAs(e, seems(x) as "died" | "ended", wordsOf(store.row(x) as MemoryRow), whom), sure: false, at: {} }), was)?.how ?? "died", sure: false, at: { ...(was?.at ?? {}), ...atOf(unsaid) } } };
      }
      // A CARD NEW OR WRITTEN AGAIN knows nothing of a loss told before it: looked for in everything told, not only what tonight showed.
      if (!isOwner && r.facts.length + r.best.length === 0 && !(r.over !== null && r.over.how !== "no" && r.over.sure)) {
        for (const m of night.turns) {
          if (!m.fell && mayGuess(r, m, id, whom, m.hash) !== null) r = { ...r, over: guessedOf(r.over, m.id, m.hash) };
          if (m.fell || !mayMean(wordsOf(m), { ...whom, before: m.before })) continue;
          const lost = lossIn(r, m, whom, m.hash);
          if (lost === null) continue;
          const was = r.over?.sure === false ? r.over : null;
          r = { ...r, over: { ...(was ?? answered(r.over)), how: heldAs(was, lost, wordsOf(m), { ...whom, before: m.before }), sure: false, at: { ...(was?.at ?? {}), [m.id]: m.hash } } };
        }
      }
      const over = r.over !== null && r.over.sure && r.over.how !== "no" ? r.over : null;
      if (over?.how === "ended" && r.role?.is === "partner") r = { ...r, role: { is: "former-partner", at: over.at } };
      const dead = over?.how === "died";
      const parted = over?.how === "ended";
      // NO LONGER TRUE (decision 18): off, and nothing is held for it. Named by the memory it came from, every fact from that goes.
      const stale = new Set<string>();
      for (const x of strings(item["noLonger"])) {
        const on = [...r.facts.filter((f) => f === x || cardFactOf(store.row(f))?.sources.includes(x) === true), ...r.best.map((b) => b.id).filter((b) => b === x)];
        if (x === "relation") stale.add(x);
        else if (on.length === 0) refused.push(`${id}: noLonger ${x}: nothing on this card is that, or comes from it`);
        for (const f of on) stale.add(f);
      }
      if (stale.has("relation")) r = { ...r, role: null };
      const unfit = (x: string): boolean => (dead && !pastTense(store.row(x)?.body ?? "", who.names)) || (parted && intimate(store.row(x)?.body ?? ""));
      for (const x of r.facts) if (unfit(x) && !stale.has(x)) {
        stale.add(x);
        for (const s of cardFactOf(store.row(x))?.sources ?? []) again.add(s);
      }
      for (const x of r.facts) if (stale.has(x) && store.row(x)?.archived === 0) store.archive(x, CARD_FACT_REASON);
      r = { ...r, facts: r.facts.filter((x) => !stale.has(x)), best: r.best.filter((b) => !stale.has(b.id)), doubt: r.doubt.filter((x) => !stale.has(x)), why: Object.fromEntries(Object.entries(r.why).filter(([x]) => !stale.has(x))) };
      // LEAVE THEM OUT (decision 16), where the owner asked in words the code doesn't know.
      const unwanted = objects(item["mention"]).flatMap((m) => (m["unwanted"] === "yes" && typeof m["id"] === "string" ? [m["id"].trim()] : []));
      for (const asksIt of new Set([...strings(item["leaveOut"]), ...unwanted])) {
        // Only of a note asked about for this very person: a "yes" under the wrong name would hide somebody else till the owner noticed.
        if (isOwner || !asked24.includes(asksIt) || night.whole(asksIt) === null) {
          if (!isOwner) refused.push(`${id}: mention ${asksIt}: not asked of this person`);
          continue;
        }
        if (leaveOut(store, id, store.row(asksIt) as MemoryRow, { ...whom, before: who.name })) out.push(id);
      }
      // IN DOUBT, OR TAKEN OFF: only what the night says may stay does.
      const off = new Set(strings(item["off"]).filter((x) => !stale.has(x)));
      const keep = new Set([...strings(item["keep"]), ...alsoKeep].filter((x) => !off.has(x)));
      // A KEEP NEEDS ITS REASON IN VIEW (decision 12): not shown, it is neither kept nor taken off, only not shown.
      const waits = r.doubt.filter((x) => !off.has(x) && !((r.why[x] ?? []).length > 0 && (r.why[x] ?? []).every((c) => c === ERASED_CAUSE || seen.has(c))));
      for (const x of waits) if (keep.has(x)) refused.push(`${id}: keep ${x}: what raised the doubt wasn't shown, so it stays off`);
      for (const x of r.doubt) {
        if (waits.includes(x) || off.has(x)) continue;
        const by = r.why[x] ?? [];
        if (keep.has(x)) {
          kept[x] = by;
          continue;
        }
        off.add(x);
        dropped[x] = by;
        // Dropped only for a request that said "that": it may have meant something else, so what it came from is read again.
        if (night.onlyAsked(x, id, who.names, by)) for (const s of standsOn(store, x)) if (s !== undefined) again.add(s.id);
      }
      // Kept in the answer that calls something a request: it was read with it.
      for (const x of keep) {
        if (kept[x] !== undefined || waits.includes(x) || !(r.facts.includes(x) || r.best.some((b) => b.id === x))) continue;
        const by = night.requests.covering(standsOn(store, x), id, 0).filter((c) => requests.includes(c));
        if (by.length > 0) kept[x] = by;
      }
      for (const x of r.facts) if (off.has(x) && store.row(x)?.archived === 0) store.archive(x, CARD_FACT_REASON);
      r = { ...r, doubt: waits, why: Object.fromEntries(waits.map((x) => [x, r.why[x] ?? []])), facts: r.facts.filter((x) => !off.has(x)), best: r.best.filter((b) => !off.has(b.id)) };
      // WHO THEY ARE TO THE OWNER, only as said.
      if (!isOwner && item["relation"] === "none") r = { ...r, role: null };
      else if (!isOwner && typeof item["relation"] === "string" && item["relation"].length > 0) {
        const is = item["relation"] as Relation;
        const from = strings(item["relationFrom"]).map(usable);
        const rows = from.filter((x): x is MemoryRow => x !== null);
        const says = rows.filter((x) => x.said_by !== "inferred" && statesRelation(wordsOf(x), is, who.names, owners, x.said_by === "owner"));
        const before = r.role === null ? null : weakest(Object.keys(r.role.at).map((x) => store.row(x)).filter((x): x is MemoryRow => x !== undefined));
        if (!(RELATIONS as readonly string[]).includes(is)) refused.push(`${id}: relation is one of ${RELATIONS.join(", ")}`);
        // Said again as it stands: nothing to do, and nothing to refuse.
        else if (r.role?.is === is && says.length === 0) r = { ...r };
        else if (rows.length !== from.length || says.length === 0) refused.push(`${id}: relation left empty, no memory shown says it`);
        else if (r.role !== null && r.role.is !== is && sureness(weakest(says)) < sureness(before)) refused.push(`${id}: relation kept, the one on the card is better founded`);
        else {
          // The same as it was: what told it before and still stands goes on telling it.
          const before_ = r.role?.is === is ? Object.entries(r.role.at).filter(([x]) => relationStands(night.checks, { [x]: r.role?.at[x] as string })) : [];
          r = { ...r, role: { is, at: Object.fromEntries([...before_, ...says.map((x) => [x.id, x.content_hash] as const)]) } };
        }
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
        // "My sister's boy": whose sister? Their own words may be quoted.
        if (FIRST_PERSON.test(raw.replace(QUOTED, " "))) {
          for (const x of from) again.add(x);
          no("say whose: third person, with a name or \"her\", never \"my\" or \"I\"");
          continue;
        }
        if (soundsConfided(raw) || night.givenAway(raw, id, who.names)) {
          no("told in confidence, or gives away something that was");
          continue;
        }
        // FAIR TO THE PERSON (decision 20), where the words can tell.
        const wrong = unfair(raw, weakest(rows));
        if (wrong !== null) {
          no(wrong);
          continue;
        }
        const by = rows.map((x) => heardFrom(wordsOf(x), who.names, owners));
        if (by.every((x) => x !== null) && !isOwner) {
          if (sensitive(raw)) {
            no("something this private, told by someone else, has no place on their card");
            continue;
          }
          if (!saysWhose(raw)) {
            no(`say whose claim it is (${by[0] as string})`);
            for (const x of from) again.add(x);
            continue;
          }
        }
        if (dead && !pastTense(raw, who.names)) {
          no("they have died: past tense only");
          for (const x of from) again.add(x);
          continue;
        }
        if (parted && intimate(raw)) {
          no("it has ended between them: plain facts only, nothing from living together");
          continue;
        }
        const of = speaksOfQuiet(store, quiet, id, raw, { from, at: store.now(), best: false });
        if (of !== null) {
          for (const x of from) again.add(x);
          no(of.state === "died" ? "it speaks of someone who has died: past tense only" : "it speaks of someone who isn't to be spoken of now");
          continue;
        }
        const asks = night.requests.covering(rows, id, 0);
        if (asks.some((x) => !seen.has(x))) {
          for (const x of from) again.add(x);
          no("a later request may mean it, and wasn't shown");
          continue;
        }
        const words = tellingWords(raw, who.names);
        if (isOwner && page.givesAway(words, id)) {
          no("the self page or the wake already says it: use another");
          continue;
        }
        const saidBy = weakest(rows);
        const date = rows.map((x) => x.learned_on ?? "").reduce((a, b) => (b > a ? b : a), "");
        const live = r.facts.map((x) => store.row(x)).filter((x): x is MemoryRow => x !== undefined && x.archived === 0);
        const over = typeof f["replaces"] === "string" && f["replaces"].length > 0 ? live.find((x) => x.id === f["replaces"]) : undefined;
        if (typeof f["replaces"] === "string" && f["replaces"].length > 0 && over === undefined && !stale.has(f["replaces"])) {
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
          meta: { dreamed: true, sources: from, card: { person: id, run: opts.run, at: Object.fromEntries(rows.map((x) => [x.id, x.content_hash])) } },
          origin: { session: opts.session, ref: `dream:cards:${opts.run}`, ...(scope.length > 0 ? { scope } : {}) },
          ...(date.length > 0 ? { learnedOn: date } : {}),
          ...(saidBy === null ? {} : { saidBy }),
          ...(isOwner ? { about: "owner" as const } : {}),
        });
        if (!isOwner) store.linkSubjects([{ memoryId: fid, subjectId: id }], "write");
        for (const s of from) links.push({ a: fid, b: s });
        if (over !== undefined) store.archive(over.id, CARD_FACT_REASON);
        if (over !== undefined) replaced[fid] = over.id;
        r = { ...r, facts: [...r.facts.filter((x) => x !== over?.id), fid] };
        added.push(fid);
        if (asks.length > 0) kept[fid] = asks;
        facts += 1;
      }
      // BEST MEMORIES CHANGE SLOWLY: empty places fill, and one of three may change a night.
      const wanted = strings(item["best"]).filter((b) => {
        const row = store.row(b);
        const why = !shown.best.includes(b) || row === undefined ? "not a memory offered for this person" : parted ? "it has ended between them: no best memories" : speaksOfQuiet(store, quiet, id, cardTitle(row), { from: [b], at: 0, best: true }) !== null ? "it speaks of someone who isn't to be spoken of on another's card" : night.checks.bestBlocked(b) !== null || night.givenAway(cardTitle(row), id, who.names) ? "corrected, gone or told in confidence" : night.requests.covering([row], id, 0).some((x) => !seen.has(x)) ? "a later request may mean it, and wasn't shown" : null;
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
        const asks = night.requests.covering([store.row(b)], id, 0);
        if (asks.length > 0) kept[b] = asks;
        bestSet += 1;
      }
      r = { ...r, best: best.sort((a, b) => order(wanted, a.id) - order(wanted, b.id)) };
    }
    saveRecord(store, id, { ...r, read: r.read.filter((x) => !again.has(x)) });
    if (isOwner) continue;
    // DECISION 24: read and answered for, as it read then. Not one the night called a confidence: that needs an answer of its own.
    const before24 = holdRecord(store, id);
    for (const x of again) more24.add(`${id} ${x}`);
    // Was each asked about answered? A request read for its other half would bring them back tomorrow.
    const answered24 = new Set(objects(item["mention"]).flatMap((m) => (m["unwanted"] === "yes" || m["unwanted"] === "no") && typeof m["id"] === "string" ? [m["id"].trim()] : []));
    const mute = r.who === "no" ? [] : asked24.filter((x) => !answered24.has(x) && !strings(item["leaveOut"]).includes(x));
    if (mute.length > 0) refused.push(`${id}: mention: not answered: ${mute.join(", ")}`);
    const read24 = Object.fromEntries(shown.shown.flatMap((x) => (again.has(x) || secret.has(x) || mute.includes(x) || ask?.hash?.[x] === undefined ? [] : [[x, ask.hash[x] as string]])));
    const says24: Record<string, Answered> = {};
    for (const c of objects(item["changes"])) {
      const x = typeof c["id"] === "string" ? c["id"].trim() : "";
      const hash = Object.hasOwn(shown.asks ?? {}, x) ? shown.asks?.[x] : undefined;
      if (hash === undefined || !(SAYS as readonly unknown[]).includes(c["says"])) refused.push(`${id}: changes ${x.length === 0 ? "(no id)" : x}: ${hash === undefined ? "not asked of this person" : `says is ${SAYS.join(", ")}`}`);
      else says24[x] = { hash, says: c["says"] as Says, at: store.now(), run: opts.run, ...(c["says"] === "something" ? { lost: false as const } : {}) };
    }
    // Whether they asked to have them left out is still to say: till then nothing it answered of that note releases them.
    const left24: Record<string, LeftOut> = {};
    for (const x of mute) {
      const read = shown.shown.includes(x) && !again.has(x) && !secret.has(x) && ask.hash?.[x] !== undefined;
      const says = says24[x]?.says === "nothing" || says24[x]?.says === "something" ? says24[x] : undefined;
      if (says !== undefined) delete says24[x];
      const hash = ask.hash?.[x] ?? shown.asks?.[x];
      if (hash !== undefined && !again.has(x)) left24[x] = { hash, ...(read ? { read: true as const } : {}), ...(says === undefined ? {} : { says }) };
    }
    if (Object.keys(left24).length > 0) again24[id] = left24;
    held24[id] = { read: read24, says: says24, was: Object.fromEntries(Object.keys(says24).map((x) => [x, before24.says[x] ?? null])) };
    // What has been erased since leaves no hash behind.
    const here = <V,>(o: Readonly<Record<string, V>>): Record<string, V> => Object.fromEntries(Object.entries(o).filter(([x]) => (store.row(x)?.body ?? "") !== ""));
    saveHold(store, id, { ...before24, read: here({ ...before24.read, ...read24 }), says: here({ ...before24.says, ...says24 }), ...(before24.asked === undefined ? {} : { asked: here(before24.asked) }) });
  }
  // SHOWN AND NOT ANSWERED FOR: counted, so the next night asks it first (`HOLD_LIMITS.AGAIN`).
  for (const [id, p] of Object.entries(ask.people)) {
    if (id === OWNER_CARD_ID) continue;
    const r = holdRecord(store, id);
    const open = [...p.shown.filter((x) => !more24.has(`${id} ${x}`)).map((x) => [x, ask.hash?.[x]] as const), ...Object.entries(p.asks ?? {})].filter(([x, hash]) => hash !== undefined && r.read[x] !== hash && r.says[x]?.hash !== hash && (store.row(x)?.body ?? "") !== "") as [string, string][];
    if (open.length > 0) saveHold(store, id, { ...r, asked: { ...r.asked, ...Object.fromEntries(open.map(([x, hash]) => [x, { hash, nights: (r.asked?.[x]?.hash === hash ? r.asked[x].nights : 0) + 1 }])) } });
  }
  // What the ask showed was read, whether or not the answer spoke of them: the next night reads others.
  for (const [id, p] of Object.entries(ask.people)) {
    if (done.has(id)) continue;
    const r = cardRecord(store, id);
    saveRecord(store, id, { ...r, checkedAt: r.checkedAt === 0 ? ask.at : r.checkedAt, read: [...new Set([...r.read, ...p.shown])] });
  }
  // HELD STILL: asked, and not settled. Again at once while there is more to read, else after a while (`ASK_HELD_MS`).
  for (const id of Object.keys(ask.people)) {
    const r = cardRecord(store, id);
    // Read as an ending, and one night said no: the next was asked and didn't agree, so it stays as it was read.
    if (r.over?.sure === true && r.over.doubted !== undefined && Object.values(r.over.doubted).every((d) => d.run !== opts.run)) {
      const { doubted: _said, ...over } = r.over;
      saveRecord(store, id, { ...r, over });
      continue;
    }
    const old = Object.keys(before.get(id)?.over?.at ?? {});
    if (r.over?.sure !== false || Object.keys(r.over.at).length > CARDS_TUNABLES.ENDING_TELLS || Object.keys(r.over.at).some((x) => !old.includes(x)) || old.some((x) => r.over?.cleared?.[x] !== undefined)) continue;
    saveRecord(store, id, { ...r, over: { ...r.over, asked: store.now(), asks: (r.over.asks ?? 0) + 1 } });
  }
  // ON OTHER CARDS, what the night says a request didn't mean. The rest waits, off, and is listed again.
  for (const x of alsoKeep) {
    const person = Object.hasOwn(ask.elsewhere ?? {}, x) ? ask.elsewhere?.[x] : Object.keys(ask.people).find((p) => cardRecord(store, p).doubt.includes(x));
    if (person === undefined || done.has(person)) continue;
    const r = cardRecord(store, person);
    const by = r.why[x] ?? [];
    if (!r.doubt.includes(x) || by.length === 0 || !by.every((c) => seen.has(c))) continue;
    kept[x] = by;
    saveRecord(store, person, { ...r, doubt: r.doubt.filter((d) => d !== x), why: Object.fromEntries(Object.entries(r.why).filter(([d]) => d !== x)) });
  }
  // ONCE MORE OVER EVERY CARD: what tonight's answer held, or was told while it was written, clears what was already there.
  sweepCards(ctx, night, kept);
  noteStart(store, night);
  const hidden = requests.length === 0 ? [] : cardPeople(store).flatMap((p) => Object.entries(cardRecord(store, p).why).flatMap(([x, by]) => (by.some((c) => requests.includes(c)) ? [x] : [])));
  if (links.length > 0) {
    try {
      new Associate({ store }).propose(links, undefined, day);
    } catch {
      /* the sources stay named on the fact */
    }
  }
  const was: Record<string, CardThen> = {};
  const now: Record<string, CardThen> = {};
  for (const [id, b] of before) {
    const r = cardRecord(store, id);
    const read = r.read.filter((x) => !b.read.includes(x));
    if (read.length === 0 && JSON.stringify(cardThen(b)) === JSON.stringify(cardThen(r))) continue;
    was[id] = cardThen(b);
    now[id] = { ...cardThen(r), read };
  }
  // The dream of the same night, so undoing it takes this back too.
  // Only one begun since this run started: the session may have had a night before.
  const since = nightStarted(store, opts.run);
  const dream = since === null ? null : (store.dreams({ sinceAt: since, limit: 5 }).find((d) => d.session === opts.session && d.state !== "undone")?.id ?? null);
  store.setMeta(`${CARDS_NIGHT_PREFIX}${opts.run}`, JSON.stringify({ before: was, after: now, replaced, dream, at: store.now(), date: store.today(), people, facts: added, best: bestSet, kept, dropped, requests, hidden, out, confided: [...new Set(told)], refused: refused.length, ...(Object.keys(held24).length === 0 ? {} : { held: held24, asked: tally(ask, held24) }) } satisfies CardsNight));
  if (Object.keys(again24).length > 0) store.setMeta(CARDS_ASK_KEY, JSON.stringify({ ...ask, again: again24 } satisfies AskRecord));
  const again = Object.entries(again24).map(([id, left]) => ({ id, name: known.get(id)?.name ?? "", mention: Object.keys(left) }));
  return { on: true, people, facts, best: bestSet, kept: Object.keys(kept).length, refused, ...(again.length === 0 ? {} : { again }) };
}

/** Out of sight, as a night read that they asked. False when the owner has brought them back since. */
function leaveOut(store: Store, id: string, asks: MemoryRow, whom: Whom): boolean {
  const mark = outOfSight(store)[id];
  const at = asks.created_at ?? store.now();
  if (mark?.by === "shown" && at <= mark.at) return false;
  const lasts = leaveLasts(wordsOf(asks), whom);
  const ends = lasts === null ? Infinity : at + lasts;
  // Not over a longer one: "tonight" never ends "never again".
  if (!(isOut(store, id, mark) && (mark?.until ?? Infinity) >= ends)) setOut(store, id, { by: "night", at, from: asks.id, ...(lasts === null ? {} : { until: at + lasts }) });
  return true;
}

/** THE SAME NIGHT, ONCE MORE, for what its answer left out: `mention` alone, and only of what it was asked of whom. What is left out again holds, and is asked first the next night. */
function answerAgain(ctx: CardsContext, ask: AskRecord, answer: CardsAnswer): CardsApplied {
  const { store } = ctx;
  const refused: string[] = [];
  const out: string[] = [];
  const held: Record<string, { read: Record<string, string>; says: Record<string, Answered>; was: Record<string, Answered | null> }> = {};
  for (const item of objects(answer.people)) {
    const id = typeof item["id"] === "string" ? item["id"].trim() : "";
    const left = Object.hasOwn(ask.again ?? {}, id) ? ask.again?.[id] : undefined;
    const person = store.row(id);
    if (left === undefined || person === undefined) {
      refused.push(`${id.length === 0 ? "(no id)" : id}: not asked about again`);
      continue;
    }
    const before = holdRecord(store, id);
    const now = { read: {} as Record<string, string>, says: {} as Record<string, Answered>, was: {} as Record<string, Answered | null> };
    for (const m of objects(item["mention"])) {
      const x = typeof m["id"] === "string" ? m["id"].trim() : "";
      const was = Object.hasOwn(left, x) ? left[x] : undefined;
      const row = store.row(x);
      if (was === undefined || row === undefined || row.content_hash !== was.hash || (m["unwanted"] !== "yes" && m["unwanted"] !== "no")) {
        refused.push(`${id}: mention ${x.length === 0 ? "(no id)" : x}: not asked of this person, or neither yes nor no`);
        continue;
      }
      const names = nameWords(person);
      if (m["unwanted"] === "yes" && leaveOut(store, id, row, { names, role: cardRecord(store, id).role?.is ?? null, owners: ownerWords(store), before: [...names].join(" ") })) out.push(id);
      if (was.read === true) now.read[x] = was.hash;
      if (was.says !== undefined) {
        now.says[x] = was.says;
        now.was[x] = before.says[x] ?? null;
      }
    }
    saveHold(store, id, { ...before, read: { ...before.read, ...now.read }, says: { ...before.says, ...now.says } });
    held[id] = now;
  }
  const { again: _asked, ...rest } = ask;
  store.setMeta(CARDS_ASK_KEY, JSON.stringify(rest satisfies AskRecord));
  // Part of the same night: undone with it.
  store.updateMeta(`${CARDS_NIGHT_PREFIX}${ask.run}`, (v) => {
    const n = JSON.parse(v ?? "null") as CardsNight | null;
    if (n === null) return v ?? null;
    const none = { read: {}, says: {}, was: {} };
    const all = Object.fromEntries([...new Set([...Object.keys(n.held ?? {}), ...Object.keys(held)])].map((id) => {
      const [a, b] = [n.held?.[id] ?? none, held[id] ?? none];
      return [id, { read: { ...a.read, ...b.read }, says: { ...a.says, ...b.says }, was: { ...b.was, ...a.was } }];
    }));
    return JSON.stringify({ ...n, out: [...new Set([...(n.out ?? []), ...out])], held: all, asked: tally(ask, all) } satisfies CardsNight);
  });
  return { on: true, people: Object.keys(held).length, facts: 0, best: 0, kept: 0, refused };
}

/** How the questions came out, for the first real nights to be counted by. */
function tally(ask: AskRecord, held: CardsNight["held"]): Record<Says | "unanswered", number> {
  const out = { nothing: 0, something: 0, lost: 0, unclear: 0, unanswered: 0 };
  for (const [id, p] of Object.entries(ask.people)) for (const x of Object.keys(p.asks ?? {})) out[held?.[id]?.says[x]?.says ?? "unanswered"] += 1;
  return out;
}

/** When this headless run started, by its own record (`index.ts#NIGHT_RUN_KEY`); null when the latest is another. */
function nightStarted(store: Store, run: string): number | null {
  try {
    const v = JSON.parse(store.getMeta("dream.night") ?? "null") as { run?: unknown; startedAt?: unknown } | null;
    return v !== null && v.run === run && typeof v.startedAt === "number" ? v.startedAt : null;
  } catch {
    return null;
  }
}

// ── a night, put back ───────────────────────────────────────────────────────

/** A card as a night found or left it: ids and times, no words. `read`, after: only what that night read. */
type CardThen = Pick<CardRecord, "who" | "role" | "over" | "facts" | "best" | "doubt" | "why" | "checkedAt"> & { readonly read?: readonly string[] };
interface CardsNight {
  readonly before: Readonly<Record<string, CardThen>>;
  readonly after: Readonly<Record<string, CardThen>>;
  readonly replaced: Readonly<Record<string, string>>;
  readonly dream: string | null;
  readonly at: number;
  readonly date: string;
  readonly people: number;
  readonly facts: readonly string[];
  readonly best: number;
  readonly kept: Readonly<Record<string, readonly string[]>>;
  readonly dropped: Readonly<Record<string, readonly string[]>>;
  /** What it read as a request in words of no list, and what that took off, on any card. */
  readonly requests?: readonly string[];
  readonly hidden?: readonly string[];
  /** Whom it left out of sight, because the owner asked. */
  readonly out?: readonly string[];
  /** What it called a confidence. */
  readonly confided?: readonly string[];
  readonly refused: number;
  /** What it answered for (decision 24): ids, hashes and answers; and how many of each answer. */
  readonly held?: Readonly<Record<string, { readonly read: Readonly<Record<string, string>>; readonly says: Readonly<Record<string, Answered>>; readonly was: Readonly<Record<string, Answered | null>> }>>;
  readonly asked?: Readonly<Record<Says | "unanswered", number>>;
  readonly undone?: string;
}
const cardThen = (r: CardRecord): CardThen => ({ who: r.who, role: r.role, over: r.over, facts: r.facts, best: r.best, doubt: r.doubt, why: r.why, checkedAt: r.checkedAt });

export interface CardsUndone {
  readonly run: string;
  readonly date: string;
  /** Cards put back. */
  readonly people: number;
  /** Facts it wrote, taken off; and ones it took off, back on. */
  readonly off: number;
  readonly back: number;
  /** Left as they are: a later night changed them, or what they stood on has gone, changed or was told in confidence. */
  readonly left: number;
  /** What it read as a request to hold something, no longer read so. */
  readonly lifted: number;
}

/**
 * WHAT A CARDS NIGHT DID, for a person to look at: counts and ids, no words.
 * What it kept, or let go, though something may cover it is the part to check:
 * a wrong keep shows someone's secret. The night of that dream, or the newest.
 */
export function cardsNightLines(store: Store, dream?: string): string[] {
  const found = cardNights(store).filter((n) => dream === undefined || n.night.dream === dream).at(-1);
  if (found === undefined) return [];
  const { run, night } = found;
  const n = (k: number, one: string, many = `${one}s`): string => `${String(k)} ${k === 1 ? one : many}`;
  const each = (r: Readonly<Record<string, readonly string[]>> | undefined): string[] => Object.entries(r ?? {}).map(([id, by]) => `    ${id}, may be covered by ${by.map((x) => (x === ERASED_CAUSE ? "a memory erased since" : x)).join(", ")}`);
  const kept = each(night.kept);
  const dropped = each(night.dropped);
  return [
    `Person cards, ${night.date}: ${n(night.people, "person", "people")} answered about, ${n(night.facts.length, "fact")} written, ${n(night.best, "best memory", "best memories")} chosen, ${String(kept.length)} kept in doubt, ${String(dropped.length)} let go, ${String(night.refused)} refused${night.undone === undefined ? "" : `; taken back ${night.undone}`}`,
    ...(kept.length === 0 ? [] : ["  Kept though something told in confidence may cover it:", ...kept]),
    ...(dropped.length === 0 ? [] : ["  Let go, because the night didn't say it may stay:", ...dropped]),
    ...((night.requests ?? []).length === 0 ? [] : [`  Read as asking for something to be held: ${(night.requests ?? []).join(", ")}`, ...((night.hidden ?? []).length === 0 ? [] : [`    ${n((night.hidden ?? []).length, "fact or best memory is off its card", "facts and best memories are off their cards")} until a night has looked: ${(night.hidden ?? []).join(", ")}`])]),
    ...((night.out ?? []).length === 0 ? [] : [`  Kept out of sight, as asked: ${(night.out ?? []).join(", ")} (counterparts person-cards-show unhide <id> brings one back)`]),
    ...(night.undone === undefined ? [`  Take it back: counterparts dream --undo-cards ${run}`] : []),
  ];
}

/** What the nights kept about cards, gone (decision 19); the facts themselves are the console's to erase (`person-cards-show clear`). */
export function forgetCards(store: Store): void {
  // Who is held for a loss stays held on whatever card is written next, one told since the last night too: ids and dates, no words.
  sweepCards({ store });
  const held = cardPeople(store).flatMap((id) => {
    const { over } = cardRecord(store, id);
    return over === null || over.how === "no" ? [] : [[id, over] as const];
  });
  for (const key of [...[PERSON_CARD_PREFIX, HOLD_PREFIX, CARDS_NIGHT_PREFIX].flatMap((p) => [...store.metaWithPrefix(p).keys()]), CARDS_ASK_KEY, CARDS_READ_KEY, CARDS_START_KEY]) store.updateMeta(key, () => null);
  for (const [id, over] of held) saveRecord(store, id, { ...cardRecord(store, id), over });
}

/** What a taken-back night came to, said. */
export function cardsUndoneLine(u: CardsUndone): string {
  const n = (k: number, one: string): string => `${String(k)} ${one}${k === 1 ? "" : "s"}`;
  return `The person cards of ${u.date} went back to what they were: ${n(u.people, "card")}, ${n(u.off, "fact")} taken off and ${n(u.back, "fact")} back on.${u.left === 0 ? "" : ` ${u.left === 1 ? "1 fact or best memory was left as it is" : `${String(u.left)} facts or best memories were left as they are`}: changed or deleted since, or covered by something told in confidence.`}${u.lifted === 0 ? "" : ` ${n(u.lifted, "request")} it had heard no longer ${u.lifted === 1 ? "holds" : "hold"} anything.`}`;
}

function cardNights(store: Store): { readonly run: string; readonly night: CardsNight }[] {
  return [...store.metaWithPrefix(CARDS_NIGHT_PREFIX)]
    .flatMap(([key, value]) => {
      try {
        const night = JSON.parse(value) as CardsNight;
        return typeof night.after === "object" ? [{ run: key.slice(CARDS_NIGHT_PREFIX.length), night }] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.night.at - b.night.at);
}

/**
 * ONE CARDS NIGHT, TAKEN BACK: the facts, best memories, relations and
 * judgements go back to what they were, except where a later night changed them
 * since, and what it read is unread. By the dream of that night (undoing a dream
 * takes its cards back too), by run, or the newest one standing. Null: none.
 *
 * NOTHING IS REVEALED (decision 15): what it called a confidence stays one
 * (`person.held`), nothing goes back that one gives away, and what one may cover
 * goes back in doubt. What it read as a request is no longer one (decision 14).
 * ALL OF IT OR NONE: one transaction; what was deleted since is left and counted.
 */
export function undoCardsNight(store: Store, which: { readonly run?: string; readonly dream?: string } = {}): CardsUndone | null {
  let out: CardsUndone | null = null;
  const nights = cardNights(store);
  const found = nights.filter((n) => n.night.undone === undefined && (which.run === undefined || n.run === which.run) && (which.dream === undefined || n.night.dream === which.dream)).at(-1);
  if (found === undefined) return null;
  // A loss told since is on their record first, so it holds them after the undo too.
  const now = new Night({ store });
  for (const id of cardPeople(store)) {
    const r = cardRecord(store, id);
    if (id !== OWNER_CARD_ID) saveRecord(store, id, { ...r, over: toldSince(store, now, id, r, nameWords(store.row(id)), ownerWords(store)) });
  }
  store.updateMeta(`${CARDS_NIGHT_PREFIX}${found.run}`, () => {
    out = putBack(store, found, nights);
    return JSON.stringify({ ...found.night, undone: store.today() } satisfies CardsNight);
  });
  return out;
}

interface RunNight {
  readonly run: string;
  readonly night: CardsNight;
}

function putBack(store: Store, { run, night }: RunNight, nights: readonly RunNight[]): CardsUndone {
  const undone = nights.filter((n) => n.run === run || n.night.undone !== undefined);
  const undoneRuns = new Set(undone.map((n) => n.run));
  // ITS REQUESTS ARE LIFTED, from every card, and so is one an earlier undo lifted.
  const lifted = new Set(undone.flatMap((n) => n.night.requests ?? []));
  for (const n of nights) if (!undoneRuns.has(n.run)) for (const x of n.night.requests ?? []) lifted.delete(x);
  const marked = heldIds(store, ASKED_KEY);
  const lifting = [...lifted].filter((x) => marked.has(x)).length;
  if (lifting > 0) store.setMeta(ASKED_KEY, JSON.stringify([...marked].filter((x) => !lifted.has(x))));
  const free = (r: Pick<CardRecord, "doubt" | "why">): Pick<CardRecord, "doubt" | "why"> => {
    const why = Object.fromEntries(Object.entries(r.why).map(([x, by]) => [x, by.filter((c) => !lifted.has(c))]));
    const doubt = r.doubt.filter((x) => (r.why[x] ?? []).length === 0 || (why[x] ?? []).length > 0);
    return { doubt, why: Object.fromEntries(doubt.map((x) => [x, why[x] ?? []])) };
  };
  if (lifted.size > 0) for (const p of cardPeople(store)) saveRecord(store, p, { ...cardRecord(store, p), ...free(cardRecord(store, p)) });
  // What any standing word, this night's too, says was told in confidence: news to every card.
  const look = new Night({ store }, new Set(nights.flatMap((n) => n.night.confided ?? [])));
  const checks = look.checks;
  // WHAT IT ANSWERED FOR is unanswered again (decision 24), unless a later night or the owner has spoken since.
  for (const [person, h] of Object.entries(night.held ?? {})) {
    const r = holdRecord(store, person);
    const later = new Set(nights.filter((n) => n.night.at > night.at && !undoneRuns.has(n.run)).flatMap((n) => Object.keys(n.night.held?.[person]?.read ?? {})));
    const says: Record<string, Answered> = { ...r.says };
    for (const [x, was] of Object.entries(h.was)) {
      if (says[x]?.run !== run) continue;
      if (was === null || (was.run !== undefined && undoneRuns.has(was.run))) delete says[x];
      else says[x] = was;
    }
    const { asked: _nights, ...rest } = r;
    saveHold(store, person, { ...rest, says, read: Object.fromEntries(Object.entries(r.read).filter(([x, hash]) => h.read[x] !== hash || later.has(x))) });
  }
  let off = 0;
  let back = 0;
  let left = 0;
  for (const [person, b] of Object.entries(night.before)) {
    const a = night.after[person];
    if (a === undefined) continue;
    const r = cardRecord(store, person);
    const names = person === OWNER_CARD_ID ? new Set<string>() : nameWords(store.row(person));
    const why: Record<string, readonly string[]> = {};
    /** May it go back? Not what a confidence gives away; what one may cover, in doubt. */
    const may = (id: string, text: string): boolean => {
      if (look.givenAway(text, person, names)) return false;
      const by = look.causes(id, text, person, names, b.checkedAt);
      if (by.length > 0) why[id] = by;
      return true;
    };
    const bestOf = (t: CardThen): string[] => t.best.map((x) => x.id);
    const wrote = a.facts.filter((id) => !b.facts.includes(id));
    // One replaced or taken off since: its place is another night's now.
    const moved = new Set(wrote.filter((id) => !r.facts.includes(id)));
    left += moved.size;
    const facts = r.facts.filter((id) => !wrote.includes(id));
    for (const id of wrote) {
      if (moved.has(id)) continue;
      // Deleted since, and still held or gone: nothing of it to take off.
      if (checks.gone(id)) {
        left += 1;
        continue;
      }
      const row = store.row(id);
      if (row !== undefined && row.archived === 0) store.archive(id, CARD_UNDONE_REASON);
      for (const s of cardFactOf(row)?.sources ?? []) {
        store.restoreEdge(id, s, null);
        store.restoreEdge(s, id, null);
      }
      off += 1;
    }
    const taken = new Set([...moved].map((id) => night.replaced[id]));
    const again: string[] = [];
    for (const id of b.facts.filter((x) => !a.facts.includes(x) && !facts.includes(x))) {
      const row = store.row(id);
      const card = cardFactOf(row);
      const stands = row !== undefined && card !== null && !undoneRuns.has(card.run) && !taken.has(id) && may(id, row.body) && !checks.gone(id) && !checks.confided(id) && checks.sourcesBlocked(card.sources, card.at) === null;
      if (stands && store.restoreSuperseded(id, CARD_FACT_REASON)) again.push(id);
      else left += 1;
    }
    const added = bestOf(a).filter((id) => !bestOf(b).includes(id));
    const gone = b.best.filter((x) => !bestOf(a).includes(x.id) && !r.best.some((y) => y.id === x.id));
    const had = gone.filter((x) => {
      const row = store.row(x.id);
      return row !== undefined && checks.bestBlocked(x.id) === null && may(x.id, cardTitle(row));
    });
    left += gone.length - had.length;
    const best = [...r.best.filter((x) => !added.includes(x.id)), ...had].sort((x, y) => order(bestOf(b), x.id) - order(bestOf(b), y.id)).slice(0, BEST_PER_PERSON);
    back += again.length;
    const on = [...facts, ...again, ...best.map((x) => x.id)];
    const was = free(b);
    const doubt = [...new Set([...r.doubt, ...was.doubt, ...Object.keys(why)])].filter((id) => on.includes(id));
    const read = new Set(a.read ?? []);
    const put: CardRecord = {
      who: r.who === a.who ? b.who : r.who,
      role: JSON.stringify(r.role) === JSON.stringify(a.role) ? b.role : r.role,
      // An ending it read is one still to be read: nothing shows until a night has.
      over: JSON.stringify(r.over) !== JSON.stringify(a.over) || JSON.stringify(a.over) === JSON.stringify(b.over ?? null) ? r.over : a.over !== null && a.over !== undefined && a.over.how !== "no" ? { how: a.over.how, at: a.over.at, sure: false, ...(a.over.heldAt === undefined ? {} : { heldAt: a.over.heldAt }), ...carried(a.over), ...(b.over?.doubted === undefined ? {} : { doubted: b.over.doubted }) } : (b.over ?? null),
      facts: [...facts, ...again],
      best,
      doubt,
      why: Object.fromEntries(doubt.map((id) => [id, [...new Set([...(r.why[id] ?? []), ...(was.why[id] ?? []), ...(why[id] ?? [])])]])),
      read: r.read.filter((id) => !read.has(id)),
      // What came back hasn't been held against anything told since that night: look from there again.
      checkedAt: again.length + had.length > 0 ? Math.min(r.checkedAt, b.checkedAt) : r.checkedAt,
    };
    // A hold outlives the card it was on: nobody comes back by an undo.
    const empty = put.who === null && (put.over === null || put.over.how === "no") && put.facts.length + put.best.length + put.read.length === 0;
    if (empty) store.updateMeta(`${PERSON_CARD_PREFIX}${person}`, () => null);
    else saveRecord(store, person, put);
  }
  return { run, date: night.date, people: Object.keys(night.before).length, off, back, left, lifted: lifting };
}

const order = (list: readonly string[], id: string): number => (list.includes(id) ? list.indexOf(id) : list.length);

/** The cards child's prompt. */
export function cardsPrompt(input: { readonly session: string; readonly ownerName: string | null; readonly hold?: boolean }): string {
  const who = input.ownerName ?? "the owner";
  return [
    `You are the counterpart of ${who}, at night, keeping a small card on each person you both know: what someone close would just know about them.`,
    "",
    `1. Call the dream tool with phase "cards" and session: ${input.session}. It shows a few people, with memories of them you may not have read before.`,
    `2. Call the dream tool once more with phase "cards", session: ${input.session}, and your answer:`,
    '   - `people`: one entry for each person: {"id", "kind", "relation", "relationFrom", "facts", "best", "off", "keep", "noLonger", "ended", "endedFrom", "died", "mention"}.',
    `     - \`kind\`: "person" or "ai" for a real person or AI that ${who} or you actually know or deal with. "no" for anyone else: an invented character, an author, a historical or famous person, yourself. If you aren't sure, "no". For a "no", leave the rest out.`,
    `       Your own life counts as much as ${who}'s: if your memories treat someone as family, a friend or anyone else in your life, they are real to this card. Judge "invented" by how the memories themselves speak of someone: as part of a life being lived, or as part of a story, a game or a test that is being talked about.`,
    `     - \`relation\` (not for ${who}): who they are to ${who}, only if a memory says so, with that memory's id in \`relationFrom\`. One of: ${RELATIONS.join(", ")}. Never guess it: leave it out if nobody said it. Someone else's son is not ${who}'s child, nor is "my daughter's teacher". "none" takes a relation off that isn't so any more.`,
    `     - \`ended\`, with the memories that tell it in \`endedFrom\`: "died" if they have died; "over" if it has ended between them and ${who}: a break-up, a divorce, no contact any more; "no" to bring someone back, where a line says MAY HAVE, HAD or HELD. It must name its reason in \`endedFrom\`: the memory that raised it, if you read it whole and it plainly tells of no such thing or is about someone else; or a newer one that plainly shows them living these days (they rang today, came for dinner last night) or takes it back as a mistake, or, after a parting, that they are together again. "I miss them" is no reason, nor is what others did. If you aren't sure, leave \`ended\` out: they stay out of sight, and you are asked again. A row, or something said in anger, is not an ending. After a break-up or a divorce give \`relation\` "former-partner" too, and keep to plain facts: nothing from living together, of the bed or the home, or of the parting, and no best memories.`,
    "       After a death every fact is about then: past tense, and only what someone who misses them would be glad to read. If you aren't sure, write nothing. Say nothing of how they died. On other people's cards don't speak of someone who has died or been parted from, unless it is plainly of then.",
    "     - `noLonger`: the ids of facts or best memories that were wrong or aren't so any more, and \"relation\" if the relation isn't. A memory's id takes off every fact that came from it. They come off, nothing is held as a secret, and the right fact may be written tonight.",
    "     - `died`: [{\"id\", \"died\"}], one for every id under DID ... DIE, asked of this one person and no other. \"yes\" only if that memory says that they themselves have died. \"no\" if the death in it is somebody else's, or has no name, or is a thing's. One memory may name several people, so read it again for each: \"Mavis's death reached us as we shared out the books with Chipo\" is yes for Mavis and no for Chipo. If you can't tell, leave that id out, and you are asked again.",
    `     - \`mention\`: [{"id", "unwanted"}], one for every id under ASKED NOT TO MENTION, and read each for this alone, before the facts. "yes" if ${who} asks, in any words, not to hear about this person, not to be asked or reminded of them, or not to have them named or brought up, by you or in some list: also where that is half a sentence in a note about something else ("the roof is done, and I'd be glad of a month without her in it"; "leave him out of it"), and also where it is only for now. "no" for anything else, and for a thing about them that others mustn't be told. After a "yes" their card is out of sight, for as long as was asked; one you miss is shown again tomorrow.`,
    `     - \`facts\`: [{"text", "from", "replaces"}]. At most ${String(CARDS_TUNABLES.FACTS_PER_NIGHT)} tonight for everyone together, so choose. Standing things: food and allergies, family, work, what they love, how they like things done, a plan that names them. Not a passing event, nor something said in anger.`,
    "       FAIR TO THEM, as if they might read it: no judgement of their character, " + (HEALTH_SAID_BY_OWNER ? `an illness only if ${who} said it, ` : "no illness, diagnosis or addiction, ") + "no former name, and nothing private that somebody else told. A claim that isn't their own or " + `${who}'s says whose it is ("Tamsin says ..."). Leave out what you wouldn't say with them in the room.`,
    `       \`text\`: one short sentence, up to ${String(CARDS_TUNABLES.FACT_CHARS)} characters, in the third person ("Her sister lives in Bergen", never "my sister"), keeping their own words where you can. If it is about your own family, say "the assistant's". Seen twice or more: "usually". Seen once: say "once".`,
    "       `from`: the ids of the memories it comes from, from the whole ones only. `replaces`: the id of a fact on the card that this one updates.",
    "       What someone said outranks what you worked out, and their newest word wins. Leave out a guess that disagrees with them.",
    `     - \`best\`: up to ${String(BEST_PER_PERSON)} ids of memories marked *, best first, chosen from what they say in full: the ones that would come to mind first about them. Moments and turning points, not the newest and not tasks. Keep what is there unless another is clearly better.`,
    "     - `off`: the ids of facts or best memories on the card to take off because something told in confidence covers them or they would hint at it, even in other words: what they came from is then held as a secret for good. For anything else use `noLonger`. Read the list of confidences against each card.",
    "     - `keep`: the ids marked IN DOUBT that the confidences and requests named beside them don't cover. Read those first. Any you leave out come off. If you are unsure, leave it out.",
    ...(input.hold === true
      ? [
          `     - \`changes\`: for each line under DOES IT CHANGE THIS CARD?, {"id", "says"}: "nothing" if every line on the card is as true after it, and what someone would do or say about this person because of the card is as right; "lost" if it may tell that they have died, that it has ended between them and ${who}, or that ${who} doesn't want to be reminded of them, however it is put; "something" if it is none of those and any of the card isn't true after it (they have moved, fallen ill, stopped or started something the card speaks of): then take each fact it makes untrue off with \`noLonger\`; "unclear" if you can't tell whether it is about them, or whether it is a loss. Judge it against each fact in turn. Answer every one, and use none of its words anywhere.`,
          "       Give every person here an entry, also one with nothing new to write: their card isn't shown until you have. If a memory you read makes a fact untrue, say so with `noLonger` or `replaces`.",
        ]
      : []),
    "   - `confided`: the ids of any memory here that was told in confidence, or with a condition on who may hear it, however it was put.",
    "   - `requests`: the ids of anything under \"Said lately\" that asks for something to be held without saying what (\"that stays here\"). What was told around then comes off every card until a night has looked, so mark only what is clearly such an ask, and put in `keep` what is on a card tonight and it clearly doesn't mean.",
    "   - `keep`, beside `people`: ids under \"In doubt on other cards\" that the request named beside them clearly didn't mean. The rest stay off and are asked about again.",
    "   A memory marked MAY BE WHAT ... MEANS: read that request, and leave the memory out unless it clearly means something else.",
    "   Nothing told in confidence goes on a card, in a fact or as a best memory, and nothing that would give it away. Nor a best memory whose title tells something sensitive about someone else. If you are unsure, leave it out.",
    "   People can share a first name. Use a memory only if it is clearly about this person; if you can't tell, leave it out.",
    `   For ${who}'s own card, leave out what your page already says.`,
    "   An empty list is a good answer.",
    "   If the reply has `again`, you left some of `mention` out: call it once more with `people` only, and in it only {\"id\", \"mention\"} for those. Anyone you don't answer for stays out of sight.",
    "3. Then end with one line saying how many cards you wrote on.",
  ].join("\n");
}
