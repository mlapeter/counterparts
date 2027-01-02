/**
 * The owner-removal seam — the ONE place in `store/` that destroys anything.
 *
 * The store's public surface still exports no delete, no unlink, no rm, and no
 * method that removes a memory (§5 G2, §16 G1 — "enforced by absence"). What
 * changed on 2026-08-25 is that the chase's box-2 half now EXISTS, because
 * "anything can be removed loudly" was only half-true while the `memories`,
 * `edges` and `prospective` rows survived a removal as reported-but-dark state
 * (BUILD-STATUS gap 3, cli/INTERFACE-GAPS §1).
 *
 * It lives in this file rather than on `Store` so that the enforcement stays
 * structural: `Store` hands this module a capability at construction time (a
 * WeakMap the rest of the program cannot see), and the caller-universality test
 * in `test/cli.test.ts` pins who may import this file at all. Nothing reaches
 * `chaseRemoved` by having a `Store`; you have to import the destruction path
 * on purpose, from the one directory allowed to.
 *
 * How the pieces fit with `adapters/cli/`, which owns the other half:
 *
 *   1. The CLI (an owner-only, non-model-reachable path) implements
 *      `OwnerRemovalPort`. It is the ONLY implementor.
 *   2. Before anything moves, the CLI calls `Store.appendRemovalRecord({stage:
 *      "requested"})`. A failed append is never reported as success — if the record
 *      cannot be written, nothing moves (§16 G10).
 *   3. Everything that must READ the doomed content happens before any copy is
 *      chased (§16 G13): the contamination scan returns ids only.
 *   4. Then `stage: "dark"` is appended. From that moment the store's deny-list
 *      refuses to load the id, at read and at rebuild — a restored backup or a
 *      stray copy cannot quietly resurrect it, and the stray is skipped and
 *      logged, never deleted (§16 G12).
 *   5. Copies are chased — the words and every box-2 row by `chaseRemoved`
 *      here, in ONE transaction, and box 3 by a rebuild — then `stage: "chased"`
 *      (appended inside that same transaction) and `stage: "complete"` follow.
 *      Every crash point leaves the memory either fully alive, or dark AND
 *      recorded (§16 G11). Since the floor (schema v6) the CLI has no files left
 *      to chase: the words ARE the columns this blanks, so the erase is one
 *      commit rather than a file walk that could be interrupted halfway.
 *
 * Note kept from inside v1's released ceremony (contract §4): the cooling-off
 * period was deliberately WALL-CLOCK, not active days — a week of not using the
 * machine must still be a week of second thoughts.
 */
import { StoreError } from "./errors.js";
import { hashText } from "./prose.js";
import { unfade } from "../physics/index.js";
import { COPIED, cameFrom } from "../sync/made-from.js";
import { keysUnder, namedFor, partOf } from "../sync/delete-keys.js";
import { pageRecut } from "../sync/page-notes.js";
import type { PageRecut } from "../sync/page-notes.js";
import { blankReasonsOn, blankWords, everyReason, hasSynced, syncOn } from "../sync/tables.js";
import { MY_PAGE, entryMemories, myPages } from "./night-quotes.js";
import type { Db } from "./db.js";
import { pageTextWithout, pageWithout, pagesStored } from "./page-words.js";
import { reasonsOnRows, takeReasonsOut } from "./reasons.js";
import type { Reason } from "./reasons.js";
import type { Likeness } from "../likeness.js";
import { contentWords } from "../self/content-words.js";
import { WHOLE_ENTRY, askedOfNights, besideWithout, dreamNights, dreamWithout, dreamsChanging, quotedByReason, quotedOnPage, quotesOf, reflectionNights, reflectionWithout } from "./night-words.js";
import type { EntryLeft, NightsAsked, Quotes } from "./night-words.js";
import { ERASED_TO_KEY, REDACTED_REFLECTION, clearCandidates, erasedSoFar } from "./reflection-words.js";
import { CARD_TOMBSTONE_PREFIX, EARLIER_OF_META, clearDepositHashes, earlierHandoffOf } from "./operational.js";
import { BELIEF_SUPPORT_META_PREFIX, recountSupport } from "./wave2.js";
import { correctedOrChanged, holdCardFacts, lastRecorded } from "./joined-copies.js";
import type { MemoryRow } from "./operational.js";
import type { RemovalNote, Store } from "./index.js";

export interface OwnerRemovalRequest {
  /** Memory-bearing roots only. The archive, backups, the graph, and the removal
   *  record itself are never nameable targets — they are chased as copies (§16 G16). */
  targetId: string;
  /** `owner` at the console; `self` for the sweep that erases a chat's delete after its 24-hour hold (HD1). */
  actor: "owner" | "self";
  reason: string;
  /** Wall-clock ms, not lived days. */
  requestedAt: number;
}

export interface OwnerRemovalOutcome {
  /** Ids only — printing matches would re-leak what is being erased (§16 G15). */
  chased: string[];
  unchased: string[];
  /**
   * Surfaces the removal deliberately does NOT take, in their own words. A
   * third category on purpose: `unchased` means "could not", and reporting a
   * conversation turn the removal is leaving on principle as a failure is a
   * different lie from the silence §16 G15 forbids, not a smaller one.
   */
  leftAlone: string[];
  notes: RemovalNote[];
  /** Hidden, and their words still in the database: the chase failed. A sweep tries again. Absent at none. */
  unfinished?: string[];
  /** The words are out of the row, and a step after that is left: the record stops at `chased`, and a sweep comes back. */
  waits?: true;
}

export interface OwnerRemovalPort {
  (request: OwnerRemovalRequest): OwnerRemovalOutcome;
}

// ── the capability ──────────────────────────────────────────────────────────

/**
 * What a `Store` hands this module, and nothing else: a guarded transaction
 * runner and the two reads the chase needs.
 *
 * `ownerMutate` is the store's own seam, not a naked database handle — an
 * instrument that has stood down must refuse to destroy a memory exactly as it
 * refuses to write one (observer-mode G3), and a chase that took the database
 * directly would be the one write in the system that skipped the stance check.
 */
export type OwnerOpSite = "chaseRemoved" | "unarchiveMerged" | "unarchiveTwin";

export interface OwnerOpAccess {
  readonly dir: string;
  ownerMutate<T>(site: OwnerOpSite, fn: (db: Db) => T): T;
  /** A reading beside any write. */
  read<T>(fn: (db: Db) => T): T;
  /** Says when a piece of work has lasted long enough (`store/index.ts#Steps`). */
  over(): () => boolean;
  /** The index is owed what this write does to the rows (`store/index.ts#ERASING_META_KEY`). Inside the write. */
  oweIndex(): void;
  rawRow(id: string): MemoryRow | undefined;
  isDenied(id: string): boolean;
  /**
   * Re-index ONE row's tokens from its own prose, leaving its embedding alone.
   * The seam's only route to box 3, and deliberately the lexical half only —
   * a restore must never make a paid embedding call and must never drop a
   * vector nothing here could recompute. See `store/index.ts`'s grant for why
   * a restore has to touch box 3 at all.
   */
  reindexLexical(id: string): void;
}

const GRANTS = new WeakMap<object, OwnerOpAccess>();

/**
 * Called once, by `Store`'s constructor. Holding a `Store` does not give you
 * the capability; importing THIS file does, and that import is what the
 * caller-universality test pins (§16 G2).
 */
export function grantOwnerOps(store: object, access: OwnerOpAccess): void {
  GRANTS.set(store, access);
}

// ── the chase ───────────────────────────────────────────────────────────────

