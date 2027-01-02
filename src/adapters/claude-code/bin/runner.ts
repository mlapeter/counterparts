#!/usr/bin/env bun
/**
 * The detached worker — everything the foreground hook refused to wait for.
 *
 * Started by `spawn.ts` with a pinned environment (`COUNTERPARTS_DATA_DIR` last)
 * and a watchdog it is TOLD about (`COUNTERPARTS_WATCHDOG_MS`), so the timeout
 * that guards this process is the same number the spawner validated against
 * `remember/`'s claim-staleness window. It arms that watchdog itself as well as
 * being subject to the parent's, because a child that hangs past the window can
 * hold spans a second run would also claim (scars E4/E5, SEAMS queued item 10).
 *
 * What it runs, in order (the composition root owns the order, not this file):
 *   0a. the LAGGED SEMANTIC CUE for the session that just spoke — before
 *       anything else, because it reads the live span buffer and the sweep's
 *       claim moves those spans out of it (`vectors.ts`). It runs on EVERY
 *       boundary, outside the sweep gate and regardless of its verdict: the cue
 *       expires after one turn, so a step that fired only when a session had
 *       crashed would leave the semantic channel dark on every ordinary turn;
 *   0b. one bounded EMBEDDING BACKFILL, on the same terms and for the same
 *       reason — the store's blind memories gain vectors at a guaranteed rate
 *       rather than only when a deposit happens to pay for one, and running it
 *       first means a long sweep cannot starve it;
 *   1. the crash-fallback sweep's GATE, over EVERY scope holding experience (§2 G9) —
 *      which SELECTS NOTHING unless a session actually crashed (uncovered spans,
 *      no `session-end` boundary, silent for `CRASH_STALE_MS`). This worker is
 *      spawned at every boundary for the flush and the cycle below; the sweep is
 *      a fallback and its ordinary answer is "nothing crashed", recorded as the
 *      durable `sweep.gate` row so the silence is evidenced (owner ruling
 *      2026-09-04, `remember/fallback.ts`);
 *   2. the Hebbian flush;
 *   3. the sleep cycle, whose last content write is the wake briefing;
 *   3a. the wake's catch-up (2026-09-30): re-rendered again when the page was
 *      written or a write-up landed since its last render (`refreshWake`);
 *   3b. WHAT IS NOT WRITTEN UP (2026-09-30): the coverage ledger's rows — a
 *      stretch owed, written up, lapsed — one per stretch per state
 *      (`core/coverage/`);
 *   3c. RAW TRANSCRIPT RETENTION (owner's ruling 2026-09-23): once per date —
 *      behind an `O_EXCL` latch under `spans/retention/` — a session's captured
 *      text is deleted 3 days after it ended when it owes no write-up and the
 *      registry does not hold it open, and 14 days after its last activity
 *      whatever is true — the configuration's `retention` block may set both
 *      (`config.ts#retentionClocks`; `remember/owes.ts` decides,
 *      `remember/retention.ts` deletes, and this file is the only one that may
 *      import the second), and one `remember.prune` row says what was deleted,
 *      what is waiting on a write-up, what is inside its clock and what is
 *      still open. Keyless, like every step but the sweep. (Before the snapshot,
 *      which since 2026-10-13 copies no conversation text at all.)
 *   4. the DAILY ROTATING SNAPSHOT (`adapters/snapshots.ts`), last and outside
 *      the cycle. Last because it copies the state the three steps above just
 *      left; outside because sleep must not learn that the floor is changing —
 *      it is not a `core/sleep/` phase and never becomes one. It runs in the
 *      `finally` below, so a boundary that FAILED still gets its copy: the day
 *      the worker breaks is the day a backup is worth most.
 *
 * **THE SWEEP NEVER INTERPRETS HERE** (keyless, owner 2026-09-24). It was an
 * opt-in that sent a crashed session's words to the Anthropic API; that path
 * was removed with the key. A session that ended before it was written up is
 * written up by the NEXT session in its project, at SessionStart, and step 1
 * records its gate row (`reason: "not-opted-in"`) and does nothing else.
 *
 * **IT DEGRADES, STEP BY STEP; IT DOES NOT REFUSE** (I32, 2026-09-11). Each
 * step asks its own question and records its own answer by name — the vector
 * steps' are `embedder-off` / `embedder-unavailable` — so a step that cannot
 * run says so where tomorrow can read it, and the others still run.
 *
 * It exits 0 on every path. Nothing about a failed run may reach the host.
 *
 * **IT SAYS WHERE ITS TIME WENT** (2026-10-30, `stepClock`): one `runner.steps`
 * row in the process log, last before the end.
 */
import { readFileSync, statfsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Counterpart, RUNNER_FAILED_EVENT } from "../../../core/counterpart.js";
import { recordCoverage } from "../../../core/coverage/index.js";
import { PAGE_HELD_SETTLE_MS } from "../../../core/self/index.js";
import { clearIdleCarries } from "../../../core/recall/index.js";
import { RETENTION_EVENT, retentionRow, retentionRuns } from "../../../core/remember/index.js";
import type { HostSessionEvidence, RetentionReport } from "../../../core/remember/index.js";
// THE DELETING HALF, by path, and from this file alone (PR #189 review, B1):
// `remember/index.ts` does not re-export it, and `test/cli.test.ts` pins every
// importer — nothing that holds a `Counterpart` can reach it.
import { pruneRetention } from "../../../core/remember/retention.js";
import type { TranscriptSource } from "../../../core/transcripts/index.js";
import { claudeCodeHost } from "../transcripts-wiring.js";
import type { MetaReader } from "../transcripts-wiring.js";
import { claudeCodeProjectsDir } from "../host-transcripts.js";
import { refreshTranscripts } from "../../transcripts.js";
import type { HostAid } from "../../transcripts.js";
import { fenceBeside, fenceStore, scopesPath } from "../../scopes.js";
// THE ERASE AFTER A CHAT'S HOLD (HD1): the one import of the console's removal
// outside `adapters/cli/` on local, pinned by `test/cli.test.ts`.
import { INSTALL_SYNCS, accountLog, realFetch } from "../../sync/account.js";
import { noteFolder } from "../../sync/folders.js";
import type { FetchLike as FetchLikeSync } from "../../sync/http-log.js";
import { endUnanswered } from "../../sync/sign-in.js";
import { signInOf } from "../../sync/sign-in-file.js";
import { syncRound } from "../../sync/round.js";
import { endWayBack } from "../../sync/way-back.js";
import { sweepHeldRemovals } from "../../cli/removal.js";
import { dataDir, describeGuardRefusal } from "../../../core/store/index.js";
import type { CacheVacuumReport, Store } from "../../../core/store/index.js";
import { hostSessionEvidence, installedVersion, rewindWriteUps, writeUpSources } from "../../sessions.js";
import { openLog } from "../../log/index.js";
import { BINARY, TRANSPILED } from "../../runtime.js";
import { installRoute } from "../../plugin.js";
import { usePrivateUmask } from "../../private-umask.js";
import type { Binary } from "../../runtime.js";

