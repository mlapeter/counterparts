/**
 * THE DESTRUCTION PATH. It lives here, in the owner's console, and nowhere else.
 *
 * `src/core/store/owner-op-seam.ts` declares `OwnerRemovalPort` as TYPES ONLY —
 * the store exports no delete, no unlink, no rm, and that absence is the
 * enforcement (§5 G2, §16 G1). This file is the one implementation. A test in
 * `test/cli.test.ts` walks the import graph and fails if any core module, any
 * other adapter, or anything a model can reach imports it. **That test failing
 * is the point**: it is the caller-universality check the contract asks for
 * (§16 G2, earned-mechanism #14).
 *
 * The order below is not style. Every step is a crash point, and at every one of
 * them the memory is either fully alive, or dark AND RECORDED (§16 G10–G11):
 *
 *   1. **Validate the target.** Memory-bearing roots only (§16 G16). The
 *      archive, the backups, the graph and the removal record itself are never
 *      nameable, so a typo cannot point removal at the record of removal.
 *   2. **Read everything that must be read, BEFORE anything is chased** (§16
 *      G13). v1 named this bug by making it: chasing copies first left every
 *      span unidentifiable, so the contamination scan had nothing to match on.
 *      The scan returns **ids only** — printing the matches would re-leak
 *      exactly what is being erased (§16 G15).
 *   3. **`requested`.** If the record cannot be written, NOTHING MOVES. A
 *      removal that happened without a record is the one outcome worse than a
 *      removal that did not happen.
 *   4. **`dark`.** From this moment `Store.deniedIds()` contains the id, and
 *      every consumer that consults it — recall, sleep, associate, prospective,
 *      the cache rebuild — skips it. A restored backup or a stray copy cannot
 *      quietly resurrect it; the stray is skipped and LOGGED, never deleted
 *      (§16 G12).
 *   5. **Chase**, then `chased`, then `complete`. Whatever could not be chased
 *      is REPORTED, never silently dropped (§16 G15: no silent partial success).
 *      The raw-capture buffer under `spans/` is chased here, because it is
 *      `remember/`'s state machine and not this module's to unlink; box 2 (the
 *      row, its BODY and every archived version's body, its edges, its
 *      prospective windows, the gate rows that name it, the hash on its
 *      deposit rows, and its own content pointers; `origin_ref` stays) by `chaseRemoved` on the store's owner-op seam, which
 *      appends the `chased` stage inside its own transaction; box 3 by
 *      `Store#reindexSince`, which takes out every denied id. *(Until the floor — schema
 *      v6, 2026-09-20 — there was a box 1 to chase here as well: the memory's
 *      prose file and every archived version file. The words are columns now,
 *      so they go with the row, in one transaction; see `reclaim` below for
 *      what that costs.)*
 *
 * The record carries no body and no content hash (§16 G9, scar §2.20): a hash of
 * low-entropy content is brute-forceable, which would make the record of a
 * removal a leak of the thing removed.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// The span buffer's OWN scope-directory function, imported rather than
// re-derived: `spans/<keyFor(scope)>/` is `remember/`'s layout, and a second
// copy of that arithmetic living in the destruction path is how a report starts
// naming a file that does not exist.
import { clearCarries } from "../../core/recall/session.js";
import { SpanBuffer, keyFor } from "../../core/remember/index.js";
// The buffer's own destruction seam — the second VALUE import this file makes
// from core, and pinned by the same caller-universality test as the first. The
// strike is `remember/`'s because `spans/` is `remember/`'s state machine: an
// `rmSync` from here would race a claim renaming the file aside, which is the
// one state spec §2 G6 forbids (cli/INTERFACE-GAPS §9, closed 2026-09-05).
import { strikeSpans } from "../../core/remember/owner-strike-seam.js";
// The journal's markdown copy is a SURFACE (F6): a derived file under
// `<store>/journal/` holding an episode's words. `syncJournalCopy` is imported
// rather than an `rmSync` from here for the same reason `strikeSpans` is — the
// directory belongs to `self/`, and the invariant it keeps ("a file exists
// exactly when a live episode row does") is what makes the chase provable.
import { journalFilesFor, syncJournalCopy } from "../../core/self/journal-file.js";
import { forgetCards, forgetErased } from "../../core/dream/index.js";
import { NO_MENTIONS, findMentions } from "../../core/self/mentions.js";
import type { Mentions } from "../../core/self/mentions.js";
import { readStoredPage } from "../../core/self/page.js";
import { daySummaries } from "../../core/self/writer.js";
import { FILES_OWED_KEY, drain, indexOwedSince, indexTerms, paths, rowTombstoned } from "../../core/store/index.js";
import { foldWal, isLocked, openDb } from "../../core/store/db.js";
import { pastRound, walRound } from "../../core/store/write-ahead.js";
import type { BesideRounds, ChasedUnsaid, FilesMark } from "../../core/removal-hold.js";
import { BESIDE_OVERDUE_MS, CLAIM_LEASE_MS, absentUnsaid, askedNow, besideWaiting, chasedUnsaid, claimHold, claimUnfinished, dueHolds, filesOwed, filesWaiting, heldCopies, nextHoldAt, noteBeside, owingToSync, noteFilesDue, removalRefusal, saidElsewhere, unfinishedErases } from "../../core/removal-hold.js";
import { ASKED_NOW, DELETE_KEY, ELSEWHERE_FOR_GOOD, HELD_ERASE_WHY, SYNC_BESIDE, eraseDrafts, forgetWords, holdDraftsSince, keysUnder, namesOf, onAccount, owesFiles, syncIsOn, tellingHolds } from "../../core/sync/delete-state.js";
import { emptyPagesNamed } from "../../core/sync/page-named.js";
import { eraseAbsent, nameWhatSays, namesHere, noteSaidAlso, rowsTaken, settleDeletes } from "../../core/sync/deletes.js";
import { noteEnded } from "../../core/sync/named.js";
import { everyReason, hasSynced } from "../../core/sync/tables.js";
import { changedSince, emptyQuoted, landWaiting, rowsSay, sendAfter } from "../../core/sync/quoted.js";
import { likeThese, type Saying } from "../../core/sync/says-it.js";
import { lookForUntold } from "../../core/sync/untold.js";
import { nightTexts } from "../../core/store/night-quotes.js";
import type {
  EraseMark,
  Steps,
  ProseDoc,
  OwnerRemovalOutcome,
  OwnerRemovalRequest,
  RemovalNote,
  Store,
} from "../../core/store/index.js";
// The one VALUE imported from the seam, and the reason the caller-universality
// test pins this file AND that one: `chaseRemoved` is the box-2 half of the
// destruction path. It is reachable by importing the seam on purpose, never by
// holding a `Store` (INTERFACE-GAPS §1, closed 2026-08-25).
import { chaseRemoved, readNights } from "../../core/store/owner-op-seam.js";
import type { NightsRead } from "../../core/store/owner-op-seam.js";
import { exactCopiesOf, holdCardFacts, lastRecorded, otherWordsOf } from "../../core/store/joined-copies.js";
import type { OtherWords } from "../../core/store/joined-copies.js";
import { chaseSidebarStatus } from "../sidebar-chase.js";
import { OWNER_ITEMS_KEY, forgetOwedItems } from "../../core/counterpart-wake-shape.js";
import { clearStaleWake } from "../../core/self/index.js";

export interface RemovalPlan {
  readonly targetId: string;
  readonly valid: boolean;
  readonly reason: "ok" | "unknown-id" | "not-memory-bearing" | "already-removed" | "is-the-self-page" | "deleted-with-its-handoff";
  /** IDS ONLY. Other memories whose text overlaps the doomed content (§16 G15). */
  readonly contamination: readonly string[];
  /** What the chase will visit, by surface name. Counts, never contents. */
  readonly surfaces: { readonly surface: string; readonly count: number }[];
  /**
   * The SEVENTH surface: `remember/`'s raw capture buffer. Always present, in
   * all three states — a surface that is silent when it is empty is exactly the
   * silent partial success §16 G15 forbids. Since 2026-09-05 `held` is CHASED,
   * through `remember/`'s own strike seam, and `unknown` is the one state that
   * still lands in `unchasable`.
   */
  readonly spans: SpanSurface;
  /**
   * The chase key, carried from the plan to the run so the strike does not have
   * to re-derive it after the prose is gone. Hashes and a scope — never the
   * body, which stays a local in `planRemoval` and reaches the seam only as a
   * predicate the caller closes over.
   */
  readonly spanChase: SpanChase;
  /** Surfaces this implementation cannot reach — named, never implied. */
  readonly unchasable: readonly string[];
  /**
   * Lines this removal LEAVES on purpose, said in their own words. Not
   * `unchasable`: nothing failed, and filing them under "dark via the deny-list"
   * described a conversation turn as though it had an id and a tombstone
   * (review F6).
   */
  readonly leftAlone: readonly string[];
  /**
   * WHERE ELSE IT IS MENTIONED (DEL1, 2026-12-10, `self/mentions.ts`): my
   * page's sentences, chapter summaries and handoffs that mention it, by
   * place and sentence key. Read with the rest (§16 G13): after the removal
   * its words are gone and only its id can find them.
   */
  readonly mentions: Mentions;
  /**
   * EXACT COPIES JOINED TO IT (2026-12-23, `store/joined-copies.ts`): the same
   * sentence, saved again elsewhere and joined by the night. They go with it,
   * each with a plan of its own for what lies outside the database.
   */
  readonly copies: readonly RemovalPlan[];
  /** Its reminder date, or null. */
  readonly reminder: string | null;
  /** Memories that hold its words, or may, and STAY: named by id and why, never taken. */
  readonly otherWords: readonly OtherWords[];
}

/**
 * `held` — a line under `spans/` carries this memory's words, right now, checked.
 * `unknown` — this console cannot rule it out, and says which way it is blind.
 * `not-applicable` — checked, and there is nothing of this memory there.
 */
export type SpanState = "held" | "unknown" | "not-applicable";

export interface SpanSurface {
  readonly surface: "spans";
  readonly state: SpanState;
  /** Store-RELATIVE, and only when one can be named. Never an absolute path. */
  readonly path: string | null;
  /** Lines the strike will take, counted at plan time. Zero unless `held`. */
  readonly count: number;
  /**
   * OTHER lines under `spans/` that quote these words without being this
   * memory's own capture — the conversation turn in which they were said,
   * still waiting to be interpreted. They are LEFT, on purpose: a conversation
   * span is many turns joined, belongs to no single memory, and striking it
   * because one memory quoted it would destroy material nobody named. Counted
   * and disclosed rather than passed over in silence (§16 G15).
   */
  readonly echoes: number;
  /**
   * HOW the memory's own line was identified — printed, because the two are not
   * equally strong and a reader deciding whether to confirm deserves to know
   * which one is about to run (review F4). `hash` is the identity the mint
   * recorded. `content` is a jot whose FULL text equals the doomed body.
   */
  readonly matchedBy: "hash" | "content" | "none";
  /**
   * The scope-unknown content case, refused rather than performed (review F4).
   * A migrated row carries `origin: { ref }` and NO scope, so a content chase
   * would have to visit every project on the machine. These are the jot lines
   * that would have matched, named as files and counts — no text, no strike —
   * so the owner can look and decide. `--strike-by-content-across-scopes`
   * performs it.
   */
  readonly candidates: readonly { readonly file: string; readonly lines: number }[];
  /** The whole sentence the console prints, and the `unchasable` entry when it is one. */
  readonly line: string;
}

/**
 * How the buffer is addressed. `hashes` is the chase BY IDENTITY — the span
 * hash the mint recorded in the memory's prose meta (`origin.spanHash`), plus
 * every `own: true` coverage mark for its `origin_ref`, which is what makes the
 * chase work on rows minted before that meta key existed. `byContent` says the
 * console had no hash and will match on the doomed body instead.
 */
export interface SpanChase {
  readonly scope: string | null;
  readonly hashes: readonly string[];
  /** True when the strike will match on the body. EXACT-LINE equality on a jot,
   *  never a substring, and never outside `scope` unless the owner passed
   *  `--strike-by-content-across-scopes` (review F4). */
  readonly byContent: boolean;
}

/** What `planRemoval` was told the owner asked for. */
export interface PlanOptions {
  /**
   * The owner's explicit say-so for the one chase this console refuses by
   * default: matching a body across EVERY scope on the machine, for a row whose
   * provenance never recorded which project it came from.
   */
  crossScopeContent?: boolean;
  /** How many episodes the journal-echo check reads. Injectable so a test can
   *  prove the bound is REPORTED rather than silent. */
  echoScanMax?: number;
  /** This plan is a joined copy's, inside another's: it looks for no copies of its own. */
  asCopy?: boolean;
  /** An erase cut short after `dark`, being finished (`unfinishedErases`): its id is denied already, and its words are still here. */
  finish?: boolean;
  /** Nobody reads this plan, as in a sweep: what only tells a person where else it is said is left out. Each part of that reads the whole memory. */
  unread?: boolean;
}

export interface RemovalOptions extends PlanOptions {
  /** Wall-clock, not lived days: a week away must still be a week of second
   *  thoughts (§16's note on the released ceremony). */
  now?: () => number;
  onEvent?: (name: string, data: Record<string, string | number | boolean | null>) => void;
  /** HD1: the caller (the hold sweep) has already claimed this held memory (`claimHold`). */
  claimed?: boolean;
  /** The sweep does the files itself, once for several (`sweepSteps`): how this one's record is finished then. */
  later?: Later[];
  /** `false`: never wait for a file somebody else has open. A server's, whose one thread is everybody's. */
  wait?: boolean;
  /** Told of each step after the blanking as it begins (`AFTER`), and `done` after the last. A test's. */
  onStep?: (step: string) => void;
}