/** What the chase touched, by surface. Counts and verdicts — never contents. */
export interface ChaseReport {
  readonly id: string;
  /** Surfaces whose rows are GONE. */
  readonly removed: { surface: string; count: number }[];
  /** Surfaces stripped to a skeleton and kept, because a survivor points at them. */
  readonly neutralized: { surface: string; count: number }[];
  /** Surfaces this chase deliberately leaves whole, named so the list is honest. */
  readonly survives: string[];
  /** True when the chase found nothing left to do (a replayed or repeated chase). */
  readonly noop: boolean;
  /** One report per exact copy that went with it, in the same transaction (`joined-copies.ts`). */
  readonly copies: readonly ChaseReport[];
}

/** The archived-reason a neutralized row carries, so raw SQL reads honestly too. */
export const REMOVED_REASON = "removed-by-owner";

/** What `readNights` found: of each memory, as it stood then, which texts of the nights say it, and what is left of each. */
export interface NightsRead {
  /** The newest line of the removal record then. */
  readonly at: number;
  readonly of: ReadonlyMap<string, { readonly title: string | null; readonly body: string; readonly asked: NightsAsked }>;
}

/**
 * WHICH NIGHTS QUOTE THESE MEMORIES, asked BEFORE the write that erases them (2027-01-02), in pieces: for a phrase it
 * finds it reads the whole store, and inside the write nobody could save meanwhile. `chaseRemoved` takes the answers; a
 * night written since, or a memory that says something else by then, it asks about itself. It asks about everything
 * again when ANOTHER memory was erased in between: each would have counted the other among those that have a phrase too.
 * Not when one of those was only corrected or put away meanwhile: that is as if it had been done right after the erase.
 */
export function* readNights(store: Store, ids: readonly string[]): Generator<void, NightsRead> {
  const access = GRANTS.get(store);
  if (access === undefined) return { at: 0, of: new Map() };
  const at = lastRecorded(store);
  const over = access.over();
  const memories = ids.flatMap((id) => {
    const row = access.rawRow(id);
    return row === undefined ? [] : [{ id, title: row.title, body: row.body }];
  });
  const asked = access.read((db) => askedOfNights(store, db, memories));
  let step = asked.next();
  while (step.done !== true) {
    if (over()) yield;
    step = asked.next();
  }
  const answers = step.value;
  return { at, of: new Map(memories.map(({ id, title, body }) => [id, { title, body, asked: answers.get(id) ?? { said: new Map<string, boolean>(), cuts: new Map(), reasons: new Map<string, boolean>(), page: { said: new Map(), left: new Map() } } }])) };
}

/** Was a memory erased since, other than those it was asked for? Inside the write. */
const outOfDate = (db: Db, nights: NightsRead): boolean =>
  db.all<{ id: string }>("SELECT memory_id AS id FROM removal_record WHERE seq > ? AND stage = 'chased'", nights.at).some((r) => !nights.of.has(r.id));

/**
 * Remove one memory's box-2 state, in ONE transaction, and append the `chased`
 * stage inside it — so the record and the removal land together or not at all.
 *
 * What DIES: the edges touching it (in both directions — an erased id left in
 * the learned graph keeps CONDUCTING activation between its former neighbours,
 * §16 G14), its prospective windows, the per-session gate rows that name it,
 * and THE WORDS THEMSELVES — the body, the title, the meta and the content hash,
 * on the memory row and on every one of its version rows, and the saved text's
 * hash on the deposit rows in `events`. Before the floor
 * these were pointers at files the CLI deleted separately; the columns are the
 * content now, so blanking them IS the erase and it happens inside the same
 * transaction as the record.
 *
 * What SURVIVES, on purpose:
 *   - the removal record (canonical, append-only) and therefore the deny-list;
 *   - a `removal_tombstone` row: what the memory WAS, in flags and counts, so a
 *     removed protected element still appears in the permanent enumeration as
 *     `[removed]` rather than vanishing (scar §2.19 from the other side);
 *   - for a removed CARD, the ids of the memories it linked (meta
 *     `removal.card.<id>`, review of #429): addresses, never its name, so the
 *     night's name tally does not give the name a new card;
 *   - the memory's own row and its version rows, STRIPPED — because box 2's
 *     foreign keys make them the lineage: a survivor whose `superseded_by` or
 *     `successor_id` names this id must resolve to a named removal, never to a
 *     dangling pointer. `Store.resolve` stops at a denied id and `Store.read`
 *     refuses it by name, so the skeleton reads as `[removed by the owner]`
 *     everywhere an id is rendered, and as nothing at all anywhere else.
 *
 * `copies`: the exact copies joined to it (`joined-copies.ts#exactCopiesOf`),
 * chased the same way inside the same transaction. The caller has taken each
 * one dark; this door never chooses them.
 *
 * `says`: where sync is on or was, does a text say these (`sync/says-it.ts#likeThese`)? Asked of every night and every reason, and of
 * what sync keeps: the rows named to the others are found by it as well (`night-quotes.ts#rowsSaying`), so none is emptied here and named to nobody.
 * `missed`: what was tried before this and can't be again, for the record: whoever finishes it repeats it.
 *
 * `nights`: what `readNights` found a moment ago. Without it everything is asked here.
 *
 * It refuses outright unless the id is already dark: a chase without a record
 * is the one outcome worse than a chase that did not happen (§16 G10).
 */
