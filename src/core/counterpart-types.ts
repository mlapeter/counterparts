/** The composition root's option, input and report shapes (moved out of `counterpart.ts`, 2026-10-11). */
import type { CardSaid } from "./dream/cards.js";
import type { FolderOn } from "./dream/slices.js";
import type { StartCardsShown } from "./person-cards-start.js";
import type { FlushReport } from "./associate/index.js";
import type { MintResult } from "./mint.js";
import type { ReaderSelf } from "./reader-note.js";
import type { Stance } from "./observer.js";
import type { ToldSurface } from "./told.js";
import type { PlainDue } from "./prospective/index.js";
import type { RecallTunables } from "./recall/index.js";
import type { Proposal, MalformedReason, InterpretFn, SweepReport } from "./remember/index.js";
import type { RevisionApplication } from "./revision.js";
import type { HeldUpdate, SlotOutcome } from "./reconsolidation.js";
import type { Recurrence } from "./time.js";
import type {
  IdentityCoreSpec,
  PageWriterMode,
  SelfTunables,
  WakeResult,
  ChapterAppend,
  WakeTrigger,
} from "./self/index.js";
import type { CycleReport } from "./sleep/index.js";
import type { AboutMark, Embedder, SaidBy, MemoryStatus } from "./store/index.js";

/** What `Counterpart.markAbout` did, or why it did nothing. */
export type MarkAboutOutcome =
  | {
      readonly ok: true;
      readonly id: string;
      /** The id asked for, when it was an earlier version of `id`. */
      readonly forwardedFrom?: string;
      readonly mark: AboutMark;
      readonly before: AboutMark | null;
      readonly changed: boolean;
      readonly archived: boolean;
      /** The why as recorded (credentials redacted), or null when none was given. */
      readonly why: string | null;
      readonly note?: string;
    }
  | { readonly ok: false; readonly reason: string; readonly detail: string };

/** Why a sweep carried a wake, or did not. One name, and it lands on the row. */
export type SweepWakeReason =
  /** A self was composed and at least one chunk's prompt carried it. */
  | "composed"
  /** No chunk was read, so no self was composed — the ordinary "nothing
   *  crashed" day. There was nothing to carry a wake to, and the run paid
   *  nothing for one: `bytes`, `elements` and the rest are 0. */
  | "not-reached"
  /** Nothing to carry: no element rendered (a fresh store, or one whose whole
   *  active set was stood aside). Today's behaviour, exactly. */
  | "cold-start"
  /** The host reported no injection ceiling and no cap was configured, so there
   *  is no budget to compose against — and none is invented (scar §2.18). */
  | "no-budget"
  /** A cap so small that not even the bundle's own furniture fits it. */
  | "no-room"
  /** Composition threw. The sweep runs on, cold; `code` says what happened. */
  | "failed";

/** What one sweep's wake composition produced. Internal to `sweepFallback`. */
export interface SweepWake {
  /** The block's body, or null when this sweep carries none. */
  readonly text: string | null;
  readonly reason: SweepWakeReason;
  /** Bytes of `text` as it will be sent, redaction included. 0 when there is none. */
  readonly bytes: number;
  /** The compose budget this run used, or null when there was none to use. */
  readonly cap: number | null;
  readonly elements: number;
  /** Elements the cap's trim order dropped — the cap having bitten. */
  readonly trimmed: number;
  /** Rows stood aside as protected, before any lane saw them. */
  readonly omitted: number;
  readonly code: string | null;
}

/**
 * How a credit was earned (2026-10-11): an id OPENED (`expanded`), a loud or
 * asked memory's words QUOTED (`quoted`), or named in a `drewOn` field — the
 * session saying it drew on a memory it was shown (`drewOn`). Carried on the
 * `recall.credit` row as `how`, aligned with `ids`.
 */
export type CreditHow = "expanded" | "quoted" | "drewOn";

/** What one `drewOn` field did (`Counterpart#creditDrewOn`). */
export interface DrewOnResult {
  readonly day: number;
  /** Distinct ids named, in the order given. */
  readonly named: number;
  /** Credited at the engaged tier, in the order given. */
  readonly credited: string[];
  /** Refused by name, in the order given: `not-shown`, `unknown-id`,
   *  `archived`, `handoff`, `superseded`, `faded-under-newer`, or recall's or
   *  physics' own reason (`already-credited-at-or-above`,
   *  `already-credited-today`, `birth-day`, `own-write`, `observer`, …). */
  readonly refused: { id: string; reason: string }[];
  /** Past the boundary's cap (`DREW_ON_MAX_PER_BOUNDARY`), not attempted. */
  readonly capped: string[];
  /** Dated memories whose open reminder window this stopped
   *  (`Prospective#actedOn`): acted on, so no more footnotes this window. */
  readonly actedOn: string[];
  /**
   * Pairs of named memories handed to the edge module as one co-use
   * (2026-10-11, Group 4 item 1): the ones credited, and the ones refused only
   * for their day cadence (the credit pass's own rule, `linksDespite`), each
   * pair at the referenced tier — one `HEBB_RATE` deposit. Written to the
   * pending file; the boundary's worker lands them. 0 when fewer than two.
   */
  readonly linked: number;
  /**
   * Named memories replaced by THIS session (F6b, 2026-10-20, lightly held):
   * superseded, or faded under a newer one, by a memory this session wrote or
   * one born today (`by`). Not refused: each went on to be credited like any
   * other (and may still be refused for its day cadence). Absent when none.
   */
  readonly replacedHere?: { id: string; by: string }[];
}

/** What one boundary's temporal contiguity pass did. Counts only. */
export interface ContiguityPass {
  readonly reason: "buffered" | "nothing-new" | "observer" | "failed";
  /** Sessions with a new memory, and the new memories themselves. */
  readonly sessions: number;
  readonly memories: number;
  /** New rows the NIGHTLY RUN wrote (a dream's gist or merge, a reflection's
   *  entry), which carry the launching session's id and are left out of
   *  contiguity — counted, never cut silently (review of #281, finding 1). */
  readonly excluded: number;
  /** Pairs an EARLIER pass planned whose boundary never recorded its flush —
   *  the process died between moving the cursor and writing the row, so they
   *  were dropped (at most once, by design) and are counted here instead of
   *  nowhere (review of #281, finding 3). */
  readonly lostEarlier: number;
  /** Pairs planned: with a real order between them (forward bias), or one batch (flat). */
  readonly pairs: number;
  readonly timed: number;
  readonly batch: number;
  /** Directed deltas at or under the conduct floor (see `ContiguityPlan`). */
  readonly underFloor: number;
  /** Pairs buffered for the flush, and refused (an endpoint not live, or pinned). */
  readonly buffered: number;
  readonly blocked: number;
  readonly frozen: number;
  /**
   * After the boundary's flush (review of #281, findings 2 and 9): buffered
   * pairs that LANDED as a conducting link, the pairs' own new links the count
   * cap evicted, other links it evicted at nodes contiguity touched, and those
   * nodes the outgoing bound scaled back. Absent from a pass that buffered
   * nothing, or one called on its own (`contiguityPass`), which has no flush.
   */
  readonly landed?: number;
  readonly evictedOwn?: number;
  readonly evictedOther?: number;
  readonly renormalizedNodes?: number;
  readonly code?: string;
  /** The same pass's write-time links (Group 4 item 2, 2026-10-11): what was in mind. */
  readonly atWrite?: AtWritePass;
}

