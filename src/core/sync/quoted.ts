/**
 * WHAT ELSE STILL SAYS AN ERASED MEMORY'S WORDS, in what sync keeps (builder E,
 * 2027-01-01). Entries never forget by themselves: one that carries the memory
 * names it and is emptied with it, but one that only quotes it (a page of mine,
 * a chapter, a handoff, an older wording of another memory, a feeling copied
 * onto a later one) names itself. So they are searched by the words.
 *
 * SEARCHED WHILE THE WORDS ARE STILL HERE, in the write that erases them, so
 * that no hash of them is kept (§16 G9). Each store searches what it has: a
 * computer, its queue and its set-aside list; the online memory, whose copy
 * goes the same way, the account's whole log beside it in the same file. A
 * computer that is offline at that moment needs nothing more: it sends the
 * erase, and the online memory does the rest.
 *
 * NOTHING IS LOST BY THAT: an emptied entry's memory is sent again as it stands
 * now, which no longer says it, without the earlier wordings that do. One that
 * still says it keeps its entry: it is a memory of its own, and the delete's
 * answer named it. My page is the same until it is next written, which is the
 * next night at the latest: its sentences that say it are put with the ones a
 * night cuts (`self/mentions.ts`). The number of its entry is kept till then.
 *
 * A computer that comes back late reads the erase first, erases its own copy and
 * searches its queue then, before it sends.
 *
 * SET ASIDE, it goes whatever it is about: nothing here would ever send it again
 * or let it go.
 *
 * NOT FOUND: what the store that searches never had the words of. The online
 * memory has none of a memory that stayed on one computer or that it set aside;
 * and after its erase, none for an entry from a computer that never had the
 * memory, or one already on its way.
 */
import { HANDOFF_ROLE } from "../handoff/index.js";
import { MENTION_CUT_BODY, MENTION_CUT_REVISE_REASON, NO_MENTIONS, recordMentions } from "../self/mentions.js";
import { PAGE_META_CLEARED, PAGE_META_REASON, claimKey, cutSentences, findPageRow, pageClaims, readSelfPage } from "../self/page.js";
import { NOT_CARD_FACT } from "../store/card-fact.js";
import { hashText } from "../store/prose.js";
import { earlierHandoffOf } from "../store/index.js";
import { likenessTo } from "../likeness.js";
import { DELETE_KEY, ROUND_DONE, TAKEN_OUT, cut, keysUnder } from "./delete-state.js";
import { asWritten } from "./as-written.js";
import { wroteIn } from "./kinds.js";
import { namesAsSource, COPIED } from "./made-from.js";
import { nameOf } from "./named.js";
import { bagOf, draftsOf, renewed } from "./merge/rows.js";
import { noteErasedFrom } from "./night-door.js";
import { copyOf } from "./page-cut.js";
import { pagesApart, unprintPages } from "./page.js";
import { newActionId } from "./record.js";
import { STATE, blanked, readJson } from "./tables.js";
import { onlyIntroduces } from "./starters.js";
import type { AccountLog } from "./log.js";
import type { SyncTables } from "./tables.js";
import type { AnyAction, ActionDraft, ActionId, FeelingAsWritten, MemoryAsWritten, Ref, VersionAsWritten } from "./types.js";
import type { MemoryRow } from "../store/operational.js";
import type { Store } from "../store/index.js";

const NO_PAGE = -1;
/** A feeling's words shorter than this are a label, as a title is: "tired but happy" is anybody's. */
const WORDS_OF_ITS_OWN = 6;

/** How I begin the words of a feeling told later (`dream/reflect.ts`): mine, with a date, and the same on every feeling told that day. */
const TOLD_LATER = /^(?:on reflection|looking back, awake), \d{4}-\d\d-\d\d(?:: |$)/;

/** What these memories said, each text by itself, and what they are called: a name has to be found whole. */
function textsOf(store: Store, ids: readonly Ref[]): { readonly said: readonly string[]; readonly called: readonly string[] } {
  const [said, called] = [new Set<string>(), new Set<string>()];
  const add = (to: Set<string>, x: string | null | undefined): void => void (typeof x === "string" && x.trim() !== "" && to.add(x));
  for (const id of ids) {
    const doc = store.heldProse(id) ?? store.row(id);
    const row = store.row(id);
    // A handoff's title is its folder's, and every other handoff there has it.
    const titled = row?.type !== "schema" || bagOf(row.meta)["role"] !== HANDOFF_ROLE;
    for (const v of [doc, ...store.versions(id)]) {
      add(said, v?.body);
      if (titled) add(called, v?.title);
    }
    for (const f of store.feelingsFor(id)) {
      const words = f.carried_by.replace(TOLD_LATER, "");
      add(words.trim().split(/\s+/).length < WORDS_OF_ITS_OWN ? called : said, words);
    }
  }
  return { said: [...said], called: [...called] };
}

