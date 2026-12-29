/**
 * NEWS NO NIGHT HAS READ HOLDS THE CARD (PEOPLE-2, decision 24; only for
 * `named-and-start`). A card is what a night wrote. Told something since, it may
 * be wrong, in words no list knows. So for each person with a card, not for the
 * card's last reading: is there a memory about them, as it reads now, that no
 * night has answered for?
 *
 *   - AT THE START they are left out whole, and other cards don't speak of them.
 *   - NAMED, one line says there is something newer, and nothing of the card,
 *     the same whatever was told (`newer`). No words are judged: half the ways
 *     of saying "don't bring him up" got past every list.
 *
 * A CONFIDENCE a night has answered for holds nobody, unless it answered `lost`
 * or `unclear`: then the card is held, and named, a line says it may not be
 * current. It is left out always, and so is any fact that would give it away.
 *
 * ONLY WHAT WAS TOLD SINCE THE SWITCH, and the day before it (`startFrom`), is
 * waited for, and of what is older each person's newest and most felt memories
 * (`Holds.keys`): a death told softly is among those. A store with years in it
 * would take the nights weeks to read. The rest holds nobody by itself. A death,
 * a parting or a request in it does, found by words over everything ever told
 * (`quietPeople`), until a night judges it.
 *
 * What a night can read is released once the night has read it and given them an
 * entry. What it can't write from (told in confidence, unclear who is meant, too
 * long) is released only by its answer: it changes nothing. Summaries, dreams
 * and reflections hold nobody, and neither does what a night wrote.
 *
 * The record keeps ids, a hash of the words and the answer: never the words.
 */
import { looksLikeLoss, mayTellOfLoss, namesPerson, saysRole, wayOut } from "./card-words.js";
import { CARDS_SHOW_KEY, CardChecks, OWNER_CARD_ID, cardPeople, cardRecord, clearlyAbout, confidenceRow, isCardFact, nameWords, ownerWords, quietPeople, standing } from "./person-card.js";
import type { Relation } from "./person-card.js";
import { isReaderHostRow } from "./store/index.js";
import { heldPairs } from "./reconsolidation.js";
import type { MemoryRow, Store } from "./store/index.js";
import { isTold } from "./told.js";

export const HOLD_PREFIX = "person.hold.";
/** From when what is told holds someone, and when names were last looked for. */
export const CARDS_START_KEY = "people.cards.start";

export const HOLD_LIMITS = {
  /** A longer memory isn't offered to be written from: the night is only asked whether it changes anything. */
  READ_CHARS: 4_000,
  /** For this many nights after one that left it unanswered, it is asked first of all. Then in its turn, so nobody else is kept waiting; it holds till it is answered. */
  AGAIN: 2,
  /** What a night is asked that of, in characters, everyone together; one longer waits for the owner. */
  ASK_CHARS: 8_000,
  /** Memories kept as maybe meaning someone, the newest. */
  MAYBE: 200,
  /** How long before the switch news still counts: told the day before, no night may have read it. */
  BEFORE_MS: 86_400_000,
  /** Of what is older, how many of the newest and how many of the most felt a night reads before someone is shown. */
  KEYS: 4,
  /** Felt as strongly as this, what can't be said may be a loss, whatever its words. */
  FELT: 0.7,
} as const;

export const SAYS = ["nothing", "something", "lost", "unclear"] as const;
export type Says = (typeof SAYS)[number];
export interface Answered {
  readonly hash: string;
  readonly says: Says;
  readonly at: number;
  /** The night that said it; none when the owner did. */
  readonly run?: string;
  /** "Something", by a night that could have said `lost`: older ones couldn't, so theirs may be a death. */
  readonly lost?: false;
}
export interface HoldRecord {
  /** What a night read and answered for: each memory, with the words it had. */
  readonly read: Readonly<Record<string, string>>;
  readonly says: Readonly<Record<string, Answered>>;
  /** Memories that say their name but belong to nobody, or were saved as an update of one about them: it may be them. */
  readonly maybe: readonly string[];
  /** Of what was told before the switch, what holds them until it is read (`Holds.keys`), as a night chose it; none before one has. */
  readonly keys?: readonly string[];
  /** Shown to a night, as it read then, and not answered for: how many nights. It is asked first the next (`skippedLately`). */
  readonly asked?: Readonly<Record<string, { readonly hash: string; readonly nights: number }>>;
}

const record = (v: unknown): Record<string, never> => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, never>) : {});

