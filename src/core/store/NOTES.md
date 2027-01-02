# `store/` — implementation notes

*What the CONTRACT left open, and the simplest reading this implementation took.
The CONTRACT is the spec and is never edited from here; this file records choices,
their reason, and what would change them. Everything below is a working default
(CLAUDE.md), not law.*

*Rewritten in part on 2026-09-20 (F8), when the floor moved the memories into rows.
Sections **1** (the markdown format — it is `render.ts`'s documentation now, because
markdown is an export) and **5** (the stage → commit → rename crash window — there is no
stage) are GONE, and their numbers are left as gaps rather than closed up, so the one
citation that reaches into this file by number (`db.ts` → §9) keeps pointing where it
meant to. Sections 3, 6 and the 2026-09-05 self-contained note are rewritten; everything
dated stays as it was written, because a log corrected after the fact stops being one.*

## 2. Every field on the shared seam gets a column

`MemoryPhysics` and `Salience` (`src/core/types.ts`) are stored field-for-field,
including the two optional ones added while this module was being built:
`salience.claimed` (the author's claimed FLOOR → `claimed REAL`, null when absent,
never defaulted to a number) and `reinforcedDays` (distinct lived days that credited
a use → `reinforced_days INTEGER NOT NULL DEFAULT 0`). Both fail safe when dropped,
which is exactly why they are asserted in the round-trip test rather than trusted.

`uses` is `REAL`, not `INTEGER`: physics §5.5 credits weighted uses, and an integer
column would silently truncate a 0.5. `reinforce(id, day, weight)` persists one
credit and bumps `reinforced_days` only when the day differs from `last_used_day` —
the one derived thing the store computes, because a weighted sum cannot reconstruct
a distinct-day count and identity promotion is gated on it. `updatePhysics()` sets
absolute values and remains authoritative over both.

## 3. Bounded versioning: the prune deletes ROWS, and since the floor those rows hold words

*Rewritten at the floor (F8). It used to say the archived prose FILE a pruned row
pointed at was left on disk — this module exports no way to delete a file — so
retention here meant "the store stops tracking the version" rather than "the bytes
are gone", and reclaiming them was an owner operation. There is no file. The
version's words ARE its row, and the prune deletes them.*

`pruneSupersededVersions()` deletes `versions` rows older than H lived days and
reports the count (scar §2.4: every discard says what and how much). The owner
took that ruling knowing what the floor had done to its cost — on by default at 90
lived days, ruling 1 of 2026-09-18, his steer being simple working-memory mechanics
over keeping everything, and losing some data after a month or two an acceptable
price. It is a real cost and it is made visible by a test rather than left as a
sentence.

Two resolvabilities, deliberately distinct and separately tested:

- `resolve(oldId)` follows `superseded_by` **forever** — a dangling reference is a
  hard error, so this can never expire (§5 G4).
- `versions(id)` / `readVersion(id, seq)` is the retained-history surface, and that
  is what H bounds.

H defaults to **90 lived days** and is a constructor option (module-map ruling 2:
tunable, not an owner ruling).

**The self page keeps every version (owner, 2026-12-15: "yes keep all of those").**
This reverses ruling 1 of 2026-09-18 for the page only. The exemption is in the
prune's SQL, keyed on the page row (`type = 'schema' AND kind = 'self' AND
json_extract(meta, '$.role') = 'page'`, the role spelled here because store/
imports nothing from self/), so it holds on every store, hosted included, with no
format change. `pruned` counts only what went; `kept` counts the page versions the
cutoff would have taken. Nothing else deletes versions by age: the owner-removal
seam (`owner-op-seam.ts`) blanks a removed row's versions, which is the owner's
delete, not retention. Page versions pruned before this shipped (roughly 12-17 to
the 0.4.9 install) exist as copies in `~/random/self-page/versions/`; restoring
them into the store is a possible follow-up, only if the owner asks.

## 4. `putMany` is atomic by default; per-item isolation is opt-in

§16 G6 wants per-item persistence isolation; the transactional box wants
all-or-nothing. Both are real, and they are different promises, so the caller picks
out loud: `putMany(inputs)` rolls the batch back on the first failure,
`putMany(inputs, { isolate: true })` skips the failure, logs `store.put.skipped`
with the reason code, and persists the rest.

## 6. Telemetry: an in-memory ring, and one durable table an adapter prunes

*Corrected (F8). This section used to say events go to the ring and an optional
`onEvent` sink and nowhere else — "a durable log sink belongs to an adapter". Half of
that held and half did not: the sink was built, and it is a table in box 2.*

Two channels, and the observer argument is what keeps them apart:

- **The ring** — capped, in-process, plus an optional `onEvent` sink. Every `emit`
  goes here, an instrument's included. Nothing durable, nothing on disk.
- **`events`, a box 2 table** — written only by `appendEvent`, which is in
  `WRITE_METHODS` and crosses the stance check like every other write. So an
  instrument standing down writes no row, and observer mode's one deliberate write
  stays its stand-down event (observer-mode.md G6) rather than becoming every event
  it happened to watch. That was the whole reason this section said "not box 2", and
  putting the check on the write METHOD answered it without giving up the log.

Retention belongs to the adapter that wanted it: `pruneEvents({ limit })` is called
by sleep's `log` phase, deletes UNLATCHED rows past `retentionDays` lived days
oldest-first, caps the call, and reports what went and what is left. Rows carry ids,
hashes, counts, kinds and codes only, never text (§5 G10).

## 7. Box 3 is an inverted table, not FTS5

FTS5 is a compile-time option and the two supported runtimes do not guarantee it
identically, so text search is a small tokenizer plus a `doc_tokens(memory_id,
token, tf)` table, and vectors are JSON in `embeddings`. *(2026-10-19, an
experiment, check ~10-22: since cache v7 the table holds light STEMS —
`stem.ts`, CONTRACT §4 — so the index has some morphology now; `tokenize`
itself still has none.)* Deterministic ordering
(score desc, id asc) is what makes "the same recall for the same cues" testable
after a rebuild (§5 G8). Contract open question 1 (one cache box or two) is answered
as **one file, two tables**: the split that matters is rebuild cost, and that is
expressed by the declaration below, not by a second file. Re-open if vectors ever
need a different backup posture than the text index.

Rebuild declares what it cannot recompute: without an `embed` function the
embeddings are not restored, and the report names `what` / `owner` / `repair` and
logs the count at every rebuild.

## 8. Observer mode

`observer.ts` holds the single predicate and imports nothing (observer-mode.md G2).
It sits in `store/` because the seam is its only consumer today; when a second core
module needs it, **move the file to `src/core/observer.ts`** — it has no imports, so
hoisting is a move, not a rewrite.

The check happens in `mutate()`, which every write method enters before it touches
anything, and every stand-down emits `store.observer.standdown` naming the site.
`WRITE_METHODS` is the enumerated list, and the totality test asserts it equals the
set of sites found in the source — adding a write method without listing it fails
the suite. *(It used to say "before any staging, so an observer cannot leave a temp
file behind". There is no staging and no `tmp/` since the floor; the position of the
check is unchanged and the reason for it is now the simpler one — nothing may reach
a transaction.)*

Not implemented, deliberately: the byte-identical-canonical-database assertion
(observer-mode.md G4). SQLite may touch file bytes on open alone, so the property is
tested as *refusal at the seam* plus the directory hashed around the open — which
since 2026-09-18 means the `-wal` WITH the database and only the `-shm` skipped
(`isDatabaseSidecar`), because a commit lives in the `-wal` until a checkpoint and a
hash that skipped it would pass over exactly the write it exists to catch. **Owner:
whoever builds the probe harness**; the honest form of the test is a populated-store
probe run compared on logical content, not bytes.

## 9. Runtime adapter

`db.ts` selects `bun:sqlite` under Bun and `node:sqlite` otherwise, via
`createRequire` so a missing module is a caught, named error rather than an import
crash. `PRAGMA foreign_keys = ON` at every open (SQLite defaults it OFF, and §5 G4
puts referential integrity in the store).

Journal mode was **DELETE**, and the reason given here was that WAL leaves permanent
`-wal`/`-shm` sidecars while every top-level path must be classified (§5 G11). That
reason had already expired when it was written — `LAYOUT`'s database entry matches by
PREFIX, so the sidecars were classified all along — and `db.ts` cites this line for
the reason that no longer holds. Both boxes are **WAL since 2026-09-18** (§5 G18);
the dated note below carries the pragma order, the measurements, and the three things
a WAL store cannot do that a DELETE store could.

**The Node branch is structurally present but has not been live-verified**: this
machine runs Node 20 and `node:sqlite` landed in 22. Verify at packaging, together
with the exact version floor CLAUDE.md flags.

## 10. Deferred, with the reason

- **The one-seam totality test over every ENTRANCE** (§5 G1) enumerates the Store's
  own write methods. It is a SOURCE scan of this module, so an entrance that reaches
  a write method is covered by construction and an entrance that goes around one
  would not be. The hooks and the replay harness both exist now and both go through
  `Counterpart`; the import entrance the guarantee named was deleted with the tool
  (F8). What would make it total is the same enumeration one level out — over every
  caller that mints canonical text — and nothing does that today.
- ~~**The caller-universality test on removal** (§5 G2) needs a caller.~~ **DONE.**
  `owner-op-seam.ts` stopped being types-only on 2026-08-25 (`chaseRemoved`,
  `grantOwnerOps`, `REMOVED_REASON`, later `unarchiveMerged`), its export list is
  pinned by name, and `test/cli.test.ts` asserts that no core module, no other
  adapter and no other test imports `removal.ts`.
- **`erase`-style copy-chasing across box 3 and the edge graph** (§5 G7) is the CLI's
  operation; the store provides the record, the deny-list, and the rebuild skip.
- **Multi-writer / lock discipline (scar E5)** is satisfied for structured state by
  the transaction, and since 2026-09-18 concurrent PROCESSES are covered for the two
  databases as well — WAL plus a busy timeout set first, with a test that holds a
  write transaction on one handle and asserts the second waits (§5 G18). What is
  still argued rather than tested is the two mutable directories that are not
  databases: §5 G3's totality does not prove one writer each for `spans/` and
  `sessions/` (CONTRACT §7 question 4).
- **Backups** (§16 G18) are not this module's job; `backupSet()` reports the
  classification so the backup tool cannot silently omit a directory the way v1 did.

## 2026-09-04 — the default data dir is `~/.counterparts/store`, not `~/.counterparts`

The launch inventory reproduced what the parallel-run preflight had worked around: the
host adapter writes `claude-code.json` (and the credentials file) into `~/.counterparts`,
and the store classifies every top-level entry of its data dir and refuses an
unclassified one at open (§5 G11). So the old default, `~/.counterparts` itself, was a
store that could not open on any installed host. The owner ruled (2026-09-04): the base
dir belongs to the adapters, the store sits one level below it, and the default says so.
One line in `dataDir()`, one replaced assertion. The live host is unaffected: its config
names `dataDir` explicitly and the MCP registration sets `COUNTERPARTS_DATA_DIR`, so no
live code path consulted the default. `FORBIDDEN_ROOT_NAMES` is unchanged; the
recall-bench and parallel tools still refuse the whole base dir by name.

## 2026-09-05 — box 3's vectors are float32 BLOBs (cache v4), converted in place

**The debt.** `embeddings.vec` held `JSON.stringify(vec)`: 177.5 MB at ~13.9K vectors on
the live store, ~12.7 KB a row against 4 KB of float32, and a `nearest()` scan that
`JSON.parse`d every row measured at 590–1,040 ms (LAUNCH-STATUS §E-W1(4)). None of that
is the parser being slow. It is the scan reading three times the bytes and then
allocating a 1,024-element `number[]` per row to throw away.

**What float32 costs, said precisely.** It is not a lossy choice for an EMBEDDING: every
provider computes and serves single precision, so the float64 room JSON text was paying
for never held float64 information. It IS lossy for a value that reached the store as a
float64 which is not float32-exact — and the live store's vectors are exactly that, which
the measurement below found rather than assumed. A provider serves ~8 significant decimal
digits; `JSON.parse` turns those into the nearest float64, and `Math.fround(x) === x` is
then false for almost every coordinate. So the conversion moves each coordinate by up to
one float32 ulp (~6e-8 relative).

Measured, on a synthetic store built under `mkdtemp` — 14,000 random unit-norm 1,024-dim
vectors, three scans each, `nearest(probe, 50)`, no real store touched:

| values | file before | file after | scan before (3 runs) | scan after (3 runs) | order | max abs Δscore |
|---|---|---|---|---|---|---|
| 8-digit decimals (**the live shape**: 12.8 KiB/row) | 175.3 MiB | 61.8 MiB (2.84×) | 540, 507, 459 ms | 49, 46, 42 ms (11.1×) | identical | 1.5e-9 |
| float32-exact (21.4 KiB/row) | 292.0 MiB | 61.8 MiB (4.72×) | 654, 619, 637 ms | 47, 49, 42 ms (13.9×) | identical | **0 — bit-identical** |

The first row is the one the owner's store will see; the second is the property the tests
pin, because it is the one that can be stated exactly. `test/store.test.ts` holds both:
bit-identical scores (`Object.is`, not `toBeCloseTo`) for float32-exact vectors, and
same-order-under-1e-6 for float64 ones. The conversion itself ran 14,000 rows in 0.9–1.2 s
plus a 0.3 s `VACUUM`.

**Why the migration converts and does not rebuild.** A rebuild recomputes, and the thing
that would recompute here is an embedder — which the console does not wire, and which
charges per row. `verify --rebuild` as the migration would have meant deleting ~13,700
paid vectors and hoping. The information needed to write the new shape is already in the
old one, so `counterparts migrate-cache` reads each JSON row and writes the BLOB: dry run
by default, `--apply` to convert, one transaction per `--batch` (500), `VACUUM` at the end
because free pages are not free space.

**Three properties that are design, not decoration:**

- **Reads tolerate BOTH shapes** (`decodeVector`). This is what makes it a conversion
  rather than a flag day: an interrupted `--apply` leaves a mixed cache, and a reader that
  assumed one shape would turn an unconverted row into a crash or — worse — a silent
  zero-similarity lie. The cost is one `typeof` per row. `verify`'s census names the mix.
- **The batch is idempotent by its WHERE clause** (`typeof(vec) = 'text'`), so re-running
  finishes an interrupted run and `--apply` on a converted store REFUSES rather than
  printing a conversion it did not do.
- **No table rewrite.** The declared column type is AFFINITY, not a constraint: SQLite's
  TEXT affinity leaves a bound BLOB a BLOB, so a v3 table whose DDL says `vec TEXT` stores
  the new shape correctly. Asserted in a test rather than assumed, because the entire
  write path rests on it.

**Two follow-ups filed by PR #43's review, closed here.** `Store.embeddingCount()` — what
box 3 HOLDS, which is not `unembeddedCount()`'s coverage denominator — and
`rebuildCache({ keepVectors })`, which re-indexes the token side and leaves `embeddings`
in place, dropping only the vectors whose memory is no longer canonical (a removed id, an
orphan) so §16 G12 still holds. `verify --rebuild --keep-vectors` is its door; the old
refusals are unchanged and now name it.

**How far the rounding can reach, which is further than its size suggests.** The
adversarial review (2026-09-05) found the argument that matters, and it belongs here rather
than only in a PR body. The 1e-9 movement is continuous, but two of its consumers are
DISCRETE:

- `recall/activate.ts:300` applies an ABSOLUTE floor, `if (h.score < SEMANTIC_SEED_FLOOR)
  continue` (0.45). A candidate that crosses it by 1e-9 does not gain 1e-9 of anything — it
  gains `semantic > 0`, and `recall/gate.ts:273` builds the turn's background from
  `candidates.filter((c) => c.cue + c.semantic > 0)`. **Membership is a whole number.** So
  the crossing changes `n`, `mean`, `sd` and every other candidate's leave-one-out bar by
  O(1/n), and `background()` switches regime entirely at `n < MIN_BACKGROUND_SAMPLE` (3).
  Measured on illustrative activations at TUNABLES defaults: the regime flip moved the bar
  by 2.6e-1, and an in-regime n=3→4 by 4.6e-3. The magnitudes depend on the activations;
  the O(1/n) shape does not.
- `ranked.slice(0, SEMANTIC_TOP_M)` (`activate.ts:301`, 8) is a RANK cut, fed the same way
  from `counterpart.ts:840` and from the worker: a 1e-9 swap at ranks 8/9 changes the seed
  set outright.

The probability is negligible — a top-8 cosine would have to land within ~1.5e-9 of exactly
0.45, and the smallest adjacent score gap in a 14,000-row top-50 measured 1.7e-7, about a
hundred times the perturbation. The CONSEQUENCE, should it happen, is finite. That is the
honest shape of the claim, and it is why the G12 class is the third one: "provably
identical" is a claim about consequences, not about probabilities.

**What the review changed, all of it in the same direction.** A `NaN` no longer survives a
write (`encodeVector` coerces non-finite to 0 and `countNonFinite` reports it) — v3 coerced
it by accident, via `JSON.stringify(NaN) === "null"`, and writing it through would have been
a regression dressed as a format change, since `nearest`'s comparator reads `NaN - x` as
falsy and lets such a row sort anywhere. A BLOB whose byte length is not a multiple of four
decodes EMPTY rather than truncated, and `vectorFormats` counts it as unreadable: a
silently shortened vector is a cosine over a prefix, a wrong number with no signal on it. A
row that will not parse costs one row — `convertVectorBatch` parses outside the transaction
and takes an `after` cursor, because the first version rolled the batch back and then
re-selected the same row forever, one corrupt byte holding 13,000 vectors hostage. And
`keepVectors` no longer offers a held row to the embedder at all: it called it and let
`indexDoc` overwrite what it had just promised to preserve.

**Brain analog: none, and that is the point.** This is the engineering floor biology does
not have (CONTRACT §2) — a substrate that stores a number in the precision it was computed
in. What is worth saying is the boundary the change respects: nothing canonical moved. Box
3 is rebuildable, so its format is a free variable, and a format change that had needed a
canonical migration would have been the wrong design showing itself.

## 2026-09-05 — the two clocks: lived days for physics, real dates for provenance

*The design behind LAUNCH-STATUS §I7 and the owner's ruling of 2026-09-04: "we do
lived days for good reason (if we don't chat for a few weeks we don't want everything
to fade) but we also need to use actual dates/clock times, so we should have a
solution that works and understands both."*

### The brain analog

**An episodic memory carries a "when" that is separate from its consolidation age.**
The hippocampus time-stamps an experience — the temporal context that lets you say
"that was the Tuesday before the trip" — and that stamp is CONTENT: it can be recalled,
it can be wrong, it can be corrected without changing anything about how strong the
memory is. Consolidation age is a different variable entirely, and it is the one that
governs forgetting: how much has happened since, how many times the trace was
reactivated, how far systems consolidation has carried it out of the hippocampus. Two
weeks in a coma and two weeks of living are the same fourteen calendar days and are
not the same amount of consolidation.

v2 had the second and was faking the first. `physics/clock.ts` is a careful,
well-defended lived-day clock — engram scar E8, "a week away must not decay a week's
worth". Provenance had no clock at all: `store.put` defaulted `learnedOn` to a
module-level `today()` that read the ambient `Date.now()`, `appendEvent` and the
version rows stamped `Date.now()` inline, and `Store.open` took no clock to be given
one. So the "when" was not a stamp on the experience, it was a stamp on the WRITE —
and every path where those two differ produced a row that says a thing that is not
true. Three of them, all measured:

- the demo store: 156 of 172 rows read the day the seeder ran; every one of the wake's
  26 lines opened `2026-09-05 ·`;
- a replay of a corpus from months ago: every row dated the day the harness ran;
- the v1 import: 12,334 of 14,529 migrated memories carry the import day
  (`docs/PARALLEL-RUN-STATUS.md`, 2026-09-04), which is why #29/#30 had to render a
  migrated element as an upper bound, `by 2026-09-03 ·`, rather than as a claim.

### The model

**Two clocks, named, with a fixed division of fields.**

| | PHYSICS CLOCK | PROVENANCE CLOCK |
|---|---|---|
| what it measures | how much experience has passed | when in the world |
| where it lives | `livedDay()` / `advanceClock(date)` / `physics/clock.ts` | `StoreOptions.now`, `Store.now()`, `Store.today()` |
| who moves it | the host, once per lived day | the session, continuously |
| what reads it | decay, consolidation, dedup's tie-break, banding, pruning, `bornDay`, `bandDay`, `lastUsedDay` | `learnedOn`, `happenedOn`, the event log's `at`, a version's `archived_at`, a removal record's `at`, the in-process event ring |
| what a week away does | nothing — days not lived do not advance it | seven days pass, because they did |

The provenance clock is INJECTED and defaults to `Date.now`, so a host that gives it
nothing behaves exactly as it did before this entry existed. The seeder gives it the
story's day, the replay driver gives it the corpus day, and a migration would give it
the day the row was actually learned. There is now exactly one `Date.now()` call left
in `store/index.ts` — inside the module-level `today()` the adapters still use — and
`test/two-clocks.test.ts` counts it.

**The mint path takes the PROPOSAL'S instant, not the write's.** `mintProposal` dates a
memory `dateOf(proposal.at)`: the moment the author deposited, read off the span
buffer's injected clock. The row is written later — at a boundary, possibly the next
morning, possibly during a replay of a corpus from a year ago — and a memory is dated
by when it was learned. On the crash-fallback path the proposal's `at` is the
boundary's own `nowFn()`, which makes a swept memory dated the day it was INTERPRETED.
That is the honest default and it is named rather than assumed: the spans it read
carry their own instants, and deriving a `happenedOn` from them is DELIBERATELY not
done here, because `prospective/` reads `happenedOn` as a content date and would begin
arming windows off a field the interpreter never claimed. Filed, not forgotten.

### Four decisions, with the reason each was taken

1. **UTC, not local.** `dateOf(at)` is `toISOString().slice(0, 10)`, the same
   arithmetic `today()` always used, and the same arithmetic every other date in this
   codebase is written with: the hook that supplies `advanceClock`'s date
   (`bin/hook.ts:101`), the worker (`bin/runner.ts:177`), `sleep/cycle.ts#todayDate`,
   the embedder's seat rotation. Provenance dating locally while the physics clock is
   keyed UTC would put the two calendars a few hours out of step for anyone west of
   Greenwich and make a row's `learnedOn` disagree with the lived day it was born on.
   **Moving ALL of them to local dating is a real question and it is filed, not
   decided here**: it is a one-line change per site and a behaviour change on the live
   store, and it wants its own carry-forward declaration.
2. **Not `physics/clock.ts#dayKey`.** `dayKey` shifts by `BOUNDARY_HOUR` so that a
   lived evening running past midnight counts as one day. That is a PHYSICS idea — it
   answers "which lived day does this activity belong to". A memory taken at 01:30 was
   taken on the 14th whatever lived day it counts toward, so provenance does not get
   the boundary shift. The two functions stay in two files for that reason.
3. **`revise` is the door for a date correction.** `store.revise` learned
   `learnedOn` / `happenedOn`, writing the prose frontmatter and the column in one
   transaction. A date correction is a revision: `revise` archives the prior document
   first, so the wrong date stays readable in `versions/` (constitution 7 — revisions
   keep their history, nothing is silently overwritten). This also closes
   `prospective/INTERFACE-GAPS.md` §4, which asked for exactly `happenedOn?: string` in
   the patch so a reschedule could complete in one call.
4. **The physics date key stays the host's.** `sleep/cycle.ts#todayDate()` still exists
   and still reads the ambient clock; every live entry point passes `date` explicitly,
   so it is only a fallback. What changed is which fallback: `Counterpart.sessionEnd`
   now defaults `date` to `this.store.today()`, so a caller who forgets the date
   advances the lived-day clock with THIS SESSION'S date rather than with a date from a
   different year than everything the same run wrote. A boundary is the one place the
   two clocks touch, and that is the only line where they do.

### The repair, and the three guards the review bought it

Nothing here is retroactive. The 12,334 migrated rows still carry the import day until
the owner runs `counterparts repair-dates --apply`, which proposes true dates from what
the rows themselves carry — engram-era ids that are millisecond timestamps, v1 `created`
fields, a v1 element's `statedOn` / `openedOn`, session references, source paths — and
writes nothing on a dry run.

The adversarial review of PR #67 reproduced the failure mode that matters, and it is
worth recording because the shape recurs in every repair tool: **a repair that measures
its own starting condition stops being able to measure it once it has run.**
`measureImportDay` takes the MODE of `learned_on`; after `--apply` the mode can move to a
repaired date, which both narrows the plausibility window and pulls correctly-dated rows
into the target set. Measured on the review's fixture: a second `--apply` wrote ten
no-op revisions and ten events for five rows, and at 12,334 rows that is ~12K archived
documents recording a change that did not happen. Three guards, in the order they fire:

1. **The import day is pinned, not re-measured.** The first `--apply` records the day it
   used in store meta, later runs read it back, and `tools/migrate/apply.ts` now writes
   `migratedOn` at import time so a store migrated from here on never has to be measured
   at all. A recorded day the measurement contradicts is a REFUSAL with the flag that
   overrides it printed — the two ways that happens are "somebody repaired this already"
   and "this is not the store you think it is", and both want a human.
2. **A repaired row is never a target again**, by a marker on its own document
   (`meta.dateRepaired`).
3. **A proposal equal to the date already there is never written.** A re-dating that
   changes nothing must not archive a version and claim it did.

**The dry run shows the shape of what it would write, not only the count.** A v1 importer
that stamped one `created` date onto thousands of documents reads as confidence `high`
here, and applying it would re-do the exact failure this tool exists to undo — invisibly,
because twenty sample rows out of 12,334 cannot show it. So the report prints the
proposed dates by count and flags any single date carrying more than 5% of the proposals
(with a five-row floor, so a small store does not cry wolf).

