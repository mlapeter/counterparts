/**
 * A STORE'S ROWS READ AS ACTIONS: how a memory that was lived before sync was
 * on gets into the log, and how the log is filled again after a reset. There is
 * no history of past actions to replay, so each row says what it would take to
 * make it. Reads only.
 *
 * IDS ARE FIXED BY THE COMPUTER AND THE ROW (`record.ts#mergeActionId`), so
 * reading the same rows again makes the same actions and adds nothing. A row
 * whose words changed since has its revision in the id, so the change travels.
 *
 * THE ORDER is the one they apply in: the deletes, the cards, the memories,
 * what one does to another, then the page, the nights and the settings.
 * Nothing waits for something behind it.
 *
 * WHAT A DELETE COVERS IS NEVER READ OUT. A memory on its 24 hours goes as its
 * `hold`, an id and no words, and so does one already erased. What I wrote
 * about it elsewhere (`self/mentions.ts`) goes without those sentences, and a
 * night that was shown it stays behind.
 *
 * WHAT STAYS has its reason in `left`, and is still in its own store.
 */
import { saidAgainIn } from "../said-again.js";
import { changedAsWritten } from "../handlers/land.js";
import { pairId } from "../handlers/stands.js";
import { handedAtNight, nightDays } from "../handed.js";
import { HANDOFF_META_SESSION, HANDOFF_ROLE, handoffAuthorship } from "../../handoff/index.js";
import { unfade } from "../../physics/index.js";
import { CORRECTED_REASON, provisionalOf, settleDetail } from "../../reconsolidation.js";
import { pendingKeys, shownBody } from "../../self/mentions.js";
import { claimKey, clearedMarker, cutSentences, findPageRow } from "../../self/page.js";
import { NOT_SAME_PREFIX } from "../../schemas/tags.js";
import { isCardFact } from "../../store/card-fact.js";
import { earlierHandoffOf } from "../../store/index.js";
import { createHmac, randomBytes } from "node:crypto";
import { basename } from "node:path";
import { isHome } from "../../counterpart-projects.js";
import { folderOf, hashText } from "../../store/prose.js";
import { localDate, sentencesOf } from "../../time.js";
import { aboutTold } from "../handlers/about.js";
import { staysAsPlanted } from "../starters.js";
import { asWritten, saidOfCard, strengthAsWritten, withoutKeptNames } from "../as-written.js";
import { FROM_COMPUTER_META, SETTINGS_THAT_TRAVEL, mergeDayArchive } from "../defaults.js";
import { namedInHold } from "../page-named.js";
import { TAKEN_OUT, UNNAMED, WITH, asksOf, cutFrom, likeOf, plainReason, endsOf } from "../delete-state.js";
import { MADE_OF_KEPT, MADE_OF_ONLY_HERE, ONLY_HERE, hangsOnOnlyHere, madeFrom, onlyHereFor } from "../made-from.js";
import { MADE_BY_A_SETTLE, OUT, allEnded, backIsTold, causeBack, causesOf, causesStanding, firstOf, isBeaten, momentOf, nameInTrail, settlesBack } from "../named.js";
import { undoneApart } from "../tag-words.js";
import { DELETE_KEY, asSaid, keysUnder, rowNamed } from "../delete-keys.js";
import { REDACTED_REFLECTION } from "../../store/reflection-words.js";
import { REDACTED_JOURNAL } from "../../store/night-words.js";
import { STATE } from "../tables.js";
import { PageHistory, sentCopy } from "../page-cut.js";
import type { SentCopy } from "../page-cut.js";
import { mergeActionId } from "../record.js";
import { travelMeta } from "../travel.js";
import type { First, Name } from "../named.js";
import type { Store } from "../../store/index.js";
import type { MemoryStatus, SaidBy } from "../../store/marks.js";
import type { ContradictionRow, MemoryRow, SettleRow, VersionRow } from "../../store/operational.js";
import type { ActionDraft, CalendarDate, ComputerId, Instant, MemoryAsWritten, Payloads, Ref, VersionAsWritten } from "../types.js";

/** A row that was not sent, and why. Ids only, never words. */
export interface LeftBehind {
  readonly id: Ref;
  /**
   * `librarian:<reason>`, `starter`, `card-fact`, `no-git-address`, `on-this-computer`, `names-a-deleted-memory`,
   * `night-undone`, `made-from-what-stays`, `made-from-not-known`, `quotes-what-stays`, `other-side-left`, `quoted-an-erased-memory`, `too-big`, `version-too-big`.
   */
  readonly why: string;
}

export interface RowsRead {
  /** In the order to send them: nothing comes before what it needs. Each has its own `id` and `at`. */
  readonly drafts: readonly ActionDraft[];
  readonly left: readonly LeftBehind[];
  /** What goes of each version of my page, by its print, for the store to keep once they are queued (`page-cut.ts`). */
  readonly pages: ReadonlyMap<string, SentCopy>;
}

/** One entry may be 1 MiB of JSON on the account, envelope and all. Room is left for the envelope. */
export const ENTRY_ROOM_BYTES = 900 * 1024;

/**
 * The store, telling each lived day's date once. Every memory asks it, most
 * share a few hundred days, and each answer is a scan (10,000 memories took 12
 * seconds, nearly all of it here). Good for one read of the rows, or one page of the log, no longer.
 */
export function withDaysKept(store: Store): Store {
  const dates = new Map<number, string | null>();
  const dateOfLivedDay = (day: number): string | null => {
    const had = dates.get(day);
    if (had !== undefined) return had;
    const date = store.dateOfLivedDay(day);
    dates.set(day, date);
    return date;
  };
  return Object.create(store, { dateOfLivedDay: { value: dateOfLivedDay } }) as Store;
}

/** What a settle, and its being taken back, are called in an entry's id: a take-back names the settle it is of (`stores.ts#theirsToTakeBack`). */
/** By its name and never by its place in the trail: that changes each time another answer takes its place. */
const settledId = (pair: Ref, n: Name): string => `settle_${pair}_${String(n.at)}_${n.computer ?? ""}`;
const unsettledId = (pair: Ref, n: Name | "asked"): string => `unsettle_${pair}_${n === "asked" ? n : `${String(n.at)}_${n.computer ?? ""}`}`;

/** What was said of a memory's place in the core. Two stores number theirs alike, so its moment is in it: another word, another row. */
export const coreRowId = (id: Ref, e: { readonly seq: number; readonly at: Instant }): string => `core_${id}_${String(e.seq)}_${e.at.toString(36)}`;

/** `sync_state`, and never sent: what makes an id from words on this computer one nobody can guess the words from. */
const SECRET = "merge.secret";
export function secretOf(store: Store): string {
  const had = store.syncRead((t) => t.get(SECRET));
  if (had !== undefined && had !== null) return had;
  const made = randomBytes(32).toString("hex");
  if (!store.observer) store.syncStep((t) => t.set(SECRET, made));
  return made;
}

const NO_ADDRESS = "no-git-address";
const FROM_UNKNOWN = "made-from-not-known";

/** Was this made, at any remove, from a memory that `isKept` says stays here? It then has that memory's words, in whatever words. */
export function madeOfKept(store: Store, row: MemoryRow, isKept: (id: Ref) => boolean): boolean {
  const seen = new Set<Ref>([row.id]);
  for (const at of seen) {
    for (const x of madeFrom(store, at === row.id ? row : store.row(at))) {
      if (isKept(x)) return true;
      seen.add(x);
    }
  }
  return false;
}

/**
 * WHAT STAYED because of what a night made it from, for the person, where sync is turned on. Null: nothing did.
 * Memories and nights, by their reason.
 */
export function madeHereWords(left: readonly LeftBehind[]): string | null {
  const made = left.filter((l) => l.why === MADE_OF_KEPT).length;
  const unknown = left.filter((l) => l.why === FROM_UNKNOWN).length;
  const things = (n: number): string => (n === 1 ? "1 memory, dream or reflection" : `${String(n)} memories, dreams and reflections`);
  const said = [
    ...(made > 0 ? [`${things(made)} ${made === 1 ? "stays" : "stay"} on this computer, because a night made ${made === 1 ? "it" : "them"} from a memory you keep here.`] : []),
    ...(unknown > 0 ? [`${unknown === 1 ? "1 dream or reflection stays" : `${String(unknown)} dreams and reflections stay`} too, because ${unknown === 1 ? "it doesn't" : "they don't"} say what ${unknown === 1 ? "it was" : "they were"} made from, and it may be a memory you keep here.`] : []),
  ];
  return said.length === 0 ? null : said.join(" ");
}