export function holdRecord(store: Pick<Store, "getMeta">, id: string): HoldRecord {
  try {
    const v = record(JSON.parse(store.getMeta(`${HOLD_PREFIX}${id}`) ?? "null"));
    const maybe = v["maybe"] as unknown;
    const keys = v["keys"] as unknown;
    return { read: record(v["read"]), says: record(v["says"]), maybe: Array.isArray(maybe) ? maybe.filter((x): x is string => typeof x === "string") : [], ...(v["asked"] === undefined ? {} : { asked: record(v["asked"]) }), ...(Array.isArray(keys) ? { keys: keys.filter((x): x is string => typeof x === "string") } : {}) };
  } catch {
    return { read: {}, says: {}, maybe: [] };
  }
}
export function saveHold(store: Pick<Store, "setMeta">, id: string, r: HoldRecord): void {
  store.setMeta(`${HOLD_PREFIX}${id}`, JSON.stringify(r));
}

/** Is this rule on? Every part of it asks this first. */
export function holding(store: Pick<Store, "getMeta">): boolean {
  return (store.getMeta(CARDS_SHOW_KEY) ?? "").trim() === "named-and-start";
}

export interface CardsStart {
  readonly since?: number;
  readonly looked?: number;
}
export function cardsStart(store: Pick<Store, "getMeta">): CardsStart {
  try {
    return record(JSON.parse(store.getMeta(CARDS_START_KEY) ?? "null")) as CardsStart;
  } catch {
    return {};
  }
}

/** What was told after this holds someone until a night has read it. Before any night or command noted the switch, the last days do. */
export const startFrom = (store: Pick<Store, "getMeta" | "now">): number => cardsStart(store).since ?? store.now() - HOLD_LIMITS.BEFORE_MS;
/** The switch, as the command turns it: on, from now; off, forgotten, so turning it on again starts anew. What nights read is kept. */
export function noteSwitch(store: Pick<Store, "getMeta" | "setMeta" | "updateMeta" | "metaWithPrefix" | "now">, was: boolean): void {
  if (holding(store) === was) return;
  const since = store.now() - HOLD_LIMITS.BEFORE_MS;
  store.updateMeta(CARDS_START_KEY, () => (was ? null : JSON.stringify({ since, looked: since })));
  // Which older memories hold someone is chosen again, from what was told by now.
  for (const key of store.metaWithPrefix(HOLD_PREFIX).keys()) {
    const { keys: _chosen, ...r } = holdRecord(store, key.slice(HOLD_PREFIX.length));
    saveHold(store, key.slice(HOLD_PREFIX.length), r);
  }
}

/** One memory that holds someone. */
export interface News {
  readonly id: string;
  readonly row: MemoryRow;
  /** A night can read it and write from it. Otherwise it is asked only whether it changes anything. */
  readonly plain: boolean;
  /** What a night said of it as it reads now; null: nothing yet. */
  readonly said: Answered | null;
  /** Told in confidence, and no word of a loss in it: a night is asked, and it holds nobody. */
  readonly secret: boolean;
  /** May it be a loss or a request, by its words or by how strongly it was felt? A night is asked of those first. */
  readonly grave: boolean;
  /** Left unanswered by one of the last nights: asked first. */
  readonly skipped: boolean;
}
/** Was it shown to a night, as it reads now, and left unanswered? */
export const skippedLately = (rec: Pick<HoldRecord, "asked">, id: string, hash: string | undefined): boolean => rec.asked?.[id] !== undefined && rec.asked[id]?.hash === hash && (rec.asked[id]?.nights ?? 0) <= HOLD_LIMITS.AGAIN;

type Told = ReturnType<Store["memoryTextsSince"]>[number];

/** One reader over one store, for a start, a prompt, a night or the list. Make a new one for each. */
export class Holds {
  private readonly store: Store;
  private readonly checks: CardChecks;
  private readonly closed: ReadonlySet<string>;
  private readonly givenAway: (text: string, person: string, names: ReadonlySet<string>) => boolean;
  private texts: readonly Told[] | null = null;
  private updates: readonly { readonly now: string; readonly of: ReadonlySet<string> }[] | null = null;
  private owners: ReadonlySet<string> | null = null;
  private readonly answers = new Map<string, News[]>();

