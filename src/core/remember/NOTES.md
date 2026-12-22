# `remember/` — implementation notes

*What the CONTRACT left open, and the simplest reading this implementation took
(CLAUDE.md: ambiguities get the simplest reading, recorded here). The CONTRACT is
the spec and is never edited from this file. Everything below is a working default,
revisable without ceremony.*

## 1. The buffer is a top-level `spans/` directory

Captured spans are lived experience that has not been encoded yet: not
reconstructible from anything (so not `cache/`, box 3), and losing them loses the
day (so not `tmp/`, which is `backup: false` and documented as inert leavings).
That leaves a new top-level directory, `<dataDir>/spans/`, and one cross-module
consequence: `store/paths.ts` `LAYOUT` does not classify it yet, so `Store.open()`
on a dir that already has spans throws `LAYOUT_UNCLASSIFIED`. The exact entry the
coordinator must add is in INTERFACE-GAPS.md #1. **This module writes nothing
outside `spans/`.**

## 2. Scope and session keys are hashes, with a legend

A scope is a project path (`/Users/<you>/proj`). Pasted into `join()` it either explodes
into nested directories or escapes the data dir entirely, so the on-disk key is
`hashText(scope).slice(0, 12)` and `spans/scopes.json` is the key → scope legend
that makes `sweepAll()` able to enumerate. Cursor files are keyed the same way, as
`cursors/<scopeKey>.<sessionKey>.json` — scoped since 2026-08-26, when the PR-1
review proved a session id under two scopes starved the second one's capture (a
session-only cursor let scope B read scope A's advance as NOTHING_NEW; 11 real
v1 session ids do span scopes). A pre-change `cursors/<sessionKey>.json` file is
orphaned, not migrated: the next capture re-reads from turn 0, which the hash
layer bounds to the spec'd G9-case-3 duplicate — harmless for greenfield v2.
Cost: an owner reading the directory needs the legend. Alternative rejected:
`encodeURIComponent`, which is reversible but produces 200-character directory
names on real paths.

## 3. One span per boundary, per stream

`capture()` joins the turns since the cursor into ONE span (behavioral-spec §2's
output shape), and the assistant's turns into a second span in a separate stream —
`assistant.jsonl` is never claimed and never swept; it exists as the substrate for
"was a surfaced memory actually used?" (contract §5 Outputs).

Consequence, and it is the specced one: a *growing* re-read of the same turns
produces a different hash, so hash dedup misses it and the CURSOR is what prevents
the duplicate. Where the cursor is also unavailable (a different session id reading
an overlapping transcript slice), the duplicate lands. That is contract guarantee 9
answered honestly rather than assumed away: **bounded duplication is acceptable,
loss is not**, and `remember.test.ts` asserts all three cases including the one that
duplicates. The upgrade if replay ever prices it too high — hash per TURN and trim
the overlap before joining — is available and deliberately not built (Amendment 15).

## 4. Jots live in the buffer (CONTRACT open question 3)

Answered the uniform way: a jot is a `Span` with `kind: "jot"` in `jots.jsonl`,
claimed and swept with everything else. The alternative (already-formed proposals in
the operational DB) is simpler in isolation but would give jots their own ordering,
dedup and claim semantics — a second lifecycle to keep honest. Jots do not move the
turn cursor: they are not transcript positions.

## 5. Boundary kinds: all three end a session

`stop`, `session-end` and `pre-compaction` all route through `boundary()`, all three
raise the ask (G11's mechanized half), and all three make a session eligible for the
fallback. This follows the contract's own sentence — "every session-ending path is a
boundary" — literally. If a host's `stop` turns out to fire per assistant response
rather than per session, the eligibility predicate is the line to revisit, not the
ask.

## 6. What "a truncated response" means when nothing reports a stop reason

`InterpretResult.stopReason` is optional because the injected function may not know
one. Present-and-not-in-`OK_STOP_REASONS` is a chunk FAILURE (scar E2); absent is
allowed through. Whoever injects a real model call is expected to set it — the
alternative, refusing every result with no stop reason, would make the seam
un-injectable from a plain function and would fail closed on a fallback path whose
whole job is not losing the day.

## 7. Rejection ordering in `submitProposal`

Observer → malformed (degrade to span) → content-duplicate → gate → coverage. Two
consequences worth naming: a *duplicate* is checked before the gate, so an identical
re-deposit costs no gate work and claims nothing new; and a gate FAILURE (the
injected function threw) is treated as a refusal, not as a pass — fail toward not
authoring, the same direction observer mode fails.

## 8. Coverage is claimed sequentially, with no N

§4.1 G4 says the engine claims "the most recent N uncovered spans". This
implementation claims *all* currently-uncovered spans of the proposal's session,
which partitions a session across successive proposals exactly as the guarantee
requires and needs no N to tune. Reopen if a real session shows one proposal
swallowing material a later one should have owned.

**Reopened 2026-10-11, for notes.** A real session did: on 10-10 one short mid-session
note claimed 18 unclaimed pieces (about 48 KB, 2.6 hours) as written up, and the next
night's catch-up rightly found nothing left to write. A note now claims its OWN TURN
(`SpanBuffer.claimCoverage#ownTurn`): its own span, and the conversation pieces whose
`from` is the note's own `from` — the cursor when it was written, so the prompt that
started the turn it sits in. That prompt is captured at the Stop AFTER the note, so
`capture` hands it to the note's claim then (`claimNotedTurn`: the first accepted note of
the turn, found by its `own` mark; nothing for a refused one). A note written in a turn
with no prompt of the person's — the reply to a Stop ask — claims only itself. Nor
does the turn go to the note when the capture holds something typed after a reply
(the host runs no Stop after an interrupt, so the next Stop's one joined span carries
the turn after too; review of #437, `spans.ts#typedAfterReply`). A
session-end write-up still claims everything unclaimed. On the 10-11 copy, 85 of 181
notes had claimed a backlog (214 pieces, about 230 KB where the text survives); 82 now
claim a turn piece. Decided by the coordinator, 2026-10-11, lightly held
(`docs/decisions.d/fix-coverage-jot-breadth.md`).

## 9. Deliberately NOT built here

- **Pacing counters / the episode ritual.** v1 paced a ritual off capture; no [M]
  guarantee in this contract mentions pacing, and Amendment 15 says machinery is
  earned. The one pacing-adjacent property that IS specced — injected context is
  kept in capture — is implemented (`enters()`).
- **Detached execution and the watchdog.** Detachment is the adapter's; this module
  exports `TUNABLES.STALE_CLAIM_MS` and `validateWatchdog()` so the adapter can
  prove its timeout fires inside the staleness window (scars E4/E5).
- **Streaming and retries.** Owned by whoever injects `InterpretFn` (scar E3).
- **The salience clamp.** `physics.clampSalienceAtSeam()` governs every memory; a
  proposal carries `claimed` and nothing here re-judges it.

## 10. Every declarable field has an admission test and a negative example (§2.16)

v1's `thread.open` shipped with no criteria and produced 33 opens and 0 closes in 13
days. Here, each field a draft may declare is validated in `intake()` with its own
named reason (`CLAIMED_OUT_OF_RANGE`, `KIND_UNKNOWN`, `ALIASES_NOT_STRINGS`, …) and
`test/remember.test.ts` pins a negative example for each one in a single table. A
new declarable field is not done until it has both.

The one field that is *not* an admission test but a resolution rule — `updates:` —
gets the whole of `updates.ts` and its own describe block, because a declared
address is the field most likely to be confabulated.

## 11. What is NOT verified live yet

The suite exercises real files in real temp directories, and the kill-mid-arc test
is a real second process that dies holding a claim. What has NOT run is the whole
arc against a host: an adapter injecting a real gate and a real interpret function,
detached, under a watchdog. Per CLAUDE.md's definition of done, this module is
**merged, not verified** until that happens — and INTERFACE-GAPS.md #1 (`LAYOUT`)
is a hard blocker for it, because a `Store` opened beside a populated buffer throws
today.

## 12. Consuming a claim deletes the claim file

Spans are the tape, not the memory: once results are applied and persisted, the
claim file is removed and its hashes go to the bounded `consumed.jsonl` ledger
FIRST, so a crash between the two leaves spans that dedup away rather than
duplicate. This is not a canonical-prose deletion — nothing in this module can
touch box 1, and the constitution's "nothing bulk-wipes silently" is honored by the
event (`remember.claim.consumed`, with counts).

## 13. The retry bound: three failing lived days, then quarantine

The 2026-08-26 replay's P0 fix (a restored span's hash must stay OUT of
`consumed.jsonl`) traded silent loss for **indefinite retry**: a permanently-failing
span was restored and re-swept at every boundary forever, one model call each time,
on the owner's account. The review accepted the trade direction and queued the
bound; this is it, and it is parallel-run precondition §5.4.