const NO_LIMIT = 1_000_000_000;

export interface ReadOptions {
  readonly computer: ComputerId;
  /**
   * WHAT STAYS ON THIS COMPUTER because of its folder: why, or null when it may
   * go. Asked when a store sends to its person's other computers. Not for a
   * file the person makes of their whole memory: that is everything they have.
   */
  readonly heldBack?: (id: Ref) => string | null;
  /** With `heldBack`: is this folder kept here? Null: can't be told, which also means don't send. */
  readonly folderFenced?: (folder: string) => boolean | null;
  /** Write down that it stays, and why, for what is done to it from now on. */
  readonly keep?: (id: Ref, why: string) => void;
  /**
   * WHAT THE LIBRARIAN ARCHIVED GOES TOO, marked as out of recall (`archived`).
   * Only for the online memory's rows sent again (`sync-copy.ts`): the entry
   * that first brought it has lost its words by then, and a computer that joins
   * later would keep what is done to it waiting for good.
   */
  readonly outOfRecall?: boolean;
  /** What `markOf` is keyed with, when not this store's own: an uploaded file is read with the key of the store it goes into, so that the same file again says the same. */
  readonly key?: string;
  /** Tests: a smaller entry. */
  readonly roomBytes?: number;
  /**
   * Handed what was read since the last stop, at each one, in order; the answer then has no drafts. Whoever writes each
   * piece down before anybody else may write (`queue.ts`) may let others in between two: each row is read in its own piece.
   */
  readonly take?: (drafts: readonly ActionDraft[]) => void;
}

export function readRows(store: Store, opts: ReadOptions): RowsRead {
  return atOnce(readingRows(store, opts));
}

/**
 * The same, stopping whenever it has run for `STEP_MS`, for a server whose
 * other people wait meanwhile. The store must not change between two steps
 * (only inside its own turn), but with `take`.
 */
export function readingRows(store: Store, opts: ReadOptions): Generator<void, RowsRead> {
  return new Reader(store, opts).read();
}

/** How long one step of a long read or write may hold everyone else up. */
const STEP_MS = 25;
/** True when it is time to stop for the others; the clock then starts again. */
export function stepClock(): () => boolean {
  let from = performance.now();
  return () => {
    if (performance.now() - from < STEP_MS) return false;
    from = performance.now();
    return true;
  };
}
/** Every step, one after the other. */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const s = steps.next();
    if (s.done === true) return s.value;
  }
}

/**
 * ONE MEMORY, card, chapter or handoff as the actions that make it, with its
 * history: several only when that is too long for one entry. Empty: it stays
 * here (its folder's say is asked), or there is nothing to read. Its links to others aren't among them.
 */
export function draftsOf(store: Store, id: Ref, opts: ReadOptions): readonly ActionDraft[] {
  return new Reader(store, { heldBack: (x) => store.heldBack(x), folderFenced: (f) => store.folderFenced(f), ...opts }).readOne(id);
}

/**
 * A row sent again because its first entry was emptied: a new id, and the same row still (`queue.ts#rowOf`, `waitingRows`), so
 * what reads the rows again finds it. Before the number of a part, which is read off the end (`isLaterPart`).
 */
export const renewed = (id: string, fresh: string): string => id.replace(/(_p\d+)?$/, (part) => `.r${fresh}${part}`);

/** A row's id without the part only its own computer can work out (`Reader#keyOf`). */
export const withoutMark = (id: string): string => id.replace(/\.m[0-9a-f]{24}/g, "");

/** When something was last added to a memory that its own number doesn't count: a feeling, a tag, a nudge, a name, what it is about. */
export function addedAt(store: Store, id: Ref): Instant {
  const about = store.syncRead((t) => t.db.get<{ at: number | null }>("SELECT MAX(at) AS at FROM core_events WHERE memory_id = ? AND action = 'about'", id)?.at) ?? 0;
  return Math.max(
    about, ...store.tagsOf(id).map((t) => t.createdAt), ...store.feelingsFor(id).map((f) => f.updated_at), ...store.traitsFor(id).map((t) => t.updated_at),
    ...store.subjectLinksOf(id).map((l) => l.createdAt),
  );
}

/** Does this action bring only more of a long history, the memory itself having gone in the first part? */
export const isLaterPart = (id: string): boolean => /^mrg_cmp_[A-Za-z0-9-]+_(?:save|card)_.*_p\d+$/.test(id);

/** When a row was first written. One from before instants were kept: noon of the day it was learned. */
function bornAt(row: Pick<MemoryRow, "created_at" | "learned_on">): Instant {
  if (row.created_at !== null) return row.created_at;
  const noon = Date.parse(`${row.learned_on.slice(0, 10)}T12:00:00Z`);
  return Number.isFinite(noon) ? noon : 0;
}

class Reader {
  private readonly drafts: ActionDraft[] = [];
  private readonly left: LeftBehind[] = [];
  /** Every memory, card or chapter that goes: what another action may name. */
  private readonly going = new Set<Ref>();
  private denied: ReadonlySet<string> = new Set();
  private held: readonly { readonly id: Ref; readonly title: string; readonly sentences: readonly string[] }[] = [];
  private deletesSeen = "";
  private readonly take: ((drafts: readonly ActionDraft[]) => void) | undefined;
  /** What settles that go weakened, and by how much (`uncut`). */
  private cuts: ReadonlyMap<Ref, readonly number[]> = new Map();
  private readonly store: Store;
  private readonly computer: ComputerId;
  private readonly room: number;
  private readonly heldBack: (id: Ref) => string | null;
  private readonly folderFenced: (folder: string) => boolean | null;
  /** To the person's other computers, not into a file of everything. */
  private readonly toComputers: boolean;
  /** What its folder keeps here. */
  private readonly kept = new Set<Ref>();
  /** Nights and reflections that stay for what they were made from, and why. */
  private readonly pages = new Map<string, SentCopy>();
  private readonly nightsHere = new Map<Ref, string>();
  private readonly keep: (id: Ref, why: string) => void;
  private readonly outOfRecall: boolean;
  private secret: string | undefined;
  private whole = false;
  private readonly timeUp = stepClock();
  private keptSentences: readonly string[] | undefined;

  constructor(store: Store, opts: ReadOptions) {
    this.store = withDaysKept(store);
    this.computer = opts.computer;
    this.room = opts.roomBytes ?? ENTRY_ROOM_BYTES;
    this.heldBack = opts.heldBack ?? ((): null => null);
    this.toComputers = opts.heldBack !== undefined;
    this.secret = opts.key;
    this.outOfRecall = opts.outOfRecall === true;
    this.keep = opts.keep ?? ((): void => undefined);
    this.folderFenced = opts.folderFenced ?? ((): false => false);
    this.take = opts.take;
    this.lookAtDeletes();
  }

  private lookAtDeletes(): void {
    const { store } = this;
    const denied = store.deniedIds();
    const holds = store.holds();
    const now = JSON.stringify([denied, holds.map((h) => [h.id, h.at])]);
    if (now === this.deletesSeen) return;
    this.deletesSeen = now;
    this.denied = new Set(denied);
    this.held = holds.map((h) => {
      const doc = store.heldProse(h.id);
      return { id: h.id, title: plain(doc?.title ?? ""), sentences: sentencesOf(doc?.body ?? "").map(plain).filter((s) => s.length >= 20) };
    });
  }

  /** Let the others in. What they deleted meanwhile is not read out after. */
  private *stop(): Generator<void> {
    this.hand();
    yield;
    if (this.take !== undefined) this.lookAtDeletes();
  }
  private hand(): void {
    if (this.take !== undefined && this.drafts.length > 0) this.take(this.drafts.splice(0));
  }