/** One erase of a sweep's: what it blanked, which steps could not be done, and how its record is finished, given what is left at the end. Returns how many surfaces went unchased. */
interface Later {
  readonly ids: readonly string[];
  readonly left: readonly Left[];
  /** `files`: they are written anew later, by the caller. */
  readonly finish: (left: readonly Left[], files?: boolean) => number;
}

/** Everything `planRemoval` can say instead of `ok`. */
export type RemovalRefusal = Exclude<RemovalPlan["reason"], "ok">;

/**
 * IS THIS ID REMOVABLE AT ALL — step 1 on its own. Moved to
 * `core/removal-hold.ts` (HD1, 2026-11-04) so a chat's hold and this console
 * ask one question; re-exported here for the console's own callers. A HELD id
 * is removable: `--confirm` and the sweep finish it.
 */
export { removalRefusal };

/** Has this row been erased already? */
function gone(store: Store, id: string): boolean {
  const row = store.row(id);
  return row === undefined || rowTombstoned(row);
}

/**
 * A memory's words for the erase: its prose, or — when it is on a HOLD, which
 * the deny-list refuses by name — the same prose read through the hold
 * (`Store.heldProse`). Null when neither reads: the prose is already gone.
 */
function doomedProse(store: Store, id: string): ProseDoc | null {
  try {
    return store.readProse(id);
  } catch {
    return store.heldProse(id) ?? store.unfinishedProse(id);
  }
}

/**
 * The one state still unreachable, in the same words wherever it is reported.
 * Kept as a constant for the reason it was written as one: a blind spot
 * described two different ways in two places is a blind spot nobody can grep.
 */
const SPANS_BLIND =
  "this removal did not reach it, and a later backup would copy it (export would not).";

/**
 * The journal surface's own blind sentence, for the same reason `SPANS_BLIND`
 * is one: a directory that still holds the words after a chase said it was
 * clean is a fact the owner must be handed, in the same words wherever it is
 * printed. (It is no longer in the backup set — see `olderCopiesNote` — so the
 * sentence is about this store's own disk, not about future copies.)
 */
const JOURNAL_STILL_THERE =
  "journal/ — it is a derived copy, and deleting that file by hand loses nothing";

/**
 * WHAT A REMOVAL CANNOT REACH: the copies already on disk.
 *
 * F6 did not create this gap — every snapshot has always held whatever the
 * store held when it was taken — but it changed its severity by a wide margin
 * and nothing said so (f6f7 review MAJOR-5). A removed memory inside an old
 * snapshot's DATABASE is a file somebody must know to open; the same words in
 * an old snapshot's `journal/*.md` are a grep hit, a Spotlight result, a synced
 * folder's problem.
 *
 * Two things make this sentence honest rather than alarming, and both are said:
 * snapshots taken FROM TODAY carry no `journal/` at all (it left the backup set
 * in the same change), and a snapshot is the owner's own file to delete.
 *
 * It names the DEFAULT snapshot directory and counts what is in it. The console
 * reads no host configuration, so a configured `snapshots.dir` is not visible
 * from here — the sentence says so rather than implying the default is the
 * whole story.
 */
function olderCopiesNote(storeDir: string): string {
  const snapshots = join(storeDir, "..", "snapshots");
  let copies = 0;
  try {
    copies = readdirSync(snapshots).length;
  } catch {
    /* none, or not readable from here: the sentence still holds */
  }
  return (
    `snapshots and backups TAKEN BEFORE TODAY still hold these words, and the journal ones hold them as plain markdown` +
    (copies === 0
      ? ` — none in the default location (${relative(storeDir, snapshots)}), and a location set in your host configuration is not visible from this console.`
      : ` — ${copies} cop${copies === 1 ? "y" : "ies"} in the default location (${relative(storeDir, snapshots)}), plus anywhere else you have taken one.`) +
    " A removal does not reach into them; they are yours to delete. Snapshots taken from today carry no journal/ at all."
  );
}

/**
 * Every `*.jsonl` under a directory — the live streams and the claims beside
 * them — AND every `*.jsonl.striking` aside (review F1).
 *
 * An aside is a crashed strike's survivors, and it sits off every path the
 * buffer itself reads. Missing it here meant a later `remove` reported "not
 * applicable" while the words were on disk and `backup` copied them — the
 * silent partial success this whole surface exists to prevent. The strike's own
 * recovery pass folds any aside back before it runs, so naming it here is not
 * a promise the chase cannot keep.
 */
function jsonlUnder(root: string): string[] {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (at: string): void => {
    for (const name of readdirSync(at).sort()) {
      const full = join(at, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".jsonl") || name.endsWith(".jsonl.striking")) out.push(full);
    }
  };
  walk(root);
  return out;
}

/**
 * Does this file hold a line of this memory? BY HASH first — the identity the
 * mint recorded — and by the doomed TEXT only as the fallback for a row minted
 * before the provenance existed. Reads the file; never returns a word of it.
 *
 * Only lines that are SPANS count. `coverage.jsonl`, `consumed.jsonl` and
 * `failures.jsonl` carry span hashes too, and matching a hash there would report
 * a file that holds nothing but bookkeeping as one that holds the owner's words.
 */
function spanLinesIn(
  path: string,
  hashes: ReadonlySet<string>,
  needle: string | null,
): { byHash: number; byTextJot: number; byTextOther: number } {
  const none = { byHash: 0, byTextJot: 0, byTextOther: 0 };
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return none;
  }
  let byHash = 0;
  let byTextJot = 0;
  let byTextOther = 0;
  let parsedAny = false;
  for (const line of text.split("\n")) {
    if (line.trim().length === 0) continue;
    try {
      const record = JSON.parse(line) as { text?: unknown; hash?: unknown; kind?: unknown };
      if (typeof record.text !== "string") continue;
      parsedAny = true;
      if (typeof record.hash === "string" && hashes.has(record.hash)) byHash += 1;
      else if (needle !== null && record.text.includes(needle)) {
        // A text match is only ever this MEMORY's own line when the span is a
        // JOT — the words deposited as themselves — and when its WHOLE text is
        // the body, not merely a stretch containing it. Substring matching is
        // what turned removing "buy milk" into the destruction of two unrelated
        // jots in two unrelated projects (review F4): a jot reading "buy milk
        // and call the vet" contains the doomed words and is somebody else's
        // memory. Everything short of full equality is an echo, and a record
        // with no `kind` is an echo too — the conservative direction is the one
        // that destroys nothing.
        if (record.kind === "jot" && record.text.trim() === needle) byTextJot += 1;
        else byTextOther += 1;
      }
    } catch {
      /* a half-written line: covered by the raw check below */
    }
  }
  // The raw substring is what catches a file this console does not understand —
  // a format change, a half-written line. It counts as an ECHO, never as a line
  // to strike: this console did not manage to identify it.
  if (byHash === 0 && byTextJot === 0 && byTextOther === 0 && !parsedAny && needle !== null && text.includes(needle)) {
    return { byHash: 0, byTextJot: 0, byTextOther: 1 };
  }
  return { byHash, byTextJot, byTextOther };
}

/**
 * THE CHASE KEY. Two sources, both already durable, neither of them the body:
 *
 *   1. `origin.spanHash` in the memory's PROSE META. The mint records it for
 *      every jot (`core/mint.ts`), and it lives in the prose rather than in a
 *      box-2 column on purpose — a hash of low-entropy content is
 *      brute-forceable (§16 G9), so the pointer must die with the document it
 *      points at instead of outliving the removal in the row skeleton.
 *   2. The `own: true` COVERAGE MARKS for this memory's `origin_ref`. Every
 *      accepted proposal writes `{spanHash, proposalId, own}` into the scope's
 *      `coverage.jsonl`, and the mint stores the proposal id in `origin_ref` —
 *      so the link from a memory to the span it WAS has been on disk since long
 *      before this feature, and the chase works on rows minted before it.
 *
 * `own` is the whole filter. The other spans a proposal covered are the
 * conversation AROUND it, which belong to no single memory; striking those
 * because one memory cited them would be a destruction nobody asked for.
 */
function chaseHashes(store: Store, doc: { meta?: Record<string, unknown> } | null, row: {
  origin_scope?: unknown;
  origin_ref?: unknown;
} | undefined): { scope: string | null; hashes: string[] } {
  const scope =
    typeof row?.origin_scope === "string" && row.origin_scope.length > 0 ? row.origin_scope : null;
  const hashes = new Set<string>();

  const origin = doc?.meta?.["origin"];
  if (origin !== null && typeof origin === "object") {
    const spanHash = (origin as { spanHash?: unknown }).spanHash;
    if (typeof spanHash === "string" && spanHash.length > 0) hashes.add(spanHash);
  }

  const ref = typeof row?.origin_ref === "string" && row.origin_ref.length > 0 ? row.origin_ref : null;
  if (ref !== null && scope !== null) {
    const coverage = join(store.dir, "spans", keyFor(scope), "coverage.jsonl");
    if (existsSync(coverage)) {
      let text = "";
      try {
        text = readFileSync(coverage, "utf8");
      } catch {
        text = "";
      }
      for (const line of text.split("\n")) {
        if (line.trim().length === 0) continue;
        try {
          const mark = JSON.parse(line) as { spanHash?: unknown; proposalId?: unknown; own?: unknown };
          if (mark.own !== true) continue;
          if (mark.proposalId !== ref) continue;
          if (typeof mark.spanHash === "string") hashes.add(mark.spanHash);
        } catch {
          /* an unreadable mark is not a hash */
        }
      }
    }
  }

  return { scope, hashes: [...hashes] };
}

/**
 * THE HASHES THE CAPTURE FILES KEEP after a removal, as one line for the
 * report, or null when they hold none. They stay on purpose for now: a
 * write-up that comes late, in the same folder, reads them to know these words
 * were already said.
 * Files are named, with nothing out of them.
 */
function keptHashes(store: Store, row: { origin_scope?: unknown; origin_ref?: unknown } | undefined, hashes: readonly string[], struck: boolean): string | null {
  const scope = typeof row?.origin_scope === "string" && row.origin_scope.length > 0 ? row.origin_scope : null;
  if (scope === null) return null;
  const proposal = typeof row?.origin_ref === "string" && row.origin_ref.length > 0 ? row.origin_ref : null;
  const own = new Set(hashes);
  const at = join("spans", keyFor(scope));
  const holds = (name: string, mine: (r: Record<string, unknown>) => boolean): boolean => {
    try {
      return readFileSync(join(store.dir, at, name), "utf8")
        .split("\n")
        .some((line) => {
          if (line.trim().length === 0) return false;
          try {
            return mine(JSON.parse(line) as Record<string, unknown>);
          } catch {
            return false;
          }
        });
    } catch {
      return false;
    }
  };
  const isOwn = (h: unknown): boolean => typeof h === "string" && own.has(h);
  const files = [
    ...(holds("proposals.jsonl", (r) => proposal !== null && r["id"] === proposal) ? ["proposals.jsonl"] : []),
    ...(holds("coverage.jsonl", (r) => isOwn(r["spanHash"])) ? ["coverage.jsonl"] : []),
    // The strike itself adds the hash here.
    ...(struck || holds("consumed.jsonl", (r) => isOwn(r["hash"])) ? ["consumed.jsonl"] : []),
  ];
  if (files.length === 0) return null;
  return `spans hashes: ${files.join(", ")} under ${at}/ keep${files.length === 1 ? "s" : ""} a hash of this memory's words, not the words, so that a late write-up in the same folder doesn't save them again.`;
}

/**
 * THE SEVENTH SURFACE (LAUNCH-STATUS §I2; option A shipped 2026-09-04, option B
 * — the chase — on 2026-09-05).
 *
 * A note taken through the MCP `note` tool or `counterparts note` is CAPTURED
 * first — `captureJot` appends the verbatim text to `spans/<keyFor(scope)>/jots.jsonl` —
 * and minted second. The chase never reached that file, `unchasable` was a
 * hardcoded `[]`, and `remove` reported `unchased: nothing` while the words were
 * still on disk. It reaches it now, through `remember/`'s own strike seam.
 *
 * **Identity first, evidence second, provenance third.** The state is decided by
 * looking: the memory's own span hash (from the mint) and then its words are
 * searched for in the buffer files, and a hit is a fact rather than an
 * inference. The hash is what lets the chase work when the prose is already
 * gone, which is the case the content search could never answer. Provenance only
 * breaks the tie when both come back empty — because `source = 'authored'` means
 * this memory came through the jot door, and "I did not find it" is not "it was
 * never there". The remaining blind spot (prose gone AND no hash recorded) is
 * reported as `unknown` rather than resolved in the comfortable direction.
 */