/**
 * What other live memories say that has a phrase: the list the erase asks too (`owner-op-seam.ts#saidByOthers`, which
 * only the erase may import). Not what a night wrote from it: a reflection's entry, or a card's fact.
 */
function saidByOthers(store: Store, ids: readonly Ref[], like: string): readonly string[] {
  const rows = store.syncRead((t) => t.db.all<{ title: string | null; body: string }>(
    `SELECT title, body FROM memories
      WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL AND (body LIKE ? OR title LIKE ?) AND id NOT IN (${ids.map(() => "?").join(", ")})
        AND id NOT IN (SELECT entry_id FROM reflections WHERE entry_id IS NOT NULL) AND ${NOT_CARD_FACT}
      LIMIT 50`, like, like, ...ids,
  ));
  return (rows ?? []).map((r) => `${r.title ?? ""}\n${r.body}`);
}

/**
 * Does a text say what these did, or nearly? By the one measure an erase goes by everywhere (`likeness.ts`), asked while
 * they are still here: word for word, unless three other memories say it too, or a sentence that is nearly theirs.
 * `before`: the same, asked before a write that holds everybody up, so that in it nothing is compared twice. Its answers
 * count for these same words only.
 */
export function likeThese(store: Store, ids: readonly Ref[], before?: Saying | null): Saying {
  const { said, called } = textsOf(store, ids);
  const of = JSON.stringify([said, called]);
  if (before?.of === of) return before;
  const elsewhere = (like: string): readonly string[] => saidByOthers(store, ids, like);
  const says = [likenessTo(store, said, { title: called[0] ?? null, elsewhere }), ...called.slice(1).map((title) => likenessTo(store, [], { title, elsewhere }))];
  // The same words are met many times over: in an entry, in the next one, in an earlier wording.
  const known = new Map<string, boolean>();
  return Object.assign((text: string | null | undefined): boolean => {
    if (text === null || text === undefined || text === "") return false;
    const had = known.get(text) ?? says.some((f) => f(text));
    known.set(text, had);
    return had;
  }, { of });
}
/** The answer, and whose words it goes by. */
export interface Saying {
  (text: string | null | undefined): boolean;
  readonly of: string;
}

/** Entries the account hasn't said it has: as far as is known here, nobody has heard of what they say. */
const UNSENT = "state IN ('queued', 'night') AND blanked_at IS NULL";

/** All a memory was made from, through what those were made from: of a reflection what it cites, not all it was shown. */
function madeOf(store: Store, row: MemoryRow): Ref[] {
  const seen = new Set<Ref>([row.id]);
  for (const at of seen) {
    const from = at === row.id ? row : store.row(at);
    const r = bagOf(from?.meta ?? "{}")["reflection"];
    const its = typeof r === "string" ? store.reflection(r) : undefined;
    const cites = its === undefined ? [] : [its.cites, its.share_cites].flatMap((json) => JSON.parse(json) as Ref[]);
    for (const x of [...namesAsSource(from), ...cites]) seen.add(x);
  }
  seen.delete(row.id);
  return [...seen];
}

/**
 * WHAT A NIGHT HERE WROTE THAT NOBODY HAS HEARD OF: a computer that was alone for some nights dreamed and thought about a
 * memory that was deleted meanwhile, and would bring it back everywhere under a name nobody deleted.
 *
 *   `made`   made from one of these (a merge, a gist, a reflection that cites it, or anything made from those): it goes
 *            with the delete, and comes back with its undo. By the link alone, whatever it says; and a reflection that was
 *            shown it only when it says nearly the same. Any other that was shown it is left to the erase, which redacts
 *            it as it does without sync.
 *   `like`   no link, and it says nearly the same: hidden, and the person is asked (`delete-state.ts#LIKE`).
 *
 * What only shares a phrase is left alone. One the others have already is named to the person instead
 * (`deletes.ts#lookHere`), and so is one from before this computer last got a round to its end, or joined: rows read
 * again put it in the queue, not a night.
 */
export function writtenUnsent(store: Store, t: SyncTables, ids: readonly Ref[]): { readonly made: readonly Ref[]; readonly like: readonly Ref[] } {
  const heard = Number(t.get(ROUND_DONE) ?? Number.NaN);
  const saves = t.db.all<{ id: Ref | null; row: number }>(`SELECT json_extract(action, '$.payload.memory.id') AS id, action_id LIKE 'mrg\\_%' ESCAPE '\\' AS row FROM sync_queue WHERE kind = 'save' AND ${UNSENT} AND json_valid(action)`);
  const of = [...new Set(saves.flatMap((s) => {
    const row = s.id === null || ids.includes(s.id) ? undefined : store.row(s.id);
    if (row === undefined || row.type !== "memory" || row.body === "" || (s.row === 1 && !((row.created_at ?? 0) > heard))) return [];
    const meta = bagOf(row.meta);
    return typeof meta["dream"] === "string" || typeof meta["reflection"] === "string" ? [row] : [];
  }))];
  if (of.length === 0) return { made: [], like: [] };
  const says = likeThese(store, ids);
  const shownIt = (row: MemoryRow): boolean => {
    const r = bagOf(row.meta)["reflection"];
    return (JSON.parse((typeof r === "string" ? store.reflection(r)?.shown : null) ?? "[]") as Ref[]).some((x) => ids.includes(x)) && [row.title, row.body].some(says);
  };
  const linked = new Set(of.filter((row) => madeOf(store, row).some((x) => ids.includes(x)) || shownIt(row)).map((r) => r.id));
  const like = of.filter((row) => !linked.has(row.id) && store.holdState(row.id) === null && [row.title, row.body].some(says)).map((r) => r.id);
  return { made: [...linked].filter((id) => { const h = store.holdState(id); return h === null || h.claims === 0; }), like: [...new Set(like)] };
}