  constructor(store: Store, o: { readonly closed?: ReadonlySet<string>; readonly givenAway?: (text: string, person: string, names: ReadonlySet<string>) => boolean; readonly texts?: readonly Told[] } = {}) {
    this.store = store;
    this.checks = new CardChecks(store);
    this.closed = o.closed ?? new Set();
    this.givenAway = o.givenAway ?? (() => false);
    this.texts = o.texts ?? null;
  }

  /** Who may be held: someone a night has written a card on. The owner isn't. */
  carded(): string[] {
    return cardPeople(this.store).filter((id) => {
      const r = cardRecord(this.store, id);
      return id !== OWNER_CARD_ID && (r.who === "person" || r.who === "ai") && r.facts.length + r.best.length > 0;
    });
  }

  /** What holds this person, oldest first; `one`: any of it will do. */
  of(id: string, one = false): News[] {
    return one && !this.answers.has(id) ? this.look(id, one).filter((n) => !n.secret) : this.toAnswer(id).filter((n) => !n.secret);
  }

  /** The same, and the confidences a night is still to be asked of: what keeps them off the start. */
  toAnswer(id: string): News[] {
    const known = this.answers.get(id) ?? this.look(id, false, true);
    this.answers.set(id, known);
    return known;
  }

  /**
   * WAS ANYTHING TOLD OF THEM THAT NO NIGHT HAS READ, whatever it says? By name, or by what they are to the owner: "don't
   * bring my cousin up" may be any cousin. Those have no record of being read, so they count from the last night's look.
   */
  newer(id: string): boolean {
    if (this.toAnswer(id).some((n) => n.said === null)) return true;
    const role = cardRecord(this.store, id).role?.is;
    if (role === undefined) return false;
    const owners = (this.owners ??= ownerWords(this.store));
    return this.told().some((m) => {
      if (!saysRole(wordsOf(m), role, owners)) return false;
      // One that is about another they are that to means them: "Bram came by, my son is well again".
      const of = this.store.subjectsOf(m.id);
      if (of.includes(id) || of.some((x) => cardRecord(this.store, x).role?.is === role)) return false;
      const row = this.store.row(m.id);
      return row !== undefined && row.archived === 0 && counts(row) && !this.checks.gone(m.id);
    });
  }

  /** What was told since a night last looked for names. */
  private told(): readonly Told[] {
    return (this.texts ??= this.store.memoryTextsSince(cardsStart(this.store).looked ?? startFrom(this.store)));
  }

  /** Can a night read this and write from it, for them? */
  private readable(row: MemoryRow, id: string, person: MemoryRow, names: ReadonlySet<string>): boolean {
    return !isReaderHostRow(row) && row.body.length <= HOLD_LIMITS.READ_CHARS && !this.closed.has(row.id) && !this.checks.overtaken(row.id) && clearlyAbout(wordsOf(row), nameOf(person), aliasesOf(person)) && !this.givenAway(row.body, id, names);
  }

  /**
   * THEIR NEWEST AND MOST FELT MEMORIES from before the switch, whatever their
   * age: "she slipped away in the night" is in no list of words, and it is
   * nearly always one of these. Only what a night can read, or be asked of.
   */
  keys(id: string): string[] {
    const person = this.store.row(id);
    if (person === undefined || id === OWNER_CARD_ID) return [];
    const names = nameWords(person);
    const old = this.store.memoriesFeltOf(id, startFrom(this.store));
    const top = (list: typeof old): string[] => {
      const out: string[] = [];
      for (const m of list) {
        if (out.length >= HOLD_LIMITS.KEYS) break;
        const row = this.store.row(m.id);
        if (row === undefined || !counts(row) || this.checks.gone(m.id)) continue;
        if (this.checks.confided(m.id) ? mayTellOfLoss(wordsOf(row)) && !this.closed.has(m.id) : this.readable(row, id, person, names)) out.push(m.id);
      }
      return out;
    };
    return [...new Set([...top(old), ...top([...old].sort((a, b) => b.felt - a.felt || b.told - a.told))])];
  }

