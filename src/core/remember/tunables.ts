/**
 * Every constant `remember/` has, in one visible place (the shape `physics/` set).
 *
 * CAL = calibration-required (scar §2.8): it must ship with a recorded measurement
 * against a real corpus, or ship disabled. Where a CAL number here is shipped
 * enabled, the reason is written next to it — the honest test is "what does being
 * wrong cost?", and for the two `updates:` thresholds the cost of being wrong is a
 * REFUSAL, which the contract already prices at zero (§5 G10: "a miss costs nothing
 * durable: the memory still lands").
 */
export const TUNABLES = {
  /** Below this, a claim is not worth a run: scraps ride to the next boundary
   *  (behavioral-spec §2 G8, v1's measured 200 bytes). */
  MIN_CLAIM_BYTES: 200,
  /** How long a claim file must sit untouched before a later claim treats it as a
   *  crashed run's leftovers and merges it back in. Any detached worker's watchdog
   *  must fire well INSIDE this window — see `validateWatchdog()` (scars E4, E5). */
  STALE_CLAIM_MS: 10 * 60_000,
  /** Hashes retained in the consumed ledger (dedup layer 2's tail). Bounded on
   *  purpose: it is telemetry-grade bookkeeping, not canonical memory. */
  CONSUMED_LEDGER_MAX: 2000,
  /** CAL. How long a session must go SILENT — no boundary of any kind — before
   *  the fallback may call it crashed and read its transcript. It is the third
   *  clause of the crash definition (uncovered spans ∧ no `session-end`
   *  boundary ∧ this window), and it has nothing to do with `STALE_CLAIM_MS`:
   *  that one ages a CLAIM FILE against a worker's watchdog, this one ages a
   *  SESSION against its author. `validateWatchdog()` is untouched by it.
   *
   *  TOO SHORT re-creates the bug this gate exists to kill: a live session that
   *  pauses is read as crashed, and the sweep paraphrases turns whose author is
   *  still holding the pen (measured 2026-09-04: 13 chunks, 61 sweep-minted
   *  memories beside 34 authored notes in one evening, twins that TAU_DUP 0.95
   *  can never merge). TOO LONG costs only DELAY: a genuinely crashed session's
   *  spans wait in the buffer for the next worker run past the window — nothing
   *  is lost, because nothing is dropped.
   *
   *  CALIBRATED, not guessed (scar §2.8). This started at 60 minutes on the
   *  cost asymmetry alone, and the live store falsified that on the owner's
   *  actual pattern: conversation session `c781252f` went silent from 22:21 to
   *  02:28 UTC — **four hours and seven minutes** — with the author still
   *  holding the pen, then resumed and authored 20 more notes. A 60-minute
   *  window would have swept that gap as a crash and produced twins for exactly
   *  the idle-then-resume shape this owner has. **12 hours** clears that
   *  measured gap with room, and still recovers a real crash the same day the
   *  next worker runs.
   *
   *  The FALSIFIER stays the same and stays owed: sessions swept under this rule
   *  that LATER received an authored deposit. A nonzero count is the window
   *  being too short again. */
  CRASH_STALE_MS: 12 * 60 * 60_000,
  /** Target bytes per fallback chunk. Chunking is per-chunk failure isolation
   *  (scar E1), not a token budget — the budget belongs to whoever injects the
   *  interpret function. */
  CHUNK_BYTES: 12_000,
  /** How many DISTINCT LIVED DAYS a span may fail on before the sweep stops
   *  paying for it: at this count it is QUARANTINED (written to
   *  `quarantine.jsonl`, never restored) instead of retried. The P0 fix traded
   *  silent loss for indefinite retry — one model call per boundary, forever,
   *  on the owner's account (replay-review 2026-08-26, "Poison-pill retry is
   *  unbounded"). This is that bound. Days, not attempts (PR-8 review): three
   *  Stop hooks inside one API outage are ONE day's failure and quarantine
   *  nothing; a poison pill fails on every day it is tried and is set aside on
   *  the third. */
  MAX_SPAN_FAILURES: 3,
  /** CAL. Content-match score floor for `updates:` resolution. Shipped enabled
   *  because failure = refusal = the memory lands unlinked. */
  UPDATES_FLOOR: 0.55,
  /** CAL. Required margin between the best and second-best candidate. Inside this
   *  margin the author's hint is a tiebreak; below the floor it is powerless. */
  UPDATES_MARGIN: 0.1,
  /** Candidates scored per resolution. */
  UPDATES_CANDIDATES: 8,
  /**
   * CAL. Byte cap for the SELF the fallback interpreter is woken with before it
   * reads a transcript (owner ruling 2026-09-17: "any background writer of
   * memories gets as much of the self as is reasonable before it reads a
   * transcript"). It is the compose budget handed to `self/`'s own composer, so
   * the declared trim order does the cutting — a cap is never iteration luck.
   *
   * `null` means THE ORDINARY WAKE BUDGET: the injection ceiling the host
   * reported for a live session's wake, so the fallback composes against the
   * number a live session composes against and there is one to calibrate rather
   * than two. (Not the same BUNDLE: the sweep's carries no prospective lane and
   * nothing protected, and a live wake subtracts its preface
   * reserve from this figure first.) A host that reported no ceiling composed no wake for its
   * live sessions either, and gets none here — no invented default (scar §2.18).
   *
   * Set a number only to hold the sweep's copy BELOW the live one, and record
   * the measurement that justified it: the cost of being wrong is prompt bytes
   * per chunk on the owner's account, and the cost of being too small is a
   * fallback that writes as a stranger again, which is the whole point.
   */
  SWEEP_WAKE_BYTES: null as number | null,
  /**
   * How long a session's CAPTURED TEXT is kept after it ended, when it owes
   * nothing (`retention.ts`). Owner's ruling 2026-09-23: seven days; Mike,
   * 2026-10-13: three — enough to cover a weekend for the "Last said here"
   * line (`handoff/last-exchange.ts`). Not CAL — it is a decision about how
   * long raw transcript may sit on disk, not a threshold a corpus could
   * calibrate. The DEFAULT: a host may set its own (`adapters/config.ts`,
   * `retention.afterWriteUpDays`) and hands it over on `RetentionSources`.
   * A session that OWES a write-up is kept past it — up to `RETENTION_MAX_MS`.
   */
  RETENTION_MS: 3 * 24 * 60 * 60_000,
  /**
   * THE CEILING (Mike, 2026-10-13): no session's captured text is kept more
   * than this long after its last activity, owed or not, open or not —
   * whichever of this and the clock above comes first. Calendar time, beside
   * coverage's lapse in days of use (`coverage/tunables.ts#LAPSE_DAYS_OF_USE`),
   * which still decides what is OWED; this decides what may be KEPT, so a
   * fortnight away loses only text nobody wrote up. A host may raise it
   * (`retention.maxDays`); nothing here keeps text past it.
   */
  RETENTION_MAX_MS: 14 * 24 * 60 * 60_000,
  /**
   * A RULE OR FACT THAT HOLDS UNTIL SOMETHING (FL3, 2026-12-16; the fluid-memory
   * proposal's part E, lightly held). The switch, OFF by default. On: a
   * `settlesWhen` sent WITHOUT `unresolved: true` is kept as the memory's
   * `meta.holdsUntil` instead of dropped ("until Gemini works", "until 0.4.9
   * ships"). No new field: the tool surface is unchanged. A version or pull
   * request it names is matched by the close hint's own matchers when a later
   * write says it was done (`close-hint.ts#holdsHints`, the answer's
   * `mayNoLongerHold`); a phrase that reads as a date ahead is sent on as the
   * `eventDate` too, at the door (the MCP door's cleaning, `readHoldsDate`);
   * anything else is listed for the nightly reflection
   * (`dream/reflect.ts#holdsOpen`). Off: dropped, as before, and nothing reads
   * a stored one but recall's line.
   */
  HOLDS_UNTIL: false as boolean,
  /**
   * WHAT AN UPDATE TAKES OUT OF VIEW (2026-12-23, an experiment, lightly held).
   * The switch, OFF by default. On: the answer to a `remember` or a
   * `session_end` entry whose `updates` settled as changed shows the sentences
   * of the old text that neither the new one nor another live memory states,
   * and asks the writer to keep what still holds
   * (the MCP adapter's `leaves-view.ts`). Off: the answers are as before, byte for byte.
   */
  SHOW_LEAVING: false as boolean,
} as const;

/**
 * Scar E4/E5, mechanized: a detached worker's watchdog must fire before its claim
 * looks stale, or two runs can hold the same spans. The contract asks for the
 * timeout to be "validated against the lock-staleness window" (§5 G1) — this is
 * that validation, exported so the adapter that owns detachment can call it.
 */
export function validateWatchdog(
  timeoutMs: number,
  staleClaimMs: number = TUNABLES.STALE_CLAIM_MS,
): { ok: boolean; reason: "OK" | "TIMEOUT_NOT_FINITE" | "TIMEOUT_EXCEEDS_STALENESS" } {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { ok: false, reason: "TIMEOUT_NOT_FINITE" };
  }
  if (timeoutMs >= staleClaimMs) return { ok: false, reason: "TIMEOUT_EXCEEDS_STALENESS" };
  return { ok: true, reason: "OK" };
}