/** My own account of a day: a chapter, its summary, a handoff. */
const isMyAccount = (row: MemoryRow | undefined): boolean => row !== undefined && (row.type === "episode" || row.source === "episode" || bagOf(row.meta)["role"] === HANDOFF_ROLE);

/**
 * MY OWN ACCOUNTS OF A DAY (a chapter, its summary, a handoff) that nobody has heard of and that say these: the sentences
 * are cut now, not the next night, so they never leave. `emptyQuoted`, next, sends them as they then stand.
 */
export function cutUnsent(store: Store, t: SyncTables, ids: readonly Ref[]): void {
  const near = likeThese(store, ids);
  const says = (sentence: string): boolean => ids.some((id) => sentence.includes(id)) || near(sentence);
  const rows = t.db.all<{ id: Ref | null }>(`SELECT DISTINCT COALESCE(json_extract(action, '$.payload.memory.id'), json_extract(action, '$.payload.id')) AS id FROM sync_queue WHERE ${UNSENT} AND json_valid(action)`);
  for (const { id } of rows) {
    const row = id === null ? undefined : store.row(id);
    if (row === undefined || row.body === "" || ids.includes(row.id) || store.holdState(row.id) !== null) continue;
    if (!isMyAccount(row)) continue;
    const left = cutSentences(row.body, says);
    if (left.cut > 0) store.revise(row.id, { body: left.body.trim().length === 0 ? MENTION_CUT_BODY : left.body, reason: MENTION_CUT_REVISE_REASON, touch: false });
  }
}

/** Records of a delete: ids, and nothing that could quote. */
const DELETES: ReadonlySet<string> = new Set(["hold", "release", "erase", "delete.found"]);
/** A memory and what was written about it in passing, sent again without that: only the last of its kind for one memory counts. */
const onlyAReason = (kind: string): boolean => wroteIn(kind) === "reason";

/** Which of them only the last counts: what was said of one memory, in one way or taken back. Every settle counts, and every replacing: what stands is worked out from all that were said (`handlers/stands.ts`). */
function oneOfThem(a: AnyAction): string {
  const p = a.payload as unknown as Readonly<Record<string, unknown>>;
  return /^(?:settle|supersede)/.test(a.kind) ? a.id : `${a.kind.replace(/\.undo$/, "")} ${String(p["old"] ?? p["id"] ?? "")}`;
}

const NAMED: ReadonlySet<string> = new Set(["settle", "supersede", "archive"]);

const isRow = (x: unknown): x is Ref => typeof x === "string" && /^(?:mem|epi|sch)_/.test(x);

/** The kinds that carry a print of the words their writer had before them. */
const WITH_PRINT = ["revise", "card.revise", "journal.append", "handoff.write", "page.write", "supersede"];

/**
 * A later entry without the print of words that were taken out of an earlier
 * one. `""` is a print nobody kept: the later change stands. Null when there is
 * nothing to take.
 */
function unprinted(a: AnyAction, touched: (id: unknown) => boolean, pages: ReadonlySet<string>): AnyAction | null {
  const p = a.payload as Readonly<Record<string, unknown>> | null;
  if (p === null || typeof p !== "object") return null;
  if (a.kind === "page.write") return typeof p["saw"] === "string" && pages.has(p["saw"]) ? { ...a, payload: { ...p, saw: "" } } : null;
  if (!touched((p["memory"] as { id?: unknown } | undefined)?.id ?? p["old"] ?? p["id"])) return null;
  const rewrite = p["rewrite"] as { saw?: unknown } | null | undefined;
  if (a.kind === "handoff.write") return rewrite === null || rewrite === undefined || rewrite.saw === "" ? null : { ...a, payload: { ...p, rewrite: { ...rewrite, saw: "" } } };
  const at = a.kind === "journal.append" ? "before" : "saw";
  return p[at] === "" ? null : { ...a, payload: { ...p, [at]: "" } };
}

/** The kinds that say what a memory says, or what was felt about it. */
const TELLS: ReadonlySet<string> = new Set(["save", "card.save", "revise", "card.revise", "journal.append", "handoff.write", "mark.feelings", "mark.traits", "mark.tags"]);