export function spanResidue(
  store: Store,
  targetId: string,
  body: string,
  hashes: readonly string[] = [],
  opts: PlanOptions = {},
): SpanSurface {
  const row = store.row(targetId);
  const source = typeof row?.source === "string" && row.source.length > 0 ? row.source : null;
  const scope = typeof row?.origin_scope === "string" && row.origin_scope.length > 0 ? row.origin_scope : null;
  const spansRoot = join(store.dir, "spans");
  const scopeDir = scope === null ? spansRoot : join(spansRoot, keyFor(scope));
  const files = jsonlUnder(scopeDir);
  const rel = (path: string): string => relative(store.dir, path);
  const named = scope === null ? "spans/" : `${rel(scopeDir)}/`;

  const none = (state: SpanState, line: string, extra: Partial<SpanSurface> = {}): SpanSurface => ({
    surface: "spans",
    state,
    path: null,
    count: 0,
    echoes: 0,
    matchedBy: "none",
    candidates: [],
    line,
    ...extra,
  });

  if (files.length === 0) {
    return none(
      "not-applicable",
      `spans: not applicable — there is no capture buffer at ${named} for this memory, so nothing of it rode one.`,
    );
  }

  const needle = body.trim().length > 0 ? body.trim() : null;
  const keys = new Set(hashes);

  // THE CONTENT CHASE IS SCOPED (review F4). A hash names one span anywhere; a
  // BODY names a shape, and a shape matched across every project on the machine
  // is how removing one memory reaches into another person's work. Migrated rows
  // are exactly this case — `tools/migrate/apply.ts` writes `origin: { ref }`
  // with no scope at all — so this is not a hypothetical about a rare row, it is
  // the shape of ~12,000 of them. Without a recorded scope the console REFUSES
  // to strike by content and lists what it would have matched instead.
  const contentAllowed = keys.size === 0 && needle !== null;
  const contentScoped = contentAllowed && (scope !== null || opts.crossScopeContent === true);

  // ONE pass over the buffer, three numbers out of it.
  //
  //   `count`      — lines the strike will take.
  //   `echoes`     — other lines carrying these words: the conversation they
  //                  were said in, or a longer jot that quotes them. LEFT,
  //                  because they belong to no single memory — and SAID,
  //                  because a grep will find them (§16 G15).
  //   `candidates` — the scope-unknown content case: jot lines whose whole text
  //                  IS the body, somewhere on this machine. Named, not struck.
  let count = 0;
  let echoes = 0;
  let first: string | null = null;
  const candidates: { file: string; lines: number }[] = [];
  for (const file of files) {
    const hits = spanLinesIn(file, keys, needle);
    const exact = keys.size > 0 ? 0 : hits.byTextJot;
    const mine = keys.size > 0 ? hits.byHash : contentScoped ? hits.byTextJot : 0;
    echoes += keys.size > 0 ? hits.byTextJot + hits.byTextOther : hits.byTextOther;
    if (!contentScoped && exact > 0) candidates.push({ file: rel(file), lines: exact });
    if (mine === 0) continue;
    count += mine;
    if (first === null) first = rel(file);
  }

  /** The disclosure sentence, appended to whatever verdict the state reaches. */
  const echoNote =
    echoes === 0
      ? ""
      : ` ${echoes} line${echoes === 1 ? "" : "s"} of conversation under ${named} quote${echoes === 1 ? "s" : ""} these words — transcript, not this memory's own capture, and left alone here; retention deletes a session's captured text 3 days after it is written up and ended, and never keeps it more than 14 days, so ${echoes === 1 ? "it goes" : "they go"} then (backups made since 2026-10-13 hold none of it).`;

  if (first !== null) {
    const where = count === 1 ? first : `${first} (and ${count - 1} more line${count === 2 ? "" : "s"})`;
    const how =
      keys.size > 0
        ? "matched by the span hash its mint recorded"
        : opts.crossScopeContent === true && scope === null
          ? "matched by content across every scope, on your say-so (--strike-by-content-across-scopes)"
          : "matched by content — a jot whose whole text is this memory's body";
    return {
      surface: "spans",
      state: "held",
      path: first,
      count,
      echoes,
      matchedBy: keys.size > 0 ? "hash" : "content",
      candidates: [],
      line: `${where} — the raw capture buffer holds this memory's words (${how}); the removal strikes them out of it.${echoNote}`,
    };
  }

  // The refusal, and what it is refusing: named files and counts, never a word
  // of what is in them (§16 G15). The owner can look, and can override.
  if (candidates.length > 0) {
    const total = candidates.reduce((n, c) => n + c.lines, 0);
    const where = candidates.map((c) => `${c.file} (${c.lines})`).join(", ");
    return {
      surface: "spans",
      state: "unknown",
      path: named,
      count: 0,
      echoes,
      matchedBy: "none",
      candidates,
      line: `${named} — this memory's provenance records no scope and no span hash, so a chase by content would have to visit EVERY project on this machine. NOT done: ${total} jot line${total === 1 ? "" : "s"} whose whole text is this memory's body would have matched, in ${where}. Look, then re-run with --strike-by-content-across-scopes if they are yours to remove; until then ${SPANS_BLIND}${echoNote}`,
    };
  }

  if (needle === null && keys.size === 0) {
    return none(
      "unknown",
      `${named} — the prose is already gone and no span hash was recorded, so this console cannot tell whether the words rode the buffer; if they did, ${SPANS_BLIND}${echoNote}`,
      { echoes, path: named },
    );
  }

  // Searched — by hash where there was one, by content where that was allowed —
  // and this memory's own line is not there. Whether that settles it depends on
  // how the memory was minted.
  if (keys.size > 0) {
    return none(
      "not-applicable",
      echoes === 0
        ? `spans: not applicable — this memory's own span is named in its provenance, and no line under ${named} still carries it.`
        : `spans: not applicable — this memory's own capture is already gone from ${named}.${echoNote}`,
      { echoes },
    );
  }
  if (source === "authored") {
    return none(
      "unknown",
      `${named} — this memory came through the jot door, so its words rode the buffer; no jot there matches them now, and this console cannot prove the capture is gone; if one survives, ${SPANS_BLIND}${echoNote}`,
      { echoes, path: named },
    );
  }
  if (source === null) {
    return none(
      "unknown",
      `${named} — unknown whether the words rode the buffer: this memory's provenance was never recorded, and a buffer exists; if a jot is there, ${SPANS_BLIND}${echoNote}`,
      { echoes, path: named },
    );
  }
  return none(
    "not-applicable",
    `spans: not applicable — a '${source}' memory is not captured as a jot, and no jot under ${named} holds its words.${echoNote}`,
    { echoes },
  );
}

/**
 * How many episodes the echo check reads before it stops and says so.
 *
 * It reads bodies, which is the expensive thing this console does — but removal
 * is a rare, deliberate owner operation and the alternative is the failure this
 * bound exists to replace. A store past this many episodes gets a REPORTED
 * partial check rather than a silent one.
 */
export const JOURNAL_ECHO_SCAN_MAX = 2_000;

export interface JournalEcho {
  /** Episode ids whose chapters hold these words. Ids only (§16 G15). */
  readonly ids: readonly string[];
  /** Episodes actually read, and how many exist. Equal ⇒ the check was whole. */
  readonly checked: number;
  readonly total: number;
}

/** Whitespace-folded, so a chapter that wrapped a sentence differently from the
 *  memory minted out of it is still recognised as holding it. */