  private look(id: string, one: boolean, secrets = false): News[] {
    const { store, checks } = this;
    const person = store.row(id);
    if (person === undefined || id === OWNER_CARD_ID) return [];
    const rec = holdRecord(store, id);
    const names = nameWords(person);
    const from = startFrom(store);
    const keys = new Set(rec.keys ?? this.keys(id));
    // Read or answered for once, and worded anew since: news however old.
    const known = (mid: string): boolean => keys.has(mid) || rec.read[mid] !== undefined || rec.says[mid] !== undefined;
    const out = new Map<string, News>();
    // Its own words, wide: "he" is them where they aren't named.
    const whom = { names, role: cardRecord(store, id).role?.is ?? null, owners: (this.owners ??= ownerWords(store)), before: nameOf(person) };
    const mayBeLoss = (row: MemoryRow): boolean => mayTellOfLoss(wordsOf(row)) || looksLikeLoss(wordsOf(row), whom) !== null || wayOut(wordsOf(row), whom)?.out === true;
    const add = (mid: string, linked: boolean): void => {
      if (out.has(mid)) return;
      const row = store.row(mid);
      if (row === undefined || row.archived === 1 || !counts(row) || checks.gone(mid)) return;
      if (!known(mid) && Math.max(row.created_at ?? 0, row.updated_at ?? 0) <= from) return;
      const s = rec.says[mid];
      const said = s !== undefined && s.hash === row.content_hash ? s : null;
      // Corrected since, and nothing said it changes the card: what stands now is the news, or was read.
      if (said?.says !== "something" && said?.says !== "lost") {
        const now = standing(store, mid);
        const by = now === mid ? undefined : store.row(now);
        if (by !== undefined && by.archived === 0 && counts(by) && !checks.gone(now)) return;
      }
      if (said?.says === "nothing" || (linked && said === null && rec.read[mid] === row.content_hash)) return;
      const confided = checks.confided(mid);
      // Of a confidence a night has said it is no loss: left out, like the rest of it.
      if (confided && said?.says === "something" && said.lost === false) return;
      const secret = confided && said === null && !mayBeLoss(row);
      if (secret && !secrets) return;
      const plain = linked && said === null && !confided && this.readable(row, id, person, names);
      // Nights were shown it and none answered: it holds all the same. Only an answer releases it, never time.
      const skipped = said === null && skippedLately(rec, mid, row.content_hash);
      // Asked by a night only: looked at when it asks.
      out.set(mid, { id: mid, row, plain, said, secret, skipped, get grave() { return mayBeLoss(row) || Math.max(row.feeling_peak ?? 0, row.emotional ?? 0) >= HOLD_LIMITS.FELT; } });
    };
    const linked = store.memoriesNamingAs(id);
    const mine = new Set(linked.map((m) => m.id));
    // Updated by words that may not name them ("nobody moves those boots now"): about them all the same.
    for (const [old, pairs] of store.contradictionsOf(linked.filter((m) => m.archived === 0).map((m) => m.id))) {
      // `how: open` leaves both standing: news all the same.
      for (const p of pairs) if (p.how === "open" && p.source === "write" && p.a === old && !mine.has(p.b)) add(p.b, false);
      if (!pairs.some((p) => p.state === "settled" && p.over === old && p.holds !== null)) continue;
      const now = standing(store, old);
      if (now !== old && !mine.has(now)) add(now, false);
    }
    for (const m of linked) {
      if (one && out.size > 0) break;
      if (m.at <= from && m.superseded_by === null && !known(m.id)) continue;
      // Settled as it reads now: the row needn't be looked at.
      if (rec.says[m.id]?.hash === m.hash ? rec.says[m.id]?.says === "nothing" : m.archived === 0 && rec.read[m.id] === m.hash) continue;
      if (m.archived === 0) add(m.id, true);
      else if (rec.says[m.id]?.hash === m.hash && rec.says[m.id]?.lost !== false && m.superseded_by === null) {
        // Faded, and a night had said it changes something: that doesn't fade with it.
        const row = store.row(m.id);
        if (row !== undefined && row.archived_reason === "pruned" && counts(row) && !checks.gone(m.id)) out.set(m.id, { id: m.id, row, plain: false, said: rec.says[m.id] ?? null, secret: false, grave: true, skipped: false });
      }
      else if (m.superseded_by !== null) {
        // Replaced by words that may not name them ("he ..."): those are about them all the same.
        const now = standing(store, m.id);
        if (now !== m.id && !mine.has(now)) add(now, false);
      }
    }
    if (!one || out.size === 0) for (const mid of [...rec.maybe, ...this.unlinked(id, names)]) if (!mine.has(mid)) add(mid, false);
    return [...out.values()].sort((a, b) => (a.row.created_at ?? 0) - (b.row.created_at ?? 0) || (a.id < b.id ? -1 : 1));
  }