/** What every memory, dream and reflection here says, for `changedSince`. Only compared, and never kept. */
export function rowsSay(store: Store): ReadonlyMap<Ref, string> {
  return (
    store.syncRead((t) => {
      const out = new Map<Ref, string>();
      const add = (sql: string): void => t.db.all<{ id: string; was: string }>(sql).forEach((x) => out.set(x.id, `${out.get(x.id) ?? ""}|${x.was}`));
      add("SELECT id, content_hash || '|' || length(body) || '|' || COALESCE(title, '') AS was FROM memories");
      add("SELECT memory_id AS id, rowid || ':' || COALESCE(other_word, '') || ':' || carried_by AS was FROM feelings WHERE carried_by <> '' OR other_word IS NOT NULL ORDER BY rowid");
      add("SELECT memory_id AS id, rowid || ':' || carried_by AS was FROM traits WHERE carried_by <> '' ORDER BY rowid");
      add("SELECT memory_id AS id, tag AS was FROM memory_tags ORDER BY memory_id, tag");
      add("SELECT id, COALESCE(title, '') || '|' || COALESCE(journal, '') AS was FROM dreams");
      add("SELECT id, COALESCE(entry, '') || '|' || COALESCE(share, '') || '|' || detail AS was FROM reflections");
      return out;
    }) ?? new Map()
  );
}

/**
 * WHAT AN ERASE TOOK WORDS FROM THAT ISN'T THE ERASED MEMORY: it goes by links too (a reflection that cites it loses its
 * title and its entry, in whatever words they tell of it), and no search finds those. The rows are asked, as the index asks
 * them (`Store#reindexSince`), so nobody has to keep a list of what an erase clears.
 */
export function changedSince(store: Store, was: ReadonlyMap<Ref, string>): ReadonlySet<Ref> {
  const now = rowsSay(store);
  return new Set([...was].filter(([id, said]) => now.get(id) !== said).map(([id]) => id));
}

/** Goes through entries and says which to empty, and what to send again for them. */
class Sieve {
  private readonly gone: ActionId[] = [];
  private readonly pages: ActionId[] = [];
  private lastPage: ActionId | null = null;
  /** Entries of my page as it stands, which says it too. */
  readonly standing: ActionId[] = [];
  private readonly store: Store;
  private readonly computer: string;
  private readonly names: ReadonlySet<Ref>;
  private readonly says: (text: string) => boolean;
  private readonly now = new Map<Ref, readonly ActionDraft[] | null>();
  private readonly again = new Set<Ref>();
  private readonly reasons: { readonly of: string; readonly id: ActionId; readonly draft: ActionDraft }[] = [];
  private readonly last = new Map<string, ActionId>();
  private readonly pageBody: string | null;
  /** The print of the copy of it that went. */
  private readonly pageCopy: string | null;
  /** Prints of the pages that say it, for taking them out of what is left. Never kept. */
  readonly pagePrints = new Set<string>();

  /** Asked before the erase: what it still says may be gone after it, so nothing that says it is sent until then. */
  private readonly before: boolean;
  /** Emptied, and to be sent as they stand after the erase. */
  readonly after = new Set<Ref>();

  /** The rows this erase took words from (`changedSince`). */
  private readonly changed: ReadonlySet<Ref>;

  constructor(store: Store, computer: string, names: readonly Ref[], says: (text: string) => boolean, before: boolean, changed: ReadonlySet<Ref>) {
    this.changed = changed;
    this.store = store;
    this.computer = computer;
    this.names = new Set(names);
    this.says = says;
    this.before = before;
    this.pageBody = readSelfPage(store)?.body ?? null;
    const row = findPageRow(store);
    for (const v of row === null ? [] : store.versions(row)) if (this.said(v.body).size > 0) this.pagePrints.add(store.syncRead((t) => copyOf(t, hashText(v.body))) ?? hashText(v.body));
    this.pageCopy = this.pageBody === null ? null : (store.syncRead((t) => copyOf(t, hashText(this.pageBody as string))) ?? null);
  }

  /** How often an entry still to be sent was tried; null for one that was sent. */
  private triesOf(id: ActionId): number | null {
    return this.store.syncRead((t) => t.db.get<{ tries: number }>(`SELECT tries FROM sync_queue WHERE action_id = ? AND ${UNSENT}`, id)?.tries ?? null) ?? null;
  }

  /** Is this a memory of which an earlier wording was taken out? */
  readonly touched = (id: unknown): boolean => isRow(id) && this.again.has(this.store.syncRead((t) => t.here(id)) ?? id);