- **The bound**: `TUNABLES.MAX_SPAN_FAILURES = 3` — three DISTINCT LIVED DAYS, not
  three attempts (PR-8 review: an attempt count would have quarantined a whole chunk
  after three Stop hooks inside one API outage). The ledger records every attempt;
  the count is the number of days on which the span failed, so an outage day is one
  failure and a poison pill is set aside on its third day.
- **The ledger**: `<scope>/failures.jsonl`, beside `consumed.jsonl`, one
  `{hash, at, day, code}` line per (span, failure). **Never span text.** The hash is the
  buffer's own span hash, which already lives in `consumed.jsonl`. Bounded by the
  same `trimLedger()` as the consumed ledger: a trim can drop old failures and so
  reset a count, which spends a few more calls and never loses a span.
- **Written by failures only.** `sweep()` calls `noteFailures()` for a chunk that
  came back THREW / TRUNCATED / MALFORMED_RESULT / APPLY_FAILED. A restore that is a
  *deferral* — `BELOW_MIN_CLAIM` scraps riding to the next boundary, spans of a
  session still running, the already-authored retirement — touches nothing and is
  never a step toward quarantine.
- **The quarantine**: at the bound the span is NOT put back. Its full line is
  appended to `<scope>/quarantine.jsonl` — the whole span, so nothing is ever
  dropped and the owner can read it in any editor (constitution line 16) — and
  `remember.span.quarantined` fires with `{scope, spans, code}`: counts and a code,
  never text, and never the hash of text either (hashing low-entropy content leaks
  it). Exclusion from future claims is structural: the span is not in the buffer.
- **Quarantined hashes DO enter `consumed.jsonl`.** This is the third disposition,
  and it is terminal rather than pass-through: recording it is what stops an
  identical re-capture from restarting the loop and what lets `mergeOrphans()`
  filter a replayed claim. It is not the P0 regression, whose whole point was that a
  span *coming back* must stay out of the ledger.
- **Counted, never absent.** `coverageReport()` carries `quarantined`, and
  `SweepReport` carries `spansQuarantined` — a span the sweep gave up on is a
  number the owner can see (scar §2.4).
- **Fails toward retry.** If the ledger or the quarantine write does not land,
  nothing is quarantined and every span goes back. A retry costs a call; a drop
  costs the day.

**Named limitation — innocent siblings.** A chunk failure marks *every* span in the
chunk, so a healthy span chunked with a poison pill three times is quarantined with
it. That is the simplest rule that bounds the cost; bisecting a failing chunk to
find the actual pill is machinery in anticipation of a failure not yet seen
(Amendment 15). The material is in `quarantine.jsonl` either way, so the cost of
being wrong is a file the owner reads, not a lost day.

**Named window.** If `noteFailures()` writes the quarantine and `restore()` then
fails, the sweep returns without consuming and the claim file is kept — so the next
stale-claim merge brings the quarantined span back for one more failed call, and it
is quarantined a second time (a duplicate line). Bounded duplication is the accepted
failure mode here; loss is not.

**`arc()` is deliberately not wired to this.** It is a retry path by docstring, but
it has no production caller (only the kill-mid-arc tests), it restores the *whole*
claim and removes the claim file, and its `work` function is arbitrary — there is no
per-span model call to bound. Wiring quarantine into it would need partial-restore
choreography it does not have, for a cost that has never been observed. The sweep is
the loop that bills the owner, and the sweep is what is bounded.

## 14. 2026-09-05 — the strike: how a span is destroyed without racing a claim

**Why there is a destruction path in this module at all.** LAUNCH-STATUS §I2:
a note is CAPTURED before it is minted, so its verbatim words sit in
`<key>/jots.jsonl` while the memory minted from them lives in the store.
*(Written as "in `prose/`" on the file floor; since the floor — schema v6,
2026-09-20 — the memory is a row, and the buffer is still the other copy, which
is the whole reason this path exists.)* The
owner's `remove` chased six surfaces, none of them this one, reported
`unchased: nothing`, and a `backup` taken afterwards copied the removed words.
Constitution 6/7 — the owner's data, removable loudly — was not true of a note.

**Why the console could not just delete the line.** `spans/` is this module's
state machine. §2 G6 forbids a span being in NEITHER a claim nor the buffer,
and `claim()` works by renaming the live file aside — so an `rmSync` or a
read-filter-write-over from `adapters/cli/removal.ts` races exactly the move
that guarantee exists to protect. The fix had to be a door here.