  /**
   * Memories that say this name and are linked to nobody it could be: "Sam", when two are called Sam. And any saved with
   * `updates` on a memory about them that the store found unrelated and left unlinked: "He died on Sunday" has no name in it.
   */
  unlinked(id: string, names: ReadonlySet<string>): string[] {
    const words = [...names].filter((n) => n.length > 2);
    const named = this.told().filter((m) => {
      const text = wordsOf(m);
      const low = text.toLowerCase();
      if (!words.some((n) => low.includes(n)) || !confidenceRow(m) || !namesPerson(text, words)) return false;
      return !this.store.subjectsOf(m.id).some((s) => s === id || [...nameWords(this.store.row(s))].some((n) => names.has(n)));
    });
    return [...new Set([...named.map((m) => m.id), ...this.declined(id)])];
  }

  /** What was saved with `updates` on a memory about them, and not linked to it. By the event the store keeps of each; a night notes them as `maybe`. */
  private declined(id: string): string[] {
    if (this.updates === null) {
      const held = heldPairs(this.store);
      // Through another such one too: "He died", then "The funeral is Friday" as an update of that.
      const about = (x: string, seen: readonly string[]): string[] => [...this.store.subjectsOf(x), ...held.filter((u) => u.holds === x && !seen.includes(u.over)).flatMap((u) => about(u.over, [...seen, u.over]))];
      this.updates = held.map((u) => ({ now: u.holds, of: new Set(about(u.over, [u.holds, u.over])) }));
    }
    return this.updates.filter((u) => u.of.has(id)).map((u) => u.now);
  }
}

/** Something told, that can hold somebody: not a chapter, a dream's or a reflection's words, a starter note or a card's own fact. */
function counts(row: MemoryRow): boolean {
  return row.type === "memory" && row.body !== "" && row.source !== "episode" && confidenceRow(row) && !isTold(row) && !isCardFact(row);
}

const wordsOf = (r: { readonly title: string | null; readonly body: string }): string => (r.title === null || r.title.length === 0 ? r.body : `${r.title}\n${r.body}`);
const metaOf = (row: Pick<MemoryRow, "meta">): Record<string, unknown> => {
  try {
    return record(JSON.parse(row.meta ?? "{}"));
  } catch {
    return {};
  }
};
const nameOf = (row: MemoryRow): string => {
  const n = metaOf(row)["name"];
  return typeof n === "string" ? n : (row.title ?? "");
};
const aliasesOf = (row: MemoryRow): string[] => {
  const a = metaOf(row)["aliases"];
  return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
};

/** THE OWNER LIFTS IT: of what holds this person now, these change nothing on their card. Only what they were shown a list of, by id. */
export function liftHold(store: Store, id: string, only: ReadonlySet<string>): number {
  const news = new Holds(store).toAnswer(id).filter((n) => only.has(n.id));
  if (news.length === 0) return 0;
  const r = holdRecord(store, id);
  const at = store.now();
  saveHold(store, id, { ...r, says: { ...r.says, ...Object.fromEntries(news.map((n) => [n.id, { hash: n.row.content_hash, says: "nothing" as const, at }])) } });
  return news.length;
}

/** Who is always near, whatever the month held: partner, then children. */
export const FAMILY: readonly (Relation | null)[] = ["partner", "child"];

/** Who would have a place at the start, were nobody held: the order a night reads people in. Ids, from the record alone. */
export function seatOrder(store: Store, recentDays: number, limit: number): string[] {
  const quiet = quietPeople(store, { atStart: true });
  const use = new Map(store.peopleUse(store.livedDay() - recentDays).map((p) => [p.id, p]));
  const ids = cardPeople(store)
    .filter((id) => {
      const r = cardRecord(store, id);
      const state = quiet.get(id)?.state;
      return id !== OWNER_CARD_ID && r.who === "person" && r.facts.length > 0 && (state === undefined || state === "waiting");
    })
    .sort((a, b) => (use.get(b)?.recent ?? 0) - (use.get(a)?.recent ?? 0) || (use.get(b)?.all ?? 0) - (use.get(a)?.all ?? 0) || (a < b ? -1 : 1));
  const role = (id: string): number => FAMILY.indexOf(cardRecord(store, id).role?.is ?? null);
  const family = ids.filter((id) => role(id) >= 0).sort((a, b) => role(a) - role(b));
  return [...family, ...ids.filter((id) => role(id) < 0 && (use.get(id)?.recent ?? 0) > 0)].slice(0, limit);
}