/**
 * WRITE-TIME LINKS (Group 4 item 2, 2026-10-11; bench item 5): each new memory
 * the boundary's contiguity pass reads gets a faint link (`WRITE_LINK_WEIGHT`)
 * to what was in mind when it was written — what a deliberate question showed
 * near the write, and what recall showed its session in the last few turns.
 * Proposed, so room-only: `noRoom` pairs were refused, never forced. Counts
 * only, on the boundary's `associate.flush` row as `atWrite`. Off by default
 * since 2026-10-19, as an experiment (`WRITE_LINK_MAX` 0; check ~10-22): the
 * row then carries no `atWrite`.
 */
export interface AtWritePass {
  readonly reason: "linked" | "nothing-in-mind" | "failed";
  /** New memories that had something in mind, and the pairs planned for them. */
  readonly memories: number;
  readonly pairs: number;
  /** Pairs that landed (or already weighed at least the proposal). */
  readonly landed: number;
  readonly noRoom: number;
  readonly blocked: number;
  readonly frozen: number;
  readonly code?: string;
}

export interface CreditReferencesInput {
  readonly assistantTurns: readonly string[];
  readonly expansions: readonly string[];
  readonly deadline?: number;
  readonly now?: () => number;
}

export interface CreditSummary {
  readonly reason: "credited" | "nothing-to-credit" | "no-candidates" | "budget-exceeded" | "failed";
  readonly day: number;
  readonly considered: number;
  readonly expanded: number;
  readonly quoted: number;
  readonly credited: number;
  readonly unresolvedHandles: number;
  readonly skippedForBudget: number;
  /** Loud candidates whose prose would not read. Counted, never silently skipped. */
  readonly unreadable: number;
  /** Refusals keyed by the physics `CreditReason` (or recall's own gate reason). */
  readonly refused: Record<string, number>;
  readonly ids: string[];
  /** How each of `ids` was earned, aligned with it (2026-10-11). */
  readonly how: CreditHow[];
  /** Uses refused strength credit only for their day cadence that still joined
   *  the turn's links (2026-09-28; associate NOTES §13). */
  readonly linkedDespite: number;
  /** Every id the assistant EXPANDED this boundary, credited or refused — the
   *  OQ4 probe's input (`recall/probe.ts`): footnotes delivered ∩ later expanded. */
  readonly expandedIds: string[];
  /** Of those, how many this session had been shown as a QUIET POINTER — a
   *  memory only links reached (association build 2, 2026-09-28). Pointers
   *  shown are on each turn's `recall.decision` (`spread.pointersShown`);
   *  this is the other half: whether they get used. */
  readonly pointersExpanded: number;
  /** The ambient showings this boundary scored (2026-10-09): what recall showed
   *  this session since the last boundary that judged, by lane. Measurement
   *  only — nothing is strengthened, weakened or re-ranked by it. */
  readonly shown: ShownLanes;
  /** Of those, how many the replies neither expanded nor quoted, by lane. */
  readonly unused: ShownLanes;
  /** Their ids, oldest showing first: with `recall.decision`'s rows, a hit rate
   *  per memory and per lane. */
  readonly shownNotUsed: string[];
  /** The recall turn the scored stretch ends at (the session's `judged` mark
   *  after this pass); 0 when the session has shown nothing yet. */
  readonly judgedThrough: number;
}

/** Ambient showings by lane: shown loud, footnoted on the turn's own cues, or
 *  footnoted as a quiet pointer (reached only through links). */
export interface ShownLanes {
  readonly loud: number;
  readonly footnotes: number;
  readonly pointers: number;
}

/**
 * What one worker run did with the co-activation its hooks left on disk. Counts
 * only — the ids are in the edge rows, where they are the record.
 */
export interface PendingApplyReport {
  readonly reason: "flushed" | "failed" | "observer" | "nothing-pending" | "nothing-buffered";
  /** Claim files carried: this boundary's, plus any a dead run left behind. */
  readonly claims: number;
  /** Lines in them — one credit pass, or a fragment of a large one. */
  readonly passes: number;
  readonly pairs: number;
  readonly rows: number;
  readonly blocked: number;
  readonly evicted: number;
  /** Dead edge rows the flushes swept (2026-09-28). */
  readonly swept: number;
  /** Deltas drained and not landed — the failed arm's chosen direction. */
  readonly dropped: number;
  /** Pairs the pending file's cap refused while the hooks were writing it. */
  readonly pendingDropped: number;
  /** Lines in a claim that were not JSON. Counted, never swallowed. */
  readonly corrupt: number;
  /** Applied claims this run could not remove — the one doubling window. */
  readonly stuck: number;
  /** How old the oldest carried work was when it was applied. */
  readonly oldestMs: number;
  /**
   * Cue learning (R3): word-to-memory deltas carried, and the pair rows they wrote. Absent when none were carried.
   * `stopped` (R3S): of the deltas, those dropped because their word is on `associate.CUE_STOP_LIST`; absent while the list is empty.
   */
  readonly cues?: { readonly deltas: number; readonly rows: number; readonly dropped: number; readonly stopped?: number };
}

/** Telemetry: ids, counts, bytes, reasons, flags. NEVER body text (store §5 G10). */
export interface CounterpartEvent {
  at: number;
  name: string;
  ref?: string;
  data?: Record<string, string | number | boolean | null>;
}

/**
 * The LIVE half of an embedder — the half that may reach a network, kept apart
 * from `Embedder` because the store's socket is synchronous and a network call
 * is not. Whoever owns the host owns this, exactly as it owns `InterpretFn`
 * (`remember/INTERFACE-GAPS §3`); `adapters/claude-code/embed-client.ts` is the
 * implementation for this repo's first host, and nothing in `core/` names it.
 *
 * `warm` exists because the fallback sweep mints in batches: one batched call
 * for a chunk's accepted proposals, rather than one round trip each.
 */