  /** Entries of my page that say it only in why it was written, which goes from them as they are. */
  readonly whys: ActionId[] = [];
  /** Those reasons, where its title and body say nothing of it. */
  private onlyWhy(p: Readonly<Record<string, unknown>>): Set<string> {
    const { meta, reason: _why, ...rest } = p;
    const { [PAGE_META_REASON]: _its, [PAGE_META_CLEARED]: _cleared, ...other } = (meta ?? {}) as Readonly<Record<string, unknown>>;
    return this.said([rest, other]).size > 0 ? new Set() : this.said(p);
  }
  /** One without them. */
  withoutWhy(a: AnyAction): AnyAction {
    const out = (v: unknown): unknown =>
      typeof v === "string" ? (this.says(v) ? TAKEN_OUT : v) : Array.isArray(v) ? v.map(out) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, out(x)])) : v;
    return { ...a, payload: out(a.payload) } as AnyAction;
  }

  /** The texts of `value` that say it. */
  private said(value: unknown): Set<string> {
    const out = new Set<string>();
    const walk = (v: unknown): void => {
      if (typeof v === "string") {
        if (this.says(v)) out.add(v);
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(value);
    return out;
  }

  /**
   * ITS WORDS IN EARLIER WORDINGS HERE, noted by their numbers while it can still be told which: a store that tells of its
   * rows again (a new computer, a log begun anew) would send them, and nothing would know them by then.
   */
  noteEarlier(t: SyncTables, ids: readonly Ref[]): void {
    for (const v of t.db.all<{ memory_id: string; seq: number; title: string | null; body: string; reason: string; meta: string }>("SELECT memory_id, seq, title, body, reason, meta FROM versions")) {
      if (!ids.includes(v.memory_id) && this.said([v.title, v.body, v.reason, v.meta]).size > 0) cut(t, v.memory_id, v.seq);
    }
    // And as they stand: my page, a chapter or a handoff is written without them later, and this wording is an earlier one then.
    const page = findPageRow(this.store);
    for (const id of new Set([...(page === null ? [] : [page]), ...this.store.list().filter((x) => isMyAccount(this.store.row(x)))])) {
      const row = this.store.row(id);
      const at = row?.updated_at ?? row?.created_at ?? null;
      if (row !== undefined && at !== null && !ids.includes(id) && this.said([row.title, row.body, bagOf(row.meta)["reason"]]).size > 0) cut(t, id, `@${at}`);
    }
    for (const e of this.store.earlierHandoffs()) {
      const row = this.store.row(e.id);
      if (row !== undefined && !ids.includes(e.id) && earlierHandoffOf(row) !== null && this.said([row.title, row.body]).size > 0) cut(t, e.id, "whole");
    }
  }

  /** Does an entry that isn't a delete's own say it? */
  quotes(a: AnyAction | null): boolean {
    return a !== null && typeof a === "object" && a.payload !== null && !DELETES.has(a.kind) && !onlyIntroduces(a) && this.said(a.payload).size > 0;
  }

  take(a: AnyAction | null): void {
    if (a === null || typeof a !== "object" || a.payload === null || typeof a.payload !== "object" || DELETES.has(a.kind) || onlyIntroduces(a)) return;
    const p = a.payload as Readonly<Record<string, unknown>>;
    if (a.kind === "page.write") this.lastPage = a.id;
    if (onlyAReason(a.kind)) this.last.set(oneOfThem(a), a.id);
    const found = this.said(p);
    // A night that was shown it is taken out whole, as its journal here is (`owner-op-seam.ts#redactDreamJournals`).
    const night = a.kind === "night" || a.kind === "reflection";
    if (night && ["shown", "cites", "shareCites"].some((k) => Array.isArray(p[k]) && (p[k] as unknown[]).some((x) => this.names.has(String(x))))) found.add("shown");
    const about = (p["memory"] as { id?: unknown } | undefined)?.id ?? p["id"];
    if (this.changed.size > 0 && typeof about === "string" && (night || TELLS.has(a.kind)) && this.changed.has(this.store.syncRead((t) => t.here(about)) ?? about)) found.add("changed");
    if (found.size === 0) return;
    if (a.kind === "page.write" && this.onlyWhy(p).size > 0) return void this.whys.push(a.id);
    if (a.kind === "page.write") {
      // The last one stands, and so does the one that is my page here.
      // One still to be sent goes empty: the cut that follows writes the page again. Tried before, it may be there all the same.
      const tries = this.pageCopy !== null && typeof p["body"] === "string" && hashText(p["body"]) === this.pageCopy ? this.triesOf(a.id) : undefined;
      if (tries === null) this.standing.push(a.id);
      else this.pages.push(a.id);
      if (typeof p["body"] === "string") this.pagePrints.add(hashText(p["body"]));
      return;
    }
    if (onlyAReason(a.kind)) {
      const clean = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, (k === "reason" || k === "why") && this.said(v).size > 0 ? TAKEN_OUT : v]));
      // Sent again, it is the same one still.
      if (NAMED.has(a.kind) && clean["first"] === undefined) clean["first"] = nameOf(a);
      this.reasons.push({ of: oneOfThem(a), id: a.id, draft: { kind: a.kind, at: a.at, payload: clean } as unknown as ActionDraft });
      this.gone.push(a.id);
      return;
    }
    const memory = about;
    if (night || !isRow(memory)) {
      this.gone.push(a.id);
      return;
    }
    const id = this.store.syncRead((t) => t.here(memory)) ?? memory;
    // On its own 24 hours: its own erase takes its entry, and an undo keeps it, a memory that says it too.
    // Not where this erase took its words by a link: an undo sends the row as it is then (`wordsAgain`), and nothing would
    // empty this.
    if (this.store.isHeld(id)) {
      if (found.has("changed")) this.gone.push(a.id);
      return;
    }
    const now = this.asItIs(id);
    // Not here, or not this computer's to send: one that has it searches too.
    if (now === null) {
      if (this.store.isErased(id) || found.has("changed")) this.gone.push(a.id);
      return;
    }
    const still = this.said(now.map((d) => d.payload));
    if (this.before && still.size > 0) {
      // The others have one that was sent.
      if (this.triesOf(a.id) === null) return;
      this.after.add(id);
      this.gone.push(a.id);
      return;
    }
    if ([...found].every((x) => still.has(x))) return;
    this.again.add(id);
    this.gone.push(a.id);
  }

  /** A memory as it stands, as what would be sent: without the earlier wordings that say it. */
  private asItIs(id: Ref): readonly ActionDraft[] | null {
    const had = this.now.get(id);
    if (had !== undefined) return had;
    const row = this.store.row(id);
    let drafts: readonly ActionDraft[] = row === undefined || row.body === "" ? [] : draftsOf(this.store, id, { computer: this.computer });
    if (drafts.length === 0 && row !== undefined && row.body !== "" && row.type !== "schema") {
      // The librarian here put it away, and that stays here: everywhere else it stands.
      const memory = asWritten(this.store, id);
      if (memory !== null) drafts = [{ kind: "save", ...(row.created_at === null ? {} : { at: row.created_at }), payload: { memory } }];
    }
    const now = drafts.length === 0 ? null : drafts.map((d) => this.without(d));
    this.now.set(id, now);
    return now;
  }

  private without(d: ActionDraft): ActionDraft {
    if (d.kind !== "save" && d.kind !== "card.save" && d.kind !== "handoff.write") return d;
    // The print of what it was first made from goes with its first wording.
    const { origin, ...meta } = d.payload.memory.meta;
    const from = origin !== null && typeof origin === "object" ? { origin: { ...origin, spanHash: undefined } } : {};
    const memory: MemoryAsWritten = { ...d.payload.memory, origin: { ...d.payload.memory.origin, spanHash: null }, meta: { ...meta, ...from } };
    if (d.kind === "handoff.write") {
      const { rewrite } = d.payload;
      return { ...d, payload: { ...d.payload, memory, rewrite: rewrite === null || this.said(rewrite).size > 0 ? null : { ...rewrite, saw: "" } } };
    }
    const earlier = d.payload.earlier?.filter((v) => this.said(v).size === 0);
    return { ...d, payload: { ...d.payload, memory, ...(earlier === undefined ? {} : { earlier }) } } as ActionDraft;
  }

  /** The sentences of my page that say it, as a night knows them, and of one still to be brought together with it. */
  pageSays(): readonly string[] {
    const bodies = [this.pageBody ?? "", ...pagesApart(this.store).map((p) => p.body)];
    return [...new Set(bodies.flatMap((b) => pageClaims(b)).filter((c) => this.said(c).size > 0).map(claimKey))];
  }

  /** After the last entry: the last page stands, whether or not it has come here. */
  done(): { readonly empty: readonly ActionId[]; readonly standing: readonly ActionId[] } {
    const last = this.pages.filter((p) => p === this.lastPage && this.triesOf(p) === null);
    const tried = this.pages.filter((p) => (this.triesOf(p) ?? 0) > 0);
    return { empty: [...this.gone, ...this.pages.filter((p) => !last.includes(p))], standing: [...this.standing, ...last, ...tried] };
  }

  /** These too, which an earlier look left for after the erase. */
  sendToo(ids: readonly Ref[]): void {
    for (const id of ids) if (this.store.row(id) !== undefined && !this.store.isErased(id) && !this.store.isHeld(id)) this.again.add(id);
  }

  /** What to send for the ones to be emptied, under ids of their own: the merge's may be the ones just emptied. */
  drafts(): ActionDraft[] {
    const fresh = newActionId().slice(4, 12);
    const memories = [...this.again].flatMap((id) => this.asItIs(id) ?? []).map((d): ActionDraft => ({ ...d, id: d.id === undefined ? newActionId() : renewed(d.id, fresh) }));
    return [...memories, ...this.reasons.filter((r) => this.last.get(r.of) === r.id).map((r) => r.draft)];
  }
}

