/**
 * THE NIGHT WRITES PERSON CARDS (2026-12-23, an experiment, off unless the
 * store's `dream.cards` is `on`; `person-card.ts` has the record, the read and
 * the switch). A child of its own after the tagging, as `tags.ts` is: the
 * dream's room and words are untouched, and with the switch off nothing here
 * runs.
 *
 * One ask, one answer. The ask picks the owner and up to `PEOPLE` others whose
 * memories no cards night has read yet, and shows those memories whole,
 * originals only, within one tool result (`ROOM_CHARS`). The answer says who
 * each one is, and gives standing facts and best memories.
 *
 * A FEW PEOPLE ARE READ IN FULL FIRST (2026-12-29, `askCardFull`), a child each:
 * every memory of theirs skimmed as a line, the chosen ones read whole, and the
 * whole card written in order of what matters most. Its answer goes through
 * `applyCards` too, so everything below holds for it; only the night's counts
 * (`FACTS_PER_NIGHT`, `FACTS_EACH`, one best memory changed) are the one ask's.
 *
 * HELD BY CODE, whatever the answer says:
 *   - a fact cites only memories this ask showed for that person, and those
 *     are never a summary, a night's own words, a corrected memory, or one
 *     told in confidence (`confided.ts`): a fact would drop the condition;
 *   - who said it is read off the sources, the weakest one's;
 *   - the owner's words are never replaced by a guess, nor a newer statement
 *     by an older one;
 *   - at most `FACTS_PER_NIGHT` facts a night, `BEST_PER_PERSON` best
 *     memories, and one of those changed a night;
 *   - a relation only when a memory that isn't a guess says it;
 *   - the self page is never written.
 *
 * NOTHING IS HELD BACK from a card (2026-12-28): what may be a death, a parting
 * or an ask not to bring someone up is said at its top (`person-card.ts#topLine`),
 * and the night is asked whether it is so.
 */
import { Associate } from "../associate/index.js";
import { notPublicOnly, soundsConfided } from "../confided.js";
import {
  BEST_PER_PERSON,
  CardChecks,
  HELD_KEY,
  Heard,
  NOT_SURNAMES,
  OWNER_CARD_ID,
  PERSON_CARD_PREFIX,
  RELATIONS,
  cardFactOf,
  cardPeople,
  cardRecord,
  cardTitle,
  cardsWriting,
  clearlyAbout,
  confidenceRow,
  heldIds,
  isCardFact,
  isOut,
  maybePerson,
  nameWords,
  outOfSight,
  NOT_PUBLIC_NOTE,
  ownFact,
  withoutNote,
  saysWho,
  ownerCoreId,
  relationStands,
  saveRecord,
  factWeight,
  setOut,
  strengthOf,
  weightOf,
  wordsOf,
  writtenOrder,
} from "../person-card.js";
import type { CardRecord, Ending, Relation } from "../person-card.js";
import { TUNABLES as PHYSICS } from "../physics/index.js";
import { wireChars } from "../fit/index.js";
import { ownerNames } from "../sleep/index.js";
import { isReaderHostRow, saidByOf } from "../store/index.js";
import type { MemoryRow, SaidBy, Store } from "../store/index.js";
import { isTold } from "../told.js";
import { HEALTH_SAID_BY_OWNER, heardFrom, leaveLasts, namesPerson, saysEnded, saysTogetherAgain, saysWhose, sensitive, unfair } from "../card-words.js";
import { headOf } from "../recall/standing.js";
import { isNightRow } from "./slices.js";

export const CARDS_TUNABLES = {
  /** The owner comes beside these. Five since 2026-12-29 (twelve for a day, five before): a few people a night, each done properly; the closest get a full read (`FULL_PEOPLE`). */
  PEOPLE: 5,
  /** A FULL READ (`askCardFull`): how many people get one a night, before the ask above. */
  FULL_PEOPLE: 3,
  /** Nobody with fewer memories than this needs one: the ordinary ask covers them. */
  FULL_MIN: 8,
  /** The most memories the writer may open whole in one full read. */
  FULL_OPEN: 40,
  /**
   * The skim's room, every line of it, in characters: about 450 memories when they are long (measured: 454 lines of a title of 80 and two sentences, about 330 characters each), some 1,500 when a line is the hundred or so a short memory makes. Past it the person's time is cut into
   * `SKIM_SLICES` equal stretches and each gives the same number of lines, the owner's own words first and then the
   * strongest, and the ask says how many were left out.
   */
  SKIM_CHARS: 150_000,
  SKIM_SLICES: 24,
  /** In a skim line: the most of the title, and of the sentence that names the person. */
  SKIM_TITLE_CHARS: 80,
  SKIM_LINE_CHARS: 260,
  /** The opened memories' room, over all the parts they are served in. */
  OPEN_CHARS: 110_000,
  /** Someone read in full is read in full again once this many memories were told of them since, AND this share of what was read then, AND this many days have passed (counted with half a day's give: the seventh night may start a little earlier than the first did). The owner too. */
  REREAD_MIN: 15,
  REREAD_SHARE: 0.25,
  REREAD_REST: 7,
  /** `dream --card` waits this long on an ask another run has not answered yet (a night's cards step, or another read). */
  ASK_BUSY_MS: 20 * 60_000,
  FACTS_PER_NIGHT: 12,
  /** Of those, for one person: a second person's first fact is worth more than one's fourth. */
  FACTS_EACH: 3,
  /**
   * Live facts one card holds: a loose bound (24 since 2026-12-29; 6 before, 10 at first). Past it a new one takes
   * the place of one named, or of the lightest. A session is shown three at a time (`person-cards-show.ts#CARD_LIMITS`).
   */
  FACTS_PER_PERSON: 24,
  /** The fewest of a card's facts an ask lists, the heaviest, when every fact of every card would not fit. */
  FACTS_LISTED: 6,
  FACT_CHARS: 220,
  /** Memories saying who someone is to the owner, shown before the rest while the card doesn't say. */
  RELATION_FIRST: 2,
  /** How much of the counterpart's own page its night reader is given. */
  PAGE_CHARS: 400,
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
  /** Of what may tell of an ending, how many are shown beside the question, the newest, and how much of each. */
  TELLS: 4,
  TELL_CHARS: 600,
  /** How many of a person's unread memories, newest first, are looked at in one night. */
  LOOK: 300,
  /** Nobody with fewer memories than this is asked about. */
  MIN_MEMORIES: 2,
  /** Someone judged not to have a card is asked about again after this many memories told since. */
  ASK_AGAIN: 20,
  /** The owner, whom something is told of every day, is asked about every other night. */
  OWNER_REST_MS: 36 * 3_600_000,
  RECENT_DAYS: 7,
};

/** What tonight's ask showed (one row, the latest run's), and what each night did. */
export const CARDS_ASK_KEY = "cards.ask";
export const CARDS_NIGHT_PREFIX = "cards.night.";
/** What builds up to 0.4.14 kept to hold cards back. Nothing reads them now. */
const OLD_KEYS = ["cards.read", "people.cards.start", "person.asked"];
const OLD_HOLD_PREFIX = "person.hold.";
/** A card fact the night took off: replaced, or its source changed. */
export const CARD_FACT_REASON = "card-fact-replaced";

/** One it wrote, on a night that was taken back. */
export const CARD_UNDONE_REASON = "cards-night-undone";