export interface LiveVectors {
  vector(text: string): Promise<number[] | null>;
  warm(texts: readonly string[]): Promise<unknown>;
}

export interface CounterpartOptions extends Stance {
  /** Defaults to `dataDir()` — resolved by the store at call time, so tests redirect. */
  dir?: string;
  /**
   * The host's reported injection ceiling, in bytes (scar §2.18). It has NO
   * default anywhere in this package: absent, the briefing phase refuses to
   * render and events `briefing.no-budget`, which is the correct behaviour.
   * `wake()` can report it later, which is the ordinary path — the adapter
   * learns the ceiling from its host's configuration at session start.
   */
  budgetBytes?: number;
  embed?: Embedder;
  /**
   * The LIVE half of the same embedder: text in, vector out, and it may reach a
   * network. Injected separately from `embed` because the store's socket is
   * synchronous and a network call is not — the adapter that owns the host owns
   * the client, exactly as it owns `InterpretFn` (`remember/INTERFACE-GAPS §3`).
   *
   * Wiring it turns novelty from `no-chunk-vector` into a measurement on the
   * authored door. The gate's vector is NOT handed to the store: `Store.put →
   * indexOne` asks the sync `embed` for its own, by the same string. What keeps
   * that to one computation is the embedder (the static table remembers its
   * last text, `embed-client.ts#createStaticEmbedder`) — and an ordering that is
   * easy to break: the text embedded here is the GATE'S output, shaped by
   * `indexTextOf`, which is exactly what `Store.indexOne` will ask for.
   *
   * Embed the author's draft instead and BOTH halves fail at once: the novelty
   * is measured on text the gate redacted or rewrote (the redaction is
   * bypassed), and every gate rewrite — 18.9% of chunks in the replay corpus —
   * asks under a key the store never asks for, so the write pays for a vector it
   * then discards. `bridge.batteryGate` holds that order;
   * `test/claude-code.test.ts` holds it to it.
   */
  vectors?: LiveVectors;
  /** Retention window for the bounded logs. `store/` owns the default. */
  retentionDays?: number;
  /** Where the store's pre-migration copy goes; `store/` owns the default. */
  snapshotsDir?: string;
  /** The identity core's name is the OWNER's; there is no default (SEAMS F). */
  identity?: IdentityCoreSpec;
  onEvent?: (e: CounterpartEvent) => void;
  now?: () => number;
  /**
   * The person's zone, an IANA name — the host config's `timeZone`
   * (docs/time.md rule 2). Handed to the store, which every local date here
   * reads through (`Store#zone`). Absent: the machine's current zone.
   */
  timeZone?: string;
  /**
   * The host config's `pageWriter.mode` (owner ruling D3 on #256,
   * 2026-09-27): `off` means nothing writes the self page on its own — the
   * reflection too. It still reflects, keeps its entry and offers its share;
   * it does not write the page. Absent: `session`, the config's own default.
   */
  pageWriterMode?: PageWriterMode;
  /**
   * THE LOOK-BACK AND THE STORY RESERVE (A, 2026-12-04; one experiment, the
   * host's `"lookBack": true`, default off): every few nights the reflection
   * is offered a few older moments that never reached the page
   * (`dream/look-back.ts`), and day's end is held to the page's room less a
   * small reserve for a story (`self/stories.ts#STORY_RESERVE`). Absent or
   * false: neither, and nothing of either is read, written or said.
   */
  lookBack?: boolean;
  /**
   * THE MORNING SHARE, as the host wants it (2026-11-13, an experiment,
   * lightly held): `off` and the reflection still writes its entry but offers
   * no share (`reason: "host-off"`), and a share offered before is not
   * delivered. Absent or `on`: today's behavior.
   */
  shares?: "on" | "off";
  /**
   * "SAME AS" LINKS, as the host wants them (S2, 2026-12-20): `off` and the
   * night's `links` phase does not run, and a relay (`relayedFrom`) keeps its
   * provenance in meta but lays no link at birth and is read by the write's own
   * checks as any write: no link row is ever written. Absent or `on`: linked.
   * Hosted sets `off` unless `HOSTED_SAME_LINKS=1`.
   */
  sameLinks?: "on" | "off";
  /** Person cards off on this host, whatever the store's own settings say (`StoreOptions.personCards`). The hosted service sets it. Absent: the store decides. */
  personCards?: "off";
  /** `StoreOptions.walPages`, handed to the store. Absent: SQLite's own. */
  walPages?: number;
  /**
   * "COMING UP" NAMES WHAT IS AHEAD (2026-12-22, an experiment; `counterpart-coming-up.ts`): a wake delivered from the
   * published bundle names the next few dated items weeks out, as something to know, and counts the rest; `recall
   * "coming up"` and `"still open"` look as far. Reads only: when a reminder fires and what fades are untouched.
   * Absent: the lane and the handles as before. Only hosted sets it, on its stores with no wake budget.
   */
  comingUpAhead?: boolean;
  /**
   * At most this many morning shares offered a week — by the reflections dated
   * in the last 7 calendar days, in the store's zone
   * (`REFLECT_TUNABLES.SHARE_WEEK_DAYS`); past it, none is offered
   * (`reason: "weekly-cap"`). Every offered share counts, told or not yet.
   * 0 is the same as `off` (`reason: "host-off"`). Absent, or not a number of
   * zero or more: no cap.
   */
  sharesPerWeek?: number;
  /**
   * Which surface the door that opens this store serves (EX1, 2026-11-04):
   * `local` from the console, the hooks, the night run and the stdio memory
   * server; `hosted` from hosted's own server. A store whose starter memories
   * were planted in the OTHER surface's words has the unchanged ones switched
   * to this surface's (`told.ts#reviseTold`). Absent (the worker, which runs
   * for both; a test): never switches.
   */
  toldSurface?: ToldSurface;
  /**
   * The package version this process runs (2026-10-02), from the adapter that
   * knows it (`sessions.ts#installedVersion`). Each wake this process publishes
   * is stamped with it, and `refreshWake` re-renders a wake another build
   * published (`self/behind.ts`, the `version` trigger). Absent or null: no
   * stamp and no comparison — today's behaviour.
   */
  build?: string | null;
  /**
   * `self/`'s knobs over its defaults (`self/tunables.ts`). Absent: the
   * defaults. Added 2026-10-01 so the craft lane's switch
   * (`CRAFT_AT_DELIVERY`) can be turned off for a whole counterpart.
   */
  selfTunables?: Partial<SelfTunables>;
  /**
   * `recall/`'s knobs over its defaults (`recall/tunables.ts`). Absent: the
   * defaults. Added 2026-10-19 so a test can hold the in-line vector-count
   * guard (`SEMANTIC_INLINE_MAX_VECTORS`) at a size a fixture reaches.
   */
  recallTunables?: Partial<RecallTunables>;
}