**`owner-strike-seam.ts`, and the shape it borrowed.** `store/owner-op-seam.ts`
already solved "a destruction that must not be reachable by holding the
object": `SpanBuffer`'s constructor hands the seam a capability through a
WeakMap, and a test in `test/cli.test.ts` pins the two files in `src/` that may
import it (this module's `spans.ts`, which grants and never calls, and the
console's `removal.ts`). A `Counterpart` — which the MCP server holds, and a
model talks to — holds a buffer and reaches nothing.

**What the race defense actually is.** Three moves, and `mutate()` is NOT one of
them. `mutate()` is the stance check plus a try/catch that turns a throw into a
reason; it excludes nobody. What excludes:

1. **The ledger, first.** The struck hashes go into `consumed.jsonl` before a
   byte moves. That file is already the terminal filter for `seenHashes()`,
   `restore()` and `mergeOrphans()`, so from that instant a re-capture of the
   same words dedups away, a worker holding the span in memory mid-arc cannot
   restore it, and a crashed run's orphan cannot merge it back. Ledgering a
   struck span is the same disposition a QUARANTINED one gets — terminal, not
   pass-through — so §12's rule (a RESTORED hash must never enter the ledger)
   is not in tension with it. **It is BOUNDED, like every consumed hash**:
   `consumed.jsonl` trims at `CONSUMED_LEDGER_MAX`, so far enough into the
   future the struck hash ages out and an identical re-capture would land as a
   new span. That is bookkeeping's price, not a hole in the removal — the
   memory stays dark, the old capture stays gone, and what would land is
   somebody saying the same words again.
2. **The rename aside.** Each file is `rename(2)`d to `<name>.striking` and the
   survivors appended back to the original path. An append racing the strike
   lands in a FRESH file at that path and is untouched; a read-filter-write-over
   would have lost it on the old inode. Ordering inside a stream shuffles by at
   most one batch, which `spans()` re-sorts on `at` anyway.
3. **The fold-back, and the order that makes it true.** A `.striking` file left
   by a crashed strike is folded home before anything else happens — appended to
   its stream (deduped by hash), **fsync'd, and only then removed**. The first
   draft read it into an array, removed it, and wrote the array back afterwards,
   so the survivors lived in RAM across a rename and a full re-read; a crash
   there lost them, and this paragraph's earlier claim that "a crash strands
   nothing" was false (review F2). It is true now, in the direction that
   matters: a crash before the fsync leaves the aside whole and the next fold
   repeats, deduped; loss is not on the table, bounded duplication is.

   The review asked for temp → fsync → *rename over the original*. Not taken,
   and the reason is the aside itself: renaming over the live path clobbers a
   turn a hook appended in the meantime, which is the exact race the aside
   exists to survive. Append-then-fsync buys the same crash property without
   buying that one back.

   The fold runs **unconditionally, per scope, before the strike decides it has
   anything to do** (review F3). Survivors in an aside belong to nobody's
   removal; a scope repaired only by the removal that happens to name them is a
   scope repaired by luck. The suffix is deliberately not `.jsonl`:
   `claimFiles()` must not see an aside as an ordinary orphan — and the console's
   residue walk now looks for `*.jsonl.striking` by name, because an aside it
   could not see was a "not applicable" printed over words that were on disk
   (review F1).

**What it does NOT defend against, said plainly.** A worker that has already read
`claim.spans` into memory will finish its arc and may mint a memory from a span
struck a millisecond later. The deny-list stops the removed id from coming back;
it does not stop a NEW id being minted from the same words in that window. The
window is the length of one model call, the strike is owner-invoked and rare, and
closing it properly means a lock the module does not have. Named, not fixed.

**A predicate may only ever take a JOT — and the console may only ever hand it
an exact line, inside one scope.** Two rules, in two places, because they are
two different mistakes.

*Here:* the hash names one span; a predicate names a SHAPE, and the only shape
it is allowed to name is a jot. A conversation span is many turns joined
together, belongs to no single memory, and striking one because a memory's body
appears inside it destroys material nobody named. `matches()` enforces it, so no
caller can get round it.

*In the console:* the predicate it builds is **full-text equality after trim,
never a substring**, and it is only ever built when the memory's `origin_scope`
is recorded. Review F4 measured what the substring version did: removing "buy
milk" from a MIGRATED row — and `tools/migrate/apply.ts` writes `origin: { ref }`
with no scope at all, so that is the shape of every imported row — struck a jot
reading "buy milk and call the vet" in one project and an unrelated "buy milk"
in another, and ledgered both their hashes. With no scope the console now
REFUSES the content chase, prints the candidate files and counts, and leaves the
decision with the owner (`--strike-by-content-across-scopes`).

Lines left by either rule are counted and printed by the console as `spans
echo`, on their own line — not as `unchased`, which is about failure.

**Files it rewrites:** `buffer.jsonl`, `jots.jsonl`, `assistant.jsonl`,
`quarantine.jsonl`, and every `claims/*.jsonl`. Those are the five that carry
`text`. `coverage.jsonl`, `consumed.jsonl` and `failures.jsonl` carry span
hashes and are left alone — the hash is the thing that must SURVIVE, or nothing
stops the words being re-captured.

**What it records.** `strikes.jsonl` beside the streams: `at`, lived `day`,
`by`, and three counts. No hash and no text, for §16 G9's reason — hashing
low-entropy content is a way of keeping it. The ring event
`remember.span.struck` carries the same counts. It is deliberately not a box-2
durable event: this module has no `Store`, and adding a `DURABLE_EVENT_NAMES`
name was the second, explicitly deferred half of cli/INTERFACE-GAPS §9.

**The brain analog, since every physics decision here has one.** This is not
forgetting — decay, interference, failure to consolidate. It is the one
operation biological memory has no counterpart for: excision on demand. That is
why it is a seam nobody can reach by accident rather than a phase of sleep.

## 15. 2026-09-14 — `crashedSessions()` still never forgets, and that is the answer to G48

**The finding.** A session leaves the crashed set only by ending normally, which
a crashed session by definition never does. So once a scope has been swept and
retired, `crashedSessions()` keeps naming its session forever, `crashedPending()`
finds no spans behind it, and the sweep answers `NOTHING_TO_SWEEP` on that scope
every day for the life of the store. On the live run that was 5–7 scopes a day,
counted into the gate row's `otherRefusals` under a comment claiming a nonzero
count "is NOT a quiet day".

**What was considered.** Dropping a session from the crashed set once all of its
spans are consumed — a `retired` marker, or a set filtered by "still holds spans
in the buffer or a claim file".

**What was done instead: the reading was fixed, not the mechanism.** Three
reasons, in order of weight:

1. **The mechanism is already correct and the row was the thing lying.**
   `crashedPending()` returns `spans: 0` for a retired session, so it costs no
   rename, no claim, no restore and above all no model call — the gate is doing
   exactly what the 2026-09-04 ruling asked. What was wrong is that a *reporting*
   counter folded that answer in with `BELOW_MIN_CLAIM` and `IO_FAILED`. The gate
   row now counts every reason by name, so the daily reads 7 quiet refusals
   instead of an ambiguous 7. The division is THREE-WAY, not two —
   `QUIET_SWEEP_REASONS`, `NOISY_NOW_SWEEP_REASONS` (`IO_FAILED`, `OBSERVER`)
   and `NOISY_IF_CHRONIC_SWEEP_REASONS` (`BELOW_MIN_CLAIM`) — because the same
   never-forgetting that made `NOTHING_TO_SWEEP` permanent makes
   `BELOW_MIN_CLAIM` permanent too: a crashed session whose leftover is under
   `MIN_CLAIM_BYTES` has it restored to the buffer (`spans.ts#claim`) and is
   never forgotten, so that scope refuses the same way on every run for good.
   The first cut of this row ambered the dashboard on the first one, which would
   have left one 200-byte leftover ambering it forever — the same shape of false
   signal, one reason further along. `noisyRefusals` counts the reasons that can
   never be a normal day even once; `chronicCandidates` counts the one that is
   only worth reading as a RUN, which needs a reader holding several days of
   rows (`tools/parallel/`), not the one-row dashboard or daily.
2. **Forgetting would erase a distinction the gate deliberately keeps.**
   "Nothing crashed here" and "a crashed session left nothing behind" are two
   different facts, kept apart on purpose (§2.4 and the comment at the gate). A
   retired session that stopped being crashed would answer `NO_CRASHED_SESSION`
   — which is *not* what happened, and the day a crashed session's spans go
   missing for some other reason is the day that difference matters.
3. **Forgetting needs new durable state, which is complexity bought in
   anticipation.** "All its spans are consumed" is not readable from the
   boundaries file; it needs either a per-session retired marker (a new record
   whose own staleness is a new failure mode) or a span scan folded into a
   function whose callers expect it to be cheap. Amendment 15: the simplest rule
   that could work has not yet failed — the set's only cost is that
   `crashedPending()` walks a scope's spans, which it does anyway.

**Left open, and named rather than closed:** G48's other half — `buffer.jsonl`
for a normally-ended session is never swept (by design) and has no prune path,
so it only grows (131 KB in the counterparts scope on 2026-09-14). That is a
retention question for the buffer, not a gate question, and nothing here touches
it.

## 16. 2026-09-23 — retention: the predicate, the week, and who reads spans

**The rule** (owner's ruling 2026-09-23, roadmap B3): a session's captured text is
deleted 7 days after it ended, when nothing is owed; a session that owes a write-up waits
until it is written up. CONTRACT §5 G15. Two files, split by the PR #189 review (B1):
`owes.ts` decides and plans and is exported from the index; `retention.ts` deletes, is
NOT exported, and only the background worker may import it (`test/cli.test.ts` pins it).

### Every reader of `spans/`, inventoried before anything was deleted

What each needs, and what a week-old deletion of a session that owes nothing costs it:

| Reader | What it reads | Needs | After retention |
|---|---|---|---|
| The crash-fallback sweep (`fallback.ts`, via `Counterpart#sweepFallback` in the worker) | `buffer.jsonl`, `jots.jsonl`, claims — CRASHED sessions only | a crashed session's uncovered text until it is swept (12 h silence) | Unaffected in practice. A crashed session the pacer asked about, or one whose substance reached the first-ask threshold, OWES and is kept however old; a short one goes after a week — six and a half days after the sweep could first have read it. |
| The next-session write-up (roadmap C2, built 2026-09-23: `claude-code/hooks.ts#deliverWriteUpAsk` points, `mcp/write-up.ts` serves and marks) | an owed session's conversation and jot spans, quarantine and claims — never its assistant turns — plus coverage marks | everything a session that owes still holds | It reads this predicate (through `adapters/sessions.ts#writeUpPlan`, the retention pass's own sources), so nothing it needs can age out. |
| The lagged semantic cue (`claude-code/vectors.ts`) | `spans()` and `assistantSpans()` filtered to the session that just spoke | that session's last turn | The session that just spoke had a boundary a moment ago, so its clock is minutes old: it is kept by the CAPTURE clock, which reads the buffer alone. (The first version of this table said "a live session is always younger than a week"; that was false for a session idle past a week — review m10. A session the host's registry still holds open is kept too, but only while the registry keeps the record, which is the same week — re-review R8 — so that is an extra guard, not this row's.) |
| The Stop's coverage report (`hooks.ts#askAtStop` → `coverageReport`) | counts over the scope's buffer | counts for the `adapter.ask` row | The counts now describe what is HELD — a week, what is owed, what is open — not everything ever captured. |
| Deposit intake (`proposals.ts#submitProposal`) and `claimCoverage` | the depositing session's spans | the session that is depositing | It is active, so its clock is fresh. |
| Dedup layer 2 (`seenHashes`) at capture and jot | every stream's hashes + claims + the consumed ledger | to refuse an exact repeat | A session's own re-read is refused by its CURSOR, which retention keeps. The deleted spans' hashes are LEDGERED, so an identical later utterance is refused while they stay in the ledger and admitted after they are trimmed out (review n3). |
| The owner's removal (`cli` remove → the strike; the echo walk) | every text stream, quarantine, claims | to find and destroy a removed memory's words | Less to find. A removed memory's source text now survives at most a week in the store (or until written up) instead of for ever. |
| The daily rotating snapshot (`adapters/snapshots.ts`) | the whole of `spans/` (`backup: true`) | a copy | Retention runs BEFORE the day's copy. But every day's copy still carries the text younger than a week, and 14 copies are kept — so raw text lives **up to 7 days in the store and up to 21 days counting the snapshots**, permanently, not only while switching over (review m5). The snapshot policy is not changed here. |
| `export` (`cli/export.ts`) | nothing — it omits `spans/` (LAUNCH-STATUS §I3) | — | Unchanged; the line saying so is INTERFACE-GAPS §12. |
| The dashboard (`views.ts` "spans" node) | nothing — "silent by design" | — | Unchanged; the new row is INTERFACE-GAPS §10. |
| Replay tooling (`tools/replay/`) | writes a fresh temp store's buffer from a corpus; never reads a live `spans/` | — | Unaffected. |
| The parallel-run recorder (`tools/parallel/record.ts`, `readers.ts`) | a v2 data dir's span files for ONE day, and every `quarantine.jsonl` | the day being recorded | A daily recorder reads days younger than a week; it would only lose text if run against a day more than 7 days old. |

### The predicate, fact by fact, and why each reads as it does

`owes = capturedText ∧ ¬writtenUp ∧ asked ∧ (¬answered ∨ ¬endedNormally)`, judged ONCE
per session across every scope of the store.

1. **`asked` reads the PACER, and fails toward keeping.** "A short session that never
   reached the pacer's threshold owes nothing" is the owner's sentence, and the durable
   evidence that the threshold was reached is the pacer's own: an ask is committed only
   when one was due. So an ask committed in the pacer's state, or recorded as issued in
   the host's `adapter.ask` rows, is `asked`; so is a pacer state that will not read.
   **And — review m1 — so is a session with no ask on record whose substance reached the
   first-ask threshold anyway.** An ask can fail to be recorded for reasons that say
   nothing about the session: delivery stood down (parallel mode), `askAtStop` threw
   before its state commit, the session was killed before its first Stop. Where the host
   recorded a pacer EVALUATION at or after the session's last capture, its measured
   substance decides; otherwise an upper-bound count from the buffer does (the furthest
   cursor any span reached, which counts tool turns, and every text byte, which counts
   injected context). The count over-estimates on purpose: its error keeps text.

2. **Clause (b) needs `asked` too.** Read literally, "(b) ended abnormally with captured
   text" makes EVERY session lost to a closed terminal — Claude Code fires no SessionEnd
   for that — owe a write-up, including a two-turn "hi"; on a keyless store that text
   would never age out, and C2 would ask a later session to write it up. So both clauses
   sit under the threshold. **Flagged for the owner's review** — it is the one reading this
   build chose rather than transcribed.

3. **`answered` means an answer LATER THAN THE LAST ASK** (review M1; the rule #186
   writes for its own mark). A session asked three times and answered once, early, still
   owes the stretch after its last ask. The chapter rule is the pacer's own: a chapter
   answers only if `appendedAtAsk` has caught up with `asks`. An accepted `session_end`
   memory, a handoff written or cleared, and #186's `nothingNewAt` registry mark (review
   m3; read defensively until #186 lands) each count if at or after the last ask — whose
   time is the pacer's new `lastAskAt` or the host's newest issued ask row, whichever is
   later. A session with an ask at an unknown time (a state written before `lastAskAt`
   existed, and ask rows pruned) can be answered only by the chapter rule. With no ask at
   all, any answer counts.

4. **`endedNormally` is read across EVERY scope and the host's registry** (review m2): a
   normal end at or after the session's last capture anywhere. A session whose boundaries
   were recorded under two directories is settled by an end in either — it used to owe
   for ever in the one that did not see the end.

5. **The assistant's own turns are not a debt.** `assistant.jsonl` is never claimed and
   never swept, so a session the key-based sweep already wrote up still holds its replies.
   Counting them as captured text would make it owe for ever. They are DELETED with the
   session, though — they are the fastest-growing file.

6. **A session the host's registry holds OPEN is kept while it does** (review m10;
   corrected by re-review R8, which found the first wording — "never deleted" —
   overstated). "Open" is a record with no end — wider than the registry's own four-hour
   `isLive`, on purpose — and a record that exists but will not read counts as open. The
   registry forgets a record 7 days after its last write (`pruneSessions`, at a
   SessionStart): the SAME week as the retention clock, so `keptLive` is an extra guard
   for the window where the registry still remembers, not the protection a recently
   active session relies on. That protection is the capture clock (`kept-young`), which
   reads the buffer and nothing the registry keeps; a test holds it with the registry
   record already pruned. Keeping registry records past the retention week would make
   `keptLive` real, and is `adapters/sessions.ts`'s to decide.