export interface CardsContext {
  readonly store: Store;
  readonly gate: (text: string, sessionId: string) => { ok: true; text: string } | { ok: false; reason: string };
  readonly page: () => string | null;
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
  readonly at: number;
  /** The most facts a card was listed with, when the ask had to list fewer than a card holds. */
  readonly listed?: number;
  readonly people: Readonly<Record<string, AskPerson>>;
  /** A full read of one person: what was skimmed, by line number, how many more there was no room for, and whether the chosen ones were opened yet. */
  readonly full?: { readonly person: string; readonly skim: readonly string[]; readonly left: number; readonly open?: true };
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

const flat = (s: string): string => s.replace(/\s+/gu, " ").trim();
const felt = (r: MemoryRow): number => (typeof r.feeling_peak === "number" ? r.feeling_peak : 0);
const metaOf = (row: Pick<MemoryRow, "meta">): Record<string, unknown> => {
  try {
    return (JSON.parse(row.meta) as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
};

/** One night's view of the store: what may be read for a card. */
class Night {
  readonly store: Store;
  readonly heard: Heard;
  readonly checks: CardChecks;
  /** The live memories marked as about the owner. */
  readonly mine: ReadonlySet<string>;
  /** The memories that may be originals, by what one read of the table says: `original` still has to agree. */
  readonly light = new Map<string, { readonly at: number; readonly day: number; readonly chars: number }>();
  readonly closed: ReadonlySet<string>;

  constructor(ctx: Pick<CardsContext, "store" | "closed">) {
    this.store = ctx.store;
    this.heard = new Heard(ctx.store, { all: true });
    this.checks = this.heard.checks;
    this.closed = ctx.closed?.() ?? new Set();
    const mine = new Set<string>();
    for (const m of ctx.store.memoryTextsForCards()) {
      if (m.archived !== 0) continue;
      if (m.about === "owner") mine.add(m.id);
      if (confidenceRow(m) && m.source !== "episode") this.light.set(m.id, { at: m.created_at ?? 0, day: m.birth_day, chars: m.body.length });
    }
    this.mine = mine;
  }

  /** An original: lived, still standing, readable tonight, not confided. */
  original(row: MemoryRow | undefined): row is MemoryRow {
    if (row === undefined || row.type !== "memory" || row.archived === 1 || row.body === "") return false;
    if (isNightRow(row) || row.source === "episode" || isTold(row) || isReaderHostRow(row) || isCardFact(row)) return false;
    if (this.closed.has(row.id) || this.checks.gone(row.id) || this.checks.overtaken(row.id)) return false;
    // One written on a card in a session is a fact already: a fact drawn from it would say it twice.
    if (this.store.onCardIds().has(row.id)) return false;
    return !this.checks.secret(row.id);
  }

  /** An original that is not personal either: a relation or an ending carries no note, so it is read from these only, as before 2026-12-31. */
  plain(row: MemoryRow | undefined): row is MemoryRow {
    return this.original(row) && !this.checks.confided(row.id);
  }

  /** The memories a guess at an ending rests on that may be shown tonight, newest first. */
  tells(over: Ending | null): MemoryRow[] {
    if (over === null || over.sure) return [];
    return Object.keys(over.at)
      .filter((id) => !this.closed.has(id) && this.checks.sourcesBlocked([id], over.at) === null)
      .map((id) => this.store.row(id) as MemoryRow)
      .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))
      .slice(0, CARDS_TUNABLES.TELLS);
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
    if ((row.kind !== "person" && row.kind !== "entity") || !maybePerson(row)) continue;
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

/**
 * WHAT NO LONGER STANDS COMES OFF EVERY CARD, with no model: its sources are
 * read again. And what was told since the last look that may be an ending, or an
 * ask to leave someone out, goes on their record.
 */
export function sweepCards(store: Store): number {
  forgetErased(store);
  const at = store.now();
  const heard = new Heard(store, { all: true });
  const { checks } = heard;
  let off = 0;
  for (const person of cardPeople(store)) {
    const r = cardRecord(store, person);
    const { mark, over } = heard.now(person);
    if (mark !== undefined && JSON.stringify(mark) !== JSON.stringify(outOfSight(store)[person])) setOut(store, person, mark);
    const again = new Set<string>();
    const heirs: string[] = [];
    const swapped = new Map<string, string>();
    let saidWho = r.saidWho;
    // A REMOVED PERSON, OR ONE A NIGHT ANSWERED "NO" ON, HAS NO CARD: what a session wrote on it is let go, a memory
    // like any other again (the night's duplicate check, a dream and a reflection may have it).
    const whose = person === OWNER_CARD_ID ? undefined : store.row(person);
    const shut = person !== OWNER_CARD_ID && (r.who === "no" || whose === undefined || whose.archived === 1 || checks.gone(person));
    const open = !shut && cardClosed(store, checks, person) === null;
    const facts = r.facts.filter((id) => !(shut && (r.said ?? []).includes(id))).flatMap((id) => {
      const why = checks.factBlocked(id);
      if (why === null) return [id];
      const row = store.row(id);
      for (const s of cardFactOf(row)?.sources ?? []) again.add(s);
      // Deleted, and on hold until it is erased: already out of every read, and not to be touched.
      // Only what a night wrote is the cards' to archive: a memory written in a session just comes off the card.
      if (row !== undefined && row.archived === 0 && !checks.gone(id) && isCardFact(row)) store.archive(id, CARD_FACT_REASON);
      // CHANGED OR CORRECTED (a correction archives what it corrects): the memory that says it now takes its place.
      const heir = open && (why === "corrected" || why === "archived") ? heirOf(store, checks, person, id, [...r.facts, ...heirs]) : null;
      if (heir !== null && "id" in heir && !heir.there) {
        heirs.push(heir.id);
        swapped.set(id, heir.id);
        if (saysWho(r, row)) saidWho = heir.id;
        return [heir.id];
      }
      off += 1;
      return [];
    });
    // Someone read before `askedAt` was kept counts as asked at their last look.
    const role = r.role !== null && relationStands(checks, r.role.at) ? r.role : null;
    if (role === null && r.role !== null) for (const s of Object.keys(r.role.at)) again.add(s);
    saveRecord(store, person, { ...r, over, facts, role, best: r.best.filter((b) => checks.bestBlocked(b.id) === null), said: [...(r.said ?? []), ...heirs], ...(r.ordered === undefined ? {} : { ordered: r.ordered.map((x) => swapped.get(x) ?? x) }), ...(saidWho === undefined ? {} : { saidWho }), read: [...new Set([...r.read, ...heirs])].filter((id) => !again.has(id) && store.row(id) !== undefined), checkedAt: at, ...(r.askedAt === undefined && r.who !== null && r.checkedAt > 0 ? { askedAt: r.checkedAt } : {}) });
  }
  return off;
}

/**
 * NO PRINT OF AN ERASED MEMORY'S WORDS STAYS WITH THE CARDS (2026-12-23), nothing to check a guess against: its id and
 * hash come out of every record, the last ask, and every night's before and after. `also`: one about to be erased.
 */
export function forgetErased(store: Store): void {
  for (const key of [...OLD_KEYS, ...store.metaWithPrefix(OLD_HOLD_PREFIX).keys()]) if (store.getMeta(key) !== undefined) store.updateMeta(key, () => null);
  const known = new Map<string, boolean>();
  const erased = (x: unknown): boolean => {
    if (typeof x === "object" && x !== null) return erased((x as { id?: unknown }).id);
    if (typeof x !== "string") return false;
    if (!known.has(x)) {
      const row = store.row(x);
      known.set(x, row !== undefined && row.body === "" && row.content_hash === "");
    }
    return known.get(x) === true;
  };
  const clean = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.filter((x) => !erased(x)).map(clean)
      : v !== null && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).filter(([k, x]) => !erased(k) && !(typeof x === "string" && erased(x))).map(([k, x]) => [k, clean(x)]))
        : v;
  for (const [key, was] of [PERSON_CARD_PREFIX, CARDS_NIGHT_PREFIX, CARDS_ASK_KEY].flatMap((p) => [...store.metaWithPrefix(p)])) {
    const cleaned = (said: string): string | null => {
      try {
        return JSON.stringify(clean(JSON.parse(said)));
      } catch {
        // Unreadable, so nothing can be checked in it.
        return null;
      }
    };
    // What it says by then, not what it said when this began: a card may be written meanwhile.
    if (cleaned(was) !== was) store.updateMeta(key, (said) => (said === undefined ? undefined : cleaned(said)));
  }
}

/** Who is asked about tonight, with what. Reads only. */
export function cardsBundle(ctx: CardsContext, night: Night = new Night(ctx)): CardsBundle {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  if (cardsWriting(store) !== "on") return { on: false, people: [] };
  const day = store.livedDay();
  const power = (r: MemoryRow): number => strengthOf(store, r.id, day);
  const waiting: { who: Known; unread: string[]; guess: boolean; first: boolean; rank: number; asked: number; thin: boolean }[] = [];
  const all = everyone(ctx, night);
  const owners = all.find((p) => p.id === OWNER_CARD_ID)?.names ?? new Set<string>();
  for (const who of all) {
    const r = cardRecord(store, who.id);
    const read = new Set(r.read);
    const unread = who.memories.filter((id) => !read.has(id) && (night.light.get(id)?.chars ?? Infinity) <= T.MEMORY_CHARS);
    if (outOfSight(store)[who.id]?.by === "command" && isOut(store, who.id)) continue;
    // An ending nobody has been asked about.
    const guess = r.who !== "no" && r.over?.sure === false && r.over.asked === undefined && night.tells(r.over).length > 0;
    if (!guess && unread.length === 0) continue;
    // One with a card already is asked about again as anyone is: a single "no" may be a slip.
    const asked = r.askedAt ?? 0;
    if (r.who === "no" && r.facts.length + r.best.length === 0 && unread.filter((id) => (night.light.get(id)?.at ?? 0) > asked).length < T.ASK_AGAIN) continue;
    if (who.id === OWNER_CARD_ID && store.now() - asked < T.OWNER_REST_MS) continue;
    // The people of the last days first, then whoever has most nobody has read.
    const recent = unread.filter((id) => day - (night.light.get(id)?.day ?? 0) < T.RECENT_DAYS).length;
    waiting.push({ who, unread, guess, first: !guess && who.id !== OWNER_CARD_ID && r.who === null && r.askedAt === undefined, rank: who.id === OWNER_CARD_ID ? Infinity : (guess ? 1_000 : 0) + recent * 3 + Math.min(unread.length, 30), asked, thin: r.who !== "no" && r.facts.length < T.FACTS_EACH });
  }
  waiting.sort((a, b) => b.rank - a.rank || (a.who.id < b.who.id ? -1 : 1));
  // TWO NEVER ASKED ABOUT FOR EACH ONE AGAIN, or the same few people, whom something is always told of, fill every night.
  const turns = waiting.filter((p) => p.guess || p.who.id === OWNER_CARD_ID);
  const first = waiting.filter((p) => p.first);
  // AGAIN, WHOEVER WAS ASKED ABOUT LONGEST AGO (2026-12-29), or whoever most is told of takes that place every night and
  // a card stays at its first fact. One night's people were asked at the same moment: of those, a card with fewer
  // facts than a night may write before a fuller one, then most news as before.
  const again = waiting.filter((p) => !p.first && !turns.includes(p)).sort((a, b) => a.asked - b.asked || Number(b.thin) - Number(a.thin));
  // Only now is each memory looked at closely, for as many people as a night asks about.
  const newer = (a: string, b: string): number => (night.light.get(b)?.at ?? 0) - (night.light.get(a)?.at ?? 0) || (a < b ? -1 : 1);
  const tonight: { who: Known; unread: MemoryRow[]; seen: MemoryRow[]; is: MemoryRow[] }[] = [];
  const full = (): boolean => tonight.filter((p) => p.who.id !== OWNER_CARD_ID).length >= T.PEOPLE;
  /** Whether they are asked about tonight: not when the night is full, nor with nothing of theirs to read. */
  const take = ({ who, unread, guess }: (typeof waiting)[number]): boolean => {
    if (full()) return false;
    const usable = (ids: readonly string[]): MemoryRow[] => {
      const out: MemoryRow[] = [];
      for (const id of ids) {
        if (out.length >= T.LOOK) break;
        const row = store.row(id);
        if (night.original(row) && (who.id === OWNER_CARD_ID || clearlyAbout(wordsOf(row), who.name, who.aliases))) out.push(row);
      }
      return out;
    };
    const fresh = usable([...unread].sort(newer));
    const mine = new Set(who.memories);
    const seen = usable(cardRecord(store, who.id).read.filter((id) => mine.has(id) && night.light.has(id)));
    if (!guess && (fresh.length === 0 || fresh.length + seen.length < T.MIN_MEMORIES)) return false;
    // WHO THEY ARE TO THE OWNER, till the card says it: however old the memory that tells it, or often read.
    const r = cardRecord(store, who.id);
    const known = who.id === OWNER_CARD_ID || r.who === "ai" || (r.role !== null && r.facts.some((x) => saysWho(r, store.row(x))));
    const is = known ? [] : relationFirst(who.memories.filter((id) => (night.light.get(id)?.chars ?? Infinity) <= T.MEMORY_CHARS).sort(newer).map((id) => store.row(id)).filter((x): x is MemoryRow => night.plain(x) && clearlyAbout(wordsOf(x), who.name, who.aliases)), who.names, owners);
    const there = new Set([...fresh, ...seen].map((x) => x.id));
    seen.push(...is.filter((x) => !there.has(x.id)));
    tonight.push({ who, unread: fresh, seen, is });
    return true;
  };
  for (const p of turns) take(p);
  // The turns are counted in people asked about: someone with nothing clearly theirs to read takes nobody's place,
  // or a few such, first in line every night for never being asked, leave no place for anyone asked again.
  const next = (from: typeof waiting, n: number): void => {
    for (let got = 0; got < n && from.length > 0 && !full(); ) if (take(from.shift() as (typeof waiting)[number])) got += 1;
  };
  while (first.length + again.length > 0 && !full()) {
    next(first, 2);
    next(again, 1);
  }
  // Whoever has least to read first, so what they leave goes to who has most.
  const size = (rows: readonly MemoryRow[]): number => rows.reduce((n, r) => n + wordsOf(r).length + 60, 0);
  const shares = new Map<string, number>();
  let room = T.ROOM_CHARS;
  for (const [i, p] of [...tonight].sort((a, b) => size(a.unread) + size(a.seen) - size(b.unread) - size(b.seen)).entries()) {
    const share = Math.min(Math.floor(room / (tonight.length - i)), size(p.unread) + size(p.seen));
    shares.set(p.who.id, share);
    room -= share;
  }
  const people = tonight.map((p): CardsPerson => {
    let share = shares.get(p.who.id) ?? 0;
    // Their own words first, then the strongest; half the places to the newest.
    const powers = new Map([...p.unread, ...p.seen].map((row) => [row.id, power(row)]));
    const by = (a: MemoryRow, b: MemoryRow): number => (powers.get(b.id) ?? 0) - (powers.get(a.id) ?? 0);
    const strong = [...p.unread].sort((a, b) => Number(b.said_by === "owner") - Number(a.said_by === "owner") || by(a, b) || (a.id < b.id ? -1 : 1));
    const shown = new Set<string>();
    const show = (row: MemoryRow | undefined, least = 0): boolean => {
      const cost = row === undefined ? Infinity : size([row]);
      if (row === undefined || shown.has(row.id) || cost > share - least) return false;
      shown.add(row.id);
      share -= cost;
      return true;
    };
    // BEST MEMORIES ARE CHOSEN FROM THEIR WHOLE TEXT: the ones there now, and a few an earlier night read,
    // are shown again. Moments, not tasks, by strength, feeling, use and newness in turn.
    const moment = (r: MemoryRow): boolean => r.body.length <= T.MEMORY_CHARS && r.about !== "work" && r.status !== "planned" && r.status !== "proposed" && r.status !== "asked";
    const seen = p.seen.filter(moment);
    const lists = [
      [...seen].sort(by),
      seen.filter((r) => felt(r) > 0).sort((a, b) => felt(b) - felt(a)),
      seen.filter((r) => store.physicsOf(r.id).uses > 0).sort((a, b) => store.physicsOf(b.id).uses - store.physicsOf(a.id).uses),
      seen.filter((r) => day - r.birth_day < T.RECENT_DAYS).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0)),
    ];
    const kept = Math.min(share * (1 - T.AGAIN_SHARE), size(p.unread));
    for (const row of p.is) show(row);
    for (const b of cardRecord(store, p.who.id).best) show(seen.find((r) => r.id === b.id), kept);
    for (let k = 0, n = 0; k < seen.length && n < T.AGAIN; k += 1) for (const l of lists) if (n < T.AGAIN && show(l[k], kept)) n += 1;
    for (let k = 0; k < p.unread.length; k += 1) for (const row of [p.unread[k], strong[k]]) show(row);
    const best = [...p.seen, ...p.unread].filter((r) => shown.has(r.id) && moment(r)).map((r) => r.id);
    return { id: p.who.id, name: p.who.name, aliases: p.who.aliases, shown: [...shown], best };
  });
  return { on: true, people };
}

/** The sweep, then: is there anyone to ask about? With the switch off, no, and nothing is read or written. */
export function cardsDue(ctx: CardsContext): boolean {
  if (cardsWriting(ctx.store) !== "on") return false;
  sweepCards(ctx.store);
  return cardsBundle(ctx).people.length > 0;
}

/** The ask, with what it showed kept under the run so the answer is bounded by it. */
export function askCards(ctx: CardsContext, run: string): { readonly on: boolean; readonly people: number; readonly read: string } {
  const { store } = ctx;
  if (cardsWriting(store) !== "on") return { on: false, people: 0, read: "Person cards are switched off. Nothing to do." };
  if (answered(nightOf(store, run))) return { on: true, people: 0, read: "Tonight's cards are already written." };
  const night = new Night(ctx);
  const at = store.now();
  let bundle = cardsBundle(ctx, night);
  let read = renderCards(ctx, bundle, night);
  // A CARD HOLDS MORE THAN AN ASK NEED LIST (24 since 2026-12-29): before any memory gives way, each card lists only
  // its heaviest facts. The lightest needs no naming: a heavier new fact takes its place by itself.
  let listed: number = CARDS_TUNABLES.FACTS_PER_PERSON;
  while (wireChars(read) > CARDS_TUNABLES.WIRE_CHARS && listed > CARDS_TUNABLES.FACTS_LISTED) {
    listed = Math.max(CARDS_TUNABLES.FACTS_LISTED, Math.floor(listed / 2));
    read = renderCards(ctx, bundle, night, listed);
  }
  // ONE TOOL RESULT: what doesn't fit isn't shown, and isn't counted as read. The person with most gives up the last.
  while (wireChars(read) > CARDS_TUNABLES.WIRE_CHARS) {
    const most = bundle.people.reduce((a, b) => (b.shown.length > a.shown.length ? b : a));
    if (most.shown.length === 0) break;
    bundle = { ...bundle, people: bundle.people.map((p) => (p === most ? { ...p, shown: p.shown.slice(0, -1), best: p.best.filter((id) => id !== p.shown.at(-1)) } : p)) };
    read = renderCards(ctx, bundle, night, listed);
  }
  store.setMeta(CARDS_ASK_KEY, JSON.stringify({ run, at, ...(listed < CARDS_TUNABLES.FACTS_PER_PERSON ? { listed } : {}), people: Object.fromEntries(bundle.people.map((p) => [p.id, { shown: p.shown, best: p.best }])) } satisfies AskRecord));
  return { on: true, people: bundle.people.length, read };
}

function saidWords(v: SaidBy | null, owner: string): string {
  return v === "owner" ? `${owner} said` : v === "self" ? "I said" : v === "inferred" ? "a guess" : "not marked who said it";
}