function folded(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * WHICH EPISODES HOLD THESE WORDS — asked exactly, not ranked.
 *
 * This used to read the `contamination` list, which is `store.search(body, 20)`:
 * a ranked top-20 full-text search. Measured by the f6f7 review (MAJOR-3): with
 * twenty-five near-identical memories — the ordinary shape of a store that has
 * thought about one subject for a while — the episode fell off the end of the
 * list, and the report printed `chase journal: 0`, `journal(0, nothing beside
 * the row)` and `unchased: nothing` while a plain `.md` under the store still
 * held the removed sentence. That is F5 review-B MAJOR-1's shape one directory
 * over, with an FTS rank as the only thing between this console and it.
 *
 * Two questions, cheapest first:
 *
 *   1. **The exact link.** A memory minted from an episode carries
 *      `meta.episodeId` (`self/episodes.ts` writes it; `memoriesForEpisode`
 *      reads it). One field, no scan, no ambiguity.
 *   2. **The containment scan**, for the un-linked "quotes these words" case:
 *      every `type: "episode"` row, whitespace-folded, asked whether it holds
 *      the doomed body. Bounded by `JOURNAL_ECHO_SCAN_MAX`, and the bound is
 *      REPORTED — a stated bound is survivable, a silent one is not.
 *
 * The episodes' markdown copies say exactly what their rows say, so an answer
 * about the rows is an answer about the files.
 */
function journalEcho(
  store: Store,
  targetId: string,
  body: string,
  doc: { meta?: Record<string, unknown> } | null,
  opts: PlanOptions,
): JournalEcho {
  const ids: string[] = [];
  const linked = doc?.meta?.["episodeId"];
  if (typeof linked === "string" && linked.length > 0 && linked !== targetId) {
    const row = store.row(linked);
    if (row !== undefined && row.type === "episode" && !rowTombstoned(row)) ids.push(linked);
  }
  const needle = folded(body);
  let episodes: string[];
  try {
    episodes = store.list({ type: "episode" });
  } catch {
    return { ids, checked: 0, total: 0 };
  }
  if (needle.length === 0) return { ids, checked: episodes.length, total: episodes.length };
  const cap = Math.max(0, opts.echoScanMax ?? JOURNAL_ECHO_SCAN_MAX);
  let checked = 0;
  for (const id of episodes) {
    if (checked >= cap) break;
    checked += 1;
    if (id === targetId || ids.includes(id)) continue;
    try {
      const row = store.row(id);
      if (row === undefined || rowTombstoned(row)) continue;
      if (folded(store.readProse(id).body).includes(needle)) ids.push(id);
    } catch {
      /* a row that will not read cannot be claimed either way */
    }
  }
  return { ids, checked, total: episodes.length };
}

/**
 * STEP 1 + 2: validate, then read everything the removal will need. Pure — it
 * writes nothing and takes no lock, so it is safe to run before a confirmation
 * prompt and safe to run again after one (scar §2.13's re-plan-under-the-lock
 * rule; E5's never-hold-a-lock-across-a-human-prompt rule).
 */
export function planRemoval(
  store: Store,
  targetId: string,
  opts: PlanOptions = {},
): RemovalPlan {
  const none = (reason: RemovalPlan["reason"]): RemovalPlan => ({
    targetId,
    valid: false,
    reason,
    contamination: [],
    surfaces: [],
    // An invalid target is not a memory to have residue: nothing was read and
    // nothing is claimed about the buffer.
    spans: {
      surface: "spans",
      state: "not-applicable",
      path: null,
      count: 0,
      echoes: 0,
      matchedBy: "none",
      candidates: [],
      line: "spans: not applicable — there is nothing here to have ridden the buffer.",
    },
    spanChase: { scope: null, hashes: [], byContent: false },
    unchasable: [],
    leftAlone: [],
    mentions: NO_MENTIONS,
    copies: [],
    reminder: null,
    otherWords: [],
  });

  // STEP 1, through the seam the console's picker asks through, so the two
  // cannot drift: an id this turns away is one the picker never offered.
  const refusal = removalRefusal(store, targetId, opts.finish === true ? { finish: true } : {});
  if (refusal !== null) return none(refusal);
  const row = store.row(targetId);
  // `removalRefusal` has just proved there is one; this is the narrowing, and
  // the arm is unreachable rather than defensive.
  if (row === undefined) return none("unknown-id");

  // EVERYTHING THAT READS THE DOOMED CONTENT HAPPENS HERE (§16 G13).
  let body = "";
  let doc: { meta?: Record<string, unknown> } | null = null;
  // Read THROUGH A HOLD as well (HD1): a held memory is denied, and its words
  // are what the span fallback, the contamination scan and the echo check need.
  const read = doomedProse(store, targetId);
  if (read !== null) {
    body = read.body;
    doc = read;
  }
  // Null: the prose is already gone. The removal still proceeds — the row, the
  // graph and the deny-list entry are the rest of the surface, and the span
  // hash is still reachable through `origin_ref` and the coverage marks.
  const chase = chaseHashes(store, doc, row);
  const copyIds = opts.asCopy === true ? [] : exactCopiesOf(store, targetId, opts.finish === true ? { finish: true } : {});
  const copies = copyIds.map((c) => planRemoval(store, c, { ...opts, asCopy: true, finish: false })).filter((p) => p.valid);
  const otherWords = opts.asCopy === true || opts.unread === true ? [] : otherWordsOf(store, targetId, copyIds);
  const contamination: string[] = [];
  if (body.trim().length > 0 && opts.unread !== true) {
    for (const hit of store.search(body, 20)) {
      if (hit.id !== targetId) contamination.push(hit.id);
    }
  }

  const versions = store.versions(targetId);
  const earlier = store.earlierHandoffs(targetId).filter((e) => !gone(store, e.id)).length;
  const edges = store.edgesFrom(targetId);
  const prospective = store.prospectiveFor(targetId);
  // Read WITH the rest (§16 G13): the buffer is searched for this memory's span
  // before anything is chased, because after the chase there is nothing left to
  // search for. Counts and states come out; not one line of what it read.
  const spans = spanResidue(store, targetId, body, chase.hashes, opts);
  const hashesKept = keptHashes(store, row, chase.hashes, spans.state === "held");
  // THE JOURNAL'S MARKDOWN COPY (F6). Two different questions, and they get
  // two different answers:
  //   - this memory's OWN file — an episode has one; anything else has none —
  //     which the chase syncs away with the row.
  //   - OTHER episodes whose chapters quote these words. LEFT ON PURPOSE and
  //     said out loud, the way a spans echo is (§16 G15) — never "unchased",
  //     because nothing failed to be reached.
  const ownJournalFiles = journalFilesFor(store.dir, targetId).length;
  const journalEchoes = journalEcho(store, targetId, body, doc, opts);
  // The day's-end summaries as told (unhidden: a sentence another delete hid may mention this one too).
  const days = (() => {
    try {
      return daySummaries(store, { unhidden: true }).map((d) => ({ about: d.about, text: d.text }));
    } catch {
      return [];
    }
  })();
  const mentions = opts.unread === true ? NO_MENTIONS : findMentions(store, targetId, read === null ? null : { title: read.title ?? null, body: read.body }, readStoredPage(store), days);

  return {
    targetId,
    valid: true,
    reason: "ok",
    mentions,
    copies,
    reminder: row.event_date,
    otherWords,
    contamination,
    surfaces: [
      { surface: "prose", count: 1 },
      { surface: "versions", count: versions.length },
      ...(earlier === 0 ? [] : [{ surface: "earlier versions of this handoff", count: earlier }]),
      { surface: "edges", count: edges.length },
      { surface: "prospective", count: prospective.length },
      { surface: "operational rows", count: 1 },
      { surface: "cache", count: 1 },
      // Stated at 0 too, like `spans`: silence about an empty surface is what
      // made the span residue undiscoverable (LAUNCH-STATUS §I2). The count is
      // this memory's OWN copy; the echo below is a different question and gets
      // its own sentence, because a `0` here with an echo under it would read as
      // "this surface is clean" over a file that holds the words.
      { surface: "journal", count: ownJournalFiles },
      // The seventh, and it is in this list rather than beside it now: a surface
      // that is chased belongs with the chased ones. It is stated at 0 too — the
      // silence about an empty buffer is what made the residue undiscoverable
      // (LAUNCH-STATUS §I2). Not for `unknown`, where a `0` beside a "NOT
      // chased" line would read as a contradiction rather than a disclosure;
      // that state says its whole piece in its own sentence.
      ...(spans.state === "unknown" ? [] : [{ surface: "spans", count: spans.count }]),
    ],
    spans,
    spanChase: {
      scope: chase.scope,
      hashes: chase.hashes,
      // A content match is what the strike falls back to when the mint recorded
      // no hash. Only when there IS a body to match on, and only when the scope
      // is recorded — or the owner has said, in so many words, that a chase
      // across every project on the machine is what they want (review F4).
      byContent:
        chase.hashes.length === 0 &&
        body.trim().length > 0 &&
        (chase.scope !== null || opts.crossScopeContent === true),
    },
    // Empty of CHASE failures until run time (the box-2 chase landed 2026-08-25,
    // INTERFACE-GAPS §1; the span chase 2026-09-05) — and no longer holding the
    // `held` case, which is chased. `unknown` stays: a surface this console
    // cannot rule out is exactly what §16 G15's "no silent partial success"
    // says a plan must name here rather than let the report say `nothing`.
    // A surface this console could not rule out. NOT the echo, which is not a
    // failure to reach anything — see `leftAlone` (review F6).
    unchasable: spans.state === "unknown" ? [spans.line] : [],
    // What is deliberately not taken. The wording is the plan's, so the dry run
    // and the completion report say the same thing about the same lines.
    leftAlone: [
      ...(spans.echoes > 0
        ? [
            `spans echo: ${spans.echoes} line${spans.echoes === 1 ? "" : "s"} of conversation quoting these words — transcript, not this memory's capture. Left on purpose. Nothing prunes the buffer today, so ${spans.echoes === 1 ? "it stays" : "they stay"} there.`,
          ]
        : []),
      ...(hashesKept === null ? [] : [hashesKept]),
      ...(journalEchoes.ids.length > 0
        ? [
            `journal echo: ${journalEchoes.ids.length} episode${journalEchoes.ids.length === 1 ? "" : "s"} whose chapters quote these words — the counterpart's own account of those days, not this memory. Left on purpose, row and markdown copy alike, so ${journalEchoes.ids.length === 1 ? "that .md under journal/ still holds the words" : "those .md files under journal/ still hold the words"}, and any snapshot or backup already taken holds them too. To take one as well: ${journalEchoes.ids.map((id) => `counterparts remove ${id} --confirm`).join(" · ")}`,
          ]
        : []),
      // A BOUNDED CHECK SAYS SO. A stated bound is survivable; a silent one is
      // the finding this whole line exists to close (MAJOR-3).
      ...(journalEchoes.checked < journalEchoes.total
        ? [
            `journal echo check was BOUNDED: checked ${journalEchoes.checked} of ${journalEchoes.total} episodes, so an episode past that quoting these words is not named above. 'counterparts export --out <dir> --markdown --plaintext' writes every chapter out if you want to look yourself.`,
          ]
        : []),
      // THE COPIES ALREADY ON DISK, whenever a journal file is in play — this
      // memory's own, or another episode's (review f6f7 MAJOR-5).
      ...(row.type === "episode" || journalEchoes.ids.length > 0
        ? [olderCopiesNote(store.dir)]
        : []),
    ],
  };
}

/**
 * STEPS 3–5. The one implementation of `OwnerRemovalPort`.
 *
 * It throws only when the RECORD cannot be written, because that is the single
 * failure where doing nothing is correct. Every later failure is caught, counted
 * and reported in `unchased` — a chase that half-worked must say so.
 */
export function ownerRemoval(
  store: Store,
  request: OwnerRemovalRequest,
  opts: RemovalOptions = {},
): OwnerRemovalOutcome {
  return drain(removalSteps(store, request, opts));
}

/** The same in pieces, for the sweep. Others save in between: what is decided on is asked again in the write that acts on it. */
function* removalSteps(store: Store, request: OwnerRemovalRequest, opts: RemovalOptions): Steps<OwnerRemovalOutcome> {
  const emit = opts.onEvent ?? ((): void => {});
  const notes: RemovalNote[] = [];
  const append = (stage: RemovalNote["stage"], addendum?: string, memoryId: string = request.targetId): void => {
    // A joined copy's record says whose removal took it, by id.
    const because = memoryId === request.targetId ? request.reason : `${request.reason} [with ${request.targetId}]`;
    const note: RemovalNote = {
      memoryId,
      stage,
      actor: request.actor,
      // The OWNER's reason stays first and whole; an addendum is appended
      // rather than substituted, because why he removed it is the part of this
      // record that matters longest.
      reason: withReason(because, addendum),
    };
    if (stage === "complete") store.appendRemovalRecord(note, { unless: saidSo(store, memoryId) });
    else store.appendRemovalRecord(note);
    notes.push(note);
    if (told === null) emit("cli.removal.stage", { stage, target: memoryId });
    else told.push({ stage, target: memoryId });
  };
  /** What is recorded in one write is said after it. */
  let told: { stage: string; target: string }[] | null = null;

  const since = lastRecorded(store);
  const plan = planRemoval(store, request.targetId, {
    ...(opts.crossScopeContent === undefined ? {} : { crossScopeContent: opts.crossScopeContent }),
    ...(opts.finish === true ? { finish: true } : {}),
    ...(opts.later === undefined ? {} : { unread: true }),
  });
  if (!plan.valid) {
    // Nothing is recorded for a target that was never removable: a record here
    // would put an id on the deny-list on the strength of a typo.
    throw new Error(`removal refused: ${plan.reason}`);
  }

  // A MEMORY ON A CHAT'S HOLD IS CLAIMED BEFORE IT IS ERASED (HD1 fix round,
  // R1): one transaction re-checks the hold and appends `erasing`, so an undo
  // and two erasers (the worker, hosted's timer, this console) can't both land.
  // The sweep claims before it calls this (`claimed`); the console claims here.
  if (opts.claimed !== true && store.holdState(request.targetId) !== null) {
    if (!claimHold(store, request.targetId, store.now(), { actor: request.actor, console: true })) {
      if (store.holdState(request.targetId) !== null) throw new Error("removal refused: being-erased");
      // Undone or erased in between: an erased one refuses as removal does; an
      // undone one is an ordinary memory again, and the owner asked for it gone.
      if (store.deniedIds().includes(request.targetId)) throw new Error("removal refused: already-removed");
    }
  }

  // The memory, then the exact copies joined to it (2026-12-23): one removal.
  let targets = [plan, ...plan.copies];

  // 3. REQUESTED — if this throws, nothing has moved and nothing will (§16 G10).
  //    One being finished has both on its record already.
  if (opts.finish !== true) append("requested");

  // Read the body BEFORE `dark`, and keep it local: it is the strike's fallback
  // predicate for a memory whose mint recorded no span hash, and after the chase
  // there is nothing left to match on. It never enters the plan, the report or
  // any record — the seam receives a FUNCTION, not a string (§16 G15).
  const doomedBodies = new Map<string, string>();
  /** With its title, for the cue words' chase after the index's (R3). Never recorded. */
  let doomedText = "";
  // Through a hold too (HD1): the sweep's erase of a held memory strikes its
  // span by content when the mint recorded no hash, and sweeps its cue words.
  for (const t of targets) {
    const doomed = doomedProse(store, t.targetId);
    if (doomed === null) continue;
    doomedBodies.set(t.targetId, doomed.body.trim());
    doomedText += `${doomed.title ?? ""}\n${doomed.body}\n`;
  }
  /* null: already gone; the hashes are the chase then, or nothing is */

  // A HANDOFF'S EARLIER VERSIONS GO WITH IT (2026-12-26): each is an entry of
  // its own, so each gets its own record and chase; the log and the index are
  // cleared once, below, for all of them.
  // And any whose handoff an older build erased alone: its words go now.
  const earlier = store.earlierHandoffs().filter((e) => (e.of === request.targetId || gone(store, e.of)) && !gone(store, e.id));
  for (const e of earlier) doomedText += `${store.row(e.id)?.title ?? ""}\n${store.row(e.id)?.body ?? ""}\n`;

  // Which nights quote them, while nobody waits for that (`owner-op-seam.ts#readNights`).
  yield;
  let nights: NightsRead | undefined;
  // Where sync is on or was they go whole, by what the rows were named to the others by: asked below, before the write too.
  if (!hasSynced(store["ops"])) try {
    nights = yield* readNights(store, [...targets.map((t) => t.targetId), ...earlier.map((e) => e.id)]);
  } catch {
    /* the chase asks for itself */
  }

  // What every row says now: the erase changes some of them, and the index follows (`Store#reindexSince`).
  yield;
  const before = yield* store.noteRows();
  yield;

  // 4. DARK — the deny-list is live from this line onward (§16 G12).
  //    THE COPIES ARE ASKED FOR AGAIN IN THE SAME WRITE: in a large memory it is a while since the plan, and one
  //    brought back or corrected by then is a memory of its own, and stays.
  //    With sync on the person's other computers are told in this write too, and
  //    never before it: from here on the words go whatever happens. The sweep
  //    says which delete it is for; the owner's own erase is for good.
  //    What sync keeps that only quotes it is found here too, by words that are
  //    gone after this (`core/sync/quoted.ts`).
  const over = opts.claimed === true && request.reason !== ASKED_NOW ? "its-deletes" : "always";
  let says: Saying | null = null;
  // Every reason here is asked about, and that is most of what the write would take: so before it, and again in it for what came since.
  const asked = hasSynced(store["ops"]) ? likeThese(store, [plan, ...plan.copies].map((t) => t.targetId)) : null;
  if (asked !== null) {
    for (const text of nightTexts(store)) {
      asked(text);
      yield;
    }
    for (const r of everyReason(store["ops"])) asked(r.why);
    yield;
  }
  const named = new Map<string, readonly string[]>();
  const said: { stage: string; target: string }[] = (told = []);
  store.withAction(
    // A write of its own inside: with sync off `withAction` makes none.
    () => store.removalStep(() => {
      const copies = new Set(plan.copies.length === 0 ? [] : exactCopiesOf(store, request.targetId, { planned: { ids: plan.copies.map((c) => c.targetId), since }, ...(opts.finish === true ? { finish: true } : {}) }));
      targets = [plan, ...plan.copies.filter((c) => copies.has(c.targetId))];
      // In this same write, and before they go dark: stopped before it, an undo still finds the memory as it was hidden.
      const all = targets.map((t) => t.targetId);
      if (syncIsOn(store)) landWaiting(store, all);
      if (hasSynced(store["ops"])) {
        says = likeThese(store, all, asked);
        // Also while sync is off, in a store that has synced: who had answered what about it is told when it comes on. One
        // that never synced has nobody who could know these memories.
        store.syncStep((t) => all.forEach((id) => noteEnded(t, id)));
      }
      // One being finished went dark when it was cut short, and was told of then (or, with sync turned on since, by the first merge).
      if (opts.finish !== true) append("dark");
      for (const c of targets.slice(1)) for (const stage of ["requested", "dark"] as const) append(stage, undefined, c.targetId);
      // Which rows it takes its words from, by id: told with the erase, and kept for when the rows here are read again.
      if (says !== null) for (const id of all) named.set(id, nameWhatSays(store, id, says));
      return outOfSync(store, all, says, "before");
    }),
    (did) => [...targets.filter((t) => opts.finish !== true || t !== plan).flatMap((t) => eraseDrafts(store, t.targetId, over, t.targetId, named.get(t.targetId))), ...(did?.again ?? [])],
  );
  told = null;
  for (const t of said) emit("cli.removal.stage", t);
  const copyIds = targets.slice(1).map((c) => c.targetId);

  const chased: string[] = [];
  const unchased: string[] = [...new Set(targets.flatMap((t) => t.unchasable))];
  const leftAlone: string[] = [...new Set(targets.flatMap((t) => t.leftAlone))];
  // The list shown before the erase said these go.
  for (const c of plan.copies) if (!copyIds.includes(c.targetId)) leftAlone.push(`${c.targetId}, a copy joined to it: brought back or changed while this ran, so it stays`);

  // 5. CHASE. THE SPAN BUFFER FIRST, because it is the only surface whose key
  //    the later steps destroy: `chaseRemoved` blanks the row's body, its
  //    `content_hash` and its `meta`, where `origin.spanHash` is — and those
  //    address a span. Strike while the addressing still exists. (`origin_ref`
  //    STAYS on the row, on purpose: it holds a proposal's id, and
  //    `counterpart-deposit.ts#deletedProposals` reads it so that words said
  //    again after a delete are kept again.)
  //
  //    It is `remember/`'s own seam, not an `rmSync` from here: `spans/` is that
  //    module's state machine, and a claim renaming the buffer aside underneath
  //    a naive rewrite is the "in neither claim nor buffer" state spec §2 G6
  //    exists to forbid (cli/INTERFACE-GAPS §9).
  // Each copy was saved in a folder of its own, with a buffer of its own.
  for (const t of targets) {
    const doomedBody = doomedBodies.get(t.targetId) ?? "";
    if (t.spans.state === "held") {
      try {
        const buffer = new SpanBuffer({ dir: store.dir, day: () => store.livedDay() });
        const report = strikeSpans(buffer, {
          scope: t.spanChase.scope,
          hashes: t.spanChase.hashes,
          // EXACT-LINE EQUALITY, never a substring (review F4). A jot whose whole
          // text is this memory's body IS this memory; a jot that merely contains
          // the words is a different memory that mentions them, and striking it
          // is a destruction nobody asked for.
          ...(t.spanChase.byContent && doomedBody.length > 0
            ? { predicate: (text: string): boolean => text.trim() === doomedBody }
            : {}),
        });
        if (report.reason === "STRUCK") {
          chased.push(`spans(${report.struck} line${report.struck === 1 ? "" : "s"} in ${report.files.length} file${report.files.length === 1 ? "" : "s"})`);
          // What happened to the OTHER two places a span hash lives, said out
          // loud: the terminal ledger keeps the hash so nothing re-admits the
          // words, and a claim file mid-arc was rewritten under its worker.
          if (report.ledgered > 0) {
            chased.push(`spans ledger(${report.ledgered} hash${report.ledgered === 1 ? "" : "es"} kept in consumed.jsonl so nothing re-captures the words)`);
          }
          if (report.touchedClaim) chased.push("spans claim file(rewritten; a restore cannot put it back)");
          emit("cli.removal.spans", {
            struck: report.struck,
            files: report.files.length,
            ledgered: report.ledgered,
            byHash: t.spanChase.hashes.length > 0,
          });
          if (report.recovered > 0) {
            chased.push(`spans recovered(${report.recovered} line${report.recovered === 1 ? "" : "s"} folded back out of a crashed strike's aside)`);
          }
        } else {
          // The failure arm gets its OWN sentence. Reusing the plan's line here
          // printed "the removal strikes them out of it" underneath a strike that
          // did not happen — the report contradicting itself in the one place it
          // must not (review, note-only).
          unchased.push(
            `spans (${report.reason}) — the strike did not run; ${t.spans.path ?? "the capture buffer"} still holds this memory's words, and ${SPANS_BLIND}`,
          );
        }
      } catch {
        unchased.push(
          `spans (threw) — the strike did not run; ${t.spans.path ?? "the capture buffer"} still holds this memory's words, and ${SPANS_BLIND}`,
        );
      }
    }
  }

  //    THE WORDS ARE NOT A SEPARATE STEP ANY MORE. Until the floor this is
  //    where box 1 was chased: unlink the memory's prose file, unlink each
  //    archived version's file, remove the `versions/<id>/` directory — four
  //    filesystem operations with three crash points between them and the box-2
  //    transaction below, each one leaving a different half-erased state. Since
  //    schema v6 the words are columns on the rows, so `chaseRemoved` blanks
  //    them inside the same transaction that removes the edges and appends the
  //    record. One commit; no window (§16 G11).
  //
  // Box 2, and the `chased` stage with it: the seam appends the record INSIDE
  // its own transaction, so the rows and the record land together or not at all.
  // What survives is named in the report, never implied (§16 G15).
  //
  // The earlier versions of a handoff first; `complete` is theirs when it is everyone's.
  const earlierGone: typeof earlier = [];
  for (const e of earlier) {
    try {
      const record = (stage: RemovalNote["stage"]): void => {
        store.appendRemovalRecord({ memoryId: e.id, stage, actor: request.actor, reason: `${request.reason} [with ${e.of}]` });
      };
      store.withAction(
        () => {
          const its = hasSynced(store["ops"]) ? likeThese(store, [e.id]) : null;
          record("dark");
          const held = store.removalSeq();
          const was = hasSynced(store["ops"]) ? rowsSay(store) : null;
          chaseRemoved(store, e.id, request.actor, [], undefined, nights, its);
          if (its !== null) clearStaleWake(store, its);
          return { held, did: outOfSync(store, [e.id], its, "cleaned", was) };
        },
        (x) => [...eraseDrafts(store, e.id, over, e.of), ...holdDraftsSince(store, x.held), ...(x.did?.again ?? [])],
      );
      yield;
      earlierGone.push(e);
    } catch {
      /* counted below */
    }
  }
  if (earlierGone.length > 0) chased.push(`earlier versions of this handoff(${String(earlierGone.length)})`);
  if (earlierGone.length < earlier.length) unchased.push(`earlier versions of this handoff (${String(earlier.length - earlierGone.length)})`);
  /** Before the blanking, and so for good. */
  const missed = unchased.length;
  try {
    // In the blanking's own write, and so for good or not at all: a card's fact written from it, put on a hold by that, is
    // told of; and now that the rows are clean, whatever sync keeps that still says it, or waited for this, goes. That
    // takes the words (`says`), so it can't be one of the steps of `AFTER`. A kill before this write leaves the words in
    // the row, and whoever finishes the erase comes through here again with them.
    const { report, did } = store.withAction(
      () => {
        const held = store.removalSeq();
        const was = hasSynced(store["ops"]) ? rowsSay(store) : null;
        if (syncIsOn(store)) store.syncStep((t) => namesHere(store, t, targets.map((x) => x.targetId)));
        if (says !== null) noteSaidAlso(store, targets.map((x) => x.targetId));
        const report = chaseRemoved(store, request.targetId, request.actor, copyIds, missedWords(missed), nights, says);
        if (says !== null) clearStaleWake(store, says);
        if (syncIsOn(store)) store.syncStep((t) => rowsTaken(store, t, targets.map((x) => x.targetId)));
        return { held, report, did: outOfSync(store, targets.map((t) => t.targetId), says, "cleaned", was) };
      },
      (x) => [...holdDraftsSince(store, x.held), ...(x.did?.again ?? [])],
    );
    if (did !== null && did.emptied > 0) chased.push(`sync(${String(did.emptied)} entries that quoted it)`);
    for (const surface of report.removed) chased.push(`${surface.surface}(${surface.count})`);
    for (const surface of report.neutralized) {
      chased.push(`${surface.surface}(${surface.count}, tombstoned)`);
    }
    if (copyIds.length > 0) chased.push(`joined copies(${copyIds.length}, erased with it: ${copyIds.join(", ")})`);
    for (const t of targets) {
      notes.push({ memoryId: t.targetId, stage: "chased", actor: request.actor });
      emit("cli.removal.stage", { stage: "chased", target: t.targetId });
    }
  } catch {
    // Said once the words are gone, and not before: a sweep that failed here each time said it each time.
    unchased.push("operational rows");
  }
  const unfinished = targets.map((t) => t.targetId).filter((id) => wordsLeft(store, id));
  yield;

  // EVERYTHING THAT FOLLOWS THE BLANKING (`AFTER`). In a sweep the files wait for its end, once for all it erased.
  const ids = [...targets.map((t) => t.targetId), ...earlierGone.map((e) => e.id)];
  const soFar = unchased.length;
  const left: Left[] = [];
  const pass: After = {
    store,
    ids,
    terms: indexTerms(doomedText),
    mark: before,
    echoed: plan.leftAlone.some((line) => line.startsWith("journal echo:")),
    chased,
    left,
    ...(opts.wait === undefined ? {} : { wait: opts.wait }),
    ...(opts.onStep === undefined ? {} : { onStep: opts.onStep }),
  };
  yield* follow(pass, (step) => step.files !== true);
  if (opts.later === undefined) yield* follow(pass, (step) => step.files === true);

  // THE DURABLE RECORD MUST NOT CLAIM MORE THAN THE CONSOLE (third review's
  // open question; 2027-01-01). `complete` is said once every step has been
  // done, and not before: one left over keeps the record at `chased`, which is
  // what brings a sweep back to do them all again (`chasedUnsaid`). What was
  // missed BEFORE the blanking nobody can try again, the words being gone, so
  // the count rides on the stage's own `reason`, beside the owner's: the
  // console's sentence is ephemeral and this is not.
  const finish = (all: readonly Left[], files = false): number => {
    const left = all.filter((l) => l.round === undefined);
    const rounds = besideRounds(all);
    const waits = ids.filter((id) => left.some((l) => l.id === undefined || l.id === id));
    if (files) {
      for (const id of ids) if (![...unfinished, ...waits].includes(id)) noteFilesDue(store, id, request.actor, { unless: saidSo(store, id), at: request.requestedAt });
      if (waits.length === 0 && unfinished.length === 0) return soFar;
    }
    // Done but for the write-ahead file: said for each, and a later look at that file alone ends it (`finishBeside`).
    if (rounds !== null) {
      for (const id of ids) if (![...unfinished, ...waits].includes(id)) noteBeside(store, id, request.actor, rounds, { unless: saidSo(store, id), at: request.requestedAt });
      emit("cli.removal.beside", { target: request.targetId, chased: chased.length, unchased: soFar });
      if (waits.length === 0 && unfinished.length === 0) return soFar;
    }
    const over = rounds === null && !files;
    for (const t of targets) if (over && ![...unfinished, ...waits].includes(t.targetId)) append("complete", missedWords(missed), t.targetId);
    for (const e of earlierGone) if (over && !waits.includes(e.id)) store.appendRemovalRecord({ memoryId: e.id, stage: "complete", actor: request.actor, reason: withReason(`${request.reason} [with ${e.of}]`, missedWords(missed)) }, { unless: saidSo(store, e.id) });
    tellLeft(emit, waits, left);
    emit(unfinished.length > 0 ? "cli.removal.unfinished" : waits.length > 0 ? "cli.removal.waits" : "cli.removal.complete", {
      target: request.targetId,
      chased: chased.length,
      unchased: soFar + left.length,
      ...(opts.later === undefined ? { contamination: plan.contamination.length } : {}),
      ...(copyIds.length === 0 ? {} : { copies: copyIds.length }),
    });
    return soFar + left.length;
  };
  if (opts.later === undefined) finish(left);
  else opts.later.push({ ids, left, finish });
  unchased.push(...left.map((l) => l.line));

  return { chased, unchased, leftAlone, notes, ...(unfinished.length === 0 ? {} : { unfinished }), ...(left.length === 0 ? {} : { waits: true as const }) };
}

/** A step that could not be done, for one id or (none named) for all of them. */
interface Left {
  readonly step: string;
  readonly line: string;
  readonly id?: string;
  /** Done, except that this file's `-wal` can't be emptied now; the round it is in (`store/write-ahead.ts`). Not a failure. */
  readonly round?: string;
}

/** The files of a store that are folded, by the name their step has on a record. */
const FILES = { store: paths.operational, index: paths.cache } as const;
type FileName = keyof typeof FILES;

/** Which files only their `-wal` is waited for, and its round. Null when there are none. */
function besideRounds(left: readonly Left[]): Record<string, string> | null {
  const rounds = left.flatMap((l) => (l.round === undefined ? [] : [[l.step.split(" ")[0]!, l.round]]));
  return rounds.length === 0 ? null : (Object.fromEntries(rounds) as Record<string, string>);
}

/** One pass over the steps after the blanking. */
interface After {
  readonly store: Store;
  readonly ids: readonly string[];
  /** The index's words for what went, or "all": nobody has them any more. */
  readonly terms: readonly string[] | "all";
  readonly mark: EraseMark;
  /** The report has said that other chapters quote it. */
  readonly echoed?: boolean;
  readonly chased: string[];
  readonly left: Left[];
  /** `RemovalOptions.wait`. */
  readonly wait?: boolean;
  readonly onStep?: (step: string) => void;
}

interface Step {
  readonly name: string;
  /** Once for everything a sweep erased, at its end. */
  readonly files?: true;
  /** What it says by throwing. */
  readonly failed: string;
  run(a: After, leave: (line: string, id?: string, round?: string) => void): void | Steps<void>;
}

/**
 * EVERYTHING AN ERASE DOES ONCE THE ROW IS BLANK, in order, and the one place it is written down (2027-01-01).
 *
 * The console's erase goes down this list, and so does the sweep that finishes one cut short, from the top, because no
 * record says how far the first one came. `complete` is said when nothing on it is left. SO A STEP HERE NEEDS ONLY THE
 * STORE AND THE ID: whoever finishes it has neither the words nor the plan. Doing it twice must change nothing.
 * `test/erase-steps.test.ts` kills an erase before each of them, as they stand here.
 */
const AFTER: readonly Step[] = [
  {
    // In the blanking's own write since 2027-01-01; an older build's erase may have died between the two.
    name: "card facts",
    failed: "facts on a person's card that were written from it",
    run: (a) => tellingHolds(a.store, () => void holdCardFacts(a.store, a.ids)),
  },
  {
    // The cards keep no print of it.
    name: "cards",
    failed: "the ids a person's card keeps",
    run: (a) => forgetErased(a.store),
  },
  {
    // THE JOURNAL'S MARKDOWN COPY (F6), chased after the row and before the
    // cache, because it is derived from the row and the row has just gone dark.
    //
    // It is a file under `<store>/journal/` holding an episode's words, and it is
    // exactly the shape of finding the reviews raised twice on this floor: a
    // second on-disk copy the chase does not visit while the console prints
    // `unchased: nothing`. `syncJournalCopy` re-asks the invariant rather than
    // deleting by name — the row is tombstoned and denied by now, so the answer
    // is "no file", and the same call is what the chapter door uses to write one.
    name: "journal",
    failed: `journal (threw) — the markdown copy may still be under ${JOURNAL_STILL_THERE}`,
    run: (a, leave) => {
      let removed = 0;
      let kept = 0;
      for (const id of a.ids) {
        // Only an episode ever has one, and its blank row still says it is one.
        if (a.store.row(id)?.type !== "episode") continue;
        const synced = syncJournalCopy(a.store, id);
        if (synced.outcome === "removed") removed += 1;
        else if (synced.outcome === "failed") {
          kept += 1;
          leave(`journal (${synced.reason ?? "unknown"}) — the markdown copy of this episode is still under ${JOURNAL_STILL_THERE}`, id);
        }
      }
      if (removed > 0) a.chased.push(`journal(${String(removed)} markdown cop${removed === 1 ? "y" : "ies"})`);
      // "nothing to remove" is a disclosure, not a silence: a memory that never
      // had a journal file and an episode whose file was chased must not read
      // the same (§16 G15). And when an ECHO was reported, this line may not
      // say "nothing beside the row" — that reads as "this surface is clean"
      // two lines above a disclosure that it is not (review f6f7 MAJOR-3).
      else if (kept === 0) a.chased.push(a.echoed === true ? "journal(0 of its own; other episodes' copies left on purpose, see above)" : "journal(0, nothing beside the row)");
    },
  },
  {
    // Box 3: every denied id goes from it, and each row the chase rewrote is indexed again as it stands.
    // The bytes go with the VACUUM of the last step.
    name: "index",
    failed: "cache",
    run: function* (a) {
      yield* a.store.reindexSince(a.mark);
      a.chased.push("cache");
    },
  },
  {
    // ITS WORDS AS LEARNED CUES (review of #613, R3 cue learning): a word of
    // this memory's that no memory holds any more must not live on as a cue
    // to another memory (`cue_edges` keeps index terms, and only ones the
    // index held: kept true after the removal). Asked after the index,
    // which is what says no memory holds them; with that undone, so is this.
    name: "cue words",
    failed: "operational.cue_edges (words no memory holds now may still be wired to other memories)",
    run: function* (a) {
      if (a.left.some((l) => l.step === "index") || a.terms.length === 0) return;
      const n = yield* a.store.sweepCueEdgesSteps({ staleOnOrBefore: -1, terms: a.terms }, () => false);
      if (n > 0) a.chased.push(`operational.cue_edges(${n} more: words no memory holds now)`);
    },
  },
  {
    // THE WORDS SOMEBODY SEARCHED WITH stay with their conversation for up to 14 days (`recall/session.ts#clearCarries`).
    name: "search words",
    failed: "operational.gate_session (words typed in a conversation)",
    run: (a) => {
      const n = clearCarries(a.store);
      if (n > 0) a.chased.push(`operational.gate_session(the words typed in ${String(n)} turns)`);
    },
  },
  {
    // THE TURN LANE'S CACHED LISTS (WS2, 2026-12-09): each folder's "waiting on
    // the owner" items, titles and weighed words, kept in meta for the day. Let
    // go whole; the next turn builds them again.
    name: "waiting lists",
    failed: "meta wake.owner.items (the turn lane's cached lists)",
    run: (a) => {
      if (forgetOwedItems(a.store)) a.chased.push("meta wake.owner.items (the turn lane's cached lists)");
      else if ((a.store.getMeta(OWNER_ITEMS_KEY) ?? "") !== "") throw new Error("not written");
    },
  },
  {
    // Where nothing composed it again since: nobody saves on this computer, or the delete came from another one.
    name: "saved wake",
    failed: "meta self.briefing (the saved wake)",
    run: (a) => {
      if (syncIsOn(a.store) && clearStaleWake(a.store)) a.chased.push("meta self.briefing (the saved wake)");
    },
  },
  {
    // THE SIDEBAR'S STATUS FILE (2026-10-14) holds a few memories' words for the
    // Claude Code sidebar, beside the configuration: deleted when it names this
    // one, and written again without it (`adapters/sidebar-status.ts`).
    name: "sidebar",
    failed: "sidebar status file",
    run: (a, leave) => {
      for (const id of a.ids) {
        const sidebar = chaseSidebarStatus(a.store.dir, id);
        if (sidebar?.chased === true) a.chased.push(sidebar.line);
        else if (sidebar !== null) leave(sidebar.line, id);
      }
    },
  },
  // THE FILES, LAST, for whatever the steps above wrote over as well. Two, each a step of its own: in a large memory the
  // index's is most of it (`reclaim`).
  //
  // THE WRITE-AHEAD LOG IS A SURFACE, and the floor is what made it one. §16 G14
  // says every copy is chased. The words are a COLUMN, and an `UPDATE ... SET
  // body = ''` in WAL mode appends the change to the `-wal` while the page
  // holding the old text stays in it until a checkpoint moves it. Measured
  // 2026-09-20: right after a chase the doomed text is NOT in
  // `counterparts.sqlite` and IS in `counterparts.sqlite-wal`; one TRUNCATE
  // checkpoint clears it from both. (Nothing that LEAVES the machine ever held
  // it — `backup` and `export` are `VACUUM INTO`, measured clean either way.)
  // TRUNCATE rather than PASSIVE, because PASSIVE leaves the file at its length
  // with the old bytes still in it. On its own connection, and it never throws:
  // a checkpoint contended by another reader is left over, and said.
  { name: "store file", files: true, failed: "write-ahead log and freed pages", run: (a, leave) => reclaimInto("store", a, leave) },
  { name: "index file", files: true, failed: "cache write-ahead log and freed pages", run: (a, leave) => reclaimInto("index", a, leave) },
];

/** The steps after the blanking by name, in order (`AFTER`). */
export const STEPS_AFTER_BLANKING: readonly string[] = AFTER.map((s) => s.name);

/** Do these steps. Never throws: what one could not do is in `left`, and the next goes on. */
function* follow(a: After, which: (step: Step) => boolean): Steps<void> {
  let first = true;
  for (const step of AFTER) {
    if (!which(step)) continue;
    if (!first) yield;
    first = false;
    a.onStep?.(step.name);
    const leave = (line: string, id?: string, round?: string): void => void a.left.push({ step: step.name, line, ...(id === undefined ? {} : { id }), ...(round === undefined ? {} : { round }) });
    try {
      const pieces = step.run(a, leave);
      if (pieces !== undefined) yield* pieces;
    } catch {
      leave(step.failed);
    }
    if (step === AFTER.at(-1)) a.onStep?.("done");
  }
}

function reclaimInto(file: FileName, a: After, leave: (line: string, id?: string, round?: string) => void): void {
  const unchased: string[] = [];
  const round = reclaim(a.store.dir, file, a.chased, unchased, a.wait !== false);
  for (const line of unchased) leave(line, undefined, round ?? undefined);
}

/** What the record adds when something before the blanking was not reached: the words are gone, so nobody can try again. */
const missedWords = (n: number): string | undefined => (n === 0 ? undefined : `${String(n)} surface${n === 1 ? "" : "s"} unchased — see the console report`);
/** The OWNER's reason first and whole. */
const withReason = (reason: string, addendum: string | undefined): string => (addendum === undefined ? reason : `${reason} [${addendum}]`);

/** `complete` once: a sweep that took this erase for dead (a clock that jumped) may have said it. */
const saidSo = (store: Store, id: string) => (): boolean => store.removalRecord(id).at(-1)?.stage === "complete";

/** Which steps an erase waits for, by name: `counterparts log` is where a clean-up that keeps failing says why. */
function tellLeft(emit: NonNullable<RemovalOptions["onEvent"]>, ids: readonly string[], left: readonly Left[]): void {
  for (const id of ids) emit("cli.removal.left", { target: id, steps: [...new Set(left.filter((l) => l.id === undefined || l.id === id).map((l) => l.step))].join(", ") });
}

/**
 * One database made to stop holding the removed words: **VACUUM, then a TRUNCATE
 * checkpoint**, reported by name.
 *
 * BOTH DATABASES GET IT, each a step of its own (review B's MAJOR-1). Box 3 holds the removed memory's text too, as
 * `doc_tokens` rows, and with those gone the old pages still sat in `cache/cache.sqlite`: found in 3 of 5 runs of one
 * shape while the console printed `unchased: nothing`.
 *
 * **Why VACUUM and not just the checkpoint** (the third review's NEW-MAJOR-1).
 * Blanking a body frees the pages it sat on, and a body long enough to take
 * OVERFLOW pages leaves whole pages on the freelist. `secure_delete` is 2 (FAST)
 * by default, which zeroes only the slack of a page being rewritten, never a
 * whole freed page — so the words stayed legible in `counterparts.sqlite`
 * itself, in a page no row points at, while the report said `unchased: nothing`.
 * Measured on this branch, deterministic 5/5 with marks at the start, middle and
 * end of a ~40 KB body: only the START mark was cleared (its page gets reused),
 * the middle and the end survived. A SECOND checkpoint does not help. VACUUM
 * rebuilds the file from the live pages only, and it is the one remedy that
 * clears residue whatever freed the page and whenever — a revision months ago,
 * a prune, this removal — which is what "removed means gone" has to mean.
 *
 * **Order matters:** in WAL mode a VACUUM writes into the log, so the main file
 * is unchanged until a checkpoint. VACUUM alone reads as a no-op.
 *
 * `secure_delete = ON` for the chase's own connection was the cheaper candidate
 * and is NOT used: it measured clean on some shapes and left the middle and end
 * marks on others, because it only zeroes what THAT transaction frees — a page
 * freed by an earlier revision is not its business. A guarantee that depends on
 * page-allocation luck is not a guarantee.
 *
 * **Cost, measured, on a 17,000-memory store** (9.3 MB box 2, 16.6 MB box 3):
 * VACUUM 23 ms and 58 ms, checkpoint under a millisecond. Removal is a rare,
 * deliberate owner operation; this is not a price anyone will feel.
 *
 * It never throws (CLI CONTRACT §5 G8): by the time this runs the rows are gone
 * and the record is written. A contended VACUUM is a line in the report saying
 * what is still there and what clears it — never silence, and never `nothing`.
 *
 * **When somebody reads the file** the VACUUM is done and the log can't be emptied (2027-01-01). Then the round it is
 * in is returned: what is left is to see that round go (`finishBeside`), and nothing here is done again. Next to a
 * backup that is every time. `wait` false hardly waits for a writer and never for a reader. This used to wait inside
 * the checkpoint, five seconds and, with others saving, far longer: on a server everybody did, and the worker, a process
 * of its own, kept the server from saving.
 */
function reclaim(dir: string, file: FileName, chased: string[], unchased: string[], wait: boolean): string | null {
  const path = FILES[file](dir);
  const surface = `${file === "index" ? "cache " : ""}write-ahead log and freed pages`;
  // A database that is not there has nothing to reclaim. Box 3 is rebuildable
  // and a store may never have built one.
  if (!existsSync(path)) return null;
  let db;
  try {
    db = openDb(path, wait ? {} : { busyTimeoutMs: HARDLY_MS });
    db.exec("VACUUM");
    // Busy when somebody was reading an older snapshot. Asked again a few times where waiting is allowed, and never
    // INSIDE the fold: SQLite keeps the write lock while it waits there, and nobody could save.
    let fold = foldWal(db);
    for (let again = wait ? FOLD_AGAIN : 0; fold.busy && again > 0; again -= 1) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, FOLD_APART_MS);
      fold = foldWal(db);
    }
    if (!fold.busy && fold.error === undefined) {
      chased.push(surface);
      return null;
    }
    const round = fold.busy ? walRound(path) : null;
    unchased.push(`${surface} (${round === null ? STILL_THERE : BESIDE_STILL})`);
    return round;
  } catch (err) {
    // The REASON rides along — a SQLite message is a code and a path, never
    // memory text (§5 G10) — because "could not" with no why is the silence
    // this whole report exists to remove.
    const why = isLocked(err) ? "the database was busy" : String((err as Error).message ?? err);
    unchased.push(`${surface} (${why}; ${STILL_THERE})`);
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      /* a handle that will not close has already said what it could */
    }
  }
}