7. **The clock** is the latest thing known about the session anywhere: its last capture
   or boundary in any scope, its write-up mark, its registry end.

8. **Every failure to read a fact moves toward KEEPING**: an unreadable pacer state is
   asked, an unreadable log is no answers, an unreadable registry record is open, a host
   that throws is open.

8b. **Substance is counted in UTF-8 BYTES** (re-review R5), the pacer's own unit
   (`hooks.ts#substanceOf`). The first version summed `text.length` — UTF-16 code units —
   which under-counts a non-Latin script up to threefold: eight turns of Japanese that the
   pacer would have asked about read as short, and were deleted after a week when the
   final ask had stood down.

### How it deletes, and who may make it

9. **Through the strike, and only from the worker** (review B1). A second destruction
   path would have made the strike's first line false, so retention names whole sessions
   to the owner's strike, recorded `by: "retention"`. The first version exported
   `pruneRetention` from `remember/index.ts`, which the MCP server and the hooks import —
   so anything holding the public `Counterpart.spans` could have deleted a session that
   owed by handing it facts that said otherwise. Now `owes.ts` (the read-only plan) is
   what the index exports; `retention.ts` is imported by `bin/runner.ts` alone, and a
   test pins it and proves the pin is not vacuous.

10. **Once per date, atomically** (review m6). The row check alone let two workers that
    both passed it run the strike at once — and two strikes renaming the same stream aside
    can lose a stream. `retention.ts` now creates `spans/retention/<date>.latch` with
    `O_EXCL` before it plans; the second worker is told `ALREADY_RAN` and touches nothing.
    A month of latches is kept. The owner's own strike (a `remove` at the console) racing
    a retention pass is the same window NOTES §14 already names, and is left named.