function renderCards(ctx: CardsContext, b: CardsBundle, night: Night, listed = Infinity): string {
  if (b.people.length === 0) return "Nobody has anything new to read tonight.";
  const { store } = ctx;
  const owner = ctx.ownerName?.() ?? "the owner";
  const lines: string[] = [];
  // The night's reader starts with no page: whose friend someone is, it can only tell knowing who it is.
  const me = flat(ctx.page() ?? "").slice(0, CARDS_TUNABLES.PAGE_CHARS).trim();
  if (me.length > 0) lines.push(`You, as your own page begins: ${me}`, "");
  for (const p of b.people) {
    const r = cardRecord(store, p.id);
    lines.push(...headLines(night, p, r, owner));
    const on = byWeight(store, night.checks, r.facts.map((id) => store.row(id)).filter((x): x is MemoryRow => x !== undefined), r);
    if (r.who !== "no" && !on.some((row) => saysWho(r, row))) lines.push("No fact on the card says who they are yet.");
    // A FULL CARD KEEPS WHAT SAYS MOST: the order tells the night which fact is the lightest.
    const full = on.filter((row) => row.archived === 0).length >= CARDS_TUNABLES.FACTS_PER_PERSON;
    const more = on.length - listed;
    // What an ask doesn't list it must not ask to have named: the code picks the lightest.
    const says = more > 0 ? ` (and ${String(more)} lighter not listed; name none of these in \`replaces\`: a heavier new fact takes the lightest one's place by itself, and \`noLonger\` takes off one that is out of date)` : full ? " (it is full, and keeps what says most about them: a heavier new fact takes the place of the lightest, the last here, by itself)" : "";
    if (on.length > 0) lines.push(`Facts on the card, the weightiest first${says}:`, ...on.slice(0, listed).map((row) => `- ${row.id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)} | ${flat(row.body)}${saysWho(r, row) ? " (who they are)" : ""}`));
    const best = r.best.map((x) => store.row(x.id)).filter((x): x is MemoryRow => x !== undefined);
    if (best.length > 0) lines.push("Best memories on the card:", ...best.map((row) => `- ${row.id} | ${cardTitle(row)}`));
    lines.push("Memories, whole (* may be a best memory):");
    for (const id of p.shown) {
      const row = store.row(id);
      if (row !== undefined) lines.push(`${p.best.includes(id) ? "*" : "-"} ${id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)}${row.title === null ? "" : ` | ${flat(row.title)}`} | ${flat(row.body)}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

/** How an ask begins on one person: who, what is judged so far, and what may be an ending. The ordinary ask's and a full read's. */
function headLines(night: Night, p: Pick<CardsPerson, "id" | "name" | "aliases">, r: CardRecord, owner: string): string[] {
  const lines = [`## ${flat(p.name)} (id: ${p.id})${p.id === OWNER_CARD_ID ? ", the owner" : p.aliases.length > 0 ? `, also ${p.aliases.map(flat).join(", ")}` : ""}`];
  if (p.id !== OWNER_CARD_ID) lines.push(`So far: ${r.who === null ? "not judged yet" : r.who === "no" ? "judged to need no card" : `${r.who}${r.role === null ? "" : `, ${owner}'s ${r.role.is}`}`}.`);
  const { over } = night.heard.now(p.id);
  if (over?.sure === true && over.how !== "no") lines.push(over.how === "died" ? "They have died." : `It has ended between them and ${owner}.`);
  const tells = night.tells(over);
  if (tells.length > 0) {
    lines.push(`MAY HAVE ${over?.how === "died" ? "DIED" : "ENDED"}: is it so? Answer in \`ended\`. It was told in:`);
    for (const row of tells) lines.push(`- ${row.id} | ${row.learned_on ?? "no date"} | ${flat(wordsOf(row)).slice(0, CARDS_TUNABLES.TELL_CHARS)}`);
  }
  return lines;
}

// ── a full read of one person ───────────────────────────────────────────────

/** Whose full read was begun and not finished, and when: they wait behind the rest. Person ids and times only. */
export const CARDS_TRIED_KEY = "cards.full.tried";
function triedAt(store: Pick<Store, "getMeta">): Record<string, number> {
  try {
    const v = JSON.parse(store.getMeta(CARDS_TRIED_KEY) ?? "{}") as unknown;
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}
function setTried(store: Pick<Store, "updateMeta">, person: string, at: number | null): void {
  store.updateMeta(CARDS_TRIED_KEY, (now) => {
    const { [person]: _was, ...rest } = triedAt({ getMeta: () => now });
    return JSON.stringify(at === null ? rest : { ...rest, [person]: at });
  });
}

/** The closest first: a partner, a child, a parent, a sibling, other family, a friend, then everyone else. */
const CLOSEST: readonly (readonly Relation[])[] = [["partner"], ["child"], ["parent"], ["sibling"], ["grandparent", "grandchild", "relative"], ["friend"]];
const closeness = (is: Relation | undefined): number => {
  const at = is === undefined ? -1 : CLOSEST.findIndex((g) => g.includes(is));
  return at < 0 ? CLOSEST.length : at;
};

/** Every memory of theirs a night may read (`Night.original`), oldest first. */
function linkedRows(night: Night, who: Known): MemoryRow[] {
  return who.memories
    .filter((id) => night.light.has(id))
    .map((id) => night.store.row(id))
    .filter((row): row is MemoryRow => night.original(row) && (who.id === OWNER_CARD_ID || clearlyAbout(wordsOf(row), who.name, who.aliases)))
    .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || (a.id < b.id ? -1 : 1));
}

/**
 * WHO IS READ IN FULL TONIGHT (2026-12-29), at most `FULL_PEOPLE`: whoever never was, the closest first (the owner;
 * then by the relation on the record; then whoever most is told of), and after them whoever was read longest ago and
 * has had enough told since (`REREAD_MIN`, `REREAD_SHARE`). Nobody with fewer than `FULL_MIN` memories, a card hidden
 * by command, or one a night judged to be nobody's. One whose read was begun and not finished waits behind the rest.
 */
export function cardsFullDue(ctx: CardsContext, night: Night = new Night(ctx)): { readonly id: string; readonly name: string }[] {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  if (cardsWriting(store) !== "on") return [];
  const failed = triedAt(store);
  const owners = new Set(ownerNames(store).flatMap((n) => n.split(/\s+/u)));
  const waiting: { who: Known; n: number; readAt: number | null; close: number; failed: number }[] = [];
  for (const who of everyone(ctx, night)) {
    const r = cardRecord(store, who.id);
    if (r.who === "no" || (who.id !== OWNER_CARD_ID && night.checks.gone(who.id)) || (outOfSight(store)[who.id]?.by === "command" && isOut(store, who.id))) continue;
    const linked = who.memories.filter((id) => night.light.has(id));
    if (linked.length < T.FULL_MIN) continue;
    const since = r.readAt;
    if (since !== undefined) {
      const fresh = linked.filter((id) => (night.light.get(id)?.at ?? 0) > since).length;
      // ENOUGH, AND NOT TOO SOON: all three, for the owner too (who is told of every day).
      if (fresh < T.REREAD_MIN || fresh < Math.ceil(T.REREAD_SHARE * (r.readOf ?? linked.length)) || store.now() - since < (T.REREAD_REST - 0.5) * 86_400_000) continue;
    }
    // CLOSEST FIRST, BEFORE ANY CARD SAYS SO: till the record has a relation, the one their memories say in so many
    // words (`statesRelation`, the test the ordinary ask shows a relation's memories by).
    const close = who.id === OWNER_CARD_ID ? -1 : r.role !== null || since !== undefined ? closeness(r.role?.is) : closeness(relationSaid(linked.map((id) => store.row(id)).filter((x): x is MemoryRow => x !== undefined && x.body !== "" && night.plain(x)), who.names, owners));
    waiting.push({ who, n: linked.length, readAt: since ?? null, close, failed: failed[who.id] ?? 0 });
  }
  waiting.sort(
    (a, b) =>
      a.failed - b.failed ||
      Number(a.readAt !== null) - Number(b.readAt !== null) ||
      (a.readAt !== null && b.readAt !== null ? a.readAt - b.readAt : a.close - b.close || b.n - a.n) ||
      (a.who.id < b.who.id ? -1 : 1),
  );
  const out: { id: string; name: string }[] = [];
  for (const p of waiting) {
    if (out.length >= T.FULL_PEOPLE) break;
    // Only now is each memory looked at closely.
    if (linkedRows(night, p.who).length >= T.FULL_MIN) out.push({ id: p.who.id, name: p.who.name });
  }
  return out;
}

const cut = (text: string, chars: number): string => (text.length > chars ? `${text.slice(0, chars - 1).trimEnd()}…` : text);

/** Whom a name typed at the console means (`dream --card`): by id, name or another name of theirs, whatever the case; "owner" or "me" is the owner. */
/**
 * IS ANOTHER RUN IN THE MIDDLE OF AN ASK? There is one ask record (`CARDS_ASK_KEY`): a read begun now would take
 * the place of an ask another child is still answering. `dream --card` looks first, at two things: the night's own
 * row (`nightRunUnderWay`: a headless night that started and has not ended or been lost), and, for another
 * `dream --card` or a night whose row does not say, this: an ask younger than `ASK_BUSY_MS` whose answer is not
 * written yet is somebody's turn.
 */
export function cardsAskBusy(store: Store): boolean {
  const ask = askOf(store);
  if (ask === null || store.now() - ask.at >= CARDS_TUNABLES.ASK_BUSY_MS) return false;
  const night = nightOf(store, ask.run);
  return ask.full === undefined ? !answered(night) : night?.full?.includes(ask.full.person) !== true;
}

/** A read that ended without its answer gives the turn back: its own ask, and no other's, is let go. */
export function cardsAskDrop(store: Store, run: string): void {
  store.updateMeta(CARDS_ASK_KEY, (now) => {
    try {
      return now !== undefined && (JSON.parse(now) as { run?: unknown }).run === run ? null : now;
    } catch {
      return now;
    }
  });
}

/** Hidden by the owner's command: nothing is read for the card (`askCardFull` answers the same). */
export function cardHidden(store: Store, person: string): boolean {
  return outOfSight(store)[person]?.by === "command" && isOut(store, person);
}

export function cardPersonNamed(ctx: CardsContext, name: string): { readonly id: string; readonly name: string }[] {
  const want = flat(name).toLowerCase();
  const mine = new Set(["owner", "me", ...ownerNames(ctx.store).map((n) => n.toLowerCase())]);
  return everyone(ctx, new Night(ctx))
    .filter((k) => k.id === name.trim() || (k.id === OWNER_CARD_ID ? mine.has(want) : k.name.toLowerCase() === want || k.aliases.some((x) => flat(x).toLowerCase() === want)))
    .map((k) => ({ id: k.id, name: k.name }));
}

/** What a run did to one person's card, for the console: the facts it put on and took off (ids), and what it refused. Null: it wrote nothing for them. */
export function cardsNightOf(store: Pick<Store, "getMeta">, run: string, person: string): { readonly on: string[]; readonly off: string[]; readonly kept: number; /** Of those kept, the owner's own that the read left out. */ readonly stayed: number; /** The owner's own, left out, that came off for want of room. */ readonly crowded: number; readonly full: boolean; readonly refused: number; readonly why: string } | null {
  const night = nightOf(store, run);
  const [b, a] = [night?.before[person], night?.after[person]];
  if (night === null || b === undefined || a === undefined) return null;
  return { on: a.facts.filter((x) => !b.facts.includes(x)), off: b.facts.filter((x) => !a.facts.includes(x)), kept: a.facts.filter((x) => b.facts.includes(x)).length, stayed: (night.stayed ?? []).filter((x) => a.facts.includes(x)).length, crowded: (night.crowded ?? []).filter((x) => b.facts.includes(x)).length, full: (night.full ?? []).includes(person), refused: night.refused, why: night.why ?? "" };
}

/**
 * A NAME IN A SENTENCE, for the skim. The whole name, or its first word alone: never its last word alone ("Lind
 * Street" is not Signe Lind). A name written with a capital is matched with it ("Will", not "I will go"; a sentence
 * all in capitals is missed, and so is a name with an ending another language gives it). The owner is matched by
 * each word of their names, as everywhere.
 */
function namedBy(who: Pick<Known, "id" | "name" | "aliases" | "names">): RegExp[] {
  const forms = who.id === OWNER_CARD_ID ? [...who.names] : [who.name, ...who.aliases].map((n) => n.trim()).filter((n) => n.length > 0).flatMap((n) => [n, n.split(/\s+/u)[0] as string]);
  return [...new Set(forms)].map((n) => new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/\s+/gu, "\\s+")}(?![\\p{L}\\p{N}])`, /^\p{Lu}/u.test(n) ? "u" : "iu"));
}

const ABBREVIATED = /(?:(?<![\p{L}])(?:Dr|Mr|Mrs|Ms|e\.g|i\.e)|[ap]\.m)\.$/u;
/** A body in sentences: split after . ! ? and after 。！？, and at a new line; not after "Dr." or "p.m.". */
function sentences(body: string): string[] {
  const out: string[] = [];
  for (const para of body.split(/\n+/u)) {
    let held = "";
    for (const piece of para.split(/(?<=[.!?])\s+|(?<=[。！？])/u)) {
      held = held.length === 0 ? piece : `${held} ${piece}`;
      if (ABBREVIATED.test(held)) continue;
      out.push(held);
      held = "";
    }
    if (held.length > 0) out.push(held);
  }
  return out.map(flat).filter((x) => x.length > 0);
}

/** One memory in a skim: the date, who said it, its title, and THE SENTENCE THAT NAMES THE PERSON (the first, when none does): a title is often about something else. */
function skimLine(row: MemoryRow, who: Pick<Known, "id" | "name" | "aliases" | "names">, owner: string): string {
  const T = CARDS_TUNABLES;
  const named = namedBy(who);
  const said = sentences(row.body);
  const at = Math.max(0, said.findIndex((x) => named.some((n) => n.test(x))));
  const first = said[at] ?? "";
  const next = said[at + 1];
  // The fact is often in the sentence after the one that names them: both, where both fit.
  const sentence = next !== undefined && first.length + 1 + next.length <= T.SKIM_LINE_CHARS ? `${first} ${next}` : first;
  return `${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)} | ${cut(flat(row.title ?? ""), T.SKIM_TITLE_CHARS)} | ${cut(sentence, T.SKIM_LINE_CHARS)}`;
}

/**
 * What a skim shows: all of it, or within `SKIM_CHARS` A SHARE THAT IS EVEN OVER THE WHOLE TIME (2026-12-29, after a
 * review: two shares of three went to the newest, and of the oldest third of 1,300 memories one line was kept). The
 * time from their first memory to their last is cut into `SKIM_SLICES` equal stretches, and each gives a line in
 * turn: on a read after the first, one no earlier read showed (`seen`); then the owner's own words; then the
 * strongest. A stretch with nothing left gives its turn to the others. And how many were left out.
 */
function skimOf(ctx: CardsContext, night: Night, who: Known, seen: ReadonlySet<string> | null = null): { readonly rows: MemoryRow[]; readonly left: number } {
  const { store } = ctx;
  const T = CARDS_TUNABLES;
  const owner = ctx.ownerName?.() ?? "the owner";
  const all = linkedRows(night, who);
  const cost = new Map(all.map((row) => [row.id, wireChars(skimLine(row, who, owner)) + 8]));
  if ([...cost.values()].reduce((a, b) => a + b, 0) <= T.SKIM_CHARS) return { rows: all, left: 0 };
  const day = store.livedDay();
  const power = new Map(all.map((row) => [row.id, strengthOf(store, row.id, day)]));
  const [from, to] = [all[0]?.created_at ?? 0, all.at(-1)?.created_at ?? 0];
  const slices: MemoryRow[][] = Array.from({ length: T.SKIM_SLICES }, () => []);
  // One instant for all of them (an import): by their place in the list.
  all.forEach((row, i) => (slices[Math.min(T.SKIM_SLICES - 1, Math.floor((to > from ? ((row.created_at ?? from) - from) / (to - from) : i / all.length) * T.SKIM_SLICES))] as MemoryRow[]).push(row));
  const lists = slices.map((rows) => rows.sort((a, b) => Number(seen?.has(a.id) ?? false) - Number(seen?.has(b.id) ?? false) || Number(b.said_by === "owner") - Number(a.said_by === "owner") || (power.get(b.id) ?? 0) - (power.get(a.id) ?? 0)));
  const taken = new Set<string>();
  let room = T.SKIM_CHARS;
  // A last round that the room cuts short is spread over the time too, not spent on the oldest stretches.
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  let step = Math.max(1, Math.round(lists.length * 0.618));
  while (gcd(step, lists.length) !== 1) step -= 1;
  const turns = lists.map((_, i) => lists[(i * step) % lists.length] as MemoryRow[]);
  for (let k = 0; k < all.length; k += 1) {
    for (const list of turns) {
      const row = list[k];
      const c = row === undefined ? Infinity : (cost.get(row.id) ?? Infinity);
      if (row === undefined || taken.has(row.id) || c > room) continue;
      taken.add(row.id);
      room -= c;
    }
  }
  return { rows: all.filter((row) => taken.has(row.id)), left: all.length - taken.size };
}

/** A long read, in parts that each fit one tool result. The head is the first part's. */
function inParts(head: readonly string[], lines: readonly string[], foot: (part: number, parts: number) => string): string[] {
  const room = CARDS_TUNABLES.WIRE_CHARS - 1_000;
  const size = (l: string): number => wireChars(l) + 1;
  const pages: string[][] = [[...head]];
  let used = head.reduce((n, l) => n + size(l), 0);
  let filled = 0;
  for (const line of lines) {
    if (used + size(line) > room && filled > 0) {
      pages.push([]);
      used = 0;
      filled = 0;
    }
    (pages.at(-1) as string[]).push(line);
    used += size(line);
    filled += 1;
  }
  return pages.map((p, i) => [...p, "", foot(i + 1, pages.length)].join("\n"));
}

export interface CardFullAsk {
  readonly on: boolean;
  /** `skim`: every memory, a line each. `write`: the ones chosen, whole, and the card. `none`: nothing to do, and `read` says why. */
  readonly stage: "skim" | "write" | "none";
  readonly read: string;
  readonly part: number;
  readonly parts: number;
  /** Memories in this stage's read, and (the skim) how many more there was no room for. */
  readonly memories: number;
  readonly left: number;
}

/**
 * A FULL READ OF ONE PERSON (2026-12-29), in two asks. THE SKIM: every memory of theirs a night may read, oldest
 * first, as a number, the date, who said it, the title and the sentence that names them. The answer is which to open
 * (`open`: the numbers, at most `FULL_OPEN`). THE WRITE: those whole, with the card as it stands; its answer is the
 * whole card (`applyCards` with `card`). Either comes in parts when it is longer than one tool result (`part`).
 * Nothing is written on a card here: only the ask's own row, so the answer is bounded by what was shown.
 */
export function askCardFull(ctx: CardsContext, run: string, person: string, opts: { readonly open?: unknown; readonly part?: unknown } = {}): CardFullAsk {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  const none = (read: string, on = true): CardFullAsk => ({ on, stage: "none", read, part: 1, parts: 1, memories: 0, left: 0 });
  if (cardsWriting(store) !== "on") return none("Person cards are switched off. Nothing to do.", false);
  if (nightOf(store, run)?.full?.includes(person) === true) return none("This card is already written in this run.");
  const night = new Night(ctx);
  const who = everyone(ctx, night).find((k) => k.id === person);
  if (who === undefined || (person !== OWNER_CARD_ID && night.checks.gone(person))) return none("Nobody a card could be for has that id here.");
  if (outOfSight(store)[person]?.by === "command" && isOut(store, person)) return none("Their card is hidden: nothing is read for it.");
  const owner = ctx.ownerName?.() ?? "the owner";
  const r = cardRecord(store, person);
  const was = askOf(store);
  const mine = was !== null && was.run === run && was.full?.person === person ? was : null;
  const want = typeof opts.part === "number" && Number.isInteger(opts.part) && opts.part >= 1 ? opts.part : 1;
  const served = (stage: "skim" | "write", pages: readonly string[], memories: number, left: number): CardFullAsk => {
    const part = Math.min(want, pages.length);
    return { on: true, stage, read: pages[part - 1] as string, part, parts: pages.length, memories, left };
  };
  const me = flat(ctx.page() ?? "").slice(0, T.PAGE_CHARS).trim();
  const head = [...(me.length > 0 ? [`You, as your own page begins: ${me}`, ""] : []), ...headLines(night, who, r, owner)];
  const more = (part: number, parts: number): string => `Part ${String(part)} of ${String(parts)}. Call again with \`card\` and \`part\`: ${String(part + 1)} for the next, and read every part before you answer.`;

  const skimPages = (ids: readonly string[], left: number): string[] => {
    const lines = ids.map((id, i) => {
      const row = store.row(id);
      return row === undefined ? `${String(i + 1)} | gone` : `${String(i + 1)} | ${skimLine(row, who, owner)}`;
    });
    const says = `${left === 0 ? "Every memory" : "Memories"} that may tell of them, oldest first: ${String(ids.length)}${left === 0 ? "" : ` (${String(left)} more were left out for room; what is shown is spread evenly over the whole time)`}. Each line: its number | the date | who said it | its title | a sentence from it: the one that names them, when one does, and the next where it fits.`;
    return inParts([...head, says], lines, (part, parts) => (part < parts ? more(part, parts) : `${parts === 1 ? "" : `Part ${String(part)} of ${String(parts)}, the last. `}Now choose which to read whole, at most ${String(T.FULL_OPEN)}: answer with \`card\` and \`open\`, their numbers.`));
  };

  if (opts.open === undefined && (mine === null || opts.part === undefined)) {
    const skim = skimOf(ctx, night, who, r.readAt === undefined ? null : new Set(r.read));
    if (skim.rows.length === 0) return none("Nothing of theirs to read.");
    const ids = skim.rows.map((x) => x.id);
    const at = store.now();
    store.setMeta(CARDS_ASK_KEY, JSON.stringify({ run, at, people: { [person]: { shown: [], best: [] } }, full: { person, skim: ids, left: skim.left } } satisfies AskRecord));
    // Begun: until its answer is written, this person waits behind the others (`cardsFullDue`).
    setTried(store, person, at);
    return served("skim", skimPages(ids, skim.left), ids.length, skim.left);
  }
  if (mine === null || mine.full === undefined) return none("Skim first: call with `card` alone.");
  if (opts.open === undefined && mine.full.open !== true) return served("skim", skimPages(mine.full.skim, mine.full.left), mine.full.skim.length, mine.full.left);

  // THE WRITE: what was chosen, whole. By number or by id, in the order chosen; only what the skim listed.
  const skimmed = mine.full.skim;
  const chosen = opts.open === undefined ? (mine.people[person]?.shown ?? []) : [...new Set((Array.isArray(opts.open) ? opts.open : [opts.open]).map((x) => (typeof x === "number" || (typeof x === "string" && /^\d+$/u.test(x.trim())) ? skimmed[Number(x) - 1] : typeof x === "string" && skimmed.includes(x.trim()) ? x.trim() : undefined)).filter((x): x is string => x !== undefined))];
  // A memory's line begins "* " or "- "; a fact on the card begins "fact ": the two are not to be mistaken.
  const line = (row: MemoryRow, star: boolean): string => `${star ? "*" : "-"} ${row.id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)}${row.title === null ? "" : ` | ${flat(row.title)}`} | ${flat(row.body)}`;
  const moment = (x: MemoryRow): boolean => x.about !== "work" && x.status !== "planned" && x.status !== "proposed" && x.status !== "asked";
  const shown: MemoryRow[] = [];
  let room = T.OPEN_CHARS;
  let over = 0;
  for (const id of chosen) {
    const row = store.row(id);
    if (!night.original(row)) continue;
    const cost = wireChars(line(row, true)) + 1;
    // One longer than a part can hold is not cut to fit: a fact would be read from a piece.
    if (shown.length >= T.FULL_OPEN || cost > room || cost > T.WIRE_CHARS - 6_000) {
      over += 1;
      continue;
    }
    shown.push(row);
    room -= cost;
  }
  if (opts.open !== undefined) {
    if (shown.length === 0) return none(`None of those is a memory the skim listed: answer with \`open\`, the numbers at the start of its lines (1 to ${String(skimmed.length)}).`);
    store.setMeta(CARDS_ASK_KEY, JSON.stringify({ ...mine, people: { [person]: { shown: shown.map((x) => x.id), best: shown.filter(moment).map((x) => x.id) } }, full: { ...mine.full, open: true } } satisfies AskRecord));
  }
  const on = r.facts.map((id) => store.row(id)).filter((x): x is MemoryRow => x !== undefined && night.checks.factBlocked(x.id) === null);
  const written = writtenOrder(r);
  const facts = written === null ? byWeight(store, night.checks, on, r) : [...on].sort((a, b) => written(a.id, b.id, saysWho(r, a), saysWho(r, b)));
  const best = r.best.map((x) => store.row(x.id)).filter((x): x is MemoryRow => x !== undefined);
  const card = [
    ...(facts.length === 0 ? ["The card has no facts yet."] : [`The card as it stands, in the order it is shown (to keep a fact, name its id in \`keep\`; one you neither keep nor replace comes off. One ${owner} said stays after yours while there is room, heaviest first: to be sure it stays, keep it):`, ...facts.map((row) => `fact ${row.id} | ${row.learned_on ?? "no date"} | ${saidWords(saidByOf(row.said_by), owner)} | ${flat(row.body)}${saysWho(r, row) ? " (who they are)" : ""}`)]),
    ...(best.length === 0 ? [] : ["Best memories on the card:", ...best.map((row) => `- ${row.id} | ${cardTitle(row)}`)]),
    `The memories you chose, whole (* may be a best memory): ${String(shown.length)}${over === 0 ? "" : ` (${String(over)} more did not fit, or were too long to show whole)`}.`,
  ];
  const pages = inParts([...head, ...card], shown.map((row) => line(row, moment(row))), (part, parts) => (part < parts ? more(part, parts) : `${parts === 1 ? "" : `Part ${String(part)} of ${String(parts)}, the last. `}Now write the whole card: answer with \`card\`, \`people\` (one entry, for ${person}) and \`confided\`.`));
  return served("write", pages, shown.length, 0);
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

const SAYS_RELATION = new RegExp(Object.values(RELATION_WORDS).map((w) => w.source).join("|"), "iu");
/** The closest relation their memories say in so many words, or undefined. */
function relationSaid(rows: readonly MemoryRow[], names: ReadonlySet<string>, owners: ReadonlySet<string>): Relation | undefined {
  let best: Relation | undefined;
  for (const row of rows) {
    const text = wordsOf(row);
    if (row.said_by === "inferred" || !SAYS_RELATION.test(text)) continue;
    const is = RELATIONS.find((x) => RELATION_WORDS[x].test(text) && statesRelation(text, x, names, owners, row.said_by === "owner"));
    if (is !== undefined && (best === undefined || closeness(is) < closeness(best))) best = is;
  }
  return best;
}

/** The memories that say who they are to the owner: a partner or family before a friend or a colleague, and the owner's own words first. */
function relationFirst(rows: readonly MemoryRow[], names: ReadonlySet<string>, owners: ReadonlySet<string>): MemoryRow[] {
  const said = rows.flatMap((row) => {
    const text = wordsOf(row);
    if (row.said_by === "inferred" || !SAYS_RELATION.test(text)) return [];
    const at = RELATIONS.findIndex((is) => RELATION_WORDS[is].test(text) && statesRelation(text, is, names, owners, row.said_by === "owner"));
    return at < 0 ? [] : [{ row, at: at * 2 + (row.said_by === "owner" ? 0 : 1) }];
  });
  return said.sort((a, b) => a.at - b.at).slice(0, CARDS_TUNABLES.RELATION_FIRST).map((x) => x.row);
}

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
}
export interface CardsApplied {
  readonly on: boolean;
  readonly people: number;
  readonly facts: number;
  readonly best: number;
  /** Not taken, each with why: ids and reasons, never the words. */
  readonly refused: readonly string[];
  /** The facts written, and (a full read) the ones taken off for not being kept: ids. */
  readonly wrote: readonly string[];
  readonly off: readonly string[];
  /** A full read: facts in the owner's words that the answer left out, and that stay on the card. */
  readonly stayed: readonly string[];
  /** A full read: facts in the owner's words, left out, that came off because the card had no room after the writer's. */
  readonly crowded: readonly string[];
}

/** The reasons, most frequent first, for the night's record: "3 × one change a night; 1 × already on the card". No id, name or word of a memory. */
function whyRefused(refused: readonly string[]): string {
  const n = new Map<string, number>();
  for (const r of refused) {
    const why = r.replace(/ \([^)]*\)/gu, "").replace(/^[^:]*: /u, "").replace(/^(?:a fact from|best|noLonger)[^:]*: /u, "");
    n.set(why, (n.get(why) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([why, k]) => `${String(k)} × ${why}`).join("; ");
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

// ── written in a session ────────────────────────────────────────────────────

/**
 * A FACT FROM A PERSONAL MEMORY KEEPS ITS NOTE (2026-12-31). A memory that only says it is private or not public
 * (`confided.ts#notPublicOnly`) may be a card's fact; in the night's words its note would be lost, so code ends the
 * fact's own text with `NOT_PUBLIC_NOTE`: once, whatever form the writer already put it in. A fact the counterpart
 * writes in a session is the memory itself, with the note in its own words.
 */
function withNote(raw: string): string {
  const bare = withoutNote(raw);
  return `${/[.!?…]$/u.test(bare) ? bare : `${bare}.`} ${NOT_PUBLIC_NOTE}`;
}
export { NOT_PUBLIC_NOTE };

/** Why these words may not stand on a card as a fact, or null: what the night's own facts are held to. */
function factWordsRefused(raw: string, saidBy: SaidBy | null): string | null {
  if (raw.length === 0 || raw.length > CARDS_TUNABLES.FACT_CHARS) return `a card fact is one line of at most ${String(CARDS_TUNABLES.FACT_CHARS)} characters`;
  if (FIRST_PERSON.test(raw.replace(QUOTED, " "))) return 'say whose: third person, with a name or "her", never "my" or "I"';
  if (soundsConfided(raw) && !notPublicOnly(raw)) return "told in confidence";
  return unfair(raw, saidBy);
}

/** Why a memory may not be a fact on this person's card as it is written, or null. */
function ownFactRefused(store: Store, checks: CardChecks, row: MemoryRow | undefined, person: string): string | null {
  if (row === undefined || row.archived === 1 || !ownFact(row) || checks.gone(row.id) || checks.overtaken(row.id)) return "not a memory that stands";
  // As the night reads no such row for a card (`Night.original`).
  if (isReaderHostRow(row)) return "written from a host that only reads: a card is not written from there";
  if (row.status === "planned" || row.status === "proposed" || row.status === "asked") return "a plan or a question is not a standing fact";
  const raw = flat(row.body);
  const why = factWordsRefused(raw, saidByOf(row.said_by));
  if (why !== null) return why;
  if (checks.secret(row.id)) return "told in confidence";
  // Personal by an earlier version only, its own words without the note: on a card the note would be lost.
  if (checks.notPublic(row.id) && !notPublicOnly(wordsOf(row))) return "told in confidence";
  // Personal, and somebody else's telling: it can't be told from a confidence, so it is one.
  if (checks.notPublic(row.id) && heardFrom(wordsOf(row), person === OWNER_CARD_ID ? [] : nameWords(store.row(person)), new Set(ownerNames(store).flatMap((n) => n.split(/\s+/u)))) !== null) return "told in confidence";
  // Something private that somebody else told has no place on their card (decision 20).
  if (person !== OWNER_CARD_ID && sensitive(raw) && heardFrom(wordsOf(row), nameWords(store.row(person)), new Set(ownerNames(store).flatMap((n) => n.split(/\s+/u)))) !== null) return "something this private, told by someone else, has no place on their card";
  return null;
}

/**
 * WHY NOTHING IS WRITTEN ON THIS PERSON'S CARD IN A SESSION, or null: the one check for a new fact and for one that
 * takes another's place. Never a removed person's record, one a night answered "no" on, or a card the owner hid.
 */
function cardClosed(store: Store, checks: CardChecks, person: string): string | null {
  if (cardsWriting(store) !== "on") return "person cards are switched off";
  if (person === OWNER_CARD_ID) return null;
  const whose = store.row(person);
  if (whose === undefined || whose.type !== "schema" || whose.archived === 1 || checks.gone(person)) return "their record was removed";
  const r = cardRecord(store, person);
  if (r.who === "no") return "a night judged that they have no card";
  const out = outOfSight(store)[person];
  if (out?.by === "command" && isOut(store, person, out)) return "their card is hidden";
  if (r.who === null && whose.subject_kind !== "person") return whose.subject_kind === "project" || whose.subject_kind === "place" ? `that name is a ${whose.subject_kind} here, not a person` : "that name is not known as a person's here";
  return null;
}

/** What a person is called, for a reply: their record's name, never an id. */
export function cardName(store: Pick<Store, "row">, person: string): string | null {
  if (person === OWNER_CARD_ID) return "the owner";
  const row = store.row(person);
  const name = row === undefined ? undefined : metaOf(row)["name"];
  return typeof name === "string" && name.trim().length > 0 ? name.trim() : (row?.title ?? null);
}

/**
 * THE MEMORY THAT SAYS IT NOW (2026-12-29): a fact that a newer memory settled over as changed or corrected gives
 * its place to that memory, where it could stand on a card itself: a guess never takes the place of what somebody
 * said. Null: nothing holds over it. `why`: something does, and may not stand
 * here, so the fact just comes off, as before. `there`: the one that holds is on this card already.
 */
function heirOf(store: Store, checks: CardChecks, person: string, id: string, on: readonly string[]): { readonly id: string; readonly there: boolean } | { readonly why: string } | null {
  const head = headOf(store, id);
  if (head === null) return null;
  if (on.includes(head)) return { id: head, there: true };
  const why = ownFactRefused(store, checks, store.row(head), person);
  if (why !== null) return { why };
  // IN A SESSION ONLY A GUESS IS HELD BACK: the counterpart writing down a correction the owner just made is no guess,
  // so what it says may take the place of what the owner said. The night's own rule is stricter (`applyCards`).
  const was = saidByOf(store.row(id)?.said_by ?? null);
  if (saidByOf(store.row(head)?.said_by ?? null) === "inferred" && (was === "owner" || was === "self")) return { why: "a guess doesn't take the place of what was said" };
  return { id: head, there: false };
}

/** What became of a memory written for a person's card in a session. Ids and reasons, never the words. */
export type CardSaid =
  | { readonly on: true; readonly person: string; readonly name?: string | null; readonly started?: true; readonly displaced?: string; readonly replaced?: string }
  | { readonly on: false; readonly person: string | null; readonly name?: string | null; readonly why: string; /** The fact it settled over, which came off the card. */ readonly off?: string };

/**
 * The same at once, as a session settles a memory over `old`: on whichever card lists it. What became of it, or null
 * when `old` is no card's fact or still stands. `retold`: said again in other words, which changes nothing, so the
 * old one still stands and the newer telling is the fact now.
 */
export function placeTaken(store: Store, old: string, retold = false): (CardSaid & { readonly heir?: string }) | null {
  for (const [key, raw] of store.metaWithPrefix(PERSON_CARD_PREFIX)) {
    if (!raw.includes(`"${old}"`)) continue;
    const person = key.slice(PERSON_CARD_PREFIX.length);
    const r = cardRecord(store, person);
    const checks = new CardChecks(store);
    const why = r.facts.includes(old) ? checks.factBlocked(old) : null;
    if (!r.facts.includes(old) || (why !== "corrected" && why !== "archived" && !(retold && why === null))) continue;
    const name = cardName(store, person);
    const closed = cardClosed(store, checks, person);
    if (closed !== null) return why === null ? null : { on: false, person, name, why: closed, off: old };
    const heir = heirOf(store, checks, person, old, r.facts);
    if (heir === null || "why" in heir) return why === null || heir === null ? null : { on: false, person, name, why: heir.why, off: old };
    const row = store.row(old);
    if (row !== undefined && row.archived === 0 && isCardFact(row)) store.archive(old, CARD_FACT_REASON);
    const who = saysWho(r, row) && !r.facts.some((x) => x !== old && saysWho(r, store.row(x)));
    if (heir.there) saveRecord(store, person, { ...r, facts: r.facts.filter((x) => x !== old) });
    else saveRecord(store, person, { ...r, facts: r.facts.map((x) => (x === old ? heir.id : x)), ...(r.ordered === undefined ? {} : { ordered: r.ordered.map((x) => (x === old ? heir.id : x)) }), said: [...(r.said ?? []), heir.id], ...(who ? { saidWho: heir.id } : {}), read: [...new Set([...r.read, heir.id])] });
    return { on: true, person, name, replaced: old, heir: heir.id };
  }
  return null;
}

/**
 * THE COUNTERPART WRITES A FACT ON A CARD ITSELF (2026-12-29): a memory it saved as about one person (`kind: person`
 * with one name in `people`, `counterpart-deposit.ts`) goes on that person's card at once. The memory IS the fact:
 * no copy, no mark on its row, an ordinary memory everywhere else. Held by code: one line of `FACT_CHARS`, no first
 * person, no plan or question by its status, the fairness and confidence checks the night's facts pass, and never
 * from a reader host. It counts toward what a card holds, and on a full card it takes the lightest fact's place only
 * when it weighs more and that one is no surer, so the owner's own words give way only to the owner's. Refused, the
 * memory is saved all the same, and the reason is said. Whether it is worth a place is the writer's judgement.
 */
export function sayOnCard(store: Store, memoryId: string, person: string): CardSaid {
  const T = CARDS_TUNABLES;
  const checks = new CardChecks(store);
  const name = cardName(store, person);
  const off = (why: string): CardSaid => ({ on: false, person, name, why });
  const closed = cardClosed(store, checks, person);
  if (closed !== null) return off(closed);
  const r = cardRecord(store, person);
  if (r.facts.includes(memoryId)) return { on: true, person, name };
  const row = store.row(memoryId);
  const why = ownFactRefused(store, checks, row, person);
  if (row === undefined || why !== null) return off(why ?? "not a memory that stands");
  const day = store.livedDay();
  const raw = flat(row.body).toLowerCase();
  const live = r.facts.map((x) => store.row(x)).filter((x): x is MemoryRow => x !== undefined && x.archived === 0 && checks.factBlocked(x.id) === null);
  if (live.some((x) => flat(x.body).toLowerCase() === raw)) return off("already on the card");
  let facts = r.facts;
  let displaced: string | undefined;
  if (live.length >= T.FACTS_PER_PERSON) {
    const light = byWeight(store, checks, live.filter((x) => !saysWho(r, x)), r).at(-1);
    if (light === undefined || !(strengthOf(store, memoryId, day) > weightOf(store, checks, light.id, day))) return off(`the card is full (${String(T.FACTS_PER_PERSON)}), and this weighs no more than its lightest fact`);
    if (sureness(saidByOf(row.said_by)) < sureness(saidByOf(light.said_by))) return off(`the card is full (${String(T.FACTS_PER_PERSON)}), and its lightest fact is surer than this`);
    if (isCardFact(light)) store.archive(light.id, CARD_FACT_REASON);
    facts = facts.filter((x) => x !== light.id);
    displaced = light.id;
  }
  saveRecord(store, person, { ...r, who: r.who ?? "person", facts: [...facts, memoryId], said: [...(r.said ?? []), memoryId], read: [...new Set([...r.read, memoryId])] });
  return { on: true, person, name, ...(r.who === null ? { started: true as const } : {}), ...(displaced === undefined ? {} : { displaced }) };
}

/** The answer, written: every item taken or refused on its own. One answer a run. */
export function applyCards(ctx: CardsContext, answer: CardsAnswer, opts: { readonly run: string; readonly session: string; /** A full read's answer: the whole card of this one person (`askCardFull`). */ readonly card?: string }): CardsApplied {
  const T = CARDS_TUNABLES;
  const { store } = ctx;
  const nothing = (why: string, on = true): CardsApplied => ({ on, people: 0, facts: 0, best: 0, refused: [why], wrote: [], off: [], stayed: [], crowded: [] });
  if (cardsWriting(store) !== "on") return nothing("person cards are switched off", false);
  const full = opts.card;
  const had = nightOf(store, opts.run);
  if (full === undefined && answered(had)) return nothing("tonight's cards are already written: one answer a night");
  if (full !== undefined && had?.full?.includes(full) === true) return nothing("this card is already written in this run: one answer a read");
  const ask = askOf(store);
  if (full === undefined && (ask === null || ask.run !== opts.run || ask.full !== undefined)) return nothing('nothing was asked in this run: read the ask first (phase "cards" with no answer)');
  if (full !== undefined && (ask === null || ask.run !== opts.run || ask.full?.person !== full || ask.full.open !== true)) return nothing("nothing was opened for this person in this run: skim first (`card` alone), then say which memories to open (`open`)");
  if (ask === null) return nothing("nothing was asked");
  if (full !== undefined && !objects(answer.people).some((x) => typeof x["id"] === "string" && x["id"].trim() === full)) return nothing("answer with one entry in `people`, for this person. Nothing was written yet.");
  const skim = ask.full?.skim ?? [];
  const refused: string[] = [];
  /** Facts a full read did not keep, taken off; and the owner's own, left on all the same. */
  const off: string[] = [];
  const stayed: string[] = [];
  /** The owner's own, left out, that the card had no room for. */
  const crowded: string[] = [];
  let wholeRead = false;

  // WHAT THE NIGHT SAYS WAS CONFIDED is marked first, so nothing below is written from it.
  const showable = new Set(Object.values(ask.people).flatMap((p) => p.shown));
  const told = strings(answer.confided).filter((id) => showable.has(id));
  if (told.length > 0) store.setMeta(HELD_KEY, JSON.stringify([...new Set([...heldIds(store), ...told])]));

  const night = new Night(ctx);
  const day = store.livedDay();
  const known = new Map(everyone(ctx, night).map((k) => [k.id, k]));
  // What each card was before tonight's answer, ids only, so a night can be put back.
  const before = new Map(Object.keys(ask.people).map((id) => [id, cardRecord(store, id)]));
  const owners = known.get(OWNER_CARD_ID)?.names ?? new Set<string>();
  const links: { a: string; b: string }[] = [];
  let facts = 0;
  let bestSet = 0;
  let people = 0;
  const added: string[] = [];
  /** A fact written tonight, and the one it took the place of. */
  const replaced: Record<string, string> = {};
  const done = new Set<string>();
  /** Whom the owner asked not to hear about, as read tonight. */
  const out: string[] = [];
  const atOf = (rows: readonly MemoryRow[]): Record<string, string> => Object.fromEntries(rows.map((x) => [x.id, x.content_hash]));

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
    const { mark, over: heard } = night.heard.now(id);
    if (mark !== undefined && mark.by !== "command") setOut(store, id, mark);
    r = { ...r, over: heard, read: [...new Set([...r.read, ...(full === undefined ? shown.shown : [])])], checkedAt: ask.at, askedAt: ask.at, who: isOwner ? "person" : item["kind"] === "person" || item["kind"] === "ai" ? item["kind"] : full !== undefined && (item["kind"] === undefined || item["kind"] === null || item["kind"] === "") ? (r.who ?? "person") : "no" };
    // No card: what a session wrote on it is let go (`sweepCards`), and the night's undo puts it back.
    if (r.who === "no" && (r.said ?? []).length > 0) r = { ...r, facts: r.facts.filter((x) => !(r.said ?? []).includes(x)), said: [] };
    const usable = (mid: string): MemoryRow | null => {
      const row = store.row(mid);
      return shown.shown.includes(mid) && night.original(row) ? row : null;
    };
    // Shown tonight, for them or beside another's name, and it names them.
    const offered = (x: string): boolean => shown.shown.includes(x) || (showable.has(x) && (who.memories.includes(x) || namesPerson(wordsOf(store.row(x) ?? { title: null, body: "" }), who.names)));
    if (r.who !== "no") {
      // HAVE THEY DIED, OR IS IT OVER? As the night read it; unsaid, a guess stays one, and its line stays.
      const says = { died: "died", over: "ended", no: "no" } as const;
      const how = typeof item["ended"] === "string" && Object.hasOwn(says, item["ended"]) ? says[item["ended"] as keyof typeof says] : null;
      if (isOwner) {
        // The owner's own card has no ending.
      } else if (how === null) {
        if (item["ended"] !== undefined && item["ended"] !== "") refused.push(`${id}: ended is died, over or no`);
        if (r.over?.sure === false && night.tells(r.over).length > 0) r = { ...r, over: { ...r.over, asked: ask.at } };
      } else {
        const from = strings(item["endedFrom"]).map((x) => (shown.shown.includes(x) ? store.row(x) : undefined)).filter((x): x is MemoryRow => x !== undefined && x.body !== "" && !night.checks.notPublic(x.id));
        // What was found to tell of no ending tells of none now.
        const at = { ...(how !== "no" && r.over?.how === "no" ? {} : r.over?.at), ...atOf(from) };
        if (how !== "no" && Object.keys(at).length === 0) refused.push(`${id}: ended: name the memory that tells it, in endedFrom`);
        else r = { ...r, over: { how, sure: true, at } };
      }
      if (r.over?.sure === true && r.over.how === "ended" && r.role?.is === "partner") r = { ...r, role: { is: "former-partner", at: r.over.at } };
      // NO LONGER TRUE: off. Named by the memory it came from, every fact from that goes.
      const stale = new Set<string>();
      const untrue = new Set<string>();
      for (const x of strings(item["noLonger"])) {
        // A full read says what stays (`keep`): what it leaves out comes off below, and what it names here comes off
        // though the owner said it.
        if (full !== undefined && x !== "relation") {
          untrue.add(x);
          continue;
        }
        const on = [...r.facts.filter((f) => f === x || cardFactOf(store.row(f))?.sources.includes(x) === true), ...r.best.map((b) => b.id).filter((b) => b === x)];
        if (x === "relation") r = { ...r, role: null };
        else if (on.length === 0) refused.push(`${id}: noLonger ${x}: nothing on this card is that, or comes from it`);
        for (const f of on) stale.add(f);
      }
      for (const x of r.facts) if (stale.has(x) && store.row(x)?.archived === 0 && isCardFact(store.row(x))) store.archive(x, CARD_FACT_REASON);
      r = { ...r, facts: r.facts.filter((x) => !stale.has(x)), best: r.best.filter((b) => !stale.has(b.id)) };
      // NOT TO BE BROUGHT UP, where the owner asked in words the code doesn't know.
      const asks = strings(item["leaveOut"]).filter((x) => showable.has(x)).map((x) => store.row(x)).find((x) => x !== undefined && x.body !== "");
      const now = outOfSight(store)[id];
      if (!isOwner && asks !== undefined && !isOut(store, id, now) && !(now?.by === "shown" && (asks.created_at ?? 0) <= now.at)) {
        const at = asks.created_at ?? store.now();
        const lasts = leaveLasts(wordsOf(asks), { names: who.names, role: r.role?.is ?? null, owners });
        setOut(store, id, { by: "night", at, from: asks.id, run: opts.run, ...(now === undefined ? {} : { was: { ...now, was: undefined } }), ...(lasts === null ? {} : { until: at + lasts }) });
        out.push(id);
      }
      // WHO THEY ARE TO THE OWNER, only as said.
      if (!isOwner && item["relation"] === "none") r = { ...r, role: null };
      else if (!isOwner && typeof item["relation"] === "string" && item["relation"].length > 0) {
        const is = item["relation"] as Relation;
        const from = strings(item["relationFrom"]).map(usable);
        const rows = from.filter((x): x is MemoryRow => x !== null && !night.checks.notPublic(x.id));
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
      let mine = 0;
      // A FULL READ WRITES THE WHOLE CARD (2026-12-29): the answer's facts, in its order, are the card. What stood on
      // it waits in `pending` until the answer keeps it, by id or by saying it again word for word; what is still
      // there at the end comes off as a replaced fact does. Every new fact passes the checks below, the same ones.
      const wasFacts = r.facts;
      let sequence: string[] = [];
      let pending: string[] = [];
      if (full !== undefined) {
        pending = r.facts.filter((x) => night.checks.factBlocked(x) === null);
        r = { ...r, facts: [] };
      }
      const keep = (x: string): void => {
        pending = pending.filter((p) => p !== x);
        if (!r.facts.includes(x)) r = { ...r, facts: [...r.facts, x] };
        if (!sequence.includes(x)) sequence.push(x);
      };
      for (const f of objects(item["facts"])) {
        // A REFUSED FACT LEAVES WHAT IT WOULD HAVE REPLACED: in a full read the target is kept as it was, at this place.
        let aim: string | undefined = typeof f["replaces"] === "string" ? f["replaces"] : undefined;
        const no = (why: string): void => {
          refused.push(`${id}: a fact from ${strings(f["from"]).join(", ") || "nothing"}: ${why}`);
          if (full !== undefined && aim !== undefined && pending.includes(aim)) keep(aim);
        };
        if (full !== undefined && sequence.length >= T.FACTS_PER_PERSON) {
          refused.push(`${id}: ${String(T.FACTS_PER_PERSON)} facts is the most on a card`);
          if (typeof f["keep"] !== "string" && aim !== undefined && pending.includes(aim)) keep(aim);
          continue;
        }
        if (full !== undefined && typeof f["keep"] === "string") {
          const k = f["keep"].trim();
          if (pending.includes(k)) keep(k);
          else if (!sequence.includes(k)) refused.push(`${id}: keep ${k}: not a fact on this card`);
          continue;
        }
        if (full === undefined && (facts >= T.FACTS_PER_NIGHT || mine >= T.FACTS_EACH)) {
          for (const x of strings(f["from"])) again.add(x);
          no(facts >= T.FACTS_PER_NIGHT ? `${String(T.FACTS_PER_NIGHT)} facts a night is the most` : `${String(T.FACTS_EACH)} facts a night is the most for one person`);
          continue;
        }
        const raw = typeof f["text"] === "string" ? flat(f["text"]) : "";
        if (raw.length === 0 || raw.length > T.FACT_CHARS) {
          no(`text is one line of at most ${String(T.FACT_CHARS)} characters`);
          continue;
        }
        // Said again as it stands: kept, at this place.
        const same = pending.find((x) => [raw, withNote(raw)].some((t) => flat(store.row(x)?.body ?? "").toLowerCase() === t.toLowerCase()));
        if (same !== undefined) {
          keep(same);
          continue;
        }
        const from = strings(f["from"]);
        // Theirs, under whichever name it was shown. One wrong id among good ones costs nothing; one told in confidence may be where the words are from.
        const rows = from.map((x) => (offered(x) ? store.row(x) : undefined)).filter((x): x is MemoryRow => night.original(x));
        if (rows.length === 0 || from.some((x) => night.checks.secret(x))) {
          no("cite only memories shown whole tonight, still standing and not told in confidence");
          continue;
        }
        const sources = rows.map((x) => x.id);
        // "My sister's boy": whose sister? Their own words may be quoted.
        if (FIRST_PERSON.test(raw.replace(QUOTED, " "))) {
          for (const x of from) again.add(x);
          no("say whose: third person, with a name or \"her\", never \"my\" or \"I\"");
          continue;
        }
        if (soundsConfided(raw) && !notPublicOnly(raw)) {
          no("told in confidence");
          continue;
        }
        // PERSONAL, NOT SECRET: the fact keeps the note. Heard from somebody else, it can't be told from a confidence.
        const personal = rows.filter((x) => night.checks.notPublic(x.id));
        if (personal.some((x) => heardFrom(wordsOf(x), who.names, owners) !== null)) {
          no("told in confidence");
          continue;
        }
        const text = personal.length > 0 || notPublicOnly(raw) ? withNote(raw) : raw;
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
        const saidBy = weakest(rows);
        const date = rows.map((x) => x.learned_on ?? "").reduce((a, b) => (b > a ? b : a), "");
        const live = r.facts.map((x) => store.row(x)).filter((x): x is MemoryRow => x !== undefined && x.archived === 0);
        const waiting = pending.map((x) => store.row(x)).filter((x): x is MemoryRow => x !== undefined && x.archived === 0);
        let over = typeof f["replaces"] === "string" && f["replaces"].length > 0 ? [...live, ...waiting].find((x) => x.id === f["replaces"]) : undefined;
        if (typeof f["replaces"] === "string" && f["replaces"].length > 0 && over === undefined && !stale.has(f["replaces"])) {
          no("replaces is not a fact on this card");
          continue;
        }
        // THE ASK LEFT THIS CARD'S LIGHTER FACTS UNLISTED: one it did list is not the one to give way.
        const lightOf = (): MemoryRow | undefined => byWeight(store, night.checks, live.filter((x) => !saysWho(r, x)), r).at(-1);
        if (over !== undefined && ask.listed !== undefined && live.length >= T.FACTS_PER_PERSON && live.length > ask.listed && !saysWho(r, over) && weightOf(store, night.checks, over.id, day) > weightOf(store, night.checks, lightOf()?.id ?? over.id, day)) {
          for (const x of from) again.add(x);
          no("this card's lighter facts were not listed: name none in replaces and the lightest gives way; to update a fact, name the old one in noLonger");
          continue;
        }
        if (over !== undefined && sureness(saidBy) < sureness(saidByOf(over.said_by))) {
          no("a less sure memory doesn't replace what they said");
          if (full !== undefined) keep(over.id);
          continue;
        }
        if (over !== undefined && date < (over.learned_on ?? "")) {
          no("the fact on the card is newer");
          if (full !== undefined) keep(over.id);
          continue;
        }
        if (live.some((x) => x !== over && flat(x.body).toLowerCase() === text.toLowerCase())) {
          no("already on the card");
          continue;
        }
        // ONE FACT SAYS WHO THEY ARE: a new one that names none takes the place of the one that does, on any card,
        // unless that one is surer. No other fact takes its place unnamed.
        if (over === undefined && f["who"] === true) {
          const was = [...live, ...waiting].find((x) => saysWho(r, x));
          if (was !== undefined && sureness(saidBy) < sureness(saidByOf(was.said_by))) {
            no("the card already says who they are, and more surely");
            if (full !== undefined) keep(was.id);
            continue;
          }
          over = was;
        }
        aim = over?.id ?? aim;
        if (over === undefined && live.length >= T.FACTS_PER_PERSON) {
          // A FULL CARD KEEPS WHAT SAYS MOST (2026-12-29): unnamed, the lightest fact gives way to a heavier one
          // that is no less sure. Weighed as it will be once written (`factWeight`): the mean of its sources.
          const light = lightOf();
          const mine = factWeight(0, rows.map((x) => strengthOf(store, x.id, day)));
          if (light === undefined || !(mine > weightOf(store, night.checks, light.id, day)) || sureness(saidBy) < sureness(saidByOf(light.said_by))) {
            no(`the card is full (${String(T.FACTS_PER_PERSON)}): say which fact it replaces`);
            continue;
          }
          over = light;
          aim = light.id;
        }
        const gated = ctx.gate(text, opts.session);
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
          meta: { dreamed: true, sources, card: { person: id, run: opts.run, ...(f["who"] === true ? { who: true } : {}), at: Object.fromEntries(rows.map((x) => [x.id, x.content_hash])) } },
          origin: { session: opts.session, ref: `dream:cards:${opts.run}`, ...(scope.length > 0 ? { scope } : {}) },
          ...(date.length > 0 ? { learnedOn: date } : {}),
          ...(saidBy === null ? {} : { saidBy }),
          ...(isOwner ? { about: "owner" as const } : {}),
        });
        if (!isOwner) store.linkSubjects([{ memoryId: fid, subjectId: id }], "write");
        for (const s of sources) links.push({ a: fid, b: s });
        // One the counterpart wrote in a session is a memory of its own: off the card, and it stays.
        if (over !== undefined && isCardFact(over)) store.archive(over.id, CARD_FACT_REASON);
        if (over !== undefined) replaced[fid] = over.id;
        pending = pending.filter((x) => x !== over?.id);
        // On a card read in full, a fact that updates another takes its place in the order.
        r = { ...r, facts: [...r.facts.filter((x) => x !== over?.id), fid], ...(r.ordered === undefined || over === undefined ? {} : { ordered: r.ordered.map((x) => (x === over?.id ? fid : x)) }) };
        // In the place of one kept earlier in the answer, or next.
        if (full !== undefined) sequence = over !== undefined && sequence.includes(over.id) ? sequence.map((x) => (x === over?.id ? fid : x)) : [...sequence, fid];
        added.push(fid);
        facts += 1;
        mine += 1;
      }
      if (full !== undefined && sequence.length === 0) {
        // NOTHING TAKEN OR KEPT is no card: the facts stay, and the person is read in full another night.
        r = { ...r, facts: wasFacts };
        refused.push(`${id}: no fact taken or kept: the card's facts stay as they were, and it is read again another night`);
      } else if (full !== undefined) {
        // THE OWNER'S OWN WORDS STAY (2026-12-29): a fact the owner said, which the answer neither kept, replaced with
        // one as sure, nor named in `noLonger`, is left on the card, after the writer's order. Leaving it out is not
        // saying it is untrue. What the counterpart said or worked out comes off when it is not kept.
        // THE WRITER'S ORDER FILLS THE CARD FIRST: they stay in the room that is left, the heaviest first, and one
        // beyond it comes off like any other left out (the night's undo puts it back; its sources are untouched).
        const theirs = pending.filter((x) => {
          const row = store.row(x);
          return row !== undefined && row.archived === 0 && row.said_by === "owner" && !untrue.has(x) && !(cardFactOf(row)?.sources ?? []).some((s) => untrue.has(s));
        });
        const room = Math.max(0, T.FACTS_PER_PERSON - sequence.length);
        const staying = new Set(byWeight(store, night.checks, theirs.map((x) => store.row(x) as MemoryRow)).slice(0, room).map((x) => x.id));
        for (const x of pending) {
          const row = store.row(x);
          if (staying.has(x)) {
            stayed.push(x);
            sequence.push(x);
            continue;
          }
          if (theirs.includes(x)) crowded.push(x);
          if (row !== undefined && row.archived === 0 && isCardFact(row)) store.archive(x, CARD_FACT_REASON);
          off.push(x);
        }
        r = { ...r, facts: sequence, ordered: sequence, readAt: ask.at, readOf: skim.length, read: [...new Set([...r.read, ...skim])] };
        wholeRead = true;
      }
      // BEST MEMORIES CHANGE SLOWLY: empty places fill, and one of three may change a night.
      const wanted = strings(item["best"]).filter((b) => {
        const why = !offered(b) && !r.best.some((x) => x.id === b) ? "not a memory offered for this person" : night.checks.confided(b) || night.checks.bestBlocked(b) !== null ? "corrected, gone or told in confidence" : null;
        if (why !== null) refused.push(`${id}: best ${b}: ${why}`);
        return why === null;
      });
      const best = full === undefined ? [...r.best] : wanted.length === 0 ? [...r.best] : [];
      let swapped = false;
      // A full read chooses all three: its own, in its order.
      if (full !== undefined) {
        for (const b of wanted.slice(0, BEST_PER_PERSON)) {
          const there = r.best.find((x) => x.id === b);
          if (there === undefined) bestSet += 1;
          best.push(there ?? { id: b, since: store.now() });
        }
      }
      for (const b of full === undefined ? wanted : []) {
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
    saveRecord(store, id, { ...r, read: r.read.filter((x) => !again.has(x)) });
  }
  // What the ask showed was read, whether or not the answer spoke of them: the next night reads others.
  for (const [id, p] of Object.entries(ask.people)) {
    if (done.has(id) || full !== undefined) continue;
    const r = cardRecord(store, id);
    const { over } = r;
    saveRecord(store, id, { ...r, over: over?.sure === false && night.tells(over).length > 0 ? { ...over, asked: ask.at } : over, askedAt: ask.at, read: [...new Set([...r.read, ...p.shown])] });
  }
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
  if (wholeRead) setTried(store, full as string, null);
  // ONE RECORD A RUN: a night's full reads and its one ask are disjoint in people, and go back together.
  store.setMeta(
    `${CARDS_NIGHT_PREFIX}${opts.run}`,
    JSON.stringify({
      // Written twice in one run (an answer sent again, or the ask after a full read that left memories out): what
      // the card was before the first, and everything the run read.
      before: { ...was, ...had?.before },
      after: Object.fromEntries(Object.entries({ ...had?.after, ...now }).map(([k, v]) => [k, { ...v, read: [...new Set([...(had?.after[k]?.read ?? []), ...(now[k]?.read ?? [])])] }])),
      replaced: { ...had?.replaced, ...replaced },
      dream: had?.dream ?? dream,
      at: store.now(),
      date: store.today(),
      people: (had?.people ?? 0) + people,
      facts: [...(had?.facts ?? []), ...added],
      best: (had?.best ?? 0) + bestSet,
      out: [...(had?.out ?? []), ...out],
      confided: [...new Set([...(had?.confided ?? []), ...told])],
      refused: (had?.refused ?? 0) + refused.length,
      why: [had?.why ?? "", whyRefused(refused)].filter((x) => x.length > 0).join("; "),
      kept: {},
      dropped: {},
      ...(stayed.length + (had?.stayed ?? []).length === 0 ? {} : { stayed: [...new Set([...(had?.stayed ?? []), ...stayed])] }),
      ...(crowded.length + (had?.crowded ?? []).length === 0 ? {} : { crowded: [...new Set([...(had?.crowded ?? []), ...crowded])] }),
      ...(had?.full === undefined && full === undefined ? {} : { full: [...(had?.full ?? []), ...(wholeRead ? [full as string] : [])], asked: had?.asked === true || full === undefined }),
    } satisfies CardsNight),
  );
  return { on: true, people, facts, best: bestSet, refused, wrote: added, off, stayed, crowded };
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
type CardThen = Pick<CardRecord, "who" | "role" | "over" | "facts" | "best" | "checkedAt" | "askedAt" | "saidWho" | "readAt" | "readOf" | "ordered"> & { readonly read?: readonly string[]; readonly doubt?: readonly never[]; readonly why?: Readonly<Record<string, never>> };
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
  /** Whom it read the owner as asking not to hear about. */
  readonly out?: readonly string[];
  /** What it called a confidence. */
  readonly confided?: readonly string[];
  readonly refused: number;
  readonly why?: string;
  /** Always empty, as `doubt` and `why` on each card: builds up to 0.4.14 fail on a night without them. */
  readonly kept?: Readonly<Record<string, never>>;
  readonly dropped?: Readonly<Record<string, never>>;
  /** Whose cards this run read in full, and whether its one ordinary ask was answered too. Absent on a night with no full read: answered. */
  readonly full?: readonly string[];
  readonly asked?: boolean;
  /** Facts in the owner's words that a full read left out and that stayed on the card. */
  readonly stayed?: readonly string[];
  /** And those of the owner's that came off for want of room. */
  readonly crowded?: readonly string[];
  readonly undone?: string;
}
/** What a run has written so far, or null. */
function nightOf(store: Pick<Store, "getMeta">, run: string): CardsNight | null {
  try {
    const v = JSON.parse(store.getMeta(`${CARDS_NIGHT_PREFIX}${run}`) ?? "null") as CardsNight | null;
    return v !== null && typeof v === "object" && typeof v.after === "object" ? v : null;
  } catch {
    return null;
  }
}
/** Has this run's one ordinary ask been answered? Full reads alone leave it still to give. */
const answered = (n: CardsNight | null): boolean => n !== null && (n.full === undefined || n.asked === true);
function askOf(store: Pick<Store, "getMeta">): AskRecord | null {
  try {
    return JSON.parse(store.getMeta(CARDS_ASK_KEY) ?? "null") as AskRecord | null;
  } catch {
    return null;
  }
}
const cardThen = (r: CardRecord): CardThen => ({ who: r.who, role: r.role, over: r.over, facts: r.facts, best: r.best, doubt: [], why: {}, checkedAt: r.checkedAt, ...(r.askedAt === undefined ? {} : { askedAt: r.askedAt }), ...(r.saidWho === undefined ? {} : { saidWho: r.saidWho }), ...(r.readAt === undefined ? {} : { readAt: r.readAt, ordered: r.ordered ?? [], ...(r.readOf === undefined ? {} : { readOf: r.readOf }) }) });

export interface CardsUndone {
  readonly run: string;
  readonly date: string;
  /** Cards put back. */
  readonly people: number;
  /** Facts it wrote, taken off; and ones it took off, back on. */
  readonly off: number;
  readonly back: number;
  /** Left as they are: a later night changed them, or what they stood on has gone or changed. */
  readonly left: number;
}

/** WHAT A CARDS NIGHT DID, for a person to look at: counts and ids, no words. The night of that dream, or the newest. */
export function cardsNightLines(store: Store, dream?: string): string[] {
  const found = cardNights(store).filter((n) => dream === undefined || n.night.dream === dream).at(-1);
  if (found === undefined) return [];
  const { run, night } = found;
  const n = (k: number, one: string, many = `${one}s`): string => `${String(k)} ${k === 1 ? one : many}`;
  return [
    `Person cards, ${night.date}: ${n(night.people, "person", "people")} answered about, ${n(night.facts.length, "fact")} written, ${n(night.best, "best memory", "best memories")} chosen, ${String(night.refused)} refused${(night.full ?? []).length === 0 ? "" : `, ${n((night.full ?? []).length, "card")} read in full`}${night.undone === undefined ? "" : `; taken back ${night.undone}`}`,
    ...(night.why === undefined || night.why === "" ? [] : [`  Refused: ${night.why}`]),
    ...((night.confided ?? []).length === 0 ? [] : [`  Read as told in confidence: ${(night.confided ?? []).join(", ")}`]),
    ...((night.out ?? []).length === 0 ? [] : [`  Not to be brought up, as asked: ${(night.out ?? []).join(", ")} (counterparts person-cards-show unhide <id> takes that back)`]),
    ...(night.undone === undefined ? [`  Take it back: counterparts dream --undo-cards ${run}`] : []),
  ];
}

/** What the nights kept about cards, gone; the facts themselves are the console's to erase (`person-cards-show clear`). */
export function forgetCards(store: Store): void {
  forgetErased(store);
  for (const key of [...[PERSON_CARD_PREFIX, CARDS_NIGHT_PREFIX].flatMap((p) => [...store.metaWithPrefix(p).keys()]), CARDS_ASK_KEY, CARDS_TRIED_KEY]) store.updateMeta(key, () => null);
}

/** What a taken-back night came to, said. */
export function cardsUndoneLine(u: CardsUndone): string {
  const n = (k: number, one: string): string => `${String(k)} ${one}${k === 1 ? "" : "s"}`;
  return `The person cards of ${u.date} went back to what they were: ${n(u.people, "card")}, ${n(u.off, "fact")} taken off and ${n(u.back, "fact")} back on.${u.left === 0 ? "" : ` ${u.left === 1 ? "1 fact or best memory was left as it is" : `${String(u.left)} facts or best memories were left as they are`}: changed or deleted since.`}`;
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
 * What it called a confidence stays one (`person.held`).
 * ALL OF IT OR NONE: one transaction; what was deleted since is left and counted.
 */
export function undoCardsNight(store: Store, which: { readonly run?: string; readonly dream?: string } = {}): CardsUndone | null {
  let out: CardsUndone | null = null;
  const nights = cardNights(store);
  const found = nights.filter((n) => n.night.undone === undefined && (which.run === undefined || n.run === which.run) && (which.dream === undefined || n.night.dream === which.dream)).at(-1);
  if (found === undefined) return null;
  store.updateMeta(`${CARDS_NIGHT_PREFIX}${found.run}`, () => {
    out = putBack(store, found, new Set([found.run, ...nights.filter((n) => n.night.undone !== undefined).map((n) => n.run)]));
    return JSON.stringify({ ...found.night, undone: store.today() } satisfies CardsNight);
  });
  return out;
}

function putBack(store: Store, { run, night }: { readonly run: string; readonly night: CardsNight }, undone: ReadonlySet<string>): CardsUndone {
  const checks = new CardChecks(store);
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  let off = 0;
  let back = 0;
  let left = 0;
  for (const [person, b] of Object.entries(night.before)) {
    const a = night.after[person];
    if (a === undefined) continue;
    const r = cardRecord(store, person);
    const bestOf = (t: CardThen): string[] => t.best.map((x) => x.id);
    // Only what this run wrote: a fact a session put on the card between the run's writes is the session's, and stays.
    const wrote = a.facts.filter((id) => !b.facts.includes(id) && night.facts.includes(id));
    // One replaced or taken off since: its place is another night's now.
    const moved = new Set(wrote.filter((id) => !r.facts.includes(id)));
    left += moved.size;
    const facts = r.facts.filter((id) => !wrote.includes(id));
    for (const id of wrote) {
      if (moved.has(id)) continue;
      // Deleted since: nothing of it to take off.
      if (checks.gone(id)) {
        left += 1;
        continue;
      }
      const row = store.row(id);
      if (row !== undefined && row.archived === 0 && isCardFact(row)) store.archive(id, CARD_UNDONE_REASON);
      for (const s of cardFactOf(row)?.sources ?? []) {
        store.restoreEdge(id, s, null);
        store.restoreEdge(s, id, null);
      }
      off += 1;
    }
    const taken = new Set([...moved].map((id) => night.replaced[id]));
    const again: string[] = [];
    const mine: string[] = [];
    for (const id of b.facts.filter((x) => !a.facts.includes(x) && !facts.includes(x))) {
      const card = cardFactOf(store.row(id));
      const stands = card !== null && !undone.has(card.run) && !taken.has(id) && !checks.gone(id) && checks.sourcesBlocked(card.sources, card.at) === null;
      // One written in a session was only taken off the card, never archived: back on while it still stands.
      if (card === null && !taken.has(id) && checks.factBlocked(id) === null) {
        again.push(id);
        mine.push(id);
      }
      else if (stands && store.restoreSuperseded(id, CARD_FACT_REASON)) again.push(id);
      else left += 1;
    }
    back += again.length;
    const added = bestOf(a).filter((id) => !bestOf(b).includes(id));
    const gone = b.best.filter((x) => !bestOf(a).includes(x.id) && !r.best.some((y) => y.id === x.id));
    const had = gone.filter((x) => checks.bestBlocked(x.id) === null);
    left += gone.length - had.length;
    const best = [...r.best.filter((x) => !added.includes(x.id)), ...had].sort((x, y) => order(bestOf(b), x.id) - order(bestOf(b), y.id)).slice(0, BEST_PER_PERSON);
    const read = new Set(a.read ?? []);
    const { askedAt: _asked, readAt: _at, readOf: _of, ordered: _order, ...rest } = r;
    // The full read is that night's: back to the one before it, or to none. A later night's stays.
    const whole = r.readAt === a.readAt ? b : r;
    const put: CardRecord = {
      ...rest,
      ...(whole.readAt === undefined ? {} : { readAt: whole.readAt, ordered: whole.ordered ?? [], ...(whole.readOf === undefined ? {} : { readOf: whole.readOf }) }),
      who: r.who === a.who ? b.who : r.who,
      role: same(r.role, a.role) ? b.role : r.role,
      over: same(r.over, a.over) ? (b.over ?? null) : r.over,
      // In the order they stood in before that night: the order breaks ties of weight.
      facts: [...facts, ...again].sort((x, y) => order(b.facts, x) - order(b.facts, y)),
      // In the order they were said in before that night; one said since comes after.
      said: [...(r.said ?? []), ...mine].sort((x, y) => order(b.facts, x) - order(b.facts, y)),
      // And the one of them that said who they are says it again.
      ...(b.saidWho !== undefined && mine.includes(b.saidWho) ? { saidWho: b.saidWho } : {}),
      best,
      read: r.read.filter((id) => !read.has(id)),
      // What was told since that night began is looked at again.
      checkedAt: Math.min(r.checkedAt, b.checkedAt),
      ...(b.askedAt === undefined ? {} : { askedAt: b.askedAt }),
    };
    if (put.who === null && put.over === null && put.facts.length + put.best.length + put.read.length === 0) store.updateMeta(`${PERSON_CARD_PREFIX}${person}`, () => null);
    else saveRecord(store, person, put);
  }
  for (const [id, m] of Object.entries(outOfSight(store))) if (m.by === "night" && m.run === run) setOut(store, id, m.was ?? null);
  // A read taken back was not a try that failed: they wait in their own turn, not behind the rest.
  for (const person of night.full ?? []) setTried(store, person, null);
  return { run, date: night.date, people: Object.keys(night.before).length, off, back, left };
}

/** A card's facts as it shows them: who they are, then the heaviest (`person-card.ts#factWeight`), the newest of equals. The last is the lightest. */
function byWeight(store: Store, checks: CardChecks, rows: readonly MemoryRow[], r: Pick<CardRecord, "saidWho"> = {}): MemoryRow[] {
  const day = store.livedDay();
  const w = new Map(rows.map((x) => [x.id, weightOf(store, checks, x.id, day)]));
  return [...rows].sort((a, b) => Number(saysWho(r, b)) - Number(saysWho(r, a)) || (w.get(b.id) ?? 0) - (w.get(a.id) ?? 0) || (a.learned_on === b.learned_on ? 0 : (a.learned_on ?? "") < (b.learned_on ?? "") ? 1 : -1));
}

const order = (list: readonly string[], id: string): number => (list.includes(id) ? list.indexOf(id) : list.length);

/** What both prompts say alike: who has a card, the relation, an ending, and what a fact is. */
function rules(who: string) {
  return {
    kind: `     - \`kind\`: "person" or "ai" for a real person or AI that ${who} or you actually know or deal with. An AI that someone really talks or writes with counts as much as a person does: "ai", never "no". "no" for anyone else: a character made up for a test or a story, an author, a historical or famous person, yourself. If you aren't sure, "no". For a "no", leave the rest out.`,
    kind2: `       Your own life counts as much as ${who}'s: if your memories treat someone as family, a friend or anyone else in your life, they are real to this card. Judge "invented" by how the memories themselves speak of someone: as part of a life being lived, or as part of a story, a game or a test that is being talked about.`,
    relation: `     - \`relation\` (not for ${who}): who they are to ${who}, only if a memory says so, with that memory's id in \`relationFrom\`. One of: ${RELATIONS.join(", ")}. Never guess it: leave it out if nobody said it. Someone else's son is not ${who}'s child, nor is "my daughter's teacher". "none" takes a relation off that isn't so any more.`,
    ended: `     - \`ended\`: "died" if they have died, "over" if it has ended between them and ${who} (a break-up, a divorce, no contact any more), with the memories that tell it in \`endedFrom\`: said of this person themself, not only in a memory that names them too. Under MAY HAVE it is asked: "no" if what is quoted there plainly tells of no such thing, or is about somebody else (someone else's loss, a stranger in a letter or a diary, a question of what would happen if); and "no" too where the card already says so and it has turned out not to be so, or they are together again. If you aren't sure, leave it out. A row, or something said in anger, is not an ending. After a break-up or a divorce give \`relation\` "former-partner" too.`,
    ended2: "       After a death write only what someone who misses them would be glad to read, in the past tense, and nothing of how they died.",
    leaveOut: `     - \`leaveOut\`: the id of the memory in which ${who} asks not to be reminded of this person or not to talk about them, if there is one.`,
    first: `       THE FIRST FACT SAYS WHO THEY ARE to ${who} or to you, and is marked "who": true: "Tamsin's daughter, nine", "A friend from the choir, who lends you novels". Of an AI the card says that already: say whose friend, and how you know each other. If they're family or a partner, say that first. Say what sets them apart from others in the same group. Where the card has none, write it before any other.`,
    then: "       Then what you would want to know before talking with them: what they love, what they are good at, who matters to them, what they care about, what is happening in their life now, and what would do harm not to know, such as an allergy. Ask of each: does it tell me who this person is? If not, leave it out.",
    notEvent: "       Not a single event that is over; not a pending arrangement (\"switched off until May\", \"hasn't been asked yet\"), which is soon out of date; not work trivia (a task done, a tool, a version, who fixed what); nor something said in anger.",
    own: `       ${who}'s own card is the same: who they are, not how they like your work done. Leave out one-off requests, and preferences about tools, formats or answers.`,
    fair: "       FAIR TO THEM, as if they might read it: no judgement of their character, " + (HEALTH_SAID_BY_OWNER ? `an illness only if ${who} said it, ` : "no illness, diagnosis or addiction, ") + "no former name, and nothing private that somebody else told. A claim that isn't their own or " + `${who}'s says whose it is ("Tamsin says ..."). Leave out what you wouldn't say with them in the room.`,
    text: `       \`text\`: one short sentence, up to ${String(CARDS_TUNABLES.FACT_CHARS)} characters, in the third person ("Her sister lives in Bergen", never "my sister"), keeping their own words where you can. Speaking of yourself, use your own name, or "you" if you have none, never "the assistant". If they do it often: "usually".`,
    outranks: "       What someone said outranks what you worked out, and their newest word wins. Leave out a guess that disagrees with them.",
    confided: "   - `confided`: the ids of any memory here that was told in confidence, or with a condition on who may hear it, however it was put: \"don't tell her\", a surprise being kept, something told about someone that they wouldn't want passed on. Nothing on a card comes from one of those. Not a memory that only says it is personal, private or not for the public: a fact may come from that one, and the card adds that it is not for public sharing. If you can't tell which it is, list it.",
    names: "   People can share a first name. Use a memory only if it is clearly about this person; if you can't tell, leave it out.",
  };
}

/** The cards child's prompt. */
export function cardsPrompt(input: { readonly session: string; readonly ownerName: string | null }): string {
  const who = input.ownerName ?? "the owner";
  const R = rules(who);
  return [
    `You are the counterpart of ${who}, at night, keeping a small card on each person you both know: what someone close would just know about them.`,
    "",
    `1. Call the dream tool with phase "cards" and session: ${input.session}. It shows a few people, with memories of them you may not have read before.`,
    `2. Call the dream tool once more with phase "cards", session: ${input.session}, and your answer:`,
    '   - `people`: one entry for each person: {"id", "kind", "relation", "relationFrom", "facts", "best", "noLonger", "ended", "endedFrom", "leaveOut"}.',
    R.kind,
    R.kind2,
    R.relation,
    R.ended,
    R.ended2,
    "     - `noLonger`: the ids of facts or best memories that were wrong, aren't so any more, or are nothing you'd want to know before talking with them, and \"relation\" if the relation isn't. A memory's id takes off every fact that came from it. The right fact may be written tonight.",
    R.leaveOut,
    `     - \`facts\`: [{"text", "from", "replaces", "who"}]. At most ${String(CARDS_TUNABLES.FACTS_PER_NIGHT)} tonight for everyone together, and fewer, better ones are the aim. A few people with one good fact beat one person with many: at most ${String(CARDS_TUNABLES.FACTS_EACH)} for one person tonight, ${String(CARDS_TUNABLES.FACTS_PER_PERSON)} on a card.`,
    R.first,
    R.then,
    R.notEvent,
    R.own,
    R.fair,
    R.text,
    "       What the card already says is not written again in other words: a fact listed on the card stays unless you replace it.",
    "       `from`: the ids of the memories it comes from, from the whole ones only. `replaces`: the id of a fact on the card that this one updates; never one it merely outweighs. A full card keeps what says most about the person: name none, and its lightest fact gives way to a heavier one.",
    R.outranks,
    `     - \`best\`: up to ${String(BEST_PER_PERSON)} ids of memories marked *, best first, chosen from what they say in full: the ones that would come to mind first about them. Moments and turning points, not the newest and not tasks. Keep what is there unless another is clearly better.`,
    R.confided,
    R.names,
    "   An empty list is a good answer.",
    "3. Then end with one line saying how many cards you wrote on.",
  ].join("\n");
}

/** A full read's prompt: one person, every memory skimmed, the chosen ones read whole, the whole card written in order (`askCardFull`). */
export function cardFullPrompt(input: { readonly session: string; readonly ownerName: string | null; readonly id: string; readonly name: string }): string {
  const who = input.ownerName ?? "the owner";
  const R = rules(who);
  const T = CARDS_TUNABLES;
  const call = `the dream tool with phase "cards", session: ${input.session}, card: "${input.id}"`;
  return [
    `You are the counterpart of ${who}, at night, writing the whole card of one person you both know: ${input.name}${input.id === OWNER_CARD_ID ? `, ${who}'s own card` : ""}. A card is what someone close would just know about them, what matters most first.`,
    "",
    `1. Call ${call}. It lists the memories that may tell of them, oldest first, a line each: a number, the date, who said it, the title, and a sentence from it: the one that names them, when one does. It says so when some were left out for room. A long list comes in parts: call again with \`part\` until you have read them all.`,
    "   Read the sentences, not the titles: what matters most about a person is often said in passing, in a memory titled for something else.",
    `2. Choose which to read whole, at most ${String(T.FULL_OPEN)}: the ones that tell who they are to ${who} and to you, who their family is, what they love and care about, what is happening in their life now, and what it would do harm not to know. From the early ones as well as the late. Not the work notes that only mention them.`,
    `   Call ${call} and \`open\`: their numbers. It shows them whole, with the card as it stands, again in parts if long.`,
    `3. Call ${call}, and your answer:`,
    '   - `people`: ONE entry, for this person: {"id", "kind", "relation", "relationFrom", "facts", "best", "noLonger", "ended", "endedFrom", "leaveOut"}.',
    R.kind,
    R.kind2,
    R.relation,
    R.ended,
    R.ended2,
    R.leaveOut,
    `     - \`facts\`: THE WHOLE CARD, IN ORDER OF WHAT MATTERS MOST about them: it is shown in your order. Up to ${String(T.FACTS_PER_PERSON)}, and fewer, better ones are the aim. Each entry is {"keep": "<the id of a fact on the card>"}, which keeps that fact as it is, at that place; or {"text", "from", "who"}, a new one, with "replaces": "<id>" when it updates a fact on the card. A fact on the card that you neither keep nor replace comes off, unless ${who} said it: that one stays, after yours, while the card has room (${String(CARDS_TUNABLES.FACTS_PER_PERSON)} facts in all, the heaviest first), until you name its id in \`noLonger\` because it is no longer true. To be sure a fact of ${who}'s stays, keep it.`,
    R.first,
    R.then,
    R.notEvent,
    R.own,
    R.fair,
    R.text,
    "       What the card already says is not written again in other words: keep that fact by its id.",
    "       `from`: the ids of the memories it comes from, from the ones you opened only.",
    R.outranks,
    `     - \`best\`: up to ${String(BEST_PER_PERSON)} ids of memories marked *, best first: the ones that would come to mind first about them. Moments and turning points, not the newest and not tasks.`,
    R.confided,
    R.names,
    "4. Then end with one line saying how many facts the card has now.",
  ].join("\n");
}