/** What `wake()` returns: the bundle, plus what the host told us about itself. */
/** What a host says to have person cards at a start (`person-cards-start.ts`). */
export interface CardsAtStart {
  /** The folder setting, so a closed folder's facts stay out. */
  readonly foldersOn?: FolderOn;
  /** The most bytes the wake may come to before its spare room is someone else's: a reminder the host puts beside it. */
  readonly ceiling?: number;
}

export interface WakeOutcome extends WakeResult {
  /** The person cards this wake carries, for the host to record at delivery; absent when it has none. */
  readonly cards?: StartCardsShown;
  /** The ceiling this brain will compose to, or null if none was ever reported. */
  readonly budgetBytes: number | null;
  /**
   * The ids a wake ASSEMBLED at this delivery listed as a line rather than
   * whole (#489 C, `self/briefing.ts#asLine`); empty when it listed none or
   * the published bundle was delivered as it was. The adapter writes them to
   * the lookup ledger (`fit.index.wake`).
   */
  readonly lined?: readonly string[];
  /**
   * The open threads ("Still open") a wake ASSEMBLED at this delivery kept,
   * by id (context priming, an experiment, 2026-10-19): the host records them
   * for the session (`recall/prime.ts#noteWakeOpen`) as part of what is open
   * here. Empty when it kept none or the published bundle was delivered.
   */
  readonly threads?: readonly string[];
  /**
   * The open memories this delivery listed under "Still open", whatever its
   * road: the shaped and assembled ones' `threads`, or the published bundle's
   * (`self/#THREADS_SHOWN_KEY`) when it was delivered as it was. The host
   * records them as raised (`Counterpart#noteStillOpenShown`; the putty,
   * 2026-11-13). Absent on a read that isn't a delivery.
   */
  readonly stillOpenShown?: readonly string[];
  /** The head tag carries `WakeHere.headFields` (2026-10-20, ONE TAG). */
  readonly tagged?: boolean;
  /**
   * WHAT THIS DELIVERY CAME TO (F1, 2026-10-30; `counterpart-boundary.ts#wakeShape`):
   * bytes per section, the page's rung, and whether it was assembled here or is
   * the published bundle. Only on a delivery. The host writes it on its row.
   */
  readonly shape?: {
    readonly sections: Readonly<Record<string, number>>;
    readonly page: string | null;
    readonly assembled: boolean;
  };
}

/**
 * WHERE this session woke — the delivery-time facts the published bundle could
 * not know, beyond the date. Only the per-directory handoff pointer reads it
 * today (E1); absent means no pointer is looked for, which is what every
 * non-host caller (the dashboard, replay, the CLI) wants.
 */
export interface WakeHere {
  /** Person cards at the start (`people.cards.show` = `named-and-start`); absent, none, and the wake is as it was. */
  readonly cards?: CardsAtStart;
  /** The canonical directory this session opened in. */
  readonly scope?: string;
  /**
   * THE HOST'S FIELDS FOR THE HEAD TAG (2026-10-20, ONE TAG): `meet=…`,
   * `store=…`, put into the wake's opening comment after the furniture is
   * spliced (`self/briefing.ts#withHeadFields`), and only when the whole still
   * fits the ceiling, so they never take the room "Last here" needs (review
   * of #536). When they would not fit, the head is left as it was and
   * `Counterpart#wake`'s outcome says so (`tagged` false): the host then
   * carries them in a tag of its own.
   */
  readonly headFields?: readonly string[];
  /** The session id, for the `handoff.shown` row. Never guessed. */
  readonly session?: string | null;
  /**
   * The Counterparts version installed now, as the host adapter reads it
   * (2026-10-01): a handoff written by an older one says "written on 0.3.9,
   * 0.3.10 now" (the words since 2026-10-18). Absent: no such words.
   */
  readonly installed?: string | null;
  /**
   * The version a session OPENED with, from the host's registry
   * (`sessions.ts#SessionRecord.opened`) — for a handoff written before rows
   * carried their own (`handoff/#HANDOFF_META_BUILD`). Null when unknown.
   */
  readonly openedWith?: (session: string) => string | null;
  /**
   * May a chapter written in that directory be named in another directory's
   * wake? The host's scope setting, read at delivery (review of #311): only a
   * directory that is `on` exports; `off`, `paused`, `observer`, an unreadable
   * setting, or no way to ask (absent) keep its chapters where they were made.
   */
  readonly exportsFrom?: (scope: string) => boolean;
  /**
   * Is some folder other than this one switched off, or the setting unreadable (2027-01-02)? Asked only where the
   * published bundle would go out as it is: made for no reader, it has every folder's lines. Absent: no.
   */
  readonly foldersOff?: () => boolean;
  /**
   * THE HOST'S SESSIONS, for the "Today, elsewhere" line (2026-10-10): every
   * session its registry holds — which directory, when it started, its last
   * boundary, whether it ended or is still live. Host state, no content; the
   * line keeps today's, in other directories, that may be named here
   * (`exportsFrom`). Absent: the line names no session.
   */
  readonly sessions?: () => readonly WakeSession[];
  /**
   * Why the host started this session, as it says it (Claude Code's
   * SessionStart `source`: `startup`, `resume`, `clear`, `compact`). The shaped
   * wake folds nothing on a `compact`: the same session's model just lost what
   * it was shown (RF1). Absent: a start.
   */
  readonly source?: string;
  /**
   * A HOST WITH NO USE FOR HANDOFFS (2026-11-16, journal finding 18): one that
   * runs its own nights (`McpServerOptions.nights: "host"`), whose continuity
   * is its own record. True: the wake reads no handoff and says nothing of one
   * (no "No handoff here", no "Handoff, …" or "Last handoff" line, no older
   * handoffs) and names no other open session ("Open here now"), on the shaped
   * road and the assembled one. "Last here" and "Since, here" stay. Absent:
   * as before. `session_end`'s handoff field is unchanged.
   */
  readonly withoutHandoffs?: boolean;
  /**
   * ONLY DATES THAT ARE THIS READER'S (2026-12-26, another local app's chat): the wake put together at a start
   * leaves another folder's work out of "Coming up", by the rule its plain reminders already follow
   * (`Counterpart#plainAway`). The newer shape does so for every reader. Absent: as before.
   */
  readonly ownDatesOnly?: boolean;
}