11. **The retention ledger is trimmed; the owner's is not** — with a correction (review
    n3). A retention strike trims `consumed.jsonl` to `CONSUMED_LEDGER_MAX`, because a
    keyless store never runs the `consume()` that otherwise trims it. The first note said
    the worst case was "one re-admission that the next day's run deletes again"; that is
    wrong for an OWNER removal. Retention's appends can push the owner's struck hashes out
    of the ledger, and those are what keep a removed memory's words from coming back
    (`removal.ts`). They can only come back through a claim in flight — `restore` or
    `mergeOrphans` — which exists only on a store with a key, where `consume()` already
    trims the same ledger the same way. So the change is small, but it is not nothing.

11b. **The way OUT of owing is a grant, not a method** (re-review R1). A write-up mark
    ends a session's debt, so its text goes 7 days later: a deletion on a fuse. It was a
    public `SpanBuffer#recordWriteUp` — reachable through `Counterpart.spans`, taking any
    scope (and creating it), any session and free text for `by`. It is now
    `write-up-seam.ts#recordWriteUp`, a WeakMap grant from the buffer's constructor like
    the strike's, and `test/cli.test.ts` pins its importers to `remember/` and the one
    path the next-session write-up's door (C2) will live at, `adapters/mcp/write-up.ts`.
    It refuses by name: a `by` outside `WRITE_UP_BY` (`next-session`, `owner`), a scope
    not already in `scopes.json` (it has no `ensureScope` at all), and a session with no
    text in that scope. All three pins now see single quotes, `import()` and `require()`
    (N1), and a test proves each one catches a stray importer in every spelling.

11c. **A run is visible from the moment it holds the latch** (re-review R7). The worker
    writes a `STARTED` row as soon as `pruneRetention` takes the date's latch, before it
    plans; the result row follows. A run the watchdog kills halfway therefore leaves
    `STARTED` as the date's newest row — "started, did not finish" — rather than a date
    that is spent and silent. And a later worker that finds the latch held with NO row at
    all for the date (a run that died between the two) writes one `LATCH_HELD` row. The
    sessions a dead run did not reach are due again the next date.