export function chaseRemoved(store: Store, id: string, actor: OwnerRemovalRequest["actor"] = "owner", copies: readonly string[] = [], missed?: string, nights?: NightsRead, says?: ((text: string) => boolean) | null): ChaseReport {
  const access = GRANTS.get(store);
  if (access === undefined) {
    throw new StoreError("OWNER_OP_UNGRANTED", { id, site: "chaseRemoved" });
  }
  const all = [id, ...copies.filter((c) => c !== id)];
  for (const x of all) {
    // Not "unknown id": the id may well exist. The refusal is about ORDER —
    // the record comes first, always.
    if (!access.isDenied(x)) throw new StoreError("REMOVAL_NOT_DARK", { id: x, site: "chaseRemoved" });
  }

  // Unarchived by the pairs' unwinding: re-indexed after the commit, box 2 first.
  const unarchived: string[] = [];
  /** Read once for the memory and its copies. */
  let onRows: Reason[] | null = null;
  const one = (db: Db, id: string): ChaseReport => {
    // What the pairs' unwinding touched (v10, S6): counted for the report, and
    // the unarchived rows re-indexed after the commit, box 2 first.
    let restoredFade = 0;
    let pairsGone = 0;
    let pairsKept = 0;
    const earlier = unarchived.length;
    /** The ids a removed card linked, kept so its name is not born again (review of #429). */
    let cardLinks = 0;
    /** Cue pairs into it (v15, R3), removed with it. */
    let cuePairs = 0;
    const row = access.rawRow(id);
    const already = db.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM removal_tombstone WHERE memory_id = ?",
      id,
    );
    const noop = (already?.n ?? 0) > 0;

    const edges =
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM edges WHERE src = ? OR dst = ?", id, id)?.n ??
      0;
    const prospective =
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prospective WHERE memory_id = ?", id)?.n ?? 0;
    const gateRows =
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM gate_session WHERE ref = ?", id)?.n ?? 0;
    const versions =
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM versions WHERE memory_id = ?", id)?.n ?? 0;

    // Rows that carry nothing anyone else points at: they simply go.
    db.run("DELETE FROM edges WHERE src = ? OR dst = ?", id, id);
    db.run("DELETE FROM prospective WHERE memory_id = ?", id);
    // THE COPIES AN UPDATE MADE (2026-12-23): an update that sends no feelings copies this memory's onto the newer
    // one (`mcp/server.ts#carryFeelings`; a dream's merge does too), the words about the moment with them. Those
    // words are this memory's, so they go from every later copy; the feeling itself stays, and an older memory the
    // words came FROM keeps its own. A copy keeps the moment it was first felt and is written later, which is how it
    // is told from a feeling sent afresh. Asked before the rows below go.
    const copiedWords = blankCopiedFeelingWords(db, id) + blankSaidCopies(store, db, id);
    // v7: a feeling carries words about the moment (`carried_by`), so it goes
    // with the memory. One statement, so a `beneath_id` between two of them is
    // never left dangling mid-delete.
    db.run("DELETE FROM feelings WHERE memory_id = ?", id);
    // v9: its trait nudges go the same way — `carried_by` is words about the
    // moment. A development store that has not yet gained the table (a writer
    // open adds it) has nothing to delete.
    let copiedNudges = 0;
    if (db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'traits'")?.n) {
      copiedNudges = blankCopiedNudgeWords(db, id);
      db.run("DELETE FROM traits WHERE memory_id = ?", id);
    }
    db.run("DELETE FROM gate_session WHERE ref = ?", id);
    // v8: its return history, what the wake showed of it, and its core history
    // (a demotion's or a nomination's reason is words about it) go too. A
    // dream's change log keeps the ORDER of what the dream did, but no longer
    // names this memory: the address is blanked, never the dream's other rows.
    db.run("DELETE FROM returns WHERE memory_id = ?", id);
    db.run("DELETE FROM wake_display WHERE memory_id = ?", id);
    db.run("DELETE FROM core_events WHERE memory_id = ?", id);
    // FD1 step 2: the daily summaries of the per-turn rows keep the ids each day
    // credited for use (`core/event-rollup.ts#used`), and are kept at any age:
    // the removed id leaves them (the counts stay; they are not about it).
    for (const r of db.all<{ seq: number; payload: string | null }>(
      "SELECT seq, payload FROM events WHERE name = 'events.rolled' AND instr(payload, ?) > 0",
      id,
    )) {
      try {
        const p = JSON.parse(r.payload ?? "{}") as { used?: Record<string, unknown> };
        if (p.used === undefined || !(id in p.used)) continue;
        delete p.used[id];
        db.run("UPDATE events SET payload = ? WHERE seq = ?", JSON.stringify(p), r.seq);
      } catch {
        /* a summary that will not parse holds no list to take it from */
      }
    }
    // The deposit row(s) that recorded its saving keep their id and counts, and lose the saved text's hash (2026-12-23).
    // Asked before the hash columns below are blanked.
    const deposits = clearDepositHashes(db, id);
    // A DREAM'S JOURNAL about it (working default 2026-09-26, review of #251):
    // a dream that was SHOWN the memory, CHANGED it, or whose journal QUOTES it
    // (`likeness.ts`: word for word, or nearly) may carry its words in the
    // dream's own. The journal row stays — the dream happened, and its changes
    // stay listed — but its title and entry are replaced by a line saying they
    // were redacted; of one that only quotes it, just the sentences that do go
    // (`cut-night.ts`, 2027-01-02). Asked before the words below are blanked.
    // WHERE SYNC IS ON OR WAS, THE WHOLE TEXT GOES, and by the measure the rows were named to the others by (`says`):
    // a computer the memory never reached can't tell which sentences were its (`core/sync/INTERFACE-GAPS.md`).
    const synced = hasSynced(db);
    const its = { title: row?.title ?? null, body: row?.body ?? "" };
    const read = nights === undefined || outOfDate(db, nights) ? undefined : nights.of.get(id);
    const known = read !== undefined && read.body === its.body && read.title === its.title ? read.asked : undefined;
    let asked: Quotes | null = null;
    const quoted: Quotes = Object.assign((text: string): boolean => (synced && says != null ? says(text) : (known?.said.get(text) ?? (asked ??= quotesOf(store, db, its, all))(text))), { words: contentWords(its.body), cuts: known?.cuts ?? new Map(), whole: synced });
    // `told`: those that whoever had its words found saying it, where they never were.
    const told = nightsTold(store, id);
    const journals = redactDreamJournals(db, id, quoted, told);
    // v9: A REFLECTION that was shown it, cited it, or quotes it, the same
    // way: its entry and its share are replaced by a line saying so, and the
    // id leaves its lists. The row stays — the reflection happened.
    const reflections = redactReflections(db, id, quoted, told) + (synced ? redactWhatStillSaysIt(db, id, told, quoted) : 0);
    // The beliefs a dream proposed from it, or that became it, or that quote it (2027-01-01).
    const proposed = clearCandidates(db, (x) => x === id, quoted);
    // And each reason somebody wrote on a row that quotes it: the reason goes whole, what was decided stands (2027-01-02).
    let byReason: Likeness | null = null;
    const reasons = synced
      ? takeReasonsSaying(db, id, its.body, told, quoted)
      : takeReasonsOut((onRows ??= reasonsOnRows(db)), (why) => known?.reasons.get(why) ?? (byReason ??= quotedByReason(store, db, its, all))(why));
    // And my page, as it stands and as it stood, without the sentences that say it (`page-words.ts`).
    let onPage: Likeness | null = null;
    let pages = 0;
    const recut: PageRecut[] = [];
    for (const p of pagesStored(db)) {
      const now = pageWithout(p, (text) => {
        const left = known?.page.left.get(text);
        return left !== undefined ? left : pageTextWithout(text, (words) => known?.page.said.get(words) ?? (onPage ??= quotedOnPage(store, db, its, all))(words));
      });
      if (now === null) continue;
      p.put(now);
      pages += 1;
      if (p.is !== "day") recut.push({ was: hashText(p.body), now: hashText(now.body), stands: p.is === "page" });
    }
    // The others are sent it as it is now, and know it by the print of the one that went (`sync/page-notes.ts`).
    if (synced && recut.length > 0) store.syncStep((t) => pageRecut(t, recut.filter((c) => c.was !== c.now)));
    db.run("UPDATE dream_changes SET ref = NULL WHERE ref = ?", id);
    db.run("UPDATE dream_changes SET ref2 = NULL WHERE ref2 = ?", id);
    // v10: its contradiction pairs, and their trail — a settle's `why` is words
    // about the two memories.
    //
    // WHAT IT HAD CHANGED OR CORRECTED STAYS SO (2026-12-23; lightly held,
    // revising S6 of the review of #284). The pair keeps the two ids, `changed`
    // or `corrected`, and what an undo needs, with no words: the older memory
    // keeps its fade or stays out of recall, its label says the replacement was
    // erased, and `settle --undo` still brings it back. S6 read a removal as
    // "the correction was wrong" and put the older one back as current, so that
    // it was not stranded with no pair to undo. An erase is asked for because
    // the words should go, and says nothing about which of the two was right.
    //
    // EVERY OTHER PAIR GOES, and a standing settle is put back first, as S6 had
    // it: a fold's or a merge's (it corrected nothing: the older says it still),
    // and flags closed through it are questions again. A store without the
    // tables has nothing here.
    if (db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'contradictions'")?.n) {
      const pairs = db.all<{ id: string; state: string; via: string | null; how: string | null; holds: string | null; over: string | null; source: string }>(
        "SELECT id, state, via, how, holds, over, source FROM contradictions WHERE a = ? OR b = ?",
        id,
        id,
      );
      for (const pair of pairs) {
        if (pair.state === "settled" && pair.via === null) {
          const last = db.get<{ seq: number; detail: string }>(
            "SELECT seq, detail FROM contradiction_settles WHERE pair_id = ? AND action = 'settle' AND undone = 0 ORDER BY seq DESC LIMIT 1",
            pair.id,
          );
          let d: Record<string, unknown> = {};
          try {
            d = JSON.parse(last?.detail ?? "{}") as Record<string, unknown>;
          } catch {
            d = {};
          }
          if (last !== undefined && correctedOrChanged(pair, id)) {
            db.run("DELETE FROM contradiction_settles WHERE pair_id = ? AND seq <> ?", pair.id, last.seq);
            db.run("UPDATE contradiction_settles SET why = NULL, detail = ? WHERE seq = ?", JSON.stringify(undoOnly(d, id)), last.seq);
            pairsKept += 1;
            continue;
          }
          const fade = d["fade"] as { id?: unknown; factor?: unknown } | undefined;
          if (fade !== undefined && typeof fade.id === "string" && fade.id !== id && typeof fade.factor === "number") {
            const now = db.get<{ fade: number }>("SELECT fade FROM memories WHERE id = ?", fade.id)?.fade ?? 1;
            db.run("UPDATE memories SET fade = ? WHERE id = ?", unfade(now, fade.factor), fade.id);
            restoredFade += 1;
          }
          const archived = d["archived"];
          if (typeof archived === "string" && archived !== id) {
            db.run(
              `UPDATE memories SET archived = 0, archived_reason = NULL, updated_at = ?
                WHERE id = ? AND archived = 1 AND archived_reason = 'corrected' AND superseded_by IS NULL`,
              Date.now(),
              archived,
            );
            if ((db.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0) > 0) unarchived.push(archived);
          }
        }
        db.run("DELETE FROM contradiction_settles WHERE pair_id = ?", pair.id);
        db.run(
          `UPDATE contradictions SET state = 'unsettled', how = NULL, holds = NULL, over = NULL, via = NULL,
                  settled_day = NULL, raised_day = NULL, updated_at = ? WHERE via = ?`,
          Date.now(),
          pair.id,
        );
        db.run("DELETE FROM contradictions WHERE id = ?", pair.id);
        pairsGone += 1;
      }
    }

    // Version rows stay (a successor's predecessor pointer lives here) and lose
    // every word they held. `reason`, `version_day` and `successor_id` are
    // lineage metadata the removal has no cause to destroy, so they are left
    // alone; `learned_on` and `happened_on` go with the content, because a date
    // a memory was learned on is a fact ABOUT the removed memory.
    db.run(
      `UPDATE versions
          SET title = NULL, body = '', meta = '{}', content_hash = '',
              learned_on = '', happened_on = NULL,
              created_at = NULL, model = NULL, event_date = NULL
        WHERE memory_id = ?`,
      id,
    );
    // v12: the writer's three fields on those versions go too — when it
    // happened, who said it and what kind of thing it was are facts ABOUT the
    // removed memory. And its subject links, both ways: the memory's, and —
    // when the removed row is a card — every memory's link to it. A file
    // without the columns or the table has nothing here.
    try {
      db.run("UPDATE versions SET occurred_on = NULL, said_by = NULL, status = NULL WHERE memory_id = ?", id);
      // A REMOVED CARD STAYS REMOVED (2026-10-11, review of #429): the night's
      // name tally would otherwise give its name a new card from the very
      // memories that still say it. What is kept is the ids it linked — an
      // address, like `superseded_by` — never its name or a hash of one (§16
      // G9: a name is low-entropy). `Schemas#birthsFromNames` refuses a name
      // whose memories cover those ids.
      if (row?.type === "schema" && !noop) {
        const linked = db
          .all<{ memory_id: string }>("SELECT memory_id FROM memory_subjects WHERE subject_id = ? ORDER BY memory_id", id)
          .map((r) => r.memory_id);
        if (linked.length > 0) {
          db.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", `${CARD_TOMBSTONE_PREFIX}${id}`, JSON.stringify(linked));
          cardLinks = linked.length;
        }
      }
      db.run("DELETE FROM memory_subjects WHERE memory_id = ? OR subject_id = ?", id, id);
    } catch {
      /* a store from before v12 */
    }
    // v13's `derivations` (its comment promised this; its "same as" links,
    // S2, are deleted with either side) and v14's wave-2 tables: a removed memory's tags, its support
    // rows on either side (as a belief, and as a memory counted for one), a
    // removed card's folders, and its id in every recall turn that showed it —
    // the turn row stays (it happened), the id leaves its list, as it leaves a
    // reflection's. Ids only in all of them, but a tag is a word OF the memory.
    // A file without the tables has nothing here.
    try {
      db.run("DELETE FROM derivations WHERE child = ? OR parent = ?", id, id);
    } catch {
      /* a store from before v13 */
    }
    try {
      db.run("DELETE FROM memory_tags WHERE memory_id = ?", id);
      // The beliefs it was counted for are counted again without it (lane C),
      // and a removed belief's own count goes with it.
      const backed = db.all<{ belief_id: string }>("SELECT DISTINCT belief_id FROM belief_support WHERE memory_id = ?", id).map((r) => r.belief_id);
      db.run("DELETE FROM belief_support WHERE belief_id = ? OR memory_id = ?", id, id);
      db.run("DELETE FROM meta WHERE key = ?", `${BELIEF_SUPPORT_META_PREFIX}${id}`);
      for (const b of backed) recountSupport(store, b);
      db.run("DELETE FROM folder_projects WHERE project_id = ?", id);
      const turns = db.all<{ session_id: string; turn: number; shown: string }>(
        "SELECT session_id, turn, shown FROM recall_turns WHERE shown LIKE ?",
        `%${JSON.stringify(id)}%`,
      );
      for (const t of turns) {
        let shown: unknown;
        try {
          shown = JSON.parse(t.shown);
        } catch {
          shown = [];
        }
        const kept = Array.isArray(shown) ? shown.filter((x) => x !== id) : [];
        db.run("UPDATE recall_turns SET shown = ? WHERE session_id = ? AND turn = ?", JSON.stringify(kept), t.session_id, t.turn);
      }
    } catch {
      /* a store from before v14 */
    }
    // v15 (R3 cue learning): the words wired to it. An erased id must stop
    // being fetched by them (associate's scar §2.2, for cue pairs). Counted
    // in the report. A file without the table has nothing here.
    try {
      cuePairs = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM cue_edges WHERE memory_id = ?", id)?.n ?? 0;
      db.run("DELETE FROM cue_edges WHERE memory_id = ?", id);
    } catch {
      /* a store from before v15 */
    }
    // v16 (sync): an action kept to send, waiting or set aside is a second place its words live.
    if (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sync_refs'") !== undefined) blankWords(db, id, store.now());
    // And the reasons somebody wrote: for its own changes, and for why another memory gave way to it.
    blankReasonsOn(db, id);

    if (row !== undefined) {
      // The skeleton: an address, its family, and nothing else. Physics is
      // zeroed rather than kept — a removed memory is not a protected one, and
      // must not go on conducting, ranking or resisting anything.
      // THE TOMBSTONE SHAPE. `body = ''` AND `content_hash = ''` together are
      // what `rowTombstoned` reads, and both halves have to land: a blank body
      // beside a hash that still names words would read as a row whose words
      // went missing (`MEMORY_BODY_MISSING`) rather than as a removal, and
      // `Schemas.load`'s skip — the thing that keeps the next session starting
      // after a removal — is keyed on the pair.
      // AN EARLIER VERSION OF A HANDOFF KEEPS WHOSE IT WAS (2026-12-26): an
      // address, like `superseded_by`, so what lists removals counts it with
      // its handoff and not as a memory of its own.
      const of = earlierHandoffOf(row);
      db.run(
        `UPDATE memories
            SET novelty = NULL, relevance = 0, emotional = 0, predictive = 0, claimed = NULL,
                uses = 0, reinforced_days = 0, consolidated = 0, promoted_identity = 0,
                protected = 0, pressure = 0, last_challenged_day = NULL,
                archived = 1, archived_reason = ?, content_hash = '',
                title = NULL, body = '', meta = ?,
                learned_on = '', happened_on = NULL,
                created_at = NULL, updated_at = NULL, model = NULL, event_date = NULL,
                returns = 0, return_days = 0, first_return_day = NULL, last_return_day = NULL,
                last_dream_day = NULL, about = NULL, about_by = NULL
          WHERE id = ?`,
        REMOVED_REASON,
        of === null ? "{}" : JSON.stringify({ [EARLIER_OF_META]: of }),
        id,
      );
      try {
        db.run("UPDATE memories SET occurred_on = NULL, said_by = NULL, status = NULL WHERE id = ?", id);
      } catch {
        /* a store from before v12 */
      }
      // v14: what kind of subject it was, how a belief was born, its
      // confidence and the salience it was born with — facts ABOUT it, too.
      try {
        db.run(
          "UPDATE memories SET subject_kind = NULL, birth_route = NULL, confidence = NULL, birth_salience = NULL WHERE id = ?",
          id,
        );
      } catch {
        /* a store from before v14 */
      }
      if (!noop) {
        db.run(
          `INSERT INTO removal_tombstone
             (memory_id, type, kind, band, protected, promoted_identity, superseded_by,
              versions, edges, prospective, gate_rows, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          row.type,
          row.kind,
          row.band,
          row.protected,
          row.promoted_identity,
          row.superseded_by,
          versions,
          edges,
          prospective,
          gateRows,
          Date.now(),
        );
      }
    }

    // The actor the rest of the record names (`self` for the sweep after a chat's hold, HD1).
    const note: RemovalNote = { memoryId: id, stage: "chased", actor, ...(missed === undefined ? {} : { reason: missed }) };
    // Done already, and here again for what came of it since (`sync/deletes.ts#owesHanging`): the record says it as it was.
    store.appendRemovalRecord(note, { unless: () => noop && store.removalRecord(id).at(-1)?.stage === "complete" });

    return {
      id,
      removed: [
        { surface: "operational.edges", count: edges },
        { surface: "operational.prospective", count: prospective },
        { surface: "operational.gate_session", count: gateRows },
        ...(cuePairs > 0 ? [{ surface: "operational.cue_edges", count: cuePairs }] : []),
      ],
      neutralized: [
        { surface: "operational.memories", count: row === undefined ? 0 : 1 },
        { surface: "operational.versions", count: versions },
        ...(deposits > 0 ? [{ surface: "operational.events.deposit", count: deposits }] : []),
        ...(copiedWords > 0 ? [{ surface: "operational.feelings.copies", count: copiedWords }] : []),
        ...(copiedNudges > 0 ? [{ surface: "operational.traits.copies", count: copiedNudges }] : []),
        ...(journals > 0 ? [{ surface: "operational.dreams", count: journals }] : []),
        ...(reflections > 0 ? [{ surface: "operational.reflections", count: reflections }] : []),
        ...(proposed > 0 ? [{ surface: "operational.dream_changes", count: proposed }] : []),
        ...(reasons > 0 ? [{ surface: "operational.reasons", count: reasons }] : []),
        ...(pages > 0 ? [{ surface: "operational.page", count: pages }] : []),
        ...(pairsGone + pairsKept > 0 ? [{ surface: "operational.contradictions", count: pairsGone + pairsKept }] : []),
        ...(restoredFade + unarchived.length - earlier > 0 ? [{ surface: "operational.contradictions.restored", count: restoredFade + unarchived.length - earlier }] : []),
      ],
      survives: ["removal_record", "deny-list", "removal_tombstone", ...(cardLinks > 0 ? ["meta.removal.card"] : [])],
      noop,
      copies: [],
    };
  };
  // The memory and its joined copies, all or none.
  const report = access.ownerMutate("chaseRemoved", (db) => {
    // In this write and no other: from the moment a row is blank, the index is known to be behind it.
    access.oweIndex();
    const before = erasedSoFar(db);
    const own = one(db, id);
    const copied = all.slice(1).map((c) => one(db, c));
    // In the same write (2027-01-01): killed after it, they were left in sight, with its words.
    holdCardFacts(store, all);
    db.run("UPDATE meta SET value = ? WHERE key = ? AND value = ?", erasedSoFar(db), ERASED_TO_KEY, before);
    return { ...own, copies: copied };
  });
  for (const back of unarchived) access.reindexLexical(back);
  return report;
}

/**
 * Of a settle's trail detail, only what `reconsolidation.ts#undo` reads to put the OTHER memory back: its fade, its
 * archive, its place in the core, its own reminder, and the flags it closed. Named one by one, so nothing a settle
 * may note about the erased one is kept (days its words named, how close the two were).
 */
function undoOnly(d: Record<string, unknown>, id: string): Record<string, unknown> {
  const obj = (x: unknown): Record<string, unknown> | null => (x !== null && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
  const cut = (x: unknown): { id: string; factor: number }[] => {
    const f = obj(x);
    return f !== null && typeof f["id"] === "string" && f["id"] !== id && typeof f["factor"] === "number" ? [{ id: f["id"], factor: f["factor"] }] : [];
  };
  const fade = cut(d["fade"])[0];
  const lifts = Array.isArray(d["lifts"]) ? d["lifts"].flatMap(cut) : [];
  const core = obj(d["core"]);
  const r = obj(d["reminder"]);
  return {
    ...(fade === undefined ? {} : { fade }),
    ...(typeof d["archived"] === "string" && d["archived"] !== id ? { archived: d["archived"], ...(typeof d["archivedReason"] === "string" ? { archivedReason: d["archivedReason"] } : {}) } : {}),
    ...(core === null ? {} : { core: { band: core["band"], bandDay: core["bandDay"], lastUsedDay: core["lastUsedDay"], promoted: core["promoted"] } }),
    // Its date moved to the erased one, and went with it: an undo gives it back to the memory it came from.
    ...(r === null || typeof r["from"] !== "string" || r["from"] === id || typeof r["eventDate"] !== "string" ? {} : { reminder: { from: r["from"], to: null, eventDate: r["eventDate"] } }),
    ...(lifts.length === 0 ? {} : { lifts }),
    // When and where it was settled, for sync: a moment and ids (`sync/named.ts`).
    ...(obj(d["first"]) === null ? {} : { first: d["first"] }),
    closes: Array.isArray(d["closes"]) ? d["closes"].filter((x) => typeof x === "string") : [],
  };
}

/**
 * Take the words off every copy of memory `id`'s feelings: the same feeling (whose, emotion, the moment it was first
 * recorded, the same words) on a memory that came from this one (`cameFrom`). By the link and not by which row was
 * written first (2027-01-01): rows come in another order on each of a person's computers, and two memories that were
 * felt about in one breath, with the same words, are no copies of each other. `carried_by` goes blank; an off-wheel
 * `other_word` becomes the feeling's core ("uneasy"), never nothing: `checkFeelings` refuses `other` without a word, so
 * the next update would lose the feeling and a dream's merge would fail. Returns how many copies changed. Inside the
 * caller's transaction, with this memory's row as it was.
 */
function blankCopiedFeelingWords(db: Db, id: string): number {
  const own = db.all<{ whose: string; emotion: string; other_word: string | null; carried_by: string; created_at: number }>(
    `SELECT whose, emotion, other_word, carried_by, created_at FROM feelings
      WHERE memory_id = ? AND (carried_by <> '' OR (other_word IS NOT NULL AND other_word <> core))`,
    id,
  );
  const same = own.flatMap((f) =>
    db.all<{ rowid: number; memory_id: string }>(
      `SELECT rowid, memory_id FROM feelings
        WHERE memory_id <> ? AND whose = ? AND emotion = ? AND created_at = ? AND carried_by = ? AND other_word IS ?`,
      id,
      f.whose,
      f.emotion,
      f.created_at,
      f.carried_by,
      f.other_word,
    ),
  );
  const from = new Map([...new Set(same.map((c) => c.memory_id))].map((m) => [m, cameFrom(db, m, id)]));
  const copies = new Set(same.filter((c) => from.get(c.memory_id) === true).map((c) => c.rowid));
  for (const rowid of copies) db.run("UPDATE feelings SET carried_by = '', other_word = CASE WHEN other_word IS NULL THEN NULL ELSE core END WHERE rowid = ?", rowid);
  return copies.size;
}

/**
 * And off those another computer said it copied from `id` (`sync/made-from.ts#COPIED`). By that word alone, so it holds
 * where the memory never came: there is no feeling of its own here to know them by.
 */
function blankSaidCopies(store: Store, db: Db, id: string): number {
  return store.syncRead((t) => {
    const names = [id, ...t.otherNames(id)];
    let n = 0;
    for (const { ref, value } of keysUnder(t, COPIED)) {
      if (!value.split(" ").some((x) => names.includes(x))) continue;
      db.run(
        `UPDATE feelings SET carried_by = '', other_word = CASE WHEN other_word IS NULL THEN NULL ELSE core END
          WHERE id = ? AND memory_id <> ? AND (carried_by <> '' OR (other_word IS NOT NULL AND other_word <> core))`,
        ref, id,
      );
      n += db.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
    }
    return n;
  }) ?? 0;
}

/** What somebody else found saying it, and which part of it (`erase`'s `rows` and `parts`). */
const nightsTold = (store: Store, id: string): ReadonlySet<string> => store.syncRead((t) => namedFor(t, id)) ?? new Set<string>();

/**
 * The same for its trait nudges, which a dream's merge copies with the moment each was recorded (`dream/index.ts`): the
 * nudge stays, its words about the moment go from every later copy. Inside the caller's transaction.
 */
function blankCopiedNudgeWords(db: Db, id: string): number {
  let n = 0;
  for (const t of db.all<{ rowid: number; axis: string; toward: string; carried_by: string; created_at: number }>("SELECT rowid, axis, toward, carried_by, created_at FROM traits WHERE memory_id = ? AND carried_by <> ''", id)) {
    db.run(
      "UPDATE traits SET carried_by = '' WHERE memory_id <> ? AND axis = ? AND toward = ? AND created_at = ? AND carried_by = ? AND rowid > ?",
      id,
      t.axis,
      t.toward,
      t.created_at,
      t.carried_by,
      t.rowid,
    );
    n += db.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
  }
  return n;
}

/**
 * Every dream journal as it is without memory `id` (`night-words.ts#dreamWithout`): one that was shown it or changed it
 * loses its words whole, one that only quotes it the sentences that do. The row, its date, its state and its change
 * list stay. Returns how many journals changed. Inside the caller's transaction.
 */
function redactDreamJournals(db: Db, id: string, quotes: Quotes, told: ReadonlySet<string>): number {
  const changed = dreamsChanging(db, id);
  let n = 0;
  for (const d of dreamNights(db)) {
    const now = dreamWithout(d, id, changed.has(d.id) || told.has(d.id), quotes);
    if (now === null) continue;
    db.run("UPDATE dreams SET title = ?, journal = ? WHERE id = ?", now.title, now.journal, d.id);
    n += 1;
  }
  return n;
}

/**
 * Every reflection (v9) as it is without memory `id` (`night-words.ts#reflectionWithout`), and its entry's memory with
 * it. The row, its date and its dream stay. Returns how many changed. Inside the caller's transaction.
 */
function redactReflections(db: Db, id: string, quotes: Quotes, told: ReadonlySet<string>): number {
  let n = 0;
  for (const r of reflectionNights(db)) {
    const now = reflectionWithout(r, id, quotes, told.has(r.id));
    if (now === null) continue;
    db.run(
      "UPDATE reflections SET entry = ?, share = ?, share_state = ?, shown = ?, cites = ?, share_cites = ?, detail = ? WHERE id = ?",
      now.row.entry,
      now.row.share,
      now.row.share_state,
      now.row.shown,
      now.row.cites,
      now.row.share_cites,
      now.row.detail,
      r.id,
    );
    // THE ENTRY'S MEMORY TOO (owner ruling D4 on #256, as #251's Q6 does for
    // dream journals): the "Reflected: …" memory holds the same words the
    // record did, and names the removed id among its citations. Its words go
    // with the record's, the hash matching what is left, the id leaves
    // `meta.cites`, and its earlier versions lose their words. The row stays —
    // the reflection happened. The removal then indexes the rest (`Store#reindexSince`
    // sees that the row changed).
    if (r.entry_id !== null && r.entry_id !== id) redactEntryMemory(db, r.entry_id, id, now.entryMemory, now.linked ? null : rewrittenSince(db, r.entry_id, now.quoted ? (x) => !quotes(x) : null, told));
    n += 1;
  }
  return n;
}

/**
 * THE LAST LOOK, where sync is on or was, at the result and by no link of this computer's: every reflection's own memory,
 * as it stands once the rest is done, by what it says itself. The reflection may never have come here, or was redacted
 * for another memory and this one rewritten since (2027-01-02). Where the words aren't, by what whoever had them named.
 * Returns how many memories it still found.
 */
function redactWhatStillSaysIt(db: Db, id: string, told: ReadonlySet<string>, says: Quotes): number {
  const body = db.get<{ body: string }>("SELECT body FROM memories WHERE id = ?", id)?.body ?? "";
  let n = 0;
  for (const m of entryMemories(db)) {
    if (m.id === id) continue;
    // Its id too, whatever else of the row stays or went before.
    if (m.cites.includes(id)) db.run("UPDATE memories SET meta = json_set(meta, '$.cites', json(?)) WHERE id = ?", JSON.stringify(m.cites.filter((x) => x !== id)), m.id);
    if (m.body === REDACTED_REFLECTION) continue;
    const itself = told.has(m.id);
    const earlier = db.all<{ title: string | null; body: string }>("SELECT title, body FROM versions WHERE memory_id = ? AND body <> ?", m.id, REDACTED_REFLECTION);
    const was = earlier.some((v) => says(`${v.title ?? ""}\n${v.body}`)) || (earlier.length > 0 && (itself || told.has(m.reflection) || told.has(partOf("before", m.id))));
    const name = body === "" && told.has(partOf("title", m.id));
    const all = m.cites.includes(id) || says(m.body);
    if (!all && !itself && !was && !name && !says(m.title ?? "")) continue;
    // Only its reflection named: the text was found clean. Its title can't be asked here, and stays if it was rewritten too.
    const since = itself || told.has(m.reflection) ? rewrittenSince(db, m.id, null, told) : null;
    redactEntryMemory(db, m.id, id, WHOLE_ENTRY, all || (itself && since === null) ? null : { title: name ? false : since === null ? !told.has(m.reflection) && !says(m.title ?? "") : since.title });
    n += 1;
  }
  return n;
}

/**
 * The reasons that say it, where sync is on or was: on rows, and in sync's own note of why a memory is out. By the words,
 * and only where they aren't here by the rows that were named. What was decided stands. Returns how many.
 */
function takeReasonsSaying(db: Db, id: string, body: string, told: ReadonlySet<string>, says: Quotes): number {
  const pages = body === "" && told.has(partOf("why", MY_PAGE)) ? myPages(db) : [];
  const named = (of: string): boolean => body === "" && (told.has(partOf("why", of)) || pages.includes(of));
  const go = everyReason(db).filter((r) => r.of !== id && (named(r.of) || says(r.why)));
  for (const r of go) r.takeOut();
  return go.length;
}

/**
 * With sync on: what of it has the person rewritten since, so that what it says now isn't what was found? That stays, on
 * every computer alike; the title and the text each by itself. `clean` asks them, where the erased words are here to ask
 * with. Where they never were (`nightsTold`), all goes if whoever had them found them in it as it stands here (the memory
 * is named too, `sync/deletes.ts#namesHere`).
 */
function rewrittenSince(db: Db, entryId: string, clean: ((text: string) => boolean) | null, told: ReadonlySet<string>): Kept | null {
  if (!syncOn(db)) return null;
  const now = db.get<{ title: string | null; body: string }>("SELECT title, body FROM memories WHERE id = ?", entryId);
  const was = db.all<{ title: string | null; body: string }>("SELECT title, body FROM versions WHERE memory_id = ?", entryId);
  // Named for what it said before: what it says now was written after that, whether or not the earlier wording came here.
  const before = told.has(partOf("before", entryId));
  if (now === undefined || (!before && was.every((v) => v.body === now.body))) return null;
  if (clean !== null) return clean(now.body) ? { title: clean(now.title ?? "") } : null;
  if (told.has(entryId)) return null;
  return { title: before ? !told.has(partOf("title", entryId)) : was.some((v) => v.title !== null) && was.every((v) => v.title !== now.title) };
}
/** Its text stays, and its title if this says so. */
interface Kept {
  readonly title: boolean;
}

/** One reflection entry's memory: its words as `without` leaves them, the removed id out of its citations, its versions' words blank. `kept`: what was written there since, and stays. */
function redactEntryMemory(db: Db, entryId: string, removedId: string, without: (title: string | null, body: string) => EntryLeft, kept: Kept | null): void {
  const row = db.get<{ meta: string; title: string | null; body: string }>("SELECT meta, title, body FROM memories WHERE id = ?", entryId);
  if (row === undefined || row.body === "") return;
  const now = without(row.title, row.body);
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(row.meta) as Record<string, unknown>;
  } catch {
    meta = {};
  }
  if (Array.isArray(meta["cites"])) meta["cites"] = (meta["cites"] as unknown[]).filter((x) => x !== removedId);
  if (kept !== null) db.run("UPDATE memories SET title = ?, meta = ? WHERE id = ?", kept.title ? row.title : now.title, JSON.stringify(meta), entryId);
  else db.run("UPDATE memories SET title = ?, body = ?, content_hash = ?, meta = ? WHERE id = ?", now.title, now.body, hashText(now.body), JSON.stringify(meta), entryId);
  db.run(
    "UPDATE versions SET title = NULL, body = ?, content_hash = ?, meta = '{}' WHERE memory_id = ?",
    REDACTED_REFLECTION,
    hashText(REDACTED_REFLECTION),
    entryId,
  );
  // What hangs on it was said of it, in its words as often as not: a feeling a dream recorded, the nightly tags.
  for (const table of ["feelings", "traits", "memory_tags"] as const) {
    if (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", table) === undefined) continue;
    if (table === "memory_tags") {
      for (const t of db.all<{ tag: string }>("SELECT tag FROM memory_tags WHERE memory_id = ?", entryId)) if (now.goes(t.tag)) db.run("DELETE FROM memory_tags WHERE memory_id = ? AND tag = ?", entryId, t.tag);
      continue;
    }
    for (const f of db.all<{ id: string; carried_by: string; core?: string; other_word?: string | null }>(`SELECT * FROM ${table} WHERE memory_id = ?`, entryId)) {
      const left = besideWithout(f, now);
      if (left === f) continue;
      if (table === "feelings") db.run("UPDATE feelings SET carried_by = ?, other_word = ? WHERE id = ?", left.carried_by, left.other_word ?? null, f.id);
      else db.run("UPDATE traits SET carried_by = ? WHERE id = ?", left.carried_by, f.id);
    }
  }
  // Who was last with one of its tags: the tag is in the key. Also where it was reworded since and the new text stays:
  // nobody can say here which of the two a tag or a feeling was of.
  const tags = `last.mark.tags.${entryId}.`;
  if (hasSynced(db)) db.run("DELETE FROM sync_state WHERE substr(key, 1, ?) = ?", tags.length, tags);
  if (kept !== null) return;
  // v12: its subject links said which cards the words named: those it no longer names go with them.
  try {
    const says = `${now.title ?? ""}\n${now.body}`.toLowerCase();
    for (const s of db.all<{ id: string; title: string | null }>("SELECT s.subject_id AS id, m.title FROM memory_subjects s LEFT JOIN memories m ON m.id = s.subject_id WHERE s.memory_id = ?", entryId)) {
      if (now.body === REDACTED_REFLECTION || s.title === null || !says.includes(s.title.toLowerCase())) db.run("DELETE FROM memory_subjects WHERE memory_id = ? AND subject_id = ?", entryId, s.id);
    }
  } catch {
    /* a store from before v12 */
  }
}

// ── the repair ──────────────────────────────────────────────────────────────

/**
 * The archive reason `sleep/dedup.ts` writes when it merges a duplicate. It is
 * spelled here rather than imported because `store/` sits BELOW `sleep/` and
 * must not depend on it; `test/store.test.ts` pins the two spellings equal, so
 * a rename cannot silently make this door match nothing.
 */
export const MERGED_ARCHIVE_REASON = "merged";

/** The durable name a restore appends. Registered in the dashboard's vocabulary. */
export const UNMERGE_EVENT = "memory.unmerged";

/** What a restore did, in ids and counts. Never a body (§5 G10). */
export interface UnmergeRecord {
  readonly event: typeof UNMERGE_EVENT;
  readonly day: number;
  /** The row put back on its feet. */
  readonly candidateId: string;
  /** What it had been merged into, read from the durable merge record. Null
   *  when no merge event survives the retention window — the archive reason
   *  still says `merged`, and the restore is still the right answer. */
  readonly originalId: string | null;
  /** The lived day the merge was recorded on. */
  readonly mergedOnDay: number | null;
  /**
   * The use the merge credited to the original — and which this restore
   * deliberately LEAVES STANDING. Taking it back would rewrite a physics count
   * whose band may already have been materialized and whose crossing may
   * already be a durable row, in order to undo a single use. Recording the
   * number here is what makes the credit auditable without touching it.
   */
  readonly usesDelta: number | null;
}

export interface UnmergeReport {
  readonly id: string;
  readonly record: UnmergeRecord;
  /** True when the row was already live: a repeated repair changes nothing. */
  readonly noop: boolean;
}

/**
 * Put back a row the dedup pass archived as a duplicate — the repair half of
 * the finding in `sleep/NOTES.md` §12 (probe H).
 *
 * It lives on this seam, beside the chase, for the same structural reason:
 * holding a `Store` gives you no way to un-archive anything, and the
 * caller-universality test pins who may import this file at all. The store's
 * public surface has no general `unarchive`, and it must not grow one — a
 * pruned row, a revised predecessor and a removed row are all archived, and
 * each is archived for a reason a repair tool has no business reversing. This
 * door undoes exactly ONE reason and refuses every other by name.
 *
 * The refusals, in order: no capability; a removed id (the deny-list answers
 * before anything else); an unknown id; a row with a successor (restoring it
 * would put two live versions in one revision chain); an archive reason that
 * is not the merge's.
 *
 * **Box 3 is re-indexed, and the reason is a moving target.** On master as this
 * was written, `archive()` left box 3 alone — no deindex, no vector drop — so a
 * restore needed nothing. That stops being true the moment `archive()` starts
 * DEINDEXING, which PR #64 (`overnight/df-live-rows`) adds so document frequency
 * is counted over live rows; whichever of the two lands second would otherwise
 * leave this door restoring a row that is live, listed in `beliefs(entity)`, and
 * invisible to lexical recall. So the restore calls `access.reindexLexical`
 * unconditionally: on today's master that rewrites the same `doc_tokens` rows
 * the id already had, and after #64 it is the only thing standing between the
 * repair and a half-restored belief. The EMBEDDING is untouched in both worlds —
 * `indexDoc` writes a vector only when handed one, and it is not handed one —
 * because a repair that made a paid embedding call, or dropped a vector nothing
 * here can recompute, would be a worse bug than the one it is fixing.
 *
 * What the restore does NOT do is erase the merge: the `sleep.merged.<id>` meta record and the `memory.merged`
 * event both stay exactly where they are, and `memory.unmerged` is appended
 * beside them. Constitution 7: the history is the point, and a repair that
 * tidied away the evidence of the bug would be the same class of mistake as
 * the bug.
 */
export function unarchiveMerged(store: Store, id: string): UnmergeReport {
  const access = GRANTS.get(store);
  if (access === undefined) {
    throw new StoreError("OWNER_OP_UNGRANTED", { id, site: "unarchiveMerged" });
  }
  if (access.isDenied(id)) throw new StoreError("REMOVED", { id, by: "owner" });
  const row = access.rawRow(id);
  if (row === undefined) throw new StoreError("ID_UNKNOWN", { id });
  if (row.superseded_by !== null) {
    throw new StoreError("UNMERGE_SUPERSEDED", { id, successor: row.superseded_by });
  }
  if (row.archived === 1 && row.archived_reason !== MERGED_ARCHIVE_REASON) {
    throw new StoreError("UNMERGE_NOT_A_MERGE", { id, reason: row.archived_reason });
  }

  const report = access.ownerMutate("unarchiveMerged", (db) => {
    const noop = row.archived === 0;
    const merge = db.get<{ day: number; payload: string | null }>(
      `SELECT day, payload FROM events
        WHERE name = 'memory.merged' AND ref = ?
        ORDER BY seq DESC LIMIT 1`,
      id,
    );
    const payload = readMergePayload(merge?.payload ?? null);
    const record: UnmergeRecord = {
      event: UNMERGE_EVENT,
      day: store.livedDay(),
      candidateId: id,
      originalId: payload.originalId,
      mergedOnDay: merge?.day ?? null,
      usesDelta: payload.usesDelta,
    };
    // ALREADY LIVE: say so, and write NOTHING. A `memory.unmerged` row appended
    // here would read "the owner put this back" about a restore that never
    // happened — a durable lie in the one log the owner is asked to trust. The
    // CLI's own loop skips live rows, and that is not a substitute for this
    // door being honest by itself.
    if (noop) return { id, record, noop };

    db.run(
      "UPDATE memories SET archived = 0, archived_reason = NULL, updated_at = ? WHERE id = ?",
      store.now(),
      id,
    );
    // Recorded inside the same transaction, and latched on the id, so a second
    // `--apply` over the same store writes nothing at all (§5 G3).
    store.appendEvent({
      name: UNMERGE_EVENT,
      day: record.day,
      ref: id,
      dedupKey: `${UNMERGE_EVENT}:${id}`,
      payload: { ...record },
    });
    return { id, record, noop };
  });

  // Box 2 first, box 3 after the commit — the same order `Store.put`,
  // `revise` and `supersede` use (`index.ts`: `this.mutate(...)` then
  // `indexOne`). Box 3 is the rebuildable box; indexing inside box 2's
  // transaction would be the one write in the system that inverted that order,
  // and a re-index that ran and then rolled back would leave the index ahead of
  // the row rather than behind it.
  if (!report.noop) access.reindexLexical(id);
  return report;
}

/** Ids and numbers out of the merge record's JSON, or nulls. Never throws. */
function readMergePayload(raw: string | null): {
  originalId: string | null;
  usesDelta: number | null;
} {
  if (raw === null) return { originalId: null, usesDelta: null };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      originalId: typeof parsed["originalId"] === "string" ? parsed["originalId"] : null,
      usesDelta: typeof parsed["usesDelta"] === "number" ? parsed["usesDelta"] : null,
    };
  } catch {
    return { originalId: null, usesDelta: null };
  }
}

// ── the twin cards' undo (2026-10-22) ───────────────────────────────────────

/**
 * The archive reason `schemas/`'s twin pass writes (`Schemas#mergeTwinCards`,
 * `TUNABLES.TWIN_REASON`), spelled here because `store/` sits below
 * `schemas/`; a test pins the two equal. Not the dedup pass's `merged`: the
 * two doors each undo exactly one reason.
 */
export const CARD_TWIN_ARCHIVE_REASON = "card-twin";

/** Where the twin pass records the card each twin stands under (`schemas/index.ts#TWIN_PREFIX`), pinned equal by the same test. */
export const TWIN_RECORD_PREFIX = "schemas.twin.";

export interface UntwinReport {
  readonly id: string;
  /** The card it stood under, from the pass's record; null when no record survives. */
  readonly keep: string | null;
  /** True when the card was already live: a repeated undo changes nothing. */
  readonly noop: boolean;
}

/**
 * Put back a card the twin pass archived — the owner's undo of a merge that
 * only archived (`counterparts dream --undo-twins`). Beside `unarchiveMerged`
 * for the same reason: the store has no general un-archive, and this door
 * undoes ONE reason and refuses every other by name (`UNTWIN_NOT_A_TWIN`), a
 * removed id first (`REMOVED`). In one transaction it brings the card back
 * and marks its record `undone`; the record itself stays (constitution 7).
 * Its tokens are re-indexed after the commit, as the merge door's are. A
 * long-lived `Schemas` takes the card back in at its next `adopt`.
 */
export function unarchiveTwin(store: Store, id: string): UntwinReport {
  const access = GRANTS.get(store);
  if (access === undefined) throw new StoreError("OWNER_OP_UNGRANTED", { id, site: "unarchiveTwin" });
  if (access.isDenied(id)) throw new StoreError("REMOVED", { id, by: "owner" });
  const row = access.rawRow(id);
  if (row === undefined) throw new StoreError("ID_UNKNOWN", { id });
  const key = `${TWIN_RECORD_PREFIX}${id}`;
  if (row.archived === 1 ? row.archived_reason !== CARD_TWIN_ARCHIVE_REASON : store.getMeta(key) === undefined) {
    throw new StoreError("UNTWIN_NOT_A_TWIN", { id, reason: row.archived_reason });
  }
  const report = access.ownerMutate("unarchiveTwin", (db) => {
    const raw = db.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)?.value;
    let rec: Record<string, unknown> = {};
    try {
      rec = raw === undefined ? {} : (JSON.parse(raw) as Record<string, unknown>);
    } catch {
      rec = {};
    }
    const keep = typeof rec["keep"] === "string" ? rec["keep"] : null;
    // ALREADY LIVE: nothing to un-archive, but the owner's undo still stands
    // on the record (review of #593), so the twin pass never archives it again.
    if (row.archived === 0) {
      if (raw !== undefined && typeof rec["undone"] !== "string") {
        db.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, JSON.stringify({ ...rec, undone: store.today() }));
      }
      return { id, keep, noop: true };
    }
    db.run("UPDATE memories SET archived = 0, archived_reason = NULL, updated_at = ? WHERE id = ?", store.now(), id);
    db.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, JSON.stringify({ ...rec, undone: store.today() }));
    return { id, keep, noop: false };
  });
  if (!report.noop) access.reindexLexical(id);
  return report;
}