**A repaired date stops being hedged.** `self/`'s wake renders a migrated element's date
as an upper bound — `by 2026-09-03 ·` — because the row could not say whether the date
was v1's or the importer's. A row repaired at HIGH confidence now says which, so it
renders plainly; `medium` and `low` keep the bound, because the session, the element's
statement and the source path are all still "no later than". The marker is read
structurally in `self/index.ts` (an adapter's constant may not be imported into core) and
a malformed one renders the bound, which is the safe direction.

### What this does not fix, on purpose

- **Migrated ELEMENTS have no evidence to recover from.**
  `tools/migrate/apply.ts#writeElement` does not pass `el.v1Id` into the element's meta,
  so every `sch_` row without a `statedOn` / `openedOn` lands in the `none` bucket and is
  left exactly as it is. The count shows it; this is the reason. Fixing it means changing
  the migration and re-importing, which is a different operation than a repair.
- **`happenedOn` from spans.** See above. `prospective/` reads it; deriving it would
  arm windows nobody claimed.
- **Local dating.** Decision 1.

## 2026-09-05 — `COUNTERPARTS_REQUIRE_EXPLICIT_DIR`: the implicit default can be refused

**The incident (LAUNCH-STATUS I21).** Overnight an agent opened the owner's live store
by passing the wrong option name to a library call: `dir` was undefined, it had no
`COUNTERPARTS_DATA_DIR`, and `dataDir()` did what it is documented to do — returned
`~/.counterparts/store`. Read-only, nine titles printed to its own terminal, no write,
no egress; and exactly the shape every guard in this module was built to catch, one
directory over. `.counterparts` is deliberately NOT on `FORBIDDEN_ROOT_NAMES` — the store
has to be able to open its own default — so the path guard (§5 G9) could not have fired,
and `test/preload.ts`'s temp-home redirect protects only the test process. The owner
ruled: add a guard, OFF by default, ON in this repo's agent shells.

**The mechanism.** One environment variable, two new error codes. With
`COUNTERPARTS_REQUIRE_EXPLICIT_DIR` armed, `dataDir()` throws `IMPLICIT_DEFAULT_DIR_REFUSED`
instead of returning the fallback, with `{ guard, dir, remedy }` in the detail so the
message names all three without any caller composing it.

**Reading the switch — three answers, not two.** It arms on `1`, `true` or `on`, trimmed
and case-insensitive: a superset of the two `COUNTERPARTS_OBSERVER` accepts, so a person
who exports `=true` or `=on` by analogy is protected. It stands DOWN on `0`, `false` or
`off`, exactly as if unset. And it REFUSES anything else non-blank with
`EXPLICIT_DIR_GUARD_MALFORMED`, at the same decision point (`explicitDirRequired`), with
a sentence naming the value, the three words that arm it and the three that turn it off.

Two review rounds shaped that. The first draft armed on exactly `1`, and the #80 review
measured `=true`, `=yes`, `=on` and `= 1` all falling silently to the default: fail-open,
the one direction a safety guard may not have. The fix over-corrected — it refused `0` and
`false` too — and the owner ruled that back: a guard whose `=0` refuses trips the shell of
the person it protects, which is the surprising choice, and refusing on junk keeps the
fail-closed property without it. **Off means off; junk is a question this will not answer.**

`COUNTERPARTS_OBSERVER` is deliberately NOT widened to the same set, though the parity
argument runs both ways. It is matched exactly (`"1"` / `"true"`) in two places —
`cli/commands.ts` and `mcp/bin/serve.ts#launchOptions` — and the second is on the live MCP
server's launch path, which this change promises to leave instruction-for-instruction
identical; giving observer a fail-closed arm is a behaviour change to an unrelated
variable and wants its own ruling. So the guard is the superset, and says so. The guard is consulted
only where it decides — a malformed value beside a named `dir` or a named configuration
is not read at all, because the guard's one question is about the fallback. Every door
the store has funnels through that one function — `Store.open`,
`Counterpart.open`, `SpanBuffer`, `storeExists()` with no argument, the console's
`resolveDir`, the dashboard — so the guard sits in one place. The env-set case returns
before the guard is read: a process launched with `COUNTERPARTS_DATA_DIR` (the live MCP
server) executes the instructions it executed before. `dataDir()` also gained an
injectable `env` parameter (default `process.env`), which let `cli/commands-shared.ts#resolveDir`
drop the swap-the-variable-in-and-out-of-`process.env` shape it had, and lets a test
construct the armed and unarmed cases without touching the process.

**The second door, and why it is covered.** The reviewer of PR #72 named the configuration
default as the other way into the live machine, and it is: a default-sourced
`~/.counterparts/claude-code.json` NAMES a store (`install` always writes `dataDir`) and
the credentials beside it, so the hook, the worker and the MCP server reach the live store
and the live keys with `dataDir()` never called — and `install` builds `~/.counterparts`
from `homedir()` itself and writes there. `adapters/config-path.ts#implicitConfigRefusal`
is the same variable at that door: armed AND the configuration resolved to the default →
a refusal string, chained after `namedConfigRefusal` in the three bins and applied by hand
in the console's `install` branch. It is a separate function, not a clause in
`resolveConfigPath`, because `rebrief` resolves through the resolver too, for a budget
NUMBER against a store already named by `--dir`; refusing that would teach people to unset
the guard. The line: **the guard refuses an implicit default that locates a store or
writes the live base; a number read from the default config is neither.**

**Not covered, on purpose.** `tools/parallel/bin/{preflight,daily,restart}.ts` carry the
live paths as defaults by their own contract (every real path is a flag; the run directory's
overlap guard needs them named). They do not go through `dataDir()` and open no store. (The
parallel run's assignment resolver was the other one; it left src/ on 2026-10-12 for
`tools/parallel/primacy.ts`, takes its directory in, and `test/store.test.ts` pins it
read-only.)

**The gap between the two doors, and how it surfaces.** A NAMED configuration that names
no store — `--config` at a file with only `injectionBudgetBytes` — and no
`COUNTERPARTS_DATA_DIR`: `implicitConfigRefusal` is not its business, so the bins proceed
and `loaded.dataDir ?? dataDir()` meets the STORE guard, thrown rather than returned. The
refusal is right (a config that omits `dataDir` named where the keys are, not which
memory); the first draft's rendering was not: the hook printed the raw `StoreError` JSON,
whose remedy said `--dir` — a flag the hook does not have — and the worker exited 0 and
the server exited 1 with nothing on stderr (#80 review, recommendations 3 and 4). Now
`store/paths.ts#describeGuardRefusal(err, remedy)` renders both guard codes as one
sentence with the SURFACE's own remedy: the console, the dashboard and the server say
`--dir <path>, or COUNTERPARTS_DATA_DIR`; the hook and the worker say `Set "dataDir" in
<the file they read>, or set COUNTERPARTS_DATA_DIR`. The worker's and the server's
rejection handlers print that sentence (or, for any other error, its message) before
their exit 0 / exit 1, where they printed nothing — the one place this PR widened two
entry points' failure legibility, because the reason was sitting in the error the
handler was discarding (`test/config-rule.test.ts`, "the WORKER and the MCP SERVER say why
in that same gap", which spawns both as real processes).

**THE SECOND INCIDENT, and the refusal it earned (2026-09-04, added in the #80 review
round).** I21 was read-only and cost nine titles. The day before it, the same door was
walked through in the other direction, with a WRITE at the end: a suite run that had lost
`test/preload.ts`'s home mock resolved the owner's REAL `~/.counterparts/claude-code.json`
and rewrote its `dataDir` to a temp path. That file is the one the hook, the worker and the MCP server
read when nothing names another, so from that moment his live memory was a directory the
OS was free to delete — and it recorded nothing for three days before anyone noticed.
This PR is the prevention, and the mock is only half of it: a mock can be lost, and was.

So `cli/install.ts#throwawayDefaultRefusal` refuses the shape itself, with no variable
involved — the incident's shell had neither the guard nor the mock, so a refusal that
needed either would not have been there. `install` will not write THE DEFAULT
`~/.counterparts/claude-code.json` with a `dataDir` under a temp root (`os.tmpdir()`,
`$TMPDIR`/`$TMP`/`$TEMP`, `/tmp` — each compared in both its spellings, because macOS
hands out `/var/folders/…` and `/private/var/folders/…` for the same directory).
`--config <elsewhere>` is the way through and moves the credentials and the store with
it, so a scratch install is scratch all the way down; `--force` does not buy past it,
because `--force` overwrites a file you named and this is the file nobody named.

The refusal's third clause is what keeps the clean rooms working, and it is the honest
answer to "key it on the REAL default path": it fires only when the CONFIG is **not**
itself under a temp root. `tools/install-loop/run.sh` installs into a fake `$HOME`
beneath `$TMPDIR` with no `--config`, so its default config and its store are both
throwaway and both under the same base — a stranger's install, correctly measured, not a
live default pointed at a temp store. The test suite is in the same position (the mocked
home is minted under `os.tmpdir()`), which is why the refusal is provable only with an
injected home outside the temp tree; both install-loop runs stayed 47/47 with it in.

**Observation, recorded (#80 review, 5).** The guard is read from the INJECTED
environment only: `dataDir(env)` and `cli/commands.ts#run(argv, { env })` read the object
they were handed, so `run(["status"], { env: {} })` with `process.env` armed is not
refused — it reaches the fallback, which in the suite is the mocked temp home. The real
bin passes no `env` (`opts.env ?? process.env`), so no live surface is affected, and the
preload's first layer still holds for a test that injects an empty environment; what the
second layer promises — "a forgetful test is REFUSED" — is true of tests that do not
inject one. OR-ing the injected env with `process.env` would close it at the cost of the
"unarmed → today's behaviour" tests having to stand the process guard down around their
bodies; left as is, and named here, so the choice is visible.

**Follow-up, filed (#80 review, 6).** `tools/parallel/bin/restart.ts` still reaches a live
path by naming nothing — its `--v2-data-dir` default is `join(homedir(), ".counterparts")`
— and WRITES there. It is outside this guard by construction (an explicit dir built from
`homedir()`, never `dataDir()`) and outside the ruling's scope; it is the incident's exact
class with a write at the end, and wants its own ruling.

**Where it is ON.** `test/preload.ts` (a forgetful test is now REFUSED, not redirected —
the second layer under the temp-home; `test/preload.test.ts` asserts it is armed when a
file starts, so a test that stood it down and forgot to re-arm it is caught), the demo
seeder's CLI path, the visual loop, the recall bench's bin. The install loop UNSETS it
inside its clean room: its fake HOME already makes the defaults throwaway, and the loop
measures a stranger's environment — the stranger's path IS the defaults. One loop step
arms it on purpose to prove the installed console and hook carry the refusal.

**Cost.** With the variable unset, every function in the change returns the same value and
performs the same side effects it did before, for every input, on every host. The MCP
server's arm has zero new instructions; the hook's and the console's fallback arms each
evaluate one new side-effect-free environment read. Surface-set hash unchanged
(`c3af0bef00209ba6` on master and branch). Declared to the parallel run as ANYTHING ELSE
riding today's owed restart rather than IDENTICAL — G12's first class is telemetry-only by
its text, and a guard is not telemetry — with the value-identity argument recorded as the
reach (`docs/PARALLEL-RUN-STATUS.md`, same date).
## 2026-09-05 — a store directory is self-contained (schema v5, and what survived the floor)

*Condensed at the floor (F8). The v5 MECHANISM is deleted and the long version of this
note with it: the store-relative path columns, `resolveStoredPath`'s four cases, the
blank-pointer line that mattered most in review, `relativizeStoredPath`'s deepest-segment
tail rule, the `../ESCAPE/…` guard, the argument for why a schema bump beat a tolerant
no-bump, the `OBSERVER_READ_FLOOR` exception that bump earned, and the migration's three
properties with their 79/82/67 ms measurement. All of it existed to keep a row's POINTER
honest, and there is no pointer. The bug and the property are what is worth keeping.*

**The bug** (finding I22, LAUNCH-STATUS G26). `insertOne` wrote an ABSOLUTE
`<dir>/prose/<family>/<id>.md` into `memories.prose_path`, and `revise`/`supersede` wrote
the same shape into `versions.path`. Every reader handed the column straight to
`readFileSync`, and `adapters/cli/removal.ts` handed it to `rmSync`. So a copied store —
`cp -R`, a `counterparts backup`, a restored snapshot — opened fine, listed its own rows,
and read the ORIGINAL's prose through them; a removal run in the copy reported success and
deleted the original's file while the copy's own survived. Constitution line 7's
catastrophe case — source gone, open the backup — is exactly where a read-only reader
failed.

**What keeps it now: nothing does, and that is the point.** A row IS its memory, so there
is no address outside the database for a copy to resolve against the wrong root, and no
resolver left to get one wrong. The criterion is unchanged and still proved —
`test/store-portable.test.ts` copies a store, destroys the source outright and reads
through the copy; removes through the copy and finds the source byte-identical; and opens
a `backup` snapshot standalone (§5 G15). `tools/parallel/legacy-paths.ts` keeps
`resolveStoredPath` and `relativizeStoredPath` for the read-only instruments that still
read the owner's parked pre-rows store; nothing in `src/` imports either.

**The one loose end the v5 note named, closed by the floor rather than by anybody:** the
plaintext `export` bundled `prose/` and the database but NOT `versions/`, so a restored
export's version rows dangled. Versions are rows in the one database `VACUUM INTO` copies,
so there is nothing left to omit.

**Brain analog: none.** This is the engineering floor (CONTRACT §2). What it protects is
constitution line 6 — memory that "travels across hosts" cannot be pinned to one machine's
directory tree — and line 7's "backups catch catastrophe", which was not true while a
backup's rows pointed at the live store.

## The backfill's give-up list lives in meta (I33, 2026-09-11)

`missingVectors` returns a STABLE order — first-person material first, oldest
first inside each group — and that order is a memory claim worth keeping. It is
also, without a skip list, a head-of-line block waiting for one un-embeddable
row: two migrated memories carrying a lone UTF-16 surrogate made the provider
answer 400 for the whole 64-text chunk, and the same head-64 was re-asked at
every boundary for a week while 165 blind memories waited behind them.

**`embed.failed.<id>` in box 2's meta, `EMBED_SKIP_AFTER` = 3.** Meta keys, not a
column and not a schema bump — the precedent is `sleep.pruned.<id>`, and the fact
being recorded is about a retry loop, not about the memory.

**Only an ITEM-ATTRIBUTABLE failure may move it, and "three" was never the guard
that made that true.** The first cut counted every failure and said three in a
row was past transient. It is not: a 429, a dead socket or — worst — the detached
worker's own watchdog abort fails the WHOLE window every time it happens, so
three bad boundaries retired sixty-four healthy rows and `unembeddedCount` then
read COMPLETE. That is I33 inverted, with the coverage watch failing in the
optimistic direction, and a 503 test now pins it shut. The counter moves only
when the last fill blamed ONE INPUT — a 400 the bisector narrowed to a single
item (`ChunkFailure.item`). Three is still the limit because even a 400 can be
answered for a reason that is not the text.

The gate is per FILL rather than per id: a `ChunkFailure`'s offsets address the
embedder's own deduped batch, not the backfill's ids, so a fill that mixed an
isolated 400 with a 500 elsewhere still charges the 500's victims. Bounded by a
run that saw poison at all, and named in the adapter's INTERFACE-GAPS.

**The moves are ONE transaction.** `setMetaMany` exists for this: one `setMeta`
per id was one lock acquisition per id, on exactly the run where things are
already going wrong, at a boundary where the adapter has measured six
overlapping workers against a 5 s busy timeout. A run where everything lands
writes nothing at all.

**A skip is not a denial, and the two must never merge.** `deniedIds()` is a
REMOVAL: the row is dark, it must never come back, and a read of it is a refusal.
A skipped id is live, recallable, lexically indexed and perfectly ordinary —
only its vector is missing. `skippedVectorIds()` names them, `verify` prints
them, and setting the counter back to zero puts the id straight back in the
rotation.

**The skip is self-sealing, so it needs a door of its own.** A run that LANDS
clears the counter — but a skipped id is never offered to a run again, so it
cannot land; and `rebuildCache` has no embedder to recompute a vector with and
never touches meta. The first cut of `verify` printed "repair it (or rebuild box
3) and the counter clears on the next run that lands", and neither half of that
was reachable. `counterparts verify --dir <store> --retry-skipped` is the remedy:
it clears every `embed.failed` counter, names how many and which ids, writes
nothing else, and lets the next boundary decide again on the evidence.

**`unembeddedCount()` excludes them, and that is the honest reading.** The count
exists so a coverage watch has a number that falls run over run; a number that
can never fall because three rows in it can never be embedded is a watch that has
quietly stopped meaning anything. The excluded rows are not hidden — the backfill
row carries `skipped`, `verify` prints the ids beside the count — so the two
numbers add up wherever a person actually reads them.

**`metaWithPrefix(prefix)`** is the read that makes this affordable: one `LIKE`
(with `%` and `_` escaped — callers pass a key prefix, not a pattern) instead of
one `getMeta` per live memory. `sleep.pruned.<id>` has the same shape and the
same potential reader.

## `memories.band` is the band of record, and decay keeps it true (U8, 2026-09-14)

**What the column meant until now, in practice: nothing anybody could trust.**
Every row is inserted `episodic` (`insertOne`, `input.band ?? "episodic"`);
`setBand` was called from exactly one place, `sleep/consolidate.ts` at the
identity crossing. Nothing ever wrote `semantic`. On the live store that read
`1,054` semantic rows in the ranking cache against `185` in the table, all of
them stamped `band_day = 184` — the one day a promotion ever fired — and 869 live
rows semantic in box 3 and episodic in box 2 at the same instant.

**The ruling: the table follows physics.** `sleep/decay.ts` now writes a row's
band back to `memories.band` / `band_day` whenever the column disagrees with
`band(m, d)`, in the same pass that emits the `band.transition` rows — so the
canonical column cannot contradict the crossing records the system publishes
about it. The reasoning, and why this is not the materialize-decay churn v2
declined, is in `sleep/NOTES.md` §5.

**Who reads the column, as of this PR** — enumerated, because changing what a
column means is only safe if the readers are known:

| reader | reads | effect of the change |
| --- | --- | --- |
| `self/identity.ts` (`list({ band: "identity" })`, `row.band !== "identity"`) | the identity band, as a set | none: `band()` answers `identity` only for a `promotedIdentity` row, which `consolidate` already stamped, and identity is decay-exempt |
| `adapters/mcp/server.ts` `status.byBand` | the column, directly | **fixed**: it stops reporting a fossil |
| `adapters/cli/commands.ts` `status` | computes the band from physics and says so in a comment | none; the workaround is now redundant rather than wrong |
| `adapters/dashboard/` (`browse.ts`, `status.ts`, `web/views.ts`) | computes live, shows the recorded column beside it | none; `recorded` now agrees after a pass |
| `schemas/` | reads `band`, writes none (§4 of its CONTRACT; source scan) | none |
| `sleep/consolidate.ts` | `rowToPhysics`, never `band` | none — promotion never gated on the column |
| `revision.ts:310` | **GATES**: `row.band === "identity" \|\| target.promotedIdentity` routes a declaration to the identity arm | none in the losing direction — see the argument below |
| `store/owner-op-seam.ts:213` → `self/identity.ts:388` | **GATES**: the removal tombstone captures `row.band` at chase time, and the enumeration lists a removed element as an identity absence on `gone.wasPromotedIdentity \|\| gone.band === "identity"` | none in the losing direction — see the argument below |

**Two of them GATE, and the reconciliation is safe for both.** An earlier
statement of this change said none of the readers gated on the column; that was
wrong, and the two above are why the enumeration is worth keeping. Both are ORs
with `promoted_identity`, and `band()` returns `identity` **iff**
`promotedIdentity` — it is the first line of the function, before any arithmetic
(`physics/index.ts`). So for a live row the reconciliation can only write the
column INTO identity (a promoted row whose column had not caught up), never out
of it, and a gate that fires on `band === "identity"` can only gain rows it
should already have had. The single path that writes `identity` into the column
without the flag is migration — `tools/migrate/plan.ts` hands a v1 trace above
the identity gradient cut `bandOf()` identity while `promotedIdentity` stays
false when v1 itself had retired the trace — and such a row is written ARCHIVED,
which the decay pass skips outright. Only the owner-op `unarchiveMerged` door
could put one back in front of the pass, and there the correction is the point:
an un-merged row whose column claims identity it was never promoted to is
exactly a column denying the arithmetic.

**`band_day` means "the lived day the column was last brought to physics."** It
has never been a crossing record: the latched `band.transition` row is, and it is
the one a reader should join on. The first pass after this ships stamps the whole
backlog with one day, which is the honest reading of what happened — the column
was reconciled that day.

**Checked, not believed:** `counterparts verify` counts live non-journal rows
whose column disagrees with box 3 (`cli/commands-verify.ts#bandOfRecordCensus`), and it
is 0 after a decay pass that its budget did not cut short.

## WAL, and the busy timeout first (I38/I39, 2026-09-18)

`openDb` sets its pragmas in this order, and the order is the fix:

1. `PRAGMA busy_timeout = 5000` — **first**. Every statement after it can contend
   for a lock, and without it SQLite fails them INSTANTLY. It used to be set LAST,
   which meant the journal-mode statement ran with zero wait inside another
   writer's commit window: I39, and the shape of the I38 "database is locked"
   reports.
2. `PRAGMA foreign_keys = ON` (unchanged).
3. The journal mode is **read, then set only when it differs from `wal`** — and
   only when the caller asked (`openDb(path, { wal: true })`). Reading is free;
   setting is a write that takes the exclusive lock, so an opener that converted a
   file it had come to read would be writing at open (§5, the observer rule). The
   default is OFF for the openers that matter: `vacuumInto` opens the SOURCE of a
   backup this way, and `cli` opens box 3 read-only for the vector census. The
   writer path asks (`openOperational` when `initialize !== false`), and so does
   `openCache` unconditionally — box 3 is declared rebuildable and its sidecars
   live inside `cache/`, the same licence the constructor already takes to
   materialize that directory under an instrument.
4. `PRAGMA synchronous = FULL` — unchanged. WAL's usual pairing is `NORMAL`; that
   is a durability ruling for the owner, not a cleanup to make in passing.
   TUNABLE, and the one knob here that trades fsyncs for commit speed.

**Why WAL at all:** several processes hold this one small database open at once —
the session hooks, a long-running MCP server, the nightly worker, the dashboard —
and in WAL a reader no longer blocks the writer.

**What was measured getting here** (bun:sqlite 1.3, macOS; all of it is pinned in
`test/store.test.ts`'s "WAL, the busy timeout, and I39"):

- **What a contended conversion costs depends on who holds the lock.** Against a
  WRITER, SQLite does not run the busy handler: the statement fails in about a
  millisecond (measured: 3 ms), the open continues in the old mode, and the next
  open tries again. Against a READER the handler DOES run, so the open waits for
  the reader and then converts — a 600 ms read costs 600 ms, and a reader holding
  for longer than `BUSY_TIMEOUT_MS` costs the full five seconds and leaves the
  file as it was (measured: 5,297 ms). So the ONE converting open can wait, once,
  up to five seconds; every open after it reads `wal` and returns without a
  statement, and in DELETE mode that opener's first WRITE would have waited on
  the same shared lock anyway. *(The first cut of this note said "about a
  millisecond" for both, which was measured against a writer and generalized.)*
  Only SQLITE_BUSY/LOCKED is swallowed: "file is not a database" arrives on the
  same statement, and `verify --rebuild`'s guard has to fail closed on it. One
  consequence not to be surprised by: `SQLITE_READONLY` now propagates out of a
  WRITER open on read-only media, where the old code opened and failed at the
  first write.
- A handle opened while the file was in DELETE mode keeps reading **and writing**
  correctly after another connection flips it to WAL. That is deploy day for the
  MCP server: no restart needed.
- On macOS a **read-only** connection cannot create the `-shm`, so a WAL database whose
  sidecars are BOTH missing is unreadable to one (`SQLITE_CANTOPEN`; with the
  `-wal` still there and only the `-shm` gone it succeeds — SQLite's read-only
  fallback). On Linux it can: bun:sqlite binds bun's own SQLite there (3.51.2,
  against Apple's 3.39.5), whose read-only connection creates both sidecars and
  reads, and is refused only in a directory it cannot write
  (`SQLITE_READONLY_DIRECTORY`; measured 2026-10-09, when CI first ran on Linux). Every handle in this codebase is read-write — the dashboard's and
  the census's included — so the exposure is `tools/parallel/readers.ts` alone,
  and any ordinary open puts the sidecars back. **How often that state occurs is
  a property of the SQLite build, not of this code**: Apple's system SQLite
  enables persistent WAL, so on this machine the sidecars survive a clean close;
  stock SQLite removes them on the last one, which means on Linux or a packaged
  build a store nobody has open is in exactly this state. Deleting a `-wal` that
  has not been checkpointed takes the commits inside it too: the sidecars are
  part of the database, not litter.
- `close()` does not release the file to the PROCESS: a closed connection still
  holds the lock a WAL → DELETE conversion needs. It is why the tests build a
  DELETE-mode store with `VACUUM INTO` rather than a pragma, and why the sidecars
  outlive a close here where SQLite would normally remove them.
- **A database's size is `page_count * page_size`, not a file size.** The file
  alone under-reports (a cache mid-conversion read 1.8 MiB with 3.7 MB in the
  `-wal`, enough to print "nothing to do" over a real compaction debt). The file
  PLUS the `-wal` over-reports, and that was the first cut of `cli`'s
  `databaseBytes`: the `-wal` holds COPIES of pages the file already counts, so a
  fat one read as space a `VACUUM` would give back — 4,144,752 bytes of
  reclaimable on a cache with nothing to reclaim, over the floor that sends
  `migrate-cache --apply` into a pointless full VACUUM. What returns those bytes
  is a checkpoint, and a checkpoint happens on its own. The two pragmas are true
  wherever the pages are sitting and take no lock.

`counterparts verify` prints the mode and the timeout, and `counterparts doctor`
grades it — green in `wal`, amber otherwise with the reason and the way out — so
"is it on yet", and "did a conversion quietly not take", are both one command
rather than a `sqlite3` incantation. Amber is the only trace a swallowed refusal
leaves, deliberately: the alternative was an event row written from inside
`openDb`, which would mean a write at open on the path that exists to avoid one.

**Three things a WAL store cannot do that a DELETE store could.** None is a
reason to go back; all three are worth knowing before they are met.

1. **Read-only media.** With the sidecars absent and the directory not writable,
   an instrument open of a WAL store fails `SQLITE_READONLY_DIRECTORY` and a
   read-only one fails `SQLITE_CANTOPEN`; a DELETE store reads its rows in both.
   The copies the owner actually takes are safe: `counterparts backup` and
   `export` go through `VACUUM INTO`, whose output is always a plain DELETE-mode
   database, so a snapshot is readable anywhere, on any medium, by any build. It
   is the LIVE directory, copied as it stands onto read-only media, that refuses.
2. **The database file on its own is no longer the database.** *(Written as
   `operational.sqlite`, which is what it was called until the floor renamed it
   `counterparts.sqlite` two days later — owner ruling 5.)* A copy of the
   file alone opens read-write and is *silently short* by everything committed
   since the last checkpoint (it refuses `SQLITE_CANTOPEN` read-only, which is
   the honest half). The supported copies are `counterparts backup`, `export`,
   and a copy of the whole directory INCLUDING the sidecars. Deleting a `-wal`
   deletes the memories inside it — a store went from 20 rows to "no such table"
   that way in review.
3. **`sqlite3 "file:…?immutable=1"` now reads a short database.** `immutable=1`
   promises SQLite the file cannot change, and SQLite keeps its side by ignoring
   the `-wal` entirely — so the read returns the store as of the last checkpoint,
   with no error. Plain `sqlite3 -readonly "<path>"` reads the `-wal` and is
   correct. A fabricated number is what scar §2.4 is about, and this one arrives
   through a diagnostic recipe.

**Filesystems.** WAL needs real shared-memory `mmap` between processes, so a
network mount (NFS, SMB) is out: either the conversion is silently refused and
the store runs in DELETE forever, or the header takes and every later open fails
`SQLITE_IOERR_SHMOPEN`. A synced folder (iCloud, Dropbox) is an ordinary local
filesystem and works, but the sync client now has three files it must capture at
one instant and will not — a store in one is a worse idea after this than before
it. `counterparts doctor` reports the mode, which is where a silent refusal shows.


**The byte-identity suites keep their teeth.** Five of them hash a store
directory and mean "nothing wrote": the dashboard's, the probe's (scar E7),
`encode`'s gated chunk, the parallel run's input manifest, `verify`'s census.
Under WAL a commit lands in the `-wal` until a checkpoint moves it into the file,
so they hash the `-wal` WITH the database and skip only the `-shm`, which every
connection writes read-marks into (`isDatabaseSidecar`, `paths.ts`). All five are
green with the `-wal` in the hash — an instrument writes nothing there either.

## The walking read and `StoredMemory.confidential` (2026-09-18)

Consumers outside this module read prose by PATH —
`readProseFile(store.absolutePath(row.prose_path), id)` in `schemas/index.ts`,
`cli/commands.ts`, `dashboard/`. That is the last reason anything above the store
knows there is a filesystem under it, and the bodies-in-rows work cannot start
while it is true. Two additions took them off it, and both are about a gate.

**The walking read is an exemption, not a convenience.** `Store.read` fires
`store.archived.read` (contract §5 G13) and refuses a denied id. The walking
callers wanted neither, which is why they went round the store in the first
place. Both exemptions had to be kept exactly:

- *The event.* `Schemas.load` scans every schema row at every open, so routing it
  through `read` would file one archived-read per archived schema row per session
  and invert what the event means. It answers "did anyone look at archived
  CONTENT", and an index build is a look at the address.
- *The deny-list, which is the one that bit.* The first draft used `requireRow`,
  which refuses a denied id — and a `dark`-stage removal marks the id while
  leaving the row and the file until the chase. `Counterpart.open` then threw on
  every subsequent session (`test/dashboard.test.ts`, "a protected element
  removed since stops resolving", caught it). So the quiet read asks the
  deny-list nothing, exactly as the direct file reads did; the refusal belongs
  where the OWNER is answered — `read`, `resolve`, `readVersion` and the render
  seams. It is a hole either way, but it is now one hole with a name on it
  instead of five hand-rolled ones spread over two modules.

**And it is not on `Store`.** The first draft put it on `Store.prototype` beside
`read`. The adversarial review's objection was structural, not behavioural: no
live path was worse off, but `Counterpart.store` is public, so the method handed
every adapter and every future contributor a removal bypass they did not ask for,
and §4's "owner-initiated removal is unreachable from any model path" stopped
being true of the store's own surface. So it moved to `walk-seam.ts` — the
`chaseRemoved` pattern, a deliberate import from a pinned list of two files —
and the name carries the dangerous half rather than only the quiet one
(`readProseQuiet` → `readProseWalking`). The same review found the mitigating
fact that `Schemas.element` still refused a denied id only by *evaluation order*
(`physicsOf` happens to run after `statement` in the object literal), which is
luck; the follow-up that makes `schemas/` skip removed rows turns it into a
check.

It takes the caller's own `row` when the caller has one: every walk reads the
row's columns too, and a second lookup per id measured 54% of a 16,000-row walk
(650 ms → 990 ms on this machine). That is 3% with the row passed, and it matters
more once the body IS the row and the file read stops dominating. A row for the
wrong id is refused by name in the seam itself rather than relying on
`readProseFile`'s `expectId` check, which the bodies-in-rows work deletes.

**`StoredMemory.confidential` is the opposite move.** The confidentiality class
was a predicate over `doc.meta` that every caller re-derived
(`recall/activate.ts#isConfidential`). It is a gate, and a gate that parses JSON
at every call site is a gate that will one day fail open — so the truth table is
`confidentialByMeta` here, `read` carries the answer, and `isConfidential` is a
thin door for callers holding a bare `ProseDoc` (`dashboard/web/reveal.ts`,
`mcp/deliberate.ts`). It reads `meta` today and a column later; nothing above
notices. The table is odd in two places and both are preserved on purpose, with a
test per value: the class comparison is case-sensitive and untrimmed (`"OPEN"`
and `" open"` are confidential), and `confidential` is checked with `=== true`
(`1` and `"true"` are not).

## 2026-09-20 — the floor: the memory IS the row (schema v6)

*F5. Sections 1, 2 and 5 above described the floor this replaced and were deleted
by F8; 3, 6 and the 2026-09-05 self-contained note were rewritten in place, each
saying what it used to say. What follows is what this build learned, with the
measurements.*

**What moved.** `memories` gained `title`, `body`, `meta` and `confidential`;
`versions` gained `title`, `body`, `meta` and the two provenance dates; both
path columns are gone, and with them `prose/`, `versions/`, `tmp/`,
`stored.*`, the placement rules, the census and ~1,000 lines of code. `ProseDoc`
is unchanged, which is the seam that held: `physics/`, `recall/`, `associate/`,
`prospective/`, `encode/`, most of `sleep/` and all of S1's self page never
learned the floor moved, and S1's 78 tests passed on v6 without an edit.

**The refusal keys on FILENAMES, not on the schema version, and that was a
correction.** The first design read `meta.schemaVersion` out of the old database
and refused below 6. Two things are wrong with it. The rename to
`counterparts.sqlite` (ruling 5) means a v5 directory has no file at that path,
so `fresh` would have read true, `openOperational` would have MINTED a blank v6
store beside `operational.sqlite`, and the refusal would have arrived from
`assertLayout` — as `LAYOUT_UNCLASSIFIED`, after the damage, naming the wrong
thing. And since F1 the live store is in WAL: an open-and-close to read the
version can checkpoint and delete its `-wal`, so the act of asking would move the
bytes of the store the refusal exists to leave untouched. `PRE_ROWS_MARKERS` is
`operational.sqlite`, `prose`, `versions` — all three, because a store whose
database was moved by hand still holds every one of its words in files, and
minting a blank store on top of them would bury the only copy.

**`ADDED_COLUMNS` is empty, and that is the second lock.** `openOperational`
migrates anything below `SCHEMA_VERSION` by adding whatever is listed there. The
constructor's refusal makes a pre-rows store unreachable; the empty list is what
survives somebody relaxing the constructor. `test/store.test.ts` asserts both the
emptiness and that no entry may ever name a v6 column.

**`OBSERVER_READ_FLOOR` is the version itself.** v5 earned a floor below it
because its only change was a spelling every v5 reader resolved both ways. v6
cannot: a v6 instrument on a v5 store would report an EMPTY store rather than an
unreadable one, which is worse than refusing because it looks like an answer.

**The removal leaves its words in the store in TWO ways, and chases both.**

*The write-ahead log.* Measured 2026-09-20 on a store with 200 filler rows:
right after a chase the doomed text is in `counterparts.sqlite-wal`, and one
`wal_checkpoint(TRUNCATE)` clears it. Box 3 is in WAL too and holds the same
words as `doc_tokens` rows, so both databases are checkpointed.

*Freed pages, which is the harder one and which I got wrong first.* An earlier
version of this note said the checkpoint was sufficient and no VACUUM was
needed. **That was wrong**, and the third adversarial review caught it
(NEW-MAJOR-1). Blanking a body long enough to take OVERFLOW pages leaves whole
pages on the freelist still holding the words; `secure_delete` is 2 (FAST) by
default under bun (and, since 2026-10-26, set by `openDb` on every connection,
because node:sqlite's default is 0), which zeroes only the slack of a page
being REWRITTEN, never a whole freed page. My test passed because its marker sat at the START of the body —
the page holding the start of an overflow chain gets reused, the middle and the
end do not. With marks at the start, middle and end of a ~40 KB body the residue
is deterministic 5/5, in `counterparts.sqlite` itself, in a page no row points
at, while the report said `unchased: nothing`.

A second checkpoint does not help: the checkpoint is what MATERIALISES those
stale pages into the main file. `VACUUM` rebuilds the file from live pages
alone — and in WAL mode a VACUUM writes to the log, so it must be VACUUM **then**
checkpoint, which is why a VACUUM alone also reads as a no-op.

*Why VACUUM and not `secure_delete = ON` for the chase's connection*, which is
cheaper and was the obvious candidate: it measured clean on some shapes and left
the middle and end marks on others, because it only zeroes what THAT transaction
frees — a page freed by a revision months ago is not its business. VACUUM is the
one remedy that clears residue whatever freed the page and whenever, which is
what "removed means gone" has to mean. Cost, measured on a 17,000-memory store:
**VACUUM 23 ms** on a 9.3 MB box 2 and **58 ms** on a 16.6 MB box 3, checkpoint
under a millisecond. Removal is a rare, deliberate owner operation.

*What never carried it:* `backup` and `export` are `VACUUM INTO`, which copies
live pages only — measured clean even with the source in the residue state, and
the rotating snapshot takes the same route (`method: vacuum-into`), so no
snapshot ever inherited a removed memory's words. **Snapshots taken BEFORE a
removal are a different matter and contain the memory properly**; nothing here
reaches into them, and the removal report does not pretend to.

**`content_hash`'s preimage got weaker, and where it travels is: nowhere.**
Scar §2.20 says content-by-reference is only private if the reference cannot be
inverted, and a 16-hex SHA-256 prefix of a SHORT, LOW-ENTROPY body is guessable
— so the column is now a weaker reference than the whole-document hash it
replaced (review B, MINOR-2). It is acceptable because of where it goes, which
I traced rather than assumed:

- the removal record and the tombstone carry **no hash at all** (§16 G9), which
  is the one place a hash of a removed memory would matter;
- `dashboard/web/views.ts` blanks it for confidential rows, and `browse.ts`
  prints it beside the body the owner is already reading;
- `store.put`'s emitted `hash` field rides the store's in-memory ring, is
  relayed into `Counterpart`'s in-memory ring, and stops there: both are capped
  arrays, neither is persisted, and **`runOnce` is called with no `onEvent` in
  production** (`bin/runner.ts#main`) — the only caller that passes one is a
  test. It reaches no durable row and never leaves the machine.

Nothing joins on it either: `sleep/dedup.ts` hashes the body itself rather than
reading the column, and `remember/`'s content-idempotency ledger hashes
normalized content and never reads it. If it ever starts riding telemetry that
lands on disk, this is the note that says to look again.

*Corrected 2026-12-23:* that trace was about this column. The authored door's
`gate.deposit` row (`core/counterpart-deposit.ts`) makes its own hash of the same
text, in `ref` and `payload.contentHash`, and it was missed here. An erase now
clears both inside its transaction (`operational.ts#clearDepositHashes`): found
by the memory's id, not by its current hash, because a revision in place moves
the hash; a row naming no memory (a refused or failed try) goes by hash; a row
naming another memory is never touched. The row and its counts stay. Only
`tools/replay` reads that hash, and it reads a cleared one as empty.

**A joined copy goes with the memory it was joined to** (2026-12-23,
`joined-copies.ts`). The night archives an exact copy and keeps its words: that is
a rule about a join, so that nothing is lost by it, and it says nothing about an
erase. Which copy, is told by the join's record in meta (`sleep.merged.<id>`),
written for every join since the first build and never pruned. The record stays
after both are gone: ids, a day and a reason, no word and no hash. A copy counts
while it is still archived by that join and either says what the memory says (or
said), or is shown unchanged: the join's event and the row's last touch agree, and
no version is later or missing. Where that can't be shown, it is named and kept.
To take only one of two: erase the archived one by its id; the other is named and
stays. An undo in chat brings back both.

**Copies earlier erases left** (`copiesLeftBehind`): `doctor` and
`remove` count and name them, by id. "Exact" is said only where the store shows the
copy unchanged since the join; anything else "may be" one.

**What the erased memory had changed or corrected stays so** (2026-12-23; revised,
lightly held). S6 (review of #284, 2026-09-29) put the older memory back as current:
removing a correction was read as "the correction was wrong", and with the pair deleted
the older one would have been stranded, out of recall with nothing to undo. But an erase
is asked for because words should go, and says nothing about which was right, so an old
error came back as today's fact with no label. Now the pair keeps its two ids, how, and
what an undo reads (`owner-op-seam.ts#undoOnly`), with no `why` and nothing else: the
older one keeps its fade or stays archived, reads "corrected; the correction was erased"
or "earlier; its replacement was erased", stays out of the wake's lists as before the
erase, and `settle --undo` brings it back, which was S6's worry. A fold's or a merge's
pair is still put back and deleted: it said the same thing. Erases made before this left
no pair, so what they brought back stays as it is.

**A night's merge or summary is another matter: named, not taken** (2026-12-23,
`core/other-words.ts`). Its originals stay live on purpose, their words differ, and
each may say more. So deleting the merge, or one of its originals, says at the
delete what is still here, by title and id, three at most and the rest by id. One
in a folder switched off, or told in confidence or covered by a later request, has
its id, no title and no reason. So is a memory the erased one had updated or
corrected. The answer is one list of titles and ids; an id it gives can be deleted by
that id in the same conversation (`server.ts#givenByDelete`), and for nothing else.
"Gone from our backups" is left out while any of them stands.

**`content_hash` is `hashText(body)` now**, one definition across both tables,
where it used to address the whole serialized document. Two consequences worth
knowing: two memories differing only in title hash the SAME (which sharpened
`sleep/dedup.ts`'s test rather than weakening it — dedup pairs by the
interpretation, and the interpretation is what the hash now addresses), and a
title-only or meta-only revision no longer moves the hash. Nothing compares this
column to a hash computed elsewhere; `origin.spanHash` is the buffer's own hash
of a different string.

**`supersede` holds the words twice**, and `revise` holds them twice for as long
as the version lives: the head row keeps its body and the version row carries a
copy, where both used to point at one file. Bounded by the 90-day prune (ruling
1) — and the prune now deletes the owner's earlier words rather than a note
about a file that was never deleted. That is the ruling's real cost, and it is
made visible by a test on the self page rather than left as a sentence.

**Two columns the plan did not ask for.** `versions.learned_on` and
`versions.happened_on`. The plan's §1.1 listed `title`, `body`, `meta` and
`content_hash`; the CODE disagreed, because `revise({learnedOn})` travels the
same door as a body change precisely so a corrected date keeps its prior version
(`index.ts#revise`, and the comment there predates the floor). Taking the dates
from the LIVE row instead would have silently rewritten every version behind a
correction. A version doc takes `type` and `bornDay` from the head row, because
neither can be revised.

**The unreadable state has a name, and it needed one.** `body = ''` with
`content_hash = ''` is a TOMBSTONE — the owner's removal — and `body = ''` beside
a real hash is `MEMORY_BODY_MISSING`, a row whose words went missing underneath
the store. No write path produces the second: `put` and `revise` both refuse an
empty body (`revise` did not, and `patch.body ?? prior.body` accepted `""`
happily — fixed here). The pair is what lets `Schemas.load` skip a removed schema
row and keep the session alive (#139) while still standing the session down on a
store that lost a memory's words.

## 2026-09-21 — a store knows the day it was made (`store.created`)

**The finding it exists for is one directory over.** `doctor`'s Authorship line reports a
seven-day window, and on a store made that morning it printed `2026-09-15→2026-09-21` — a
week the store did not exist for (new-user findings #8). Nothing in the store knew its own
age: `livedDay` is the physics clock (the worker advances it, and it reads 0 on a store
whose worker has never run), `lastActiveDate` is empty until the first boundary, and
`store.started` is written only by `start-fresh`. So one meta row, `STORE_CREATED_KEY`.

**Written by the open that CREATED the file, and by nothing else.** The `fresh` flag the
constructor already computes (`!existsSync(paths.operational(dir))`), never under observer
— an instrument that minted this row would be writing at open, which is the rule the two
comments above it keep — and `INSERT OR IGNORE` on top of both, so a store that was already
there is never stamped with a day it did not begin on. That is the same rule `install`
keeps for `store.started`, and for the same reason: a falsehood on a surface the owner
reads and cannot unset from the console.

**The provenance clock**, `dateOf(this.nowFn())`, not an ambient `Date.now()` — so a seeded
test dates a store's beginning the way it dates everything else.

**Every store made before this is simply without it**, and every reader has to treat the
absence as UNKNOWN rather than as "today". `doctor` does: no evidence, no clamp, the
sentence it always printed.

## 2026-09-23 — `Store.schemaVersions()`: the stamps, asked again by a process that stayed open

`SCHEMA_AHEAD` is decided once, at open (`openOperational`), which is right for every
process that opens a store and closes it within one event. The MCP server is the one that
does not: the host keeps it for the whole session, and a hook on a newer build can migrate
the store under it. `schemaVersions()` is how it asks — `meta.schemaVersion` on box 2 and
`cache_meta.schemaVersion` on box 3, each as written (a string) or null, on the store's own
two connections. Two primary-key reads, prepared once, no transaction and no write, so it
behaves identically under observer; it may throw (a dropped table), and the caller decides
what that means. Outside a transaction each read sees what another process last committed,
WAL or not — which is the whole reason it works on a handle opened before the migration.
Measured at ~3 µs a call (`adapters/mcp/NOTES.md`, 2026-09-23). The rule that uses it —
every tool refuses when either stamp is ahead of the code — is the adapter's
(`adapters/mcp/CONTRACT.md` §5 G14); nothing here refuses.

It reads box 3's meta table from `index.ts` rather than through a `cache.ts` export on
purpose: that file had another owner in the same round, and a read-only query against a
table box 3 already publishes costs nothing to keep here.

**The write guard (`Store.guardWrites`, 2026-09-23, #187 re-review N5).** One slot: a check
`assertWritable` runs before every write this store makes — after the stance, before the
transaction — refusing by throwing, so a refused write stages nothing. The store decides
nothing with it; the MCP server installs the schema re-read there, because its deposits can
`await` an embedder between the tool's entry check and their writes. `null` removes it.

## 2026-09-23 — cache v5: the vectors carry their model's name (roadmap C1)

**Why now.** Two embedders exist (the paid Voyage seat and the local potion table), and
switching between them is an ordinary act — so "a vector's generation is part of its
identity" (`embed-client.ts` §2.15) had to become something box 3 enforces rather than
something a pinned config id hopes for. `cache_meta.embedder = <model>@<dim>` and
`embedderRebuild = inline|external`; the table's shape is unchanged.

**The rules, and why each is where it is** (`cache.ts#reconcileEmbedder`):

*(Rules as amended by the adversarial review — see "later" below for what changed.)*

- **At open only**, by a process with an identified embedder, never under observer. The
  steady state is a lock-free read (a match; or a paid seat of unknown width meeting an
  empty untagged table, which has nothing to decide); anything that writes re-reads and
  decides inside one IMMEDIATE transaction, so two processes opening at once agree.
- **Recorded rows a STATIC table's, another identity configured → drop and refill at
  open.** They cost nothing to recompute. The TAG goes down first, so a process that
  dies part-way leaves rows that all match their tag.
- **Recorded rows PAID → HELD, whatever is configured** — a second paid model or the
  static table alike. Dropping paid vectors is the owner's decision, never an open's.
  The hold is DURABLE (`cache_meta.embedderHeld`), so every handle on the file — the MCP
  server's, the dashboard's, the console's — neither writes vectors nor ranks against
  them. The ways out (`heldExits`): put the configuration back (released at the next
  open), or `counterparts verify --rebuild --drop-vectors --dir <store>`.
- **Legacy (untagged) rows**: a paid seat adopts them only when every row has the seat's
  KNOWN width (`EMBED_MODEL_DIMS`); a static table drops and refills them only when every
  row has the table's own width (they are a static table's rows whose tag was lost);
  anything else is held.
- **The v4→v5 migration keeps a tag it finds on a cache stamped below 5 when every row
  still has the tag's width**, and erases it otherwise (see mixed builds, below).
- **The tag follows the writes**: the first vector a process writes under a registered
  identity re-tags when `<model>@<dim>` differs from what it last saw (memoized per
  handle, so once per process). A paid seat's width is learned this way.
- `resetCache({ keepEmbeddings })` keeps the tag with the vectors (it used to drop
  `cache_meta` whole, which would have left untagged rows for the next static open to
  drop). The scan skips rows whose width differs from the query's: `cosine` reads a
  common prefix, so a 1,024-d query against a 256-d row used to produce a number.

**Held means no paid call can be wasted on it — where this change reaches.** The
worker's two jobs (`adapters/claude-code/vectors.ts`) read `embedderVerdict` first and do
nothing under `held` or `cache-ahead` (backfill reason `vectors-withdrawn`, the lag cue
`embed-failed` with `withdrawn` beside it). Two callers outside this change still ASK
the paid seat for a vector under a hold: the novelty seam at deposit (`counterpart.ts`'s
`vectors.vector`) and the MCP server's deliberate question (`server.ts#embedQuestion`).
Neither can USE it any more — the hold is durable, and the server's store now reconciles
with the configured identity (`mcp/index.ts#openServer`), so its `nearestTo` answers
nothing — but the call is paid for. Both are one-line checks of `store.embedderVerdict`,
filed for their owners.

**A cache from a newer build is left as found** (found by roadmap E while building the
every-call schema check): `openCache` used to stamp any version it did not recognize down
to its own. Now an ahead cache is returned for reading only — no DDL, no stamp, no
reconcile — the verdict is `cache-ahead` (event `cache.schema.ahead`), vectors are neither
written nor ranked, lexical reads and writes go on (its tables are the plain ones every
version has had), and `rebuildCache` refuses `SCHEMA_AHEAD`, box 2's code.

**The inline refill, measured** (bun 1.3.10, M3 Pro, potion-base-8M, ~1.2 KB bodies):
1,000 memories in 118 ms, 5,000 in 563 ms (~0.11 ms each: read, embed, insert, in
500-row transactions). `REFILL_BUDGET_MS = 1500` therefore covers ~13K memories at
open; a larger store is finished by the worker's backfill, whose static bound (1,000
per run, one `embedOne` commit each) measured 200–233 ms.

**This file's index.ts footprint**, named because the builder's brief listed only
`cache.ts`: `Embedder` became an interface with an optional `identity`; the constructor
runs the check and the refill; `nearestTo`/`neighbourVectors` answer nothing while held or
ahead; `embedderVerdict` is public. There was no way to check an identity "at open" from
`cache.ts` alone — the constructor is the open, and the refill needs box 2's rows.

### 2026-09-23, later — what the adversarial review of #190 changed

- **BLOCKER 1 — the open took box 3's write lock every time for a vectorless paid
  store.** A paid seat of unknown width has nothing to tag until its first vector, so the
  "fresh" arm wrote a `DELETE` inside `BEGIN IMMEDIATE` on every open — and waited, then
  threw `database is locked`, behind any other box-3 writer (measured 5,258 ms). That
  arm now returns from the read. Tested with a second connection holding the lock.
- **MAJOR 1 — the hold was per handle.** A store opened with no identity (the MCP
  server's shape) read `none` and ranked a new model's question against the old model's
  rows (measured: 3 hits). The hold is now a `cache_meta` row every open reads, and the
  MCP server's store is opened with the embedder's identity.
- **MAJOR 2 — a static configuration dropped paid vectors at open** (16,000 of them,
  measured, with only an in-process event to show for it). Recorded paid rows are now
  held whatever is configured, and every transition (reset, new hold, adoption, release)
  writes `store.embedder.reconciled` to box 2's event log from INSIDE the store — the
  hook's composition root passes no `onEvent`.
- **MINOR 3 — a new identity starts the skip list over**: `embed.failed.<id>` counters
  are not keyed by identity, so a reset clears them before the inline refill.

**Mixed builds** (MINOR 2). Any older build — a 0.2.0 process, an unrestarted MCP server,
a dev checkout — stamps box 3 back to v4 when it opens it. The next v5 open migrates it
up again and looks at the tag: if every row still has the tag's width, nothing foreign
was written and the tag is KEPT (no needless refill); if an older build wrote rows of
another width (it can only have written paid ones), the tag is erased and the rows are
judged as legacy — a static table refills rows of its own width and holds anything else,
a paid seat adopts only its own known width. So under mixed builds a static store at
worst refills (free), and a paid store at worst holds (never drops).

**Two policies for one condition, and which wins** (MINOR 7). #187 makes the MCP server
refuse EVERY tool while either box is ahead of its code; this change lets any other
handle on an ahead cache keep reading and writing the lexical tables (vectors off by
name). For the server, #187's policy takes precedence — its gate runs before any tool
touches the store — and the lexical-continue behaviour applies only to non-server
handles (hooks on a mixed install, the console, the dashboard). Both read "ahead" through
ONE predicate, `schemaAhead` (a plain integer above the code; `"6-beta"` is not ahead),
exported from here for #187 to import in place of its local copy.

**Release timing** (MINOR 7). If this and #187 ship in one release, the PREVIOUS
release's MCP server — still running in a session nobody restarted — has neither #187's
gate nor this change's width filter in `nearest`. A person who switched to the static
table during that session would have that server rank 1,024-wide Voyage questions
against 256-wide static rows by their common prefix until the session restarts. The
update notice (#187) is the remedy; it is named here because no code in this release can
reach a process that is already running the old one.

### 2026-09-23, re-review of #190 — the file is asked on every write and every ranking

- **MAJOR A — a long-lived handle wrote under an identity it checked only at launch.**
  Handing the MCP server's store the embedder (MAJOR 1's fix) let a session-long server
  file a 256-wide static vector under `voyage-3-large@1024` after a hook reset the store
  — the memory then "had" a vector, `missingVectors` skipped it, `nearest` skipped it by
  width, and it left semantic recall silently. Same-width pairs (potion vs a retrained
  table; full-width static-retrieval vs Voyage) ranked across two models outright. Now
  every vector write (`admitVector`, inside the write's own transaction) and every
  ranking (`Store.rankable` → `searchRefusal`) reads the file's claim — tag, hold, stamp:
  one primary-key read, #187's per-call pattern — and compares it with the handle's own
  identity. On a mismatch no vector is written (a revised memory's stale vector is
  deleted with it, so the owning identity's backfill fills it), nothing is ranked, and
  a `cache.vector.refused` event names the site and the reason (`held`, `cache-ahead`,
  `identity-changed`). A backfill does not count such a refusal against the item.
- **What an identity compares.** The model always; the width only for an inline table
  (a 256-wide slice of a 1,024-wide table is another space). A paid seat's width is its
  provider's, pinned by its model id: `EMBED_MODEL_DIMS` decides only whether untagged
  rows may be adopted, and the tag records what the vectors measured. A file a paid seat
  TAKES (fresh, or reset) is tagged with the model alone until its first vector, so a
  process still running under the old identity sees at once that the file is no longer
  its own.
- **The one write a fresh store needs can lose the lock** (NIT 1): a decision that meets
  another writer past the 5 s busy timeout now becomes `deferred` — nothing written, the
  embedder withdrawn for that open, a durable row, and the next open decides again. A
  lost lock costs the tag, never the open.
- **The drop-vectors exit writes a durable row** (NIT 2): `rebuildCache` records what a
  plain rebuild dropped and the hold it ended (`kind: "dropped", by: "rebuildCache"`), so
  all five transitions leave a row in box 2.
- **The exits a hold names are the ones that exist** (MINOR B; `heldExits`). Untagged
  rows (a 0.2.0 store opened under the static table) have no recorded model to go back
  to: the free exit is `embedder.kind` back to `"voyage"`, which adopts them at the seat's
  known width. A recorded model: put `models.embed` back to it. The drop
  (`verify --rebuild --drop-vectors`) is the other exit either way, and for a paid seat
  it is a paid re-embed of every memory.
- **The non-default `models.embed` upgrade case, stated** (MINOR B(2)). A 0.2.0 store
  whose owner hand-set `models.embed` to an id this package does not list
  (`voyage-context-3`, `voyage-law-2`, …) holds 1,024-wide untagged rows that NOTHING in
  this release will adopt: the seat's width is unknown, so adoption is refused, and the
  configuration already IS the model that wrote them, so "put it back" is not an exit.
  The only way out today re-pays for every embedding. `models.embed` is undocumented and
  `configObject` never writes it, so only a hand-edited configuration gets here. The
  fixes, not built: list the id in `EMBED_MODEL_DIMS`, or an explicit "adopt these rows"
  command for rows the owner vouches for (C3's `migrate-cache`). Re-loosening the width
  check is not one — a keyed 0.2.0 process can leave single-width untagged rows of a
  different model than the one configured now.
- **Residual (the re-review's NIT 3).** static-retrieval-mrl-en-v1 at FULL width is 1,024,
  the paid seat's width: a 0.2.0 process with a key writing Voyage rows into such a store
  keeps the static tag through the stamp-down (the widths agree). Reachable only through
  `COUNTERPARTS_STATIC_WEIGHTS_DIR` pointed at that table unsliced; the package ships
  potion (256). Named, not handled.

**Release note: 0.2.0 ignores `embedder.kind`.** A configuration that says
`{"enabled": true, "kind": "static"}`, read by any 0.2.0 process — an unrestarted MCP
server, a machine not yet upgraded — with a Voyage key saved, still embeds with Voyage:
memory text still goes to Voyage until every process runs this release. Whoever writes
the release notes for the static tier should say so.

**Owner decision, 2026-09-23 (night): the static tier is the PRIMARY embedder; the Voyage
seat is FROZEN — deprecated, not removed.** Its code stays, and so does everything in
this module that protects vectors it already paid for (the paid-rows hold, adoption at
its known width, `external` identities). No new Voyage behaviour is to be written; a
future finding that would need some is documented here instead.

**Two per-write checks, composed (after #187 merged).** #187's one-slot `guardWrites` —
the MCP server's schema re-read — runs in `assertWritable`, before any transaction, and
refuses the WHOLE write by throwing (`SCHEMA_AHEAD`, `refusedBy: "mcp-write-guard"`).
#190's identity check (`admitVector`) is not in that slot: it runs inside the vector's
own transaction in box 3, because it is the store's own cache and the check has to be
atomic with the vector it admits, and it refuses only the VECTOR (the words still land).
They never compete for the slot, and both fire in one server
(`static-wiring.test.ts` › "the two per-write checks compose…"). The server now imports
the store's single `schemaAhead` (re-exported from `server.ts` for its readers); its local
copy is gone.


## 2026-09-24 — the dashboard's reads, `ReadOnlyStore`, and the fold on close

Four things a redesigned dashboard needs from this module, built together (cli
INTERFACE-GAPS §10, §11, §13; dashboard INTERFACE-GAPS §4, §5).

**Newest first.** `eventLog` takes `order: "asc" | "desc"`, default `asc`, so none of
the ~30 existing callers moved. `{ name, order: "desc", limit: 1 }` is the newest row of
a name in one query. `doctor-finding.ts#newestRows` still climbs its ladder; collapsing it is
doctor's owner's change.

**Counted by name, in SQL.** `eventCounts({ sinceDay?, sinceAt? })` is one `GROUP BY
name` over `events` (the `events_name` index covers it), returning each name's count
and its newest `at`, `day` and `seq`, sorted by name. A name with nothing in the window
is ABSENT, not zero. `eventNames()` is the distinct-name read. Neither reads a payload,
which is why `adapters/fired.ts` is not rewired: it windows rows by `payload.date` and
reads refusals out of payloads, so its tally is not a `GROUP BY` on any column. The
dashboard's per-name counts (activity vocabulary, health records) are, and now use it.

**`ReadOnlyStore`** = `Omit<Store, WriteMethod | "close" | "guardWrites">`. Defined by
SUBTRACTION, so the `WRITE_METHODS` totality test is what keeps it true: a new write
method drops out the day it is listed. `close` and `guardWrites` are out because they
are not a reader's to call (one ends a handle the reader does not own, the other can
remove the guard a composition root installed). It is a type, not a wrapper — a cast
gets round it; the stance is still what the seam refuses on. `DashboardSource.store`
is typed against it; to make that compile, two functions the dashboard hands its store
to were widened from `Store` (pure loosening): `adapters/fired.ts#firedReport` and
`core/self/identity.ts#findIdentityCore`. **Other candidates, not touched** — reader
functions still typed `Store` in `adapters/sessions.ts`, `adapters/snapshots.ts`,
`adapters/cli/export.ts`, `core/self/journal-file.ts`, `core/recall/*` (the read
halves), and doctor. Each is a one-word change when its owner wants the compile-time
guarantee.

**A writer's clean close folds the write-ahead log.** The cause #26 found: `openDb`
never finalizes a statement, so bun's `close()` defers the real close and skips
SQLite's last-connection checkpoint; the `-wal` stayed at its high-water size (1.38 MB
after 300 puts, measured again here) until some other process folded it. Fixed with an
explicit `PRAGMA wal_checkpoint(TRUNCATE)` in `Store.close()` (`db.ts#foldWal`) rather
than statement finalization: it is independent of driver and of statement lifecycle,
and finalization would have touched every call site in this module. *(2026-10-11: the
statement cache made finalization one place, and `close()` now finalizes and really
closes; the fold stays, for the closes that are not the last. See the dated note at the
end.)*

- **Only a box this handle WROTE** (`db.ts#wroteOn`: `total_changes()` on that
  connection). The first cut folded on every writable close and broke three dry-run
  suites' byte fingerprints: a writable handle that only read was moving the file's
  bytes by folding a log some other process left. That log is its writer's to fold.
  **This is a deviation from "a clean close checkpoints", taken on purpose.** Three
  consequences: `total_changes()` counts ROW changes only, so a schema-only write (an
  open that migrated or tagged and changed no row) does not fold, and its frames wait
  for the next writer's fold; it also counts rows a later ROLLBACK undid, so a handle
  that wrote and rolled back still folds (the pre-gate behaviour, harmless); and if the
  last writer to a store CRASHES, its log stays until the next handle that writes
  closes — the hooks write every turn, so in practice that is one turn.
- **Never under observer** — a checkpoint changes the canonical file's bytes, and the
  byte-identity suites hash file-plus-`-wal` around an instrument (§8).
- **Never waits.** RESTART/TRUNCATE run the busy handler while readers stand in the log,
  and this connection's is 5 s. Measured: with a reader holding a snapshot and the
  timeout left in place, `close()` took 5.3 s, and the same against a writer holding
  `BEGIN IMMEDIATE`. So the timeout goes to 0 for the checkpoint (the
  timeout is restored in a `finally`, so a caller that keeps using the handle has not
  lost I39's wait), and a contended fold degrades to
  PASSIVE: every frame the readers allow is copied, `busy: true` is reported, the log
  keeps its size, and the next writer's close finishes it. Nothing is lost.
- **Never throws.** Any throw is caught into `WalFold.error`; one
  `store.wal.checkpoint` ring event per folded box, emitted after both handles close so
  a listener cannot write a frame back into a log just folded.

**What it costs a hook turn** (measured, bun 1.3.10, macOS APFS, a 2,000-memory store,
open → put → appendEvent → close, median of 40): **~6 ms with the fold, ~0.7 ms
without** — the close itself ~3.8 ms (the checkpoint's writes and fsyncs under
`synchronous = FULL`), the rest the next open re-starting a truncated log. A turn that
only reads pays nothing (it folds nothing). If that ever matters on a slower disk, the
lever is a floor — fold only when the `-wal` is past some size — at the price of a
close that is no longer always a fold; not built.

**Not verified:** `node:sqlite`. `foldWal` and `wroteOn` use only `exec`/`get`, which
the adapter maps identically, and it typechecks; nobody has run it under Node.
`Store.close()` returns early on a second call, so neither handle is closed twice —
`node:sqlite` throws on a double close where `bun:sqlite` shrugs.

## 2026-09-24 — a copy before a schema migration

A writer open that finds box 2 on an older schema now copies the database before it
changes anything (`pre-migration.ts`, called from `openOperational`):

- **One process copies and migrates.** The migration transaction is `BEGIN IMMEDIATE`;
  the version is read again under that lock, and a process that finds it current does
  neither. The test holds the lock while three child processes queue on it.
- **The copy is `VACUUM INTO` on its own connection**, taken while the migrating
  connection holds the write lock and has written nothing, so it is the last committed
  state before the migration. Database only: the migration touches nothing else in the
  store.
- **Where:** the snapshots directory the daily copies use (`<base>/snapshots`, or
  `snapshotsDir` / the host's `snapshots.dir` — the hook, the worker, the MCP server and
  the console's `openCounterpart` all pass it), named
  `<instant>-pre-migration-v<from>-to-v<to>` by the wall clock (an injected or replayed
  clock once named a copy that collided with its own earlier one). A store outside
  `<base>/store` with no directory named refuses to migrate rather than go without a copy.
- **One copy per upgrade, not per attempt.** A migration that fails AFTER its copy (a
  commit that loses its lock, a bad trigger) would otherwise take a new full copy at every
  open. So an open reuses a copy already there for the same from→to when it was taken
  today (UTC), or when neither the live file nor its `-wal` has been written since the
  copy's instant. The cost: rows an older build writes between the copy and the upgrade
  that finally lands are not in the copy.
- **If the copy fails, nothing migrates**: the transaction rolls back and the open
  throws `MIGRATION_SNAPSHOT_FAILED`, whose `remedy` says why; the store stays on the
  old version and the build that wrote it still opens it. An abandoned `.partial-…`
  is left for the daily sweep (the store deletes nothing).
- **Observers never get here** — they refuse an old store `STORE_UNINITIALIZED` first.
  So doctor asks separately: it reads the stamp, and when the store is behind it
  dry-runs the copy's preconditions (the destination passes the same checks, and a probe
  directory can be made there and removed) and grades Store open amber (the next session
  upgrades it) or red (every hook will refuse), instead of reading green or failing.
- **Box 3 is not copied.** It is declared rebuildable, is outside the backup set, and
  its vectors are recomputed for free by the static tier.
- **Rotation** keeps these apart from `keep`: one is removed only when it is at least
  14 days old (`PRE_MIGRATION_KEEP_DAYS`) and `keep` newer daily copies exist. Doctor's
  Snapshot line names the newest.

**What it costs to hold the lock.** The copy runs while this connection holds the write
lock, so every other opener waits on it. Measured in review: ~1.3 s for a 200 MB database
with a 418 MB `-wal`. Past roughly 1 GB the copy can outlast `BUSY_TIMEOUT_MS` (5 s); the
openers that lose then get "database is locked", which the hooks stand down on as
transient, and the next turn opens the upgraded store. No code change for that.

The store deletes nothing, so a copy that fails (a full disk) leaves its `.partial-…`
directory, possibly empty, for the daily sweep to remove once it is stale.

**To roll a migration back:** stop every session, move the store's
`counterparts.sqlite` (and its `-wal`/`-shm`) aside, and move `cache/` aside too — it
rebuilds, and a cache the newer build stamped would make the old MCP server refuse every
tool. Copy the pre-migration copy's `counterparts.sqlite` into the store directory and run
the build that matches its `v<from>` (the newer build would migrate it again). Rows
written since the upgrade are lost; they are not in the copy.

## 2026-09-25 — schema v7: moments, the model, a reminder date, and the person's day

docs/time.md (agreed with the owner that day) is the plan; this is what the store did
about it. `core/time.ts` is the one conversion module; the store imports it and converts
nothing by hand.

**The migration.** The first additive one since the copy seam (#214) shipped: eleven
nullable columns through `ADDED_COLUMNS`, one partial index after them
(`DDL_AFTER_COLUMNS`, because on a v6 file the column does not exist yet while `DDL`
runs). `OBSERVER_READ_FLOOR` moved to 7 with it, so an instrument (doctor, the
dashboard, `status`) meets a v6 store as `STORE_UNINITIALIZED` until the next hook — a
writer — takes the copy and migrates; doctor already grades that amber ("the next session
upgrades it"). Measured on a store seeded by the 0.3.1 checkout (b66a736): doctor amber
before, one `…-pre-migration-v6-to-v7` folder after the first SessionStart, 172 memories /
2 versions / 252 edges / 5 prospective rows and 153 distinct content hashes both sides,
doctor green after, and the 0.3.1 build refusing it `SCHEMA_AHEAD` — at open, and in an
MCP server that was already running (`schema-ahead`, "Run /mcp and Reconnect").

**Table by table.**

| table | v7 columns | why |
|---|---|---|
| `memories` | `created_at`, `updated_at`, `model`, `event_date` | the records. `updated_at` moves when the words or the state change — `revise`, `supersede`, `archive`, an owner's unarchive — and NOT on physics bookkeeping (`updatePhysics`, `reinforce`, `setBand`): decay touches every row nightly, and an `updated_at` that meant "last sleep" would say nothing. |
| `versions` | `created_at`, `model`, `event_date` | a version is written once and never updated, and `archived_at` is already the moment it stopped being current; `created_at` is when its WORDS were written (the head's `updated_at`, else `created_at`, at archive), so a version has both ends. `model` and `event_date` travel with the words, like `learned_on` / `happened_on` already did. No `updated_at`: nothing updates a version but the removal chase, which blanks it. |
| `edges` | `created_at`, `updated_at` | first linked, last re-weighted. `link` / `linkMany` became an UPSERT: `INSERT OR REPLACE` deletes the row first and would reset `created_at` at every re-weighting. |
| `prospective` | `created_at`, `updated_at` | window first recorded, last changed state; UPSERT for the same reason. |
| `feelings` (new) | `created_at`, `updated_at` NOT NULL | a new table, so no row predates its moments; see below. |
| `events` | none | `at` IS its moment, and the log is append-only. |
| `removal_record`, `removal_tombstone` | none | append-only, each with its own `at`. |
| `gate_session` | none | per-session working state, pruned by lived day; not a record anyone reads back later. |
| `meta` | none | key/value settings, not records. |
| box 3 (the cache) | none | declared rebuildable. |

**Backfill: none.** Old rows carry NULL moments. Nothing durable holds the moment a v6
row was written — `store.put` goes to the in-process ring, not the event log — and
`learned_on` is a date, not a moment; the owner ruled old dates stay as they are
(docs/time.md rule 6). NULL reads "not recorded", never a made-up time.

**`model`.** The model id that wrote the current words, screened by `isModelId` (moved
from `self/episodes.ts` to `core/types.ts` so the store can use it; `self/` re-exports
it). The relay is the chapters' (self NOTES §24): the transcript's last assistant model →
the session registry record → the MCP server's `sessionModel()` → `note`, `session_end`
entries, `chapter`, and `self_page`. A server with no bound session (a `note` before any
tool named one) records NULL, as does the sweep, the owner's console and anything the host
did not name. On `revise`, new words with no model named set it NULL (they are no longer
the last model's); a revise that leaves the body alone keeps it. Each version keeps the
model that wrote IT.

**The reminder date: a new `event_date` column, not a widened `happened_on`.**
`happened_on` is already written with PAST dates that are not reminders — `schemas/`
stamps every belief's and current-state's `statedOn` into it, and episodes pass one — so
an index over it would hand prospective every schema row stated this week as an
"arrival". A reminder is a different fact from when something happened, and a memory can
carry both ("on the 20th we agreed taxes are due Oct 15"). `event_date` holds a day, a
month, a year or a range, is refused when unreadable (`EVENT_DATE_INVALID`), travels in
versions, is cleared by `revise({ eventDate: null })`, and is blanked by the removal chase
along with the moments and the model. `datedMemories(from, to)` bounds the SQL loosely
(`event_date <= to || '~'`, which the partial index answers) and decides overlap in
`time.ts`: a month `2026-10` sorts before `2026-10-01` as text and a range's text runs
past its first day, so a `BETWEEN` would miss both. prospective's `meta.eventDate`
convention is still read by `contentDates`; nothing in `src/` writes it, and
`datedMemories` does not look at it. Nothing writes `event_date` yet either — that door
(and firing off it) is PR B.

**The person's day.** `today()`, a new row's default `learned_on`, and `store.created`
are the local date of `now()` in `zone()` — `StoreOptions.timeZone` (the host config's
`timeZone`, threaded through `Counterpart.open`) or the machine's current zone, resolved
per call. `dateOf` / `today` (the module functions) stay UTC under their old names, for
the callers that mean UTC on purpose: tools, the dashboard's `todayUtc`, reading pre-v7
rows, and the file names below. The hooks' `at` moved with it, and that date is also what
the boundary hands `advanceClock`: west of UTC, on the evening of the upgrade (or after
flying west), a session can present a local date one day BEHIND `lastActiveDate`. The
store refuses it (`CLOCK_BACKWARDS`), the cycle names it (`sleep.clock.failed`) and stays
on the lived day it already believed, and the next local date moves it on —
`test/local-day.test.ts` "the lived clock across the change". No special case was added.

**What stayed UTC, on purpose** (file names and legacy readers, not a person's day):
snapshot folder names and their retention cutoffs (`adapters/snapshots.ts`), the
pre-migration copy's "taken today" check (its folder name begins with a UTC instant),
the parked-store suffix and plan date in `start-fresh` / `uninstall`, `repair-dates`
(it repairs pre-v7 rows, whose dates were UTC), and ISO instants in log lines and file
names. Changing a folder name's calendar is a question for the owner, not a fix.

**A SQLite quirk found building the v6 fixture.** `ALTER TABLE … DROP COLUMN` fails with
"incomplete input" when the column being dropped is the LAST one and `--` comment lines
precede it in the stored `CREATE TABLE` text. The v7 columns on `memories` therefore sit
with no SQL comment among them; their explanation is a JS comment above the DDL.

### The `feelings` table, in the same v7 migration (owner-approved 2026-09-25)

One row per feeling on a memory: `whose` (`owner` | `self` today — TEXT, so a person's
entity id can join later without a migration), `core` (one of six), `emotion` (a key on
the wheel, `core/feelings-wheel.ts`, or `other` with the word in `other_word`),
`strength` 0..1 as recorded and never rewritten, `beneath_id` (another feeling on the
SAME memory it sits on top of), `carried_by` (≤280 chars: what in the moment carried
it; 1,000 since 2026-09-28, and longer is kept to that with a repair notice, never
refused — an `emotion` that carries a phrase is split into the word and `carried_by`,
`checkFeelings`' `repairs`), `model`, and the two moments. Indexed on `memory_id`, `(whose, core)`,
`(whose, emotion)`. `CREATE TABLE IF NOT EXISTS` in `DDL`, so a v6 store gains it in the
migration transaction and a fresh store has it from birth.

- **`addFeelings(memoryId, inputs, { model })`** is all-or-none. `checkFeelings` is pure
  and exported, so a door can run it BEFORE minting the memory and never leave one with
  its feelings dropped. Refused (`FEELING_INVALID`, `{ index, reason }`): unknown
  `whose` or `core`, strength out of range, an emotion the wheel files under ANOTHER
  core, a `beneath` that is off this memory or loops. An emotion simply not on the wheel
  is kept as `other`, and the result's `notices` carry the nearest keys under that core
  (edit distance) so the caller can rewrite. `beneath` may be an existing id or another
  input's index; rows are inserted first and linked second, so order does not matter.
- **`feelingsFor(id)`**, and **`feelingCounts({ by, whose?, from?, to? })`** — counts by
  `(whose, core|emotion)`, with the date range read as the person's days in `zone()`.
  The filter runs in TypeScript over the (whose-indexed) rows; fine at today's sizes, and
  the obvious place to push into SQL once there are many.
- **Removal** deletes a memory's feelings in one statement (they carry words), beside its
  edges and windows. The tombstone gained no `feelings` count — that would be a column on
  `removal_tombstone`, and nothing needs it yet.
- **Nothing reads them.** Salience, decay and recall are untouched; the `emotional`
  dimension and `meta.feeling` are exactly as before. `Counterpart#addFeelings` runs
  `carried_by` and an `other` word through `redactSecrets` first.
  *(Superseded 2026-09-26, emotion part A — see the next section.)*

### Feelings are read (2026-09-26, emotion part A)

- **`row()` carries `feeling_peak`** — `(SELECT MAX(strength) FROM feelings WHERE
  memory_id = m.id)`, one probe of the `feelings_memory` index. Not a column and not on
  `MemoryRow` (the `Row` index type would reject an optional member); it is the
  `FeelingPeak` intersection on `row()`'s return, and `rowToPhysics` reads it as
  `feelingPeak`, null or absent reading as "no feeling". Every physics read goes through
  `row()` — `read`, `physicsOf`, sleep's phases, recall's scoring, the dashboard — so a
  feeling weighs the same everywhere. `rebuildCache`'s bare `SELECT *` reads no feeling,
  and needs none: it computes no strength.
- **Suggestions** (`notices[].closest`) are now offered only for a near misspelling under
  the same core (`feelings-wheel.ts#closestKeys`), never the five nearest by raw edit
  distance — which offered "tender" bored, despair and lonely. An alias read is a notice
  with `readAs`; the `store.feelings` ring event's `other` count excludes it.
- **Three reads added**: `feelingsSince(ms)` (feelings on LIVE memories recorded at or
  after a moment — recall's mood), `feelingsOn(ids)` (one query, chunked at 500 ids, with
  each memory's `birth_day` for softening), `emotionCensus({ sinceDay })` (live memories
  with feelings, and with intensity above 0 — counts only).

### What the adversarial review of #231 changed (2026-09-25)

The review is `docs/adversarial-review-v7-2026-09-25.md`.

- **S1, the lived clock on the upgrade evening.** The review reproduced doctor going RED
  on Sleep from 6 pm to midnight west of UTC. The old build's last boundary had stamped
  UTC's tomorrow into `lastActiveDate`, and the first local date after the upgrade was
  refused with `CLOCK_BACKWARDS`. There are two fixes, and either would do it alone:
  - The v7 migration clamps `lastActiveDate` to the person's today (`localToday`, passed
    in by the constructor). This costs at most one lived day counted twice, once; decay
    does not notice a day.
  - `advanceClock` treats a date ONE calendar day behind the last as the same lived day:
    no advance, no rewrite, and no failure row, just a ring event (`store.clock.held`).
    It covers flying west as well as the upgrade. A jump back of more than a day is still
    `CLOCK_BACKWARDS`.
- **N5.** An event date is stored trimmed. Year 0000 is not a calendar date. `isZone`
  refuses bare offsets such as "+05:30", because an offset has no daylight-saving rules.
- **N4, accepted.** A long-running MCP server resolves the machine zone at each call, but
  a server that outlives a flight keeps the process's `TZ`. On bun that `TZ` is fixed at
  start, so `note` writes the old zone's day until the next Reconnect.
- **N9, accepted.** A 0.3.1 worker already mid-run during the upgrade keeps writing
  v6-shaped SQL until its watchdog ends it. Its `INSERT OR REPLACE` on edges leaves
  `created_at` NULL on the edges it touches. That is harmless and bounded.

## 2026-09-26 — schema v8: returns, the wake's display, dreams, the core's history

*Owner decisions of 2026-09-26 (dreaming + consolidation). Additive, through the same
copy-first seam as v7; an upgrade test (`test/store-v8.test.ts`) migrates a real v7 file
(this build's store with every v8 column and table taken off, stamp 7) and checks nothing
is lost and the schema equals a fresh v8's.*

- **`memories` gains six columns** through `ADDED_COLUMNS`, all with defaults that are the
  pre-v8 arithmetic exactly: `legacy` (0; the migration sets 1 on every row it finds),
  `returns` (0), `return_days` (0), `first_return_day`, `last_return_day`,
  `last_dream_day` (NULL). No SQL comment precedes the last column (v7's DROP COLUMN
  trap).
- **Six tables**: `returns` (one row per counted return, PK memory × day × source; the
  history the aggregate is recomputed from), `wake_display` (the hints lane's current and
  first-ever showing per memory, and its habituation load), `dreams` (a dream, its state,
  the ids it was shown, its journal), `dream_changes` (every change, in order, with what
  undo needs), `dream_asks` (one row per calendar date: offered / declined), and
  `core_events` (promotions with their lane, demotions with the owner's reason, dream
  nominations with the dream's).
- **The migration records what it found** in meta `physics.v8.upgrade` (from, lived day,
  rows, consolidated, identity) inside the same transaction; `sleep/upgrade.ts` measures
  the rest on the first decay pass. `OBSERVER_READ_FLOOR` rises to 8, as v7's did: on a
  v7 store doctor and the dashboard read "not initialized" until the next hook migrates.
- **Why the aggregate is recomputed, not incremented**: a dream's replays can be undone
  and a merged memory carries its originals' return rows; an incremented column would
  drift from its own history the first time either happened.
- **`reinforce` takes `{ cued }`**: a use recall surfaced on the turn's own cue is organic
  even while the memory shows in the hints lane (physics NOTES "Returns"). Every other
  caller lets the display decide.
- **`vectorOf(id)`** reads one stored embedding (box 3), for a dream's neighbours.


### After the review of #251 (2026-09-26)

- **`creditLegacyReturns`**, in the v8 migrating transaction, turns each legacy row's
  reinforced days into `returns` rows of source `legacy` (physics NOTES).
  - `recomputeReturns` sums every source into `returns`, but counts lane days and
    first/last from `awake` rows only, so legacy credit never feeds a lane.
  - `returnCounts` and `fired` leave `legacy` out: it is history, not a firing.
  - The upgrade record carries `legacyReturns` (how many memories were credited), and
    its counts are of live memories.
- **Removal redacts dream journals (Q6).** `chaseRemoved` redacts the title and entry of
  any dream that was shown the memory, changed it, or quotes it (then: its title, or a
  six-word run of its words; since 2027-01-01 `core/likeness.ts`, below).
  - The dream row, its date, state and change list stay.
  - The chase reports `operational.dreams` as neutralized when there were any.
  - The seam's exports stay pinned.


## 2026-09-27 — schema v9: what a memory is about, feelings recorded later, reflections

Working defaults from the owner's conversation of 2026-09-27 and its design review.

- **Additive, through the copy-first seam.** `memories` gains `about` and `about_by`;
  `feelings` gains `source` and `recorded_later`; one new table, `reflections`. All through
  `ADDED_COLUMNS` (and the fresh CREATE), so a fresh open and a migrated one converge.
  `OBSERVER_READ_FLOOR` rises to 9, as before.
- **The about mark is a neutral enum**, `me | us | owner | work | world` (`ABOUT_MARKS`),
  nullable, with who set it (`writer`, `reflection`, `owner`, `upgrade`). Descriptive on
  purpose, so a writer is not nudged toward "core-eligible"; it is not a topic (a
  separate axis, later). `setAbout` sets it and records `core_events` action `about`
  (reason `<mark>: <why>`). A mark travels to a successor (`supersede`, `supersedeInto`)
  unless the successor has its own, so a revision or a dream's merge does not quietly
  drop a candidate. `PutInput.about` sets one at birth (tests, the demo seeder).
- **The upgrade default: carry today's rule** (the design review; "removal is the safer
  direction"). Every `self` memory is marked `me`, every `person` memory naming the owner
  `owner`, and `self` schema rows but the page `me` — `about_by = 'upgrade'` — so the core
  candidates are the same the morning after as the night before. From then on the writer
  or a reflection marks by meaning, and a reflection may mark one `work`, taking it out.
  The migration records `physics.v9.upgrade` (`markedMe`, `markedOwner`, `candidates`,
  the feelings it sourced); doctor prints it. (The first draft marked nothing and
  counted what the old rule would have said; the review preferred no overnight change.)
- **Every existing feeling gets a source**: `dream` for the ids a dream's `feeling-now`
  change lists, `session` for the rest. `addFeelings` takes `source`, `recordedLater` and
  per-input `provenance` (a merge carries each original's own).
- **`Store.row()` computes `feeling_peak_lived`** beside `feeling_peak`: the peak without
  a reflection's later feelings, for the fast lane's door.
- **Returns gain a source, not a column.** `recomputeReturns` counts lane days from
  `awake` and `reflection` rows; `reflectReturn` reads the memory's last reflection day
  off the table; `returnCounts` reports `reflection` and leaves `legacy` out of every
  count, `memories` included.
- **`reflections`**: an optional `dream_id` (reflecting is its own act), the questions,
  what it was shown, the entry and the memory it became (`entry_id`, null on a "nothing
  much" night), what it cites, the share and its state (`none`, `offered`, `carried`,
  `told`), the page version it wrote. Ordered by `started_at` then `rowid`, because
  several can start in one millisecond.
- **Removal redacts a reflection** that was shown, cited or quotes the memory: its entry
  and share become a line saying so (an untold share is not told), and the id leaves its
  lists. The entry's MEMORY (source `reflection`) is an ordinary memory the owner can
  remove on its own; it is not redacted with it (dream INTERFACE-GAPS §7).

### Owner rulings on the review of #256 (2026-09-27)

- **An about mark's history says what it was** (D2): `setAbout` writes `core_events.reason`
  as `<mark> (was <before|unmarked>): <why>`, so doctor can count a reflection's
  re-labels, and the moves into me/us/owner, off the rows.
- **A removal redacts the reflection entry's memory** (D4), as it redacts the record:
  `redactReflections` blanks the "Reflected: …" memory's words (a line saying so, its hash
  matching), takes the removed id out of its `meta.cites`, and blanks its versions' words.
  The row stays; the removal's cache rebuild indexes the line. A later writer's revision
  of that entry (a successor) is not followed.
- **`updateReflection({ ifShareState })`** (review S5) is a claim: it lands only if the
  share is still in that state, and says whether it did.

## 2026-09-27 — trait nudges, folded into v9 (working defaults, held lightly)

- **Folded into v9, not a v10.** No published build has v9, so the `traits` table joins
  it. A fresh store and a v8 upgrade both get it from `DDL` (`CREATE TABLE IF NOT
  EXISTS`); existing memories start untagged, and the v9 upgrade record is unchanged.
- **The unreleased-version exception to "write nothing when current".** The brief
  assumed a dev store already stamped v9 would gain the table on open because the table
  is `IF NOT EXISTS` — it would not: `openOperational` returns before any DDL when the
  version is current. So a WRITER open at the current version now asks `sqlite_master`
  which of the tables `DDL` creates are missing (one read; the common case ends there)
  and, when any is, runs `DDL` in one transaction, with no copy taken (nothing that
  exists changes shape). An observer open still writes nothing; the trait readers ask
  `hasTable('traits')` and answer empty until a writer has opened (a positive answer is
  kept per handle, a negative one asked again). Verified by hand as well as in
  `test/traits.test.ts`: a demo store seeded by `dcac1c9` (v8) upgraded to v9 with the
  table and a pre-migration copy; one seeded by `f19c5f2` (v9, no table) gained it on
  its first writer open, no copy. **Pinned since the review of #264:** a test holds every
  statement in `DDL` and `DDL_AFTER_COLUMNS` to `CREATE … IF NOT EXISTS` and nothing else
  (and runs them all twice over one database), and holds `CREATED_TABLES` equal to the
  tables `DDL` actually creates, so a future non-idempotent statement fails the suite
  instead of every current-version writer open, and the pattern cannot miss a table.
- **Confidentiality in the reads, one rule:** numbers stay (axis, pole, strength — the
  way the dashboard shows a confidential memory's physics), words go (`carried_by` empty,
  `withheld: true`) unless `includeConfidential`. It reads the memory's column as it
  stands, so a merge that inherits the marker withholds the nudges it carried.
- **A merge carries each nudge's source, model and moment** (`addTraits`'s per-input
  `provenance`): a nudge is a moment's, recorded once, so a merge does not make it new.
  Feelings restamp `created_at` on a merge; traits do not, so "recorded this week" stays
  true. `traitsAll()` reads live memories only by default, so the superseded originals'
  copies do not count the moment twice.
- **No profile here.** `traitCensus` is counts only (the fired row); the balance per axis
  is the dashboard's arithmetic, weighted by firmness there.

## 2026-09-29 — schema v10: contradiction pairs and their trail (working defaults, held lightly)

- **Two tables, additive, through the copy-first seam.** `contradictions`: one row per
  pair of memories that disagree — `a` the older (birth day, then moment, then insertion
  order), `b` the newer, `state` (`unsettled`, `settled`, `withdrawn`), `how` (`changed`,
  `corrected`, `open`), `holds` / `over` for the first two, `via` when another pair's
  settle closed it, who first recorded it (`source`: `dream`, `write`, `settle`), the
  flagging dream, `flagged_day`, `raised_day` (the once-only awake line's latch) and
  `settled_day`. Ids and numbers only. `contradiction_settles`: the TRAIL — every settle
  and undo, the actor (`session`, `dream`, `reflection`, `page-writer`, `owner`) and its
  id, the kind, `why` (a short line — content), the ids, lived day and moment, `undone`,
  and in `detail` what undoing it needs (the cut's from/to day, the archived id, the
  flags it closed).
- **The upgrade carries every open dream flag** (`carryDreamFlags`): a
  `dream_changes` contradiction whose change and dream are not undone becomes one
  unsettled pair (the same two memories flagged twice are one pair; the pair's id is
  derived from the flag, so a re-run inserts nothing), the meta latch
  `dream.raised.<dream>.<seq>` becomes `raised_day`, and `mind.seen.<dream>.<seq>` is
  copied to `mind.seen.<pair>`. It records `contradictions.v10.upgrade` (flags, pairs,
  raised, standing); doctor prints it. `OBSERVER_READ_FLOOR` rises to 10, as before: an
  instrument says "not initialized" on a v9 store until the next hook migrates it.
- **Writes**: `flagContradiction` (idempotent on its two memories — a standing pair,
  settled or not, is returned as it is), `markContradictionRaised`,
  `withdrawContradiction` (only an unsettled pair), `settleContradiction` and
  `undoContradictionSettle`, each one transaction: the pair, the trail row, and what the
  settle does to the memory it is over — a physics patch the caller computed through
  `physics/` (`updatePhysics`) or an `archive(id, "corrected")` — last, so a refusal
  stages nothing on the memory. The undo puts the day back only when the cut still
  stands, and unarchives through `restoreSuperseded(id, "corrected")`.
- **A corrected memory is archived, not superseded**: no forwarding address, no version
  row (so the 90-day version prune never touches its words), readable by its own id.
  Sleep's prune skips archived rows and itself only archives. `resolve` is unchanged.
- **Removal** deletes a removed memory's pairs and their trail (a `why` is words about
  the two), and blanks `via` on pairs they had closed.

### After the review of #284 (2026-09-29, before any store migrated)

- **`memories.fade`** (REAL NOT NULL DEFAULT 1) joins v10 through `ADDED_COLUMNS`: the
  strength multiplier a `changed` settle sets (physics §5.12). `settleContradiction` writes
  it through `updatePhysics({ fade })`; `undoContradictionSettle` writes the fade with the
  factor divided out. The trail's detail records `{ id, factor }` — not a day.
- **Undo puts a pair back where it came from**: `unsettled` when it was a flag (`source`
  `dream` or `pressure`, or a dream id), `withdrawn` otherwise (`undoContradictionSettle`
  takes `state`).
- **Removal unwinds before it deletes** (S6; **revised 2026-12-23**, below: only for a fold's or a
  merge's pair now): for each standing settle on a removed
  memory's pairs, the survivor's fade is divided back and a corrected survivor is
  unarchived (and re-indexed after the commit); flags closed through the pair are
  unsettled again. Then the pairs and their trail go.
- **The carry** counts a pair raised when any of its duplicate flags was raised (M6).
- **`source = pressure`**: an authored `updates` at a core memory records its pair
  unsettled, latched as raised, while pressure builds (revision.ts, M9).

## 2026-09-30 — schema v11: the feelings wheel v2 (working defaults, held lightly)

The owner's emotion walk (2026-09-30; notes and research in `~/counterparts-notes/`)
replaced the poster's six cores with seven built from use: **happy · warm · calm ·
curious · sad · uneasy · angry**. The vocabulary is `core/feelings-wheel.ts`; what the
store does with it:

- **Three columns on `feelings`, additive, through the copy-first seam**: `valence` (REAL,
  the writer's own reading of how pleasant it was) and `core_v10` / `emotion_v10` (what
  the first wheel stored on a row the upgrade re-filed). **Valence is not backfilled**:
  NULL means "the word's default", read when needed (`feelingValence`: the writer's,
  else the word's — an `other` whose own word is on the wheel now reads as that word —
  else the core's). So a default can be tuned without rewriting a row, and the column
  only ever holds what a writer actually said. `OBSERVER_READ_FLOOR` rises to 11.
- **The upgrade re-files every feeling** (`refileFeelingsV11`, the rule in
  `feelings-wheel.ts#remapV10Feeling`): fear → uneasy, anger and disgust → angry (the
  brief's rule for disgust; the page put disappointed under sad and avoidance under
  uneasy, which is where those WORDS live now), sad → sad except the guilt group
  (guilty, remorseful, ashamed) → uneasy, and happy, surprise and every `other` by the
  word — its home core, unless the word can be written under the old core as it stands
  (bittersweet under happy stays happy); off the wheel, happy stays happy and surprise
  goes to curious. The emotion changes only where the first wheel's key is not a key
  now: a qualified key (`fear.insecure` → `insecure`) and a core named alone (`fear` →
  `afraid`, `surprise` → `surprised`, `disgust` → `disgusted`, `anger` → `angry`). An
  `other` keeps `other` and the writer's word. It runs once — the version latch, and its
  own record (`feelings.v11.upgrade`: what it read, what it moved, from where to where),
  which doctor prints. The way back is the copy taken before migrating, or
  `restoreFeelingsV10` (not wired to a command) for the rows alone.
- **The writer's core wins.** ACCEPT AND REPAIR's core move (2026-09-28: a wheel word
  under another core was stored under its own and the move reported) is gone: the core
  the writer named is stored, with the word and the word's numbers. A blend is no
  longer pulled to a primary core either. With every word under one core, no key is
  qualified any more; `lookupWord` still reads a first-wheel `<core>.<word>` key as its
  word. `core` may be left out when the word is on the wheel (its home), and `strength`
  may be left out (the word's default intensity) — both new; a writer's strength is
  still never rewritten.
- **A first-wheel core name at the door** (`fear`, `anger`, `surprise`, `disgust` — a
  session or a dream in flight when the build changes) reads as the upgrade files it,
  and is reported as a `core` repair.
- **Words placed by this build, not the page** (the page drew the middle ring and a few
  outer words): the first wheel's words the page left out went by their old branch
  (fear's into uneasy, anger's into angry) or by meaning — the self-worth words
  (inadequate, inferior, incompetent, worthless, insignificant, submissive) under their
  own group `insecure` (the owner's coordinator, after reading all 180: fear's old
  middle word is a middle word again), rejected and alienated under sad › lonely,
  unsettled keeping disoriented and uncertain; humiliated, ridiculed, disrespected and
  vulnerable under caught out; avoidance and hesitant under wary; startled, shocked,
  dismayed, terrified under afraid; bored, apathetic, indifferent under disappointed;
  abandoned, ignored, victimized under lonely; despair, depressed, empty, powerless under
  grieving; mad, furious, enraged, aggressive, provoked, hostile, threatened under
  frustrated; devastated, jealous, violated under hurt; distant and withdrawn under
  critical; hateful, loathing, awful and the rest of disgust's under disgusted;
  powerful, important, provocative under proud; open under hopeful; intimate and
  accepted under close; loving under fond; respected under trusted; sensitive under
  moved; fulfilled under content; inquisitive under interested; astonished under amazed.
  The page's sad group "hurt" is keyed `wounded` (stung): one word, one key, and `hurt`
  stays angry's (its old home and its live count), both groups blends of the two.
  `seen` sits under caught out as the page has it (its one live use); the brief also
  lists "seen-as-recognition" — open for the owner.

### After the review of #301 (2026-09-30, before any store migrated)

- **The writer's core wins for the numbers too** (M3; the page: "the word's defaults
  apply only when no core is given"). Under a core the word does not sit under (its home
  or a blend's second), a feeling's default VALENCE is the stored core's; its intensity
  still comes from the word (`feelingNumbers`). `furious` under happy reads +0.7.
- **The migration's `other` rows follow the old core where it maps one to one** (M3):
  sad → sad (the guilt group → uneasy, as for a wheel word), fear → uneasy, anger and
  disgust → angry. Only happy and surprise, which split, go by the word. So sad /
  "moved" and sad / "sheepish" stay sad.
- **A strength left out is capped** (m2): `defaultStrength` = the word's intensity, at
  most `DEFAULT_STRENGTH_CAP = 0.55`, below the fast lane's 0.6, so a feeling nobody
  weighed never makes a memory "strongly felt". The dream's feeling-now and the
  reflection's feelings default a missing strength the same way (they read it as 0
  before).
- **A stray first-wheel core is swept at a writer's open** (m3, `refileStrayV10Cores`):
  one read in the steady state; a row still under fear, anger, surprise or disgust is
  re-filed by the upgrade's rule and keeps its old pair. Never a reason to refuse an
  open.
- **The way back is partial, and says so** (`restoreFeelingsV10`): the stamp stays 11,
  so this build's sweep re-files restored rows at the next open, and a memory a dream
  merged after the upgrade carries copies with no `core_v10`.
- **`lookupWord` reads a qualified key only behind a real core's name** (`fear.inferior`,
  not "e.g.hopeful").
- **Counts by emotion split for a word that joined the wheel** (left as is): a word
  recorded as `other` before v11 ("sorry", "steadied") counts under `other`, the same word
  written since under its own key. `feelingCounts({ by: "emotion" })` shows both.

## 2026-10-01 — the binding under Node, run for the first time

- **`node:sqlite` was run, not only written for.** Under Node 22.20 and 24.9 (macOS) and
  22.23 and 24.21 (Linux, Debian arm64) a store is created, reopened at its schema,
  written through the MCP server's `note` and read back by `recall` with the local
  embedder in-line, and a worker spawned by the Stop hook reaches a boundary and takes a
  snapshot
  (`test/node-smoke.ts`, `bun run test:node`, and a throwaway-prefix `npm install -g`).
  The seam in `db.ts` (booleans and `undefined` normalized, the unaligned-`Buffer` copy
  in `cache.ts`, no double close) was already right. **One thing was not, and the review
  of #312 found it:** under `module.registerHooks`, `createRequire(…)("node:sqlite")`
  returns NULL on Node 22.15–22.17, 23.5–23.11 and 24.0–24.3, so every open failed
  there. `db.ts` now takes it from `process.getBuiltinModule` first (which skips the
  hooks) and refuses a null by name; the smoke test is 6/6 on 22.15, 23.5, 24.0, 24.9
  and 22.20. `node-hooks.mjs` checks the binding at start and says which Node cannot
  load it, rather than letting a hook stand down with "memory is OFF".
- **The floor is 22.15, and it is the loader's, not the store's.** `node:sqlite` is
  unflagged from 22.13 / 23.4; the package needs `module.registerHooks` (22.15 / 23.5) to
  run its TypeScript from inside `node_modules`, where Node's own type stripping refuses
  to work. `SQLITE_UNAVAILABLE` names 22.15.
- **Open: the store's own unit tests still run under Bun only.** They import `bun:test`;
  porting them was not cheap, so the Node smoke test covers the binding end to end
  instead.

## 2026-10-02 — lane B: an `awake` feeling source, and a merge keeps a feeling's moment

- **`awake`** joins `FEELING_SOURCES` (no schema change; the column is TEXT): a later
  feeling recorded in an ordinary session (`dream/reflect.ts#feelAgain`). It is a later
  feeling like a reflection's — `recorded_later` set — and `LATER_FEELING_SOURCES` names
  both: `row()`'s `feeling_peak_lived` leaves both out, and `sleep/consolidate.ts`'s
  recognition lane reads both only through the reflected-feeling door. Height and decay
  read every feeling, as before.
- **`addFeelings`' `provenance` carries `createdAt`** (the dream's merge passes each
  original's): a feeling is a moment's, as a trait nudge's is, so a merge no longer dates
  what it carries to the merge night. `updated_at` is the write's. Rows merged before keep
  the date they were given.

## 2026-10-03 — v12: the writer's three fields, and subject links (Release A of deliberate recall)

- **Three columns, not one, and none of them reused.** `happened_on` is the lived day of a
  write-up (`livedOn()` reads it for second-hand rows) and `event_date` is a future date to
  be reminded on; a write-up of yesterday that mentions something from August needs both,
  and a reminder needs its own. So `occurred_on` is new, with `event_date`'s shapes (day,
  month, range, year). `said_by` and `status` are new names because `source` (which
  channel wrote the row) and `kind` (physics kind) are taken. All NULL on every row the
  upgrade found: nothing can fill them without a model, and the store is keyless.
- **Versions mirror them**, as they mirror `event_date`: they describe the words, and a
  revise that changes the words keeps the old three with the old words.
- **`OBSERVER_READ_FLOOR` stays 11.** Each earlier raise answered yes to "does an
  instrument reading the older file get a wrong answer?". v12 re-files nothing; rows are
  read `m.*`, so a v11 row simply lacks the three; and the one reader of the new fields
  (doctor's `Write fields`) asks `hasColumn` first and is silent until the upgrade. Keeping
  the floor keeps doctor and the dashboard reading a v11 store between an install and the
  first writer. The row types carry the fields as `string | null`; on a v11 file they read
  undefined, so every reader takes them `?? null`.
- **Links are written by the store, found by `schemas/`.** The store cannot import the
  alias index, and the alternative — linking in `Counterpart#creditNamedIn` — misses the
  doors that call `put` directly (a dream's gist and merge, a reflection's entry). So the
  composition root installs a finder (`findSubjectsWith`) and `insertOne` / `revise` link
  in the write's own transaction. Fail-open, with a `store.subjects.failed` event.
- **The backfill runs after the open, not in the migration**, because the migrating
  transaction has no alias index. `Counterpart`'s constructor runs it once per store
  (writer-only, latched by `subjects.v12.backfill` in meta, read first), through
  `AliasIndex#scanner` — the same hits as `matchesIn` without trying every term on every
  text (a test holds the two equal). Cost on the live-sized store is one read of the
  memories' words and a token lookup per word.
- **The upgrade records its moment** (`recall.v12.upgrade`): doctor counts the share of
  each field among memories written after it.

## 2026-10-03 — `recallRows`, one read for facts mode

- Facts mode ranks in memory over every live row's columns (type, kind, title, dates, the
  writer's three fields, provenance, confidential, and `meta` for schemas and episodes only),
  read in one query rather than a `row()` per candidate. Never a body. A v11 file reads the
  three fields as null.

## 2026-10-09 — a repeating reminder date, in meta (no schema bump)

- **`meta.recurring` (`RECURRING_META`), not a column.** The owner wanted recurring dates
  without a store-format change: a new version means a migration 0.3.12 cannot read back,
  and format changes are batched so migrations stay rare. The word sits beside
  `meta.remind`, its nearest sibling, and the anchor stays on `event_date` as stated. A
  build that never heard of it reads the anchor as a one-off date that has passed.
- **`recurringMemories()`** is the read `datedMemories` cannot be: a birthday stated as
  `1990-05-14` never overlaps this year's span. Live rows (archived with
  `{ archived: true }`) with a DAY `event_date` and `meta LIKE '%"recurring":"%'`, the
  parsed meta deciding — the same loose-match-then-confirm `planCandidates` uses for
  `unresolved`. The partial `event_date` index bounds the scan to dated rows.
  `datedMemories` is unchanged.

## 2026-10-09 — `eventLog`'s ascending default: every caller checked

The default stays `asc` (a story reads in the order it happened). The 2026-09-28 audit's
item 1 was mostly closed by #272; this pass read the rest of the callers that leave `order`
unset. Two wanted the newest rows and now ask for them, with `order: "desc"`:
`reconsolidation.ts#heldPairs`' settle read (past `HELD_READ_ROWS` the newest hold read as
never settled) and the dashboard's page history (`views/mind.ts#pageHistory`: the newest
versions lost their dates past `LOG_LIMIT`; its day strip's `sleep.cycle` read too). Under
their limits both return the rows they did, and keep the same row per key (`test/
event-reads-newest.test.ts`). Left ascending, on purpose: doctor's `newestRows` ladder
(exact or `unknown`), `snapshots.ts`' failed-copy count (a full read is treated as
saturated), `fired.ts`' two-read join, the counting reads with ceilings far past any store
(`sleep/cycle.ts`' symmetry, the dashboard's `status.ts`, the CLI's merge list, tools), and
doctor's `keyHistory`, which asks "ever embedded", where neither end of a capped read is
the whole answer.

## 2026-10-10 — v13: the mechanisms review's one schema bump (Group 1a)

ADDITIVE ONLY (synthesis §3; f8's guard): every column nullable or defaulted, one new table,
indexes, four triggers; nothing dropped, nothing rewritten but the backfill of a new column.
Groups 2–4 are pre-provisioned so none of them bumps again.

| Change | For |
|---|---|
| `memories.next_change_day` + index `memories_next_change (archived, next_change_day)` | Group 1's turn-down (13 C2) |
| triggers `memories_next_change_inputs`, `feelings_next_change_{insert,update,delete}` | clear it when an input of the curve changes |
| `feelings.recorded_day`, backfilled (`backfillRecordedDays`) | 02 C5: softening from when it was felt |
| `memories.dream_shown_day` + index `(archived, dream_shown_day, birth_day)` | Group 3 (13 C6 / 09 C3); nothing writes it yet |
| `returns.session` | Group 3 (08: recurrence counts sessions); nothing writes it yet |
| `derivations(child, parent, how, day)` + index on `parent` | Group 3 (11/12); nothing writes it yet |
| `edges.source`, `edges.reinforced NOT NULL DEFAULT 0` | Group 4 (06); nothing writes them yet |
| indexes `memories(archived, birth_day)`, `feelings(created_at)`, `edges(last_day)`, `edges(weight)`, `edges(dst)` | 13 C3/C4, 06 |

- **The copy first**, as every bump since v7 (`copyBeforeMigrating`): `<instant>-pre-migration-
  v12-to-v13`. The migrating transaction then runs the DDL, `ADDED_COLUMNS`, the
  `DDL_AFTER_COLUMNS` indexes and triggers, the backfill, and records `physics.v13.upgrade`
  (from, day, at, feelings, mapped).
- **The backfill:** a feeling written in a session (`source` session or NULL) gets its
  memory's birth day — what softening read until now, so nothing moves; a feeling recorded
  later (dream, reflection, awake) gets the lived day of the last logged event at or before its
  `created_at`, never before its memory's birth; with none, the birth day.
- **No row is re-scored** (b2+f8, 2026-10-10, "judge by new users, no one-off fixes"): neither the
  migration nor the first turn-down writes a salience dimension or a claim — a defaulted claim
  (`meta.claimedDefault`) stays at 0.25, and new encoding defaults apply only to rows written
  after the upgrade. The old store meets the new curve as it stands (`test/strength.test.ts`).
- **`next_change_day` starts NULL on every row**, so the first turn-down after the upgrade
  reads every live row once — the night the new curve is first read.
- **The observer floor stays at 11** (v12's reasoning): a v12 row read `m.*` has no new
  columns an instrument needs, and a v12 feeling with no `recorded_day` softens from its
  memory's birth (`feltDay`), as every build before did.
- **The way back.** A build that knows only v12 refuses a v13 file `SCHEMA_AHEAD` — measured
  2026-10-10 with master `3a3f655d` and again with `dc960651` (#366 merged — what 0.3.16 is cut from): writer and observer both
  refused `{"expected":12,"found":"13"}`, as 0.3.7 refused v10. Going back means restoring the
  pre-migration copy: with every process on the store closed, copy
  `<snapshots>/<instant>-pre-migration-v12-to-v13/counterparts.sqlite` over
  `<store>/counterparts.sqlite` and remove its `-wal` / `-shm`; the older build then opens it
  at v12 (measured the same day). Anything written after the upgrade is lost with it, as with
  every earlier bump. `test/strength.test.ts` holds both the migration and the restore.
- **Fresh and migrated converge** (`table_info` equal for every table touched).
- New store methods: `turnDownDue`, `setNextChangeDays`, `clearNextChangeDays`, `bornOn`,
  `dropRanking`, `belowReachCount`; `search` / `nearestTo` take `minStrength` (the ambient
  prefilter, a join on box 3's `ranking`). `Store.row()` reads `today_date` (the store's
  `lastActiveDate`) beside the row, for the dated hold (`datedHold`). `RECURRING_META` now
  lives in `operational.ts` (re-exported unchanged).

## 2026-10-10 — box 3 keeps each memory's neighbours (cache v6, Lane 0)

- **The scale review's C1** (`13-scale.md`): the dream's `begin` called `nearestTo` once per
  queued memory, and each call re-read and re-ranked the whole `embeddings` table. Measured
  on the review's clone: 37 s at 10x. Box 3 now has a `neighbours` table (`memory_id, rank,
  neighbour_id, cosine`), filled by `indexOne` when a memory's vector is written (its
  `NEIGHBOURS_KEPT` = 48 nearest, all older than it at that moment) and read by
  `neighbourReader()`. A memory with no list (written before v6, or embedded by backfill)
  is ranked by the reader against one read of the table and written back.
- **Derived from `embeddings` alone.** It goes when they go: `deindexDoc` (archive,
  supersede, the dead-index prune) takes a memory off its own list and every list it is on,
  `reconcileEmbedder`'s drop empties it, `resetCache` drops it. No canonical change.
- **Going back across the v6 cache bump:** 0.3.16 refuses a v6 cache; remedy likely delete
  `cache/cache.sqlite*` and rebuild (untested — the release that ships this must test it).
- **One more scan per write** (~1 ms now, ~12 ms at 10x). The gate's novelty read
  (`bridge.ts`) already ranks the nearest, but it runs before the memory has an id;
  sharing it can come with interference's slot check, which wants the same table.

## 2026-10-10 — a statement cache per connection (Lane 0, scale review C5)

`openDb` kept no statements: every `get`/`all`/`run` prepared its SQL again, and in the
review's 10x sleep profile `prepare` was half the cycle. Statements are now kept per
connection by their text (bounded at 512, emptied when full — some SQL is built per call).
Checked on both drivers before relying on it: a statement stopped after its first row is
reset by the driver, so it holds no lock against another connection (bun 1.3, Node 22), and
SQLite re-prepares a kept statement when a cache reset drops and re-creates its table
(`test/lane0-statements.test.ts`). Measured on the review's 10x clone: a new lived day's
`runCycle` 3.7 s → 1.05 s, a same-day one 568 → 353 ms.

Review of #368: what SQLite re-prepares, the drivers do not re-read. A kept statement's
column NAMES are fixed at its first prepare: after `ALTER TABLE … ADD COLUMN` on the same
connection a kept `SELECT *` gave the old columns on bun 1.3 (and, after a table rebuild,
values under the wrong names), and its `all` threw "Cannot get name of column" on Node 22.
So an `ALTER TABLE` or `DROP TABLE` run on the connection (`exec` or `run`) empties its
cache. Another connection's change is not seen; the version checks refuse a newer build's
store before anything reads it.

## 2026-10-11 — a rollback's hold (no schema bump)

`counterparts rollback` (`adapters/cli/rollback.ts`) puts a store back from its
pre-migration copy and leaves `sessions/rollback/hold.json`. While it is there and the
database is absent or behind `SCHEMA_VERSION`, the constructor refuses every open —
observer included — with `STORE_ROLLED_BACK`, second after the pre-rows check and before
any directory or database is touched. The observer is refused too because an observer open
builds this build's cache (`openCache` initializes a missing one whatever the stance), and
the older build then refuses every memory tool on "cache ahead" (measured in the 10-10
rehearsal). `releaseRollbackHold` lifts it for one open and makes that open's migration
take a NEW copy (`freshMigrationCopy` → `snapshotBeforeMigration({ reuse: false })`), so a
second rollback on the same UTC day cannot restore the first one's copy.

Learned writing its tests: a database file renamed while this process still has a handle on
it — and `openDb`'s handles outlived `close()` then, because the statement cache never
finalized (fixed 2026-10-11, the next note) —
answers `SQLITE_IOERR_VNODE` to a NEW connection on the file at its new path, in the same
process. A file copied into place (a new inode) is unaffected. The console's rollback opens
the upgraded database only before moving it, so it never meets this; the tests read moved
files from a child process.

## 2026-10-11 — `close()` really closes (after #434)

Under bun, `Db.close()` did not close. bun:sqlite's `close()` only closes a connection
with no statement left alive, and the statement cache was cleared without finalizing, so
every connection stayed open until the garbage collector reached its statements (or the
process exited). Found by #434's builder chasing an ubuntu CI flake; measured again here
(bun 1.3.10, macOS): after such a close another connection's `PRAGMA journal_mode = DELETE`
fails "database is locked", and a statement kept from before the close still runs.
node:sqlite was never affected: its `close()` finalizes the connection's statements itself
(its statements have no `finalize`).

Now every statement dropped from the cache (at the cap, or on a table change) is finalized
at once, `close()` finalizes the rest before closing, a second `close()` does nothing, and
anything run afterwards throws `DB_CLOSED`. A `Statement` from `prepare` holds its SQL and
looks the driver statement up on each call, so a caller that kept one is not broken when
its cache entry is dropped, and after an `ALTER TABLE` it gets the new columns.
`test/db-close.test.ts`.

What changed with it, measured:

- **The last connection's close is SQLite's checkpoint-and-cleanup again.** A reader that
  is the last to close a file folds whatever log is left: no row changes, the database
  file's bytes can (4 KB → 8 KB with a 12 KB log in the probe). That includes an observer:
  "an instrument leaves the log for the next writer" was true under bun only because no
  close happened. The byte-identity suites still pass because a writer folds its own log on
  close (`foldWal`), so an instrument usually finds the `-wal` empty; two tests that built a
  fat log with a closed writer now keep it open or rebuild it (`cli.test.ts` migrate-cache,
  `uninstall.test.ts` finding #26), and one more snapshot bars the `-shm`
  (`dashboard-mechanisms.test.ts`), which SQLite rewrites at the last close.
- **The sidecars at the last close** are the build's choice: bun on macOS keeps the `-wal`
  (emptied) and the `-shm`; bun on Linux and node:sqlite delete both, and the next open
  makes an empty `-wal` again, with that open's mtime. Two things read that file and now
  look past an empty one: `pre-migration.ts#reusableCopy`, which asked "has the live store
  been written since this copy?" by the `-wal`'s mtime too, and on Linux never reused an
  older copy once every open made a fresh `-wal`; and the suites that hash a store and
  mean "nothing wrote", which skip it through `paths.ts#holdsNoData` (a `-wal` with pages
  is still hashed). Measured in an `oven/bun:1.3.10` container, CI's bun.
- **`foldWal` stays.** A hook usually closes while the MCP server, the worker or the
  dashboard has the file open, so its close is not the last and SQLite folds nothing.
- **A hook turn costs the same.** open → put → appendEvent → close on a 2,000-memory
  store, median of 40, two runs each: 3.2 / 2.9 ms now, 2.6 / 3.4 ms before.
- **The rollback note above** (a renamed file answering `SQLITE_IOERR_VNODE` because
  `openDb`'s handles outlived `close()`) was this; its tests still read moved files from a
  child process, which is not wrong.
- **The cross-process edge #434 named is not closed.** SQLite deletes the `-wal`/`-shm` at
  the last close BY PATH. A process that keeps the old store open through a `start-fresh`
  (past its session check or `--nothing-is-open`) and closes it after the blank store
  exists would delete the blank store's sidecars on Linux. Before this, under bun, that
  close happened when the collector ran, or never in a short-lived process; now it happens
  at `close()`; under node it always did. A process that closed before the rename is no
  longer a late closer at all. macOS's SQLite keeps the files and is not exposed. Not built
  further.

## 2026-10-15 — `appendBody`: an append is not a revision

- The journal's appends went through `revise`, which keeps the prior body as a version
  row. Every one of the 326 such rows on the owner's store was an exact prefix of its
  episode's current body (1.98 MB), so a version held nothing the row did not. `appendBody`
  writes the grown body and keeps no version; it refuses (`APPEND_NOT_PREFIX`) any body
  that does not begin with the stored one whole, or adds nothing, so the guarantee holds by
  construction rather than by a flag on `revise`. CONTRACT §5 G5 names the deviation.
- It does not advance `revision` (the version sequence), recomputes `confidential` from
  meta as `revise` does, records the last writer's model (NULL when none is named) and
  relinks subjects for a memory row (the journal's rows are episodes, so in practice none).
- `isChapterSummary` / `chapterSummaryKind` / `CHAPTER_SUMMARY_META` live in
  `operational.ts` because `reachExempt` reads them: a chapter's summary is not exempt
  from reach, a frozen full copy still is. No schema change.

## 2026-10-21 — the confidential column goes inert

- Confidential memories were removed (Mike's call). Every write stores `confidential = 0`
  (insert, `revise`, `appendBody`), so a revised old row loses its 1 too; the SQL filters
  in `workCandidates`, `planCandidates`, `memoryCountsByScopeSince` and
  `memoryTitlesByScopeSince` are gone, and `traitReads` no longer blanks `carried_by`.
  No schema or cache version moved: the column stays; dropping it in the next batched
  store-format change is planned, lightly held. The first writable open by this build counts live rows still holding 1 and
  writes `confidential.retired` (`{count, ids ≤ 50, at, day}`) once, keyed on the row's
  absence like the claims era; doctor reads it. The removal scrub's `confidential = 0`
  stays while the column does. `confidentialByMeta` stays exported only because the
  export and the dashboard still read it; it goes when they stop.

## 2026-10-21 — the confidential read shapes are gone

- `StoredMemory.confidential`, `MemoryRow.confidential`, `copiesOf`'s `confidential`,
  `TraitRead.confidential` / `withheld`, the `includeConfidential` and `{confidential}`
  options and `confidentialByMeta` are deleted, and no read selects the column any
  more (`copiesOf`, `recallRows`, the trait reads). What still names it is left for the
  next store-format change: the DDL, the `confidential = 0` in the insert, `revise` and
  `appendBody`, the removal scrub, and the one-time `confidential.retired` count.

## 2026-10-21 — v14: wave 2's one schema bump (tags, subjects, beliefs, projects)

One bump for the whole of wave 2 (Mike, 10-09: no lone schema bump), so lanes B–G build on
what is here without another. Design: `counterparts-notes/2026-10-21-beliefs-design.md`.
Everything new is pre-provisioned: nothing writes the tables yet, and nothing reads them but
their own store methods (`wave2.ts`, delegates on `Store`).

| Change | For |
|---|---|
| `memory_tags(memory_id, tag, via, created_at)` PK (memory_id, tag), index (tag, memory_id) | lane B: tags, mirroring `memory_subjects`; no weight |
| `tag_merges(alias, tag, via, created_at)` PK alias | lane B: a synonym merge, recorded so it can be undone |
| `memories.subject_kind` (person, project, place, topic, self) + partial index | lane B: a card's kind of subject — NOT `kind`, which is physics |
| `memories.birth_route`, `memories.confidence` + partial index on `birth_route` | lane C: a belief's birth; confidence is provisioned, unwritten |
| `belief_support(belief_id, memory_id, stance, route, day, weight, created_at)` PK (belief_id, memory_id) | lane C: support and contrary, each memory counted once |
| `folder_projects(folder, project_id, via, created_at)` PK folder | lane G: a folder's project (a card) |
| `recall_turns(session_id, turn, at, day, candidates, shown)` PK (session_id, turn) + index on day | lane 1's pool test: shown against candidates per turn |
| `memories.birth_salience`, written by every insert | lane 1's third gap: the salience a row was born with |
| `memories.confidential` DROPPED | inert since #564/#565 |

- **Support has its own table, not `derivations`.** The rule it serves is "each memory
  counted once per belief, contrary ones too", which wants a stance and a weight and a key
  of (belief, memory); `derivations` has neither column and keeps `how` in its key, so
  "counted once" would be a convention instead of a constraint. `derivations` stays
  provenance. WHERE support came from (a new day, session, folder — design §4's spread) is
  the counted memory's own row, read by a join (`supportOf`: `birth_day`, `origin_session`,
  `origin_scope`); measured on the 10-20 corpus copy, `origin_session` is set on every live
  memory and `origin_scope` on all but the 150 chapter episodes. No copy on the support row.
- **Concept edges are derived, not kept**, for now: `tagNeighbours` is a self-join on
  `memory_tags`'s `(tag, memory_id)` index. A kept `tag_edges` table would hold words and
  counts drawn from memories, which the owner's removal and an undone merge would each have
  to correct; derived, both are true by construction. Measured 2026-10-21 on a synthetic
  10,000 memories × 5 skewed tags (49k rows): one common tag's neighbours 8 ms, three
  middling tags 1.6 ms, every pair seen 3+ times (the cloud) 60 ms. If priming per turn
  outgrows that, a derived table can come later.
- **Promotion needs no column.** A subject is a card, and a card's aliases are already the
  tags it was promoted from (a name is a tag already promoted); lane B registers the tag as
  an alias when it promotes.
- **The subject kinds the upgrade gives** are the ones that are not a judgement: an entity
  card (`meta.role` entity) of kind `person` is a person, of kind `place` a place, and the
  identity core (kind `self` — the card install names after the OWNER) a person. Kind
  `entity` cards stay NULL for lane B's night. The corpus copy: 10 people, 1 place. The same
  rule (`deterministicSubjectKind`) runs at every insert (review of #569), so a card born
  after v14 — the identity core install makes, a person the night births — is marked as an
  upgraded one was; a `subjectKind` given wins. A word not in `SUBJECT_KINDS` or
  `BIRTH_ROUTES` is refused by name at insert as it is by `setSubjectKind` /
  `setBeliefFields`, and a successor (a revision, a merge) carries `subject_kind` as it
  carries the writer's fields (`carryWriteFacts`). Not `birth_route` or `confidence`
  (re-review of #569): a challenge's successor exists because the old belief lost, so lane C
  decides those for it. Known gap, lane B's: re-kinding a card later (`updatePhysics` kind,
  person → entity) leaves its `subject_kind` as it was; nothing re-derives it.
- **The self subject is made lazily** (`ensureSelfSubject`), not by the migration: the
  migration has nothing to name it after, and a row it made would appear in every card list
  before any lane reads it. It is an entity card with no name (the alias index links
  nothing to it) and `subject_kind = 'self'`. Its `kind` is `fact` for now: `self` would
  make it a second identity core (read as the owner's names); `fact` is outside the core's
  kinds, so a belief minted on it (which inherits the card's kind) is refused by the core
  lanes whatever its `about` says, until a later lane decides otherwise. Recall leaves the
  card out (`role: entity`) but not a belief row: that gate is lane C's. `fact` also brings
  κ 1.0 and a fact's short floors, and a belief's support does not count as attached for the
  fade (`schemas#fadeVerdict`), so the card is born PROTECTED, and `ensureSelfSubject` finds
  an archived one and revives it rather than minting a second (review of #569). The door
  lane C calls is `Schemas#ensureSelfSubject`: it calls the store's and registers the card in
  what `schemas/` loaded at its open, so `addBelief` finds it.
- **`birth_salience` is `sal()` of the written dimensions and claim**, at the insert; the
  dimensions can be rewritten later (`updatePhysics`), the column is not. NULL on every row
  written before v14: it cannot be known.
- **The drop, the first non-additive step since v6.** SQLite 3.39.5 (bun 1.3.10) and 3.51.3
  (Node 22.23, the binary `test:node` must run under — the `node` on PATH is 20) both have
  `DROP COLUMN` (3.35+). No index, trigger or view names the column (checked on the corpus
  copy's `sqlite_master`, trigger bodies included), and `versions` never carried it. The
  migration counts the rows still marked FIRST when no writable open has
  (`retireConfidentialColumn` → `confidential.retired`, the shape the constructor writes):
  0.3.29 shipped before the removal, so for every user the count and the drop land in the
  same release, and after the drop nothing can count. Then `DROP COLUMN`, guarded by
  `table_info`. The constructor's own count records 0 on a store with no column. The
  confidential removal's PR C (#571) had already taken the column out of every read shape
  and SELECT; this bump removes what was left: the DDL, the `confidential = 0` in the
  insert, `revise`, `appendBody` and the removal scrub, and the count's unguarded read.
  Measured: the drop takes 43 ms on the 40 MB corpus copy, and a real v13 file minted by
  the pre-v14 build (its `--` lines before the column) migrates under bun and Node.
- **Column order**: the four new columns are last in the fresh CREATE and in that order in
  `ADDED_COLUMNS`; a migrated `memories` loses `confidential` from the middle and appends
  them, so `table_info` matches a fresh one (`test/store-v14.test.ts`). The test fixtures
  that fake an older file strip v14 first (`store-fixture.ts#stripV14`, called by
  `stripV13`), putting the column back at the end.
- **The owner's removal reaches every new table**: a removed memory's tags, its support rows
  on either side, its `derivations` rows (v13's comment promised this and nothing did it), a
  removed card's folder rows, and its id out of every recall turn's `shown` (the turn stays);
  the skeleton's four new columns are blanked, as `about` and the writer's fields are.
  A tag is a word of the memory; `tag_merges` holds vocabulary, not a memory's id, and is
  lane B's to keep honest when a removal leaves a merged word on no memory.
- **`OBSERVER_READ_FLOOR` stays 11**: a v13 row read `m.*` lacks columns no instrument reads,
  the new tables are read `hasTable` first, and no read names the dropped column.
- **Declined from the open asks** (recall INTERFACE-GAPS §1, cli §4): gate rows unbounded is
  a sweep to call (`pruneGateSessions` existed, uncalled; since 2026-11-03 the sleep
  cycle's `versions` phase calls it), and the writer's lock is a lock
  file — neither is a store format. `recall_turns` carries `day` and an index so its own
  sweep is cheap when one is written.
- **A process left running across the update is not refused, and breaks.** A v13 build
  refuses a v14 file `SCHEMA_AHEAD` AT OPEN; one that opened the file before the upgrade
  keeps its handle, and its reads that name the dropped column fail (found in the review of
  #569: a 0.3.29 dashboard answers 500s with "no such column: confidential", and so would a
  night run; the MCP server refuses cleanly). The first non-additive step since v6 is what
  makes this new: an additive bump left an old handle reading a superset. So a dashboard or
  a Claude session left running across the update must be restarted; the changelog says so.
- **The way back.** A v13 build refuses a v14 file `SCHEMA_AHEAD` (measured with master
  `c0bf1fd2`: writer and observer both `{"expected":13,"found":"14"}`). Going back means
  restoring the pre-migration copy: with every process on the store closed, copy
  `<snapshots>/<instant>-pre-migration-v13-to-v14/counterparts.sqlite` over
  `<store>/counterparts.sqlite` and remove its `-wal` / `-shm` (or `counterparts rollback`);
  the copy still has the column and its 1s. Anything written after the upgrade is lost with
  it, as with every earlier bump.
- **Measured on a copy of the 10-20 corpus** (2,862 rows, 40 MB): the first writable open
  (copy + migration + cache) took 0.87 s; doctor's new line reads "Upgrade to v14: … the
  retired confidential column dropped (0 marked memories counted first); 10 cards marked a
  person, 1 a place; the rest wait for the night".

## 2026-10-22 — the build stamp (provenance, no schema bump)

- **Why.** Rows said who wrote them, not which build. With four releases in three days a read
  after one split its numbers by date and had to remember what shipped when.
- **The log.** The first writable open by a build the store has not seen writes
  `build.<version>.since` (the lived day) and `build.<version>.settings` (what the harness set,
  `[]` otherwise) — read first, written under the write lock if still absent, a lost lock costs
  the record for that open, as the claims era. Never rewritten, so a downgrade and back logs
  nothing new, and a same-version run with other settings keeps the first open's settings (the
  harness's run record carries each run's own). `Store#buildLog` reads it; doctor's Builds line
  leads with the build running and says when it is not the newest logged (a downgrade adds no
  row; review of #591), then the last three. So the stamped field is authoritative, and a join
  of an unstamped row to the log by lived day is approximate (an arrival day is shared).
- **The stamp.** `build: <version>` at write time: a memory's meta at birth (`insertOne`; a
  revise merges meta and keeps it), every event payload that is a JSON object (`appendEvent`,
  `withBuild`; null and arrays as they came; a payload's own `build` stands), a reflection's
  `detail` (opened with one, and every replacing `detail` stamped), a dream change's `detail`.
  `dreams` and `belief_support` have no object JSON column: the dream's own rows are its
  `dream.*` events and changes, and support rows join the log on `day`.
- **The version** is `package.json#version` read beside `operational.ts` (three directories
  under the package root in the repo, the tarball and the transpiled tree), or `unknown`; the
  single binary's entry hands it in (`setRunningBuild`). Not added to `RECALL_DECISION_FIELDS`:
  the stamp is the store's envelope, not the surface set, so `tools/parallel`'s hash is unmoved.
- **Revert.** Stop writing the field; the log rows are inert.

- **v15 (2026-10-24, R3 cue learning — an experiment).** One additive table, `cue_edges`
  (`token`, `memory_id`, `weight`, `last_day`, `created_at`, `updated_at`, `source`; PK
  `(token, memory_id)`, index on `memory_id`), written only by `associate`'s cue flush
  (`writeCueEdges`, `sweepCueEdges`). A lone bump by Mike's call (R3 ships on its own). The
  read floor stays: readers ask `hasTable` first. The chase deletes a removed memory's rows
  and reports `operational.cue_edges`; after the cache rebuild the removal also sweeps every
  pair out of one of its words the index no longer holds (`sweepCueEdges`'s `terms`, review of
  #613), so a word wired to another memory does not outlive the only memory that held it. `dropGateRecords` is new beside `rewriteGateValues`:
  recall's per-turn cue records have their own lifetime inside the session's.

## 2026-10-27 — the store is private to its user (R1)

Measured before building, a database created and written under umask 022:

| | bun 1.3.10 | Node 22.23 / 24.22 |
|---|---|---|
| new `counterparts.sqlite` | 644 | 644 |
| its `-wal`/`-shm` | the database file's mode (644, or 600 after a chmod before WAL) | the same |
| `VACUUM INTO` output | 644 (`0644 & ~umask`), whatever the source's mode | the same |
| under umask 077 | 600 for all four | the same |

So one chmod on a database the open created, before WAL, makes the family private, and a
`VACUUM INTO` copy needs its own chmod. Directories: `mkdirPrivate` chmods the ones it
created (a `mkdir` mode is masked by the umask). The at-open tightening is gated by stats,
not a meta row, because a write at open is what broke a live `backup` once (2026-08-25):
an already-tight store costs two or three `stat` calls. Two consequences, held lightly: a
store somebody loosened on purpose is tightened again at the next writer's open, and on a
filesystem that does not keep modes (exFAT reads 777) the walk runs at every writer's open
and changes nothing; both look acceptable for a few hundred files. Everything else the
package writes is private by the entry points' umask (`adapters/private-umask.ts`), which
the core never touches, so an embedder gets the database family and the roots private and
the files other modules write inside a 0700 store.

### 2026-10-27, later — the review of #657

- **The core no longer reads a layout into a name.** The first cut tightened the parent
  of any store dir called `store`, with every sibling: an embedder's `app/`, `server.js`,
  `config.json` lost their group and other bits in the reviewer's probe, and so would
  `$HOME` for a store at `~/store` and every hosted tenant directory. Now the core
  tightens only the store and a snapshots directory the caller names. The base directory
  is the adapters', who know it from the configuration sitting in it
  (`adapters/private-base.ts`, run by the session-start hook and `connect`).
- **Roots are realpathed, a database link is not read through** (`isOpen` uses `lstat`):
  a symlinked store was never tightened and asked again at every open.
- **Re-check: the base is our names only.** `install --config ~/counterparts.json` makes
  `$HOME` the base, so "the base and its immediate entries" stripped the home and
  `~/Public`'s Drop Box. `adapters/private-base.ts` now tightens only the names this
  package writes there (the config, `scopes.json`, the sidebar's files, the npm marker, a
  legacy `credentials.env`, `store/` and `snapshots/`), and closes the directory itself
  only when it holds nothing else and is not the home or above it. `doctor` reads the same
  set. The core's `PrivateRoots.topOnly` became `only` (a path alone, never its entries).
- **Second re-check: one list of our names.** The base list was shorter than what we
  write (parked, blank and new stores, rollback's set-aside stores, `debug/`, config
  backups and temp siblings), so a parked full copy of an old memory stayed 644 and doctor
  said green. `uninstall`'s `ownedKind` moved to `adapters/owned-names.ts`, a leaf both
  read, and gained `rollback-aside-v*` (which uninstall had missed too, so a delete now
  takes it as well). A base is closed only when it is also not writable by others, not
  sticky, and owned by this account. One collision is left on purpose: in a home or project
  base, somebody else's file that happens to carry one of our names (a `scopes.json`, a
  `store.parked-…`) is tightened too.
- **Round 4: a configured `snapshots.dir` is the owner's place.** The core still took a
  named snapshots directory whole, so `snapshots.dir` set to `$HOME` or `~/Documents` made
  the home 700, the Drop Box 700 and every document 600 at the next `note`, with doctor
  green (it graded a snapshots dir only inside the base). Now `snapshotsDirRoots` reads it
  the way a base is read: only the names written there (dated copies, pre-migration copies,
  `.partial-…`, `.taking-…`; spelled in `private.ts`, held to `snapshots.ts` by a test) go
  whole, the directory is closed only when it holds nothing else (`closableDir`, the base's
  rule, moved here), and a place `assertRotatableDir` refuses (a filesystem root, the home or
  above it, in or around the store, a live v1 store) gets nothing. The base's own
  `snapshots/` still goes whole; a configured one sitting in a home base no longer does.
  doctor now grades exactly the roots that are tightened (`installBaseRoots` or
  `storeRoots`), each at its top. A symlinked base is read at its real path.
- **bun's `chmodSync` drops sticky and setgid** (measured, bun 1.3.10: `0o1700` reads back
  `0o700`), so a path carrying a special bit is never chmodded and never counts as open;
  tests set those bits through `/bin/chmod`, since the earlier "sticky base" test had in
  fact been testing a plain 777. doctor still grades such a path by its mode (amber is the
  truth); its hint for such a path is a by-hand chmod since R8 (below).
- **The same class in `uninstall`.** `ownedNames` called a configured `snapshots.dir` ours
  whenever it sat directly in the config's directory, so a project config with
  `snapshots.dir` = `<project>/docs` listed `docs/` for `--delete-memories` (a home base is
  refused outright, so `~/Documents` was not reachable that way). Now only the
  `<dir>/snapshots` this package lays out is ours; any configured one is the owner's, and
  `notTouched` names it. One rule for both callers again.

### 2026-10-27, R8 — the lows the last re-check of #657 left

- **doctor's hint for a path with a special bit.** A setgid, setuid or sticky path is never
  chmodded (above), but doctor graded `mode & 0o077` and promised "the next session does the
  same", so on Linux a store dir that inherited g+s from its parent (`2755`) read amber with a
  promise nothing would keep. Amber stays (it is readable); for those paths the hint is now
  `chmod go-rwx "<path>"`, run by hand, which closes it and keeps the bit, and says no
  session will. Tested through `doctor` as a child; macOS clears g+s for a group the user is
  not in, so the test returns early there and Linux CI carries it.
- **`snapshots.mirror` is not tightened, and doctor says so.** The mirror is a `cpSync` of the
  day's copy, so under our `077` umask new copies come out 600/700, but copies an older build
  put there stay 644/755. Tightening it is not asked for (it is the owner's second place, often
  another disk). doctor's Privacy line now ends "the snapshot mirror at … is not checked here"
  when one is configured, so green says nothing about it.
- **Install through a dangling `~/.counterparts` link** (target not made yet) died with a bare
  `ENOENT … mkdir …/store/cache`. Old: master before #657 (`3b9dc31f`) fails identically.
  `mkdirPrivate` now refuses by name while climbing: the link, its target, `mkdir -p` the
  target or remove the link. The target is not made for them: it is often another disk or a
  synced folder, and a missing one may be an unmounted volume.

## 2026-10-30 — LT1: a covering index on the word index, and no version moves

`doc_tokens` was a rowid table with an index on `token` alone, so each posting of a looked-up word
was a random trip back to the table for `tf`. That is the part of recall that grows with the store
and only when its pages are cold. `doc_tokens_cover (token, memory_id, tf)` replaces it.

**Why this is not a store-format change.** `CACHE_SCHEMA_VERSION` stays 7 and box 2 is untouched.
The planner finds an index by table, not by name, so every build reads and maintains this one. Run
on a covered copy, the previous build's hook gave byte-identical output on 52 of 52 prompts. A
rebuild on an older build puts the old index back, and the next worker here swaps it again.

**Where it gets built.** `Store#coverPostingsIndex`, a worker step beside the re-stem (`postings` in
`runner.steps`), once, in one transaction, keyed on `sqlite_master`. A new or emptied index gets it
free (`openCache`'s empty arm, `resetCache`). It is deliberately out of `DDL`: a cache migrating at
open from an older version runs `DDL` on the hook path, and on a full table that would build it
there. A test holds that.

**What it costs, on a copy of a 5,438-memory store (455,421 postings), load 4-6.**

- The build: 446-463 ms on a cold clone. Writers of box 3 wait that long, once; readers don't (WAL).
- The file: 45.1 → 59.7 MB in place, 6.9 MB of that free pages from the dropped index, which later
  writes reuse. A rebuilt cache is 54.5 MB.
- `indexDoc`, 300 real documents replaced and 300 added, three interleaved rounds: 2.2-3.5 s in all
  before, 2.5-4.2 s after, about 25% more on average and noisy (13-45% round by round), so about 1 ms
  a write. A new document: p50 0.6-0.7 → 0.7-0.8 ms, p95 15-20 → 21-33 ms. Replacing one isn't
  clearly slower at p50. It is one write per memory, on the writing side, not on a prompt's read.
- `verify --rebuild --keep-vectors`: 9.4 → 12.6 s, one run each.

The plans of the other queries on the table don't change (`SELECT DISTINCT memory_id`, the lengths'
`GROUP BY`, one document's rows, the delete): they stay on the primary key's index.

## 2026-11-03 — `told`, a source with no schema change (S1)

`MEMORY_SOURCES` gains `told` (`core/told.ts`): a starter memory, planted once in a new store. `source` is free
text, so no format change. `newMemoryIds` leaves it out (never what a night sorts), `memoryTexts` and
`liveMemoryTexts` leave it out (never a card's names), and `toldIds()` lists the set for the night's fence and the
tests. An older build opening a store with told rows reads them as ordinary memories with an unknown source.

## 2026-11-04 — an empty word index is rebuilt at open (EX1)

The G2 check opened a hosted "Download my memory" file locally: same schema, ids intact, and
"Nothing found" to every question, because the download is `counterparts.sqlite` alone and only
`verify --rebuild` ever filled an empty `doc_lens`. Now every writable open asks two COUNTs
(`doc_lens`, live rows) after the identity check and, when the index is empty and rows are live,
indexes the words of every live, non-denied row in one box-3 transaction, re-asking the COUNT
under the lock so two openers at once write it once. Not `rebuildCache()`: that drops the vectors
when no embedder is wired (the console) and embeds every row, unbudgeted, when one is (a hook on a
big import would wait on all of them). The vectors come from the inline refill (a static table's
first tag) or the worker's backfill, as for any row without one. `ask` stays an observer (owner,
2026-09-25: asking is looking), so before any writable open it says the index is empty instead.

Review of 41e490ed added two cases. **Another file's index:** the manual's first wording had the
download dropped into a used store folder, over its database; the old `cache/` stayed, nothing
was empty, and search answered with the old store's ids. The open now samples the newest 8
indexed ids (`doc_lens` by rowid) and resets the index (vectors kept, orphans deleted) when none
is in this file. Chosen over a store id in `cache_meta` because a download carries none and
adding one is a format change, and over a count comparison, which can't tell two stores of one
size apart; requiring every sampled id to miss keeps one stray row from firing it. **Tokenless
rows:** a store whose live rows are all in a script the tokenizer keeps nothing of (CJK) rebuilt
and wrote an event at every open, and doctor stayed amber; the rebuild now stamps the live count
it saw in `cache_meta` (`index.tokenlessLive`) and writes no event when the index is still empty.

## 2026-11-09 — a reader host's note about itself (CX2)

- `core/reader-note.ts`: a memory a reader host (Codex) wrote `about: me` is stored with no `me` mark and
  `meta.readerSelf = {host, model}` (no schema change: the meta bag). `Store#setAbout` refuses `me`/`us` on such a
  row to every setter but the owner (`ABOUT_READER_SELF`); `isReaderSelfRow` is re-exported here so `sleep/`, which
  imports only types, physics and the store, can read it.

## 2026-12-01 — per-prompt reads an existing index serves (L1 step 1)

No index added, no format change. The 12-01 latency profile found several per-prompt reads walking every live row
(14k on Mike's store) because an `archived = 0` term let the planner pick `memories_birth (archived=?)`:
- `datedMemories`, `recurringMemories`: `+archived = 0` (and `ORDER BY +id` for the recurring read, or the primary
  key's order wins) leaves the partial `memories_event_date` (~150 rows) the only choice. ~4.6 ms → 0.1 ms warm.
- `doneWrittenSince`: `+archived` moves it onto the partial `memories_created` range. ~5.4 → 0.1 ms warm.
- `bornSchemaIds()` (new): schema rows with a `birth_route`, through `memories_birth_route` (19 rows on Mike's
  store, 0.01 ms against 11 ms for `list({type:"schema"})`). No `ORDER BY`: one by id sends the planner back to the
  primary key's full scan (the step 2 design check measured 12 ms warm, ~296 ms cold). Sorted in code.
- `changeMark()` (new): `data_version` (another connection committed) beside `total_changes()` (this one changed a
  row). Equal marks mean no row of box 2 changed between them; `Schemas#catchUp` uses it to skip.

A unary plus, never `INDEXED BY`: that throws on a store without the index, and a plus only falls back to the old
plan. `test/store-dated-index.test.ts` pins each plan with `EXPLAIN QUERY PLAN` under bun's SQLite (3.54) and checks
the answers against a full walk. Still a full read of `memories` on every prompt after this, so the cold first-read
cost (~140-280 ms, step 2 design §1.5) moves rather than goes: `countMemories({archived:false, notSource:'told'})`
(`recall/index.ts` counts step; `source` is in no index) and `Schemas.load`'s `list({type:"schema"})` at open.

## 2026-12-01 — the last per-prompt full reads, and a nightly cache VACUUM (L1 step 2)

No version moves, no migration (CONTRACT item 30). Design check: `~/counterparts-notes/2026-12-01-l1-step2-design.md`.

- **`memories_schema ON memories (id) WHERE type = 'schema'`** serves `Store#schemaIds` (new; `Schemas#load` at
  every open used `list({type:"schema"})`, `SCAN … sqlite_autoindex_memories_1`). Plan: `SCAN memories USING COVERING
  INDEX memories_schema`, no temp b-tree for the order. The type is a literal in the SQL (`SCHEMA_IDS_SQL`), so the
  partial predicate matches whatever the planner does with a bound value; `list()` is unchanged and its bound
  `type = ?` still plans as before.
- **`memories_told ON memories (archived, type) WHERE source = 'told'`** serves `countMemories` with `notSource`, now
  `count(filter) − count(filter AND source = 'told')` in one statement (`shapes.ts#notSourceCountSql`; exact: a NULL
  source passes the first half and never the second). Both halves are index-only: `memories_birth (archived=?)` and
  `memories_told (archived=?)`. `(archived, type)` rather than `(archived)` so the wake's `type = 'memory'` count is
  covered too. On Mike's store (14.2k rows, 1,202 schema, 0 told: his store predates the starter set) they are
  36 KB and 4 KB.
- **Where they come from.** `READ_INDEX_DDL` is spread into `DDL_AFTER_COLUMNS` (fresh stores, the next migration, and
  an `ensureCurrentTables` that finds a table or trigger missing), and the worker's `Store#buildReadIndexes` (runner
  step 0e) builds what a store at v15 lacks, keyed on the names, in one transaction: 175-180 ms on the copy, so never
  at open. The first worker-built index in box 2 (LT1's was in box 3).
- **Older builds.** The installed 0.4.2 hook ran SessionStart plus 10 prompts on a copy with both indexes (and the
  VACUUM) and on the same copy without: byte-identical on every prompt, and the wake identical but for its "(24 min)"
  ages. Its plans for the queries checked did not move (`test/store-read-indexes.test.ts` pins five `type = 'memory'`
  plans unchanged by the build). Observers and stores without the indexes answer the same, walking as before.
- **The list is closed for `memories`.** Every SQL statement one new-code prompt hook prepared (2,587, 54 distinct
  SELECTs) was logged and `EXPLAIN`ed on the copy: no full read of `memories` is left. What still scans is small
  (`feelings` 58 pages, `removal_record`, `reflections`/`dreams` at their LIMIT) and box 3's two by design: the vector
  scan and `AVG(len)` over `doc_lens`.
- **The cache VACUUM** (`Store#vacuumCache`, `cache.ts#vacuumCacheNow`, runner step 4a after the snapshot): box 3
  only, at most once a local day, when more than 300 embedding rows sit above the rowid mark the last one left
  (`cache_meta.vacuumDay`/`vacuumMark`; recorded after the VACUUM, which renumbers rowids), or any after 7 days, or no
  mark (never run, or a reset). It tries the lock with `busy_timeout = 0` (a hook mid-write would otherwise queue a
  0.8-1.5 s lock behind itself), puts the timeout back, writes the mark with the ordinary wait, and folds the log
  (`foldWal`, PASSIVE when a reader holds it: the reader keeps its snapshot). Skips by name: `cache-ahead`,
  `low-disk` (under 2x the file free, `statfs` beside the store), `busy`, `failed`. On the copy: 1.5 s, 171 → 145 MB.
  Order is unchanged by construction (`nearest` and `searchIndex` sort by score, then id; the word scores sum in
  index order, which a VACUUM does not change) and by test (`test/cache-vacuum.test.ts`, with exact cosine ties cut by
  the limit) and on the copy: 10 prompts identical through the hook, and, opened as an observer on the copy before
  and after, `search(prompt, 200)` for 10 prompts and `nearestTo(vector, 200)` (and with the reach floor) for 10 ids
  hashed the same. One read leans on rowid order, EX1's `doc_lens ORDER BY rowid DESC LIMIT 8`
  (`indexFromAnotherFile`): SQLite 3.54 kept all 12,459 `doc_lens` and 13,364 `embeddings` rowids through the VACUUM,
  so it read the same 8 ids; the check only needs any of them to be this file's, so a renumber would not matter.
- **Plans, whole hook.** All 53 distinct statements one new-code prompt hook ran were `EXPLAIN`ed on the copy with and
  without the indexes: exactly two plans changed, the schema list and the told half of the count. The bound
  `SELECT id FROM memories WHERE type = ? ORDER BY id` an older build's `Schemas.load` runs picks `memories_schema` too
  when `'schema'` is bound (bun 3.54; the same 1,202 rows), and keeps the primary-key walk for `'memory'`.
- **When it runs.** "Nightly" is the first worker run of a local day once the cache has drifted, which is usually the
  end of the first session of a morning, not the night. The lock was 1.3-1.5 s on this laptop (the design measured
  0.76 s). No prompt hook writes box 3 (the 2,587 statements of one hold no cache write), so a prompt never waits on
  it; a `remember` through the MCP server during it waits under the 5 s busy timeout, so for up to ~1.5 s.
- **What it bought (whole prompt hook, APFS clone per run, n=10-12 interleaved):** cold DB 854-868 → 616-623 ms p50,
  warm 263-268 → 246-251. By part, cold: VACUUM alone ~−200 ms, indexes alone ~−30 ms, both ~−245. Warm: the indexes
  ~−15 ms, the VACUUM ~0. Live is the check (CHECK-AFTER): the clone reproduced about half the live cold penalty.

**2026-12-01, the step's review (L1 step 2).** Five fixes before merge:
- **A `remember` during the VACUUM could fail after its memory was saved.** `put` commits box 2, then `indexOne`
  wrote box 3; with the cache's writer lock held past the 5 s busy timeout it threw `SQLITE_BUSY` (the reviewer
  measured 5,284 ms, then the throw, row committed), and a model that retried made a duplicate. Now a locked cache is
  lag: the id goes on `meta.cacheIndexPending` and the worker's `reindexPending` (runner step 0b', before the sweep)
  indexes it whole. Other errors still throw. Test: a `put` while another connection holds `BEGIN IMMEDIATE` on the
  cache returns after the timeout, is readable by id and absent from search, and is found (words and vector) after
  `reindexPending`.
- **A cap:** over 400 MB the VACUUM is a named skip (`too-large`): the lock lasts the whole rewrite (~110 MB/s here),
  and 400 MB is ~3.5 s, under the busy timeout, about 2.3 times the largest cache measured.
- **A failure no longer retries at every run.** The attempt day is written before the VACUUM (with no wait, so a busy
  lock costs nothing and is simply the next run's); a failed day, `too-large` or `low-disk` adds to `vacuumFailures`
  with its code, a success clears it, and `doctor`'s Cache layout line goes amber after three failed days in a row.
  The failure path folds the log. The disk check now covers SQLite's temporary directory too (`SQLITE_TMPDIR`,
  `TMPDIR`, `/var/tmp` on Unix; `os.tmpdir()` on Windows), where VACUUM builds its copy.
- **Rowids** (CONTRACT box 3): kept here because every cache table has an index; a future index-less table read by
  rowid would be renumbered.
- **Drift counts words too:** the larger of `embeddings` and `doc_lens` rows above their marks, so a store with no
  vectors is compacted as well. A cache vacuumed before the words mark existed counts its words once from 0.

**2026-12-01, the re-review (L1 step 2).** The pending list now names ids whose box 3 entry may be stale, not an
action: `reindexPending` brings each in line with its row as it stands (live: indexed; archived or superseded: out of
the word index; removed or gone: dropped), so a write deferred and then archived is not indexed back. `archive` and
both `supersede` paths de-index through `deindexOne`, which defers on a locked cache the same way instead of throwing
after box 2 committed (the reviewer saw a supersede throw after ~10.6 s, the old head's words kept for good).
`pruneDeadIndex` stays direct (the worker's own). An id that fails is counted, left on the list, and the rest go on.
A `busy` VACUUM takes back its attempt day (with no wait), so the next run tries. `too-large` no longer counts as a
failed day and `doctor` is silent on it: nothing the owner can do about it.

## 2026-12-01 — the cold open: schema lists on `memories_schema`, `Schemas.load` in one read (L1 cold open)

No version moves, no new index. Evidence: `~/counterparts-notes/2026-12-01-l1-step3-floor.md` §4 (a cold open of
Mike's 14k-row store was 216 ms, ~190 of it page reads: two access patterns pulled ~30 MB of `memories` into the page
cache to answer questions about ~1,200 rows).

- **`list()` for schema rows** (`reads-memories.ts#listSql`). Bound, `list({type:'schema', kind:'self',
  archived:false})` planned `SEARCH memories USING INDEX memories_kind (kind=? AND archived=?)` and checked `type` on
  every `kind='self'` row (2,618, most of them memories): 110 ms cold for 6 ids, at `findIdentityCore` and three more
  times in the prompt hook (`kind:'place'` too). With the type a literal and `+kind`/`+archived` it is `SCAN memories
  USING INDEX memories_schema`, in id order with no sort, over rows `Schemas.load` just read. Both `+` are needed: with
  `+kind` alone the planner takes `memories_birth (archived=?)`. Only for filters on `kind`/`archived` (the shapes
  measured); anything else keeps `memoryWhere`'s SQL.
- **Gated on the index.** Without `memories_schema` the hinted form is a primary-key walk of every row (297 ms cold, 14
  warm, against 121/3 bound), so `list` asks `sqlite_master` once per `Store` (`hasSchemaIndex`, a `WeakMap` beside
  `birthRouteSeen`) and keeps today's SQL exactly when it is missing. `buildReadIndexes` forgets the answer. A stale
  answer either way is slower, never different: the two forms return the same ids in the same order. A long-lived
  server opened before the worker built the index keeps the bound form until it reopens.
- **`Schemas.load`** reads `walk-seam.ts#schemaRowsWalking`: the eleven columns `take` reads (typed
  `SchemaWalkRow`, a `Pick` of `MemoryRow`, so reading another field fails to compile), `WHERE type = 'schema' ORDER
  BY id`, through `memories_schema` when present. It replaced `schemaIds()` plus 1,209 `row(id)`, each with four
  `feelings` subqueries and two `meta` reads `take` never used (73 ms cold / 12 warm of SQL). It lives in the walk
  seam, not on `Store`, because its rows carry bodies past the deny-list (`load` skips denied ids itself). `learn`,
  `adopt` and `catchUp` still use `row()`.
- **Same answers.** `test/store-cold-open.test.ts`: each narrow row equals `row(id)` on those columns, in `schemaIds()`
  order, with and without the index; the whole private state `load` builds equals the old loop's (replayed in the
  test) on a fixture with removed, unexplained-tombstone, faded, archived and superseded rows; list plans and rows with
  and without the index, and the legacy SQL text when it is missing. `test/node-smoke.ts` checks plans and rows under
  node:sqlite (Node 22, SQLite 3.51.3; Node 24, 3.53.4) as bun's (3.54.0). On a copy of the live store, master and
  this build gave the same `Schemas` state (sha of the whole state, 1,206 walked, 752 entities, 19 beliefs) with and
  without the index, and the same hook output for SessionStart plus 10 prompts, both ways.
- **What it bought (whole prompt hook, wall, APFS clone per run, A/B interleaved, first round dropped).** With the
  read indexes (the state the worker leaves), n=16: cold p50 858 → 787 ms, paired −70 (p10 −121 .. p90 −9, faster in
  15/16); warm 323 → 305, paired −14 (−28 .. +10, 14/16). Without them, n=22: no change outside noise (cold +9, warm
  −9). The hook's own `process.end` ms *rose* ~70 ms cold: it starts after the open, and the hook's reads now pay
  for pages the old open had warmed (§4.3's caveat). Wall is the whole process.
- **Not done here:** the covering partial index (`memories_schema_rows`, the open to ~32 ms cold) waits on a
  removal-chase test that proves its copy of `body` is scrubbed; moving `refileStrayV10Cores`' `feelings` scan off the
  open (~4 ms cold).

## 2027-01-01 — an erase takes out of the index what it touched, and the files are folded once a sweep

Each erase rebuilt all of box 3, and a sweep of several did it for each. What the rebuild was there for, and who
keeps it now:

- **No row of the index holds an erased word.** `Store#reindexSince`: every denied id leaves every table, and every
  row the erase changed (a reflection blanked, an old memory back) is indexed again as it stands. It compares the
  rows before and after, so nobody has to list them.
- **The bytes.** They were never the rebuild's: a VACUUM and a TRUNCATE checkpoint on both files, as before. A sweep
  does it once, at its end, a file a step, and each erase's `complete` waits for it.
- **`complete` is said when nothing is left to do, and not before** (second review). What an erase does once the row is
  blank is one list, `removal.ts#AFTER`, and each step needs only the store and the id. A kill, or a step that could not
  be done, leaves the record at `chased`; a later sweep does the whole list again (`removal-hold.ts#chasedUnsaid`) and
  says it. The record is the only sign, so an erase an older build left at `chased` is among them, however old. Until
  now a busy file or index was said as `complete [1 surface unchased]`. That is left for what was missed before the
  blanking (a capture file that could not be reached), which nobody can try again. A sweep takes one over after an hour,
  then after 2, 4, and so on up to a day; from its first try doctor tells of it.
- **Done but for the write-ahead file.** The `-wal` can't be emptied while somebody has a read open on it, and on a
  server the backup always does. The erase waited five seconds for that on the server's one thread, said `complete`
  over words still in the file, and, once `complete` had to be true, did it all again each hour with a VACUUM the backup
  then sent. Now nobody waits there (`wait: false`, `db.ts#foldWal`), nothing is done twice, and the record gets a second
  `chased` row that names the round the file was in. No stage of its own: an older build takes `chased` for what it is.
  A sweep then only reads the `-wal` (`write-ahead.ts`), every hour, after a day daily, and says `complete` once a later
  round has written over all of it, or it was emptied. Until a day has passed nobody is told, since nothing is wrong. On a
  person's own computer nobody has the file open and it is emptied at once, or tried again for a second. Never waited for inside the
  checkpoint, which keeps the write lock meanwhile: with others saving that went on for two minutes. What empties
  the file on a server is its own matter: `HoldSweepReport.beside` names the databases, and `finishBeside` is asked after.
- **Its words as learned cues.** The erase asks about its own words. Whoever finishes it doesn't have them, so then every
  cue word goes that no memory says: one put away, replaced or on a hold still says its own.
- **What a person does meanwhile stands** (third review). The comparison with the index takes seconds in a large memory,
  and the list of deleted ids read before it was used after it: a memory undone in between lost its words in the index
  for good. So what a write goes by is read again inside that write: the deleted ids, the exact copies (one brought back
  or corrected since the plan was erased all the same), a person's card (written over with what it said before). And an
  undo indexes its memory after its own write is committed, not inside it, where an erase still saw it as deleted and
  nobody else could save until the index was free. If the index stays busy it goes on the pending list. What is left:
  a save that lands in the comparison is indexed again, and in a process with no embedder loses its vector to the backfill.
  `test/erase-beside-saves.test.ts`.
- **The index is owed, in one note for all** (`meta` `cacheErasing`). Two erases at once shared it, and the first to
  finish cleared it for the other, whose words could stay for good. Now the write that blanks a row also changes the
  note, to a value nobody wrote before, and a finisher clears it only if it still says what it said before the rows were
  read. So with no note, every row blanked so far is in the index as it stands. One that finds a note there as it
  begins rebuilds the whole index: two at once cost a rebuild. `test/erase-two-at-once.test.ts` has two and three real
  processes, killed and not.
- **A busy index** is left for the next sweep. **One that can't be read** is rebuilt whole, as before. Where its pages are
  damaged the rebuild fails too, as it did: the erase says `cache` wasn't reached, and each sweep tries again.
- **What was left over in the index.** An entry with no live row goes, and so does a pending one. See below for the
  rest. `test/erase-index.test.ts` reads the raw files for all of it.

**With no embedder, the other memories keep their vectors**: a rebuild dropped every one of them. Not where the whole
index is rebuilt: at a store's first erase with this build (below), or after one cut short. The backfill makes them again.

**A vector follows its words** (outside review of c0de50bf7). An edit in a process with no embedder kept the vector of
the old words: the night cuts a deleted memory's sentences from a chapter that way, so the chapter was still found by
what was deleted. The full rebuild of the erase a day later had been what hid it. Now `indexOneNow` drops the vector
and its neighbours when the words change and there is no new one, and the backfill makes it. An index from before this
is rebuilt whole at its first erase, once (`cache_meta` `vectorsFollowWords`).

**Two leftovers of a killed process, known and left as they are.** Box 2 commits, then box 3 is written, so a
process killed in between leaves:

- *a saved memory the word search doesn't find*. Recall by meaning waits for the vector backfill, as for any row
  without one. Cleared by the next erase (its entry's word count, none, isn't the row's), by its next edit, or by
  `counterparts verify --rebuild`;
- *an edited memory still found by its old words*, and not by its new ones. Cleared the same three ways, with one
  exception until 2027-01-02: an erase saw it only by its word count, or by a word it shared with what was erased. Now
  the entry is compared with the row word for word.

Neither leaves an erased word: whatever entry still has one is found by that word. Killing a save at 7 points and an
edit at 6, on the build before this and on this one, left none in the index's files after an erase. The cure at the
root would be to note the id as pending in the same write as the row; not done, one more write on every save.

## 2027-01-01 — which memories stay, asked each time

`sync_local` was the recorder's only question, and a memory from before sync isn't in it until the rows are first read.
One touched between the switch and that reading was queued, and being queued counted as sent, so its folder's setting
was passed over and it went whole. Now:

- **The recorder asks `heldBack` of every memory an action names**, which asks the folder when nothing is written down.
- **`travelled` is what the account may have**: taken by the log it follows now, or sent and never answered. Not what
  only waits, not what a lost account had, and not a delete, which goes for memories that stay as well.
- **What waited is taken back** (`SyncTables#takeBack`) when its folder is found set to keep, but for deletes; what else
  those entries told of is read from the rows again. Settings that can't be read take nothing back.
- **A card goes without an alias that only a memory staying here says** (`as-written.ts#withoutKeptNames`).

## 2027-01-01 — an erase cut short after `dark`

`dark` and the blanking of the row are two writes. A process killed between them left a memory no reader could reach,
whose hold was over, with its words still in the row: no list had it. `removal-hold.ts#unfinishedErases` finds it by the
row (dark, and not blanked; that also catches a chase that failed), and a sweep does it first, for the reason and the
actor on its record. It waits an hour from the record's last line, since the same rows are how an erase running now
looks, and longer after each try. A copy the person took back while it was all on hold stays back.

**`chased` and `complete` are said only once the words are gone.** A chase that failed used to write both, each time.
Now it is a failure (`words-left`), and `overdueHolds` lists it, so hosted raises `removal.overdue` and doctor says so.

**What this finishes is the erase of the row.** Killed after the row is blanked, with nothing else due, the words are
still in the index file and in freed pages, and a rebuild cut short leaves other memories out of the word search, until
another erase. That was so before, and the entry above is what puts it right, for the console's single removal too.

A local store is swept by every background worker. A hosted one is opened only when it has something due: the sweep now
counts these in that time, but one killed before this build, whose due time a later sweep had cleared, waits for that
person's next delete.

## 2027-01-01 — a reflection's title outlived an erase

An erase replaced a reflection's entry and share, and emptied its own line. Its title stayed in `detail`, where reading
the night showed it, and so did the reasons it gave for what it closed or kept. `reflection-words.ts#saidInDetail` names
the keys that hold words; a key it doesn't know is read by its value (a space, or anything not plain ASCII, is words).
Folder paths and the build stay. **A new key in `detail` that can hold one plain word belongs in its `SAID` list.**

**Earlier erases' leftovers go once per store**, at a session's end: only rows whose entry is the redaction line, and
all their words, since nothing says which memory each came from. The `line` stays there: earlier erases emptied it, so
one found now was written since. The mark (`erase.night-words` in `meta`) goes `log` with the rows and `done` once
the log is clear (`Store#logCleared`, which never waits: a reader, or hosted's backup, can hold it). Until then each
session's end tries the log alone again. Hosted runs this too, in the worker child its wakes start.

**No VACUUM**, which on hosted would send the whole database to the backup again. The rows are emptied under
`secure_delete = ON`. On a 70 MB store, one title added 12 KB to the log, ten 87 KB, 500 3.2 MB; a VACUUM added 70 MB.
**Since 2027-01-02 the files are written anew once where it found something** (the last section below). What was
measured before that: our connections run `secure_delete = FAST` (Bun's own default; set under Node too since 2026-10-26),
which doesn't zero whole freed pages. An erase ends with a VACUUM, so an old copy can only come from a record written
again after it, or an erase whose VACUUM was refused, and only when the record is long enough for pages of its own. On
160 invented stores: none in the 80 whose record wasn't written again; in 4 of the 80 made to have one, with reasons
of up to 4,000 characters. Nothing that reads the store can see it, and the next erase's VACUUM clears it. A store that never erases again kept it.

**What this does not reach.** A reflection begun and never finished has no redaction line, so what an earlier erase left
in its `detail` (a belief the dream proposed) can't be told from a live one's. A title sent again the same day, after the
erase, goes with the old one. An older build erasing in this store after `done` leaves the title as it used to.

**A belief a dream proposed** (the same day) was the other place. Its `dream_changes` row keeps a statement and who it is
about, and no memory in `ref`, so an erase passed it by; the reflection that was shown it has a copy. Both are emptied when
the erased row is one of its `sources`, or the belief it became (`candidatesDecided`), or when the statement quotes it. The
erased id leaves `sources` too. Until then the next reflection was still offered it, and could adopt it: in the
24 hours before the erase too, so a proposal that rests on a deleted memory is now neither offered, adopted nor let go
(`reflect.ts#restsOnDeleted`), and an undo brings it back. No other dream
change holds words. Earlier erases' leftovers go in the same one-time clean-up, known by `removal_tombstone`;
one that only quoted an erased memory can't be told any more. The belief itself is a memory of its own and stays until it
is erased. It all happens in the chase's own write, so `chased` and `complete` are only said after it.

## 2027-01-01 — which nights lose their words with an erased memory

A night that was shown the memory or changed it always loses its words; that is as it was. One with no such link goes by
its text, and that test is `core/likeness.ts` now.

- **Why six words, and a title of 8 letters.** Q6 of the review of #251: no deleted word should stay in a journal. Nothing
  found says why six or eight. `recall/reference.ts` asks for 8 words, 3 of them not function words (R3: fewer "is
  boilerplate, not a quote"), but there a miss costs a memory one credit, and here it leaves what was to go. So whatever the
  old rule found is still found, with one way out: six to eight words, or a title, that **three other live memories** have
  too are everybody's. Those words are still in the store then; erasing those memories one by one finds them again.
- **Added**: a sentence lightly changed, a memory shorter than six words, and writing without spaces.
- **Measured on invented text only**, the middle column being the measure of likeness alone, which found fewer plain words:

  | | old | likeness alone | now |
  |---|---|---|---|
  | 40 quotations, English | 39 | 39 | 40 |
  | 40 lightly changed | 18 | 39 | 40 |
  | 17 memories and titles of a few words, six languages | 14 | 4 | 17 |
  | pieces of six words, cut anywhere from 46 memories | 441 of 441 | 262 | 441 |
  | 56 quotations, thirteen languages other than English | 42 | 42 | 54 |
  | wrongly: 40 everyday phrases, nobody else says them | 21 | 2 | 19 |
  | the same, three others say each | 21 | 2 | 4 |
  | wrongly: 200 nights of 20 sentences, one of them such a phrase | 105 | 10 | 95, or 20 when three others say it |
  | wrongly: 10 titles of ordinary words | 10 | 0 | 10, or 0 when three others say it |

  So a young store gains little here, and a grown one more. How often three others do say a phrase in a real store isn't
  measured. When they do, 389 of the 441 pieces are found, and all of nine words.
- **Cost**: 0.1 to 0.2 s more for an erase beside 30,000 memories (116 to 157 ms before, 293 to 363 ms now, bun); since 2027-01-02
  outside the write and in pieces.
- **Not done**: earlier wordings of the memory aren't compared, as before. Light changes in Japanese, Chinese and Thai are
  mostly not found.
- **What `likeness.ts` imports must not lead back to the store**, which holds the erase that asks it: in a ring of imports
  the file loaded first finds another half-made (Node stopped on it), and the plugin's bundler can't cut a ring, so one of
  its files went over 256 KiB. `contentWords` moved to `self/content-words.ts` for that.

## 2027-01-02 — an erase in short pieces, and why the VACUUM stays

On a server everybody waits while a step of an erase runs. At 30,000 memories the steps took 3.5, 0.9 and 12.4 s.

**Could the VACUUM go?** Asked with every cheaper way, on invented stores with marked words at the start, the middle and
the end of short and long memories, one erase each, then the raw files read. Stores with a mark left:

| | bun (16) | Node 24 (12) | Node, store made by 0.3.37 (12) |
|---|---|---|---|
| VACUUM, as now | 0 | 0 | 0 |
| nothing | 13 | 9 | 10 |
| `secure_delete = ON` while erasing | 9 | 9 | 10 |
| the same, and every free page written over | 7 | 7 | 10 |
| `secure_delete = ON` since the store was made | 4 | | |

`secure_delete` zeroes what this write frees. Older copies are in pages freed long ago, and in the unused gap of pages
still in use, which nothing but a writing anew reaches. So it stays, and the question was who waits for it.

**The rest of an erase goes in pieces** of about 25 ms (`index.ts#Steps`, `pieces`), each a write of its own; the caller
lets others in between two. So every piece asks again, inside its own write, what it goes by: the deleted ids and the
row as it stands. An edit, an undo or a save in between is never written over with what was read before it
(`test/erase-beside-saves.test.ts` does one after every single piece).

**Which nights quote the memory is asked before the write** (`owner-op-seam.ts#readNights`). `likeness.ts` reads the whole
store for each phrase it finds: about 18 ms at 30,000 memories, and a store with many nights asks dozens of times. Now one
reading is the most a piece does. The write asks itself about a night written since, and about all of them again when
another memory was erased in between: two erased at once would each have counted the other as somebody who says it too.

**A row is compared with its index entry word for word**, no longer by word count. That finds the edit an earlier entry
here said was missed. A whole index made again drops every vector, and writes again only the entries that are behind.

**A save waits half a second for a busy index, no longer five** (`hardlyWaiting`). It is saved by then. Its id goes on
the pending list, and the same process tries again a second later, then less often, and before its next search
(`indexAgainSoon`); the worker is the net under that. An undo puts itself on that list in its own write, so a kill
before it is indexed is made good.

**Who writes the files anew.** On a person's own computer the sweep, in the worker, as before. On a server a process of
its own (`hosted/src/rewrite.ts`): the sweep leaves the record at `chased` with the reason `FILES_DUE`, and `finishFiles`
says `complete` for what the writing covered (`FilesMark`, read before it began). The worker beside a server leaves it
too. An older build takes that row for an erase cut short and does it all itself, which is right, only slower.

**What the clean-up of earlier leftovers asks for.** Emptying a row in place leaves no old copy when the row was written
once: 0 of 240 stores under bun, and 0 of 240 under Node. Written again after its erase, and long: 37 of 40. So where
it found a row to empty, or an earlier build's clean-up may have, `meta` `erase.files` is set in the same write, and the
files are written anew once, the next time anybody sweeps. A backup sends that store whole once more.

**Measured** (Node 24 on a busy Mac; the store's file read all the time, another process saving every 150 ms):

| memories | pieces | longest piece | that person's queue held: database, index | longest wait of another process's save |
|---|---|---|---|---|
| 1,000 | 18 | 31 ms | 33, 77 ms | 50 ms |
| 8,000 | 40 | 38 ms | 67, 722 ms | 548 ms |
| 30,000 (6 erases) | 87 to 117 | 54 to 92 ms | 188 to 267, 1,388 to 3,328 ms | 763 ms |
| 30,000, 300 nights that share phrases with it (4 erases) | 103 to 211 | 73 to 116 ms (68 ms of CPU) | as above | 560 ms |
| 30,000, every vector dropped (once per store; 4 erases) | 105 to 125 | 64 to 99 ms | 181 to 229, 1,806 to 2,483 ms | the same |

No save failed. The times of the queue are of the helper called directly, not through a server. Database files of 87 and 261 MB took 0.7 to 1.3 and 2.0 s, an index of 811 MB up to 9.8 s.

**What that person's AI gets meanwhile** is late, never an error: their queue has no time limit, and the process is killed
after 30 s. Only the door refused, a ninth call at once (429). While the files are written up to 64 more now wait there
(`hosted/src/limits.ts#enterLate`). The hooks' own door still refuses a fifth session start at once.

**Beside the real Litestream 0.5.17** (B's script, files as its replica): twice eight people, Litestream killed or reloaded
34 and 35 times over 9.5 snapshot intervals, and twice two live ones, one saving every 10 s, the first time with 10,000 memories. All restores
were the same as the live store row by row, each database whole.

**Somebody who stopped reading and kept the file open.** The `-wal` has grown past what a round takes by then, later
rounds never reach its end, and the record said "waiting" though the words were gone. A sweep on a person's own computer
now empties it. Not on a server, where the backup always reads. The same when nothing at all is saved after the reader has
gone (a backup that ended): nobody begins the file again then, and looking alone left the words there for 30 hours.

**Clearing every person card** (`cli/removal.ts#eraseCardFacts`) said `complete` as soon as a fact's row was blank, before
the index and the files. Now all facts go dark in one write with what the nights kept about cards, and go down the same
steps as any erase, once for all of them.

**Erased by an older version after going back.** 0.4.18 and before leave the title of a redacted reflection and a proposed
belief, and the clean-up ran once per store. `meta` `erase.night-words-to` counts the erases up to which a build that takes
them along did every one; where there are more, the clean-up runs again, at a session's end. Simulated, not run with a
0.4.18. Not found: a night that only QUOTES what 0.4.18 erased and that its own rule (six words in a row) passed by.

**Left as it is:** `indexOne` after a save can still write older words over a newer edit from another process, when the
two meet between its read and its write. The next erase, edit or `verify --rebuild` puts it right.

## A night loses the sentences, not itself, and from the delete on (2027-01-02)

An erase emptied every dream journal and reflection that only quoted the memory, and until the erase, in the 24 hours an
undo has, both were still read whole: recall "last night", a chat's start, the dashboard, the next dream.

- **One decision, asked twice** (`night-words.ts`): by the erase, which stores it, and from the hold on by
  `Store#asShown()` (`shown.ts`), the store as a person or a model is shown it. Nothing stored changes, so an undo needs no
  copy.
- **The store's own reads give what is stored.** One reader with both answers would let sync send the cut text as the real
  one, and a second finish or a rewrite store it. So the cut is its own object, with no write methods, and what shows a
  night asks for it: recall, a chat's start, the dashboard, the terminal, the Markdown export, the next night's bundles.
  **A new place that shows a night's words reads `store.asShown()`.** What catches one that doesn't is
  `every-door-in-the-undo-hours.test.ts`: a night that says a made-up word, the memory deleted, then every tool, command,
  hook and dashboard page, named from the code, and the word may be in no answer. Reading the code for
  doors had missed several; calling them found them. `night-in-the-undo-hours.test.ts` holds the undo, the erase and what may write.
- **What goes** (`cut-night.ts`): the sentences the word test finds, in the fewest neighbouring ones that hold it; any
  sentence half of whose words of meaning are the memory's; the ones after it that point back ("That ...", "It ...").
  Where a paragraph isn't plainly English, pointing back can't be told, so the paragraph goes. A title, an own line or a
  heading goes when it says it too, or names what only the lost sentences named. A share goes whole.
- **A night that was shown the memory, cited it or changed it goes whole**, as before, and so does one with nothing left.
- **A sentence elsewhere in the night can still hint at it** in other words. That isn't found.
- **A belief a dream proposed** is part of the night: `reflection-words.ts#candidatesWithout` decides it for both, too. In
  those hours it is neither offered, adopted nor let go (`reflect.ts#candidateGone`).
- **What is kept by a row's revision or hash goes stale**, since neither changes at the delete: recall's "what this memory
  asks" (`standing.ts#requestsOf`) is kept by the removal record's place as well.
- **Not covered in those hours**: a copy of the whole database, which holds the deleted memory too, and the word index: a
  search for the deleted words can still find the night, which then shows without them.
- **The erase asks before its write** (`night-words.ts#askedOfNights`, called by `readNights`, the entry above): it decides
  every night once without writing, with a word test that collects what it is asked and is answered a piece at a time, until
  nothing is open; the second of two memories finds the nights as the first left them. With 300 nights of 800 words that
  share phrases with the memory, at 30,000 memories: longest piece 87 ms, 52 of it here.
  What it cut is handed over as well, by the words it was cut from (`Cuts`), so the write only looks it up, and cuts a
  night itself when that one was changed since: 150 journals that all quote the memory, 20 ms instead of 350.
- **Cost**, 30,000 memories and 400 dreams and reflections, a fresh process each. With nothing deleted, as before. With
  one or ten deletes waiting, the first facts search works out every night once: about half a second to a second on top of
  2 to 3; the next ones are as before, until the removal record grows. A chat's start takes up to 80 ms more (420 to
  500), and recall "last dream" goes from about 10 to about 50 ms, or 130 with ten waiting.

## A reason that quotes an erased memory goes, whole (2027-01-02)

Two memories were settled with a reason that quoted a third. The third was erased, the record said `complete`, and the
sentence was still in `contradiction_settles.why`. Nothing links a reason to what it quotes, so nothing looked.

- **One list of every reason** (`reasons.ts#reasonsOnRows`), for the erase and for sync: `contradiction_settles.why`,
  `memories.archived_reason`, `versions.reason`, `core_events.reason`; in `meta` of a memory and an earlier wording,
  `reason`, `cleared.reason` and `threadClosedBy.why`; the `self.page.revised` lines of the log, which repeat the page's;
  a page held in the log as too long (`self.page.refused`), which goes as one, text and reason; and `open.mayBeDone`. The
  last four weren't in the report; writing a reason at every door and then searching every column found them, and a look
  at every line the log is given. What a reflection's `detail` repeats of them goes with the night (`reflection-words.ts`). **A new place that keeps a reason goes on this list**, and in `erase-reasons.test.ts#WHERE`.
- **The nights' measure, with a wider exception** (`night-words.ts#quotedByReason`): what three other live memories say too
  is a common phrase and costs nobody a reason, and here however long it is. A night loses one sentence by a whole
  sentence or nine words in a row; a reason would go whole for "We will see how it goes.", which five others said. That a
  reason goes which says nearly the same in other words is meant. Asked before the write, like the nights.
- **Whole, not cut.** A computer the memory never reached can't tell which words were its, and two computers would keep
  different reasons for good. What was decided is in other columns and stands.
- **A mark's front stays** (`us (was unmarked): `): the doctor counts by it. **A code is no reason** (`merged`,
  `thread-closed`): undoing goes by it. So a reason of one lower-case word is taken for a code and not asked.
- **In the undo hours** it is hidden by `asShown()` like a night, in every row that shows one; the dashboard's activity,
  flow and event pages, the terminal's `self-page`, `core` and `settle`, what a reflection is asked (a nomination, a core
  memory in question) and the refusal to settle over a memory put away did show it. Recall by id names no such reason.
  Nothing stored changes.
- **Cost** at 30,000 memories and 3,000 reasons of 30 words: the list takes 20 ms, and the erase's own pieces stay under
  100 ms (49 to 92 at most, by how busy the computer was; 79 with no reasons). Reading all 30,000 rows as shown, 1,000 of them put away
  with a reason: about 450 ms with nothing deleted and with one delete waiting. The list of 1,000 settles: 3 ms, the
  first time with one waiting 19.
- **A long text pasted into many memories** (240 words in 100 others, 50 and 500 reasons quoting parts of it): each run of
  six words was looked up in the whole store. The first read after a delete stood still for 2.0 s at 4,000 memories and
  6.3 s at 30,000 (up to 475 lookups). Now what a lookup found answers for the next run: 0.07 to 0.15 s, 1 to 5 lookups.
  The worst made on purpose, each six words in three other memories of their own, stops at 20 lookups: 0.1 and 0.5 s.
  Which phrases were looked up before the stop goes by the order read, so there alone a reason shown can still go.
- **Another memory's own words stay:** what a feeling was carried by, and what an open item waits for (`settlesWhen`).
- **Left open:** `removal_record.reason`, which the owner types at `remove --reason` and is kept as the record of it; the
  notes of what my page set down (`setDown`: a line and why) and the memories made of them, which are memories of their
  own; and a reason left by an erase before this, whose memory's words are gone, so nothing can be compared.