/** One session in the host's registry, as `WakeHere.sessions` hands it. */
export interface WakeSession {
  readonly session: string;
  readonly scope: string;
  readonly startedAt: number;
  readonly lastAt: number;
  readonly live: boolean;
  /** When the host closed it, epoch ms; null or absent while it has not
   *  (the "Since you started" line's "ended", 2026-10-11). */
  readonly endedAt?: number | null;
  /** The model the host last saw in it, or null/absent (2026-10-20: the
   *  "Here, also open" clause names a session as "Last here" does). */
  readonly model?: string | null;
  /**
   * Nobody attends it: `claude -p`, an Agent SDK run, the like — the host's
   * entrypoint says so (2026-10-26, review of #636). "Last here" never names
   * one. Absent or false: a person's, the direction that keeps a session in
   * view when nothing is known of it (a record pruned, a host that cannot tell).
   */
  readonly headless?: boolean;
}

/**
 * v12 (2026-10-03): THE WRITER'S THREE FIELDS AS SENT, read and checked by
 * the door (`mcp/server.ts#readWriteFacts` drops what it cannot read, with a
 * note, and never refuses the memory for it). Per field: absent = not sent —
 * a revision (`updates:`, declared and resolved) carries it over from the
 * memory it revises; `null` = sent as none — nothing is carried.
 */
export interface SentFacts {
  readonly occurredOn?: string | null;
  readonly saidBy?: SaidBy | null;
  readonly status?: MemoryStatus | null;
}

/** The three fields' names, as a writer sends them. */
export type FactField = "occurredOn" | "saidBy" | "status";

/** The field a writer names people in, on `remember` and on a `session_end` entry. Its one spelling. */
export const PEOPLE_FIELD = "people";

/** What a deposit did with each person the writer named (`Schemas#namePerson`). */
export interface DepositPerson {
  readonly name: string;
  readonly ok: boolean;
  readonly reason: string;
  readonly id: string | null;
  readonly born: boolean;
  readonly refiled: boolean;
  /** Linked by no word: only the memories that name the person. */
  readonly namedOnly?: true;
  /** The card with a near name that the memory joined. */
  readonly joined?: string;
  /** Refused as near this card's name. */
  readonly near?: string;
}

/** What a deposit recorded of its tags (v14, lane B), and where they came from. */
export interface DepositTags {
  readonly tags: readonly string[];
  /** The memory this revision took them from because the writer sent none; null when they were sent. */
  readonly from: string | null;
  /** What the core's screen dropped (`tag-screen.ts`), said plainly; absent when nothing was. */
  readonly dropped?: readonly string[];
}

/** What a deposit recorded of the three fields (v12), and what it carried over. */
export interface DepositFacts {
  readonly occurredOn: string | null;
  readonly saidBy: SaidBy | null;
  readonly status: MemoryStatus | null;
  /** Fields taken from the memory this one revises because the writer left them out. */
  readonly inherited: readonly FactField[];
  /** The memory they were taken from, when any was. */
  readonly from: string | null;
  /** A plan status (`planned`, `proposed`, `asked`) the revised memory had and
   *  this one did NOT carry, because the write closed it in words at a dated
   *  memory or an open item (2026-11-19; W1, 2026-12-20,
   *  `counterpart-deposit.ts#carryFacts`). Absent otherwise. */
  readonly planDropped?: MemoryStatus;
  /** The revised memory's `occurredOn`, not carried onto an update told on a
   *  later day (2026-12-26, `counterpart-deposit.ts#carryFacts`). Absent otherwise. */
  readonly dateDropped?: string;
  /** The memory that holds that date, or the one an undated memory revised here had left it on (none: the date was taken off); and whether `done` was carried, not sent. */
  readonly dateLeft?: { readonly on?: string; readonly doneCarried: boolean };
}

export interface DepositContext {
  session: string;
  scope: string;
  /**
   * The writer's calendar day (2026-10-20), when the door knows it from its
   * own clock: what a `done` at a repeating reminder closes the occurrence
   * open on (`counterpart-deposit.ts#closeOccurrenceFor`). Absent: the
   * store's today. A write-up's `happenedOn` wins over it.
   */
  at?: string;
  /** v12: the writer's three fields, as sent (`SentFacts`). Absent: none sent. */
  facts?: SentFacts;
  /** A `saidBy` was sent and could not be read as owner, self or inferred (P8 lane W): not the owner. */
  saidByUnread?: boolean;
  /**
   * v14, lane B (2026-10-21): the memory's tags as the door read them
   * (normalized, screened). Absent: none sent — a revision carries its
   * memory's over (`carryTags`); `null` or empty: sent as none.
   */
  tags?: readonly string[] | null;
  /**
   * The people and AIs the writer says this memory is about, by name or
   * handle (2026-12-29, `PEOPLE_FIELD`): each gets a person's record at once
   * and the memory is linked to it (`Schemas#namePerson`).
   */
  people?: readonly string[];
  /**
   * What the memory is about, as the writer marked it (`me`, `us`, `owner`,
   * `work`, `world`), or null/absent when unmarked. Read at the mint only for
   * an UNCLAIMED memory's default floor (`physics.defaultClaimFor`, 2026-10-10);
   * the mark itself is recorded after the deposit, as before (`recordAbout`).
   */
  about?: string | null;
  /** The span this deposit IS (a jot's own words), withheld from the sweep. */
  ownSpanHash?: string | null;
  /** The model writing it, from host state (`MintOptions.model`); absent = NULL. */
  model?: string;
  /**
   * A READER HOST's write (2026-11-09, CX2, `reader-note.ts`): the host's name,
   * written to meta (`MintOptions.host`). Absent for the counterpart's own hosts.
   */
  host?: string;
  /**
   * A reader's note about ITSELF (CX2): kept, labelled, recallable, never
   * identity material. The door sets it and sends `about` as null beside it.
   */
  readerSelf?: ReaderSelf;
  /** A reader host's own feelings, said-by and `us`, as meta (CX2 fix round, option B; `reader-note.ts`). */
  readerMeta?: Readonly<Record<string, unknown>>;
  /**
   * Memories the same call wrote before this one (a dump's earlier entries):
   * the writer's own words of the same moment, never read as an earlier state
   * of this one by the slot detector (review of #420; the neighbours' rule,
   * review of #284 M1).
   */
  siblings?: readonly string[];
  /**
   * Written by the nightly run — its dream, writer or reflection child, or its
   * catch-up (`NIGHT_CHILD_ENV` / `NIGHT_RUN_ENV` on the door's server; lane
   * C3, 2026-10-21). The night retells; it is not the owner speaking now, so
   * its words never correct a belief at once (`revision.ts`).
   */
  night?: boolean;
  /**
   * RELAYS POINT HOME (S2): the id of the memory this one relays, read and
   * checked at the door (the MCP door's `readRelayedFrom`). The new memory carries it
   * and its relayer (this session) in meta, and the two are linked "same as".
   */
  relayedFrom?: string;
}