12. **Claims count, and are struck.** Text held only in a claim file (a sweep in flight, or
    a crashed run's orphan) counts as captured, so nothing in flight can make a session look
    empty; a doomed session's lines are struck from claim files too.

13. **A `session_end` whose every entry was refused is not an answer.** All entries
    `DUPLICATE_CONTENT`, or all stopped by the gate battery, leave no ACCEPTED proposal
    record and no other durable row naming the session, so it reads `answered: false` —
    the direction that keeps text, and a case for C2 to ask a later session about something
    its author already tried to write. The fix is a durable row for a refused
    `session_end`, which is the MCP server's to write.

### Named, and left

- **m4 — "owed" has no way out yet.** `recordWriteUp` has no production caller until C2.
  Every session that owes keeps its text indefinitely: every asked session whose terminal
  was closed without a SessionEnd (item 2), and every `session_end` whose entries were all
  refused (item 13). By design for now; doctor's line and export's say so.
  **C2 (2026-09-23) is the way out**: the next session in that project is pointed at it,
  fetches the words, and the door marks the session once its last part comes back
  answered — with memories, or with an empty batch, which is a real answer there too. The
  opt-in API sweep marks the crashed sessions it finishes with (`by: "api"`) — only when
  every word came back ok; a quarantined one stays owed and is offered to a next session. What stays owed for ever is a session whose project is never reopened
  (doctor's `Crash write-up` line counts them); the owner can close one by hand only once
  a console command sets `by: "owner"` (filed, not built).
- **m9 — the crash fallback's outgoing prompt is raw.** `fallback.ts` sends the claimed
  transcript to the interpreter as captured; only the vector text is redacted. Pre-existing,
  filed in `encode/INTERFACE-GAPS` §3; with the key-based sweep becoming opt-in (C2) it
  matters less.
- **n1 — the pass's date is UTC.** The worker stamps its run with a UTC date, so for a
  Pacific owner the daily pass happens at the first boundary after 17:00 local. The
  retention clock itself is in milliseconds and has no zone; only which boundary runs the
  pass does.
- **n2 — unbound MCP jots share one session id** (`"mcp"`, `server.ts`). Retention judges
  them as one session whose clock is the newest unbound jot in the store, so old unbound
  jots stay as long as any unbound jot is under a week old. Harmless (toward keeping).
- **The raw capture's words are said honestly to the owner** (re-review R9):
  `cli/removal.ts` used to print "nothing prunes the buffer today" beside the echoes of
  a removed memory; it now says retention deletes them 7 days after the session ends,
  unless the session is still waiting to be written up, and that the daily snapshots keep
  a copy up to 14 days longer.
- **The first run on a long-lived store** deletes its whole backlog of sessions that owe
  nothing and are more than a week old, in one pass. On the owner's store, started fresh
  on 2026-09-21, nothing is older than a week before 2026-09-28.

## 17. 2026-09-23 — whose words a deposit covers (`SubmitContext.cover`)

Until C2 every deposit covered its depositor's own uncovered spans, which is what an
answer to one's own Stop ask should do. The next-session write-up broke the assumption:
its depositor is the WRITER and its words are an ENDED session's, so its memories marked
the writer's early turns as "already written up" — dropped silently by the writer's own
later write-up and by the API sweep (PR #192 review, MAJOR 4). The first fix shadowed
`SpanBuffer#claimCoverage` on the live instance for the length of the door's deposits; the
coordinator ruled that out as a runtime patch of core state, and this seam replaced it.

- `cover` absent: today's behaviour, byte for byte — the depositor's spans, and the own
  span (a jot) withheld as before.
- `cover: { session }`: that session's uncovered spans in the same scope, under this
  proposal's id; never an own span (the own span is only ever the depositor's).
- `cover: false`: nothing claimed, `covers: []`.

It rides on `submitSessionEnd`'s context only (`SessionEndDepositContext`): `submitJot`
takes the plain `DepositContext` and rebuilds it field by field, so a jot — always its own
session's words — cannot be told to cover another's, even by a caller outside TypeScript
(PR #192 re-review, NIT).

The proposal record, its `session`, and the minted memory's `origin_session` are the
depositor's in all three — so B3 still reads a write-up's memories as the WRITER's
answers, never as the ended session's. The door passes `false` on every part but the last
in a project and the ended session on the last, because a claim takes every uncovered span
of that session in the scope: on an earlier part it would mark parts not yet served as
kept. A claim is by whole span and whole scope; one that could name span hashes (a part's
own) would need `SpanBuffer#claimCoverage` to take them — not needed yet.

## 2026-09-29 — the short write-up, and why it does not grow retention

A session under the first-ask threshold used to owe nothing: never asked, so never
written up, and its text struck 7 days after it ended, uninterpreted. It now owes a SHORT
write-up — `owesShortWriteUp`: captured text, not written up, never asked, no answer of any
kind — which the next session's pointer offers with one sentence more ("one line is
enough, or `[]`"), after every full write-up (`adapters/sessions.ts#owedWriteUps`).

**How a short session nobody gets to still ages out.** `planRetention` computes both flags,
but the verdict reads `owes` alone: `kept-owed` is still only `owesWriteUp`. A short
session is `kept-young` while its week runs and `deleted` after, exactly as before — the
test "RETENTION IS UNCHANGED" pins it at +8 days beside a full debt that is still
`kept-owed`. So the raw-transcript limit (7 days, 21 with snapshots) is the same bound it
was; a short debt is an offer inside that week, never a reason to keep. A short session
the pointer never reaches (two pointers a day, full ones first) simply ages out
unwritten, which is what happened to all of them before. When its text goes, the plan no
longer holds it, so it stops being offered and its progress entry is pruned.

**A short session that IS written up keeps its text up to 7 days after the write-up**
(correction after the review of #285, M1; probe P2). The retention clock starts from the
latest thing known about a session, the write-up mark included (`clockFrom` reads
`writtenUpAt`), the same rule a full debt has always had. So a short session written up
on day 6 is `kept-young` until day 13 — about 14 days after it ended at most, never
unbounded. "Exactly as before" above is true only of a short session nobody gets to.
Left as it is for now: whether a short write-up should restart the week is Mike's call.

Working defaults, held lightly. `below-threshold` is no longer produced as a door's
`owes-nothing` reason (a session with text that owes neither debt has answered); the name
stays in the type for older results.

## 2026-09-30 — "owes" moved to `core/coverage/`

The asked / answered predicate (`owesWriteUp`, §16) and the short debt above are gone.
What a session owes is `core/coverage/`'s rule, read by `planRetention`: an unwritten
stretch — pieces with no claim in `coverage.jsonl` — of three pieces over fifteen minutes,
in a session not at work, not lapsed. `HeldSession.owes` is that rule; `small` replaces
`owesShort` and, unlike it, IS a retention debt (until written up or lapsed). "Nothing new"
and a chapter now claim (`coverage/#claimUnwritten`); a handoff alone does not.
`RetentionSources` is the host's evidence and the store's zone, nothing else;
`retention.ts` did not change. Why, and the choices: `core/coverage/NOTES.md`.

## 2026-10-03 — `Proposal.facts` (schema v12)

The writer's three fields (`occurredOn`, `saidBy`, `status`) ride the proposal as `facts`,
set by `Counterpart#deposit` from what the door read — not by intake, and not in
`DRAFT_FIELDS`. Intake refuses an unreadable `eventDate`; these are loose-first (an
unreadable one is dropped with a note at the door and the memory still mints), so they are
read before intake, the way `about` and `feelings` are. `mint.ts` writes them to the row.

## 2026-10-10 — for the rules audit: the sweep is still in the words (Group 1c)

Group 1c rewrote the model-facing words (`remember`, `session_end`, the Stop ask) so they no
longer promise a background sweep. This CONTRACT's §1/§4 and `fallback.ts`'s header still
describe "a transcript sweep … as the crash fallback", which has not run since the keyless
change of 2026-09-24. Left for the rules audit rather than rewritten here. The unclaimed
default is now by what a memory is about (`physics.defaultClaimFor`), and an owed stretch
stays owed for fourteen days of use (`coverage/` NOTES §9), which is how long retention
holds its text.

**A revision carries its title (2026-10-14, Group 1 check-in, lightly held).** Revisions
via `updates` carried `about`, `saidBy`, `status` and the date but not the title, and 5 of
the 7 untitled live memories since 10-05 were such revisions. Now an untitled revision
takes the title of the memory it revises (`counterpart-deposit.ts#carryTitle`; reply
`titleCarried`), except when it closes something (a dated memory's date dropped or spent,
or any `status: done`, widened in the review of #493; an open item closed by
`unresolved: false` with no status sent, W1 2026-12-20): the old title would read as still
open, so nothing is carried and the reply says a title was not given and is asked for
(`titleAsked`). Since #1074 (2026-12-22) a resolution, and a change in new words that does not move a reminder,
carry none either, so the reply says the old title may no longer fit and how to send one. A sent title wins. A confidential memory's title is never carried, for any
session: the new memory is not confidential.

## 2026-10-21 — confidential memories removed (deposit and sweep)

- A revision now carries an old memory's title whatever the retired mark said, a thread
  marked confidential is closed like any other, and the reminder chain skips only
  protected rows and, for a session that is not the owner's, another directory's.
  `ThreadRefusal` keeps the `confidential` variant (nothing produces it) until the
  column's types go. The update guard's held view and the write's neighbours no longer
  take an owner. `sweepWake` stands PROTECTED rows out and counts them, as before; its
  `omitted` is protected-only now.

## 2026-10-21 — no folder check on closing

- Mike, 2026-10-21 12:18: "for 1, i agree, lets remove it." `closeThread` and `closeReminderChain` refuse a protected memory (and the
  thread close an archived one), from any session and any folder; the
  `other-directory` refusal and the `owner` on `DepositContext` are gone, and so is
  the keep-open path that refusal fed. The `ThreadRefusal` variant stays until the
  leftover types go.

## 2026-11-01 — the shared "mcp" id goes line by line

Measured on a temp tenant through real `/mcp` and the real worker: with a note every 2 days
and no live session, day 0's raw copy was still there on day 40, because `planRetention`
judged every such note as one session and each new one restarted both clocks. Gaps over
about 3 days cleared the bucket, which is why it had not shown.

- **Two clocks, not one age.** A line is judged as a session of one: 3 days when it owes
  nothing (a note that landed claims its own line), 14 whatever it owes. One flat 14 would
  have made "never more than 14" true and left "3 days after it's written up" false, and
  kept up to 7 raw copies at this cadence to no use.
- **What it can cost.** A line a write-up still owes (the note's memory did not land) goes
  at 14 days from its own time. Three or more of those over 15 minutes are a full debt the
  door really offers, so past the ceiling those words can be lost unwritten. That is the
  ceiling's price for any session, said here because the bucket used to dodge it.
- **Hashes within one session, not a new matcher.** The strike got `within`, so a line of
  another session with the same words is not named. A hash still on a line inside its clock
  is left. The rename-aside choreography is unchanged.
- **The write-up's parts shift.** The door counts parts from the session's oldest words, so
  lines leaving the head move later words into a part already counted, and the last part's
  claim would close them unread. `sessions.ts#rewindWriteUps` starts an unfinished write-up
  of the bucket again when lines went. It can serve words twice; duplicates dedup at the
  gate. A writer holding a fetched part across the pass was the hole the review found, on
  the real door: it answered its old part number, the next fetch counted from it, and four
  owed notes were closed unread. Now the rewind leaves `rewound` on the progress: that
  answer stands but is not a part done, and a fetch serves from the start of the new text.
- **No write-up mark in the plan.** Only a claim makes a line "written". One mark can close
  a write-up another folder finished earlier, so a line older than the mark may be a note
  nobody read; the door's own claim already covers what it served.
- **Left open, with the doors as they are.** A note refused between a last part's fetch and
  its answer is claimed unread (the last part claims every unclaimed line of the session)
  and goes at 3 days, not 14. An append landing in the moment of a strike can be lost: 1 in
  about 500 strikes with three writers appending flat out, on this laptop; rarer by orders
  of magnitude at a note every few minutes (inferred from that rate). It is the door every
  session's strike uses. (A mint that threw after its claim was the third, closed the same
  day: "A failed mint", below.)
- **The other shared id.** `counterparts note` files under the literal `"console"`, judged as
  one session, so the same restart held there: a note every 2 days kept all 11 of its lines
  at day 20 (measured). It goes the same way now; see the entry below.
- **Still long-lived, on purpose.** A real session appended to every few days keeps every
  line: the ceiling reads its last activity, so its oldest line has no bound while it keeps
  moving. Same shape, not the same bug: it is one conversation, and its whole text is what
  its own write-up reads. Not changed.
- **What "never more than 14" still doesn't cover.** A pass runs once per date, so a line
  can outlive the clock by up to a day, as a session's always could. No worker, no pass: a
  quiet hosted tenant waits for its next `wake`, a laptop for its next session. And a
  crashed strike's `.striking` aside is invisible to the plan until a strike in that scope
  folds it home; true of the session path too.

## 2026-11-01 — A failed mint

The claim (a `proposals.jsonl` row, `coverage.jsonl` marks) was written first and the memory
second. Measured on a temp store through the real doors, with a second connection holding
the write lock past the busy timeout: no memory, `remember` left as a protocol error nothing
logged, `session_end` as `threw`, and every retry answered `duplicate-content` from the
ledger row. The marks read the words as owing nothing, so the raw line went on the 3-day
clock. A `session_end`'s first entry claims the session's whole unclaimed stretch, so one
thrown mint marked all of it. On the write-up door a resend then counted as landed (a
duplicate does) and closed the part, marking the session written up with no memory behind it.

**The order is now write, then claim.** `submitProposal` is `prepareProposal` then
`settleProposal`, and `counterpart-deposit.ts#deposit` mints between them. `remember/` still
touches no store. The other shapes, and why not:

- **Letting a retry through when no memory has the claim's id** is one line in the dedup
  check, and leaves the marks. A note nobody retries still reads as written up and goes at 3
  days with no memory anywhere, which is the common case: a Stop's `session_end` that saw
  `threw` usually isn't sent again. Fixing that would have retention read the store.
- **Releasing the claim on failure** needs a retraction line in two append-only ledgers, and
  a kill doesn't run the release.

**What each failure does now.** A lock, a full disk at the SQLite write, the schema guard's
refusal, or a kill before the commit: no claim, the line owed, a retry lands once. A throw
after the row committed (`Store#put` indexes after its commit, and the freeze seam runs after
it): `deposit` looks for the row by `origin_ref`, settles if it's there, and rethrows, so the
memory stands and a retry says `duplicate-content`. Measured with a real lock on the cache.

**The window left.** A kill after the commit and before the ledger append, in one synchronous
stretch: a memory with no row and its words unclaimed. A repeat mints a twin, which sleep's
content-hash pass folds, and the words read as owed until something claims them. Duplication
over loss, as `CaptureResult.deduped` has always said. Run on a real SIGKILL at that point, by
patching the claim in a child (separate review, the same day): with other memories in the store,
recall answers once and says "1 near-duplicate left out"; `meaning` counts two moments until the
next sleep, which folds it, dated, open thread and revision too. Which twin survives is the id's
tie-break, so a revision's forward pointers can name the one archived. On a store of nothing but
the two rows, `facts` answers "0 match" until the fold, on master too (inferred: a word in every
row scores nothing). Left open: a read for a same-body row in the scope before each mint is under
a millisecond at 15,000 rows, but it has to get removed rows and redacted bodies right, and the
window takes a kill landing inside one synchronous stretch.

**A ledger that can't be written still means no memory.** `proposalLedgerWritable` is an empty
append before the mint, so `io-failed` keeps its answer and now leaves no marks either. A
ledger that takes the probe and then fails costs a repeat a twin, and emits
`counterpart.deposit.ledger.failed`.

**A retried note rides its own line** (`CaptureResult.heldLine`). The retry's capture is
`DEDUPED`, so without this its memory had no span: nothing claimed the line, and removal's
chase (`own: true` marks, `origin.spanHash`) couldn't find the words. It's this session's own
jot, unclaimed, so the same note that was refused by a gate and later accepted also gets it.

**Said out loud.** `remember` answers `threw` as a tool result, which also makes it an
`mcp.refused` row. `counterpart.deposit.mint.failed` (source, landed, code; no words) is in
the log through its `.failed` suffix, so doctor counts it. Before this, a thrown `remember` left
no row anywhere, and `gate.deposit` is written after the mint, so it can't show one either.

**Left open.**

- A last write-up part where one memory landed and another threw: the one that landed took the
  session's words (`cover`), so it owes nothing and the door refuses a resend. The part closes
  and says `notLanded`, with "save each of them with remember". A nightly runner can't: it's
  refused `remember` (`write-up-runner`), so it's told so, and that memory is gone.
- A `session_end` where one entry threw and another landed, on any door: the one that landed
  claims the whole stretch, the words the thrown one was about included. A resend lands it
  (measured, a real lock held past one entry's wait), but nobody resending means they go on the
  3-day clock. Better than before, when the throw itself claimed them. Not closed.
- A claim already on disk from before this change stays: no retry of it lands.
- Moving the ledger row after the mint widens the two-process race on identical text: it now
  runs through `guardUpdate`'s awaits and the mint, a lock's wait included. Measured with two real
  servers sent the same text at once, 60 rounds each: twins 45 to 47 with no embedder, 53 to 59
  with one, and 42 to 58 through `session_end`. It was mostly open already, and it costs a twin.
- A store whose index throws after the commit still reports a failure for a memory that
  landed, and skips what follows the mint (a reminder's move, a declared revision). Not new.

`test/mint-after-claim.test.ts`, and the write-up door's cases in `test/write-up.test.ts`.

## 2026-11-01, later — the "console" id goes the same way

`planUnboundLines` now walks `SHARED_SESSIONS` ("mcp" and "console"): the same mechanism, one
pass per id. What was checked before calling a console line the same kind of thing:

- **Only `note` writes under it.** `commands-note.ts` is the only code that files under the id.
  `ask`, all three paths, opens in observer stance and passes the id only as a reader;
  `test/retention-console.test.ts` holds `spans/` byte for byte across them.
- **A landed note owes nothing, truly.** Capture and deposit run in one process and the memory
  is minted before the command returns; the note claims its own line, as `remember` does. A
  note that is refused keeps an unclaimed line and goes at 14. A repeat writes no second line.
- **The write-up door really offers it.** Refused notes under "console" are a debt it serves,
  so it needed the rewind too, and the door's writer-holding-a-part hole was real here as well.
- **The rewind is per id.** `RetentionReport.unboundSessions` says which id lost lines, and only
  that id's write-up starts again. Rewinding both on any strike would be simpler, and would
  send a write-up of one id back to the start whenever the other's notes aged out, which with
  a note every couple of days could keep it from ever finishing. The field is not on the
  durable row, which stays counts: `unboundLines` is the sum, and "old notes with no session"
  is a true name for either.
- **`isKnownSession` still says "console" is a session.** So `sessionsHere` lists it, which means
  a memory written in the bucket's time span can read as placed in "session console", or fail to
  be placed at all (`mcp/deliberate.ts#placedByTime`), and its memories' provenance names it the
  same way. Older than this and not about retention, so not changed. Line-by-line only shortens
  that span.
- **What it costs.** A refused console note's words are nowhere else, so at 14 days they go
  unwritten, as a refused sessionless `remember`'s do. A refused note claimed unread by a last
  write-up part goes at 3, the hole the "mcp" entry names. A note whose mint threw claims nothing
  since the entry above, so it is kept to 14 and a retry lands; measured on the real command with
  the store locked, against this change alone (gone by day 4, with newer notes coming) and with
  that one (kept to 14). A claim on disk from before that change still reads as written, so the
  first pass after updating takes such a line, and with it the only copy of those words.

## 2026-11-04 — a memory about our own plumbing (TC1)

WP1 (11-03) kept the host's own refusal line out of capture and told every writer of an ended session's words to leave
plumbing out. The developer week's red came through the other door: the session's own Stop-ask `session_end` wrote
"Morning share told to Theo but reflect 'told' call was permission-denied", dated (the share's deadline) and `us`, and
it led Coming up in all 7 later wakes, in every folder. Two halves again:

- **The sentence**, where the session writes: a Do NOT on `session_end` (inside the host's 2,048-character cut, with
  8 characters to spare), and on `remember`'s `text` field, served whole: `remember`'s head has no room left in the cut
  (`test/description-cut.test.ts`).
- **The gate**, `own-plumbing.ts`: reads the SUBJECT only (title, else first line), and only this system's vocabulary
  (permission + a refusal word + a call, tool, prompt or mark; a tool's call refused; a tool not granted; a slash
  command it couldn't run; only memory tools). WP1 declined a word filter on replies, because a reply's words are the
  counterpart speaking and the person's words about a prompt are theirs. This reads the memory's own headline instead,
  never a reply, and never `saidBy: owner`. It doesn't refuse (guards loose-first): the memory is kept, and only what a
  life event claims is dropped, the date (with `remind` and a repeat), the open thread, and a `me`/`us` mark.
- Measured read-only on five harness stores (the developer week, four Dana weeks; 381 memories): 5 hits, all of them
  the refused-`reflect` memories, and no false ones. The DW "/loop is a slash command" and "only memory tools" asides
  sit in bodies under real work titles ("Asked to /loop CI…"), so they aren't read, and they claimed no date or mark.
- Without a date, thread or mark the row still named itself in the wake: as its folder's newest news ("Since, here"),
  as that folder's newest work under another folder's "Elsewhere" (and the old shape's "Today, elsewhere"), in the old
  shape's "Work here", and as the line for a later session with no chapter. Each of those reads now leaves a
  `meta.ownPlumbing` row out, as they leave the starter notes (`counterpart-wake-shape.ts#sinceHere`,
  `store/reads-memories.ts#memoryTitlesByScopeSince`, `self/work.ts#workHere`, `counterpart.ts`'s later-here pick):
  kept for recall, never a wake line. Pinned in both wake shapes by `test/refused-calls-stay-plumbing.test.ts`.
- Open: a revision whose title is plumbing keeps its date and thread, because dropping them would read as closing the
  memory it revises (`closeReminderChain`, `closeThread`). Only its mark is refused. Not seen yet.

### After review of #751 (same day)

- **Only this system's nouns.** A refusal word alone is ordinary English ("Visa permission denied; consulate call on
  the 12th", "Dad declined permission for the surgery prompt", "the CI tool wasn't granted access", "mcp__github was
  blocked by SSO"); the first cues read all four. Now a refusal (denied, blocked, not allowed, not approved, said no,
  needs approval, …) must sit with one of: a counterparts tool named as a tool (`reflect`, `session_end`,
  `mcp__counterparts…`, the word "counterparts", or `remember`/`recall`/`dream`/`chapter` followed by "call", "tool" or
  a phase), a reflect phase's call ("the join call"), marking a share, note or reflection told or delivered, or the
  host's own tool ("the Bash tool call"). Apart from a refusal: a slash command it couldn't run ("Couldn't run /loop
  here") and a session without file or shell tools ("No Bash in this session"). `status`, `meet` and `scope` are left
  out of the tool names: "the status call was declined" is a work fact. Every title from the review is a test, either
  way. The five harness stores read the same: 5 hits, all the refused-`reflect` memories.
- **`owner` is refused too.** A plumbing title marked about the owner printed in every folder's "Since the last
  night"; the mark is refused, and `aboutUsWrittenSince` leaves an `ownPlumbing` row out as well.
- **A revision can't bring the date back.** `updates` on a gated row with a fresh date and thread kept both. Now a
  revision keeps only what it carries from a real target (its reminder chain, an open thread it carries on); a fresh
  date on an undated target is dropped as on a first write, and a revision of a plumbing row is a first write. The
  way back is a real title: "save it again with `updates: <id>` and a title that names the thing, not the refusal",
  which the result now says, beside only what was actually dropped.
- **Ambient recall at a prompt** leaves an `ownPlumbing` row out (`recall/index.ts`, after `headsWin`; not a
  deliberate feeling ask). A question or an id still finds it.
- **The cut.** The whole rule now sits on the field the memory is written in (`remember`'s `text`, a `session_end`
  entry's `content`); `session_end`'s Do NOT is the short "Do NOT save refused calls unless the person raised it.",
  so the sentence saying `saidBy` is a field (the gate's exemption) ends inside the 2,048 cut on every host
  (`test/description-cut.test.ts`). The rest of that claim's line was already past the cut before TC1.

## 2026-11-09 — the raw buffer crosses the secrets scan (SX1)

- A password said in a sentence was kept word for word in `buffer.jsonl`, `assistant.jsonl` and a note's line in
  `jots.jsonl`: nothing gated the buffer, by design ("`remember/` never gates"). Now `BufferOptions.redact` is the
  same scan the memory's gate runs (`encode/secrets.ts#scanSecrets`), INJECTED by `Counterpart` the way the battery
  is (INTERFACE-GAPS #2), and `capture` and `jot` run it on the text before it is hashed or written. The span's hash
  is the redacted text's, so dedup, a note's `ownSpanHash` and the coverage marks all agree on one text.
- A buffer constructed without it (the CLI's strike and coverage readers, tests) appends as before; none of those
  appends. `remember.span.redacted` (ring only) counts by family per stream; never the value.
- A scan that throws is not a reason to write the text as it came: at Stop it reaches `capture`'s outermost
  swallow (the cursor stays, the next boundary re-reads), and a note returns `IO_FAILED`.
- Lines already on disk are not rewritten (no migration): they leave under raw retention as before, and the sweep
  already reads them through `redactSecrets` (`counterpart-sweep.ts`), so an old line cannot carry a password into a
  memory that way.