/** One try, and no waiting: the next sweep has another. */
function emptyBeside(database: string): void {
  let db;
  try {
    db = openDb(database, { busyTimeoutMs: HARDLY_MS });
    foldWal(db);
  } catch {
    /* what is still in it is asked right after */
  } finally {
    try {
      db?.close();
    } catch {
      /* the same */
    }
  }
}

/** How long a server's erase waits for another's write to end. */
const HARDLY_MS = 100;
/** How often, and how far apart, the fold is tried again on a person's own computer or by a worker: a second in all. */
const FOLD_AGAIN = 5;
const FOLD_APART_MS = 200;

/** The same, once only the log is left and its words go by themselves. */
const BESIDE_STILL = "the memory's rows are gone, but its words may remain in the -wal file until whatever has the store open lets it go";

/**
 * THE ERASES THAT WAIT ONLY FOR THE WRITE-AHEAD FILE, looked at: `complete` for each whose words have left it. It reads
 * the `-wal` and nothing else, so it costs next to nothing and may be asked at any time; every sweep asks it, and so
 * may whoever has just emptied that file, or written over ALL that lay behind its newest round (`overwritten`, by the
 * database's path: only for a file where that was done to the end, or words could be taken for gone). Returns the databases still waited for, by path. Never throws.
 */