/**
 * `submitSessionEnd`'s context — and ONLY its (PR #192 re-review, NIT): a jot is
 * always its own session's words, so `submitJot` takes the plain
 * `DepositContext` and drops `cover` even from a caller that sends it.
 */
export interface SessionEndDepositContext extends DepositContext {
  /** Whose uncovered spans the deposit claims — `remember/proposals.ts#
   *  SubmitContext.cover`. Absent: the depositing session's own (every caller
   *  but the next-session write-up's door). */
  cover?: false | { readonly session: string };
  /** A WRITE-UP's deposit (2026-10-01): the memory is that session's, lived on
   *  `happenedOn`, and marked second-hand (`mint.ts#MintOptions.writeUp`).
   *  Absent: the depositing session's own memory, as ever. */
  writeUp?: { readonly session: string; readonly happenedOn: string | null };
}

export type DepositReason =
  | "minted"
  /** The same words as a forgotten memory, which is back (`bring-back.ts`). */
  | "brought-back"
  | "observer"
  | "malformed"
  | "duplicate-content"
  | "gate-rejected"
  | "gate-failed"
  | "io-failed";

/**
 * One plain reminder, claimed and due to be told (`Counterpart.plainReminders`).
 * The record `prospective/` hands out, plus `what`: the memory's title or its
 * first line (or, when that lead names another day, the sentence that names
 * this one's: `counterpart.ts#plainWhat`), which is the one piece of the memory's own words a host needs to
 * say it. The sentence around it is the host's.
 */
export interface PlainReminder extends PlainDue {
  readonly what: string;
  /** What the memory says of who may be told (`said-line.ts#sharingAsks`): said after `what`, which the host cuts. */
  readonly asks?: readonly string[];
  /**
   * CROSSED (SO1 step 3 fix round): another folder's work reminder that went
   * unsaid past its last day, told once wherever the person is, with its folder
   * named — that folder's name. Its latch is `Prospective.claimCross`, not a beat.
   */
  readonly crossFrom?: string;
}

export interface DepositResult {
  readonly deposited: boolean;
  readonly reason: DepositReason;
  readonly memoryId: string | null;
  readonly proposal: Proposal | null;
  readonly mint: MintResult | null;
  /** The battery's own name for its refusal, when the battery refused. */
  readonly gate: string | null;
  /** The secret families the gate took out of this deposit (`encode/secrets.ts`),
   *  accepted or refused. Names only, never a value. Absent when it took nothing. */
  readonly redacted?: readonly string[];
  /** With `brought-back`: the day that memory had been let go, when its event says. */
  readonly broughtBack?: { readonly letGoOn: string | null };
  /**
   * With `duplicate-content`, when a newer memory took the place of the one these words made (2027-01-02): which,
   * the day it did, and the newer one. `now` null: that one is held for deletion, and is never named.
   */
  readonly replaced?: { readonly id: string; readonly title: string; readonly on: string | null; readonly now: { readonly id: string; readonly title: string } | null };
  /** Span hashes this deposit took off the sweep's input pile. */
  readonly covers: readonly string[];
  /** Intake's own name for a malformed draft (`KIND_UNKNOWN`, `CONTENT_EMPTY`,
   *  …), when that is why it was refused. A bare "malformed" told the author
   *  nothing to fix (IMPROVEMENTS U11). */
  readonly malformed?: MalformedReason | null;
  /**
   * Present when this deposit REVISED a dated memory (`updates:`, declared and
   * resolved): the reminder the new memory carries after the carry-over, and
   * where it came from (`Counterpart#carryReminder`, review N7).
   */
  readonly reminder?: DepositReminder;
  /**
   * DONE FOR THIS TIME (2026-10-20, an experiment): a `status: done` at a
   * REPEATING reminder's id, with no date sent, closed the occurrence open
   * today and left the reminder as it was — its date, its repeat, its
   * standing (`counterpart-deposit.ts#carryReminder`). `closed` is null when
   * no occurrence was open today, so nothing was closed.
   */
  readonly occurrence?: DepositOccurrence;
  /**
   * What the declared `updates:` did (2026-09-29): which arm of the revision
   * dispatch ran, and — on the ordinary-memory arm — how the old memory was
   * settled, or why it was not. Absent when nothing was declared.
   */
  readonly revision?: RevisionApplication;
  /**
   * The declared `updates:` this deposit HELD (2026-10-09, the update guard):
   * a `changed` or `corrected` at a memory that looked unrelated to the new
   * one, so the new memory landed unlinked and the old one was not settled
   * (`Counterpart#guardUpdate`). The old memory's title and text ride out, so
   * the writer can settle it itself if it meant to. Absent otherwise.
   */
  readonly held?: HeldUpdate;
  /**
   * The open thread this deposit CLOSED (2026-10-01, lane 8): the memory it
   * revises was flagged `unresolved` and the author sent `unresolved` — false
   * (it is answered) or true (this memory carries it on). `closed` is false
   * when it was refused (`refused`: the revision step's own reasons — see
   * `Counterpart#closeThread`) or the clear did not land. `inherited` when the
   * author did not send `unresolved` and it was read off the memory revised
   * (UR1, `carryThread`): `open` carried on, `done` closed by a done,
   * `dateless` closed by `eventDate: "none"`. Absent otherwise.
   */
  readonly thread?: { readonly from: string; readonly closed: boolean; readonly refused?: ThreadRefusal; readonly inherited?: "open" | "done" | "dateless" };
  /** v12: the writer's three fields as recorded — after a revision's carry-over. */
  readonly facts?: DepositFacts;
  /** A `remind: "plain"` sent and stored quiet, by who said it (P8 lane W, `counterpart-deposit.ts#speakerQuiets`). */
  readonly remindQuieted?: true;
  /** v14, lane B: the tags recorded, and the memory they were carried from when the writer sent none. */
  readonly tags?: DepositTags;
  /** The people the writer named, and what became of each; absent when none were. */
  readonly people?: readonly DepositPerson[];
  /**
   * A FACT FOR A PERSON'S CARD (2026-12-29, `dream/cards.ts#sayOnCard`): the
   * memory was saved as about one person (`kind: person`, one name in
   * `people`), or it settled over a fact a card listed. On the card, with what
   * it displaced or replaced, or saved as an ordinary memory and why. Absent
   * when neither was so.
   */
  readonly card?: CardSaid;
  /**
   * The older memory the slot detector read this one as the newer state of
   * (2026-10-11, Group 2): proposed provisionally, for the writer to confirm
   * now or the dream tonight (`reconsolidation.ts#detectSlot`). Absent when
   * none qualified.
   */
  readonly slot?: Extract<SlotOutcome, { ok: true }>;
  /**
   * THE OLDER MEMORY THIS ONE RETOLD (C1, 2026-12-16): a near-copy, so the
   * engine settled it `changed` under this one (actor `detector`, source
   * `retell`), recorded on the trail and undoable by the session
   * (`reconsolidation.ts#detectRetelling`). Absent when none qualified or the
   * settle was refused.
   */
  readonly retold?: { readonly pair: string; readonly over: string; readonly title: string | null; readonly cosine: number };
  /** A relay (`relayedFrom`, S2): linked "same as" to what it names, or not, and the rule (never memory text). */
  readonly relay?: { readonly linked: boolean; readonly why: string };
  /**
   * What it is about, when the writer sent no mark and this revision took the
   * one of the memory it revises (2026-10-11, `Counterpart#carryAbout`).
   */
  readonly aboutCarried?: { readonly mark: AboutMark; readonly from: string };
  /**
   * A reader host's note about itself (2026-11-09, CX2, `reader-note.ts`):
   * sent so by the door, or made so because a revision would have carried `me`.
   */
  readonly readerSelf?: ReaderSelf;
  /**
   * A reader host's note about itself and the owner (2026-11-10, option B,
   * `reader-note.ts`): sent `about: us` at the door, or made so because a
   * revision would have carried `us`.
   */
  readonly readerUs?: ReaderSelf;
  /**
   * A reader host's `updates` at the counterpart's identity, not taken (option
   * B, 2026-11-10, `counterpart-deposit.ts#readerIdentityTarget`): the memory it
   * named is left as it was, and this one stands on its own.
   */
  readonly readerHeld?: { readonly over: string; readonly about: "me" | "us" | null; readonly why: string };
  /**
   * The title, when the writer sent none and this revision took the one of
   * the memory it revises (2026-10-14, `counterpart-deposit.ts#carryTitle`).
   */
  readonly titleCarried?: { readonly title: string; readonly from: string };
  /**
   * True when this write CLOSED a dated memory without a title: the old one
   * was not carried (it would read as still open), and the reply asks for one.
   */
  readonly titleAsked?: true;
  /**
   * THIS SYSTEM'S OWN PLUMBING (2026-11-04, TC1): the memory's subject is a
   * refused tool call, a permission prompt or what the session couldn't do
   * (`remember/own-plumbing.ts`), so it landed without what it sent of a date
   * (with its `remind` and repeat) and an open thread, and a `me` or `us` mark
   * is not written (`aboutRefused`: the door's `recordAbout` honours it).
   * Absent otherwise.
   */
  readonly ownPlumbing?: { readonly cue: string; readonly dropped: readonly ("eventDate" | "unresolved")[]; readonly aboutRefused: AboutMark | null };
}