import {
  configLine,
  defaultConfigPath,
  implicitConfigRefusal,
  namedConfigRefusal,
  namedUnreadableRefusal,
  resolveConfigPath,
} from "../../config-path.js";
import type { ConfigChoice } from "../../config-path.js";

import { loadConfig, retentionClocks, withBudgetDefault, withEmbedderDefault } from "../../config.js";
import type { AdapterConfig } from "../../config.js";
import { identityCacheFor, openEmbedder } from "../index.js";
import type { LiveEmbedder } from "../embed-client.js";
import { DATA_DIR_ENV, SCOPE_ENV, SESSION_ENV, STORE_CLOCK_OFFSET_ENV, STORE_WAL_PAGES_ENV, SYNC_ONLY_ENV, WATCHDOG_ENV } from "../../spawn.js";
import { backfillVectors, laggedSemantic } from "../vectors.js";
import type { BackfillReport, LagReport } from "../vectors.js";
import { removeSidebarStatus, sidebarInstalled, writeSidebarStatus } from "../../sidebar-status.js";
import { askedOff, claudeAutoUpdate, pluginMarket, runUpdateCheck } from "../../update-check.js";
import type { FetchLike, UpdateCheckReport } from "../../update-check.js";
import type { SidebarWrite } from "../../sidebar-status.js";
import { runSnapshot } from "../../snapshots.js";
import type { SnapshotRunReport } from "../../snapshots.js";

/**
 * The default, unchanged: the same file the hook reads when nobody says
 * otherwise. `--config <absolute path>` and the `COUNTERPARTS_CONFIG` the
 * spawner pins override it in that order (`adapters/config-path.ts`).
 */
export const CONFIG_PATH = defaultConfigPath();

/**
 * Which configuration this worker will read, and which rule chose it. Exported
 * and injectable so the pinned case — the only one a hook produces — is provable
 * without a process.
 */
export function runnerConfigChoice(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): ConfigChoice {
  return resolveConfigPath(argv, env as Record<string, string | undefined>);
}

/** One run's share of the word index re-stem (v7): enough for a live-sized
 *  store in one run (the diagnosis's full rebuild, vectors and all, was 3.3 s),
 *  small enough that a run on a far larger store stops and resumes. */
const RESTEM_BUDGET_MS = 5_000;

export interface RunReport {
  readonly ran: boolean;
  /** `ran` covers the keyless run too: the day HAPPENED, minus the sweep. The
   *  step that did not is named on the durable `sweep.gate` row, not here. */
  readonly reason: "ran" | "sync-only" | "no-data-dir" | "observer" | "failed";
  readonly swept: number;
  readonly minted: number;
  readonly code: string | null;
  /** The next turn's semantic cue, and the vectors this run bought. Null when
   *  the run refused before reaching them. */
  readonly lag: LagReport | null;
  readonly backfill: BackfillReport | null;
  /** The day's copy of the store, or what stopped it. Null when the run refused
   *  before it opened a store at all. */
  readonly snapshot: SnapshotRunReport | null;
  /** The day's retention pass, or why it did not run. Null when the run refused
   *  before it opened a store at all. */
  readonly retention: RetentionJobReport | null;
  /** The word index's re-stem (v7 cache, 2026-10-19, an experiment), when this
   *  run did any: absent on an index that was already stemmed. */
  readonly terms?: { readonly ready: boolean; readonly examined: number; readonly changed: number; readonly ms: number };
  /** The transcript index's refresh (P8 lane S), when this run had a wiring. */
  readonly transcripts?: { readonly read: number; readonly added: number; readonly dropped: number; readonly pending: number; readonly ms: number; readonly busy: boolean } | { readonly unavailable: string };
  /** The covering index on the word index (LT1, 2026-10-30), when this run built
   *  it: absent on every run but the one. */
  readonly postings?: { readonly ms: number };
  /** The read indexes on box 2 (L1 step 2, 2026-12-01), when this run built any. */
  readonly readIndexes?: { readonly built: readonly string[]; readonly ms: number };
  /** The cache's VACUUM (L1 step 2), when this run reached the step: absent on a
   *  run that refused before opening a store. */
  readonly vacuum?: CacheVacuumReport;
  /** The sidebar's status file (`adapters/sidebar-status.ts`), written after the
   *  store closed; absent when the run was not asked to (no configuration path). */
  readonly sidebar?: SidebarWrite;
  /** The daily update check (`adapters/update-check.ts`), after the store
   *  closed; absent when the run was not asked to (no configuration path). */
  readonly updates?: UpdateCheckReport;
}

/** What the retention step came to on one worker run. */
export interface RetentionJobReport {
  /** `ran` — it planned and pruned (possibly nothing); `already-ran` — this
   *  date's row exists, or another worker holds this date's latch, so this run
   *  did nothing; `observer` / `failed` — named. */
  readonly reason: "ran" | "sync-only" | "already-ran" | "observer" | "failed";
  readonly date: string;
  readonly report: RetentionReport | null;
  /** Whether the `remember.prune` row landed. */
  readonly recorded: boolean;
  readonly code: string | null;
}

/** A run's counts before it has counted anything — the `STARTED` and
 *  `LATCH_HELD` rows carry these. */
const EMPTY_RETENTION: RetentionReport = {
  reason: "NOTHING",
  scopes: 0,
  deleted: 0,
  keptOwed: 0,
  keptYoung: 0,
  keptLive: 0,
  failed: 0,
  lines: 0,
  bytes: 0,
  unboundLines: 0,
  unboundSessions: [],
};

/**
 * WHAT THIS HOST KNOWS ABOUT A SESSION, for `remember/owes.ts` — now defined
 * once in `adapters/sessions.ts#hostSessionEvidence` (C2), because the
 * SessionStart write-up ask and the MCP write-up door read the same facts this
 * pass does, and neither of them may import this file. The old name stays.
 */
export const retentionHost: (store: Store) => (session: string) => HostSessionEvidence = hostSessionEvidence;

/**
 * THE RETENTION STEP — once per calendar date, keyless, and it never throws.
 *
 * ONCE PER DATE because the worker runs at every boundary and the rule is
 * measured in days. Two latches: this date's `remember.prune` row (the cheap
 * check), and beneath it the one that is atomic — `retention.ts` creates
 * `spans/retention/<date>.latch` with `O_EXCL` before it plans or deletes
 * anything, so two workers racing past the row check cannot both prune (PR
 * #189 review, m6). A run that FAILED leaves its row with `failed` counted and
 * is retried the next date: sessions it could not delete stay due. The date is
 * the worker's run date, which is UTC like every date this worker stamps — so
 * for a Pacific owner the pass happens at the first boundary after 17:00 local
 * (review n1, named rather than moved).
 *
 * What it may delete is decided by `remember/owes.ts` and nothing here: the
 * coverage ledger (`core/coverage/`) and this host's registry
 * (`retentionHost`) are the facts, and a session that owes a write-up, or that
 * the registry holds open, is never in any request.
 */