/**
 * WHAT CAME FOR IT WHILE IT WAS HIDDEN HERE goes on its rows just before its erase: a feeling about it, or other words
 * for it, written where the delete wasn't heard of, waits for its undo. An erase knows a memory's words by its rows, and
 * takes them off what has them from it: an update made there has the same feeling, words and all
 * (`owner-op-seam.ts#blankCopiedFeelingWords`), and an entry may quote the newer wording. Straight into the rows: no
 * door writes to a hidden memory, and these go with the next write but one.
 *
 * So does a feeling that another memory has from it, as the computer that copied it said (`made-from.ts#copiedFrom`): it
 * may have been felt there and never told of, once the delete was heard. Only what was said to be a copy: one the person
 * had about the later memory itself is its own, however old a clock makes it look.
 */
export function landWaiting(store: Store, ids: readonly Ref[]): void {
  store.syncStep((t) => {
    for (const { ref: f, value } of keysUnder(t, COPIED)) {
      const first = value.split(" ").map((x) => t.here(x)).find((x) => ids.includes(x) && store.row(x) !== undefined && !store.isErased(x));
      if (first === undefined) continue;
      t.db.run(
        `INSERT INTO feelings (id, memory_id, whose, core, emotion, other_word, strength, carried_by, created_at, updated_at)
         SELECT id || '.copied', ?, whose, core, emotion, other_word, strength, carried_by, created_at, updated_at FROM feelings WHERE id = ? AND memory_id <> ? ON CONFLICT DO NOTHING`,
        first, f, first,
      );
    }
    for (const w of t.waiting()) {
      const a = JSON.parse(w.action) as AnyAction;
      const p = a.payload as { readonly id?: Ref; readonly title?: string | null; readonly body?: string; readonly feelings?: readonly FeelingAsWritten[]; readonly memory?: MemoryAsWritten; readonly earlier?: readonly VersionAsWritten[] } | null;
      const its = p?.memory ?? p;
      const id = typeof its?.id === "string" ? t.here(its.id) : null;
      if (its === null || its === undefined || id === null || !ids.includes(id) || store.row(id) === undefined || store.isErased(id)) continue;
      for (const f of its.feelings ?? []) {
        t.db.run(
          `INSERT OR IGNORE INTO feelings (id, memory_id, whose, core, emotion, other_word, strength, carried_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          f.id, id, f.whose, f.core, f.emotion, f.otherWord, f.strength, f.carriedBy, f.at, f.at,
        );
      }
      for (const v of [its, ...(p?.earlier ?? [])]) {
        if (typeof v.body !== "string" && typeof v.title !== "string") continue;
        t.db.run(
          `INSERT INTO versions (memory_id, seq, reason, version_day, archived_at, content_hash, title, body)
           SELECT ?, 1 + MAX(COALESCE((SELECT MAX(seq) FROM versions WHERE memory_id = ?), 0), (SELECT revision FROM memories WHERE id = ?)), 'waited', ?, ?, '', ?, ?`,
          id, id, id, store.livedDay(), store.now(), v.title ?? null, v.body ?? "",
        );
      }
    }
  });
}

/** Left for after the erase of this one. */
export function sendAfter(t: SyncTables, id: Ref, those: readonly Ref[]): void {
  const key = `${DELETE_KEY.AFTER}${id}`;
  if (those.length > 0) t.set(key, [...new Set([...(t.get(key)?.split(" ") ?? []), ...those])].join(" "));
}

/**
 * Empty what quotes these (`names`: what other computers call them). `again`:
 * what to send in their place, for the caller to record in that same write.
 *
 * ASKED TWICE. BEFORE the erase (`before`), on a computer: nothing it has still
 * to send may leave with their words. What still says them as it stands may stop
 * saying them by the erase itself, which redacts a reflection that cites them and
 * takes their feelings' words off what came from them: emptied now, and `after`.
 * THEN IN THE WRITE THAT CLEANS THE ROWS, by a search made while the words were
 * here (`says`): only now can it be told what says them in its own right. And
 * what the erase itself took words from, whatever they were (`changed`).
 */
export function emptyQuoted(
  store: Store,
  t: SyncTables,
  ids: readonly Ref[],
  names: readonly Ref[],
  opts: { readonly says?: (text: string) => boolean; readonly before?: boolean; readonly changed?: ReadonlySet<Ref> } = {},
): { readonly emptied: number; readonly again: readonly ActionDraft[]; readonly after: readonly Ref[] } {
  const computer = t.computer();
  if (computer === null) return { emptied: 0, again: [], after: [] };
  const places = ["sync_queue", "sync_aside", ...(t.get(STATE.LOG_IDENTITY) === undefined ? [] : (["sync_log"] as const))] as const;
  noteErasedFrom(t, ids, store.today());
  const sieve = new Sieve(store, computer, names, opts.says ?? likeThese(store, ids), opts.before === true, opts.changed ?? new Set());
  sieve.noteEarlier(t, ids);
  const seen = new Set<ActionId>();
  // The log first: what is still in the queue comes after it.
  for (const table of [...places].reverse()) {
    const one = t.db.prepare(`SELECT action FROM ${table} WHERE action_id = ?`);
    for (const { action_id: id } of t.db.all<{ action_id: string }>(`SELECT action_id FROM ${table} WHERE blanked_at IS NULL ORDER BY ${table === "sync_queue" ? "n" : "seq"}`)) {
      if (seen.has(id)) continue;
      seen.add(id);
      sieve.take(readJson(one.get<{ action: string }>(id)?.action ?? ""));
    }
  }
  if (opts.before !== true) {
    for (const id of ids) {
      sieve.sendToo((t.get(`${DELETE_KEY.AFTER}${id}`) ?? "").split(" ").filter((x) => x !== ""));
      t.set(`${DELETE_KEY.AFTER}${id}`, null);
    }
  }
  const { empty, standing } = sieve.done();
  const again = sieve.drafts();
  let aside = 0;
  for (const id of empty) {
    for (const table of places) {
      const row = t.db.get<{ action: string }>(`SELECT action FROM ${table} WHERE action_id = ?`, id);
      if (row === undefined) continue;
      const a = readJson(row.action);
      t.db.run(`UPDATE ${table} SET action = ?, blanked_at = ?${table === "sync_queue" ? ", rev = rev + 1" : ""} WHERE action_id = ?`, a === null ? "{}" : JSON.stringify(blanked(a)), store.now(), id);
    }
  }
  for (const id of sieve.whys) {
    for (const table of places) {
      const a = readJson(t.db.get<{ action: string }>(`SELECT action FROM ${table} WHERE action_id = ? AND blanked_at IS NULL`, id)?.action ?? "");
      if (a !== null) t.db.run(`UPDATE ${table} SET action = ?${table === "sync_queue" ? ", rev = rev + 1" : ""} WHERE action_id = ?`, JSON.stringify(sieve.withoutWhy(a)), id);
    }
  }
  // WHAT IS SET ASIDE GOES WHATEVER IT IS ABOUT, a memory that isn't here or one that says it in its own right: nothing
  // here would ever send it again or let it go. Where it was written, the memory itself stands.
  for (const row of t.db.all<{ action_id: string; action: string }>("SELECT action_id, action FROM sync_aside WHERE blanked_at IS NULL")) {
    const a = readJson(row.action);
    if (!sieve.quotes(a)) continue;
    t.db.run("UPDATE sync_aside SET action = ?, blanked_at = ? WHERE action_id = ?", a === null ? "{}" : JSON.stringify(blanked(a)), store.now(), row.action_id);
    aside += 1;
  }
  // ITS PRINTS GO TOO: of an earlier wording of another memory, and of a page that said it.
  const kinds = WITH_PRINT.map((k) => `'${k}'`).join(", ");
  for (const table of places) {
    for (const row of t.db.all<{ action_id: string; action: string }>(`SELECT action_id, action FROM ${table} WHERE blanked_at IS NULL AND kind IN (${kinds})`)) {
      const a = readJson(row.action);
      const clean = a === null ? null : unprinted(a, sieve.touched, sieve.pagePrints);
      if (clean !== null) t.db.run(`UPDATE ${table} SET action = ?${table === "sync_queue" ? ", rev = rev + 1" : ""} WHERE action_id = ?`, JSON.stringify(clean), row.action_id);
    }
  }
  unprintPages(store, t, sieve.pagePrints);
  // So the online memory's words leave its file too, if this removal's own pass over it is held up (`sync-log.ts#RECLAIM_KEY`).
  if (empty.length + sieve.whys.length + aside > 0 && places.length === 3) t.set("log.reclaim", newActionId());
  const says = sieve.pageSays();
  if (says.length > 0 && ids[0] !== undefined) recordMentions(store, ids[0], { ...NO_MENTIONS, page: says }, store.now());
  const page = String(readSelfPage(store)?.version ?? NO_PAGE);
  for (const id of standing) t.set(`${DELETE_KEY.BLANK}${id}`, page);
  return { emptied: empty.length + sieve.whys.length + aside, again, after: [...sieve.after] };
}

/** Entries of a page that said it, once my page has been written since. Their numbers were kept, and nothing else. */
export async function emptyPages(store: Store, log: AccountLog, at: string): Promise<number> {
  const page = String(readSelfPage(store)?.version ?? NO_PAGE);
  const due = (store.syncRead((t) => keysUnder(t, DELETE_KEY.BLANK)) ?? []).filter((k) => k.value !== page).map((k) => k.ref);
  let n = 0;
  if (due.length > 0) store.syncStep((t) => unprintPages(store, t, new Set()));
  for (let i = 0; i < due.length; i += 500) {
    const some = due.slice(i, i + 500);
    const r = await log.blank(at, [], some);
    if (!r.ok) return n;
    n += r.blanked;
    store.syncStep((t) => some.forEach((id) => t.set(`${DELETE_KEY.BLANK}${id}`, null)));
  }
  return n;
}