/**
 * Why a deposit did not close the open thread it names (review of #313): the
 * revision step's own refusals for a protected or archived row. (Until
 * 2026-10-21 also `confidential` and `other-directory`; nothing produces
 * them since. An old `counterpart.thread.refused` event row may still carry
 * one.)
 */
export type ThreadRefusal = "protected-refuses-revision" | "target-archived";

/** A revision's reminder: carried over, replaced, or dropped — and moved. */
export interface DepositReminder {
  /** An occurrence a move had closed that this revision put back on its own day (fix round 2 of #949). */
  readonly reopened?: string;
  /** The memory the reminder came from — the one revised, or, when its reminder
   *  had already moved on, the memory holding it now. Its own date was cleared
   *  (kept in its version) when `moved`. */
  readonly from: string;
  /** The date the new memory carries, or null when the revision dropped it. */
  readonly eventDate: string | null;
  readonly remind: "plain" | "quiet" | null;
  /** How often the carried date comes round (2026-10-09), or null: once. */
  readonly recurring: Recurrence | null;
  /** A repeat — sent or carried — that the new date cannot take (only a day
   *  repeats), so it was dropped: said in the answer, never silently lost. */
  readonly recurringDropped?: boolean;
  /** The date of a one-off reminder a close in words (`unresolved: false`)
   *  spent while it was still ahead of the writer's day (2026-11-19): said
   *  loudly in the reply, so a wrong drop can be put back. */
  readonly droppedAhead?: string;
  /** Beside `droppedAhead`: the mode it had, for the put-back the reply teaches. */
  readonly droppedRemind?: "plain" | "quiet";
  /** The date was not inherited because the new words name another day ahead (DB4): `was` stays in `from`'s version, `days` are what the reply's `dateHint` names. */
  readonly namedOther?: { readonly was: string; readonly days: readonly string[]; readonly remind: "plain" | "quiet" };
  /** Which fields came from `from` because the author left them out. */
  readonly inherited: readonly ("eventDate" | "remind" | "recurring")[];
  /** False only when clearing `from`'s date failed (evented). */
  readonly moved: boolean;
  /**
   * On a CLOSE (the date dropped, or a `done` that spent it; 2026-10-14):
   * the other memories of the same reminder chain — `reminderFrom` and
   * `reminderMovedTo`, both ways from `from` — that still held a date and
   * had it cleared too (`counterpart-deposit.ts#closeReminderChain`). Absent
   * when there were none.
   */
  readonly alsoClosed?: readonly string[];
  /**
   * Memories of that chain still holding a date that this write could not
   * close (`closeThread`'s guard: a protected memory). Listed in the reply.
   */
  readonly chainSkipped?: readonly string[];
}

/** What a `done` at a repeating reminder closed (`DepositResult.occurrence`, 2026-10-20). */
export interface DepositOccurrence {
  /** The memory holding the repeating reminder; it keeps its date and its repeat. */
  readonly reminder: string;
  readonly recurring: Recurrence;
  /** The occurrence closed (its date), or null when none was open today. */
  readonly closed: string | null;
  /** True when it had been closed already (named in `drewOn`, or done earlier). */
  readonly already?: boolean;
  /** The next occurrence after the one closed (or after today), which comes back as normal. */
  readonly next: string | null;
  /**
   * Set when the write MOVED this occurrence (2026-12-04): the new day, which
   * the written memory holds as a one-off. The reminder keeps its anchor.
   */
  readonly movedTo?: string;
  /** One-offs an earlier move wrote that this write spent: a second move of the same time, or a done (fix round of #949). */
  readonly alsoClosed?: readonly string[];
}