export function retentionJob(input: {
  counterpart: Counterpart;
  date: string;
  /** The configuration's two clocks (`config.ts#retentionClocks`); the
   *  defaults when absent. */
  clocks?: { retentionMs: number; maxMs: number };
  onEvent?: (name: string, data: Record<string, string | number | boolean | null>) => void;
}): RetentionJobReport {
  const { counterpart, date } = input;
  const emit = input.onEvent ?? ((): void => {});
  const none = { date, report: null, recorded: false, code: null } as const;
  if (counterpart.observer) return { ...none, reason: "observer" };
  const store = counterpart.store;
  try {
    if (retentionRuns(store).some((r) => r.date === date)) return { ...none, reason: "already-ran" };
    // THE SAME SOURCES THE WRITE-UP READS (`sessions.ts#writeUpSources`), so
    // what this pass keeps as owed and what the next session is asked to write
    // up are one set, by construction rather than by two copies agreeing.
    const sources = writeUpSources(store, input.clocks ?? {});
    // THE DATE IS VISIBLE FROM THE MOMENT IT IS HELD (re-review R7): a
    // `STARTED` row goes in as soon as the latch is taken, before anything is
    // planned, so a run the watchdog kills halfway leaves "started, never
    // finished" rather than a date that is spent and silent.
    const started = (): void => {
      try {
        store.appendEvent({
          name: RETENTION_EVENT,
          day: store.livedDay(),
          payload: retentionRow({ ...EMPTY_RETENTION, reason: "STARTED" }, date, sources),
          dedupKey: `${RETENTION_EVENT}:${date}:started`,
        });
      } catch (err) {
        emit("retention.record.failed", { code: err instanceof Error ? err.name : "UNKNOWN" });
      }
    };
    const report = pruneRetention(counterpart.spans, sources, { date, onLatched: started });
    if (report.reason === "ALREADY_RAN") {
      // Held, and still no row for the date at all: a run died between taking
      // the latch and writing its first row. Say so, once.
      if (!retentionRuns(store).some((r) => r.date === date)) {
        try {
          store.appendEvent({
            name: RETENTION_EVENT,
            day: store.livedDay(),
            payload: retentionRow({ ...EMPTY_RETENTION, reason: "LATCH_HELD" }, date, sources),
            dedupKey: `${RETENTION_EVENT}:${date}:held`,
          });
        } catch (err) {
          emit("retention.record.failed", { code: err instanceof Error ? err.name : "UNKNOWN" });
        }
      }
      return { ...none, reason: "already-ran" };
    }
    // The latch itself would not take (an unwritable `spans/`): nothing was
    // planned or deleted, and no row is written, so the next worker today tries
    // again rather than finding the date spent.
    if (report.reason === "IO_FAILED" && report.failed === 0 && report.scopes === 0) {
      return { ...none, reason: "failed", code: "LATCH_FAILED" };
    }
    // Lines gone from the head of a bucket move every part after them, so a
    // write-up of it part way through starts again rather than skip what moved.
    // Only that bucket: a write-up of the other lost nothing, and starting it
    // again on every pass could keep it from ever finishing.
    for (const session of report.unboundSessions) rewindWriteUps(store, session);
    let recorded = false;
    try {
      store.appendEvent({
        name: RETENTION_EVENT,
        day: store.livedDay(),
        payload: retentionRow(report, date, sources),
        dedupKey: `${RETENTION_EVENT}:${date}`,
      });
      recorded = true;
    } catch (err) {
      emit("retention.record.failed", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    emit("runner.retention", {
      reason: report.reason,
      deleted: report.deleted,
      keptOwed: report.keptOwed,
      keptYoung: report.keptYoung,
      keptLive: report.keptLive,
      failed: report.failed,
      lines: report.lines,
      unboundLines: report.unboundLines,
      recorded,
    });
    return { reason: "ran", date, report, recorded, code: null };
  } catch (err) {
    const code =
      err !== null && typeof err === "object" && typeof (err as { code?: unknown }).code === "string"
        ? (err as { code: string }).code
        : err instanceof Error
          ? err.name
          : "UNKNOWN";
    emit("retention.failed", { code });
    return { ...none, reason: "failed", code };
  }
}

/** A step's CPU goes on the row only when the step took this long: the row stays short. */
const STEP_CPU_FROM_MS = 5;

/**
 * THE WORKER'S OWN CLOCK (2026-10-30). Wall ms per step, CPU ms for the steps
 * long enough to ask about, and the process's whole CPU and its largest resident
 * size seen at a lap: one `runner.steps` row per run in the process log, so the
 * next read of "what does a worker spend its time on" needs nobody to measure it.
 * Wall alone can't tell work from waiting: a step whose wall is far above its
 * CPU was queued behind something else.
 */
/** The worker's budget for the transcript index, per run (P8 lane S): a run follows every boundary, so the rest waits for the next. */
export const TRANSCRIPT_WORKER_BUDGET_MS = 3_000;
/** The longest a round goes on starting requests; a big first one is finished over several runs. */
export const SYNC_BUDGET_MS = 60_000;

export function stepClock(): {
  lap: (step: string) => void;
  row: () => Record<string, number>;
} {
  const out: Record<string, number> = {};
  let wallAt = performance.now();
  let cpuAt = process.cpuUsage();
  let peak = 0;
  return {
    lap(step: string): void {
      const wall = performance.now();
      const cpu = process.cpuUsage();
      const ms = Math.round(wall - wallAt);
      out[step] = ms;
      if (ms >= STEP_CPU_FROM_MS) {
        out[`cpu.${step}`] = Math.round((cpu.user - cpuAt.user + cpu.system - cpuAt.system) / 1000);
      }
      peak = Math.max(peak, process.memoryUsage().rss);
      wallAt = wall;
      cpuAt = cpu;
    },
    row(): Record<string, number> {
      const cpu = process.cpuUsage();
      return { ...out, cpu: Math.round((cpu.user + cpu.system) / 1000), rssMb: Math.round(peak / 1_048_576) };
    },
  };
}

/**
 * One run. Exported and injectable so the whole worker is testable without a
 * process, a socket, or a real data directory.
 */
export async function runOnce(input: {
  config: AdapterConfig;
  date?: string;
  signal?: AbortSignal;
  /** The session this run follows, and its scope — pinned onto the child by the
   *  spawner (`SESSION_ENV` / `SCOPE_ENV`). Absent ⇒ no lagged cue is computed
   *  and none is claimed: a run nobody bound to a session has nobody to cue. */
  session?: string;
  scope?: string;
  /** Injected so the whole vector path is provable without the weights. */
  embedder?: LiveEmbedder | null;
  /** The package version this run is, for the wake's build stamp. Absent: the
   *  installed manifest's (`installedVersion`). Injected so a test can be an upgrade. */
  build?: string | null;
  /** The configuration this run read: the sidebar's status file is written
   *  beside it once the run is done (`adapters/sidebar-status.ts`). Absent: none. */
  sidebarConfigPath?: string;
  /** The configuration this run reads; the folder settings sit beside it. Absent: the one beside the store. */
  configPath?: string;
  /** THE DAILY UPDATE CHECK (U1b): the configuration this run read (its
   *  `updates.json` goes beside it), the fetch to make the one request with,
   *  and the environment its switches are read from. Absent: no check — a
   *  test, an embedder, or the directory flavor (`runtime.ts#TRANSPILED`). */
  updateCheck?: {
    readonly configPath: string;
    readonly fetch: FetchLike;
    readonly env: Record<string, string | undefined>;
    /** Claude Code keeps this plugin updated itself: no request. */
    readonly autoUpdate?: boolean;
  };
  /**
   * TRANSCRIPT SEARCH (P8 lane S): the index is refreshed after the day's
   * retention, so a span it struck loses its rows in the same run. `host`:
   * Claude Code's own transcripts (`transcripts-wiring.ts`), absent when off.
   * Absent altogether: no refresh (a test, an embedder).
   */
  transcripts?: {
    readonly scopesFile?: string;
    readonly host?: (captured: readonly string[], meta: MetaReader, aid: HostAid) => TranscriptSource | null;
    readonly budgetMs?: number;
  };
  /**
   * SYNC (2027-01-01, `adapters/sync/round.ts`): one round with the account when
   * this store has it on, before the cycle, so the wake rendered there has what
   * came in. `only`: nothing else is done (a session has just started).
   * Absent: no network, whatever the store says (a test, an embedder, hosted).
   */
  sync?: { readonly fetch: FetchLikeSync; readonly only?: boolean };
  /** How long this process took to reach `main()`, for the `runner.steps` row. */
  bootMs?: number;
  /** The wall clock the hold sweep reads (HD1). Absent: the store's. Injected
   *  so a test can step past the 24-hour window without waiting a day. */
  now?: () => number;
  /** The store's clock (`storeClockOf`, hosted's `storeClock` across the spawn).
   *  Absent: the system clock, as before. */
  storeNow?: () => number;
  /** The store's `walPages` (`walPagesOf`, hosted's across the spawn). Absent: SQLite's own, and no server beside this. */
  walPages?: number;
  onEvent?: (name: string, data: Record<string, string | number | boolean | null>) => void;
}): Promise<RunReport> {
  const { config } = input;
  const emit = input.onEvent ?? ((): void => {});
  const steps = stepClock();
  if (config.dataDir === undefined || config.dataDir.trim().length === 0) {
    emit("runner.refused", { reason: "no-data-dir" });
    return { ran: false, reason: "no-data-dir", swept: 0, minted: 0, code: null, lag: null, backfill: null, snapshot: null, retention: null };
  }
  if (config.observer === true) {
    // A cycle advances the clock, decays the store and rewrites the briefing:
    // the instrument mutating what it measures (§15 G3).
    emit("runner.refused", { reason: "observer" });
    return { ran: false, reason: "observer", swept: 0, minted: 0, code: null, lag: null, backfill: null, snapshot: null, retention: null };
  }

  // The embedder, when it is on. This is the composition root that backfills,
  // so an embedder wired only into `openAdapter` would be one the memories
  // never meet.
  // Past the observer refusal above; `config.dataDir` is the store opened below.
  const identityCache = identityCacheFor(config);
  const embedder =
    input.embedder !== undefined
      ? input.embedder
      : openEmbedder(config, { onEvent: emit, ...(identityCache === undefined ? {} : { identityCache }) });
  steps.lap("embedder");

  const counterpart = Counterpart.open({
    dir: config.dataDir,
    ...(config.snapshots?.dir === undefined ? {} : { snapshotsDir: config.snapshots.dir }),
    ...(embedder === null ? {} : { embed: embedder.embed, vectors: embedder }),
    ...(config.injectionBudgetBytes === undefined
      ? {}
      : { budgetBytes: config.injectionBudgetBytes }),
    ...(config.timeZone === undefined ? {} : { timeZone: config.timeZone }),
    // The host's "same as" links setting (S2): the worker runs the night's links phase.
    ...(config.sameLinks === undefined ? {} : { sameLinks: config.sameLinks }),
    ...(config.personCards === "off" ? { personCards: "off" as const } : {}),
    ...(input.storeNow === undefined ? {} : { now: input.storeNow }),
    ...(input.walPages === undefined ? {} : { walPages: input.walPages }),
    // The build stamps the wake it publishes, and a wake another build
    // published is re-rendered at step 3a (`version`, 2026-10-02).
    build: input.build === undefined ? installedVersion() : input.build,
    onEvent: (e) => emit(e.name, { ...(e.data ?? {}) }),
  });
  // Which folders keep their memories here, for sync (`core/store`, `fenceWith`).
  if (input.configPath === undefined) fenceBeside(counterpart.store, config.dataDir);
  else fenceStore(counterpart.store, input.configPath);
  // ONE DATE FOR THE WHOLE RUN, resolved before the first step that could
  // record anything. The `sweep.gate` row carries it; so must every failure row,
  // or a replay with a pinned date would dedup against the wall clock instead.
  // The person's day, in the store's zone (docs/time.md; UTC before 2026-09-25).
  const today = input.date ?? counterpart.store.today();
  // Read now, while the store is open: the update check runs after `close()`
  // (it needs no store, and holds none open across its network wait).
  // Fail closed: a store that will not say whether the person said stop is read as stop.
  const updatesAsked = input.updateCheck === undefined ? false : askedOff(counterpart.store, { failClosed: true });
  steps.lap("open");

  // The copy from before sync, on its day, whether sync is still on or not.
  const ended = endWayBack(counterpart.store, input.now?.());
  if (ended !== "none") emit("sync.way-back", { ended });

  const syncNow = async (): Promise<void> => {
    const sync = input.sync;
    // A sign-in the person never said yes to, past its time. Nothing else here opens a connection while sync is off.
    if (sync !== undefined) await endUnanswered(counterpart.store, sync.fetch, input.now?.() ?? counterpart.store.now()).catch(() => undefined);
    if (sync === undefined || counterpart.store.syncRead((t) => t.on()) !== true) return;
    // Nobody signed in here: a person's computer says so by itself (`sync/state.ts`), and the online memory is its own account.
    if (signInOf(counterpart.store).is !== "in") return;
    try {
      if (input.scope !== undefined) noteFolder(counterpart.store, input.scope);
      const r = await syncRound(counterpart.store, () => accountLog(counterpart.store, sync.fetch, input.signal), {
        budgetMs: SYNC_BUDGET_MS,
        between: () => {
          sweepHeldRemovals(counterpart.store, { ...(input.now === undefined ? {} : { now: input.now() }), onEvent: emit });
        },
      });
      emit("runner.sync", { ...r });
    } catch (err) {
      emit("sync.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    steps.lap("sync");
  };
  if (input.sync?.only === true) {
    await syncNow();
    try {
      counterpart.refreshWake({ at: today });
    } catch (err) {
      noteFailure(counterpart, emit, err instanceof Error ? err.name : "UNKNOWN", "wake", today);
    }
    counterpart.close();
    emit("runner.steps", { ...steps.row() });
    return { ran: true, reason: "sync-only", swept: 0, minted: 0, code: null, lag: null, backfill: null, snapshot: null, retention: null };
  }

  let lag: LagReport | null = null;
  let backfill: BackfillReport | null = null;
  try {
    // 0a. BEFORE THE SWEEP. The cue is read out of the LIVE span buffer and the
    // sweep's claim moves those spans out of it — run this after `sessionEnd`
    // and the session that just spoke has nothing left to be cued from.
    // BOTH or neither: a data dir is not a scope, and guessing one would look
    // in the wrong span stream and report `no-text` for a session that spoke.
    if (
      input.session !== undefined &&
      input.session.length > 0 &&
      input.scope !== undefined &&
      input.scope.length > 0
    ) {
      lag = await laggedSemantic({
        counterpart,
        sessionId: input.session,
        scope: input.scope,
        embedder,
        onEvent: emit,
      });
    }
    steps.lap("lag");
    // 0b. One bounded batch, before the variable-length sweep, so a long sweep
    // (or the watchdog that ends one) cannot starve the store's blind memories.
    backfill = await backfillVectors({ counterpart, embedder, onEvent: emit });
  } catch (err) {
    // Neither step may cost the run. A cue is a nicety; the sweep is the day.
    const code = err instanceof Error ? err.name : "UNKNOWN";
    emit("vectors.failed", { code });
    // DURABLE, now that the counterpart is open (I32): a vector step that failed
    // inside a detached process wrote to a ring that nothing ever read, and
    // stdio is ignored on this path by construction.
    noteFailure(counterpart, emit, code, "vectors", today);
  }
  steps.lap("backfill");

  // 0b'. INDEX WRITES THAT FOUND THE CACHE LOCKED (L1 step 2 review): a write
  // committed in box 2 whose words and vector could not be filed in time
  // (`Store#indexOne`) is indexed here, before the sweep and the VACUUM.
  try {
    const r = counterpart.store.reindexPending();
    if (r.indexed + r.deindexed + r.failed + r.left > 0) emit("runner.reindexed", { indexed: r.indexed, deindexed: r.deindexed, failed: r.failed, left: r.left });
  } catch (err) {
    noteFailure(counterpart, emit, err instanceof Error ? err.name : "UNKNOWN", "reindex", today);
  }
  steps.lap("reindex");

  // 0c. THE WORD INDEX RE-STEM (v7 cache, 2026-10-19, an experiment; check
  // ~10-22). A cache migrated from v6 holds surface words until this step
  // re-stems it — bounded per run, resumable, never at open (a hook cannot pay
  // for it). Until it finishes, lookups ask for both forms, so nothing is lost
  // meanwhile. A no-op on an index that is already stemmed.
  let terms: RunReport["terms"];
  try {
    const r = counterpart.store.restemIndex({ budgetMs: RESTEM_BUDGET_MS });
    if (r.examined > 0) {
      terms = r;
      emit("runner.terms", { ready: r.ready, examined: r.examined, changed: r.changed, ms: r.ms });
    }
  } catch (err) {
    noteFailure(counterpart, emit, err instanceof Error ? err.name : "UNKNOWN", "terms", today);
  }
  steps.lap("terms");

  // 0d. THE COVERING INDEX ON THE WORD INDEX (LT1, 2026-10-30). Once, in one
  // transaction, never at open: a hook cannot pay for it. A lock it loses is the
  // next run's to try.
  let postings: RunReport["postings"];
  try {
    const r = counterpart.store.coverPostingsIndex();
    if (r.built) {
      postings = { ms: r.ms };
      emit("runner.postings", { ms: r.ms });
    }
  } catch (err) {
    noteFailure(counterpart, emit, err instanceof Error ? err.name : "UNKNOWN", "postings", today);
  }
  steps.lap("postings");

  // 0e. THE READ INDEXES ON BOX 2 (L1 step 2, 2026-12-01): `memories_schema`
  // and `memories_told`, once, on a store already at this version; a fresh store
  // or the next migration has them from the DDL. Never at open, as 0d. A lock it
  // loses is the next run's to try.
  let readIndexes: RunReport["readIndexes"];
  try {
    const r = counterpart.store.buildReadIndexes();
    if (r.built.length > 0) {
      readIndexes = { built: r.built, ms: r.ms };
      emit("runner.read-indexes", { built: r.built.join(","), ms: r.ms });
    }
  } catch (err) {
    noteFailure(counterpart, emit, err instanceof Error ? err.name : "UNKNOWN", "read-indexes", today);
  }
  steps.lap("indexes");

  // 0f. SYNC, when it is on: read, then send.
  await syncNow();

  // Step 4's answer, filled in the `finally` below and joined to whichever of
  // the two results the boundary produced. A `let` rather than a fourth return
  // arm because the copy must happen on BOTH paths and before `close()`.
  let snapshotReport: SnapshotRunReport | null = null;
  let vacuumReport: CacheVacuumReport | undefined;
  let transcriptsReport: RunReport["transcripts"];
  let retentionReport: RetentionJobReport | null = null;
  let result: RunReport;
  try {
    // NO INTERPRETER, EVER (keyless, 2026-09-24). The sweep is told "skipped"
    // and records its gate row; a session that ended before it was written up
    // is the next session's to write up, and everything else still runs.
    const report = await counterpart.sessionEnd({
      date: today,
      at: today,
      sweep: { skipped: "not-opted-in" },
      // Whose boundary this is, for the `associate.flush` rows (2026-10-11).
      ...(input.session === undefined ? {} : { session: input.session }),
    });
    steps.lap("cycle");
    const swept = report.sweeps.reduce((n, s) => n + s.spansSwept, 0);
    const minted = report.sweeps.reduce((n, s) => n + s.proposals, 0);
    emit("runner.done", {
      day: report.cycle.day,
      scopes: report.sweeps.length,
      swept,
      minted,
      edges: report.edges.reason,
      // What this run carried in from the hooks' pending file — the host's own
      // learned association, which no hook writes any more.
      carried: report.carried?.reason ?? "threw",
      carriedRows: report.carried?.rows ?? 0,
      sweep: "next-session",
    });
    // 3a. THE WAKE CATCHES UP (2026-09-30): a page written, a memory or a
    // write-up accepted, or a handoff changed (2026-10-10) since the last
    // render re-renders it now, not at the next lived day. After the cycle, whose own render already caught up to what was
    // marked before it; nothing marked, nothing rendered.
    // Its own try: a render that fails costs the refresh, and the mark stays.
    // First, A HELD PAGE NO RUN END KEPT (review of #541): a night launched
    // from a session (the default `ask`) or a run killed after the hold never
    // reaches `runNight`'s keep, so a boundary keeps it once it has settled —
    // only while the page still stands where it was held.
    try {
      counterpart.self.keepHeldPage({ settledMs: PAGE_HELD_SETTLE_MS });
    } catch {
      /* the held page stays on its refusal row for the next boundary */
    }
    steps.lap("held");
    // NOT WHEN THE CYCLE STOOD ASIDE (`sleep/lease.ts`, review of #581): the
    // cycle holding the store renders the wake, and this worker's refresh
    // would render it a second time beside it.
    if (report.cycle.held === undefined) {
      try {
        const wake = counterpart.refreshWake({ at: today });
        if (wake.reason !== "current") emit("runner.wake", { reason: wake.reason, triggers: wake.triggers.join(","), bytes: wake.bytes });
      } catch (err) {
        noteFailure(counterpart, emit, err instanceof Error ? err.name : "UNKNOWN", "wake", today);
      }
    } else {
      emit("runner.wake", { reason: "held-elsewhere", triggers: "", bytes: 0 });
    }
    steps.lap("wake");
    result = {
      ran: true,
      reason: "ran",
      swept,
      minted,
      code: null,
      lag,
      backfill,
      snapshot: null,
      retention: null,
      ...(terms === undefined ? {} : { terms }),
      ...(postings === undefined ? {} : { postings }),
      ...(readIndexes === undefined ? {} : { readIndexes }),
    };
  } catch (err) {
    const code =
      err !== null && typeof err === "object" && typeof (err as { code?: unknown }).code === "string"
        ? (err as { code: string }).code
        : "UNKNOWN";
    emit("runner.failed", { code });
    // Durable before `close()` in the `finally` below — a worker that died at
    // the boundary is the failure a person most needs to be able to read
    // tomorrow, and this process's stderr goes nowhere (I32).
    noteFailure(counterpart, emit, code, "sessionEnd", today);
    result = { ran: false, reason: "failed", swept: 0, minted: 0, code, lag, backfill, snapshot: null, retention: null };
    // The boundary that threw is the step that took this time, or the first lap
    // in the `finally` would carry it under `coverage`.
    steps.lap("cycle");
  } finally {
    // 3b. WHAT IS NOT WRITTEN UP (2026-09-30, `core/coverage/`): one row per
    // stretch per state — owed, written up, lapsed — at every turn-end, keyless.
    // Before retention, so a lapse is recorded while its pieces are there to
    // count. Its own try: a ledger that will not read may not cost the rest.
    try {
      const host = hostSessionEvidence(counterpart.store);
      const covered = recordCoverage(counterpart.spans, counterpart.store, {
        now: counterpart.store.now(),
        zone: counterpart.store.zone(),
        host: (s) => ({ endedAt: host(s).endedAt }),
      });
      emit("runner.coverage", { ...covered });
    } catch (err) {
      emit("coverage.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    steps.lap("coverage");
    // 3c. RETENTION — on the failed path as well as the good one (a day whose
    // sweep broke still ages the text of sessions that owe nothing), with the
    // configuration's clocks. Its own try: a retention pass may not cost the
    // snapshot.
    try {
      retentionReport = retentionJob({ counterpart, date: today, clocks: retentionClocks(config), onEvent: emit });
      if (retentionReport.reason === "failed") {
        noteFailure(counterpart, emit, retentionReport.code ?? "UNKNOWN", "retention", today);
      }
    } catch (err) {
      emit("retention.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    steps.lap("retention");
    // 3d. TYPED WORDS LEAVE QUIET SESSIONS (2026-10-13): recall's carried cue
    // tokens are emptied in every session idle past the same ceiling, so a
    // session that ended or was killed does not keep them, and the copy below
    // does not take them. Every run, not once a date: it reads only rows that
    // still carry words. Its own try, like the steps above.
    try {
      const cleared = clearIdleCarries(counterpart.store, retentionClocks(config).maxMs);
      if (cleared > 0) emit("runner.carries", { cleared });
    } catch (err) {
      emit("carries.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    steps.lap("carries");
    // 3e. A CHAT'S DELETES, ERASED AFTER THEIR HOLD (HD1, 2026-11-04): every
    // memory `remember`'s `remove` put on the 24-hour hold whose window has
    // passed is removed by the console's own removal (`adapters/cli/`). This
    // file is the one importer outside `adapters/cli/` on local — the
    // caller-universality test pins it — so the model's call only hides, and
    // this owner-side clock erases. Before the day's copy below, so the copy
    // made after an erase does not hold it. Its own try, like the steps above.
    try {
      const swept = sweepHeldRemovals(counterpart.store, {
        ...(input.now === undefined ? {} : { now: input.now() }),
        // Beside a server: it can't save to the store while its files are written anew, so it has that done at a moment of
        // its own (`hosted/src/rewrite.ts`), and finds here what it is for.
        ...(input.walPages === undefined ? {} : { files: "later" as const }),
        onEvent: emit,
      });
      if (swept.due > 0) emit("runner.holds", { due: swept.due, erased: swept.erased.length, failed: swept.failed.length });
    } catch (err) {
      emit("holds.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    steps.lap("removals");
    // 3f. THE TRANSCRIPT INDEX (P8 lane S, 2026-12-06), after retention: a
    // span the strike took leaves the index in this same run (§5, B4), and
    // what the sources hold now is brought in, within a budget. Its own try,
    // like the steps above; it never writes the store.
    if (input.transcripts !== undefined) {
      try {
        const t = input.transcripts;
        const refreshed = refreshTranscripts({
          dataDir: config.dataDir,
          wiring: {
            buffer: counterpart.spans,
            meta: counterpart.store,
            ...(t.scopesFile === undefined ? {} : { scopesFile: t.scopesFile }),
            ...(t.host === undefined ? {} : { host: (captured: readonly string[], aid: HostAid) => t.host?.(captured, counterpart.store, aid) ?? null }),
          },
          budgetMs: t.budgetMs ?? TRANSCRIPT_WORKER_BUDGET_MS,
          now: counterpart.store.now(),
        });
        if (refreshed.index === null) {
          transcriptsReport = { unavailable: refreshed.reason };
          emit("runner.transcripts", { unavailable: refreshed.reason });
        } else {
          refreshed.index.close();
          const r = refreshed.report;
          transcriptsReport = { read: r.read, added: r.added, dropped: r.dropped, pending: r.pending, ms: r.ms, busy: r.busy };
          emit("runner.transcripts", { read: r.read, added: r.added, dropped: r.dropped, pending: r.pending, aged: r.aged, ms: r.ms, busy: r.busy });
        }
      } catch (err) {
        emit("transcripts.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
      }
    }
    steps.lap("transcripts");
    // 4. THE DAY'S COPY OF THE STORE — after everything above has written, on
    // the failed path as well as the good one, and before the store is closed.
    // It never throws by construction (`adapters/snapshots.ts`); the try is
    // belt and braces, because a backup that took the worker down with it would
    // be the mechanism defeating its own purpose.
    try {
      snapshotReport = runSnapshot({
        counterpart,
        dataDir: config.dataDir,
        ...(config.snapshots === undefined ? {} : { config: config.snapshots }),
        date: today,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
      emit("runner.snapshot", {
        reason: snapshotReport.reason,
        name: snapshotReport.name,
        kept: snapshotReport.rotation?.kept ?? 0,
        deleted: snapshotReport.rotation?.deleted.length ?? 0,
        ms: snapshotReport.ms,
      });
    } catch (err) {
      emit("snapshot.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    steps.lap("snapshot");
    // 4a. THE CACHE'S VACUUM (L1 step 2, 2026-12-01): box 3 rewritten in table
    // order, so a prompt after an idle minute reads its vectors in a few runs
    // instead of thousands. Last of the writes, after the cycle's decay has
    // rewritten `ranking`; at most once a local day and only once the file has
    // drifted (`cache.ts#cacheVacuumDue`). Box 2 never. It never throws; the try
    // is for the disk question.
    try {
      vacuumReport = counterpart.store.vacuumCache(today, { ...freeBeside(config.dataDir) });
      if (vacuumReport.reason !== "not-due") {
        emit("runner.vacuum", {
          reason: vacuumReport.reason,
          ms: vacuumReport.ms,
          drift: vacuumReport.drift ?? null,
          before: vacuumReport.bytesBefore ?? null,
          after: vacuumReport.bytesAfter ?? null,
          foldBusy: vacuumReport.foldBusy ?? null,
          code: vacuumReport.code ?? null,
        });
      }
    } catch (err) {
      emit("vacuum.threw", { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
    steps.lap("vacuum");
    counterpart.close();
    steps.lap("close");
  }
  // 5. THE SIDEBAR'S STATUS FILE (2026-10-14), last: what the Claude Code
  // sidebar shows, from what every step above left, through a handle of its
  // own (observer) opened after this run's closed. Detached, so no hook waits
  // on it; it never throws.
  let sidebar: SidebarWrite | undefined;
  if (input.sidebarConfigPath !== undefined && input.sidebarConfigPath.length > 0) {
    sidebar = writeSidebarStatus({
      configPath: input.sidebarConfigPath,
      dataDir: config.dataDir,
      ...(config.timeZone === undefined ? {} : { timeZone: config.timeZone }),
    });
    emit("runner.sidebar", { written: sidebar.written, reason: sidebar.reason, bytes: sidebar.bytes, ms: sidebar.ms });
  }
  steps.lap("sidebar");
  // 6. THE DAILY UPDATE CHECK (U1b, 2026-10-28), after the store closed and
  // beside the sidebar's file: at most one GET of npm's `/latest` a day,
  // carrying nothing about the person (`adapters/update-check.ts`). It never
  // throws, and the watchdog's signal ends it with the run.
  let updates: UpdateCheckReport | undefined;
  if (input.updateCheck !== undefined) {
    updates = await runUpdateCheck({
      configPath: input.updateCheck.configPath,
      config,
      asked: updatesAsked,
      env: input.updateCheck.env,
      date: today,
      fetch: input.updateCheck.fetch,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      ...(input.updateCheck.autoUpdate === true ? { autoUpdate: true } : {}),
    });
    emit("runner.updates", { reason: updates.reason, switch: updates.switch, code: updates.code ?? null, latest: updates.latest ?? null });
  }
  steps.lap("updates");
  emit("runner.steps", { ...(input.bootMs === undefined ? {} : { boot: input.bootMs }), ...steps.row() });
  return {
    ...result,
    snapshot: snapshotReport,
    retention: retentionReport,
    ...(vacuumReport === undefined ? {} : { vacuum: vacuumReport }),
    ...(transcriptsReport === undefined ? {} : { transcripts: transcriptsReport }),
    ...(sidebar === undefined ? {} : { sidebar }),
    ...(updates === undefined ? {} : { updates }),
  };
}

/**
 * The bytes free on the volume holding the store and on the one SQLite builds
 * its VACUUM copy in, for the VACUUM's disk check; each left out when it cannot
 * be asked (that check is then skipped, and a full disk fails the VACUUM softly
 * as a failed day). SQLite's temporary directory on Unix is the first of
 * `SQLITE_TMPDIR`, `TMPDIR`, `/var/tmp` that is set; on Windows the system's
 * temporary path, which `os.tmpdir()` reads.
 */
function freeBeside(dir: string): { free?: number; tempFree?: number } {
  const freeAt = (path: string): number | undefined => {
    try {
      const s = statfsSync(path);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      return undefined;
    }
  };
  const temp =
    process.platform === "win32" ? tmpdir() : (process.env["SQLITE_TMPDIR"] || process.env["TMPDIR"] || "/var/tmp");
  const free = freeAt(dir);
  const tempFree = freeAt(temp);
  return { ...(free === undefined ? {} : { free }), ...(tempFree === undefined ? {} : { tempFree }) };
}

/**
 * One durable row for a step that failed inside the detached worker.
 *
 * Pre-open failures are NOT covered here and do not need to be: the parent's
 * `adapter.spawn.refused` / `adapter.spawn.failed` row already says the worker
 * never got as far as a store. This is the other half — it opened one, and then
 * something went wrong where nobody was looking.
 *
 * `dedupKey` gates it to one row per step per calendar date, the same rule the
 * spawn rows follow, so a failure that repeats at every boundary is a fact and
 * not a flood. It never throws: a failed record may not turn a failed step into
 * a failed process.
 */
function noteFailure(
  counterpart: Counterpart,
  emit: (name: string, data: Record<string, string | number | boolean | null>) => void,
  code: string,
  step: string,
  date: string,
): void {
  if (counterpart.observer) return;
  try {
    counterpart.noteAdapterEvent(
      RUNNER_FAILED_EVENT,
      { code, step, date },
      { dedupKey: `${RUNNER_FAILED_EVENT}:${step}:${date}` },
    );
  } catch (err) {
    emit("runner.record.failed", { code: err instanceof Error ? err.name : "UNKNOWN" });
  }
}

/** The watchdog this process arms on itself, from the number it was told. */
export function watchdogMs(env: Record<string, string | undefined> = process.env): number | null {
  const raw = env[WATCHDOG_ENV];
  if (raw === undefined) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** The data dir this process was PINNED to. Never resolved from anywhere else. */
export function pinnedDataDir(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env[DATA_DIR_ENV];
  return raw !== undefined && raw.trim().length > 0 ? raw : null;
}

/** The session (and its scope) this process was told to follow. Read from the
 *  pinned environment for the same reason the data dir is: the spawner wrote
 *  them last, so nothing a caller exported can redirect the cue. */
export function pinnedSession(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env[SESSION_ENV];
  return raw !== undefined && raw.trim().length > 0 ? raw : null;
}

/**
 * The store's clock, when the spawner that owns one set it
 * (`spawn.ts#STORE_CLOCK_OFFSET_ENV`, hosted's `storeClock`): the system clock
 * plus that offset. Null otherwise, or when the number is not a whole one.
 */
export function storeClockOf(env: Record<string, string | undefined> = process.env): (() => number) | null {
  const raw = env[STORE_CLOCK_OFFSET_ENV];
  if (raw === undefined || raw.trim().length === 0) return null;
  const offset = Number(raw);
  if (!Number.isSafeInteger(offset)) return null;
  return () => Date.now() + offset;
}

/** The store's `walPages`, when the spawner set it (`spawn.ts#STORE_WAL_PAGES_ENV`). Null otherwise, or when it isn't a whole number above 0. */
export function walPagesOf(env: Record<string, string | undefined> = process.env): number | null {
  const pages = Number(env[STORE_WAL_PAGES_ENV] ?? "");
  return Number.isSafeInteger(pages) && pages > 0 ? pages : null;
}

export function pinnedScope(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env[SCOPE_ENV];
  return raw !== undefined && raw.trim().length > 0 ? raw : null;
}

export function isEntryPoint(argv1: string | undefined, url: string, binary: Binary | null = BINARY): boolean {
  // Never in the single binary, where every module shares one URL: its
  // dispatcher (tools/single-binary/main.ts) calls `start()` itself.
  if (argv1 === undefined || binary !== null) return false;
  return resolve(argv1) === fileURLToPath(new URL(url));
}

/**
 * This process's configuration and its pinned data dir.
 *
 * Exported and injectable so the runner's configuration path is provable
 * without a process (the entry point itself is not importable).
 */
export function runnerConfig(
  path = CONFIG_PATH,
  env: NodeJS.ProcessEnv = process.env,
): { config: AdapterConfig; reason: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    raw = undefined;
  }
  const loaded = loadConfig(raw);
  const pinned = pinnedDataDir(env);
  // THE EMBEDDER DEFAULT (config.ts#resolveEmbedder), the same rule the hook
  // applies, so the worker backfills with the table the hooks embed with. And
  // the hook's ceiling default (`config.ts#withBudgetDefault`), so the worker
  // and the night run render the wake the session start reads.
  return {
    config: withBudgetDefault(
      withEmbedderDefault({
        ...loaded.config,
        // The PIN wins. The spawner wrote it last precisely so nothing else can.
        dataDir: pinned ?? loaded.config.dataDir ?? dataDir(),
      }),
    ),
    reason: loaded.reason,
  };
}

async function main(): Promise<void> {
  const bootMs = Math.round(process.uptime() * 1000);
  const choice = runnerConfigChoice();
  // The second refusal is the explicit-dir guard (`config-path.ts#implicitConfigRefusal`):
  // armed, an UNNAMED configuration stands the worker down too, because the
  // default one names a store. Never armed on the live host.
  const refusal = namedConfigRefusal(choice) ?? implicitConfigRefusal(choice);
  if (refusal !== null) {
    // Same direction as the hook: a worker told to read a configuration it
    // cannot resolve — relative, or absolute and not there — does NOT fall back
    // to the default store. It says so and exits 0: nothing about a failed run
    // may reach the host. This one matters even though the spawner pins a path
    // the parent already read, because the pin travels through an environment
    // and a file can be moved between the two processes.
    process.stderr.write(`[counterparts] worker stood down: ${refusal}\n`);
    return;
  }
  const { config, reason } = runnerConfig(choice.path);
  const unreadable = namedUnreadableRefusal(choice, reason);
  if (unreadable !== null) {
    process.stderr.write(`[counterparts] worker stood down: ${unreadable}\n`);
    return;
  }
  // Detached, this stderr goes nowhere (`spawn.ts` runs the child with stdio
  // ignored); run by hand it is the line that says which file answered. The
  // record for a detached run is the pin itself — `COUNTERPARTS_CONFIG` in the
  // environment the spawner wrote — and the session record the parent left.
  process.stderr.write(`[counterparts] worker config: ${configLine(choice)}\n`);

  const timeout = watchdogMs();
  const controller = new AbortController();
  const timer =
    timeout === null
      ? null
      : setTimeout(() => {
          controller.abort();
        }, timeout);
  timer?.unref?.();
  // THE PROCESS LOG (`adapters/log/`) — the one place this detached run's
  // events outlive it, since its stdio goes nowhere.
  const log = openLog({
    dataDir: config.dataDir,
    proc: "worker",
    session: pinnedSession(),
    ...(config.timeZone === undefined ? {} : { timeZone: config.timeZone }),
    observer: config.observer === true,
  });
  log.start();
  const sidebarWanted = sidebarInstalled(process.env, homedir(), choice.path);
  if (!sidebarWanted && removeSidebarStatus(choice.path)) log.event({ name: "runner.sidebar", data: { removed: true } });
  const storeClock = storeClockOf();
  const walPages = walPagesOf();
  try {
    const report = await runOnce({
      config,
      configPath: choice.path,
      bootMs,
      signal: controller.signal,
      ...(pinnedSession() === null ? {} : { session: pinnedSession() as string }),
      ...(pinnedScope() === null ? {} : { scope: pinnedScope() as string }),
      // The store's clock, from the spawner that owns one (hosted's `storeClock`).
      ...(storeClock === null ? {} : { storeNow: storeClock }),
      ...(walPages === null ? {} : { walPages }),
      // Only where the sidebar is installed (the plugin); otherwise an old file goes.
      ...(sidebarWanted ? { sidebarConfigPath: choice.path } : {}),
      // The update check: never in the directory flavor, which reads nothing
      // of Claude Code's, and sends nothing unless the person turned on sync
      // (`runtime.ts#TRANSPILED`).
      ...(TRANSPILED ? {} : { updateCheck: workerUpdateCheck(choice.path) }),
      // Nothing is sent, and no connection opened, until sync is on and somebody signed in (`syncNow`).
      ...(!INSTALL_SYNCS ? {} : { sync: { fetch: realFetch, ...(process.env[SYNC_ONLY_ENV] === "1" ? { only: true } : {}) } }),
      // Transcript search (P8 lane S): the spans always; Claude Code's own files
      // when the switch is on and the person was told (read per run).
      transcripts: {
        scopesFile: scopesPath(choice.path),
        host: (captured, meta, aid) =>
          claudeCodeHost({ config, env: process.env, route: installRoute(process.env), store: meta, projectsDir: claudeCodeProjectsDir(process.env, homedir()) })(captured, aid),
        // As long as Claude Code keeps a transcript (its cleanupPeriodDays, lane S2).
      },
      onEvent: (name, data) => log.event({ name, data }),
    });
    log.end(report.reason, { swept: report.swept, minted: report.minted, code: report.code });
  } catch (err) {
    log.threw(err);
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * What this process's update check needs: the configuration's path, the
 * runtime's own `fetch`, this environment, and whether Claude Code keeps this
 * plugin updated itself (read only for a plugin copy).
 */
function workerUpdateCheck(configPath: string): NonNullable<Parameters<typeof runOnce>[0]["updateCheck"]> {
  const env = process.env;
  const market = installRoute(env) === "plugin" ? pluginMarket({ home: homedir(), env }) : null;
  const autoUpdate = market !== null && market !== "synced" && claudeAutoUpdate({ home: homedir(), env, market });
  return { configPath, fetch: (url, init) => fetch(url, init), env, ...(autoUpdate ? { autoUpdate: true } : {}) };
}

/** One worker run, then exit — what this file does as a script, and what the
 *  single binary's `runner` mode calls. */
export function start(): void {
  usePrivateUmask();
  void main().then(
    () => process.exit(0),
    (err: unknown) => {
      // Exit 0 either way — nothing about a failed run may reach the host — but
      // SAY why, the way the hook does. Before this line, the gap between the
      // two guards (a named configuration that names no store, nothing else
      // naming it) was a bare exit 0 (#80 review). Detached, this goes nowhere;
      // run by hand, it is the reason.
      const detail = err instanceof Error ? err.message : String(err);
      const remedy = `Set "dataDir" in ${runnerConfigChoice().path}, or set ${DATA_DIR_ENV}.`;
      process.stderr.write(`[counterparts] worker stood down: ${describeGuardRefusal(err, remedy) ?? detail}\n`);
      process.exit(0);
    },
  );
}

if (isEntryPoint(process.argv[1], import.meta.url)) start();