export function finishBeside(store: Store, opts: { onEvent?: RemovalOptions["onEvent"]; overwritten?: readonly string[] } = {}): string[] {
  const still = new Set<string>();
  const seen = new Map<string, boolean>();
  const past = (file: string, round: string): boolean => {
    const database = FILES[file as FileName]?.(store.dir);
    if (database === undefined) return false;
    const key = `${file} ${round}`;
    if (!seen.has(key)) {
      try {
        seen.set(key, pastRound(database, round, opts.overwritten?.includes(database) === true));
      } catch {
        seen.set(key, false);
      }
    }
    if (seen.get(key) !== true) still.add(database);
    return seen.get(key) === true;
  };
  for (const w of waitingBeside(store)) {
    // Each asked, so that every file still waited for is named.
    if (Object.entries(w.rounds).filter(([file, round]) => !past(file, round)).length > 0) continue;
    try {
      store.appendRemovalRecord({ memoryId: w.id, stage: "complete", actor: w.actor, reason: withReason(w.reason, w.missed ?? undefined) }, { unless: saidSo(store, w.id) });
      opts.onEvent?.("cli.removal.stage", { stage: "complete", target: w.id });
    } catch {
      /* the next look says it */
    }
  }
  // And the words another computer's erase took out of what sync keeps here, which no record of this store's names.
  const owing = store.syncRead((t) => t.get(DELETE_KEY.RECLAIM));
  if (owing?.startsWith(SYNC_BESIDE) === true) {
    try {
      const rounds = JSON.parse(owing.slice(SYNC_BESIDE.length)) as Record<string, string>;
      if (Object.entries(rounds).filter(([file, round]) => !past(file, round)).length === 0) store.syncStep((t) => t.get(DELETE_KEY.RECLAIM) === owing && t.set(DELETE_KEY.RECLAIM, null));
    } catch {
      /* the next look does it */
    }
  }
  finishAbsent(store);
  return [...still];
}