/** `carryReminder`'s answer: the proposal to mint, and what it took from where. */
export interface ReminderCarryPlan {
  readonly proposal: Proposal;
  /** The dated memory being revised, or null when there is nothing to carry. */
  readonly from: string | null;
  readonly inherited: readonly ("eventDate" | "remind" | "recurring")[];
  readonly recurringDropped?: boolean;
  /** It was done, or closed in words: the date it had is recorded as done, not cancelled (`DATE_WAS_META`). */
  readonly done?: true;
  /** The date a close in words spent while still ahead (2026-11-19; `DepositReminder.droppedAhead`). */
  readonly droppedAhead?: string;
  /** Its mode then (`DepositReminder.droppedRemind`). */
  readonly droppedRemind?: "plain" | "quiet";
  /** Not inherited because the new words name another day ahead (DB4): the date left behind, and the days named. */
  readonly namedOther?: { readonly was: string; readonly days: readonly string[]; readonly remind: "plain" | "quiet" };
  /**
   * A `done` at a REPEATING reminder (2026-10-20): the memory holding it,
   * whose open occurrence the deposit closes. `from` is null then: nothing is
   * carried or moved, and the new memory is undated.
   */
  readonly occurrence?: { readonly holder: string; readonly recurring: Recurrence; readonly movedTo?: string; readonly occurrenceDate?: string };
  /** One-offs a move wrote for this repeat, still ahead, that go with a series moved or ended (fix round of #949). */
  readonly retire?: readonly string[];
  /** An occurrence a move had closed, sent back to its own day: reopened after the carry (fix round 2). */
  readonly reopen?: string;
}

export interface SweepEntry {
  /** The model call. Streaming, headroom and detachment are the adapter's
   *  (`remember/INTERFACE-GAPS` §3, SEAMS queued item 10). */
  interpret: InterpretFn;
  /** One scope, or every scope holding experience (spec §2 G9 — the default). */
  scope?: string;
  chunkBytes?: number;
  minBytes?: number;
  staleClaimMs?: number;
  /** How long a session must be SILENT before the fallback may call it crashed
   *  (`TUNABLES.CRASH_STALE_MS`). The replay harness overrides it, because a
   *  corpus of finished days is a corpus of sessions nobody will come back to. */
  crashStaleMs?: number;
  /** The calendar date this run belongs to, carried into the `sweep.gate` row so
   *  it is self-attributing. Absent ⇒ the row is attributed by lived day alone. */
  date?: string;
  /** Byte cap for the WAKE this sweep's interpreter is woken with. Absent ⇒
   *  `TUNABLES.SWEEP_WAKE_BYTES`, and absent there ⇒ the ordinary wake budget
   *  the host reported. No budget anywhere ⇒ no wake, and the row says so. */
  wakeBytes?: number;
}

/**
 * "The sweep did not run, and here is why" — a caller's way to say SKIPPED
 * rather than to say nothing.
 *
 * Added 2026-09-11 (I32). Until then `sweep: undefined` meant "no sweep", and
 * no sweep meant NO `sweep.gate` ROW AT ALL: a boundary whose worker could not
 * make a model call left exactly the same trace as a boundary nobody reached.
 * The gate row exists so silence is evidenced (constitution 16); a run that
 * skipped the sweep on purpose still owes the record, with the reason on it.
 */
export interface SweepSkipped {
  /** Why the caller did not sweep. One name, and it lands on the gate row.
   *  `not-opted-in` (roadmap C2, 2026-09-23): the sweep is an opt-in upgrade,
   *  and the owner has not opted in — whatever key is present. The next
   *  session in a crashed session's project writes it up instead. */
  readonly skipped: "no-credential" | "not-opted-in";
}

export interface SessionEndInput {
  /** The calendar date this cycle belongs to; `sleep/` defaults to today, UTC. */
  date?: string;
  /** The calendar date the horizon lane asks about. Absent ⇒ no horizon lane. */
  at?: string;
  /** When present, the crash fallback runs BEFORE the cycle, so anything it
   *  mints is inside the boundary that decays, consolidates and re-renders.
   *  A `SweepSkipped` runs no sweep and still writes the gate row, named. */
  sweep?: SweepEntry | SweepSkipped;
  /** Override the ceiling reported at wake, for this boundary only. */
  budgetBytes?: number;
  /** The session whose boundary this is, when the caller knows (2026-10-11):
   *  stamped on the `associate.flush` rows this boundary writes. */
  session?: string;
}

/** What an appended chapter comes back as, gate verdict included. */
export interface ChapterResult {
  readonly appended: boolean;
  readonly reason: ChapterAppend["reason"] | "gate-refused";
  readonly gate: { gate: string; reason: string } | null;
  readonly episodeId: string | null;
  readonly chapter: number;
  readonly created: boolean;
  /** The chapter's summary memory (2026-10-15): written, kept, refused… Null when nothing was written. */
  readonly summary: ChapterAppend["summary"];
}

export interface SessionEndReport {
  readonly sweeps: readonly SweepReport[];
  readonly edges: FlushReport;
  /** Temporal contiguity: what this boundary planned and buffered before its
   *  flush (2026-09-28). */
  readonly contiguity: ContiguityPass;
  /** The co-activation the hooks left on disk, applied here. Null if it threw. */
  readonly carried: PendingApplyReport | null;
  readonly cycle: CycleReport;
  readonly budgetBytes: number | null;
  /** The episode reconciler's pass: what the boundary ingested (§5 G12). */
  readonly episodes: EpisodeReconcileReport;
}

/** What one out-of-band wake re-render produced. Counts and bytes, never text. */
export interface RebriefReport {
  readonly rendered: boolean;
  readonly reason: "rendered" | "no-budget";
  readonly published: boolean;
  readonly day: number;
  /** The ceiling used, and the composed budget after the preface reserve. */
  readonly budgetBytes: number | null;
  readonly composeBudget: number | null;
  readonly bytes: number;
  readonly elements: number;
  /** Per-lane counts, as the render's own telemetry recorded them. */
  readonly counts: Record<string, number>;
}

/** What `refreshWake` came to: `current` when nothing put the wake behind. */
export interface WakeRefreshReport {
  readonly reason: "current" | "rendered" | "no-budget" | "observer";
  readonly triggers: readonly WakeTrigger[];
  readonly day: number;
  readonly bytes: number;
}

export interface EpisodeReconcileReport {
  readonly considered: number;
  readonly ingested: number;
  readonly regrown: number;
  readonly skipped: number;
}