  *read(): Generator<void, RowsRead> {
    this.whole = true;
    this.deletes();
    const found: { readonly id: Ref; readonly at: Instant }[] = [];
    yield* this.each(this.store.list(), (id) => {
      const row = this.readable(id);
      if (row !== null) found.push({ id, at: bornAt(row) });
    });
    // By id, and each read again when its turn comes: it may have changed meanwhile, or gone.
    const rows = found.sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1)).map((r) => r.id);
    const page = findPageRow(this.store);
    const eachRow = (ids: readonly Ref[], f: (row: MemoryRow) => void): Generator<void> =>
      this.each(ids, (id) => {
        const row = this.readable(id);
        if (row !== null) f(row);
      });
    yield* eachRow(rows, (row) => {
      if (row.id === page || this.roleOf(row) === "entity") return;
      const why = this.mayGo(row);
      if (why === null) return;
      this.kept.add(row.id);
      this.stays(row.id, why);
    });
    this.nightsOfKept();
    if (this.kept.size > 0) {
      yield* eachRow(rows, (row) => {
        if (row.id === page || this.kept.has(row.id) || !this.madeOfKept(row)) return;
        this.keepWhatWasMade(row.id);
      });
    }
    this.cuts = this.cutsOfSettles();
    const sent: Ref[] = [];
    for (const cards of [true, false]) {
      yield* eachRow(rows, (row) => {
        if (row.id !== page && (this.roleOf(row) === "entity") === cards && this.one(row)) sent.push(row.id);
      });
    }
    yield* eachRow(sent, (row) => {
      this.whatBecameOf(row);
      this.broughtBack(row);
    });
    yield* eachRow(sent, (row) => this.marks(row));
    yield* this.pairs();
    if (page !== null && this.readable(page) !== null) this.page(page);
    yield* this.stop();
    yield* this.nights();
    yield* this.stop();
    yield* this.settings();
    this.hand();
    return { drafts: this.drafts, left: this.left, pages: this.pages };
  }

  private *each<T>(all: Iterable<T>, f: (x: T) => void): Generator<void> {
    for (const x of all) {
      f(x);
      if (this.timeUp()) yield* this.stop();
    }
  }

  readOne(id: Ref): readonly ActionDraft[] {
    const row = this.readable(id);
    if (row !== null && id !== findPageRow(this.store) && this.mayGo(row) === null) {
      this.cuts = new Map([[id, this.cutsOn(id)]]);
      this.one(row);
    }
    return this.drafts;
  }

  /** What settles and proposals over this memory have cut from it here, where the other side goes too (`uncut`). */
  private cutsOn(id: Ref): readonly number[] {
    return (this.store.contradictionsOf([id]).get(id) ?? []).flatMap((c) => {
      const other = c.a === id ? c.b : c.a;
      const row = this.store.row(other);
      if (!this.isGone(other) && (row === undefined || this.mayGo(row) !== null)) return [];
      const stands = this.store.contradictionSettles({ pairId: c.id }).filter((x) => x.action === "settle" && x.undone === 0 && x.how !== null);
      return this.cutBy(c, stands, !this.isGone(other)).flatMap((f) => (f.id === id ? [f.factor] : []));
    });
  }

  /** Null, or why its folder keeps it here. A handoff kept for want of a git address: its folder may have one by now (`handoff`). */
  private mayGo(row: MemoryRow): string | null {
    if (this.roleOf(row) === "entity") return null;
    const why = this.heldBack(row.id) ?? (!this.whole && this.toComputers && this.madeOfKept(row) && this.store.syncRead((t) => t.travelled(row.id)) !== true ? MADE_OF_KEPT : null);
    return why === NO_ADDRESS && this.roleOf(row) === HANDOFF_ROLE ? null : why;
  }

  private readable(id: Ref): MemoryRow | null {
    const row = this.store.row(id);
    return row === undefined || this.denied.has(id) || row.body === "" ? null : row;
  }
  private put(what: string, at: Instant, draft: ActionDraft): void {
    this.drafts.push({ ...draft, id: mergeActionId(this.computer, what.replace(/[^A-Za-z0-9_.:-]/g, "-")), at } as ActionDraft);
  }
  /**
   * For something with no id of its own. An id outlives an erase, so it is never
   * a plain hash of words, or of a path: those can be guessed and tried. The same
   * words give the same id here, and only here.
   */
  private markOf(...words: readonly string[]): string {
    this.secret ??= secretOf(this.store);
    return createHmac("sha256", this.secret).update(JSON.stringify(words)).digest("hex").slice(0, 24);
  }
  private stays(id: Ref, why: string): void {
    this.left.push({ id, why });
  }

  // ── deletes ───────────────────────────────────────────────────────────────

  /** Of what its folder keeps here as well: a delete is an id and a moment, no word, and may be of something that went before. */
  private deletes(): void {
    const gone = new Map<string, Instant>();
    for (const r of this.store.removalRecord()) if (["dark", "chased", "complete"].includes(r.stage) && !gone.has(r.memory_id)) gone.set(r.memory_id, r.at);
    // Erased and brought back (an undo taken in time elsewhere) is not erased.
    for (const [id, at] of gone) {
      if (!this.store.isErased(id)) continue;
      const ends = endsOf(this.store, id);
      // And which rows it took the words from, for a computer where nothing ties them to it (`delete.named.`).
      const rows = asSaid(this.store.syncRead((t) => t.get(`${DELETE_KEY.NAMED}${id}`))?.split(" ") ?? []);
      if (ends === null) this.put(`erase_${id}`, at, { kind: "erase", payload: { id, heldAt: null, ...rows } });
      else for (const heldAt of ends) this.put(`erase_${id}_${String(heldAt)}`, at, { kind: "erase", payload: { id, heldAt, ...rows } });
    }
    // Taken back: who heard of the delete has to hear of that too, or erases it when its day is over.
    for (const id of new Set(this.store.removalRecord().map((r) => r.memory_id))) {
      if (this.store.isErased(id)) continue;
      const back = this.store.removalRecord(id).filter((r) => r.stage === "released").at(-1)?.at ?? 0;
      for (const heldAt of asksOf(this.store, id).undone) this.put(`release_${id}_${String(heldAt)}`, back, { kind: "release", payload: { id, heldAt } });
    }
    // One deleted, undone and deleted again is a new delete: its own moment is in the id, and an undo is matched by it.
    // Every delete that stands, not the last alone, and with which memory it went: one it went with comes after that one.
    const holds: { id: Ref; at: Instant; main: Ref | null; unnamed: boolean }[] = [];
    for (const h of this.store.holds()) {
      // Hidden here only for its likeness to a deleted one: nobody else's.
      if (likeOf(this.store, h.id) !== null) continue;
      const why = new Map(this.store.removalRecord(h.id).filter((r) => r.stage === "held").map((r) => [r.at, plainReason(r.reason ?? "")]));
      const { standing } = asksOf(this.store, h.id);
      for (const at of standing.length === 0 ? [h.at] : standing) {
        const w = why.get(at) ?? "";
        holds.push({ id: h.id, at, main: w.startsWith(WITH) ? w.slice(WITH.length) : null, unnamed: w === UNNAMED });
      }
    }
    for (const h of [...holds.filter((x) => x.main === null), ...holds.filter((x) => x.main !== null)]) {
      this.put(`hold_${h.id}_${String(h.at)}`, h.at, { kind: "hold", payload: { id: h.id, heldAt: h.at, with: h.main, unnamed: h.unnamed, ...namedInHold(this.store, h.id) } });
    }
  }

  /** Does this text say something that a memory on its 24 hours said? */
  private tellsOfHeld(...text: readonly (string | null | undefined)[]): boolean {
    if (this.held.length === 0) return false;
    const t = plain(text.filter((x) => typeof x === "string").join("\n"));
    return this.held.some((h) => t.includes(h.id.toLowerCase()) || (h.title.length >= 8 && t.includes(h.title)) || h.sentences.some((s) => t.includes(s)));
  }

  // ── memories, chapters, cards, handoffs ───────────────────────────────────

  private roleOf(row: MemoryRow): unknown {
    return row.type === "schema" ? bagOf(row.meta)["role"] : null;
  }

  private againOf: ((id: Ref) => { again?: readonly Ref[] }) | null = null;
  private again(id: Ref): { again?: readonly Ref[] } {
    this.againOf ??= this.store.syncRead((t) => saidAgainIn(this.store, t)) ?? (() => ({}));
    return this.againOf(id);
  }

  /** One row into its action. False: it stays. */
  private one(row: MemoryRow): boolean {
    if (this.kept.has(row.id)) return false;
    const why = this.reasonToStay(row);
    if (why !== null) {
      this.stays(row.id, why);
      return false;
    }
    if (row.body === REDACTED_REFLECTION && this.emptiedForNothing().has(row.id) && this.store.othersHave(row)) {
      this.stays(row.id, "emptied-by-an-undone-delete");
      return false;
    }
    const written = asWritten(this.store, row.id);
    const as = strengthAsWritten(this.store, row.id);
    if (written === null || as === null) return false;
    const strength = { ...as, fade: this.uncut(row.id, as.fade) };
    const cut = this.cutOf(row.id);
    const memory: MemoryAsWritten = cut === null ? { ...written, body: this.sayable(row.id, written.body) } : unprinted({ ...written, body: this.sayable(row.id, written.body) });
    // What other computers call it: once the entry that first said so has lost its words, only this one tells a later computer,
    // and what is done to it under one of those names would wait there for good.
    const names = (this.store.syncRead((t) => t.otherNames(row.id)) ?? []).filter((n) => !this.denied.has(n));
    const archived = this.byLibrarian(row) ? { reason: row.archived_reason ?? "archived", at: this.archivedAt(row) } : null;
    const now = `${this.keyOf(row, written, names)}${archived === null ? "" : `.a${archived.at.toString(36)}`}`;
    const role = this.roleOf(row);
    if (role === HANDOFF_ROLE) return this.handoff(row, memory, now);
    const changed = this.store.syncRead((t) => changedAsWritten(this.store, t, row.id));
    const parts = this.inParts(row.id, { memory, strength, changed });
    if (parts === null) {
      this.stays(row.id, "too-big");
      return false;
    }
    parts.forEach((earlier, i) => {
      const what = `${now}${i === 0 ? "" : `_p${String(i + 1)}`}`;
      const carried = { ...(earlier.length > 0 ? { earlier } : {}), strength, ...(changed === null || changed.fields.length === 0 ? {} : { changed }), ...(names.length > 0 ? { names } : {}), ...(archived === null ? {} : { archived }) };
      if (role === "entity") {
        // As it is written out, not as it stands here: a name only a memory kept here says is off it (`withoutKeptNames`).
        const meta = memory.meta;
        const payload = { memory, name: typeof meta["name"] === "string" ? meta["name"] : "", aliases: textsOf(meta["aliases"]), ...carried };
        this.put(`card_${what}`, bornAt(row), { kind: "card.save", payload });
      } else {
        this.put(`save_${what}`, bornAt(row), { kind: "save", payload: { memory, ...(memory.type === "memory" ? this.again(row.id) : {}), ...(memory.about === null ? {} : this.store.syncRead((t) => aboutTold(t, row))), ...carried } });
      }
    });
    this.going.add(row.id);
    return true;
  }

  /**
   * WHAT MAKES ITS ENTRY'S ID: the row, and everything the entry says of it. Read again, a memory has the same id while
   * nothing about it changed, and another as soon as anything did, its number or not: a feeling, a tag, what it is
   * about, another name, or a third wording of it in two stores that began as copies of one. What a store works out by
   * itself (strength, confidence, the folder's address) is no change. The last part is keyed (`markOf`); the rest says
   * the same on every computer, for `queue.ts#theirsStill`.
   */
  private keyOf(row: MemoryRow, written: MemoryAsWritten, names: readonly Ref[]): string {
    const { salience: _s, confidence: _c, project: _p, tags, feelings, traits, subjects, ...words } = written;
    const sorted = (l: readonly unknown[]): string[] => l.map((x) => JSON.stringify(x)).sort();
    // The same said again of whose it is, later: it reads the same, and may be what stands over another computer's.
    const marks = row.about === null ? undefined : this.store.syncRead((t) => aboutTold(t, row))?.marks;
    const marked = marks === undefined ? [] : [[...marks.heads.map((w) => w.name), ...marks.gone]];
    const mark = this.markOf(JSON.stringify(words), ...[tags, feelings, traits, subjects, names, ...marked].map((l) => JSON.stringify(sorted(l))));
    // Deleted and taken back: another entry than the one before, or a computer that erased it has seen that and never has it again.
    const undone = Math.max(0, ...asksOf(this.store, row.id).undone);
    return `${row.id}${row.revision > 0 ? `.${String(row.revision)}-${this.changedAt(row)}` : ""}${row.type === "episode" ? `.${String(row.body.length)}` : ""}${names.length > 0 ? `.n${String(names.length)}` : ""}.m${mark}${undone > 0 ? `_u${String(undone)}` : ""}`;
  }

  /** When its words were last changed, short. */
  private changedAt(row: MemoryRow): string {
    return Math.max(0, ...this.store.versions(row.id).map((v) => v.archived_at)).toString(36);
  }

  private reasonToStay(row: MemoryRow): string | null {
    const here = this.store.syncRead((t) => t.whyHere(row.id)) ?? null;
    const role = this.roleOf(row);
    if (role === "entity") {
      // Made by a night from tags, and every computer's nights make their own from the tags that travel. This one may be
      // of tags only memories kept here carry, and its title is the tag.
      if (this.toComputers && row.subject_kind === "topic") return "topic";
      if (this.toComputers && this.onlyKeptFolders(row.id)) return "named-by-what-stays";
      // Named after the home folder before such a card was called "Home": that is the person's account here.
      if (this.toComputers && this.store.foldersOfProject(row.id).some((f) => isHome(f) && basename(f).toLowerCase() === (row.title ?? "").trim().toLowerCase())) return HOME_NAME;
      if (this.toComputers && this.onlyKeptName(row.id, here !== null)) return "named-by-what-stays";
    } else if (here !== null && !(here === NO_ADDRESS && role === HANDOFF_ROLE)) return here;
    // A starter as it was planted. One whose words somebody changed is theirs, and goes.
    if (staysAsPlanted(this.store, row)) return "starter";
    // Each computer's nights write its own people's cards, from memories that do travel.
    if (isCardFact(row)) return "card-fact";
    if (earlierHandoffOf(row) !== null) return null;
    if (row.archived === 1 && mergeDayArchive(row.archived_reason) !== "travels" && !(this.outOfRecall && this.byLibrarian(row))) return `librarian:${row.archived_reason ?? "unknown"}`;
    return null;
  }

  /** Archived by the librarian or a night: not by a person or a session, and not as a delete. A handoff has no such mark. */
  private byLibrarian(row: MemoryRow): boolean {
    return row.archived === 1 && mergeDayArchive(row.archived_reason) === "stays" && this.roleOf(row) !== HANDOFF_ROLE;
  }
  private archivedAt(row: MemoryRow): Instant {
    return this.store.versions(row.id).find((v) => v.successor_id !== null)?.archived_at ?? row.updated_at ?? bornAt(row);
  }

  /**
   * WHAT A NIGHT MADE FROM A MEMORY THAT STAYS, STAYS: a merge, a gist or a fold has its words, in whatever words. One
   * kept source keeps the whole. So does what was made from that in turn, and a belief's new wording that took a kept
   * memory's. Written down (`keep`), so that what is done to it later doesn't send it either.
   */
  private madeOfKept(row: MemoryRow): boolean {
    return this.madeOfFolders(row) || hangsOnOnlyHere(this.store, row);
  }
  /** One that is only here since its undo counts by its folder alone: what hangs on it is asked by a rule of its own. */
  private madeOfFolders(row: MemoryRow): boolean {
    return madeOfKept(this.store, row, (x) => {
      if (!this.isKept(x)) return false;
      const from = onlyHereFor(this.heldBack(x)) ? this.store.row(x) : undefined;
      return from === undefined || this.folderFenced(folderOf(from)) === true;
    });
  }
  private keepWhatWasMade(id: Ref): void {
    // It went before, or came from another computer: what becomes of it has to follow, so it goes on as it was.
    const row = this.store.row(id);
    const why = row !== undefined && !this.madeOfFolders(row) && hangsOnOnlyHere(this.store, row) ? MADE_OF_ONLY_HERE : MADE_OF_KEPT;
    if (typeof bagOf(row?.meta ?? "{}")[FROM_COMPUTER_META] === "string" || this.store.syncRead((t) => t.travelled(id)) === true) return;
    this.kept.add(id);
    this.stays(id, why);
    this.keep(id, why);
  }

  /**
   * A NIGHT'S DREAM AND REFLECTION stay when any memory they used stays, or when there are memories that stay and the
   * night doesn't say which it used. Before the rows are read: a reflection's entry is a memory with its words.
   */
  private nightsOfKept(): void {
    if (this.kept.size === 0) return;
    const { store } = this;
    const of = (id: Ref, used: readonly (Ref | null)[], parent: Ref | null): void => {
      const known = used.filter((x): x is Ref => x !== null);
      const row = (x: Ref): MemoryRow | undefined => store.row(x);
      const from = known.some((x) => this.isKept(x) || ((r) => r !== undefined && this.madeOfKept(r))(row(x))) || (parent !== null && this.nightsHere.get(parent) === MADE_OF_KEPT);
      if (from) this.nightsHere.set(id, MADE_OF_KEPT);
      else if (known.length === 0) this.nightsHere.set(id, FROM_UNKNOWN);
    };
    for (const d of store.dreams({ limit: NO_LIMIT })) if (d.journal !== null) of(d.id, [...idsIn(d.shown), ...handedAtNight(store, nightDays(d.date)), ...store.dreamChanges(d.id).flatMap((c) => [c.ref, c.ref2])], null);
    for (const r of store.reflections({ limit: NO_LIMIT })) {
      if (r.entry === null && r.share === null) continue;
      of(r.id, [...idsIn(r.shown), ...handedAtNight(store, nightDays(r.date)), ...idsIn(r.cites), ...idsIn(r.share_cites)], r.dream_id);
      if (r.entry_id !== null && this.nightsHere.has(r.id) && !this.kept.has(r.entry_id)) this.keepWhatWasMade(r.entry_id);
    }
  }

  /** Does this text have a sentence of a memory its folder keeps here? */
  private quotesKept(...text: readonly (string | null)[]): boolean {
    if (this.kept.size === 0) return false;
    this.keptSentences ??= [...this.kept].flatMap((id) => sentencesOf(this.store.row(id)?.body ?? "").map(plain).filter((s) => s.length >= 20));
    const t = plain(text.filter((x) => x !== null).join("\n"));
    return this.keptSentences.some((s) => t.includes(s));
  }

  /** A person or project that only memories staying here name: the card would say a name from them. */
  private onlyKeptName(card: Ref, unnamed: boolean): boolean {
    const by = this.store.memoriesNaming(card, { archived: true });
    return by.length === 0 ? unnamed : by.every((id) => this.isKept(id));
  }

  /** Reading one thing alone, nothing has been gone through: the store is asked. */
  private isKept(id: Ref): boolean {
    return this.kept.has(id) || (!this.whole && this.heldBack(id) !== null);
  }

  /** A project nothing names, known only from folders kept here. */
  private onlyKeptFolders(card: Ref): boolean {
    const folders = this.store.foldersOfProject(card);
    return folders.length > 0 && folders.every((f) => this.folderFenced(f) !== false) && this.store.memoriesNaming(card, { archived: true }).every((id) => this.isKept(id));
  }

  /** Of this pair of tags, is one carried by memories kept here and by nothing that goes? A pair that can't be read is taken to be. */
  private onlyKeptTags(pair: readonly string[]): boolean {
    if (this.kept.size === 0) return false;
    return pair.length !== 2 || pair.some((tag) => {
      const by = this.store.memoriesTagged(tag, { archived: true });
      return by.some((id) => this.kept.has(id)) && !by.some((id) => this.going.has(id));
    });
  }

  /** Its earlier wordings that said a memory erased since (`quoted.ts`): never sent again. */
  private cutOf(id: Ref): ReturnType<typeof cutFrom> {
    return this.store.syncRead((t) => cutFrom(t, id)) ?? null;
  }

  /** A row's words without the sentences a delete's 24 hours hide. */
  private sayable(id: Ref, body: string): string {
    if (this.denied.size === 0) return body;
    const kept = shownBody(this.store, id, body);
    return kept.trim() === "" ? body : kept;
  }

  /**
   * ITS EARLIER WORDS in as many parts as its entries need: nothing is trimmed.
   * The newest part first, each part oldest first: the first says when the words
   * that stand were written. Null: the memory itself is too big for one entry.
   * What a replacement kept is the `supersede`'s to make.
   */
  private inParts(id: Ref, whole: { readonly memory: MemoryAsWritten; readonly strength: unknown; readonly changed: unknown }): VersionAsWritten[][] | null {
    const size = (x: unknown): number => Buffer.byteLength(JSON.stringify(x), "utf8");
    const room = this.room - size(whole);
    if (room < 0) return null;
    const parts: VersionAsWritten[][] = [[]];
    let used = 0;
    const cut = this.cutOf(id);
    const said = whole.memory.meta["role"] === "entity" ? saidOfCard(this.store, id) : undefined;
    for (const v of this.store.versions(id).filter((x) => x.successor_id === null && x.body !== "").sort((x, y) => y.seq - x.seq)) {
      if (cut?.versions.has(v.seq) === true) {
        this.stays(id, QUOTED_ERASED);
        continue;
      }
      if (this.tellsOfHeld(v.title, v.body)) {
        this.stays(id, "names-a-deleted-memory");
        continue;
      }
      const as = versionAsWritten(v);
      const written = said === undefined ? as : withoutKeptNames(this.store, id, as, said);
      const n = size(written) + 1;
      if (n > room) {
        this.stays(id, "version-too-big");
        continue;
      }
      if (used + n > room) {
        parts.push([]);
        used = 0;
      }
      (parts.at(-1) as VersionAsWritten[]).unshift(written);
      used += n;
    }
    return parts;
  }

  private dayIn(at: Instant): CalendarDate {
    return localDate(at, this.store.zone());
  }

  private handoff(row: MemoryRow, written: MemoryAsWritten, now: string): boolean {
    const meta = bagOf(row.meta);
    const scope = typeof meta["scope"] === "string" ? meta["scope"] : row.origin_scope;
    const project = scope === null ? null : (this.store.syncRead((t) => t.addressOf(scope)) ?? null);
    if (project === null) {
      this.stays(row.id, NO_ADDRESS);
      return false;
    }
    // Its earlier words go with the handoff they are of.
    const of = earlierHandoffOf(row);
    if (of !== null && (this.store.row(of)?.body ?? "") !== "") return false;
    const session = typeof meta[HANDOFF_META_SESSION] === "string" ? meta[HANDOFF_META_SESSION] : null;
    // A handoff's title is its folder's path.
    const elsewhere = (m: MemoryAsWritten): MemoryAsWritten => ({ ...m, title: `Handoff — ${project}`, project });
    const memory = elsewhere(written);
    const at = handoffAuthorship(this.store, row.id)?.at ?? bornAt(row);
    // Each earlier version as the handoff it was, oldest first, then the next written over it: as it was lived.
    const was = this.store
      .earlierHandoffs(row.id)
      .flatMap((e) => {
        const m = this.denied.has(e.id) || this.cutOf(e.id)?.whole === true ? null : asWritten(this.store, e.id);
        return m === null || this.tellsOfHeld(m.body) ? [] : [{ m: elsewhere(m), at: Math.min(handoffAuthorship(this.store, e.id)?.at ?? bornAt(this.store.row(e.id) as MemoryRow), at) }];
      })
      .sort((x, y) => x.at - y.at || (x.m.id < y.m.id ? -1 : 1));
    const key = `${now}.${at.toString(36)}`;
    const all = [...was.map((w) => ({ body: w.m.body, at: w.at, key: `${now}_${w.m.id}` })), { body: memory.body, at, key }];
    all.forEach((step, i) => {
      const over = i === 0 ? null : (was[i - 1] as { m: MemoryAsWritten }).m;
      const rewrite = over === null ? null : { saw: hashText(over.body), earlier: over };
      this.put(`handoff_${step.key}`, step.at, { kind: "handoff.write", payload: { memory: { ...memory, body: step.body }, project, session, rewrite } });
    });
    if (row.archived === 1) this.put(`retire_${row.id}`, row.updated_at ?? at, { kind: "handoff.retire", payload: { id: row.id, project, reason: row.archived_reason ?? "handoff-cleared" } });
    this.going.add(row.id);
    return true;
  }

  /** Erased: what was settled over the other still is. One on a delete isn't: all that hangs on it is owed until it is back or erased (`delete-state.ts#leftOut`). */
  private isGone(id: Ref): boolean {
    return this.store.isErased(id);
  }
  /** On a delete the others hear of. What is hidden here for its likeness to a deleted one, or kept here, isn't named to anybody. */
  private onDelete(id: Ref): boolean {
    return this.denied.has(id) && !this.isGone(id) && likeOf(this.store, id) === null && this.store.syncRead((t) => t.staysHere(id)) !== true;
  }
  private named(n: Name): First {
    return this.store.syncRead((t) => firstOf(t, n)) ?? n;
  }

  private overs: ReadonlySet<Ref> | null = null;
  private settledOver(): ReadonlySet<Ref> {
    return (this.overs ??= new Set(this.store.contradictions({ limit: NO_LIMIT }).flatMap((c) => (c.state === "settled" && c.how !== null && c.over !== null && [c.a, c.b].some((x) => this.going.has(x)) && [c.a, c.b].every((x) => this.going.has(x) || this.isGone(x)) ? [c.over] : []))));
  }

  /** It gave way to another, or somebody took it out of recall. */
  private whatBecameOf(row: MemoryRow): void {
    // One the librarian archived says so itself, and only to a store that never had it.
    if (row.archived !== 1 || this.roleOf(row) === HANDOFF_ROLE || this.byLibrarian(row)) return;
    const reason = row.archived_reason ?? "archived";
    // A settle took it out, and goes: that takes it out there too, and back in if it is ever undone. Told apart from it, it couldn't.
    if (reason === CORRECTED_REASON && this.settledOver().has(row.id)) return;
    const causes = this.store.syncRead((t) => causesStanding(this.store, t, row.id)) ?? [];
    for (const c of causes.length > 0 ? causes : [{ ...this.goneSince(row), by: row.superseded_by, why: reason }]) {
      const by = this.goesOn(row.id, c.by);
      const id = `${row.id}_${by ?? ""}_${String(c.at)}_${c.computer ?? ""}`;
      if (by !== null) this.put(`supersede_${id}`, c.at, { kind: "supersede", payload: { old: row.id, by, saw: row.content_hash, reason: c.why, first: this.named(c) } });
      else this.put(`archive_${id}`, c.at, { kind: "archive", payload: { id: row.id, reason: c.why, first: this.named(c) } });
    }
  }

  /** When it went, and by whom. For a correction whose newer memory stays here, the settle's own name: an undo of it says that. */
  private goneSince(row: MemoryRow): Name {
    const s = row.archived_reason !== CORRECTED_REASON ? undefined : (this.store.contradictionsOf([row.id]).get(row.id) ?? [])
      .flatMap((c) => (c.over === row.id && c.how === CORRECTED_REASON ? this.store.contradictionSettles({ pairId: c.id }).filter((x) => x.action === "settle" && x.undone === 0) : []))[0];
    return s === undefined ? { at: this.archivedAt(row), computer: null } : nameInTrail(s);
  }

  /** The next in the chain that goes. One the librarian took out goes only where everything does (`outOfRecall`), and says itself
   * what it gave way to: skipped there, this would name another than the entry somebody made of it, and read as two answers. */
  private goesOn(from: Ref, by: Ref | null): Ref | null {
    for (const seen = new Set([from]); by !== null && !this.going.has(by); ) {
      // On a delete or erased: no other took its place for that.
      if (seen.has(by) || this.denied.has(by)) return null;
      seen.add(by);
      by = this.store.row(by)?.superseded_by ?? null;
    }
    return by === from ? null : by;
  }

  /** In recall, and the others have it out: somebody took that back while sync was off. */
  private broughtBack(row: MemoryRow): void {
    this.wasOut ??= new Set(this.store.syncRead((t) => t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key >= 'stand.out.' AND key < 'stand.out/'").map((r) => r.key.slice(OUT.length))) ?? []);
    if (!this.wasOut.has(row.id)) return;
    // Still out of recall for another reason: only what is noted as taken back.
    for (const c of this.store.syncRead((t) => causesOf(t, row.id).filter((x) => !backIsTold(t, row.id, x) && (row.archived !== 1 || causeBack(t, row.id, x)))) ?? []) {
      this.put(`restore_${row.id}_${String(c.at)}_${c.computer ?? ""}`, row.updated_at ?? c.at, { kind: "supersede.undo", payload: { old: row.id, by: c.by, reason: c.why, of: { at: c.at, computer: c.computer } } });
    }
  }
  private wasOut: ReadonlySet<Ref> | null = null;

  private marks(row: MemoryRow): void {
    const { store } = this;
    const id = row.id;
    for (const w of store.prospectiveFor(id)) {
      if (w.state !== "fired" && w.state !== "suppressed" && w.state !== "expired") continue;
      const at = w.updated_at ?? w.created_at ?? bornAt(row);
      this.put(`told_${id}_${w.window_key}_${w.state}`, at, { kind: "remind.told", payload: { id, window: w.window_key, on: this.dayIn(at), state: w.state } });
    }
    if (row.type !== "schema") return;
    for (const s of store.supportOf(id)) {
      if (!this.going.has(s.memoryId) || (s.stance !== "support" && s.stance !== "contrary")) continue;
      this.put(`support_${id}_${s.memoryId}_${s.stance}`, s.createdAt, { kind: "support", payload: { belief: id, memory: s.memoryId, stance: s.stance, route: s.route, filed: true } });
    }
  }

  // ── two memories and what is between them ─────────────────────────────────

  private *pairs(): Generator<void> {
    const { store } = this;
    for (const [id, links] of store.sameLinksOf([...this.going])) {
      for (const l of links) {
        // Read both ways round; told once, from its later side.
        if (!this.going.has(l.other) || !this.isLater(id, l.other)) continue;
        this.put(`same_${id}_${l.other}`, bornAt(store.row(id) as MemoryRow), { kind: "same", payload: { later: id, earlier: l.other, via: l.via } });
      }
    }
    const settles = store.contradictionSettles({ limit: NO_LIMIT });
    yield* this.stop();
    for (const c of store.contradictions({ limit: NO_LIMIT }).reverse()) {
      if (this.timeUp()) yield* this.stop();
      const withdrawn = c.state === "withdrawn";
      // One that is erased takes nothing with it: what was settled over the other still is, and what was taken back still was.
      const [a, b] = [this.going.has(c.a), this.going.has(c.b)];
      const both = a && b;
      const other = a ? c.b : c.a;
      // One on a delete: this one gave way to it all the same, and is told so, by ids alone, as where it is erased. What had given
      // way to the one on a delete waits for its undo, or its erase.
      const held = !both && (a || b) && this.onDelete(other);
      // Erased everywhere but here, where its delete was taken back too late: for the others it is an erased one. What frees this one
      // is told by ids alone; that it gave way is told as an archive (`whatBecameOf`).
      const onlyHere = !both && (a || b) && this.store.syncRead((t) => t.whyHere(other)) === ONLY_HERE;
      if (!both && !held && !onlyHere && !((a || b) && this.isGone(other))) {
        if (!withdrawn) this.stays(c.id, "other-side-left");
        continue;
      }
      // Ids only then, and it waits for the one that is left.
      const alone = both ? {} : { needs: [a ? c.a : c.b], words: [] };
      const trail = settles.filter((x) => x.pair_id === c.id).sort((x, y) => x.seq - y.seq);
      if (both && !withdrawn) this.put(`flag_${c.id}`, c.created_at, { kind: "flag", payload: { pair: c.id, a: c.a, b: c.b, source: c.source } });
      // Every one of them by its name: the store that had it from an earlier merge hears which was taken back, and which another has beaten.
      // What stands is kept back: what it has beaten would stand there without it.
      const keptBack = held && trail.some((s) => s.action === "settle" && s.undone === 0 && (s.over === null || s.over === other));
      for (const s of trail) {
        if (s.action !== "settle" || s.how === null) continue;
        const name = nameInTrail(s);
        if (s.undone === 1 && !isBeaten(s.detail)) {
          const by = trail.find((x) => x.seq > s.seq && x.action === "undo");
          this.put(unsettledId(pairId(c.a, c.b), name), by?.at ?? c.updated_at, { kind: "settle.undo", ...alone, payload: { pair: c.id, a: c.a, b: c.b, actor: by?.actor ?? "session", why: null, of: name } });
          continue;
        }
        if (keptBack || (held && (s.over === null || s.over === other)) || (onlyHere && s.over !== null && s.over !== other)) {
          this.stays(c.id, "other-side-left");
          continue;
        }
        this.put(settledId(pairId(c.a, c.b), name), s.at, {
          kind: "settle", ...alone,
          payload: { pair: c.id, a: c.a, b: c.b, how: s.how, holds: s.holds, over: s.over, actor: s.actor, why: !both || this.tellsOfHeld(s.why) ? null : s.why, archived: s.how === CORRECTED_REASON, first: this.named(name) },
        });
      }
      // A pair that a settle made was no question, and its settle's undo says all there is to say.
      if (withdrawn && both && !MADE_BY_A_SETTLE.has(c.source)) {
        const last = trail.filter((x) => x.action === "withdraw" || x.action === "undo").at(-1);
        const why = last?.why ?? null;
        this.put(unsettledId(c.id, "asked"), last?.at ?? c.updated_at, { kind: "settle.undo", payload: { pair: c.id, a: c.a, b: c.b, actor: last?.actor ?? "session", why: this.tellsOfHeld(why) ? null : why, withdrawn: true } });
      }
    }
    // The other one is erased, and the pair with it: that it was taken back is all that is left to say.
    for (const { x, y, names } of store.syncRead((t) => settlesBack(t)) ?? []) {
      const [id, other] = this.going.has(x) ? [x, y] : [y, x];
      if (!this.going.has(id) || !this.isGone(other) || store.contradictionBetween(x, y) !== undefined) continue;
      for (const of of names) this.put(unsettledId(pairId(x, y), of), of.at, { kind: "settle.undo", needs: [id], words: [], payload: { pair: pairId(x, y), a: id, b: other, actor: "session", why: null, of } });
    }
    // What somebody had answered about the two by then: where another answer stood, theirs is the one. What a night had is this store's own.
    for (const { x, y, was } of store.syncRead((t) => allEnded(t)) ?? []) {
      const [id, other] = this.going.has(x) ? [x, y] : [y, x];
      if (!this.going.has(id) || !this.isGone(other) || store.contradictionBetween(x, y) !== undefined) continue;
      for (const s of was) {
        if (!s.stands || (s.actor !== "owner" && s.actor !== "session")) continue;
        this.put(settledId(pairId(x, y), s), s.at, { kind: "settle", needs: [id], words: [], payload: { pair: pairId(x, y), a: id, b: other, how: s.how, holds: s.holds, over: s.over, actor: s.actor, why: null, archived: s.how === CORRECTED_REASON, first: this.named(s) } });
      }
    }
    for (const e of store.coreEvents({ limit: NO_LIMIT }).reverse()) {
      // The owner's own word on what is core. The rest of that history is this store's nights'.
      if (e.actor !== "owner" || !this.going.has(e.memory_id) || (e.action !== "promoted" && e.action !== "demoted" && e.action !== "reaffirmed")) continue;
      this.put(coreRowId(e.memory_id, e), this.noLater(e.at), { kind: "mark.core", payload: { id: e.memory_id, action: e.action, reason: e.reason, actor: "owner" } });
    }
  }

  /**
   * WEAKENED ONCE, NOT TWICE (2027-01-01). A settle that is sent weakens the older memory where it arrives, by that store's
   * own arithmetic, and undoes that there if it is taken back. So its memory goes as strong as it was without it. Where the
   * other side stays here no settle is sent, and the cut goes with the memory. One only proposed is this store's own cut
   * until somebody answers, and never told; the question is.
   */
  private uncut(id: Ref, fade: number): number {
    return (this.cuts.get(id) ?? []).reduce((f, factor) => unfade(f, factor), fade);
  }
  /** What the settles of one pair that stand have cut; or, only proposed, this store's own cut until somebody answers: never told. The question is. */
  private cutBy(c: ContradictionRow, stands: readonly SettleRow[], both: boolean): { readonly id: Ref; readonly factor: number }[] {
    const proposed = both && c.state === "unsettled" ? provisionalOf(this.store, c)?.fade ?? null : null;
    return [proposed, ...stands.map((s) => settleDetail(s.detail).fade)].filter((f) => f !== null);
  }
  /** Worked out before the memories are read: what was settled by then, between two that go, or one that goes and one that is erased (`pairs`). */
  private cutsOfSettles(): ReadonlyMap<Ref, readonly number[]> {
    const { store } = this;
    const cuts = new Map<Ref, number[]>();
    const all = store.contradictions({ limit: NO_LIMIT }).filter((c) => c.state === "unsettled" || (c.state === "settled" && c.how !== null));
    if (all.length === 0) return cuts;
    // Every settle that isn't taken back: where one was replaced and its replacement taken back, both had cut.
    const stands = new Map<Ref, SettleRow[]>();
    for (const s of store.contradictionSettles({ limit: NO_LIMIT })) if (s.action === "settle" && s.undone === 0 && s.how !== null) stands.set(s.pair_id, [...(stands.get(s.pair_id) ?? []), s]);
    const goes = (id: Ref): boolean => {
      const row = this.readable(id);
      return row !== null && !this.kept.has(id) && this.reasonToStay(row) === null && Buffer.byteLength(row.body, "utf8") < this.room;
    };
    for (const c of all.reverse()) {
      const [a, b] = [goes(c.a), goes(c.b)];
      const other = a ? c.b : c.a;
      if (!(a && b) && !((a || b) && (this.isGone(other) || this.onDelete(other)))) continue;
      for (const f of this.cutBy(c, stands.get(c.id) ?? [], a && b)) cuts.set(f.id, [...(cuts.get(f.id) ?? []), f.factor]);
    }
    return cuts;
  }

  private isLater(x: Ref, y: Ref): boolean {
    const a = bornAt(this.store.row(x) as MemoryRow);
    const b = bornAt(this.store.row(y) as MemoryRow);
    return a > b || (a === b && x > y);
  }

  // ── the page ──────────────────────────────────────────────────────────────

  /** Every version of it in order, each as the write it was: the other store's page keeps them as its history. */
  private page(id: Ref): void {
    const row = this.store.row(id) as MemoryRow;
    const keys = pendingKeys(this.store).page;
    const cut = this.cutOf(id);
    const history = new PageHistory(this.store);
    // What went before went as it is written down; the rest as things are set now.
    const sent = (full: string): SentCopy | null => this.pages.get(full) ?? this.store.syncRead((t) => sentCopy(t, full)) ?? null;
    let saw: string | null = null;
    const times = new Map<Instant, number>();
    for (const [i, v] of history.versions.entries()) {
      const { at } = v;
      if (v.body === "") continue;
      if (v.seq !== null && cut?.versions.has(v.seq) === true) {
        // The next was written over words nobody has any more: "" says so. Null would say it was written apart.
        saw = "";
        this.stays(id, QUOTED_ERASED);
        continue;
      }
      const copy = this.toComputers ? history.copy(i, sent, { held: sent(v.hash)?.held }) : { body: v.body, meta: v.meta, goes: true, held: [], told: true };
      const body = keys.size === 0 ? copy.body : cutSentences(copy.body, (s) => keys.has(claimKey(s))).body;
      const meta: Record<string, unknown> = { ...copy.meta };
      if (!copy.goes) {
        // The others have all there is of it, or nothing of it may go.
        this.pages.set(v.hash, { of: saw ?? "", held: copy.held });
        if (copy.body.trim() === "") this.stays(id, "quotes-what-stays");
        continue;
      }
      // It was written because of a memory erased since, and says so.
      if (cut?.at.has(at) === true) meta["reason"] = TAKEN_OUT;
      if (body.trim() === "" || this.tellsOfHeld(body)) {
        this.stays(id, "names-a-deleted-memory");
        continue;
      }
      // A short version, and what the claims rest on, are of the whole text: once cut, they are not this one's.
      const { short: _short, trace: _trace, ...rest } = meta;
      const hash = hashText(body);
      // By its moment: another computer's page taken in here renumbers the versions. Never by its words (`markOf`).
      const nth = (times.get(at) ?? 0) + 1;
      times.set(at, nth);
      this.put(`page_${String(at)}${nth === 1 ? "" : `_${String(nth)}`}`, at, {
        kind: "page.write",
        payload: {
          title: v.title, body, saw, by: typeof meta["by"] === "string" ? meta["by"] : "session", reason: typeof meta["reason"] === "string" ? meta["reason"] : "",
          cleared: clearedMarker(meta) !== null, meta: travelMeta(body === copy.body ? meta : rest), model: v.model,
        },
      });
      saw = hash;
      this.pages.set(v.hash, { of: hash, held: copy.held });
    }
  }

  // ── nights ────────────────────────────────────────────────────────────────

  private *nights(): Generator<void> {
    const { store } = this;
    const sentNights = new Set<Ref>();
    for (const d of store.dreams({ limit: NO_LIMIT }).reverse()) {
      if (this.timeUp()) yield* this.stop();
      if (d.undone_at !== null || d.state === "undone") {
        this.stays(d.id, "night-undone");
        continue;
      }
      if (d.journal === null || this.nightToldWhole(d.id, d.journal)) continue;
      const shown = idsIn(d.shown);
      const touched = this.held.length === 0 ? [] : store.dreamChanges(d.id).flatMap((c) => [c.ref, c.ref2]);
      if (this.namesHeld([...shown, ...touched]) || this.tellsOfHeld(d.title, d.journal)) {
        this.stays(d.id, "names-a-deleted-memory");
        continue;
      }
      const here = this.nightsHere.get(d.id);
      if (here !== undefined) {
        this.stays(d.id, here);
        continue;
      }
      if (this.quotesKept(d.title, d.journal)) {
        this.stays(d.id, "quotes-what-stays");
        continue;
      }
      sentNights.add(d.id);
      this.put(`night_${d.id}`, d.started_at, {
        kind: "night",
        // An erased id is off the list: its erase has already taken it out of the journal here.
        payload: { id: d.id, date: d.date ?? this.dayIn(d.started_at), startedAt: d.started_at, finishedAt: d.finished_at, title: d.title, journal: d.journal, shown: shown.filter((x) => !this.denied.has(x) && !this.kept.has(x)), model: d.model, steps: 0 },
      });
    }
    for (const r of store.reflections({ limit: NO_LIMIT }).reverse()) {
      if (this.timeUp()) yield* this.stop();
      if ((r.entry === null && r.share === null) || this.nightToldWhole(r.id, r.entry ?? r.share)) continue;
      const [shown, cites, shareCites] = [idsIn(r.shown), idsIn(r.cites), idsIn(r.share_cites)];
      if (this.namesHeld([...shown, ...cites, ...shareCites, r.entry_id]) || this.tellsOfHeld(r.entry, r.share)) {
        this.stays(r.id, "names-a-deleted-memory");
        continue;
      }
      const here = this.nightsHere.get(r.id);
      if (here !== undefined) {
        this.stays(r.id, here);
        continue;
      }
      if (this.quotesKept(r.entry, r.share)) {
        this.stays(r.id, "quotes-what-stays");
        continue;
      }
      const still = (l: readonly Ref[]): Ref[] => l.filter((x) => !this.denied.has(x) && !this.kept.has(x));
      const state = r.share_state === "offered" || r.share_state === "carried" || r.share_state === "told" ? r.share_state : "none";
      this.put(`reflection_${r.id}_${state}`, r.started_at, {
        kind: "reflection",
        payload: {
          id: r.id, dream: r.dream_id !== null && sentNights.has(r.dream_id) ? r.dream_id : null, date: r.date, startedAt: r.started_at, finishedAt: r.finished_at,
          questions: textsIn(r.questions), shown: still(shown), entry: r.entry, entryId: r.entry_id !== null && this.going.has(r.entry_id) ? r.entry_id : null,
          cites: still(cites), share: r.share, shareCites: still(shareCites), shareState: state, model: r.model,
        },
      });
    }
  }
  /**
   * WHAT AN ERASE HERE EMPTIED AND SHOULDN'T HAVE: with sync off it went by its own clock, and the delete had been taken
   * back in time elsewhere. The memory comes back; what quoted it stays empty here (CONTRACT 13, known difference 2). The
   * others have it whole, and who joins next would take the empty one for what an erase left, and the words no more.
   */
  private emptiedForNothing(): ReadonlySet<Ref> {
    if (this.forNothing !== null) return this.forNothing;
    const [undone, stands] = [new Set<Ref>(), new Set<Ref>()];
    for (const { ref, value } of this.store.syncRead((t) => keysUnder(t, DELETE_KEY.NAMED)) ?? []) {
      const ends = this.store.isErased(ref) ? endsOf(this.store, ref) : [];
      const back = new Set(JSON.parse(this.store.syncRead((t) => t.get(`${DELETE_KEY.BACK}${ref}`)) ?? "[]") as Instant[]);
      for (const x of value.split(" ")) (ends !== null && ends.every((at) => back.has(at)) ? undone : stands).add(rowNamed(x));
    }
    // One that says another memory too, whose erase stands, is empty for that one.
    for (const x of stands) undone.delete(x);
    return (this.forNothing = undone);
  }
  private forNothing: ReadonlySet<Ref> | null = null;
  private nightToldWhole(id: Ref, now: string | null): boolean {
    if (now !== REDACTED_REFLECTION && now !== REDACTED_JOURNAL) return false;
    if (!this.emptiedForNothing().has(id) || this.store.syncRead((t) => t.get(`${DELETE_KEY.NIGHT_TOLD}${id}`)) === undefined) return false;
    this.stays(id, "emptied-by-an-undone-delete");
    return true;
  }

  private namesHeld(of: readonly (Ref | null)[]): boolean {
    return this.held.length > 0 && of.some((x) => x !== null && this.held.some((h) => h.id === x));
  }

  // ── the rest ──────────────────────────────────────────────────────────────

  /** A moment of this computer's own, and no later than the account had it: its clock may run ahead. */
  private noLater(at: Instant): Instant {
    return this.store.syncRead((t) => momentOf(t, { at, computer: t.computer() })) ?? at;
  }

  private *settings(): Generator<void> {
    const { store } = this;
    for (const key of SETTINGS_THAT_TRAVEL) {
      const one = store.getMeta(key);
      const found: [string, string][] = key.endsWith(".") ? [...store.metaWithPrefix(key)] : one === undefined ? [] : [[key, one]];
      // No row says when a setting was made, so it goes as the oldest thing there is: one made since stands.
      for (const [k, value] of found) {
        if (k.startsWith(NOT_SAME_PREFIX) && this.onlyKeptTags(k.slice(NOT_SAME_PREFIX.length).split("|"))) this.stays("tags", "tag-of-what-stays");
        else this.put(`setting_${this.markOf(k, value)}`, 0, { kind: "setting", payload: { key: k, value } });
      }
    }
    for (const t of store.tagMerges()) {
      if (this.onlyKeptTags([t.alias, t.tag])) this.stays("tags", "tag-of-what-stays");
      else this.put(`tags_${this.markOf(t.alias, t.tag)}`, this.noLater(t.created_at), { kind: "tag.merge", payload: { alias: t.alias, tag: t.tag, via: t.via, undone: false } });
    }
    for (const t of store.syncRead((x) => undoneApart(store, x, Number(x.get(STATE.GAP_SINCE) ?? "0") || null)) ?? []) {
      this.put(`untagged_${this.markOf(t.alias, t.tag)}_${t.at.toString(36)}`, t.at, { kind: "tag.merge", payload: { alias: t.alias, tag: t.tag, via: t.via, undone: true } });
    }
    for (const f of store.folderProjects()) {
      const address = store.syncRead((t) => t.addressOf(f.folder)) ?? null;
      if (address !== null && this.folderFenced(f.folder) === false && this.going.has(f.project_id)) this.put(`project_${this.markOf(address)}_${f.project_id}`, f.created_at, { kind: "project.join", payload: { address, project: f.project_id, via: f.via, joined: true } });
    }
    type Use = { memory_id: string; date: string; tier: Payloads["use"]["tier"]; session: string | null; cued: number; at: number };
    for (const u of store.syncRead((t) => t.db.all<Use>("SELECT * FROM sync_uses ORDER BY date, memory_id")) ?? []) {
      if (this.timeUp()) yield* this.stop();
      if (this.going.has(u.memory_id)) this.put(`use_${u.memory_id}_${u.date}_${u.tier}`, u.at, { kind: "use", payload: { id: u.memory_id, on: u.date, tier: u.tier, session: u.session, cued: u.cued === 1 } });
    }
  }
}

/** A project's card that says the home folder's own name. */
const HOME_NAME = "named-after-the-home-folder";
const QUOTED_ERASED = "quoted-an-erased-memory";

/** Without the print of what it was first made from. */
function unprinted(m: MemoryAsWritten): MemoryAsWritten {
  const { origin, ...meta } = m.meta;
  const from = origin !== null && typeof origin === "object" ? { origin: Object.fromEntries(Object.entries(origin).filter(([k]) => k !== "spanHash")) } : {};
  return { ...m, origin: { ...m.origin, spanHash: null }, meta: { ...meta, ...from } };
}

export function versionAsWritten(v: VersionRow): VersionAsWritten {
  return {
    reason: v.reason, title: v.title, body: v.body, meta: travelMeta(bagOf(v.meta)), learnedOn: v.learned_on, happenedOn: v.happened_on, eventDate: v.event_date,
    occurredOn: v.occurred_on ?? null, saidBy: (v.said_by ?? null) as SaidBy | null, status: (v.status ?? null) as MemoryStatus | null, model: v.model,
    writtenAt: v.created_at, archivedAt: v.archived_at,
  };
}

/** A row's `meta`. One that won't read is empty: the words still go. */
export function bagOf(json: string): Record<string, unknown> {
  try {
    return (JSON.parse(json) as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
}

const plain = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();
export const textsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
function textsIn(json: string): string[] {
  try {
    return textsOf(JSON.parse(json));
  } catch {
    return [];
  }
}
const idsIn = (json: string): Ref[] => textsIn(json).filter((x) => /^[a-z]{3}_[A-Za-z0-9_-]{1,64}$/.test(x));