/** What a note of sync's says once the files are new: nothing, or what a `-wal` still has. */
const syncWaits = (rounds: BesideRounds): string | null => (Object.keys(rounds).length === 0 ? null : `${SYNC_BESIDE}${JSON.stringify(rounds)}`);

/** Of a memory that never was here that is all there was to do. Noted in the write that barred it (`deletes.ts#barId`):
 *  listed first, and with no note any more after that, the files have been folded since. */
function finishAbsent(store: Store): void {
  try {
    for (const u of absentUnsaid(store)) {
      if (store.syncRead((t) => t.get(DELETE_KEY.RECLAIM)) !== undefined) break;
      store.appendRemovalRecord({ memoryId: u.id, stage: "complete", actor: "self", reason: u.reason }, { unless: () => store.syncRead((t) => t.get(DELETE_KEY.RECLAIM)) !== undefined || !absentUnsaid(store).some((x) => x.id === u.id) });
    }
  } catch {
    /* the next look says it */
  }
}

/**
 * THE FILES WERE WRITTEN ANEW, each after its `marks` was read (`filesMark`): every erase that waited for that alone is
 * complete; or, where a `-wal` could not be emptied, waits for that (`rounds`, by the file's name). Never throws.
 */
export function finishFiles(store: Store, opts: { marks: readonly FilesMark[]; rounds: BesideRounds; at?: number; onEvent?: RemovalOptions["onEvent"] }): void {
  const upTo = Math.min(...opts.marks.map((m) => m.seq));
  for (const w of filesDue(store)) {
    if (w.seq > upTo) continue;
    try {
      if (Object.keys(opts.rounds).length > 0) noteBeside(store, w.id, w.actor, opts.rounds, { unless: saidSo(store, w.id), at: opts.at ?? store.now() });
      else {
        store.appendRemovalRecord({ memoryId: w.id, stage: "complete", actor: w.actor, reason: withReason(w.reason, w.missed ?? undefined) }, { unless: saidSo(store, w.id) });
        opts.onEvent?.("cli.removal.stage", { stage: "complete", target: w.id });
      }
    } catch {
      /* the next sweep comes back to it */
    }
  }
  try {
    store.updateMeta(FILES_OWED_KEY, (now) => (now !== undefined && opts.marks.every((m) => m.owed === now) ? null : undefined));
    // And of the words another computer's erase took out of what sync keeps here.
    store.syncStep((t) => {
      const now = t.get(DELETE_KEY.RECLAIM);
      if (now !== undefined && opts.marks.every((m) => m.sync === now)) t.set(DELETE_KEY.RECLAIM, syncWaits(opts.rounds));
    });
  } catch {
    /* written anew once more */
  }
  finishAbsent(store);
}

function filesDue(store: Store): ReturnType<typeof filesWaiting> {
  try {
    return filesWaiting(store);
  } catch {
    return [];
  }
}

function waitingBeside(store: Store): ReturnType<typeof besideWaiting> {
  try {
    return besideWaiting(store);
  } catch {
    return [];
  }
}

/**
 * What is true when the reclaim could not finish, and what clears it. Said in
 * the report rather than left as a silence: the ROWS are gone either way — this
 * is about pages no row points at, which a later removal or a named command
 * folds over.
 */
const STILL_THERE =
  "the memory's rows are gone, but its words may remain in pages no row points at until " +
  "the next successful removal or 'counterparts verify --dir <store> --rebuild'";

/**
 * The read-back a removal is only trustworthy with: is the id dark, is its prose
 * gone, and does any canonical file still hold its text? Ids only in, verdict
 * out — no body ever crosses this boundary.
 */
export function verifyRemoval(store: Store, targetId: string): {
  denied: boolean;
  /** True when the row carries no words: the body is blank. Named `proseGone`
   *  while the words were a file; it asks the same question of the column. */
  bodyGone: boolean;
  /** True while a row exists at all — after the chase it is a stripped skeleton. */
  rowSurvives: boolean;
  /** True when that row has been stripped of every content pointer. */
  rowTombstoned: boolean;
  /** Box-2 state that should be gone: edges, prospective windows, gate rows. */
  darkState: number;
} {
  const row = store.row(targetId);
  const tombstone = store.tombstones().find((e) => e.id === targetId);
  return {
    denied: store.deniedIds().includes(targetId),
    bodyGone: row === undefined || row.body === "",
    rowSurvives: row !== undefined,
    rowTombstoned: tombstone !== undefined && row !== undefined && rowTombstoned(row),
    darkState:
      store.edgesFrom(targetId).length + store.prospectiveFor(targetId).length,
  };
}

/** What one pass of the hold sweep did. Ids and counts only — never a word of a memory. */
export interface HoldSweepReport {
  /** Holds whose window (or a failed erase's backoff) had passed when the pass listed them, and erases cut short that it took up. */
  readonly due: number;
  /** Erased now, each with how many surfaces went unchased (0 is the whole chase). */
  readonly erased: readonly { readonly id: string; readonly unchased: number }[];
  /**
   * Claimed and not erased: the record could not be written, or the id would
   * not plan. Still hidden; tried again after a backoff (`claimRetryAfter`).
   * `attempt` is which try this was (1: the first failure).
   */
  readonly failed: readonly { readonly id: string; readonly why: string; readonly attempt: number }[];
  /** Listed but not claimed: undone, erased or claimed by another eraser in between. Nothing done. */
  readonly skipped: number;
  /** When the sweep may next act on a hold still active (epoch ms), or null when none is. */
  readonly nextAt: number | null;
  /**
   * The databases whose `-wal` is all that some erase still waits for, by path. Nothing is wrong: somebody has them
   * open. Whoever can empty or overwrite one does it after the sweep, then asks `finishBeside`.
   */
  readonly beside: readonly string[];
  /** Some erase waits for the store's files to be written anew (`files: "later"`): whoever has that done says so with `finishFiles`. */
  readonly files: boolean;
}

/**
 * THE ERASE AFTER THE HOLD (HD1, 2026-11-04): every memory a chat put on the
 * 24-hour hold whose window has passed is removed by THIS file's
 * `ownerRemoval` — the same plan, record, dark, chase and reclaim the console
 * runs — with the actor `self` and the hold's fixed reason.
 *
 * WHO MAY CALL IT is the point, and the caller-universality test pins it:
 * this directory, the background worker (`claude-code/bin/runner.ts`, local),
 * and hosted's ten-minute timer (`hosted/src/app.ts`). Nothing a model talks
 * to imports this file, so the model's call can only hide a memory; an
 * owner-side clock or the owner destroys it (CLI CONTRACT §1).
 *
 * ONE CLAIM PER ID, RIGHT BEFORE ITS ERASE (fix round R1): the list below is
 * only a list. Each id is claimed in its own transaction (`claimHold`: still
 * held, not undone, not claimed, its time come), so an undo that lands after
 * the list and before the erase keeps the memory, and of two sweeps (the
 * worker and the timer, or two workers) exactly one erases it. A failed
 * erase keeps its claim and is tried again after a backoff.
 *
 * Wall-clock time (`now`), never lived days. Never throws: one memory's
 * failure is counted and the next is tried.
 */
export function sweepHeldRemovals(
  store: Store,
  opts: Parameters<typeof sweepSteps>[1] = {},
): HoldSweepReport {
  return drain(sweepSteps(store, opts));
}

/**
 * The same sweep a step at a time (2027-01-01, a server's: everyone on it waits
 * while a step runs, and it lets them in between two): one erase, or the
 * reclaim that ends it. THE FILES ARE FOLDED ONCE, at the end, for all it
 * erased: the VACUUM is most of what an erase costs in a large memory, and the
 * last one clears what every one before it freed. Each erase's `complete` waits
 * for that, so the record never says more than is so. One cut short before it
 * is left at `chased`, and a later sweep does every step again and says it
 * (`chasedUnsaid`), whether or not anything is due.
 */
export function* sweepSteps(
  store: Store,
  opts: Pick<RemovalOptions, "onEvent" | "onStep" | "wait"> & { now?: number; /** The files are written anew by the caller, later (`HoldSweepReport.files`). */ files?: "later" } = {},
): Steps<HoldSweepReport> {
  const now = opts.now ?? store.now();
  // An undo that waited for the account and has its answer comes first.
  settleDeletes(store);
  const due = dueHolds(store, now);
  opts.onEvent?.("cli.removal.sweep.listed", { due: due.length });
  const told = {
    ...(opts.onEvent === undefined ? {} : { onEvent: opts.onEvent }),
    ...(opts.onStep === undefined ? {} : { onStep: opts.onStep }),
  };
  const erased: (Pick<Later, "finish"> & Partial<Later> & { id: string })[] = [];
  const failed: { id: string; why: string; attempt: number }[] = [];
  let skipped = 0;
  // FIRST, WHAT AN EARLIER ERASE LEFT HALF DONE (2027-01-01): dark, and its words still in the row.
  let taken = 0;
  for (const u of unfinishedErases(store)) {
    if (u.nextAt > now) continue;
    const later: Later[] = [];
    try {
      if (!claimUnfinished(store, u.id, now)) continue;
      taken += 1;
      const outcome = yield* removalSteps(
        store,
        { targetId: u.id, actor: u.actor, reason: u.reason, requestedAt: now },
        { ...told, claimed: true, finish: true, later },
      );
      if (outcome.unfinished === undefined) erased.push({ id: u.id, finish: () => outcome.unchased.length, ...later[0] });
      else failed.push({ id: u.id, why: WORDS_LEFT, attempt: u.tries + 1 });
    } catch (err) {
      // Its claim stands, and it is tried again after a longer wait.
      failed.push({ id: u.id, why: failureCode(err), attempt: u.tries + 1 });
    }
    yield;
  }
  // What was held with another, and isn't joined to it here, is a delete of its own once that one is gone: listed again.
  const tried = new Set<string>();
  const list = [...due];
  for (let hold = list.shift(); hold !== undefined; hold = list.shift() ?? dueHolds(store, now).find((h) => !tried.has(h.id))) {
    tried.add(hold.id);
    let claimed: boolean;
    try {
      claimed = claimHold(store, hold.id, now);
    } catch (err) {
      const why = failureCode(err);
      failed.push({ id: hold.id, why: why === "error" ? "claim-failed" : why, attempt: hold.claims + 1 });
      continue;
    }
    if (!claimed) {
      skipped += 1;
      continue;
    }
    const later: Later[] = [];
    try {
      // Deleted on another computer, and never here: nothing to remove, and its id stays barred. Also in an online memory
      // that no computer syncs with yet: a merge brought the delete.
      if (store.row(hold.id) === undefined) {
        eraseAbsent(store, hold.id);
        erased.push({ id: hold.id, finish: () => 0 });
        yield;
        continue;
      }
      const outcome = yield* removalSteps(
        store,
        // One the person asked to have gone now, and that was cut short before it began, is still that one.
        { targetId: hold.id, ...(askedNow(store, store.holdState(hold.id)) || saidElsewhere(store, store.holdState(hold.id)) === ELSEWHERE_FOR_GOOD ? { actor: "owner", reason: ASKED_NOW } : { actor: "self", reason: HELD_ERASE_WHY }), requestedAt: now },
        { ...told, claimed: true, later },
      );
      if (outcome.unfinished === undefined) erased.push({ id: hold.id, finish: () => outcome.unchased.length, ...later[0] });
      else failed.push({ id: hold.id, why: WORDS_LEFT, attempt: hold.claims + 1 });
    } catch (err) {
      failed.push({ id: hold.id, why: failureCode(err), attempt: hold.claims + 1 });
      // One that can't be erased keeps nothing else waiting: its copies go on their own.
      list.push(...heldCopies(store, hold.id).filter((id) => !tried.has(id)).flatMap((id) => store.holds(id)));
    }
    yield;
  }
  // WHAT HANGS ON ONES THAT NEVER CAME, erased just now or by another computer: the same chase, by the links alone.
  const hangs = store.syncRead((t) => keysUnder(t, DELETE_KEY.HANGS).map((k) => k.ref)) ?? [];
  for (let i = 0; i < hangs.length; i += ABSENT_AT_ONCE) {
    const some = hangs.slice(i, i + ABSENT_AT_ONCE);
    try {
      yield* chaseAbsent(store, some, opts);
    } catch (err) {
      // Still owed, and no `complete` is said for them: the next sweep tries again.
      for (const id of some) failed.push({ id, why: failureCode(err), attempt: 1 });
    }
    yield;
  }
  // Or for words another computer's erase took out of what sync keeps here.
  const fromSync = owingToSync(store.syncRead((t) => t.get(DELETE_KEY.RECLAIM)));
  // WHAT ANOTHER ERASE LEFT, once it is old enough to be dead and not running beside this one (`chasedUnsaid`): every step
  // again. Claimed before any row is read for the index, so what is said of them is so.
  const ours = new Set(erased.flatMap((e) => [e.id, ...(e.ids ?? [])]));
  const over = chasedUnsaid(store).filter((u) => {
    if (u.nextAt > now || ours.has(u.id)) return false;
    try {
      return claimUnfinished(store, u.id, now);
    } catch {
      return false;
    }
  });
  // And what one of these could not do a moment ago, a busy index say.
  const again = new Set([...over.map((u) => u.id), ...erased.flatMap((e) => ((e.left ?? []).length > 0 ? (e.ids ?? []) : []))]);
  // An index owed with no erase to show for it: killed before anything was blanked.
  const since = indexOwedSince(store);
  const owed = since !== null && now - since >= CLAIM_LEASE_MS;
  const left: Left[] = [];
  const later = opts.files === "later";
  // Left by a server this store came from, or it is none.
  const unwritten = filesDue(store);
  const asked = filesOwed(store);
  const written: FilesMark = { seq: Math.max(0, ...unwritten.map((u) => u.seq)), owed: asked, sync: fromSync };
  if (erased.length > 0 || again.size > 0 || owed || (!later && (fromSync !== null || unwritten.length > 0 || asked !== null))) {
    const pass = { store, ids: [...again], terms: "all" as const, chased: [], left, ...(opts.wait === undefined ? {} : { wait: opts.wait }), ...(opts.onStep === undefined ? {} : { onStep: opts.onStep }) };
    if (again.size > 0 || owed) {
      try {
        yield* follow({ ...pass, mark: yield* store.noteRows() }, (step) => step.files !== true);
      } catch {
        left.push({ step: "index", line: "cache" });
      }
      yield;
    }
    // One that failed before and can't be finished now either has had its files rewritten: not again on every try, since
    // next to a backup that sends the whole store each time.
    const stuck = (u: (typeof over)[number]): boolean => u.tries > 0 && left.some((l) => l.id === undefined || l.id === u.id);
    const fold = !later && (fromSync !== null || erased.length > 0 || unwritten.length > 0 || asked !== null || over.some((u) => !stuck(u)) || (over.length === 0 && left.length === 0));
    for (const file of AFTER.filter((step) => step.files === true && fold)) {
      yield* follow({ ...pass, mark: NOTHING_READ }, (step) => step === file);
      if (file !== AFTER.at(-1)) yield;
    }
    if (fold && left.every((l) => l.round !== undefined)) finishFiles(store, { marks: [written], rounds: besideRounds(left) ?? {}, at: now, ...(opts.onEvent === undefined ? {} : { onEvent: opts.onEvent }) });
    // The index was behind on an erase that no record names.
    if (later && owed && again.size === 0 && asked === null) store.setMeta(FILES_OWED_KEY, String(now));
  }
  // Only the one that was read: another may have come while the files were folded. With a reader on a file, what is left
  // is its `-wal`: that is looked at from now on (`finishBeside`), and nothing is rewritten for it again.
  if (!later && fromSync !== null && !left.some((l) => l.round === undefined && (l.step === "store file" || l.step === "index file"))) {
    store.syncStep((t) => t.get(DELETE_KEY.RECLAIM) === fromSync && t.set(DELETE_KEY.RECLAIM, syncWaits(besideRounds(left) ?? {})));
  }
  const files = left.filter((l) => AFTER.some((step) => step.files === true && step.name === l.step));
  sayWhatIsDone(store, over, left, { now, later, ...(opts.onEvent === undefined ? {} : { onEvent: opts.onEvent }) });
  const done: { id: string; unchased: number }[] = [];
  for (const e of erased) {
    // One whose own steps were all done waits for the files alone.
    const its = (e.left ?? []).length > 0 ? left : files;
    try {
      done.push({ id: e.id, unchased: e.finish(its, later) });
    } catch {
      // Erased, and its last record could not be written: counted, as anything left over is.
      done.push({ id: e.id, unchased: its.filter((l) => l.round === undefined).length + 1 });
    }
  }
  const active = store.holds();
  // Still owed: whoever keeps the time comes back for it, a hold due or not.
  const still = indexOwedSince(store);
  // What waits for a write-ahead file alone, this sweep's among them: looked at, and again in an hour; after a day, daily.
  let beside = finishBeside(store, told);
  // Whoever read it may only have stopped reading, with the file still open. It has grown past what a round takes by
  // then, so later ones never reach its end and nothing says the words have gone (B, 8 of 8 after 600 saves). Emptied
  // here instead. Not on a server: its backup always reads.
  if (beside.length > 0 && !later && opts.wait !== false) {
    beside.forEach(emptyBeside);
    beside = finishBeside(store, told);
  }
  const unsaid = filesDue(store);
  const waits = [...waitingBeside(store), ...unsaid].map((w) => (now - w.at > BESIDE_OVERDUE_MS ? BESIDE_OVERDUE_MS : CLAIM_LEASE_MS));
  // Words another computer's erase took out, and their file still to be written anew: a reader has it, or a fault.
  const syncOwed = store.syncRead((s) => s.get(DELETE_KEY.RECLAIM));
  const nextAt = soonest(syncOwed === undefined ? null : now + CLAIM_LEASE_MS, soonest(soonest(nextHoldAt(store), still === null ? null : Math.max(now, still + CLAIM_LEASE_MS)), waits.length === 0 ? null : now + Math.min(...waits)));
  opts.onEvent?.("cli.removal.sweep", { due: tried.size + taken, erased: done.length, failed: failed.length, skipped, waiting: active.length, ...(over.length === 0 ? {} : { again: over.length }), ...(waits.length === 0 ? {} : { beside: waits.length }) });
  return { due: tried.size + taken, erased: done, failed, skipped, nextAt, beside, files: later && (unsaid.length > 0 || filesOwed(store) !== null || owingToSync(syncOwed) !== null) };
}

/** After the steps, for each of these: `complete`, or what it waits for alone, or nothing yet and told. */
function sayWhatIsDone(
  store: Store,
  those: readonly Pick<ChasedUnsaid, "id" | "actor" | "reason" | "missed">[],
  left: readonly Left[],
  { now, later, onEvent }: { now: number; later: boolean } & Pick<RemovalOptions, "onEvent">,
): void {
  const rounds = besideRounds(left);
  for (const u of those) {
    const its = left.filter((l) => l.round === undefined && (l.id === undefined || l.id === u.id));
    if (its.length > 0) {
      tellLeft(onEvent ?? ((): void => {}), [u.id], its);
      continue;
    }
    try {
      if (later) {
        noteFilesDue(store, u.id, u.actor, { unless: saidSo(store, u.id), at: now });
        continue;
      }
      if (rounds !== null) {
        noteBeside(store, u.id, u.actor, rounds, { unless: saidSo(store, u.id), at: now });
        continue;
      }
      store.appendRemovalRecord({ memoryId: u.id, stage: "complete", actor: u.actor, reason: withReason(u.reason, u.missed ?? undefined) }, { unless: saidSo(store, u.id) });
    } catch {
      /* the next sweep says it */
    }
  }
}

/**
 * EVERY PERSON CARD'S FACTS, ERASED (`person-cards-show clear`, decision 19), on a card or off it, with what the nights
 * kept about cards. Each has its own record and goes down the same steps as any erase, once for all of them (2027-01-02):
 * `complete` was said as soon as the row was blank, before the index and the files. Cut short, a sweep ends it.
 */
export function eraseCardFacts(store: Store, opts: Pick<RemovalOptions, "onEvent" | "onStep" | "wait"> = {}): { readonly erased: number; readonly left: readonly string[] } {
  const ids = [...store.cardFactIds()].filter((id) => store.row(id)?.body !== "").sort();
  if (ids.length === 0) {
    forgetCards(store);
    return { erased: 0, left: [] };
  }
  const reason = "every person card cleared";
  const terms = indexTerms(ids.map((id) => `${store.row(id)?.title ?? ""}\n${store.row(id)?.body ?? ""}`).join("\n"));
  let nights: NightsRead | undefined;
  try {
    nights = drain(readNights(store, ids));
  } catch {
    /* the chase asks for itself */
  }
  const mark = drain(store.noteRows());
  // All dark first, as every removal goes: stopped here, each fact is out of reach already, and a sweep takes its words.
  store.removalStep(() => {
    for (const id of ids) for (const stage of ["requested", "dark"] as const) store.appendRemovalRecord({ memoryId: id, stage, actor: "owner", reason });
    forgetCards(store);
  });
  const gone: string[] = [];
  const left: Left[] = [];
  for (const id of ids) {
    try {
      chaseRemoved(store, id, "owner", [], undefined, nights);
      gone.push(id);
    } catch {
      /* counted below; its words are still there, and a sweep tries again */
    }
  }
  const pass: After = { store, ids: gone, terms, mark, chased: [], left, ...(opts.wait === undefined ? {} : { wait: opts.wait }), ...(opts.onStep === undefined ? {} : { onStep: opts.onStep }) };
  drain(follow(pass, () => true));
  sayWhatIsDone(store, gone.map((id) => ({ id, actor: "owner", reason, missed: null })), left, { now: store.now(), later: false, ...(opts.onEvent === undefined ? {} : { onEvent: opts.onEvent }) });
  return { erased: gone.length, left: [...left.map((l) => l.line), ...(gone.length === ids.length ? [] : [`${String(ids.length - gone.length)} of the facts: hidden, and their words still there`])] };
}

/** For the files: no row is compared. */
const NOTHING_READ: EraseMark = { whole: false, rows: new Map(), owed: "" };

const soonest = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));

/** Dark, and its words still in the row: the chase failed or never ran (`core/removal-hold.ts`, `unfinishedErases`). */
function wordsLeft(store: Store, id: string): boolean {
  const row = store.row(id);
  return row !== undefined && (row.body !== "" || row.content_hash !== "");
}

/** What a sweep says of an erase that left the words where they were. */
const WORDS_LEFT = "words-left";

/**
 * Why an erase failed, as a short constant and never an error's message (G1 L6:
 * hosted writes this into its audit, which holds codes only; a message can name
 * a path or a store id, and its words are unbounded). A StoreError's or a
 * system error's `code` when it is a short constant; the refusal's reason from
 * `removal refused: <reason>`; else "error".
 */
export function failureCode(err: unknown): string {
  const e = err !== null && typeof err === "object" ? (err as { code?: unknown; message?: unknown }) : {};
  if (typeof e.code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(e.code)) return e.code;
  const refused = typeof e.message === "string" ? /^removal refused: ([a-z0-9-]{1,40})$/.exec(e.message) : null;
  return refused?.[1] ?? "error";
}

export { HELD_ERASE_WHY };

/** A newcomer's log may have years of deletes: this many to one write. */
const ABSENT_AT_ONCE = 50;

/**
 * THE CHASE OF MEMORIES THIS COMPUTER NEVER HAD (2027-01-02): it joined within their 24 hours, or was away since before
 * they were written. What hangs on them came all the same: the words of a feeling an update had copied, a reflection that
 * cites them, a night's journal. So it is the one chase, which goes by the id and doesn't ask for a row, and after it
 * what sync keeps of the rows it changed, and the steps that follow any erase. Their own words it has nothing to look by:
 * the nights that only quote them are named by whoever had those (`erase`'s `rows`).
 */
function* chaseAbsent(store: Store, ids: readonly string[], opts: Pick<RemovalOptions, "onStep" | "wait">): Steps<void> {
  const mark = yield* store.noteRows();
  store.withAction(
    () => {
      const held = store.removalSeq();
      const was = rowsSay(store);
      store.syncStep((t) => namesHere(store, t, ids));
      noteSaidAlso(store, ids);
      const found = ids.map((id) => chaseRemoved(store, id, "self")).some((r) => r.removed.length + r.neutralized.length > 0);
      const pages = store.syncStep((t) => ids.map((id) => emptyPagesNamed(store, t, id)).includes(true));
      // The saved wake may quote what was just taken out, and there is nothing to ask it with.
      if (found || pages) clearStaleWake(store, () => true);
      store.syncStep((t) => {
        // Words left rows now: another worker may have folded the files between the erase and this, and they stay in the
        // freed pages then. Nothing is called complete before the files have been folded after this write.
        owesFiles(t);
        for (const id of ids) t.set(`${DELETE_KEY.HANGS}${id}`, null);
        rowsTaken(store, t, ids);
      });
      return { held, did: outOfSync(store, ids, () => false, "cleaned", was) };
    },
    (x) => [...holdDraftsSince(store, x.held), ...(x.did?.again ?? [])],
  );
  // What isn't done here is owed (`indexOwedSince`), or says nothing of theirs: none of their own words were ever here.
  yield* follow({ store, ids, mark, terms: "all", chased: [], left: [], ...(opts.wait === undefined ? {} : { wait: opts.wait }), ...(opts.onStep === undefined ? {} : { onStep: opts.onStep }) }, (step) => step.files !== true);
}

/**
 * What sync keeps of these goes: the entries that carry them, under every id other computers know them by, and the ones
 * that only quote them. `before` the rows are clean, so that nothing more of it is sent from here, and once they are.
 * Also with sync off, where it was on: what had waited since then goes when it is on again.
 */
function outOfSync(store: Store, ids: readonly string[], says: ((text: string) => boolean) | null, when: "before" | "cleaned", was: ReturnType<typeof rowsSay> | null = null): ReturnType<typeof emptyQuoted> | null {
  if (!hasSynced(store["ops"]) || says === null) return null;
  return store.syncStep((t) => {
    const names = ids.flatMap((id) => namesOf(store, id));
    forgetWords(t, names, store.now());
    // The account sends nothing: its log is looked through once, when it can be told what stays.
    if (when === "before" && onAccount(store)) return null;
    const out = emptyQuoted(store, t, ids, names, { says, before: when === "before", ...(was === null ? {} : { changed: changedSince(store, was) }) });
    if (ids[0] !== undefined) sendAfter(t, ids[0], out.after);
    // With sync off nobody has to look: all rows are read when it is on again.
    if (when === "cleaned" && syncIsOn(store) && !onAccount(store)) lookForUntold(t);
    return out;
  });
}
