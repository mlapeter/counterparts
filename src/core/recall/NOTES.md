# `recall/` — implementation notes

Where the contract was silent, ambiguous, or asked for machinery this build has not
earned yet. Each entry says what was decided and why, so the next session argues with a
recorded choice rather than re-deriving one.

## 1. The relative bar is LEAVE-ONE-OUT

The contract says surfacing is judged "relative to this turn's own background
distribution". Read literally — background = all of this turn's activations — the rule
is self-defeating: the strongest candidate drags `mean + k·sd` up by roughly the amount
it stands out, so a lone perfectly-cued memory is measured against itself and can never
clear its own bar. Measured on the first fixture built here: bar 7.20 against a top
activation of 7.61, which the salience modulator then pushed to 8.40 and the memory went
dark.

So the background for candidate *i* is the turn's OTHER activations (`looBar`). The
whole-sample `mean`/`sd`/`bar` are still reported in the decision record for replay; the
number each candidate actually faced rides on its own verdict (`CandidateVerdict.bar`),
because in this regime a single turn-level bar would be a fiction.

## 2. Two absolute regimes, both named

`background()` returns a `Regime`, and the record carries it:

- `absolute-cold-start` — store below `COLD_START_MIN_STORE`. Cold start is stricter,
  not looser (§9 G13): a higher floor replaces the bar entirely and the candidate cap
  tightens. Small stores over-surface.
- `absolute-thin-background` — fewer than `MIN_BACKGROUND_SAMPLE` cued candidates, or
  zero variance. A background of one is not a distribution, and saying so in the record
  is better than computing a number that means nothing.

Salience modulates the bar in the `relative` regime only. The absolute regimes exist
precisely to be un-negotiable.

## 3. Emotion is a modulator, not a channel — which is STRICTER than v1

v1 lists emotion among the single channels that are tier-capped, implying an
emotion-only candidate can exist. Here it cannot: a memory becomes a candidate only
through the token index or the vector index, so emotional salience can lower a cued
memory's bar (`gatedSal`) but can never summon an uncued one. Hard gate (a) is therefore
structural rather than checked. This is a deliberate tightening; if replay shows real
retrievals lost to it, the fix is an emotion seed channel, not a weaker gate (a).

The turn gate on emotional salience (§9 G10) is `detectAffect().selfFelt`, and the
subject rules of G11 are split as the spec splits them: the FLAG fires on any subject's
stated feeling, the CUE only on the speaker's own.

## 4. `detectAffect` uses its own splitter, and that is not a second tokenizer

Cue matching imports `tokenize` from the store so cues are word-bounded exactly the way
the index was built. Affect detection cannot: `tokenize` drops tokens under two
characters, which throws away "I". Affect detection never touches the index, so a local
splitter is not a second definition of the same thing — it is a different thing.

Its precision limits are real and recorded as a probe question: a fixed feeling
vocabulary, a five-word backward window for the subject, object pronouns excluded, and a
stop at the nearest third-person subject. "She told me Robin was upset" reads as stated,
not self-felt. Turns that bury the pronoun further back read as not-self-felt, which is
the safe direction.

## 5. Session dedup subsumes the arrival refractory

The harvest names four rules that were dark in v1. Three are implemented as named
mechanisms: session dedup, the emotional refractory, cue carry-over. The fourth —
"refractory suppression of arrival cues" — is subsumed: a surfaced memory is suppressed
outright for the rest of the session, so there is no arrival boost left to damp. If
dedup is ever softened to a penalty rather than a suppression, this rule comes back as
its own mechanism.

## 6. Carried cues are turn TOKENS in box 2 — a deliberate, bounded call

Cue carry-over needs last turn's cue tokens, and persisting them means user words land
in the operational database. The call: keep it, bounded to `MAX_CUES` tokens, overwritten
every turn, scoped to one session, never emitted as telemetry. The decision record and
every event carry counts and hashes only — a cue token is turn text, and turn text is
exactly what telemetry may not carry. Revisit if the retention review disagrees.

**2026-10-13, the retention review's answer.** "Overwritten every turn" was true of a
session that keeps talking; a session that ended, or was killed, kept its last turn's
tokens for as long as its row lived — and `Store#pruneGateSessions`, the sweep meant to
end that, has no live caller. Policy since PR #468 is that what the person typed is never
kept past the retention ceiling (`retention.maxDays`, default 14). So the scalar row now
records when it was saved (`at`, in its JSON — no schema change), and the worker's every
run calls `clearIdleCarries`, which empties `carriedCues` in every session whose row is
older than the ceiling (a row with no `at` counts as old, which is what clears existing
stores). Only the carry: the turn count, refractory and per-memory rows are ids and
numbers, and stay. Not done at session end: the core boundary runs at every turn, and
there is no clean end signal; the sweep covers ended and killed sessions alike. The
other gate kinds hold no typed text: `surfaced`, `credited` and `asked` are memory ids,
`semantic` is `{id, score}` plus a model name, `judged` is a turn number.

**2027-01-02, and at an erase at once** (`clearCarries`, a step of `cli/removal.ts#AFTER`). Who deletes a memory has often just
looked for it, so its words stayed here in every conversation that had asked, and in every backup, for those 14 days. An
erase now clears the typed words of EVERY conversation: nothing says which came from that memory, and they are worth little. A
running chat loses one turn of carry, its train until the next turns make it again, and what a memory it was shown could
still have learned from the words that showed it (`cues`). Turn counts and what was shown already stay.

**2026-11-03, the rows get their caller.** The sleep cycle's `versions` phase now calls
`Store#pruneGateSessions` every lived day, beside the version prune and on its window
(`retentionDays`, 90 lived days by default). It deletes by row, `last_day` past the
cutoff. What that means to the gate: every save re-stamps the scalar, surfaced, folded
and belief rows with the session's latest recall day, so a session used inside the
window keeps every row `loadGateState` reads; a session idle past it loses them all and
loads `absent` (a fresh gate: dedup, refractory and carry reset — the no-repeat memory it
loses is of turns older than the window). The kinds that keep their own write day can go
singly from a session active across more than 90 lived days: `credited` (inert by then —
the gate refuses a re-credit only on the same lived day), `asked` (an answer that old
stops counting as shown, which narrows credit, never widens it), the wake's open-thread
`prime` row, `cuetrain` (whose cue words left on the 14-day clock long before), and the
credit pass's `judged` mark (stamped with the boundary's day, and only when it judged a
new turn: one that goes while the scalar stays makes the next boundary re-score showings
already scored, a measurement repeat on `recall.credit`, never a credit — reachable only
after 90 lived days of turns with no replied boundary). One
cosmetic edge: a boundary credit more than 90 lived days after a session's last turn
leaves a `credited` row newer than its scalar, so after the sweep that session loads
`unreadable` rather than `absent` — the same fresh gate, a different count.

## 7. Deliberately NOT built (Amendment 15 — complexity is earned)

- **Deliberate recall (§9.1)** — the explicit ask, its lower-confidence labeled tier and
  bodies-for-footnotes. Different thresholds on purpose; a different entry point. Not
  needed by the ambient path and not built here.
- **Edge traversal / spreading activation** — `associate/` owns it (module map ruling 1).
  Recall's channels are cue, semantic and arrival; when `associate/` ships, its hops feed
  a fourth channel and the gate does not change.
- **The query-aware inhibition relaxation (§9 G14)** — the cluster-majority rule is
  machinery earned by a v1 incident with a live-data regression fixture we do not have.
  Shipped: plain near-duplicate suppression at `NEAR_DUPLICATE`. Ship the relaxation with
  the fixture that proves it, not before.
- **A census surface (§9.1 G6)** — belongs with deliberate recall.

`G15` (a suppressed candidate reclaims a slot only as competition, never as
un-inhibition) holds by construction: suppressed candidates are dropped, and slots fill
from the ranked remainder. An empty slot stays quiet — nothing lowers a bar to fill one.

## 8. Every tunable is CAL, inherited, not measured — except five, now

`tunables.ts` carries v1's live calibration as starting points, marked CAL. That is a
record of what real use moved in v1's activation space, not a measurement of v2's — and
v2's cue weights are a different scale entirely (smoothed idf, not v1's normalized
similarities). Nothing here is calibrated until it is measured against v2's own corpus
(scar §2.8).

Five now are. `BUDGET_MS` was re-measured on day 0 of the parallel run, and
`CUE_LENGTH_NORM` / `CUE_TF_SATURATION` / `CUE_LENGTH_ONE_SIDED` / `CUE_DOC_CAP` on
2026-09-04 against a copy of the live store with `tools/recall-bench` — see the tunable's
own comment for the 23-cell grid, including the cell it picked (`b = 0.5`, clamped) over
the textbook BM25 default it was expected to pick.

## 10. Length normalization lives in the INDEX, not in the scorer

The obvious place to divide by document length is `activate.ts`, where the cue arithmetic
already is. It would not have worked. `searchIndex` takes the top `PER_CUE_FETCH` rows
**ordered by score**, so a scorer that normalizes after the fetch is re-ranking a set that
raw term frequency already chose — and on the live store the nine longest documents held
most of the slots for every cue. So the normalization is SQL, `Store.search` grew a `norm`
argument, and `activate` multiplies the cue's rarity weight by whatever evidence the index
reports. `tfFactor` is no longer applied there; applying it would saturate a saturated
number.

Two consequences to keep in mind when reading the code:

- **The length factor is CLAMPED at 1**, so the scale only ever moves DOWN. BM25's factor
  is centered on the mean, which would have raised a short document up to ~1.6× its old
  score — fine for ranking, not fine for the absolute floors (`FLOOR_GLOBAL_UNITS`,
  `FLOOR_STRONG_DEFAULT_UNITS`), which a candidate has to clear in a fixed number of cue
  units. The clamp was added to TEST whether those floors explained the loud-tier jump. They
  did not: clamping moves the loud count by one, and the floors turned out not to be firing
  at all (CONTRACT §7 OQ5, answered 2026-09-04 — document frequency was being read off the
  length of a bounded top-K, so rarity stopped being measured as the store grew). The clamp
  ships anyway, because it is the conservative arithmetic and because at `b = 0.5` it is the
  only cell in the grid that recovers an ambient labeled positive.
- **The candidate union got an order of magnitude wider**, because the hubs are no longer
  occupying every cue's fetch. `activate` therefore ranks from box 2 and reads prose only
  for the survivors — an equivalence, not a heuristic, and the reason the change is
  latency-neutral (warm, 13 real prompts: 160 ms before, 168 ms after).

## 11. The deliberate tool's result has a byte budget now, and it is the host's number

The ambient path has had `BUDGET_BYTES` since day one because scar §2.18 says the
injection ceiling is a host capability. The deliberate path had none, and on 2026-09-04
three real `recall` calls returned 7, 8 and 12 full bodies — 73,000 to 122,000 characters
— and all three overflowed the host's tool-result cap. An answer the host truncates is not
a smaller answer; the model cannot tell it from "nothing came".

So: a LIST answers *which memories* and ships 300-character excerpts; an ADDRESS (`handle`,
or the new `ids`, capped at three) answers *what it said* and ships up to 4,000 characters
each; the total is bounded at 12,000; and every cut is stated in the payload and in the
`mcp.recall` event. `ids` routes each id through `expandHandle`, so the confidentiality
boundary and the no-fuzzy-search rule are the same ones, not new copies.

## 9. The build/record split is a public seam

`Recall.build()` is exported rather than private. "Build and record are separate steps"
is only a real property if the build is separately callable; a private half is a promise.
`recall()` = build + record, and the latency abort returns before the record step, which
is what makes the abort side-effect-free.

One residual: an aborted build may already have caused the STORE to emit its own read
telemetry. Recall emits nothing and writes nothing. The guarantee is about recall's side
effects, and the store's read events are read events.

## 12. Rarity is undefined on a store of ONE — 2026-09-04

**Symptom.** A fresh store, no identity core, one authored memory through the MCP `note`
door. `recall` with a question that plainly matched it answered
`reason: "nothing-came", considered: 0, storeSize: 1`. Writing ANY unrelated second
memory made the same question find the first one. At `storeSize` 1 the `handle` and `ids`
paths returned the memory (`reason: "expanded"`), so the writer, the cache and the ranking
were all fine: the question path's candidate SET was empty at n=1. Reproduced on four
independent fresh stores by a cold-stranger reviewer, and again here at both doors.

**Cause.** `cues.ts#informativeness` — `Math.log((storeSize + df) / (2 * df))`. On a store
of one, the only memory holds every token, so `df = 1 = storeSize` and the expression is
`log(2 / 2)` = `log(1)` = **exactly zero, for every token in the turn**. `buildCues` drops
a zero-weight cue (`if (idf <= 0) continue`), so the cue list came back empty, the token
index was never probed, and the gate never saw a candidate to refuse. Not a floor, not
BM25 length normalization (`avgDocLen` on one document gives a length factor of exactly 1,
which is what it should give), not a `LIMIT` — the smoothing's own zero.

The zero is the RIGHT answer to the question the formula asks. It is the wrong question at
n=1: rarity is a claim about alternatives, and a token that spans a one-memory store is not
ubiquitous, it is merely present. §9 G4's "informativeness weighting replaces stop-lists"
needs at least two documents before "spans the whole store" distinguishes anything.

**Fix.** `MIN_RARITY_STORE = 2`, and the store size is read as
`Math.max(storeSize, MIN_RARITY_STORE)`. Definitional rather than tunable — it names the
domain of the rule, not a dial — so it sits beside the function and not in `tunables.ts`.
No floor was retuned; the root cause was never a floor.

**And the tier is capped at that size** (`gate.ts`, verdict
`cold-start-undiscriminating`). Making the first memory cueable has a cost, and it is
larger than it first looks: at N=1 EVERY token the memory holds is maximally rare, and
`COLD_START_MIN_STORE` is 15, so N=1 is always the cold-start regime with
`strongFloor = 4.5 x 0.4055 = 1.8246`. MEASURED 2026-09-04 with the fix in and before the
cap: one ordinary three-sentence note against five unrelated turns sharing nothing but
`the` / `that` / `and` / `not` went **`surfaced` — the LOUD tier — on all five**, at
activation 1.82, 1.88, 1.99, 2.19 and 2.24. (The reviewer who found it measured the same
shape on a different note: loud on three of five at 2.78 / 2.87 / 2.87, footnoted on the
other two.) Session dedup bounds it to once per session, and N=2 cures it on its own — the
same five turns at N=2 footnote at 0.36-0.62, one of them not a candidate at all — but
"bounded and self-curing" is not the same as "right", and the doctrine at
`gate.ts#background` is that cold start is STRICTER, not looser. So below
`MIN_RARITY_STORE` the loud tier is closed: arrival makes a memory warm, and at a size
where there is no relevance to measure, nothing makes it loud. The floors are untouched;
`cold-start-undiscriminating` is a loud-tier BLOCK, so it reaches a reader as
`loudBlockedBy` on an admitted candidate and adds no field to the decision record (G12
class IDENTICAL, `800a9a9421cd969f`). Inert at N >= 2 by construction.

**At scale.** `df >= 1` always, so `storeSize >= 2` is the only regime that can be affected
and it is untouched by construction: the fix changes nothing but `storeSize === 1`. The
weight of one maximally-rare cue, before and after — N=1: **0 -> 0.4055**; N=2: 0.4055
(unchanged); N=3: 0.6931; N=100: 3.9220; N=14,000 (the live store): 8.8537 — every one of
them bit-identical, which a test asserts against the pre-fix expression rather than
claiming. `storeSize: 0` still returns 0, which the quiet-turn record depends on
(`index.ts` denominates a no-candidate turn in `floorUnit(0)`). So the #25/#28 bench on the
14,000-memory store cannot move: loud 3/13 turns, 2.8 delivered per turn, hubs 0 stand
untouched. That bench needs a copy of the owner's live store and cannot be run from here —
**bench re-run: NEEDS-OWNER**.

What does change at `storeSize` 1, and it is the intended change: the ambient path can now
footnote the lone memory when the turn shares a cue with it (`floorUnit(1)` goes 0 ->
0.4055, so the cold-start floor there goes 0 -> 0.1622 and stops being vacuous), and a turn
sharing no token still goes quiet — an absent token has `df = 0` and is still worth
nothing. The stop-list guarantee is genuinely OFF at that size, which is what the tier cap
above is for.

**Left alone, deliberately.** The same arithmetic makes a token with `df === storeSize`
score zero at n=2 and n=3 as well: two memories that share the question's only content word
are both invisible to it. That is NOT rare in the default flow, and the first draft of this
note said it was — the rationale "the second memory usually shares nothing" is false.
MEASURED: `chapter` writes an `epi_` row that `list({archived: false})` counts and
`doc_tokens` indexes, so a session that journals and then notes the same subject reaches
N=2 with `df = 2` on every shared content word, and the question comes back
`nothing-came, considered: 0` WITH this fix in (`ids = [epi_…, mem_…]`,
`storeSize: 2`, `df(sourdough) = 2`).

The choice stands anyway, for a different reason: the generalizations that would soften it
— `max(storeSize, df + 1)`, or a `log((N + 1) / (df + 0.5))`-style smoothing — give every
whole-store token a small non-zero weight at EVERY scale, trading the stop-list guarantee
on a 14,000-memory store for a small-store miss. That is a bad trade to make blind, and
this branch is a one-line fix under adversarial review, not the place to re-derive the
smoothing. Two findings are FILED for the owner rather than folded in here: (a) recall
counts, indexes and delivers journal (`epi_`) rows at all, which is what makes the n=2
collision the default rather than the exception; (b) `df` counts indexed rows in
`doc_tokens` while `storeSize` counts live rows in `memories`, so `df > storeSize` is
reachable (an archived sibling, a superseded head) and re-zeroes a rare token — revise the
first memory on a fresh store and it goes dark again. Both want a decision about what the
denominator IS, which is a bigger question than this bug.

## 13. The two denominators, answered: the index is the LIVE store — 2026-09-04

§12 filed finding (b) and said the denominator wanted a decision. This is the decision.

**Symptom.** A fresh store, one note through the MCP `note` door, one revision — and the
same question that answered a moment ago comes back `nothing-came`, `storeSize: 1`. Not
the N=1 degeneracy §12 fixed: the store still holds exactly one live memory, and it is the
successor, which nothing had ever asked about before.

**Cause.** `informativeness(df, storeSize)` reads two numbers that come from two boxes and
count two different populations. `storeSize` is `store.list({ archived: false }).length` —
box 2, LIVE rows. `df` was `COUNT(*)` over `doc_tokens` — box 3, every row ever indexed,
including the archived and superseded ones, because nothing ever took a row OUT of the
index. `revision.ts:385` calls `Store.supersede`, which archives the head and leaves its
token rows in place, so `df(sourdough) = 2` stood against `storeSize = 1`. And
`log((max(N,2) + df) / (2·df))` is exactly zero at `df ≥ N`: every cue is dropped, the
index is never probed, and the gate never sees a candidate to refuse. §12's zero, reached
by revising rather than by being first.

**Fix — deindex, not a second count.** `cache.ts#deindexDoc` deletes the row's
`doc_tokens` and `doc_lens`; `Store.archive` and `Store.supersede` call it; `rebuildCache`
skips rows that are archived or superseded and counts them out in `skippedArchived`, which
`counterparts verify --rebuild` prints and includes in its accounting.

The alternative — counting `df` over live rows only — was refused on two grounds. Box 2
and box 3 are separate sqlite FILES, so it needs an `ATTACH` or a copy of "which rows are
live" kept inside the cache: a second source of truth that drifts from the first, which is
scar §2.6's shape. And it fixes one number where the whole statement was wrong: the index
is read by `docFrequency` AND by `searchIndex`, and both of those feed a pass that
discards dead rows anyway. Deindexing makes `df ≤ storeSize` structural rather than a
filter someone must remember, and the rule it states is the simpler one (constitution 15):
**the text index is the index of the LIVE store.** Brain analog: reconsolidation replaces
a trace; it does not leave the old one competing at retrieval.

**The second half, which had not been named.** `searchIndex` returns the top `PER_CUE_FETCH`
per cue, and `activate.ts` then throws away every hit whose row is archived or superseded
(`skipped`). So a dead row was spending a candidate SLOT before it was refused — the
candidate SET was narrowed by rows that could never be delivered. That is the same failure
that put length normalization inside the SQL before `ORDER BY … LIMIT`: re-ranking a wrong
set is not choosing a right one. `test/recall.test.ts` pins it ("a dead row does not
occupy a candidate slot in the index either").

**…and it is closed on the LEXICAL channel only. The semantic half is OPEN.** The first
draft of this entry, and of `deindexDoc`'s docblock, said that nothing reads a dead row's
vector and that no reader could tell. Both were false, and an adversarial review measured
it: `cache.ts#nearest` does `SELECT memory_id, vec FROM embeddings` with **no filter**,
`activate.ts` takes that ranking as `SEMANTIC_TOP_M` candidates, and only then discards
the archived or superseded row — after it has spent the slot. Measured on the branch:
after a `supersede`, `store.nearestTo(v, 10)` returned the **dead row first of three**.
This is not a regression (master had it on both channels; this change is strictly better
on one) and it is reachable in production, not theoretical — the lagged worker
(`adapters/claude-code/vectors.ts` → `counterpart.ts` → `recall/session.ts`) is the door
the semantic channel reaches the owner's store through today. What is true, stated
narrowly: **nothing can be DELIVERED from a dead row, and its vector can still displace a
live neighbour from the semantic slate.**

**FOLLOW-UP, filed not built:** filter inside `Store.nearestTo` — over-fetch and drop the
non-live against box 2, the same shape the lexical half just got — and the same for
`nearestVectors`, which is the novelty context slice and shares the scan. Not done here
because it widens a core diff the night before a merge, and because it wants the
over-fetch factor measured rather than guessed.

**What it changes, arithmetically.** `storeSize` does not move, so `floorUnit` —
`informativeness(1, storeSize)` — is bit-identical at every size and **no floor and no
tier was retuned.** Only `df` moves, from `k + a` to `k`, where `k` is the live rows
holding the token and `a` the dead ones. Weight of that token, before → after:

| N | k live | a dead | before | after | Δ |
|---|---|---|---|---|---|
| 1 | 1 | 1 | 0 | 0.4055 | +0.4055 — the reported case; dark → cueable |
| 2 | 1 | 1 | 0 | 0.4055 | +0.4055 (journal + note, the note revised) |
| 2 | 2 | 1 | 0 | 0 | 0 — §12's "left alone" case, still left alone |
| 3 | 1 | 1 | 0.2231 | 0.6931 | +0.4700 |
| 100 | 1 | 1 | 3.2387 | 3.9220 | +0.6833 |
| 100 | 10 | 2 | 1.5404 | 1.7047 | +0.1643 |
| 14,000 | 1 | 1 | 8.1607 | 8.8537 | +0.6931 |
| 14,000 | 24 | 5 | 5.4884 | 5.6773 | +0.1889 |
| 14,000 | 574 | 10 | 2.5246 | 2.5412 | +0.0166 |

The shape: a rare token with one dead twin gains at most `log 2` ≈ 0.693 cue units at any
scale, and a common token barely moves. So the change is **largest exactly where the bug
bit** — the small store, the rare word, the revised memory — and is noise on the words that
span a 14,000-memory index. That is the opposite asymmetry from §12's bug, which grew with
the store.

**On the live store this MOVES OUTPUT, and by an amount this session cannot read.** `a` is
the number of archived-or-superseded rows still sitting in `doc_tokens`, and the owner's
store is off-limits here. It is not zero: the migration archives rows (`tools/migrate/
apply.ts`), sleep's dedup and prune archive, `schemas` fades, `self` regrows episodes.
`counterparts verify --dir <store>` now prints that population on its own line — *indexed
but not live (archived or superseded)* — so the owner reads `a` before deciding anything.
**Bench re-run: NEEDS-OWNER** — the #25/#28 bench needs a copy of the live store and cannot
be run from here, and unlike §12 this change cannot be argued bit-identical at N=14,000.

**The fix is PROSPECTIVE, so it ships with its own migration.** `archive` and `supersede`
keep the invariant from here on; the rows that went dark before this change are still in
the index. `rebuildCache` would clear them and drop every paid vector box 3 holds on the
way — ~13.9K on the owner's store, and master records that figure two ways (13,862 and
13,868), which is the claims auditor's to settle rather than this note's — and
`counterparts verify --rebuild` refuses outright while box 3 holds any, so a rebuild is not
a repair the owner of a real store can actually run. So the migration is
`Store.pruneDeadIndex()` / `counterparts verify --prune-index`: it diffs box 3's indexed
ids against box 2's live rows and deindexes the difference, touching no embedding. Same
shape and same reason as `backfillLengths`, which exists because the v2→v3 lengths were
derivable and a `resetCache` would have cost the vectors. It is NOT run at open — an
instrument writes nothing at open, and a write at open takes the write lock — so the owner
runs it by name, once.

**Left alone, deliberately, and with the reason corrected.** `embeddings`. A vector cost a
paid network call and box 3's float layout is being rewritten in the same night's work, so
`deindexDoc` drops tokens and lengths only. The reason first written here — "nothing reads
a dead row's vector" — was **wrong**, and the paragraph above records what the measurement
found instead. Two further tables this rule does not reach, both inert rather than wrong:
`ranking` keeps the dead row (keyed by id, read per-id by callers that already iterate live
rows), and `rebuildCache` does not carry a dead row's vector forward, because a rebuild
reproduces the live index — an archived row keeps its vector until the next rebuild.

**THREE index readers lose their archived hits**, and this is a real cost, not a rounding.

1. `cli/removal.ts`'s contamination scan (`store.search(body, 20)`). The removal probe's
   largest residue surface is unaffected — the archived VERSION files under `versions/`
   were never indexed at all — but a removed memory's archived sibling will no longer be
   listed as contamination. The honest repair is a residue scan that reads canonical prose
   rather than the recall index; filed, not worked around.
2. The dashboard's **search view** (`web/views.ts`). Note the seam this opens: the
   dashboard still reports *"archived: N — held, not gone"* from `store.list`, while its
   search box can no longer reach those rows. No UI control offers archived results, so
   the loss is silent rather than a lie — but the two panels now disagree about what
   "held" means, and that is worth one line of copy.
3. **`counterpart.ts`'s `updates:` content-match candidate source** — `store.search(query
   .content, query.limit)`, with no archived filter of its own in `remember/updates.ts`. A
   declared `updates:` can therefore no longer content-match an archived or superseded row.
   It cuts both ways and both ways are small: a plain ARCHIVED match was already a dead end
   (`revision.ts` refuses it as `target-archived`), so losing it is an improvement; a
   SUPERSEDED head used to `resolve` forward to its live successor, so a declaration that
   quoted the old wording was retargeted and now has to match the new wording instead. It
   is a live behaviour change on the REVISION path either way, and belongs inside the G12
   argument rather than beside it.

**Named, not fixed** (from the same review, none blocking): two predicates state one
invariant — `rebuildCache` reads `archived = 1 || superseded_by IS NOT NULL` while
`pruneDeadIndex` and `recall/index.ts` read `archived = 0` alone; equivalent today because
`supersede` writes both and nothing else writes either, but that is scar §2.6's shape and
wants one helper. `archive` now does box-3 work between the box-2 commit and its event, so
a throw in `deindexDoc` loses the `store.archive` event for a row that IS archived — the
house pattern from `put`/`supersede`, widened to a method that did not have it. And
`verify --rebuild --prune-index` together lets rebuild win silently where a one-line
refusal would be clearer.

## 14. A chapter is delivered, and says it is a chapter — 2026-09-04

Owner ruling, `docs/LAUNCH-STATUS.md` §I14: keep chapters RECALLABLE, label them journal in
every result. Both halves matter. The filter was the obvious fix and is the wrong one — a
chapter about the lighthouse conversation may rightly come to mind, and a question answered
worse is not a safer answer. What was actually wrong is that an `epi_` row arrived from
recall wearing a memory's clothes: note #12 above measured one coming back `quiet` on a
question and footnoted on the ambient path, with nothing on the row or the line to say that
it is the first-person ACCOUNT a memory was made from, that it sits outside every sleep
phase (`sleep/types.ts#isJournal`), and that the physics printed beside it is recorded and
never acted on.

**The label is data plus one word, and it is nothing else.** No candidate is added or
removed, no score moves, no ordering changes, and the surfacing decision record does not
grow a field — `surfaceSetHash()` is `800a9a9421cd969f` before and after. That hash covers
field NAMES only, so it is evidence that the record's SHAPE did not move and not evidence
that no value did: `bytes` moves on every turn that delivers a chapter, and `surfaced` /
`footnotes` move on a budget-tight one (see the delta at the end). The three doors:

- `render.ts` — `Resolved.journal` and `FRAMING.journal` (`"Journal:"`), in front of the
  content in BOTH tiers, and outside `clip()`. The label is what tells a reader the line is
  not a memory, so it can never be the part the byte budget eats; a line that does not fit
  is dropped whole by the trim order, where that decision belongs.
- `mcp/deliberate.ts` — `journal: boolean` on `Recalled` and `BoundedMemory`, glossed once
  in the payload (`JOURNAL_GLOSS`) so the flag is not a bare boolean the reader has to
  guess at, and claimed in the tool description (`tools.ts`) where the calling model reads
  it. `kind` stays PHYSICS kind: a chapter is usually `kind: "self"`, which is exactly the
  ambiguity the boolean resolves rather than overwrites.
- `cli/commands.ts` — `[journal]` beside the tier, with its own legend line.

**The predicate is `ProseDoc.type === "episode"`**, the same field `isJournal` reads off the
row. Read at render time from the doc that is already in hand, so nothing was added to
`Candidate`, `CandidateVerdict` or the decision record to carry it — which is the whole
reason the hash does not move. The model is the dashboard's, which has flagged the row in
prose since #33 (`dashboard/web/views.ts`, `MemoryDetail.journal`); this is the same
sentence at the doors that had not learned it.

**The wake has TWO doors, and the first draft of this note only found one.** The scanned
lanes come from `self/identity.ts#scanActive`, which lists `type: "memory"` and nothing
else, so a chapter cannot reach identity, craft, threads or hints however it is shaped —
identity band, promoted, `unresolved`, skill-kind, maximum salience. `test/self.test.ts`
builds one of each and asserts none arrives. That much was true, and it is the tripwire for
the day that one filter moves.

**The horizon lane is the other door, and it was OPEN.** Found by the adversarial review of
PR #70. `req.horizon` never goes through `scanActive`: `briefing.ts#selfRenderer` fills it
from `prospective.horizon()`, which walks `store.list({ archived: false })` — every row
type — and `derive()` excluded only `kind: "skill"`. So a chapter carrying a content date
rendered in the wake as a thing about to happen. Reproduced end to end, with `at` inside the
chapter's own window, on a hermetic store: `Arriving: - 2026-09-05 (of 2026-09-10) · ## the
lighthouse conversation`. It is reachable on the live store — 224 migrated episodes carry
`happenedOn` and `learnedOn`, are `kind: "self"`, and were given a claimed salience floor —
and #67's `repair-dates` would widen it.

**And the fix there is a FILTER, not a label**, which is the one place in this branch where
the ruling's "label, don't filter" does not apply: a chapter's date is the day it was
LIVED, so "Arriving" is a category error about it no matter what word sits in front of the
line. `DerivableMemory.journal` and a `"journal"` `DeriveReason` refuse it in the predicate
rather than at one caller — `derive` has seven call sites in `prospective/index.ts`, and a
filter at one of them is a rule that holds where somebody remembered it. Tested at the
predicate (`test/prospective.test.ts`, including the negative control: the same row with
the flag off IS prospective) and end to end through the real composition root
(`test/seams.test.ts`).

**Still open, filed rather than fixed.** `self/identity.ts#enumerate()` has no type filter
either. It is closed today only because no writer gives an episode the identity band or the
protected flag — which is a fact about the writers, not a property of the enumeration.

**The one value-level delta, named.** A labelled line is 9 bytes longer ("Journal: "), so a
turn that delivers a chapter AND lands within 9 bytes of `BUDGET_BYTES` trims one more item
than it used to. That is recorded in `trimmed` like any other trim. Measured on the
fixture: the same turn renders 225 bytes before and 234 after.

## 15. A second embedder, and what the shipped fusion does with it — 2026-09-23

The C1 trial ran recall end to end with a local static table (potion-base-8M) wired in
the embedder seat, on a seeded store, against lexical-only. Nothing in this module
changed. What it learned belongs here because the finding is about this module's
tunables: at the shipped `SEMANTIC_SEED_FLOOR`/`SEMANTIC_WEIGHT` the static channel is
**near-inert** — no delivery gained or lost on either path, though lexical items per
turn do move (2.90 → 2.80) — because its cosines rarely clear 0.45 and a scaled
contribution of at most 1.0 is small beside a rare cue's informativeness. The raw ranking
is good (paraphrase MRR 0.40 against lexical's 0.17). The two recall paths answer the
tunables differently — the deliberate path (the question's own vector) gains most and is
hurt by floor 0; the per-turn path (the lagged cue) gains less and is not. INTERFACE-GAPS
§8 carries both grids and the proposed shape (per-identity, per-path floor/weight, keyed
by the cache's new tag).

## 16. The retune: a floor and weight per embedder and per path — 2026-09-23 (night)

The static table became the primary embedder, and §15's finding — the shipped pair makes
it near-inert — became a table: `SEMANTIC_BY_IDENTITY`, keyed by the identity box 3
records, split by path. `activate` chooses by `recordedIdentity(store)` — the file's tag,
read fresh (`Store.rankingIdentity()`) — and by whether the semantic input is the caller's
own `vector` (inline: the deliberate MCP ask) or the worker's `hits` (lagged: the hook's
per-turn cue), and reports the choice on `ActivationResult.semantic`; the recording path
puts it on the ring as `recall.semantic.tuning`.

**What the measurement said, in one line each** (`docs/research/…`, "the retune"):

- The deliberate path wants a LOW floor and a HIGH weight (0.15 / 6): the ranking is of
  the question itself, so what a low floor adds is mostly the right memory — 11/30
  paraphrase targets against lexical-only's 6, nothing lost.
- The per-turn path wants TODAY's weight with potion's floor (0.05 / 1): its cue may be
  about the previous subject, and the topic-changing arm shows the weight is what pays for
  that — at weight 6 a changed topic loses its target and gains ~26 stale items; at weight
  1, 9.8/30 on topic (lexical-only 8.4–9.0) for 1.2 stale items over 40 pairs.
- An identity with no entry — static-retrieval, an unknown table, a store with no tag,
  Voyage — behaves exactly as before (the confirmation run's static-retrieval table row
  equals lexical-only on every delivery; a Voyage-tagged store through `activate` is
  pinned equal to the defaults by a test).

**Two things the review taught** (and the fixes): a lagged row is never ranked, so a row
ranked under another model must be dropped where it is LOADED (`other-model`), not where
a ranking would have been refused; and an identity snapshot taken at open is wrong for a
handle whose open lost the lock, so the identity is read per activation.

**What was not changed:** `SEMANTIC_TOP_M` (8) stays global; the gate's bars and floors
stay as calibrated on the lexical channel; nothing in the decision record's hashed field
set moved (`ActivationResult` is not the decision record).


## 17. Mood-matching, and emotion reaching the turn gate — 2026-09-26 (emotion part A)

Owner decision 4 (2026-09-25/26): when a person's current feeling is known, memories that
carried a matching feeling for that same person come up more easily; the other person's
matching feeling gives a smaller lift. CONTRACT guarantee 18 states the rule; this is how
it was built and what was decided along the way.

- **Where it folds in.** Beside `gatedSal`, on the candidate's `sal` — the number the gate
  reads only after hard gate (a) (uncued is dark) and hard gate (b) (the absolute floor).
  `modulate` lowers the RELATIVE bar by `SAL_BAR_WEIGHT × 2 × lift`, so a fresh same-person
  match at strength 0.9 (lift 0.27) faces a bar ~27% lower; the cross-link at 0.1 moves it
  ~9%; the same match a month later (softened to ~0.22 of its strength) ~6%. In the two
  absolute regimes nothing moves. `activation` is never touched, so the candidate set is
  the same with and without a mood — `emotion.test.ts` builds the same turn with the mood
  switched off and compares every activation.
- **"Current" = recorded in the last 3 hours** of the STORE's clock (the clock `created_at`
  was stamped with; `Recall.now` is the latency clock and is not used), at strength 0.3 or
  more. Not "this session": feelings carry no session id and the table is not to change
  in this part, and a session that runs past three hours has usually moved on from how it
  started. One indexed query per turn; with no mood, nothing else is read.
- **A feeling inside the window is the mood, not a match.** Otherwise the note written five
  minutes ago matches its own feeling — and session dedup would not catch it, because it
  was never surfaced.
- **Blends match as both cores** (`coresOfFeeling`; by valence since the wheel v2, §23): tender (sad + happy) matches a sad mood
  and a happy one.
- **Per candidate: one batched read** (`Store.feelingsOn`), only for CUED candidates, only
  when there is a mood, inside the latency budget.
- **`moodMatched` joined the durable decision record** — how many admitted memories the mood
  had lifted. It moves the surface set (G15); the parallel run whose ratings that protected
  ended 2026-09-21, and the mechanisms views need a durable count to show the mechanism
  firing.
- **G10 and the affect flag read intensity.** When the turn carries first-person feeling,
  `gatedSal` reads the emotional dimension as the memory's intensity (the stronger of its
  score and its recorded feelings); otherwise 0, as before. The affect flag's "charged"
  test uses the same intensity against `AFFECT_MIN_EMOTION = 0.7`.

**Unmeasured.** Every mood tunable is a working default with a reason, not a measurement;
the recall bench has no feelings in it yet.

## 2026-09-26 — a cued use is organic

`resolveUse(…, { cued })` passes through to `store.reinforce`: a use of a loud candidate
recall surfaced on the turn's own cue (`reference.ts`'s `quoted`) is a RETURN even while
the memory is showing in the wake's hints lane (physics §5.11). An id the model expanded
may have been read off the wake, and there the display decides.


**Tightened after the review of #251 (2026-09-26, working default).** "On the turn's own
cue" is now literal. `resolveUse` passes `cued` on only when the gate state's `surfaced`
record for that memory is from THIS turn (`surfaced.turn === state.turn`).

Surfaced earlier in the session, the quote may have come off the wake, so the display
decides. The review saw a wake-shown memory, once surfaced by any cue, count every later
quote as a return.

## 18. Hops and the cut — 2026-09-28 (association build 1)

Working defaults, held lightly; the association side is `associate/NOTES.md` §13.

- **Hops are in neither half of `cueFraction`.** They sat in the denominator, which
  was meant to push a candidate away from the loud tier and could also take it away: a
  neighbour's contribution larger than a well-cued memory's own cue dropped it under
  `MIN_CUE_FRACTION` and footnoted it. A hop can now neither buy nor revoke the loud
  tier; gate (c) is decided by the conversation alone: `(cue + semantic) / (cue +
  semantic + arrival)`.
- **Salience ranks the cut.** The cut to `MAX_CANDIDATES` ranked on activation alone,
  before salience, feeling or mood touched anything — so a salient memory ranked 25th
  never met the lowered bar that would have let it in. The cut now ranks by activation
  over the gate's own bar factor (`salienceRank`: `1 − SAL_BAR_WEIGHT·(2·sal − 1)`,
  with the turn-gated emotional dimension), so it keeps what the relative bar would
  admit first — and only where the gate will modulate: on a cold-start store, or a turn
  whose cued sample (`cue + semantic > 0`, at most `maxCandidates`) is under
  `MIN_BACKGROUND_SAMPLE` or has no spread (sd 0), the bar is absolute, so the cut
  ranks by activation alone there (cold start stays stricter). Chosen over raising the cut because a bigger cut changes the turn's
  background (more weak candidates, lower bars) for every turn, while ranking changes
  only which 24 get there. Mood's lift is not in the key: it needs the feelings read,
  which stays after the cut. What the cut left out is counted (`dropped` on the
  decision and its durable row) — never a silent cut.
- **The decision record carries `spread`** — seeds, expanded, stop, depth, computed,
  and `landed` (on candidates the cut KEPT) — and `dropped`, both added to `RECALL_DECISION_FIELDS` the way `moodMatched`
  was (the parallel run that froze that list is over).

## 19. Links change what comes to mind — 2026-09-28 (association build 2)

Working defaults, held lightly; the association side is `associate/NOTES.md` §14.

- **Quiet pointers** (associate INTERFACE-GAPS §1, answer (b)). A memory only links
  reached may join the quiet tier: handed to the gate when what arrived is at least
  `LINK_POINTER_MIN_FRACTION` (0.05) of the strongest seed's activation, shown in slots
  of its own after the cued footnotes (`LINK_POINTERS_MAX`, 2), labelled `Linked:`,
  footnote tier only, behind confidentiality and dedup like anything else, and recorded with
  `via: "link"` on its verdict and in the session's gate state (the `surfaced` row's
  `value` column — no schema change). Its activation is what arrived. (The first build
  capped it at a quarter of the strongest seed; the review of #281, finding 4, found that
  the gate ranks and admits pointers by their anchored sum and never reads the capped
  number, so the cap bound nothing and was removed. A real bound, if live use shows a
  need, caps the anchored sum in the gate.) Hard gate (a) is CHECKED for this one lane
  rather than structural (CONTRACT §5 G5).
- **The anchor** (after the bench). A pointer is shown only when the activation that
  reached it FROM MEMORIES THE TURN SHOWS is at least that same fraction of the strongest
  shown memory's. The first rule, without it, showed 63 pointers over 40 bench turns and
  1 was relevant: most were carried by seeds the gate then turned away, so they sat in
  the render with nothing visible to complete. With the anchor: 32 over 20 turns, still
  1 relevant — **still noisy on that store**, whose links are demo links and whose labels
  are narrow phrase matches (a pointer to an associated but unlabelled memory counts as
  irrelevant). The pattern-completion fixture (a target sharing no words and no meaning
  with the query, reachable only through a link at 0.5 — about five co-uses — from a
  memory the query finds) recovered 6 of 6 in both the lexical and the semantic arm,
  with no one-co-use distractor and no other pointer riding along. Whether pointers earn
  their slot is measured live: `spread.pointersShown` on each `recall.decision`, and
  `pointersExpanded` on `recall.credit` (the pointers a reply went on to expand, which
  also credits them — a pointer `trains`). Doctor's Association line says both. The
  lever is on or off, not the number (review of #281, decision A): the fixture's link
  passes w/8 = 0.0625 of the strongest seed, so every fraction that keeps it (≤ 0.0625)
  keeps 22–32 bench pointers, and every one that cuts them much loses it; the bench's
  pointers are 8 hub memories (a self-belief cluster and three chapters) shown again and
  again. `LINK_POINTERS_MAX: 0` is a clean off switch. The owner decides on or off.
- **Seeds are the top `SPREAD_SEEDS`** (24) candidates, words and meaning, ranked the way
  the cut ranks them; a seed receives nothing, so hops lift only candidates past the
  seeds (associate NOTES §14 says why, and what it costs).
- **The hop ceiling.** A candidate's hop score is at most `HOP_CEILING` (1) × its own
  cue + semantic: however many paths reach it, links can at most double what the
  conversation gave it. It bound on about one modulated candidate in ten on the bench.
  `hopsCapped` is on the turn's `spread`.
- **The turn's `spread`** now also carries `linkOnly`, `pointerCandidates`,
  `pointersShown`, `pointersUnanchored`, `hopsCapped`, and `waiting` when the node
  budget bound — all inside the one `spread` field of `RECALL_DECISION_FIELDS`, so the
  field list did not move. Since the review of #281 (finding 5) the durable row's
  `footnotes` entries also carry `via: "link"` on a pointer, inside the existing
  arrays, so which footnote was one survives the gate state's pruning.

## 20. A memory's standing — 2026-09-29 (contradictions)

`standing.ts` turns the pair rows into a qualifier in front and a pointer after
(`Resolved.standing`), composed outside the clip so the budget never eats the part that
says a memory is not current. One indexed read per rendered id, memoised within a build
(the trim loop composes more than once). A pair closed through another (`via`) and a
withdrawn one say nothing. The corrected label is seen only by id: an archived memory
never surfaces. `deliberate.ts#expandHandle` shows a superseded row asked for by its own
id as itself, with `replaced by` — the display path only; `store.resolve` still forwards,
and a use of that row is not credited (the credit pass refuses archived rows).

## 21. A chapter and its copy, one result — 2026-09-30 (U13)

The U13 session saw every chapter twice in deliberate answers: the `epi_` row and the
untitled self-kind copy `self/` ingests from it, two of about eight slots in all six
questions. Lateral inhibition did not catch the pair because it runs only on ADMITTED
candidates; a pair below the turn's bar reached the deliberate dim tier as two rows, and a
titled chapter against an untitled copy can fall under `NEAR_DUPLICATE` anyway.

- **Where**: `activate.ts`, after scoring and before the cut — the step the ambient turn and
  the deliberate ask share, so the two agree and the freed slot goes to the next candidate.
  The gates are untouched. The link is read off box 2's own columns (`journalCopyOf`:
  `type: "memory"`, `source: "episode"`, `origin_ref`), so the scan pays no prose read.
- **Which row**: the chapter (the brief's working default: it has the title and the
  `Journal:` label). It is scored as the pair — the stronger half of cue, temporal and
  semantic, arrival from the chapter's own strength. A pointer never re-opens the pair.
  Flipping to the copy is one line in that block.
- **Credit**: `Recall.resolveUse` credits the chapter and then each live copy
  (`MemoryFilter.originRef`), same tier, same once-a-day rule per copy, the copy's own
  `trains` respected; a copy's `recall.credit` event carries `via: "chapter"`. The
  chapter's own credit is recorded and never acted on (it is outside decay); the copy's is
  the one that moves physics. SCOPED (review of #293, S4): only for a chapter this
  session's gate state holds — recall showed the pair. A chapter used off the wake or the
  `chapter` tool credits itself only, as before (forwarding those would make copies fade
  slower than they used to). A chapter read through the deliberate ask leaves no gate
  state, so its use credits the chapter only; a copy listed on its own there used to earn
  that use — the one place a copy now earns less.
- **The pair's other halves** (S1, S2): the higher salience of the two, either half's
  mood lift (the copy carries `proposal.salience` and most stamps), and the copy's links —
  a hop to the copy lands on the chapter, and the copy seeds the spread beside it, since
  existing edges point at the copy.
- **The dashboard**: its ask view had folded the pair the other way since round 3 (the
  memory, with a "from chapter …" link). It now receives the chapter alone and shows it as
  a journal row; `pages/memories/fold.js` still links a copy whose chapter was not shown.
  (2026-10-09: `fold.js` and `/api/chapters` are gone; facts mode folds the pair itself.)

## 22. Recall by feeling, deliberate only — 2026-09-30 (U13 items 1 and 2)

U13: asked by feeling, recall answered with plumbing. Stamps only reweighted what the words
had found (`gatedSal` needs `selfFelt`, `moodLift` needs a cue and a mood); nothing let a
stamp NOMINATE a memory, and "moved" could not reach a memory stamped `moved` whose text
never says it.

- **Read at question time, not indexed.** The stamps are not folded into `doc_tokens`:
  that needs a reindex on every `addFeelings`/`retractFeelings` and on rebuild, and would
  leave every stamp already on a live store unreachable until a cache rebuild — a
  backfill by another name. `Store.feelingsLive()` is one scan of a small table, the scan
  `mood.ts` already pays each turn; the deliberate path has a 15 s budget.
- **One lane for both items** (`feeling-ask.ts`, then `activate.ts`). Item 1 is the pool
  filter: a question word a stamp answers to (its emotion word, aliases pointing at it,
  wheel core(s) — a blend under both — and the writer's own word, the coordinator's
  addition: `unsettled`, `validated`, `wistful` kept as `other_word`) names a feeling.
  Item 2 is the ranking: the pool's strongest memories by softened strength, top six.
- **Detection, after the review of #293 (B2).** The first cut ranked on any feel-word or
  wheel word, and the wheel is full of everyday words (`open`, `happy`, `moved`,
  `critical`): "what is the happy path for the importer" put six stamped memories ahead
  of the answer, and their cue raised the gate's relative bar sevenfold, dropping every
  answer the words found a tier. Now ranking needs a feeling word used about a PERSON
  (the look-back of `detectAffect`, widened two words forward for "what moved me"; "we"
  counts only beside a feel-word, so "where we moved the parser" does not); a feeling
  word followed by a determiner is a verb on a thing and names nothing; a writer's own
  word answers only when it is one word ("at the edge of something" made "something" a
  feeling word). A feeling named about no one still nominates, as an ordinary cue.
- **Out of the background.** The stamps' cue is `Candidate.stamp`; `gate.ts` samples each
  candidate's activation WITHOUT it, and a candidate only stamps reached faces the whole
  sample's bar. On an ambient turn `stamp` is absent and the gate is byte-identical.
- **Whose.** First person is the asker — the counterpart in its own `recall` (said so in
  the tool's description), the owner at the console's `ask` (`DeliberateOptions.asker`) —
  EXCEPT the dashboard's Ask, which rewrites the owner's words into the counterpart's
  voice and so passes `--voiced` (asker `self`; review B1); `exact` keeps the owner's.
  Second person is the other one; the owner's names (`sleep#ownerNames`, injected through
  the turn: `recall/` imports no other core module) or "owner"/"user" the owner; "we", or
  nothing said, both.
- **Ranking.** The gate orders by activation and caps tiers (1 loud, 6 quiet, 5 dim), so
  the order is set in `deliberate.ts#answerQuestion`: vivid; the felt quiet rows, then
  the other quiet ones; the felt dim rows, then the other dim ones — felt rows by the
  softened strength that nominated them (the lane's order since §25), the rest of activation breaking a tie, exempt
  from the dim cap (review of #293, S3 and R2: the first cut put the felt rows above
  everything, and the second above the quiet tier, so a quiet text answer — the usual
  shape of a deliberate answer — landed seventh under six dim stamps).
- **The cut (R1).** The 24-candidate cut is taken over the rows the words and meaning
  reached, ranked WITHOUT their stamps, and every stamped row is appended after it, marked
  `pastCut` when only its stamp kept it, so the gate samples none of it. Before
  that, six nominations sat inside the cut, evicted six text rows, and moved the gate's
  background whenever the cut bound — which on a live store it always does.
- **Everyday phrasings (R3).** A feeling word followed by a possessive or "it"/"them" is
  a verb on a thing ("moved my parser", "I moved it to src"); a possessive near a feeling
  word is not a person feeling it ("is my build open", "my happy path test fails"); a
  feel-word followed by "like"/"that" is an opinion ("I feel like the test is flaky").
  `afraid` joined the wheel's aliases (→ `scared`).
- **Known limits.** "how does Katie feel about the move" names no person the store holds
  feelings for, so it ranks nothing. Wrong-core repairs kept the writer's word but not the
  core they named, and an alias kept the wheel word (`touched` → `moved`) — both answer
  through the alias table, not the original input. No stemming (a light one since §25).
  Item 3 (a feeling's journey over time) is still open. *(2026-10-09: item 3 is answered
  by meaning mode, #322, merged 2026-10-03, in 0.3.12 — outside this module, at the MCP
  layer (`mcp/meaning.ts`, mcp CONTRACT §6e): a person's, a project's or a feeling's
  chapters in time order, each with its feelings by whose, and page 1 keeps the turns
  where a feeling's valence changes sign.)*

## 23. The wheel v2 in recall — 2026-09-30

- **Mood-matching reads valence, not cores** (`mood.ts`). A person's mood is the
  valences of what was recorded for them in the window; a past feeling matches by
  `1 − |Δvalence| / MOOD_VALENCE_SPAN (0.5)` against the closest of them. Two things
  the core match got wrong: curious and confused (one core, opposite feelings) matched
  as one, and sad and uneasy (close feelings, two cores) never did. Blends no longer
  need special handling here. The weights are unchanged; it stays a light tie-breaker.
  The page's "so a low mood can't feed itself" is a rule here since the review of #301
  (M2): a low mood meeting a low feeling counts `MOOD_LOW_LOW_WEIGHT = 0.25` of its
  match. The faster softening of unpleasant feelings (physics `S_FEELING_NEGATIVE`)
  adds to it over time.
- **A stamp answers to its group's word too** (`feeling-ask.ts#feelingTokens`):
  "afraid" was an alias of scared on the first wheel and is scared's group now, so
  "when was I afraid" still reaches a memory stamped scared — as does a stamp of
  terrified or frightened. Every word a stamp answers to is ONE word: the wheel has
  phrases now ("caught out", "that's me", "at ease"), and "out" or "me" must not become
  feeling words for the whole store (the review of #293's B2 rule, applied to the
  wheel's own words).
- **Everyday words name a feeling only in a feeling's frame** (the review of #301, m1;
  `EVERYDAY_FEELING_WORDS`): close, content, settled, seen, caught, engaged, open,
  important, empty, sorry, familiar and a few more are read as a feeling only when a
  feel-word or a form of "to be" is one of the two words before ("felt close", "I was
  content", "am I sorry"). After "to be" only, a preposition next takes it back out —
  "are you close to done", "what was I engaged with", "is this familiar to you"; after
  a feel-word it stays ("felt close to Mike"). "I settled on the second option", "is my
  PR still open", "how close am I to finishing" no longer rank. A stamp still answers
  to the word.
  `dream/slices.ts` still counts these words as feeling words in a transcript (a light
  over-count of how "whole" a slice should come).
- **Sad's `wounded` group answers to "hurt"** (the page's name for it, `WheelEntry.label`):
  "when was I hurt" reaches stung and wounded as well as angry's hurt.
- **A mild positivity bias in the ranked lane, named** (m4): stamps rank by SOFTENED
  strength, and an unpleasant feeling softens faster, so among stamps of one recorded
  strength and age a pleasant one ranks higher as the weeks pass (at 30 days, 0.9
  frustrated reads ~0.13, 0.9 joyful ~0.28). That is the fading affect bias the
  softening was built for; a question that names the feeling ("when was I frustrated")
  pools only those stamps, so it decides nothing there.
  Since §25 a question that asks for the strongest or over all time ranks as recorded, so
  the bias applies only to an ordinary "when was I…".

**The lift, before and after M2** (fresh, strength 1, same person, `MOOD_SAME_WEIGHT` 0.3):

| mood → memory's feeling | before | after |
|---|---|---|
| sad −0.6 → lonely −0.6 | 0.30 | 0.075 |
| sad −0.6 → uneasy −0.5 / angry −0.7 | 0.24 | 0.06 |
| sad −0.6 → wistful −0.3 | 0.12 | 0.03 |
| sad −0.6 → calm, happy | 0 | 0 |
| confused −0.2 → bittersweet 0 | 0.18 | 0.18 |
| happy +0.7 → happy / warm | 0.30 | 0.30 |
| happy +0.7 → calm +0.5 | 0.18 | 0.18 |
| happy +0.7 → curious +0.3 | 0.06 | 0.06 |

## 24. A question about time, and where a result came from — 2026-09-30 (the continuity test)

Mike ended a ~/random session (an evening's notes and a chapter), opened a new one two
minutes later and asked "what do you remember from our most recent session?". The words
matched "session" and "recent" across every day in the store, the cap (24) filled with
other sessions' release work, and the evening never came back. With four or five sessions
at work that day, the new session also could not tell which result was whose. Brief:
`~/counterparts-notes/2026-09-30-continuity-brief.md`, items 3 and 4.

- **A cue, not a filter.** A person asks this plainly, so the plain question has to work;
  `recency-ask.ts` is a fixed phrase list plus a clock time, the shape of the feeling cues.
  An explicit `since`/`session` argument was not added: nothing yet asks for one.
- **In the adapter, beside the feeling lane's reordering, not in `activate.ts`.** The rows
  it adds are not candidates the search reached: they are what one session wrote, found
  by session (`origin_session`, a new `MemoryFilter.originSession` beside `originRef`)
  and by the session's directory (`coverage/#sessionsHere`). Putting them into activation
  would make them compete under a bar that is about words; leading the answer with them
  is what the question asked for. Activation, the gate and the decision record don't move.
- **Which session** (revised after the review of #302, MAJOR-2 and MINOR-2). The first
  round took the newest session with turn-ends here, which with several sessions live in
  one repo was often a sibling still at work rather than the one the person meant. Now:
  a named window ("this morning", "yesterday", "last night", "16:01–17:48", "at 4pm" as
  an hour either side) means the sessions here at work in it, by their `stop` turn-ends
  and pieces against the store's local clock; none at work then means no lead rather
  than a guess. Without a window, "the most recent session" is the one the wake's "Last
  here" line names, so the wake and recall agree; then the newest that ENDED (a
  `session-end`, or work that stopped before the asker's began); a live sibling last.
- **Lead or promote** (MINOR-1). Leading is right for "what do you remember from our most
  recent session?" and wrong for "the last time we used Postgres" or "what did we decide
  about the deploy today?", where the time words narrow a question about something else.
  The test is cheap: take out the cue, numbers and the words that ask nothing ("what did
  we do", "remember", "session"); if nothing is left, lead; if anything is, only the rows
  the search found too move up. The clock cue needs am/pm, "at" or a range, so "John
  3:16" is not a time.
- **Which rows.** What the session wrote in THIS directory (`origin_scope` when set),
  never a dream's or a reflection's (their `origin_session` is the session that launched
  the nightly run — MAJOR-1), never a replaced row; the chapter showed its LATEST chapter
  (MINOR-4) until 2026-10-01 and shows its FIRST since — or, for a named window, the first
  chapter dated inside it (`last-here.ts#chapterFor`) — and its copies leave the rest of
  the list (MINOR-5). Each row is read in its
  own try (MINOR-6).
- **Not with feeling** (MINOR-3). A ranked question about feeling (`feeling-ask.ts`,
  narrower since #301) keeps its strongest-stamp order and gets no recency lead; "how did
  I feel this evening" is answered by feeling. Chosen over ordering the lead by stamp:
  one lane deciding the order at a time is easier to read.
- **Provenance is a label** (`from`, CONTRACT §6c) read off the row. `origin_scope` was
  already set on memories; episodes now set it at birth too (`self/episodes.ts`, #300),
  so a chapter written before today says who and when but not where. A dream's or a
  reflection's row says what made it.
- **Not built:** recency for the console's `ask` (it has no directory), and provenance on
  the ambient footnotes (a footnote is a title; the brief asked for recall results).

## 24. A note from before the server knew its session (2026-09-30, the 0.3.10 release check)

In Claude Code the memory server learns its session only at the first `chapter` or
`session_end` (the lazy bind). Until then a `note` is filed under the one id every unbound
server shares (`types.ts#UNBOUND_SESSION`, "mcp"), and a recall's reader is that id too.
§23's `from` and the recency lead took it for a session: before the bind every such note,
any session's, read `from: "this session, …"`; after it, `"session mcp, …"`; and the lead,
gathering rows by `origin_session`, left out every note a session wrote before it bound
(on the throwaway check, all eleven of A's). The live store had 46 of ~430 authored
memories under the id.

- **In words it is nobody** (`handoff#sessionWords`): "a session that hadn't been
  identified yet", with the directory and the time; never "this session", whoever asks. A
  reader that is the unbound id owns no row. `coverage#sessionsHere` names no such session,
  and `chaptersBySession` skips the id (a chapter always binds, so that is a guard).
- **The lead takes them back when they can be no one else's** (`deliberate#preBindNotes`):
  written in THIS directory, inside the stretch the session was at work here (its turn-ends
  and held pieces), at a moment no other session — the asker included — was at work here.
  Two sessions side by side share the stretch, so neither gets the note; it is ranked as
  before. The label still says "not yet identified": the lead's reason is the window, not
  the row.
- **Not built:** nothing is backfilled onto the rows (the window could stamp them at the
  bind, but an inference written down reads later as a fact). Since 2026-10-01 (§26) a new
  note is filed under its session at write time, and an older one reads as placed by time.
  An unbound asker cannot tell its own live session from a sibling's; the lead already prefers the one Last here names.

## 25. Recall by feeling, round 2 — 2026-10-01 (lane 6)

Seen live on 0.3.10: "when was I afraid" came back thin (no stamp of the afraid group, 18 of
the uneasy core); "when did I feel ashamed or caught out" missed while the same question with
"uneasy" hit; "what have I felt most strongly" favoured the latest day (softened ranking, and
half the stamps were from one day); and feeling questions pulled in memories ABOUT the
feeling system — the wheel, the cores, the emotion research — because their words are the
question's.

- **Tiered matching** (`feeling-ask.ts#readFeelingAsk` → `FeelingAsk.cores`, `activate.ts`).
  Tier 1 is what the stamp answers to, as before (its word, group, label, aliases, cores, the
  writer's own word). Tier 2, on a RANKED ask only, is a stamp under a named word's HOME core
  (and a blend's second). Group words stay tier 1: "afraid" reaching scared is §23's rule and
  the asker named the group. A named-only ask ("the happy path") gets no tier 2: an ordinary
  cue does not widen to a core.
- **"An exact stamp still leads"** is held by the cue, not by re-ordering across the gate's
  tiers: a tier-2 nomination brings no more cue than the weakest tier-1 one, so it can sit in
  a higher gate tier only by its own words. Within a tier the lane's order (tier, strength,
  newer stamp) decides.
- **Reading a word.** An `other` whose own word is on the wheel ("sheepish" kept as the
  writer's word, which the v11 upgrade left as `other`) now reads as that word: its group,
  its home core. Wheel phrases are matched whole ("caught out" as two words in a row, before
  the everyday-frame rule could eat "caught"), and only with a person as its subject — right
  before it, or through a feel-word or "to be" ("I was caught out", "felt let down"), or
  joined to a feeling word ("ashamed or caught out"), and never with a preposition after it
  ("where I caught out of range errors" is not one). A stamp answers to the phrase as one token with a space, which no single question
  word can equal, so "out" is still nothing. `EVERYDAY_TO_WHEEL` is question-side only and
  small; it leaves out words a question often uses about a thing or a name (panic, hope,
  love, worry, pleased, joy, pride, curiosity — the B2 scar). The stemmer tries
  -iest/-ier/-iness/-ness/-est/-er and accepts only a stem in `STEMMABLE` (happy, sad,
  angry, lonely, proud…): "opener", "warmer", "closer" are about things. An everyday word or
  a stem names a feeling only in a feeling's frame — a feel-word in the question, or "to be"
  among the two words before ("when was I stressed", not "the endpoints I stressed"). A word
  the asker capitalised mid-sentence is a name, never a feeling ("a person named Joy") —
  unless it is on the wheel.
  The owner's name in the possessive is the owner only when it was written with an
  apostrophe ("Mike's", "James'"): "bills" and "marks" are never Bill or Mark. Beside a
  non-feel word it is a possessive, as "my" is.
- **Strongest** (`FeelingAsk.strongest`): a superlative feeling word ("happiest"), or most,
  ever, strongest, strongly, since, always, deepest, biggest, hardest, worst within two
  words of a feel-word or a feeling word ("felt most strongly", "what moved me most") — and
  never when the question says recent, recently, lately, latest, last, today, yesterday,
  tonight or now ("what have I felt most recently", "the most recent release"). Then the
  stamps rank by recorded strength, the newer stamp breaking a tie; otherwise softened, as
  before.
- **Item 3 — chosen rule: structural, not a topic list.** On a ranked ask, a row the stamps
  did not nominate and that no TOPIC word reached (`FeelingLane.noTopic`) is answered after
  every stamped row, whatever its gate tier, and before the plain dim rows. A topic word is
  a cue token with weight that is not a feel-word, a feeling word, a "most/strongly" word,
  a person word or a question-frame word (`QUESTION_FRAME`: wh-words, auxiliaries,
  determiners, prepositions, "times") — the cue channel has no stop list, so on a small
  store "when" alone would count. A word the asker capitalised mid-sentence is always a
  topic (`askedNames`; review of #310, where "how did I feel about Will" had put the Will
  memory fifth), so lower-case will, may, can and do stay function words; it, done and id
  are left out (IT, a to-do, a memory id). A wheel word is never a capitalised name ("when
  was I Sad", "I felt Sad"), and a question typed all in capitals names nothing (second
  review of #310). A row the calendar reached
  keeps its place. A memory with
  a stamp the question did not nominate counts as unstamped here. No blacklist of
  feeling-system memories: one asked about by a topic word ("what did we decide about the
  wheel") is answered as before.
- **Measured** on a copy of the 2026-10-01 snapshot (titles only, on the lane's PR): "when
  was I afraid" went from no stamped nomination (two text matches about fear and the cores
  first) to 6 uneasy-core rows first; "ashamed or caught out" from four dim chapters to 6
  rows stamped sheepish (the phrase's group); the Katie and yesterday controls identical row
  for row.
- **Known limits.** Tier 2 is topic-blind like the every-stamp pool: "how I'd treated Mike"
  nominates the strongest uneasy stamps whether or not they are about Mike, and the rows the
  words found follow them in each tier (§22's R2 order). "times I felt moved or sad": the
  quiet decoy that once led now follows the stamped rows (its words were all frame and
  feeling words).

## 26. Provenance at write time, and placed by time for the rows before (2026-10-01)

An inside view of 0.3.10 found most of a day's memories in one directory saying "a session
that hadn't been identified yet", even inside a recent block the lead had attributed to one
session.

- **At write time, by process** (`sessions.ts#sessionOfHost`, `server.ts#hostSession`). The
  host that launched the memory server is the parent of the hook that opened the session:
  the server records it as `hostPid` at launch, the hook as `opened.hookPpid`. One live
  record in this scope with that pid is the server's session, and a `note` (and a
  `recall`'s reader) before any claim uses it. EXACT OR NOTHING: no match (a host that runs
  its hooks through a shell that does not `exec`), or two live ones, leaves the note
  unbound as before. NOT A BIND: nothing is frozen for the process, so a `/clear` in the
  same host is found afresh, and `chapter` / `session_end` bind by claim as they did.
  Claude Desktop is excluded (one server serves every chat; it binds per call). Review of
  #311 added two conditions: the server's environment is Claude Code's
  (`hosts.ts#claudeCodeEnvMarker`), and the record OPENED (its `opened.at`, stamped at
  startup, resume, clear and fork) no earlier than `HOST_MATCH_SLACK_MS` before the server
  launched — so a crashed host's pid, reused by a stranger, matches nothing, and a record
  with no stamp time (an older build's) matches nothing either.
- **The rows before, placed by time** (`provenanceOf`'s `spans`): an unbound note inside
  exactly one session's stretch in its directory — §24's rule — reads "session a1b2c3d4
  (placed by when it was written)". Nothing is written back. The registry's `startedAt` is
  not a stretch (#307's reverted attempt: an idle tab opened early covered a sibling's
  note), so a first turn's note, before the session's first turn-end, stays unidentified
  on an old row; the write-time match is what fixes that going forward.

## 27. An alias in a question reads as its wheel word (2026-10-02, lane B)

- `feelingWord` reads a wheel ALIAS as the word it stands for, and the question keeps the
  word asked too: "fear" names `afraid`, so "when did the owner feel fear?" reaches a stamp
  of scared or frightened (they answer to their group's word), not only an `afraid` stamp
  — the 0.3.10 release check's follow-up. The same for thankful → grateful, touched →
  moved, anger → angry. No frame is needed, as for any wheel word.


## Confidentiality, frozen (2026-10-02, owner)

The confidential class (`store/marks.ts#confidentialByMeta`, CONTRACT §9) has no way in. No tool or entrance marks a memory confidential. Only a dream or reflection inheriting it from a source that is already confidential sets it. The owner's live store held 0 of 823 on 2026-10-02. The owner's ruling: freeze it. Keep the gates as they are, add no new plumbing for it, and don't treat it as a reason to block a review. The plan is to review it and remove it later. Privacy that matters is handled elsewhere today: directories opted out of Counterparts entirely, and the gate battery's credential redaction.

## 28. Shown, and not used (2026-10-09)

Recall predicts on every turn that what it shows will help the reply, and a miss left no
record per memory: the `recall.credit` row named what was credited (`ids`) and expanded
(`expandedIds`), not what was quoted but refused, or shown and ignored. The association
diagnosis of 10-02 could say the Hebbian path was nearly dark (`quoted` 0 and `expanded`
62 over the store's whole life), but not for which memories or which lane.

- **What is scored.** `Counterpart#creditReferences` takes every memory the session's gate
  state records as shown (loud, footnoted, or footnoted as a quiet pointer) after the
  session's `judged` mark. One is used when a reply this boundary expanded or quoted it:
  the resolver's uses before any refusal, because the prediction is "this will help",
  not "this will earn credit". The rest are shown and not used. The mark then moves to the
  session's newest recall turn, so each showing is scored once.
- **The mark** is its own gate kind (`judged`, ref `credit`, `session.ts`), written only by
  the credit pass. `setGateRecords` upserts row by row, so recall's save, which names its
  own rows, cannot drop it; `loadGateState` skips it as it skips `asked`. Not written
  under observer.
- **The row** carries `shownLoud`, `shownFootnotes`, `shownPointers`, `unusedLoud`,
  `unusedFootnotes`, `unusedPointers`, `shownNotUsed` (up to 64 ids, oldest showing first),
  `shownNotUsedTotal` and `judgedThrough`. Footnotes are the cued ones; a pointer counts
  as a pointer only. `probe-oq4` sums the lanes into a hit rate over the rows that carry
  them. The per-memory read is `probe.ts#probeMemoryHits` (2026-10-10, Hawkins 2a, Mike
  asked): `shownNotUsed` joined to the session's `recall.decision` rows, per memory and
  per lane, a memory in a session as the unit. A session with no scoring row, or whose
  list was cut at 64, is left out and counted rather than read as hits, and so is a
  showing past the session's highest `judgedThrough` (`unjudgedShowings`: its reply not
  read yet; review of #373). No CLI, dashboard
  or doctor reads it yet. Lightly held (b2+f8): ignoring is measured first; if anything
  acts on it later it lowers how readily a memory surfaces, not its strength. Decide
  after the ~10-14 check-in.
- **Measurement only.** No strength, threshold or ranking reads it.
- *Choices and residuals:*
  - A showing is scored at the first boundary after it. One opened at a later boundary is
    counted once as not used (its own) and once as used (the later row's `expandedIds`):
    the score is of the reply it was shown for.
  - A boundary whose slice holds no reply and no expansion scores nothing and leaves the
    mark (review of #329): a capture that failed or found nothing new is not a reply
    that ignored what it was shown. Its showings wait for the next boundary that read a
    reply.
  - A session already open when this build arrived has no mark, so its first boundary
    scores everything that session showed (at most `MAX_SESSION_RECORDS`, at most 64 ids
    on the row). One over-count, toward more misses.
  - A mark that cannot be read scores from the session's start; one that cannot be
    written is scored again next time. Both over-count misses, never under-count.
  - On a `budget-exceeded` row a quote may have gone unchecked; a reader should leave
    those rows out.
  - After a gate reset (`recall.gate.reset`, an unreadable scalar row) the session's turn
    count starts again at 1 while the mark may sit higher, so its showings go unscored
    until the turns pass the mark: left out of the rate, not counted as hits. Rare, and
    the reset is evented.
  - A footnote can be used only by an expansion: it showed a title, and a title is not
    quotable (§9.2). The lane split keeps that from reading as a worse prediction.
  - Ambient recall only. A deliberate answer's memories (`asked`) are not in the gate
    state's `surfaced`, and are not scored.
  - Recorded only where the credit pass runs (INTERFACE-GAPS §9).

## 29. Below reach (2026-10-10, Group 1, g1a — kept minimal in this module)

Physics now has a line under which a memory is out of the working layer (`REACH = 0.15`,
review 03 C2). Ambient recall leaves it out:

- `activate()` takes `includeBelowReach` (absent on the ambient turn, its only caller; a turn
  with `feeling` set counts as deliberate). On an ambient turn the token top-K and the inline
  semantic top-K are PREFILTERED on box 3's ranking (`Store#search` / `nearestTo`'s
  `minStrength`, `cache.ts#reachJoin`), so a faded row takes no slot, and `recallable`
  RECHECKS the exact strength, which also covers spreading's landings and the temporal cue.
  `ActivationResult.belowReach` counts what the recheck left out (reported, not recorded).
  The lagged semantic cue (`Counterpart#noteSessionSemantic`) is prefiltered the same way.
- Outside reach altogether: chapters, their copies, handoffs, entity cards
  (`store/operational.ts#reachExempt`); the identity band is never below it.
- **Stale by one pass, named:** a memory revived since the last decay pass (a use, an open)
  still reads below reach in the prefilter until the next pass; the exact recheck passes it,
  but the top-K never offered it. Deliberate recall, which does not prefilter, finds it.
- `gatedSal` (G10): `sal()` lost its emotional dimension, so a felt turn adds `EMO_LIFT × I`
  (`salArm`), an unfelt one reads `sal()`.
- Softening reads `feelings.recorded_day` (`feltDay`), store v13.
- Untouched on purpose: the credit tiers and `resolveUse` (Group 1b), the mood weights (1c).

## 2026-10-10 — near-universal cue words are not looked up (Lane 0, scale review C4)

`activate` fetched every cue's postings, and a word in almost every memory has postings the
size of the store: the review measured `searchIndex` at 52% of a turn at 10x. A cue whose
`informativeness(df, storeSize)` is under `CUE_FETCH_MIN_IDF` (0.1 — a word in more than
~80% of memories) can stay a cue and fetch nothing; `ActivationResult.unfetched` counts
them (not a `RecallDecision` field, for `capped`'s reason). **It ships off (0).** Its own
evidence is a few percent of one rare word's, but its postings (up to `PER_CUE_FETCH`
near-zero candidates) were the gate's background: without them a thin turn drops from the
relative bar to the absolute one (`gate.ts#background`, `MIN_BACKGROUND_SAMPLE`). Measured
by the review of #368: a 40-memory store, "the garden tomatoes", 2 footnotes → 0; a prose
corpus with 4-word prompts, 5 of 120 turns showed fewer at 150 memories and 2 of 120 changed
at 400; sentence-length prompts, none. Re-enable after a recall-bench run on a store copy,
with a minimum store size. `storeSize` is `countMemories` now, not
the length of a list of every live id (16% of a 10x turn). Not done here, from the same
finding: persisting the alias index and indexing `feelings(created_at)` (a canonical index —
Group 1).

## 30. Mood weights to 0 (2026-10-10, review 02 C3)

`MOOD_SAME_WEIGHT` and `MOOD_CROSS_WEIGHT` are 0. Decided by b2+f8, 2026-10-10, lightly
held. Evidence from the old use metric (lifted memories used 1.3% vs 2.4%); re-test after
Group 1's engaged credit gives a real signal. The code in `mood.ts` is kept whole and its
tests run it at the old weights; with both at 0, `Recall#build` skips `currentMood` (the
per-turn `feelings` scan with no index on `created_at`).

## 31. `drewOn` — the third door, by the session's word (2026-10-11)

Built by the drewOn builder, 2026-10-11, from Mike's 10-10 direction, lightly held. #371's
matcher (rare title words in the reply) is parked; its tier is kept (`engaged`, physics
§5.5) and fed by an explicit field instead. What the build found:

- **The "shown" record is recall's, and the wake is not in it.** `surfaced` and `asked`
  gate records are per session; the wake's `self.briefing.shown` is per published bundle,
  so it cannot say which session read it. Wake ids come back `not-shown`; opening one still
  credits it. Loud ("Came to mind") lines show no id, so in practice `drewOn` names
  footnotes and recall answers; a loud memory is still credited by quoting it.
- **One boundary is one recall turn.** The ask's two answers (`session_end`, `chapter`)
  come in the turn the Stop opened, so the cap of 3 counts engaged credits in the gate
  state at `state.turn` today, and the two tools share it. A chapter appended mid-session
  after a new prompt gets a fresh 3.
- **The same-day lift crosses sessions.** #371 lifted only from this session's gate state;
  the common case for `drewOn` is a Stop in one session and an open in another, so
  `Store#reinforce` also reads today's `engaged` return row. Missed: an engaged credit whose
  return was refused because another return already counted that day.
- Watch at the ~10-14 check-in: the doctor's Credit line ("drewOn N credited of M named in
  K calls over 7 days") and the `not-shown` share in `recall.credit` rows' `refused`.

## 32. Ratings — every showing gets a score, and nothing acts on it (2026-10-14)

Mike's call, 2026-10-14, tracking only, lightly held. `session_end`'s `rated` field scores
what the session was shown, 0–3; `Counterpart#rateShown` writes one `recall.rated` row per
call (`ref` the session) and touches nothing else. What the build chose:

- **Lanes, ambient first.** `loud` / `footnotes` / `pointers` from the gate state, then
  `asked`, then `opened` — the MCP server's own per-session seen set (by-address opens, a
  question's answers, a `remember` result's neighbours), the set `remark` and `feelingsNow`
  already guard with. It is in-process: a server restarted mid-session forgets what it
  opened. The durable alternative is the session's `mcp.recall` rows (`path: "handle"`),
  which the reader uses.
- **Coverage counts from the previous rating, not the previous boundary.** The Stop hook's
  credit pass moves the `judged` mark before the model answers, so it cannot be the floor;
  the floor is the last `recall.rated` row's `turn` for the session. A boundary answered
  without ratings widens the next one's window. `asked` and `opened` are rateable but not in
  the denominator.
- **`drewOn` beside it.** Each rating says whether its id was named in `drewOn` in the same
  call or credited as drawn on at this boundary; ids named and not rated are listed.
- **Loud lines show no id** (§31), so in practice the loud lane is rated only when the
  model has the id from elsewhere.
- Watch: `counterparts probe-oq4`'s Ratings table — coverage per lane, the drewOn 2–3
  share, and agreement with the credit pass's used / shown-not-used.
- **Review of #492 (2026-10-14):** coverage counts footnotes and quiet pointers only (loud
  lines show no id; a loud id can still be rated); a rating's `drewOn` mark means credited
  as drawn on at this boundary, never merely named; a call whose every entry is refused
  writes no row, so it moves no window; the reader leaves out sessions from before the
  first rating row's date and says how many.

## 2026-10-15 — a chapter's use credits the summaries it folded, not all of them

- With one summary memory per chapter (self NOTES 2026-10-15), `creditCopies` forwarded a
  chapter's use to every live summary of the episode: one use of a 51-chapter session
  credited 51 summaries, which kept them all from fading (review of #504). Activation now
  reports, per chapter shown, the journal rows it folded that carried at least
  `FOLD_CREDIT_SHARE` (half) of the pair's match (`ActivationResult.folded`); the record
  step keeps them in the gate state (`folded`, kind `folded` rows in `gate_session`, no
  schema change, bounded with the chapter's surfaced record); `creditCopies` credits a
  summary only when it was folded into that chapter this session. Frozen full copies are
  credited as before. In the test: a sibling summary with a stray cue weight of 0.15
  against the chapter's 3.0 is not credited; the matching one (3.0) is.

## 2026-10-16 — "in the last month" rolls; "last month" alone stays the calendar month

- Lightly held. A benchmark question asked 2023-05-30 ("How many plants did I acquire in
  the last month?") was read as April plus the stretch, so facts from 05-06..05-25 fell
  outside. "The past week" already rolled (today-6..today). Now "in / over / within /
  during / for the last month", "the past month" and "past month" read today minus one
  calendar month .. today, no stretch; "the last / past N months" (digits or words, "few"
  is three) the same back N months. A day the earlier month lacks clamps to its last
  (03-31 → 02-28). Plain "last month" ("what did I buy last month?") is still the calendar
  month with the stretch — a guess about how people say it; revisit if questions say
  otherwise.

## 2026-10-16 — facts lines show the event date's weekday

- Lightly held. Recall's facts mode now prints "happened Mon 05-15" (a range "Mon
  05-15..Wed 05-17"; "for" on planned things too), so "what time did I reach the clinic on
  Monday?" can be matched without the reader working weekdays out. The weekday is the
  calendar date's own, no zone. Only that line: `shortDateWithWeekday` beside
  `shortDate` in `adapters/mcp/facts.ts`; learned dates, the time line, wake and
  footnotes are unchanged. Month- or year-only dates carry no weekday.

## 2026-10-20 — the title tail, and soft time words (an experiment)

- Done to help on benchmarks and product, lightly held, revisit: from the benchmark loss
  read (`~/counterparts-bench/research/loss-read-1020.md`, "RECALL" and fix-list #2, #7),
  with Mike's go via BENCHMARK. Nothing benchmark-only: a real session's Claude does not
  page either, and "lately" is how a person talks. Lands while 0.3.27's recall experiments
  are read (~10-22); it changes only deliberate facts answers, never ambient footnotes or
  meaning mode, so it does not muddy that read.
- **Why.** The biggest single cause of benchmark misses was a memory that existed and never
  reached the answerer: buried among 50–100 facts matches and lacking the question's
  category word ("What pet does Caroline have?": the guinea pig not on page 1 of 51). The
  same shape as F3 in `docs/WORKLIST.md` (the owner's 10-20 backup: the decisive memory
  stayed quiet), though F3 is the ambient path and this is the deliberate one.
- **Step 0, the rank probe** (zero model cost; the answerer's 134 logged facts queries for
  the 50 RECALL-tagged losses, replayed on scratch copies of the bench stores with the
  static embedder, at the question's clock). On today's master (with 10-19's stemming), not
  the harness heads the runs used, so single ranks differ a little from what the answerer
  saw, and the match is by id and folded earlier ids (approximate):
  - first call: 8 of 50 needed memories ranked 1–10, **17 ranked 11–30**, 7 at 31–60, 18
    not in the top 60;
  - over every logged call, a 20-line tail after the asked page would have put the memory
    in sight on **21 of 50** where its body never showed (10 showed with a body on some
    call, 19 neither).
  - With the soft words as well: 14 shown with a body, 20 more tail-only, 16 neither. Soft
    words alone brought 5 needed memories into a facts answer that had filtered them out
    (lme-gpt4_ec93e27f, loc-conv-49-138, -50-89, -48-158 into the bodies; -49-127 into the
    tail). The report's own example, loc-conv-49-122 (gastritis, "lately"), is NOT fixed:
    without the window the memory still isn't among the 19 matches — its words are
    "stomachache" and "gastritis", the question's "digestive", and meaning ranks it under
    the weak cut.
- **The tail** (`facts.ts#FACTS_TAIL_SIZE` 20, `FACTS_TAIL_TITLE_CHARS` 48, 80 since LC1 2026-12-10): the next
  matches after the page as `11. title · id · date [· faded]`, under `next 20, titles only
  (open any by id):`. The walk for near-duplicates goes 20 deeper, so `matched` has checked
  those too; order and pages are unchanged. Measured on bench answers: 1.7 KB for 20 lines
  (LoCoMo's long titles). Listed is not shown: not in `ids`, the seen set or the quotable
  record, so nothing is credited for being listed; the `mcp.recall` row keeps `tail` and
  `tailIds` apart for the ~10-27 check. Dropped first when room runs out, before any
  excerpt is cut (review of #544; it went after excerpts reached 60 before). Size and wording are for Mike's review.
- **Soft words** (`time-ask.ts#SOFT_WORDS`: lately, recently, these days, nowadays; "of
  late" left out for "because of late fees"; "most recent" left out — it names a session
  or orders a kind). Chosen design: a preference, not a fallback. The fallback ("past the
  window when nothing on topic is inside") would not have fired on loc-conv-49-122, which
  had 11 matches inside the week. In-week matches gain `FACTS_SOFT_RECENT_BONUS` (0.25) of
  the best score, after the weak cut, order only. A question that is only the soft word
  keeps the week as its filter.
- **Not built: same-session neighbours** (fix-list #3: with a hit, list its session's
  matching siblings as title lines — Overcooked 2 beside Zelda, Avalanche beside Sapiens).
  It overlaps the tail; build it only after the tail is measured (~10-27 live, and an
  answer-only bench pass).
- **Revert:** `FACTS_TAIL_SIZE = 0` turns the tail off; dropping `{ soft: true }` from
  `time-ask.ts`'s soft branch makes the four words filter the past week again (as
  "recently" and "lately" did). No store change.

## 2026-10-21 — the confidentiality gate is retired (G9)

- Boundary gate 1 (`confidential-withheld`) is gone from `gate.ts`, and so is its echo in
  the heads-win rule (a marked head no longer lets the earlier one show) and the feeling
  lane's nomination skip (`FeelingAskInput.owner` went with it). `Verdict` keeps the
  variant so old `mcp.recall` rows read; `Candidate.confidential` and `isConfidential` stay
  until the adapters that read them drop them. The recall stance (`owner`) is still
  recorded on the decision; it gates nothing here now.

## 2026-10-21 — the confidential leftovers removed

- `Candidate.confidential`, `isConfidential` and the `confidential-withheld` verdict are
  gone. An old `mcp.recall` row may still carry the string in `blockedBy`; its readers
  take any verdict name.

## 2026-10-21 — a project filter for ambient recall, built and OFF (wave 2 lane G, item 4)

Nothing in recall read `origin_scope`, so a footnote could show another folder's work. Design
§8 says work stays in its project, but that came from the wake's rule, and Mike has not said
anything about footnotes yet; the coordinator is asking him. So the filter is built behind
`RECALL_BY_PROJECT`, default off (CONTRACT §5 G21).

Measured on a copy of the 2026-10-20 corpus, from its recorded `recall.decision` rows (3,081
ambient turns that showed something; the session's folder is the one its own memories were
written in, known for 2,914):

- On, it would have removed 1,373 of 5,958 footnotes (23%) and 14 of 78 surfaced items,
  and 1,001 turns would have lost at least one.
- With ~/counterparts-site joined to ~/counterparts: 1,152 footnotes (19%), 11 surfaced.
- The largest crossings are ~/counterparts → ~/random (352) and ~/random → ~/counterparts
  (187). ~/random is the owner's notes folder about the same work, so a folder filter would
  cut that cross-talk unless ~/random joins the project. That is the fact to put in front of
  him with the question.

### 2026-10-21, later — Mike ruled: a slightly higher bar, reviewed after a week

"We could try a slightly higher bar, and review after a week." So the default is a lift, not a filter:
`CROSS_PROJECT_BAR_LIFT` 1.25 multiplies another project's work's admit and loud bars, after the floor, the way
`HABITUATION_BAR_LIFT` does (and the two multiply when both apply). The hard filter stays built and off.

Why the lift is plausible, from the corpus copy's footnote ratings (0–3): home work mean 0.94 (n=163), crossing work
from other folders 0.37 (n=38), crossing work between ~/counterparts and ~/random 0.70 (n=37), crossing
personal/craft 0.51 (n=111). Recorded decisions keep each footnote's activation but not its bar, so how many the lift
would have kept back can't be read off them; the decision row's `crossProjectLifted` says it from now on.

Known gap: the turn's project here does not ask the host's folder setting (recall has none to ask), so a joined
folder set off counts as this project's — the lift then does not apply to it. The wake gates it (self NOTES).

After review of #579: the crossing check is the wake's rule exactly — meta read once, a journal copy by
`meta.episodeId` as `workHere` reads it, the mark through `aboutMarkOf`, a revised skill's `craftBornDay`. So a
Desktop-chat memory marked `work` (its scope `claude-desktop:`, not a folder) is lifted in a folder's turn when it
is outside that folder's project — as the wake leaves it out of that folder's "Work here". (An unmarked Desktop fact
is not work, wake and recall alike.) `crossProjectLifted` counts what the lift kept below the bar; one of those might
still have lost to the footnote cap or the trim, and a loud→footnote demotion is not counted. Lift 1 is the same
turn as no check at all (`recall-by-project.test.ts`).

## 2026-10-22 — beliefs shown, and tags prime (wave 2 lane E)

What moved, all behind switches read at use (`harness compare --set`), each off a clean revert:

- **The beliefs slot** (`BELIEFS_IN_RECALL`, on; contract G23). A turn naming a subject shows its
  strongest beliefs above 0.3 in their own block after the footnotes. Kept out of `surfaced` on
  purpose: its showings are gate records of their own kind (`belief`), so the credit pass, rating
  coverage, habituation and the 47% / 18% footnote baseline of 10-19 read exactly what they read
  before. The decision row's `beliefs` (offered, shown, bytes) is what a read counts: how often
  it fires (`shown` non-empty), its bytes per turn, and, with the `recall.rated` rows' `beliefs`
  lane, how it is rated. `probe.ts` files those ratings under their own lane, so they never count
  as an `opened` one; its shown count is only what was rated (the showings are on the decision rows).
- **The loop, guarded.** The store refused every use of a belief (lane C, `a-belief`). It now opens
  one door, `Store#reinforce`'s `beliefSlot`, which only `Counterpart#useRatings` passes, for a
  `beliefs`-lane rating: a use at the rating's tier, once a lived day, as any memory. It never
  reaches support (the support arm reads `support`, not `uses`), and a belief about me or us is
  refused twice — by `Schemas#aboutMeBelief` before (`belief-about-me` on the row) and by the
  store on its `about` mark. Unrated, a shown belief is no glimpse; a belief is never in the
  co-used set or a shown-together pair (associations are a use's side effect for memories, not
  for beliefs).
- **Tags prime** (`TAGS_PRIME`, on). A second partner source through the link channel, at 0.1 a
  shared tag, half that through a concept edge. Every priming limit holds (it is the same channel).
- **Per-footnote priming flags** (the 0.3.27 read's ask). Each shown row's `primed` carries `tag`,
  `by` (the channel that gave most) and `top` (the source id that gave most along links or tags),
  beside the `lifted` flag it already had, so primed footnotes join to their ratings one by one
  and tunnel vision can be read by id. `primed.byTag` on the summary.

Judgment calls, lightly held: a habituated belief (rated 0 in two sessions) rests from the slot; the slot gives way first under budget pressure (it is the experiment
measured against the footnotes); a belief shows once a session (as a footnote does); the self
subject is never named by a turn (it has no name; the page is the wake's); a contested belief shows,
labelled `contested`; `drewOn` naming a belief is still refused `not-shown` (rating is its door).
Not run: a model night. What would be: two `harness compare` runs over Mike's 30 days and Dana's
meaningful week, `--set recall.BELIEFS_IN_RECALL=false` and `--set recall.TAGS_PRIME=false`
against the defaults, reading the slot's fire rate and bytes, the beliefs lane's ratings, and
`primed.byTag` with its footnotes' ratings.

## R3 — cue learning (2026-10-24, an experiment; switch `physics.CUE_LEARNING`)

- **What it is.** A turn that showed something keeps its own cue words (index terms, weights,
  df > 0 only — `buildCues` already drops a word the index lacks; never carried, never an
  ambiguous handle) in a `cues` gate record. A credited use of a shown memory (`resolveUse`:
  an open, a quote, `drewOn`, a rating 1–3) trains that showing's words to it, split by weight,
  `CUE_TRAIN_RATE` per full use; a 0 rating depresses (`cueDepress`, called by the rating pass,
  since a 0 never reaches `resolveUse`). The deltas ride back on `CreditResult.cues` and
  `Counterpart` hands them to `associate/` (recall imports neither it nor its table). A
  learned pair is read in `activate.ts` as one more cue: `w × share × CUE_PAIR_UNITS` cue
  units, `share` being the word's part of the turn (`cue.weight` over the turn's own
  unambiguous words' total, the split `cueWordsOf` trains with; 1 for a bare word), in
  `cueScore`, `bestCue` (or the doc cap zeroes a learned-only candidate) and `matchCount`,
  marked as training (id-addressed), never for a carried word or one under
  `CUE_FETCH_MIN_IDF`.
- **Which credits train.** Credited, or refused only for cadence (`already-credited-today`,
  recall's `already-credited-at-or-above`): five pings in five sessions train five times.
  Never `own-write` (the writing session on the birth day, physics' gate, not re-derived),
  `birth-day` (unknown writer), `ambiguous-handle-trains-nothing`, observer. Each showing
  trains a memory at most to its best share (`cuetrain` record, ref = the memory so a removal
  takes it): an open then a 3 trains once; a 0 after a 3 takes it back and depresses.
- **The deliberate path.** The question's cue words are kept beside its `asked` records
  (`noteQuestionCues`, ref `a<seconds>`); an open of an answered memory trains them. The
  search itself trains nothing (CONTRACT item 8, narrowed).
- **Why `CUE_PAIR_UNITS` is 6, not "about one rare word".** The loud tier's floor is absolute
  (4.5 cue units) and a bare one-word prompt brings ~1 unit, so at 1 unit no practice could
  make "ping" loud — the brief's own bar. Measured on the demo fixture: after one use found by
  a question and two by the bare word (w 0.79), 5 units gave 4.36 units (footnote) and 6 gave
  5.1 (loud). Revisit first if learning overrides the conversation.
- **The read follows the share (review of #613).** First built as a flat `w × 6`: one
  practised word was worth six rare words whatever else the turn said. Measured on the demo
  store after the same three uses (w 0.79): a 39-word prompt about the house (printer, tap,
  garage, dentist, library) that said "ping" once surfaced the ping memory LOUD at 13.4, cue
  fraction 1.0, first, ahead of the house memories it was about (7.1); a 36-word prompt about
  the dashboard did the same at 13.4. Read at `w × share × 6`, the house prompt leaves it below
  the bar at 2.5 (rank 8 of 17) and the dashboard prompt below the bar at 3.5; a bare "ping"
  (share 1) is unchanged, LOUD at 12.1 (test 1b). Symmetric with the training: a use's delta
  is split by the same shares. The known limit: the share only sees words the index holds, so
  a long prompt whose other words no memory holds still gives "ping" most of the turn — on a
  small store that is most words, on a store of thousands few.
- **Lifetime.** Cue records: the newest `MAX_SESSION_RECORDS` turns per session (bounded every 50 turns, `boundTurnCues`, so the record step is one write: the cue row rides in `saveGateState`'s transaction), and
  `clearIdleCarries` drops them on the 14-day clock (they are typed words, reduced to terms).
- **Step 0 (the 10-24 "one turn late").** Not a stale view: the jot's row, words and vector
  are written before the tool returns, hooks are fresh processes, and the next hook process
  finds the memory (test/cue-learning.test.ts, "step 0: a memory written in session A…"). The
  builder first named `CROSS_PROJECT_BAR_LIFT` as the cause; the live row contradicts it
  (review of #613): session bf46ebbb turn 6 has `crossProjectLifted` 0, so the ping memory was
  below even the unlifted bar (or cut, or not reached). A shape that fits the row: by its word
  alone, a memory whose word about six others share stays below the bar, fresh or
  mid-conversation ("step 0, a shape that fits the live row"). The likeliest reason turn 7
  differed: mid-conversation the meaning channel is the previous prompt's LAGGED vector
  (in-line meaning runs only on a first or stale turn), so turn 6's meaning was about turn 5
  and turn 7's about "ping". Unconfirmed: the durable row keeps no verdicts. What would
  confirm it: the `adapter.recall` rows' `semanticSource` / `semanticFromTurn` for turns 6 and
  7, and the two prompts. Not fixed here; cue learning lifts exactly this case (a practised
  bare word reads its pair whole, carried words aside).

## E3 — an unsettled pair competes (2026-10-24, an experiment; switch `recall.UNSETTLED_COMPETES`)

Retroactive interference, in real time (elegance check §4, Mike's go 14:47). The older of a
standing unsettled pair — the one `standing.ts` labels "Unsettled — may be out of date" — counts
at `activation × (1 − k · sim · fresh)` in a turn that also reached its newer.

- **Where in the gate, and why there.** After the floor AND the admission bar, before the loud
  tier: the loud checks and both rankings see the scaled number; admission does not. First
  built after the floor only (habituation's place), the reviewer's wrong pair — Ben's sister
  proposed as the newer state of Anna's — dropped Anna's below its bar (3.53 → 2.16 against
  2.20): a wrong proposal hid a true memory for the day, which is a filter, not a tie-break.
  So competition moves order and the loud slot, and a capped place when the tier is full ("A
  still shows when there's room"), never admission. Not in `index.ts` before the gate (like
  `headsWin`): scaling there moves the turn's background and every other candidate's bar.
- **Its bars are read at its own reach.** `barsFor` is leave-one-out over the raw sample, so
  the scaled candidate is substituted only after the bars are read.
- **Near-duplicates by words.** Two texts that differ by a word or two are a `NEAR_DUPLICATE`
  pair, and the gate always showed only the stronger. Measured on the test's one-word pair
  (blue card / green card): off, the older was the stronger and showed, the newer `inhibited`
  as its copy. First built, on, the reverse: the older did not show at all. The review's wrong
  pair one name apart (Anna's renewal / Ben's) showed that is a filter: a turn about Anna
  reached hers at 5.04 against Ben's 3.60, the full weight (0.4) took it to 2.02, and it was
  inhibited as Ben's copy. So while they compete the two members are exempt from the
  near-duplicate rule between themselves: both show, the newer first, the older labelled.
  Off, unchanged.
- **Tiers are not reordered across.** The weight orders within a tier and can cost the loud
  slot; an older that still clears the loud checks at its weight stays loud and renders
  before a footnoted newer, even when its scaled activation is below the newer's (review,
  Hartwell probe with the strong floor lowered: 5.74 → 4.42, loud, beside a 4.58 footnoted
  newer). Its label names the newer. A newer that clears the floor but not its own bar
  still presses, so the older can be weighed with no newer shown; the label still names it.
- **The newer must be really reached.** A stray common word reaches nearly every memory (the
  test fixture's common words reach nearly every memory at 0.16–0.25, under its floor), so a newer under the absolute
  floor presses nothing; a link-only pointer neither (`unsettledCompetition`).
- **`sim` floor 0.8, not the brief's 0.85.** The 10-24 corpus's eight proposals sit at cosine
  0.851–0.982, six at ≤ 0.88; from 0.85 those six would press by 0.4–12%, from the
  detector's own lower bar (`SLOT_LINEAGE_COSINE`, which every proposal clears) by 15–33% at
  k 0.6, and 55% for the 0.98 pair. `sim` is read from the two stored vectors, so it covers a
  dream's unsettled flag too (the same label); no vectors, no press.
- **k 0.6, fresh linear over 7 lived days.** Unmeasurable on the corpus (below), so the
  brief's middle. Lived days, the detector's own window unit.
- **Measured (the 10-24 corpus, read-only and a scratch copy).** In the eight proposals'
  unsettled windows (proposal → the night's answer, ≤ 1 lived day each, the vote pair closed
  through another settle) 322 turns ran; none SHOWED both members (the older alone once, the
  newer alone once). The three the dream undid: 50 turns in their windows, neither member
  shown — no turn where a wrong newer could have won. A probe replay on a copy (pairs put back
  to unsettled, each pair's titles and both together as turns, words only): both members
  admitted in 1 of 24 probes, the newer already first; no order changed at k 0.5, 0.6 or 0.7.
  The corpus keeps no turn texts or candidate lists, and by its end most members are faded out
  of reach, so this bounds the effect rather than measures it: on this store, rare and small.

## N1 — what stopped a memory, counted (2026-10-25, observation only; switch `recall.STOP_COUNTS`)

Shown per Mike-typed turn fell (~1.9 → 1.2–1.6) and the decision row said what showed, not what
each mechanism stopped; only the echo skip was attributable. Each `recall.decision` row now
carries, beside `echoSkipped`/`projectSkipped`/`crossProjectLifted`: `habituationCut` (below the
bar it faced, but past the bar without habituation's lift), `nearMiss: {margin, count}` (below
the bar it faced by less than `margin` of it, not counted under habituation or the cross-project
lift), `capped` (admitted past a tier's slots), `budgetTrimmed` (admitted, then cut by the
render's bytes) and `inhibited` (head wins, near-duplicates). `adapter.recall` carries the same
counts flat (the near miss as `nearMissCount`), `turn`, and `startedBy` (`person` / `host` / `unattended`, the prompt hook's own
`startedByHost` reading), so the week's question is one table.

- **Counted after the fact, from what the turn holds.** `stopCounts` reads the verdicts (each
  `below-bar` one carries the bar it faced, lifts included), the cross-lifted ids and the
  render's trims. No store read, no judgement. The test runs the same prompts through
  UserPromptSubmit and `deliverTurn` on two copies of one store, counting on and off: same
  stdout bytes, same ids in the same order, rows equal but for the five keys.
- **Belief/tag slot displacement does not exist, so there is no key for it.** The beliefs slot
  gives way first in the render (`TRIM_ORDER`) and never takes a memory's room; tags act through
  priming, which can reorder who holds a slot but does not lower how many show.
- **The margin, 0.1 (relative to the bar faced).** A relative margin because every candidate
  faces its own bar (leave-one-out, salience-modulated, in floor units that move with store
  size). Measured on a replay of the 10-18..10-25 turns (1,782; 648 a person started) over a
  copy of the 10-25 snapshot, gate state cleared: ~23 `below-bar` candidates a person turn,
  ratio activation/bar p50 0.58, p90 0.83, p95 0.90, p99 0.98, no knee near 1. At 0.1 the band
  is the top 5% of misses: 0.98 a person turn (375 of 648 turns have one), the same order as
  what shows, so a fall in shown that is really the bar moving shows up as a rise here. 0.05
  (0.48/turn) is thin for a week's read; 0.2 (2.5/turn) is mostly memories no small bar move
  would show. Narrower than either lift (habituation ×1.5, cross-project ×1.25).
- **The replay's other numbers (person turns, per turn):** echo skipped 1.43, near miss 0.87,
  cross-project lift 0.28, habituation 0.26, inhibited 0.12, capped 0, budget 0; shown 0.71
  (lower than live's 1.2–1.6: the store is the 10-25 one, not as each turn met it — later
  ratings habituate, later fading — and the echo set is every write of the session, compactions
  ignored). On this replay, the caps and the byte budget stop nothing.
- **Review of #625.** A habituated memory of another project that either lift alone would have
  kept back (at the defaults 1.5–1.875 × its plain bar) was counted twice, in `habituationCut` and
  in `crossProjectLifted`; it is now the cross-project lift's alone, so the counts partition the
  `below-bar` verdicts they name. And the count runs guarded: a throw in it leaves the row without
  the five keys (as off) and rings `recall.stopcounts.failed`, rather than reaching the adapter's
  guard and costing the turn its recall.

## PP1 — see-also from named ids (2026-10-29, an experiment; switch `recall.SEE_ALSO_NAMED_IDS`)

**Reverted 2026-12-15 (WK3, ROADMAP): the switch is off by default.** Days 69–85: 21 see-also'd
rated, mean 0.52 with 71% zero, against plain footnotes' 0.89 / 35% (weighted 0.105 vs 0.142):
the bar missed a fourth time. Both pre-registered tunes were no-ops on live data (`SEE_ALSO_MAX` 1:
36 of 37 turns had exactly one; every parent was already a footnote), and `ping` still had no edge
to the rule. A see-also's rating followed its parent's (14 of 16 zero-rated parents gave a zero
child), and the useful ones sat under a useful parent whose body names the id, which an open
reaches. FI1's see-also half goes inert with it; its `Names:` line stays in the body. The code and
its tests stay (switched on in the tests); undo is the switch back to true.

The ping/pong miss of 10-25 (the 10-29 read, item 8): the rule (`mem_0ca7f032368a`) lost a bare
"ping" to its bar (6.59 against 8.05), "ping" is in 90 live memories now, and cue learning had
wired `ping → mem_66bb7d836201` (the note ABOUT the miss, 0.727) and nothing to the rule: cue
learning trains a turn's words only to what the turn showed, so every "pong" answered from the
note trained the note. The planned "(b) see-also" was through links; there is no link from the
note to the rule, but the note NAMES its id. So `activate.ts#seeAlso` reads ids named in text.

- **What it is.** After the gate, the texts (title and body) of what the turn shows — the loud
  line and the cued footnotes, in the gate's order; never a quiet pointer and never a see-also
  (no chains) — are read for `mem_…` ids, at most `SEE_ALSO_NAMES_READ` (4) a memory. The first
  that may ride along is brought as one footnote line, `See also: <title> [id]`, title clipped at
  `SEE_ALSO_TITLE_BYTES` (100). One per shown memory, `SEE_ALSO_MAX` (2) a turn, after the cued
  footnotes and the pointers, so `TRIM_ORDER`'s pop drops them first among footnotes (the
  beliefs slot, first in `TRIM_ORDER`, goes before them).
- **What may ride along.** The named id resolved to the memory that holds now (`headOf`: a
  corrected one brings its head, never itself), then held to the candidates' own test
  (`activate.ts#recallableRow`, factored out of the `recallable` closure for this: not removed,
  archived, superseded, below reach, the self page, a handoff, a card or a belief), then to what
  the turn would not show again: already shown this turn or this session, written by this
  session (`echo`), another project's under `RECALL_BY_PROJECT`, habituated (rated 0 in two
  sessions this week: it rests, as its raised bar would have it), or a candidate the gate
  inhibited (a near-duplicate of something shown, an earlier version). Confidential is not a
  test: the column is inert since 10-21 (CONTRACT item 9).
- **Its verdict, and why that is the whole credit path.** A brought-along candidate's own verdict
  (below its bar, say) is REPLACED by `footnoted`, `trains` true, `via: "see-also"`, `seeAlso.by`
  the memory that named it, its numbers kept (so `activation < bar` still says it would not have
  shown on its own); a memory no channel reached gets one with 0s and the turn's background bar.
  The record step then writes an ordinary footnote's gate record (`trains` from the verdict —
  without the replacement `trainsOf` would read the old one, or default) with `via` in the row's
  `value` column (`SEE_ALSO_VALUE`, no schema change), and the turn's cue record is written
  because the turn showed something. So `resolveUse` and `cueTraining` need nothing new: an open,
  a quote or a rating 1–3 trains this turn's words to it at its tier, exactly as for a footnote;
  a 0 on the NOTE depresses `ping → note` through `cueDepress`, as before (confirmed in the
  test, not built). Ratings file it under `footnotes` (`rateableSet`: `via` other than `link`);
  the durable row tells it apart (`footnotes[].via` / `seeAlso.by`, as primed footnotes are
  told apart), which is what the CHECK-AFTER read joins on.
- **Measured on the demo fixture** (`see-also-named-ids.test.ts`: 120 topic notes, 300
  unrelated, 12 "ping" memories, the rule, the note naming it, `ping → note` seeded at 0.727).
  Fresh "ping": the note LOUD at 26.2 (bar 4.3), the rule below its own bar at 3.4 (bar 18.3),
  brought along. Rated 3 (and the note 0): `ping → rule` 0.5, `ping → note` 0.227. The next fresh
  "ping": the rule a footnote on its own pair at 19.5 (bar 8.2), no see-also; the note below its
  bar (10.0 against 14.1). One use turned the miss around on this fixture; the live store is
  bigger and the bar there is different, which is the CHECK-AFTER row's question.
- **Bytes.** A see-also line is `- See also: ` (12) + title (≤ 100) + ` [mem_…]` (19 for a
  minted 12-hex id, ≤ 23) + a newline: ≤ 132 bytes for the ids the store mints. Two a turn, and
  the footnote header with its blank line (76) when nothing else was a footnote (the loud note
  alone): ≤ 342 bytes, plus a sentinel digit. A standing label (`Unsettled — …`, `(disagrees
  with …)`) costs what it costs on any footnote. Always inside the turn's budget: the render
  trims them first among footnotes, after any belief line. The "Since you started" line takes what recall leaves of the budget, so a
  see-also line can delay it a prompt, as any footnote can. The wake is untouched.
- **Judgment calls, lightly held.** The loud line names ids too (the brief said "a footnote
  surfaces"; the task said "surfaces ambiently"): a loud note naming its rule is the live case
  (the note was loud for "ping" on the fixture). A habituated memory does not ride along. Two a
  turn, not one: a turn whose loud line and a footnote both name one keeps both.
- **Not handled.** A reminder said outright this turn (`withhold`, temporal arrivals only) could
  ride along if a shown memory names it — rare, and the Turn does not carry the set.
- **Where it lives.** In `activate.ts` (`seeAlso`, beside `recallableRow`), not a module of its
  own: first built as `see-also.ts`, it took the directory plugin flavor to 511 files, past
  `plugin-bundle.test.ts`'s 510 margin under the directory's 512 limit.
- **Never another project's work (review of #681, coordinator's call 10-29).** At default settings
  (`RECALL_BY_PROJECT` off, `CROSS_PROJECT_BAR_LIFT` 1.25) the first build let a shown memory that named
  another project's work memory bring it along, past the higher bar the lift exists to hold. `seeAlso` now
  gets `elsewhere` whenever either is on, so a named id carries within the project and personal memories
  (owner/us) cross as ever. Tested: under the lift alone the crossing memory is kept back and counted in
  `crossProjectLifted`; it fails without the change.

### FI1 — what see-also reads after a fold (2026-10-30)

A fold or merge now keeps the ids its sources named, as a last line (`dream/NOTES.md`), and see-also reads that line
like any other text. Only new folds: one already stored keeps what it has, so the bare "ping" on the owner's store
fails before and after this. That is a recorded result, not a bug; no live memory gets edited to make it pass.

**A named id doesn't carry a closed folder's memory across.** See-also now asks `Turn.namedClosed` of what it would
bring: is this row in a folder the host's setting has closed, or a night's row resting on one (`dream/slices.ts#memoryClosedTo`)?
It's the one place in the turn that asks, because a named id reaches a memory with no word of the turn behind it. A
memory the turn's own words reach isn't fenced, and neither is anything a session asks for: an ordinary session's
recall is as #688 left it. The turn's own folder is its own. The setting is read once, only on a turn with a named
id it would otherwise bring. One that won't read closes everything with a folder (`foldersOn`), so that turn brings no
memory from another folder; its own folder's, and one with no folder, still come. The session-start line says the file
is broken and tells the person to fix it, but not this: that line is held to a size so it fits beside a full wake
(`stop-ask-quiet.test.ts`, M1), and this is the smallest of what a broken file costs. No setting at all, or a host with
none: nothing is closed. The turn's own folder matters
only under `observer`, the one stance that isn't on and still recalls (`off` and `paused` open no store), and it means
that folder exactly: a session in a subfolder of an observer folder doesn't bring the parent's row. Narrow, and it fails
towards less. Measured on a copy of the 10-30 snapshot with the owner's setting (17 entries): the prompt hook 217.3 ms
against 217.5 ms without the gate, medians of 15; the read and one lookup alone about 0.09 ms. 11 of the last 1,000 turns
showed a memory naming an id, so at most those would read it.

**Asked, not built: should an inhibited note's named ids ride along when the note itself is held back?** The lean,
for now: no. See-also reads what the turn shows, and that's easy to reason about: every see-also line can be traced to
a text the reader can see. Reading held-back notes would pull ids from memories the gate chose not to show, and a
fold's sources are held back exactly because the fold stands for them. With FI1 the fold keeps those ids, which covers
new folds. What this leaves: a fold made before FI1, and a memory held back for another reason (a settled pair's
loser, say). If the check finds those matter, this is the question to reopen.

## 2026-10-29 — the beliefs slot shows one belief (a finding, no change; K1 from the 10-29 read)

The 10-29 read: the slot (`BELIEFS_IN_RECALL`) fired on 62 turns, every time with the same
belief, `sch_305a1aabc8fa` ("Mike would rather ship once something is tested…", about Mike, 5
supports), while 6 beliefs were held. Read on the 10-29 snapshot copy (lived day 38) through
`Schemas#beliefStanding` and `Schemas#beliefsNamedIn`, the code paths the slot uses:

| belief | subject | about | strength | supports | why it never shows |
|---|---|---|---|---|---|
| `sch_305a1aabc8fa` | Mike (person card) | — | 0.521 | 5 | shows: Mike named, above the floor |
| `sch_4faa5260842d` | Mike (person card) | — | 0.203 | 1 | offered whenever "Mike" is named, but under the strict 0.3 floor (`BELIEFS_SLOT_FLOOR`; born at the 0.3 ceiling, fading since, one support) |
| `sch_0ce801b0a9ea` | the self subject | me | 0.378 | 5 | never offered: the self subject is left out |
| `sch_215f0850cb74` | the self subject | us | 0.348 | 2 | never offered: the self subject is left out |
| `sch_d30a699eaa63` | the self subject | us | 0.229 | 2 | never offered (and under the floor) |
| `sch_e4b2b893ff80` | the self subject | me | 0.157 | 2 | never offered (and under the floor) |

- **Why four never pass, whatever a turn says.** A belief about me or us attaches to the self
  subject (`store#ensureSelfSubject`), an entity card with no name, so the alias index links no
  word to it, and `beliefsNamedIn` also deletes it from a turn's subjects by name
  ("the self is the wake's page"). Two of the four are above the floor, so the floor is not what
  holds them; their subject is. The "us" belief `sch_215f0850cb74` says "Mike" in its text, but
  the slot reads a belief's subject, never its words.
- **Why the fifth never passes.** `sch_4faa5260842d` is on the Mike card, so every turn naming
  Mike offers it beside `sch_305a1aabc8fa`; its strength (0.228 on the 10-28 copy, 0.203 on
  10-29) is under the floor, which is strict (`>`). A second support would lift it; nothing
  else will.
- **So:** not a bug against the slot's contract (lane E: beliefs on the cards a turn names,
  above the floor; the self is not one of them). The slot can only ever show a belief about a
  named card, and the reflection births mostly beliefs about me or us (4 of 6), so on this
  store it is measuring one belief. A dated read learns little more unless a belief about
  another card is born and backed, so the slot's read now waits until 3+ beliefs about other
  people pass the floor (`docs/CHECK-AFTER.md`). Decided 10-29: page-only stays (the self lives on the page, per the wave-2 design); the owner has it as an FYI; if any later earn an ambient door, the "us" beliefs are the likelier ones.

## LT1 — a slow turn is shown, and recall gets faster (2026-10-30, a fix; no switch)

**What was wrong.** 5.5% of turns showed nothing because the build passed `BUDGET_MS`. Both
checks sat after the slow work, so an abort threw away a finished answer to save about 5 ms, and
the session could not tell. The deep read's numbers are in the coordinator's notes; what follows
was measured for this change.

**What changed.** The two checks are gone. A turn past the line is shown, recorded, and marked:
`lateMs` on the decision row and on `adapter.recall` (absent there when 0). `aborted` stays on the
row, always false. Two costs came down with it: the word index has a covering index
(`store/NOTES.md`, LT1), and `AliasIndex#matchesIn` compiles only the terms whose first word the
text holds (`schemas/aliases.ts`).

**Measured, through the real `UserPromptSubmit` hook, 52 real prompts, one process each, the same
copy of a 5,438-memory store, before and after interleaved, load 4-6.** Cold is a fresh clone of the
database files before each prompt. `build` is `elapsedMs`; `process` is the wall clock of the hook.

| | before | after | after, on the old index |
|---|---:|---:|---:|
| warm build p50 / p90 | 150 / 240 | 56 / 110 | 68 / 144 |
| warm process p50 / p90 | 334 / 431 | 237 / 307 | 252 / 331 |
| cold build p50 / p90 | 416 / 530 | 110 / 172 | 315 / 391 |
| cold process p50 / p90 | 724 / 909 | 400 / 464 | 594 / 680 |

**The results did not move.** The hook's whole stdout, with only the clock line masked, was
byte-identical on 156 of 156 warm runs and 52 of 52 cold, in each of two rounds, and the decision
rows agreed on every field but the timing: 62 memories shown either way. Below the hook, 4,604
searches over every distinct word of those prompts returned the same 95,369 hits with the same
scores to the last bit, and old and new `matchesIn` agreed on 5,420 texts (12,313 hits).

**A forced-slow turn (`BUDGET_MS` 50 in a scratch copy).** Before, 52 prompts gave 3,073 bytes: the
clock lines and nothing else. After, the same 52 gave the 16,307 bytes of the normal run, byte for
byte, 47 of them marked late (5 finished inside 50 ms).

**The lock, which §5 G2 now has to say something about.** A late turn writes what any turn writes,
so it can wait on the 5 s busy timeout. One real hook, another process holding box 2's write lock:

| lock held | on-time turn, before | late turn, before | late turn, after |
|---:|---|---|---|
| 0 | 916 ms, shown | 959 ms, dropped | 718 ms, shown |
| 2 s | 2.6 s, shown | 2.5 s, dropped | 2.3 s, shown |
| 7 s | 7.2 s, shown | 7.1 s, dropped | 7.0 s, shown |
| 30 s | 11.4 s, **nothing** | 16.7 s, clock line only | 11.1 s, **nothing** |

So a late turn now behaves as an on-time turn always has. Held past about 10 s (12 s did it too),
the first write's timeout is swallowed, `persist` in `recall()` then throws on the second, the hook's
guard catches that, and the finished answer is lost at 11 s (`adapter.hook.failed` in the log). That
is the old exposure of every on-time turn, not a new one, and it is left alone here. Guarding
`persist` in a scratch copy did show the answer, but at 30 s, because the writes behind it each
wait too. Which of those a person would rather have is a real question (`docs/decisions.d`).

**Still open: nothing bounds a build.** The line is measured after the work, so a stalled turn still
runs as long as it stalls, and the 25-second hook is still possible. Bounding it needs a deadline
inside `activate`, a worker thread or a host timeout. A deadline checked in the lexical loop gave up
half of what was shown at 150 ms in the deep read, but that was measured before these fixes, with
the subjects scan eating most of the budget, so its numbers understate it.

## H14 — habituation's window, 7 to 14 lived days (2026-11-01, Mike's call, lightly held)

The one-line change wasn't enough, and the owner's store is what showed it. `habituationRows` read the window with no
`limit`, so `eventLog` gave it its default: the oldest 500 rows. The store has 546 rating rows in the 14 days ending lived
day 41 (73 on its busiest day); 7 days never came near 500. Measured on a copy of the 11-01 snapshot:

| | window 7 | window 14, default read | window 14, this read |
|---|---:|---:|---:|
| rating rows in the window | 286 | 546 | 546 |
| rows in the note | 268 | 467 | 507 |
| note `through` equals the newest row | yes | **no, never** | yes |
| note size | 42.1 KB | 74.5 KB | 80.6 KB |
| memories held | 136 | 252 | 270 |
| `habituatedIds`, p50 / p95 | 0.36 / 1.02 ms | 3.00 / 3.46 ms | 0.51 / 1.67 ms |
| the note's rebuild after a rating, p50 | 1.8 ms | 3.0 ms | 3.2 ms |

Read across: with the default read the newest ratings were dropped, so a later 2 didn't clear, and the note never matched
the newest row, so every prompt read the rows instead. Taking the newest first, with a bound (`HABITUATION_ROWS_MAX`),
fixes both, and a store past the bound loses the window's oldest rows, which are the least of it.

The held counts here are from the 11-01 snapshot. The 271 and 138 elsewhere come from the replay's `held.py`, on a
different store copy.

**The cost on the prompt path isn't noticeable.** A turn reads the note once for the gate and, when it has beliefs to
offer, once more: about 1 ms a turn at 14 days. Timed with other work running on the laptop, 200 reads each.

**The 11-01 replay ran on the default read,** so its 14 and 21 arms missed their newest ratings on lived days 39–40. The
separate review reran those two days (698 turns) with the fix: 2 turns moved at 14, 6 at 21, none at 7. At 14 it is 261
removed rather than 260; the useful share (4.2%) and the noise (40.3% to 37.7%) don't move. `docs/CHECK-AFTER.md` has both
arms. The same rerun is the proof of the undo at the read's level: at 7, the new read gave the same footnotes and loud
memories as the old on every one of those turns, and the same note on all 583 prefixes of the rating rows.

**What the bound is.** Not the mechanism: the window is, and it already bounds the read. `HABITUATION_ROWS_MAX` is a ceiling
on a note the prompt path parses, about nine times the owner's fortnight. Past it the read keeps the newest rows, the note
stays current, and the only loss is that a hold can end early: dropping the oldest rows never held anything the full window
didn't (all 508 cuts of the real rows). Nothing says it was reached. On real payloads recycled onto a store copy:

| rows in the window | note | read, p50 | rebuild and write after a rating, p50 |
|---:|---:|---:|---:|
| 546 | 79 KB | 0.5 ms | 3 ms |
| 1,000 | 147 KB | 0.9 ms | 6 ms |
| 2,500 | 367 KB | 2.4 ms | 16 ms |
| 5,000 | 732 KB | 4.6 ms | 33 ms |

**What actually grows on the prompt path is `newestSeq`, not the note.** It filters on `events_name` (name, ref) and sorts,
so it visits every `recall.rated` row the store keeps, window or no window: 0.09 ms at 583 rows, 1.7 ms at 5,000, 10 ms at
15,000. `SELECT MAX(seq)` on the same rows was 0.03, 0.16 and 0.5 ms. With the note's parse flat at about 0.35 ms when no
rows are added to the window, that is the part to change if this ever shows up. Left alone here: it predates H14 and the
event log's 90-day prune should hold it to a few thousand rows.

## S1 — starter memories rank below lived ones (2026-11-03, Mike: "real user memories always rank higher")

A new store begins with eleven `told` memories (`core/told.ts`). The gate keeps them weaker than anything lived
without touching salience (§9 G8): a told candidate (`Candidate.told`, set in `activate.ts` from the row's source)
is outside the turn's background sample, so a lived memory faces the bar it would face without the set; it is
never loud (`told-quiet` in `loudBlockedBy`); and `admitted` is ordered lived-first before inhibition and the
footnote cap, so a told one only takes a quiet slot no lived memory wanted, and is the one inhibited when the two
read alike. Quiet pointers are ordered the same way. Facts mode orders a told match at `TOLD_RANK_WEIGHT` (0.5) of
its score; meaning mode leaves them out. Pinned through the hook in `test/told.test.ts` on a 25-lived store against
a twin without the set. Cold start ends on LIVED memories (review, ROADMAP 11-03): `Recall.build` counts
`notSource: "told"` for the candidate cap, `gate.ts#background`'s regime and activate's mirror of it, and the cut
ranks lived candidates first, so on cold start's three slots a seed never takes a lived one's place; pinned at five
lived. Rarity and the floor unit keep the whole store, since `docFrequency` counts the seeds' words too: a word the
seeds use ("memory", "folder", "night") is a little less rare for a lived memory than in a store without them.

## S1 fix — a seed set facts mode's weak bar, and the gate's floors (2026-11-03, ROADMAP rulings)

The single-binary smoke's meaning-only step ("which coffee maker do we own?" for a note about a Rancilio Silvia)
failed on a fresh install: three seeds matched the question word "own" plus meaning (1.10, 1.04, 0.83) and the lived
note matched by meaning only (0.16), under the weak tail's 0.2 × best = 0.22. The half-score weight was order only
and ran after the cut. Facts mode now sets a lived match's weak bar from lived matches only (a seed faces the whole
pool's), and orders every lived match before every seed whatever the scores (`TOLD_RANK_WEIGHT` is gone; the reason
is in `core/told.ts`'s header).

The footnotes had their own form of it. Cold start's floor is `COLD_START_FLOOR_UNITS × floorUnit(N)`; with N the
whole store, eleven seeds beside five lived memories took it from 0.44 to 0.86, and a semantic activation (not in IDF
units, so it does not rise with N) fell under it: a kettle at 0.62 for "what do we boil water with?" was footnoted
without the set and below the floor with it. The floor unit (hard gate (b) and cold start) and the `MIN_RARITY_STORE`
loud cap now read the lived count, as cold start's regime already did. Cue weights keep the whole store's rarity, so
beside the set one rare word weighs about two lived floor units where it weighs one without it, and a word match
clears the footnote floor much more easily; a seed still takes only a slot no lived memory wanted. The loud tier's
strong floor stays in the whole store's unit for that reason: read on the lived count (the fix's first round), a
five-lived seeded store put "is Juniper ok in storms?", "Rancilio" and "what does Dana like to drink?" in the loud
tier where its twin without the set footnoted them (review of #733). Pinned in `test/told.test.ts`: the hook on the
real table against a twin without the set (never missing, never louder), and the loud-tier checks on hand-built
candidates. A seed has its own bar (ROADMAP 11-03): its floor and absolute bar stay in the whole store's unit, the
stricter ones from before this fix, so the lower lived floor never lets a loosely matched seed into a turn no lived
memory answers ("what pet do we have?" footnoted two seeds on a young store until then; an empty footnote beats
noise). "Fill what's left" means room, not a lower bar. Pinned in `test/told.test.ts` through the hook.

## FD1 step 5 — old chapters leave ambient recall (2026-11-07, roadmap seat with Mike's ruling, lightly held)

Mike's ruling: keep the journal forever, and stop old chapters costing. The read
(`~/counterparts-notes/2026-11-07-briefs/FD1-step5-journal-read.md`) found the cost was slots, not ms: chapters and
frozen copies are reach-exempt, so they never fade out of the ambient pool, and they held 12% of the cut's slots.
On 83 turns in a week the only footnotes were chapters. Live ratings by age were 0.88 under 7 days, 0.29 at 7–13 and
0.00 at 14+. Journal rows add about 12 ms a turn, the old half about 2.

**What changed.** `recallableRow` gets a second ambient-only skip beside below-reach: `"journal-aged"` for a chapter,
or a frozen full copy, whose latest chapter is `LAST_HERE_LIFE_DAYS` (14, the handoff's fortnight, imported) or more
lived days old. The date is the lived day in the episode's last engine heading (`latestChapter`), with the birth day
as a fallback for a body with no heading. Birth is the wrong date because an episode keeps growing. `updated_at` is
ms with no cheap way to a lived day, and other writes bump it. An append that opens no new chapter keeps the old
heading's day; that's the same chapter going on, usually in one session. A frozen copy is dated from its chapter, so
the pair ages together and the fold isn't split. Summaries already fade, so they're left alone: one whose chapter
has aged out now stands as itself, as a copy whose chapter wasn't reached always did. The skip is a post-filter. It
frees the cut's slots and stops the zero-rated footnotes, but the postings still cost their ms in the two top-K
reads. Pushing it into `searchIndex` / `nearestTo` would save both, and is the next step only if ms ever matters.
`REACH_WHERE` isn't the mechanism, because sleep §15 keeps journal rows out of the ranking table.

**Ambient only, checked.** `activate` is the only caller with `ambient` true (no caller sets `includeBelowReach`,
and `feeling` is unset on every hook turn), plus `seeAlso`, which is ambient too. Facts (`facts.ts`) and meaning
(`meaning.ts`) never call `activate`. Reads by id go through `deliberate.ts`. The wake is SQL-bounded by the same 14
days (`chaptersBySession`), and the dream's `namesToKeep` passes `ambient: false`. Pinned in
`test/journal-aged.test.ts` through the real hook: footnoted at 5 days, gone at 14, a new chapter still footnoted,
facts, meaning and an id read still find the old one, and the physics row is unchanged with no ranking row written.

**On the record.** `recall.decision` carries `journalAged` (the count) and `journalCandidates {pool, kept, of}`:
journal rows (chapters, copies, summaries) in the scored pool after the fold, in the cut's candidates, and the cut's
size, so the slot share reads live. `mcp.recall` carries `elapsedMs` on every path: a question's mode answer without
the embedding, or an address's read, on the server's clock.

**Not built.** Candidate-first selection for meaning mode, which reads and parses every episode on each ask (about
0.23 ms each, 104 ms at 323 episodes in the replay). It waits for ~1,000 chapters or a meaning ask past 200 ms,
which `mcp.recall`'s `elapsedMs` now shows. N moves to 7 if the 7–13-day chapter ratings stay under ~0.3 and the
freed slots go to better footnotes (`docs/CHECK-AFTER.md`).

**2026-12-23: no chapter at all** (`JOURNAL_FOOTNOTE_DAYS`, 14 → 0, the roadmap seat, lightly held). They were let in
by Mike's ruling of 2026-09-04 (§14, "label, don't filter": a chapter may rightly come to mind), which this narrows:
recall still answers with chapters, labelled, whenever it is asked. The young ones were kept in November because they rated
near other memories (0.88 under 7 days). Since then 4 of 100 under a week rated useful, against 19% for other memories,
and 0 of 3 at 7–13 days. The skip covers every ambient tier, and frozen full copies with their chapters. A chapter's
summary no longer folds into it on a turn, so it comes, and is credited, as the memory it is.

## LT2 part 1 — where a turn's recall time goes (2026-11-09, measurement only; switch `recall.STEP_TIMING`)

**Why.** The 11-07 read had the typed-turn p50 of `elapsedMs` at 87 ms on lived day 40 and 206 ms on day 46, with
candidates flat at ~370 a turn, so the growth was in a step nothing timed. Part 2 (a cheaper path for host turns)
is a later PR and is not built here.

**What.** `recall.decision` carries `steps`: ms per step, rounded to hundredths, in the pass's order
(`steps.ts#STEP_NAMES`). A `StepClock` is a running mark: `lap(step)` charges the time since the last lap, so the
laps tile the pass with no gap and no overlap, and a step lapped twice sums. `performance.now()` deltas, read by
nothing that decides. One clock runs from `Counterpart#recallForTurn` through `Recall#recall`'s record, carried on
`Turn.clock` (and `ActivationInput.clock` inside `activate`). A path that calls `recall()` or `build()` without one
gets the build's steps from a clock of its own.

| step | covers |
|---|---|
| `arrivals` | the temporal cues (`prospective.arrivals`) |
| `echo` | what this session wrote, for the echo skip |
| `place` | the project fence and the named-id fence (`withElsewhere`, `withNamedFence`) |
| `embed` | this turn's meaning: the lag row, the in-line embed and box 3's count (`withSemantic`) |
| `primeContext` | the session's sources for priming (`withPrime`) |
| `compose` | the borrowed channels bound (`retrieval.ts#composeTurn`, the alias map) |
| `gateLoad` | the session's gate state |
| `primePlan` | priming's plan (`planPrime`) |
| `beliefs` | the beliefs slot's pick |
| `counts` | the two live-memory counts |
| `mood` | the recorded feelings, when a mood can weigh |
| `cue` | the words: tokens, rarity, postings, the doc cap, the calendar |
| `learned` | the learned cue pairs (R3) |
| `semantic` | the vector's rank over box 3 and its fusion (the embed itself is `embed`) |
| `rank` | assembling, scoring, folding chapters and ranking for the cut |
| `spread` | the link walk and its re-rank |
| `prime` | priming's head starts |
| `read` | the cut, the mood read and the kept candidates' prose |
| `pointers` | the quiet pointers and the activation's result |
| `settledOver` | the chain heads (`headsWin`) and each shown memory's standing (`standingOf`) inside the render |
| `plumbing` | the own-plumbing filter |
| `habituation` | who habituated (`habituatedIds`) |
| `competing` | the unsettled pairs that compete |
| `gate` | the gate |
| `seeAlso` | see-also from named ids |
| `render` | the render, less the standing lookups |
| `rest` | whatever ran after the last named step (the decision record, the stop counts) |
| `record` | after the build: gate state, cue records, the train, telemetry |

`arrivals` through `compose` and `record` are outside `elapsedMs`; the rest tile it, so their sum is about
`elapsedMs`. The `recall.decision` row's own write can't be inside its row, and neither can `spendArrivals` after it.
A quiet turn carries the steps it ran (no `gate` when nothing was a candidate). The beliefs-only render on a quiet
turn (`beliefsOnly`) runs after `rest` is lapped, so it lands in `record`, as it was in no `elapsedMs`. Every step is
recorded on every turn it ran, not only the ones over ~5 ms: the set stays the same from turn to turn, so a p50 per
step means the same thing on every day. `build()` alone returns the build's steps; `record` is added in `recall()`.

**Not separable yet.** `cue` holds tokenizing, `docFrequency` and the per-cue `search` together; `rank` holds the
`recallable` row reads, the denied set and the chapter fold. If either grows, the next cut is inside it.

**Proof it changes nothing.** `test/lt2-step-timing.test.ts`: twin stores, the same prompts through the real hook and
delivery, timing on and off: identical stdout, and rows equal but for `steps` and `elapsedMs`. And before/after
against master (aadafc3f), outside the tree: 12 prompts in three sessions on a 22-memory store through the hook,
stdout and decision rows (timing fields removed, ids normalized) byte-identical.

**Read by** doctor's `Recall steps` line (`adapters/claude-code/doctor-recall-steps.ts`): the last 7 lived days'
p50 per step, the eight largest by name, all in `--json` as `p50.<step>`. The read itself is `docs/CHECK-AFTER.md`.

## Time asks: ranges and the forward words (2026-11-13, the wren findings' P1 and P5, owner-approved, lightly held)

**What was wrong.** `readTimeAsk` read one date of a range: "between 12 and 18 October" was 10-18 (the named-date
match is "18 October"), "from 12 October to 18 October" was 10-12, and "Oct 12-18" or "12-18 October" was December 18
(the short-date match is `12-18`). In the wren run the model asked for its owner's week "between 12 and 18 October"
and got "0 match · 38 more match outside it". "Tomorrow", "next week", "next month", "this weekend" and "this coming
week" read as no time at all.

**What it does now** (`time-ask.ts`'s header lists every form). A range is read before any single date, one window,
exact. The forward words mirror the backward ones but do not stretch: nothing is learned in the future, so a stretch
back from "next week" asked on a Saturday would only pull in what was learned that weekend.

**"This week" and "this month" still end today** (review of #815). The first cut ran them to Sunday and the month's
end, and claimed past questions read as before; they did not: with the window reaching past today, facts mode read
reminder dates under it, and "what happened this week" went from 1 result to 5, four of them reminders still to
come. Reverted: they are past questions; "the coming week", "next week", "this weekend" and "the next N days" look
ahead.

**The range grammar, tightened on the review of #815.** A bare second day ("Oct 12-18", "Oct 5 to 7") ends a range
only at the text's end, before punctuation, or before a year (which is then both ends'): "Nov 1 - 5 tasks left", "Oct
5 - 12 attendees" are dates with an amount after them, as master read them. A day number right after the second end
starts a date of its own ("sets of 8 - 12 Oct 3"). A range whose second end has to roll into the next year is one only
when it spans at most 62 days (`RANGE_ROLL_DAYS`, a year-end crossing): "between 3/4 and 1/2" was a ten-month window.
A bound word in front bounds the range as a whole, chosen over reading one end as master did (master read "by
10/12-10/18" as by 10-12 and "until 12 to 18 October" as until 10-18, the two ends of the same phrase): "until"/"by"
through its last day, "before" before its first, "after" after its last, "since" from its first, a yearless one not
yet come this year being last year's under "since" and "after", as for one date.

**Left as it was, on purpose.** A yearless day whose month has not begun is still last year's ("on 5 December" asked
in November is 2025-12-05; a range's first end follows the same rule). That is `yearFor`'s rule for every date alone,
and a look-ahead question in a later month has to name the year or use the forward words: **explicit-date
look-ahead works only within the current month** (and a range starting in it) until `yearFor` changes, which this
work did not do. "Upcoming" (the `coming up` handle answers it), "next Saturday" and "this Saturday" are still not
read.

**Known limits, left as they are (second review of #815).** Under a look-ahead window, night-made rows (dream,
reflection) count as dated, so a plan the night distilled without a date is filtered out where a hand-written undated
one is kept. And the header's count line does not mark the undated rows a look-ahead window kept: they are counted as
matches like the rest, only ranked after the ones inside. Two other edges from the same review are fixed: a bare
second day before a word that goes on with the question ("Oct 12-18 at the cabin") is a range again (`RANGE_GOES_ON`,
a closed list; a noun or an amount after it still is not), and a past question about today ("what did I do today",
`facts.ts#PAST_ASK`) reads no reminder dates.


**Also due in this window (2026-11-13, the follow-up to #815; `mcp/facts.ts#alsoDueLines`).** The replay of the
wren beat showed the window could not find the vet on the model's own question: a window filters what the words and
the meaning reached, and the vet was 106th by meaning. A topical question with a window ahead (a look-ahead window, or
"today" under the today rule) now lists, after the page, the reminders due in the window that nothing reached. Choices:
the source is the dated rows themselves (`Store.datedMemories` plus the repeats), through the same rules as a match
(`dueIn`: done, closed occurrence, `happenedAlready`, the moved-out version) and the same visibility; one line per
memory, so a daily repeat is one line and a weekly one over two weeks is one line, at its first occurrence in the
window with "every Tuesday"; at most 10 by date, then "+K more"; page 1 only (it is about the window, not the
ranking); after the title tail, and the first thing dropped when the answer runs out of room, so it never pushes a
match off; a memory shown or listed on the page (or folded under one) is not listed again; titles cut at 80, longer
than the tail's 48, since the title is all it shows. Not counted, not in `ids`, never credited. Review of #817: the
first cut excluded only the page's results and tail, so a match on page 3 or a near-duplicate the walk left out was
listed as "not matches"; it now excludes every matched candidate, every near-duplicate and what each folds. A
month-dated reminder sorted by its 1st and headed every list of its month; day-dated ones now come first, and a month
reads "due in October". On the replay the
model's exact d14 question now ends with the vet (`due Thu 10-15`) and the care-plan review under the heading; the
six matches and their ids are unchanged.
## Which gate refused the loud tier (2026-11-13, observation only; under `recall.STOP_COUNTS`)

The Wren run showed a memory's words on 0 of 252 turns, Pepys on 4 of 254, live on under 2%, and no
row said which gate refused. `recall.decision` now carries `loudRefusal: {by, lead, top}`. `by` is a
code from `LOUD_GATES` (`dark dedup floor bar echo project temporal told cold cuefrac strong loudbar
inhibited outranked trimmed`, the order the gate applies them, then the loud slot, then the render's
bytes): the furthest any candidate got, the strongest on a tie; null when a memory showed loud;
`empty` when nothing cued reached the gate. `lead` is that candidate's row, so `by`'s number is on
the row; it is often a footnote, so `by` says how far the turn's best got, not why a memory went
unshown. `top` is at most `LOUD_REFUSAL_ROWS` (5) candidates **not shown at all** (footnotes are on
the row already), closest to the gate that stopped each first (`value` or `act` over `limit`), then
the gates with no threshold, furthest first. Each row: id, `act`, `gate`, and where the gate has one
the threshold it failed (`limit`) and the number it compared when that is not `act` (`value`: the
cue fraction, or activation less priming). Ids and two-decimal numbers; rows drop from the end of
`top` until the field is under `LOUD_REFUSAL_BYTES` (600) serialized. It has its own try/catch, so
a throw costs the row this key and not the stop counts beside it.

- **Review of #816 (owner's call): `top` lists the unshown.** The first version ranked `top` by
  stage, so footnotes (stopped at the loud checks) filled it, and on d17-react the guitarist memory
  was not named. The byte cap was a test's number; now the code enforces it.

- **No rule moved.** The gate records the threshold it already compared on the verdict (`limit`);
  nothing reads it but `loudRefusal`. `near-miss-logging.test.ts`'s twin test (same prompts through
  the hook, on and off) covers it, and before/after against master (8625c93b), outside the tree: five
  prompts on a 25-memory store through the hook, shown ids, bytes, reasons and injections (ids
  normalized) identical.
- **Two "below-bar"s.** As a verdict it is the admission bar (`bar`); as `loudBlockedBy` it is the
  loud bar (`loudbar`). Pointers (`via: "link"`) are left out: they never compete for the loud tier.
- **The d17-react replay** (Wren findings P3), on a copy of `store-day16`, schema 15 (no migration),
  the session's wake and its three turns replayed in order at their times, static embedder on
  (`semantic: in-line`, as the run recorded); the night between turns 1 and 2 and the model's writes
  were not replayed. Turn 1's footnotes matched the run's exactly; d17-react's did not (the run
  showed `mem_5876e11812ab`, which the replay had as a near miss, and `mem_70e581b5690c`, written
  after the snapshot), so the numbers below are the replay's, not the run's. On d17-react: `by: "strong"`. The
  best candidate, at 12.87, was under the strong floor (4.5 units, 23.43 at 364 memories); nothing
  came close. The "guitarist" memory (`mem_dea85a8850b2`) was a candidate, cued only by its words
  (`semantic` 0), and stopped at the admission bar: 9.41 against its bar of 10.86, 12th of 26 by
  activation, outside `nearMiss`'s 0.1 margin (0.87 of its bar). With `top` listing the unshown,
  the row names it, fourth: `{"id":"mem_dea85a8850b2","gate":"bar","act":9.41,"limit":10.86}`,
  after two near misses at 0.94 and 0.92 of their bars and one at 0.875; `lead` is the strong-floor
  footnote at 12.87. The run's own row (`store-day17`) did not list it as a near miss either. With
  the embedder off the same turn footnoted it (11.88 against 10.79), so it is not in `top` there:
  the turns before it carry different cues, so it sits at the margin of the bar either way.

## 2026-11-14 — `standingOf` takes a `rank`

The `(earlier: [a], [b])` pointers on a memory over two or more named them in pair order (newest
pair first), whatever this turn reached. `standingOf` takes an optional `rank` now; the prompt-time
render passes each candidate's activation, so the best-reached is named first; unranked ones keep
pair order (stable). The wake and the by-id paths pass none. Facts mode's `earlier:` lines follow
the same rule by score (`adapters/mcp/NOTES.md`, same date).

## 2026-11-14 — a fold's part reads folded, not earlier (owner-approved that day, lightly held)

A dream fold settles each part `changed` (source `fold`), and every label read it as replaced:
`Earlier (now [fold])`, `(earlier: …)`, `earlier (now …)`. For a standing rule folded into a dated
snapshot that is false. Render only: `foldedOver` (the newest standing settle over a memory is a
fold's) turns the part's mark into `Folded into [id]` / `folded into id`; the fold's suffix names
its parts `folds in [ids]`, apart from real earlier versions. `earlierMark(head, folded)` carries it
to the write neighbours, the dream and reflection bundles and meaning mode. A part changed again
for real later reads earlier as before. Nothing else moves: parts still fade and still count as
not current. `FOLD_SOURCE` lives in `core/types.ts` now (recall → reconsolidation would cycle).
Check later whether sessions treat folded parts as still holding.

## 2026-11-28 — the host's frame is not the person's words (long-prompt recall, stage 2 step 1)

What stage 1 found (`tools/long-prompt-replay/`, the owner's turns on a store copy): 685 of 726
long prompts (over 2,000 stripped chars) were peer messages or subagent hand-backs, and
`stripBoilerplate` left the host's frame around them in place. That frame is the lead-in line, the
opening tag (the sender's socket path, session name and mode), the hand-back's ~400-char
preamble, a rare `[harness: …]` note, the closing tag and a fixed 570-650-char footer. The frame
sits at the head, inside the 72-token cue window (`activate.ts`). On the 726 turns, 7,393 of the
17,424 kept cue terms (42.4%) were words found only in the frame. Stage 1's 9.3% counted the
opening tag alone; most of the rest is the hand-back preamble.

What changed: five strippers in `STRIPPERS` (`peer-message-open`, `peer-message-close` with its
footer, `handback-preamble`, `harness-note`, `task-notification`). The `system-reminder` stripper
now tolerates attributes on both tags: the host wraps a peer's mid-turn message in
`<system-reminder id="…">…</system-reminder id="…">`, which reached the wake's "Last said" as the
owner's words. The message between the tags is kept. A `Stripper` may now carry `keep` (what a
match becomes) for the task notification, whose summary and result stay.

Replay on the same 726 turns (born-before filtered; the noise floor is 0):

| | shown | rated-2/3 shown of 145 (cand.) | rated-0 shown of 243 (cand.) |
|---|---|---|---|
| before | 1,319 | 43 (75) | 105 (172) |
| after | 1,524 | 46 (75) | 55 (131) |

The shown set changed on 583 turns. The guard was rated-2/3 shown at 43 or more and rated-0 shown
at about 109 or less; it holds. Run with the preamble kept, the same replay gives 53 / 107: cutting
the preamble costs 7 rated-2/3 shown and drops 52 rated-0 shown. The preamble is host text either
way. Ratings are survivorship-biased toward the head path, so the 7 may be memories its words used
to pull.

Not this path: "Tool loaded." in "Last said" comes from capture
(`claude-code/transcript.ts` reads the host's `api-request-blob` entries as turns). It is tracked
in its own lane.

Review of #873 (same day):
- The task-notification stripper is linear (`mapBlocks`: find the opener, search for the closer
  from there, never search again for a tag that has no closer). A lazy `<a>[\s\S]*?</a>` regex
  took ~190 ms on 100 KB of unclosed openers. `ownerWords`' tag-pair wrappers use it too.
  `system-reminder`, `command-echo` and `tool-result-block` have the same lazy shape and predate
  this change; they are left as they were.
- A task's summary and result are kept verbatim. Bookkeeping is swept only outside them, so a
  result that says `<status>failing</status>` keeps it.
- Fail open, strictly: `handback-preamble` matches only the host's whole fixed text through
  `The report follows:`, and the footer goes only whole (its first words through `that's
  permission laundering.`) and only right after a closing tag.
- Accepted, not fixed: the attribute-tolerant `system-reminder` also strips a reminder pair a
  person types or pastes with attributes, body included, as the bare form always did.
- `ownerWords` marks a peer frame only as the host writes it: at the start of a line, with
  `name="value"` attributes on that line. A tag the owner mentions in a sentence stays theirs.
- On the 3,029 aligned turns the strip's output is byte-identical to the first version, and the
  replay re-run gives the same 46 / 55.

## 2026-11-30 — OQ4 step 2: the footnote header says "may be relevant" (owner-approved, a two-week experiment)

`FRAMING.footnoteHeader` is `FOOTNOTE_HEADER_STEP_2`: "Quietly available (may be relevant; expand an id with
recall before citing one):". Step 1's "ignorable" was untrue of the tier that carries nearly all useful ambient
recall (the loud tier fires on a small share of turns); the expand-before-citing clause stays word for word.
Steps 0 and 1 stay exported. The one reader of the block's text, the sidebar's `feed.ts`, matches the shared
"Quietly available" prefix, so transcripts under any step still read as the footnote lane. Baseline, reversal rule
and the ~12-14 read: the comment above the constants and `docs/CHECK-AFTER.md`.

## 2026-11-30 — Session arms: several recall changes measured at once, each against its own control

`arms.ts` (Mike's go, designed with the reviewer seat). A change that is armed runs its old path in about half
the sessions of a store that opted in, and its new path in the rest; the `recall.decision` row carries the
session's side (`arms: {"oq4-header": "old"}`), and `counterparts probe-oq4` prints a by-arm table under the
ratings (footnotes delivered, expanded %, footnote hit rate, the 0/1/2/3 rating mix, n). The side is the low bit
of sha256(change NUL session), so a session keeps one side for its life and two changes split the same sessions
independently. No calendar holds: two changes can ship in one release and still be read apart.

- **Opt-in per store.** `"sessionArms": true` in the host configuration (`adapters/config.ts`, read leniently and
  quietly; only `true` turns it on). Without it every change runs "new", the shipped default, and the rows carry
  nothing new. Only the owner's store opts in. A session whose id is not a known one is never armed.
- **How to add an arm.** One entry in `ARMS` (name, start, END, description). In the code, branch on
  `armOf(turn.arms, "<name>")`: "old" keeps today's path, "new" is the change. A change to how ONE footnote or
  line is drawn uses `armedChoice(turn.arms, name, current, changed)`: the old arm keeps the current result and
  counts a "would" when the change would have moved it, the way noticing counts `would` beside `nudged`; the row
  then carries `armsWould: {name: n}`. `probeByArm` reads any arm by name; the console prints every live one.
- **The end-date rule.** Past its end an arm resolves to "new" for everybody and is no longer recorded, so late
  sessions don't pad the new side. `test/session-arms.test.ts` fails once an arm is more than `ARM_GRACE_DAYS` (14)
  past its end: read it, rule, then delete the entry and the losing path together. Don't rename a live arm and
  don't change the hash while one is live (the test pins golden values).
- **Night-side changes can't be split by session.** A dream, a reflection or a sweep acts on the whole store once
  a night, not inside one session, so there is no session to hash. Those still need a before/after by build or
  date, or a store-level switch.
- **What the by-arm table reads.** Held rows only: a day the sweep rolled up keeps no per-session arms
  (`SHORT_RETENTION_DAYS`, 30 lived days, outlasts a two-week arm). Sessions with no arm for the change (before it
  began) are left out and counted. The hosted product and Desktop's server pass no opt-in and are never armed.

First arm: `oq4-header` (old = `FOOTNOTE_HEADER_STEP_1`, new = `FOOTNOTE_HEADER_STEP_2`, 2026-11-30 to
2026-12-14). The header reaches `render()` as `RenderInput.footnoteHeader`, so the sentinel's byte count is of
the header actually rendered.

## 2026-12-01 — LT3-D: hold back what keeps not helping (owner-approved, an experiment on his store)

`demote.ts`. Mike's "yes buld it as experiment" on the LT3 brief's 05:39 section; the read is in
`docs/CHECK-AFTER.md`, "LT3-D".

- **An arm whose "new" is not a default.** OQ4's "new" is the shipped path, so `armOf` returns "new" when a turn
  has no arms. Here "new" is the experiment, so `index.ts` reads `turn.arms.arms["lt3d-demote"]` directly: no arm
  (a store not opted in, a deliberate ask, past the end date) is today's path with nothing written. A later armed
  change whose "new" is the experiment should do the same, never `armOf`.
- **Where the hold sits.** In the gate, after admission and before lateral inhibition, so `held` means "the quiet
  tier would have taken it" and a held memory neither takes a slot nor hides a near-duplicate of itself. A
  loud-eligible memory the loud slots left over is reached where it falls to the quiet tier; the loud tier itself is
  untouched. Since the loud slot is decided after inhibition, such a memory is kept out of the near-duplicate test
  on the hold's arm (review of #886): it hides no twin, and if it wins the slot the twin shows quiet beside it. Quiet
  pointers and see-also are closed too (`SeeAlsoInput.held`, checked last of see-also's checks); see-also's
  refusals are logged, and in control what see-also brought along that was eligible is logged too: the same set.
- **A held head takes its earlier versions down** (they are inhibited whenever their head is admitted), so a head
  is exempt when anything it stands for, or any candidate whose head it is, is a preference (review of #886).
- **Logged at the same point in both arms.** `GateResult.held` is filled before the hold acts, so the control arm
  logs exactly what the treatment arm holds. The control arm then shows it once and the session's dedup stops it;
  the treatment arm never shows it, so it is reached (and logged) again each turn. The read counts distinct
  session+memory for that reason.
- **Eligibility from footnote ratings only** (the second read's fix): a loud, pointer, asked, opened or beliefs
  rating never qualifies a memory, but a 2-3 in any of them clears it. The turn's own session never counts toward
  the two (a session can rate mid-way). The note is habituation's pattern under its own key, so habituation's note
  keeps its shape. It is never written on the prompt path (review of #886: prompt latency): `rateShown` writes it
  after a rating row while the arm is live and `LT3D_HOLD` is on, when the session's newest decision row carries the
  arm (`armedForHold`) or a note already exists — so a rating from an unarmed session (a night run, another host)
  doesn't leave it stale and every armed prompt reading the rows. The prompt path reads a stale note's rows instead, under its own lap, `lt3dHold`.
- **Two windows.** 0-1s count toward the sessions over 14 lived days (habituation's); a 2-3 clears over 30, what
  the store keeps, because Mike was told "never rated 2-3": on the 12-01 copy 33 of 174 eligible memories on day
  71 had a 2-3 only 15-30 days back.
- **The exemption has no clean marker.** There is no ruling or preference kind, meta key or flag, and `protected`
  is 0 on every memory the hold would reach. `owner-preference.ts#ownerPreference` errs toward exempting: the era's
  exempt owner rule, now one function (`store#ownerKeptRow`: core, `protected`, `about` owner or us, `said_by`
  owner), or a free-text tag that reads as a ruling, preference or feedback (`PREFERENCE_TAG`, `_` and `-` read as
  spaces; tags only add exemptions), or no row to read. On the 12-01 copy it takes 83 of 141
  eligible memories on day 71. What it misses: a ruling the counterpart wrote down as its own work note
  (`said_by` self, `about` work, no such tag). LT3-P is to read the same function.
- **The lapse is a safety promise.** Re-shown, rated-badly memories don't recover with time in the replay (13%,
  13%, 8% useful by days since the last rating), so 7 lived days is the longest a memory waits for a re-test, not
  a fitted number. On the copy, a 7- and a 14-day lapse held nearly the same set (172 and 180, before the
  exemption and the 30-day clear).

## 2026-12-01 — LT3-P: the owner's standing preferences in full when a turn cues them (owner-approved, an experiment on his store)

`prefs.ts`, `owner-preference.ts`. Mike 05:44, "yes build the preferences experiment"; the read is in
`docs/CHECK-AFTER.md`, "LT3-P"; the floor bypass is named in CONTRACT §6d.

- **The pick is narrower than the exemption** (Mike, 12-01 08:11: "go with the lean", lightly held):
  `aboutOwnerPreference` takes only memories about him or us in his words (see below), apart from `ownerPreference`, which stays wide
  for LT3-D. On the 12-01 copy that is 26 picks per 100 turns against the wide definition's 45. The arm starts 12-15,
  after OQ4's last day, so it never hides OQ4's header during that read.
- **One definition.** `ownerPreference` moved out of `demote.ts` into its own file, so either experiment can be
  deleted without taking the other's definition with it; `demote.ts` re-exports it. Wide on purpose (LT3-D's
  exemption wants wide); for LT3-P that means some picks are owner-said work facts or thanks, which the read counts.
- **"The turn cues it" is today's quiet-tier candidacy.** The pick is read off the gate's footnotes after the gate
  and see-also: a cued footnote (not `linkOnly`, not brought along by a named id) that is a preference. Nothing new
  matches; the gate's verdicts don't change. The render shows the pick in its own block, which is where the loud
  floor is bypassed.
- **Recorded as a full showing, apart from the loud tier** (review of #887). The decision row's `surfaced` stays loud
  lines only, so the probe's loud hit rate, `surfacedCount` and every reader of loud lines see what they always did;
  the full showings are `lt3p.full`. The gate state records one as tier `surfaced` marked `via: "preference"`
  (`PREFERENCE_VALUE` in the row's `value` column, as a pointer's is): the credit pass treats a verbatim quote of it
  as use, a rating of it lands in the `loud` lane, `ratedCoverage` counts it in the boundary's denominator (or the
  line could read 100% with every full showing unrated), and `scoreShowings` leaves it out of the loud and footnote
  hit rates. The block shows the id and says "rate like footnotes", the beliefs slot's precedent.
- **The pick is its own test.** `aboutOwnerPreference` was first `about` owner/us AND `ownerPreference`, which is
  just `about` owner/us (the owner rule passes those): an inferred guess about him rendered in full as his
  preference. Now: `about` owner or us AND `said_by` not `self` or `inferred` (owner, or a row from before
  `said_by`). The header claims no authorship.
- **Bytes.** A preference in full gives way to its title (put at the head of the footnotes, since it was cued first)
  after the beliefs slot and before any footnote is cut; `trimmed` says so (lane `preference`) and the row's `lt3p`
  lists it under `degraded`. On the 12-01 copy no turn would have needed it: the p99 injection goes from 753 to 2,410
  bytes against 9,000.
- **The non-rater measure is the credit pass.** Whether a reply opened (expanded) or quoted a pick is decided by
  `reference.ts` from the assistant's own turns, not by the rater. It is a floor on use, not "followed the
  preference": a reply that simply obeys "no quote blocks" quotes nothing. No cheap detector does that honestly; the
  CHECK-AFTER read asks for a hand read of a few sessions.

## 2026-12-02 — TW1: "as of <date>" is every day through it

- **Why:** OM-5 (HaluMem Medium on 0.4.3) read "as of Sep 05, 2025" as that day alone. Of 59 dynamic-update misses
  asking "as of" a date that parses, 26 had the updated value stored only before the day, so the window cut it.
- **Now:** "as of" and "as at" bound a date as "until" and "by" do (`BOUND_ALT` → "through"): every day up to and
  including it, a range through its last day. "On <date>" stays the day; "as of today" and "as of last week" are
  read as before (the bound applies to a date).
- **Review of #904:** a yearless "as of" first took `nearestYear`, as "by" does, so "as of 12/20" asked in October
  reached through the coming December. "As of" asks the state on a day that has come, so a yearless one not yet
  come this year is last year's (`lastCome`, as "since" reads it); a yearless range likewise.
- **And the fold (review of #904):** a `changed` pair whose newer side is dated after the as-of day used to fold
  the older one under it (`facts.ts#foldEarlier`), answering with the later value marked CURRENT. A window with an
  open start and a closed end ("as of", "until", "by", "before") now stops the fold at the last version not dated
  after it; other windows ("last week", "on <date>") fold as before. See `src/adapters/mcp/NOTES.md`.
- The facts side (a hard window shows its best matches from before it) is in `src/adapters/mcp/NOTES.md`.

## S2: "between" ranges of months and years (2026-12-03, the HaluMem "between" read; #934)

- **Before:** 11 of 12 HaluMem "between" questions were read as one day or one month. "Between Dec 01, 2025, and
  Mar 15, 2026" broke on the comma before "and", and month or year ends ("between August 2025 and February 2026")
  were not range ends at all.
- **Now:** a comma may come before "and", and months and years are range ends inside "between … and" or "from …
  to" (`time-ask.ts#coarseRange`). With no year written, the first month takes `yearFor`'s year. A range that wraps
  the year end, asked in past verbs (`RANGE_PAST`, narrower than facts' `PAST_ASK`, so plans keep the coming
  season), once its start month has come, is the one just gone.
- **Trade-off taken (review of #934):** two bare month names are a time only, so "the fight between June and
  August" loses June and August as names. Keeping them in the searched words turned "what did I do between March
  and May" into "rows that mention March or May", which broke the main use. **Follow-up idea:** keep a month name
  in the words only when the store knows a person by that name.

## P1: time windows open only where a time was asked, and keep what it spans (2026-12-10, the BEAM loss read; #985)

From `~/counterparts-bench/OM8-loss-read.md`, "Product fixes" P1. Each is a fix we would make with no benchmark;
the coordinator's downside review (12-10) shaped b, d, e and a.

- **a. A generic noun is no event anchor.** "During our chats" read "chats" as an event, took the date of the
  memory that said "chats", and filtered to its five days (15q5, 16q4, 18q5: 0 of 4-5 each). "The recent period",
  "the upcoming opportunities" and "the past few months" did the same. Now a phrase that is only generic words
  (`GENERIC_NOUNS`, `NOT_EVENTS`) after generic leads (`GENERIC_LEAD`: past, recent, upcoming, few…) is no event;
  "the past few months" then reaches the months reader. **Kept:** a phrase with a topic still anchors ("our
  chats about the move" searches "move", `TALK_ABOUT`; "the upcoming launch" is an event). Closed lists, not a
  plural rule: "during the holidays" and "during the interviews" are real events, and (e) is the net.
- **b. A bare clock is today's, widened when today is empty.** "What did I decide after 9 PM?" was today 20:00-22:00
  and cut every other evening. The first build dropped the window outright; the review held that "what did I say
  at 3 PM?" in a chat usually means today. So a clock with no day is still today's window, marked `bareClock`,
  and facts widens to every day only when today holds nothing then and another day does, saying so in the header
  and with a line before the first match from outside. Its words stay in the question.
- **c. Ranges keep both ends; lists span every item.** A part of a month is a range end ("between March and early
  May", 20q16: was early May alone); an `M-D` is one ("between 12-02 and 12-08", TW1's live read: was 12-02 alone;
  not before a month name, so "12-18 October" is still October's); "through" bounds a date or month as "until"
  does ("through March 2027", TW1's live read: was March alone), except after a verb of going over it ("walk me
  through September" is the month, `THROUGH_VERB`); a month under any bound word reads as a date does (`monthBound`), "as of <month>" included: every day through
  the month, as "as of" a date is (TW1). **Weighed (12-10):** with `readTimeAsk` on both sets, this reading changes
  the 4 LoCoMo "as of <Month YYYY>" time lines (4:148, 5:45, 5:46, 5:59: master read the month ±2 days, which cut
  the earlier state the question asks about; the review found all 4 wrong on master and right here, at most +4) and
  the 3 HaluMem boundary ones (9ca7c5ff s17_q4/s17_q5, 2e36c193 s16_q9: "middle name as of April 2027", gold "not
  provided"). Master's reading changes none of either. Those 3 break the way TW1's 25 "as of" middle-name answers
  did: the open start brings an earlier profile memory in front of the reader, which takes it for the answer. That
  is the start "as of" needs (the state then is set before it), so the fix belongs in ranking and the reader (OM10's
  P-B: rank the day and the latest state first), not in the window. Kept the plain-meaning reading.
  A list of dates ("April 6-7 and April 8", 14q12; "Jan 5, Feb 3, and Mar 1", the S2 comma case; "10-16 and
  11-07", "in November and December") is one window from the first to the last (`listOf`): a window is one
  stretch, so the days between come too. Yearless items roll forward from the item before (within
  `RANGE_ROLL_DAYS`); a cutoff, anchor, soft word or clock is never an item. **Changed:** "12 October and 18
  October" was the 12th alone (a test said so); it is now the 12th to the 18th. **Bare `M-D` lists (POLISH 12-17, the
  12-16 live read):** "12-12 and 12-13", "12-12, 12-13" and "12-12 or 12-13" read as 12-12 alone, because a bare
  number pair joined a list only when it read as a date by itself (a leading zero or a day past 12), and "12-12"
  doesn't. Two bare pairs now join when either reads as a date alone or both name the same month
  (`listedDates`), so "12-10, 12-11 and 12-12" spans all three; "3-4 and 5-6" is still an amount. **20q17** ("from July through
  September 2024") already read whole on master since S2; no change.
- **d. A landmark, not a fence.** In "how long … after I had saved $1,200 by early June" (16q19) the window cut the
  later event. A question about the time between two things (`INTERVAL_ASK`: how long / how many days / how much
  time … after, before, between, since, until; "days passed") now reads its time soft. "How long did I run last
  week" and "what did I decide before early June?" stay fences. **Open:** under "by early June" the soft window is
  every day through June 10, so it ranks everything before it first, not early June itself.
- **e. A window that leaves almost nothing filters nothing** (`mcp/facts.ts`, `FACTS_THIN_INSIDE` 1,
  `FACTS_THIN_OUTSIDE` 10): 8q17's anchor showed 1 match with 99 outside. Visible by design: the header names the
  counts, and a line marks where the window's own matches end. Not for only-time asks, windows ahead, open-start
  cutoffs (#904) or the last session. **Narrowed after the review of #985** to windows the system inferred or
  widened (an event anchor, a bare clock, a stretched month or week): a day or range the person stated stays their
  fence. Measured on the BEAM 100K replay (the 99 facts calls that opened a window on 0.4.x, rerun on copies of their
  stores at the answer clock, with the embedder): the first build fired on 29, 21 of them stated days that mostly
  held the one answer; on anchors, bare clocks and stretched windows, 8. **Fix round:** anchors and bare clocks
  only (a stated week or month, "since <month>" or a part of a month keeps master's fence: "nothing matched inside",
  the best few from before it); 6, all bare clocks. Live (the reviewer's 300 questions): 0 of 69.
- **Review of #985 (independent, 12-10), fixed here:** "what did we ship by early June" read the coming June (past
  asks now take the month that has begun, `RANGE_PAST`); a bare month under a bound word that a verb follows is a
  name, no window ("after April left", `MONTH_ENDS`); "halfway / all through September" is the month; a window still
  to come stays hard in a how-long ask (it reads reminder dates); "our chats about the move" keeps "move" in the
  searched words. **Fix round of #985:** "by" + a bare month after a past participle names who did it, not when
  ("what was said by April", "what was decided by June and Anna", `PASSIVE_BEFORE`): no window, as on master; a
  past question with "was", "were" or "had" reads "by / until / through <month>" as the one that has begun
  (`pastAsk`; "what was the plan by the end of March?" asked in December is this year's); "January through March"
  is a range without "from" (a month on both ends; "March to May" alone still isn't read); a bare number pair joins
  a list only with a leading zero or a day past 12 ("3-4 and 5-6" is 3-4 alone, as on master); a list that rolled
  into the next year and past today, asked in past verbs, is the one just gone ("what happened in December and
  January" asked in December: last December and this January); "pulled / made it through February" is the month
  (`THROUGH_VERB`; "struggled", "slogged", "muddled" too). **Left as follow-ups:** "in October and November last
  year" does not carry "last year" to both (no reader takes "<month> last year" today); a bare clock's
  before/after ("after 7 PM") is read as the hour each side of 7, not the evening after it; "by" after a
  participle that is a deadline ("the report submitted by June") now opens no window either; "9 and 10 October" still reads as the 10th alone (a bare first day before
  "and" is no list item); far-apart list items read as the whole span between them ("10-16 and 11-07" is 23 days),
  not those days (one `DayWindow`); a bare clock could read as the most recent such time and respect before/after;
  under "by early June" the soft landmark is every day through June 10, not early June itself.
- **Doors.** `readTimeAsk` has one caller, facts recall; the prompt hook reads no time window, so the tests go
  through MCP `recall` (`test/recall-p1-time-windows.test.ts`).

## HR2: nearer the edge, and the parser gaps P1 left (2026-12-10, the OM10 HaluMem loss read; PR #987)

From `~/counterparts-bench/OM10-halumem-loss-read.md` (P-A to P-F) and its independent review (the "HaluMem round 2"
section of the 12-10 bench-fixes review), which cleared A2, P-B, two of P-D's four and a small P-E, facts path only.
Not built: A1 ("after D" keeps leaving D out: the recall tool says so, and live askers use "since" when they want the
day), P-C (meaning search inside the window: into P7's design), P-F (the bench writer's prompt, not the product).
The prompt hook and footnote ranking are untouched (no time window is read there).

- **P-D, the reader.** A date stated inside an event phrase is the time: "during the review on 11-08" searched
  "review on 11-08" and took the date of whatever matched ("the workshop on December 15, 2027" became 2031-11-29);
  now the question reads as if the anchor word were not there, so the date reader takes it and the event's words
  stay searched. Only a date read from inside the phrase ("yesterday during the Q3 review" is still the review's
  anchor) and only a phrase with a digit ("during the March retreat" is an event, as before). A range's "to" may
  follow a comma after the first end's year ("from Nov 3, 2026, to Nov 9, 2026" was Nov 3 alone). **Review of
  #987:** only the phrase's own time is rescued, a date after "on", "from" or "by", or one that ends the phrase
  (all 17 board cases have that shape); a date the phrase names as a thing stays the event's ("during the review
  of the 12-02 handoff" searches the review, no one-day fence on 12-02), and so does a clock ("at 3 PM"). Left:
  "dialogue(s)" as a generic noun (both board cases right today), "in 2029 … by July of that year", "the 5th".
  On the HaluMem parser replay 25 windows change: 17 anchors now the stated day (15 right in TW1: 13 conflict, one
  basic fact, one boundary; 2 wrong) and 8 comma ranges (5 wrong in TW1). Their result counts stay small (the
  boundary one goes from 7 matches to 5); of the 7 wrong ones with tagged evidence, 4 gain an evidence memory in the top ten.
- **A2, the before-block on an open end** (`mcp/facts.ts`, `FACTS_FROM_BEFORE_OPEN_SIZE` 5, `FACTS_BEFORE_EDGE_WEIGHT`
  0.35, `FACTS_BEFORE_OPEN_BAR` ½, `edgeNearness` with `FACTS_EDGE_HALF_DAYS` 30). TW1's picks stay exactly as
  chosen (its gain leaned on old stated preferences); up to two more are added by a blend of match and nearness to
  the day before the window, above half of TW1's bar; the block is shown in the blend's order. Only "after D" and
  "since D" (a stated window, open or ending today, not an anchor): the 793 one-day blocks (660 right) are not
  reranked. Replay (below): a memory dated on the edge day is in the block on 269 of 279 right "after/since"
  questions (210 on master) and 107 of 114 wrong (54); the primary evidence of the 69 tagged "after" retrieval
  misses, 63 of them dated on the edge, is in the block on 26 (5 on master). Every item TW1 showed on an
  after/since question is still shown (1,066 of 1,066). Measured alternatives, same count: TW1's 3 slots and bar
  reranked by the blend, 16; a pure blend of 4 or 5 slots (no keeping), 30, but it dropped about one in seven of
  TW1's items; no bar at all, 33. The half-life barely mattered (7 to 60 days). The half bar gates little: the
  after/since blocks hold 1,948 items with it, 1,950 with none, 1,587 at the full bar (master 1,066), about 5 a
  block; the slot count is the real limit. The review of #987 offered dropping the half bar (278 of 279 right
  blocks fill all 5 slots either way); it stays, because on a small store it keeps a one-word match out of a
  window that holds enough strong ones (TW1's own "after 9/21" rollback test fails without it).
  **After LC1 (#986, results whole up to 700, stepping back to 300 at the 12,000 ceiling):** the review found the
  two added items pushing 9 of 393 after/since answers into that step back (ed9b924b s10_q2: the results cut from
  about 900 to 560 characters). Now the items the open end adds (`FactItem.edge`) are shown at 300 and are the
  first thing left out when room runs short, before any result steps back; `renderFactsShown` says which reached
  `ids` (`fromBeforeIds`). Replayed on master 1184e8ed against fdb74012: the results' text is never shorter on an
  after/since answer (0 of 393; longest answer 11,981), 9 blocks leave the added items out for room.
- **P-B, inside "as of D"** (`FACTS_EDGE_LEAD` 0.1): each match gains a tenth of the best match's score times its
  nearness to D, for the order only (`Candidate.lead`, after the weak tail, like the soft word's bonus). "Comparable"
  is that margin: the same at every rank, so the lower ranks (weak matches close together) reorder most, where the
  order matters least; a match stronger by more still leads. Chosen on the pair the review named (OM-5's one-day
  reading against TW1's open start, by question): of the 63 "as of" questions TW1 fixed, 6 change their first result
  and 9 their top three; of the 84 it broke, a memory dated D rises on 45, falls on none, and is first on 12 (8) and
  in the top three on 28 (23). A quarter moved the top three on 22 of the 63 (the one-day reading again); a
  multiplicative tenth gained less (top three 26). Only "as of"/"as at": "by", "before", "until", "through" keep
  their order (not measured as a change). **Watch (review of #987):** on Memory Boundary questions the
  assistant's own memories ("I said …", corrections of my framing) took first place 26 times against 14 on
  master: they are often dated nearest D. Harmless if the reader treats them as the assistant's; read it on the
  answer-only run. **The 3 boundary questions P1 put at risk (9ca7c5ff s17_q4, s17_q5;
  2e36c193 s16_q9) do not come back by order**: the 2025 profile memory scores about three times anything near D
  (s17_q4: 1.575 against 0.49) and stays first; the reader inventing a middle name from it is the reader's, for
  the benchmarks seat.
- **P-E, a stated time before anything remembered.** "Is Ananya Sharma's birth date 1982-10-08?" opened a window
  in 1982 on a store that begins in 2025: "0 match … Nothing matched", and the bridge dropped the page for want of
  ids. A stated window (not an anchor, soft word, clock, open start or window ahead; not a question that is only
  time) that ends before the first day-precision date on the fields a past window reads (not a reminder date: a
  birthday reminder anchored in 1990 is no memory from then) and holds nothing now says
  `nothing is dated that early (the first dated is …); the best N of M outside the window:` and shows its best 3
  in the block, in `ids` (review of #987: not "from after it", which told the reader to discount the one answer
  and is false for a year-only memory, shown there too). On the replay it fires on exactly the 6 empty contexts (all conflict, all wrong in TW1), 0 boundary.
- **The replay** (no model spend): all 3,467 questions through MCP recall (facts, page 1, the bridge's clock, UTC,
  the potion embedder, meaning search in line on every one) on copies of the 20 OM10 stores, master (73aa3f1b)
  against this branch (cb72c786; rerun on master 1184e8ed with LC1 against fdb74012, every count below the same
  but wrong after/since blocks holding an edge-day memory 106, not 107), each from a `git archive` snapshot, serially; the branch run twice, identical.
  Main results equal master's, id for id, on every question outside "as of" and the 25 changed windows; the
  before-block equals master's on all 3,043 questions that are not "after"/"since", a changed window or a P-E
  firing; on "as of" the header line (what is matched, shown, faded) is unchanged everywhere: the lead moves order,
  not what is kept. Changed, by time word
  (TW1 right / wrong): "after" before-block 278/113 of 278/113, main 0; "since" block 1/1 of 1/1; "as of" first
  result 58/13 of 725/187 (top ten in any order 539/135); a bare date or "during" (the P-D windows and P-E) 18/7
  time lines; nothing else. By type, first result changed (right/wrong): basic fact 22/6, dynamic update 12/4,
  generalization 7/2, boundary 11/1 (of 756/72), conflict 10/1, multi-hop 3/6. Scripts and outputs:
  the HR2 session scratchpad (`replay.ts`, `a2m.py`, `pbm.py`); the paid answer-only run is the benchmarks seat's.
- **Doors.** All four are facts-path only: `readTimeAsk` has one caller, facts recall. Tests through MCP `recall`
  (`test/recall-hr2-halumem-round2.test.ts`): 8 fail on master for what they check, 6 guards pass on both (a one-day
  and a stated range keep TW1's block, a much stronger old match leads, "by" keeps its order, a question that is
  only time stays empty, a window inside the store's time keeps TW1's answer).

## 2026-12-11 — a stated date past the sixth word of an event phrase (DB4)

- From the OM22 review §4a. The event anchor kept the first six words of "during/around the …", and
  HR2's stated-date rescue looked for a digit only in those six, so "during the bias audit initiated
  on April 30" searched "bias audit initiated on April" and "during the long quarterly budget review
  meeting on April 30" dropped the date entirely (a hard wrong window in 11q0). The digit test now
  reads the whole phrase to its first question word; the six-word cap bounds only the anchor's search
  words. #987's `own` test still bounds the date to the phrase ("the review of the 12-02 handoff"
  stays an anchor).
- Parser-only replay, master against this branch: 513 logged recall questions 0 changed; LoCoMo 1,974
  0; BEAM 400 1 (the 11q0 question); HaluMem 3,189 2 ("during the dialogues from February to July
  2037", "during the language arts workshop on August 4th, 2029"). All three now read the stated time.

## 2026-12-15 — FR2 part A: "the line alone was enough" beside each rating

- Instrumentation for the footnote-line experiment (FR2 part B): how often a footnote did its work from its
  line, unopened. Fable's read of the footnote data (12-10) asked for it as a yes/no beside the score, not a
  fifth level, so old and new ratings stay comparable (902 of 1,171 useful ratings needed no open, 11-12). FR1's
  ratings check (12-10): ratings can judge experiments with a correction; opens and boundary credit can't, since
  ~85-90% of real footnote use works without an open.
- Where ratings are collected: only `session_end`'s `rated` (chapter takes `drewOn`, not `rated`). The field is
  an optional `lineEnough` on each item; the item schema carries the words ("The line alone was enough; I
  didn't need to open it."), the Stop ask does not (it is paid every turn). +101 B on claude.ai's tool list.
- Stored on the rating inside the `recall.rated` row's JSON: no store-format change. Loose read (booleans,
  yes/no/true/false words); anything else is left out and the score still counts. Absent = unknown, so every
  older row, and every `events.rolled` day summarized before it (its lane stats have no `lineEnough`), reads
  unknown; `mergeRatings` and `lineEnoughOf` tolerate the old shape.
- The schema says `boolean`; the yes/no/true/false words are only a fallback for hosts that send strings (the
  server doesn't enforce the schema). A host that validates client-side never sends them.
- Fill rate is the risk (review 12-15): the ask lives only in the item description, so raters may answer it
  rarely and mostly when it's an easy yes. Read `probe-oq4`'s unknown share after ~3 days; under ~30% answered,
  3-5 words in both per-turn ask clauses is the fix (a per-turn cost: Mike's call).
- `probe-oq4`: a `line y/n/?` column on each lane row, and a `line alone enough, <lane>:` line with yes and no
  by score 0–3, for lanes with any answer.

## 2026-12-15 — OM27-A: forward dates, the window after, month anchors (weak-writer review P4 (i)-(iii))

From the OM-27 weak-writer review (`~/counterparts-notes/2026-12-15-om27-weak-writer-review.md`, P4). Bugs for every
writer; no score claimed. All facts-path only (`readTimeAsk` has one caller).
- **(i) Forward dates** (`time-ask.ts#forwardDay`, `#forwardMonthYear`). In December "the conference starting January
  20" read as 11 months back, and asked on 08-02 "starting September 15" as last year's (BEAM Bl092). With a word of
  `FORWARD_ASK` ("starting", "upcoming", "next", "planned", "will", …) and no past verb (`pastAsk`), a yearless day
  with no bound word, or a month ("in January", "early January"; not "since"), takes the coming year when that is
  nearer today. `yearFor` itself is unchanged, so a question with no forward word keeps it ("on 5 December" asked in
  November is still last year's; "the trip on January 8" asked in December is still this January). Bounded dates keep
  their own rules (`dated`). A yearless range ("from January 20 to 22", "1/20-1/22", "between January and March")
  takes the same rule on its first end, unless a bound word stands in front. A perfect tense looks back whatever
  forward word follows (`PERFECT_ASK`: "the diet I've been on starting January 20"). *Left:* the ungated variant
  (any non-past question) changed nothing more on the replay.
- **A window still to come that holds nothing (fix round of #1004).** A plan the writer dated by the day it was TOLD
  ("signed up for the conference starting January 20", `occurredOn` 12-10, no reminder date: the weak writer's W5
  shape) asked on 12-15 now falls in a window still to come, and its date is outside it; master had found it only
  because it read last January and P-E fired. Now such a window, stated (no anchor, soft word or clock), with topic
  words, page 1, holding no match, shows its best `FACTS_FROM_BEFORE_SIZE` told before it under "nothing is dated or
  due then; the best N of M told before it" (`fromBefore.ahead`, recall event `time: "told-before"`). It never pads an
  answer with results. *(Changed 2026-12-26: it shows beside results too, up to five, labelled "told before it, not dated
  in the time asked"; `mcp/NOTES.md`.)* A row with a reminder date on or after the window's first day, or a repeat, is never one
  (`beforeWindow`'s refusal): that was #904's real bug, a reminder due after the window read as an answer, which is
  why #904 turned the before-block off for windows to come altogether.
- **(ii) The window after** (`mcp/facts.ts`, `FactsResult.fromBefore.after`). A stated day, range, week or month that
  holds no match and has none before it now shows its best `FACTS_FROM_BEFORE_SIZE` from after it, labelled "nothing
  from the time asked; from after it instead". Bl092 had shown "Nothing matched" over 78 matches all after the window:
  P-E's "nothing is dated that early" was blocked by one unrelated row dated before the window, and TW1 looks only
  before. Not for an open start or end, "since", an anchor, a soft word, a clock, a window still to come (#904's rule:
  what is learned by now is all before it) or a question that is only time. The recall event says `time: "after"`.
  Note: with (i), Bl092 itself reads the coming 09-15, a window still to come: on the W store it now shows "nothing
  is dated or due then; the best 3 of 78 told before it" (its gold is "no information"); on the C store one row
  dated without a day lies inside, so nothing is added there.
- **(iii) Month anchors** (`mcp/facts.ts`, the event anchor). The anchor took the row's `occurred_on` first day, so an
  event dated 2024-05 was 04-29..05-03 while window membership reads the whole month. A month or a range is now all of
  it ± `FACTS_ANCHOR_DAYS`, and the time line names it ("→ 2024-05"); a day is unchanged, and a year-only date or a
  range longer than 31 days is still read as its first day (a season is no anchor; review of #1004).
- **Replay.** Parser-only, master against this branch, each question at its own asked day: 596 logged live recall
  questions (the owner's transcripts, Denver) 0 changed; LoCoMo 1,986 0; BEAM 400 1 (Bl092). No-model recall (the
  bridge's search, pages to 20 ids) on the OM-24/OM-25 stores: W (gpt-4.1-mini) LoCoMo 4 pages change, all (iii);
  BEAM 1 (Bl092, (i)); C (Opus) LoCoMo 7, all (iii); BEAM 1 (Bl092). HaluMem (OM-13, Opus, 3,467 at each store's
  question clock): parser 0, recall 0. (ii) fires on none of the 8,239 pages; the told-before block (fix round) on 1, Bl092 W: it is a live and unit-tested path, not
  a board one. Of the 11 LoCoMo pages (iii) changes, the gold answer's words are on the page as often or more after
  (3 of the 7 C changes are ranges, beyond the review's "month"; kept, since none lost the gold).
- **Doors.** Tests through MCP `recall` in `test/recall-om27a.test.ts`; four fail on master for what they check, the
  guards pass on both.

## 2026-12-15 — HB1: owner rulings are not habituated (Mike's ruling, board #183 item 2 option a)

`habituation.ts`, `tunables.ts#HABITUATION_EXEMPT_RULINGS` (default on). The read is in `docs/CHECK-AFTER.md`, "HB1".

- **The marker is LT3-P's, reused.** `owner-preference.ts#aboutOwnerPreference`: about the owner or us, and `said_by` not
  `self` or `inferred`. Not the wide `ownerPreference` (LT3-D's), and not a new test. An owner-said note with no `about`,
  and anything the counterpart wrote or inferred, is still habituated.
- **Applied where the ids are read.** `habituatedIds` (the gate's lift and the belief slot's rest) filters through
  `habituatedFrom`'s new `exempt` predicate, one `store.row` read per memory that would be habituated. The rating rows
  and the box-3 note keep counting every memory, so flipping the switch needs no rebuild and the exemption never has
  to be undone. A row that can't be read is not exempt (the old behaviour).
- **Overlap with LT3-P (read due 12-22).** Same predicate, same memories. LT3-P's old/new arms differ in how a cued
  preference is SHOWN; this changes whether a preference rated 0 fades, in both arms alike, so it moves LT3-P's "old"
  baseline (a preference that used to fade after two 0s now keeps showing as a title). Read LT3-P's table with it.
- `habituationExempted` counts the ones held out (would be habituated but for the switch); the doctor's Feedback loop
  line says it ("N owner rulings exempt"), for HB1's CHECK-AFTER read.

## 2026-12-18 — LT3-P's marker narrowed to standing rulings (Mike 08:35; HB1 narrows with it)

`owner-preference.ts#standingShape`, read by `aboutOwnerPreference`, so LT3-P's pick and HB1's habituation exemption
both narrow. The arm and its assignment are unchanged.

- **Why.** The first LT3-P read (12-18, private notes) hand-read 45 of the 180 distinct memories shown: about half
  were not rulings: dated events, thanks, family news, other people's words, the counterpart's own self notes, stale
  one-offs.
- **What the fields can say, measured on a read-only copy of the owner's store (12-18), over the 272 distinct picks
  logged 12-15 to 12-18.** Each filter's drops were read by hand:
  - `event_date` set (7): reminders and dated events ahead; no ruling.
  - `status` planned / proposed / asked (26): mostly one-off plans, ideas, questions; 5-6 standing instructions
    lost with them (a standing go marked planned, a ruling marked asked, a design principle marked planned).
    **Review cut it to `proposed` only** (5 dropped, all ideas, 0 rulings): planned/asked dropped 6 real rulings
    for 8 non-rulings, and a ruling dropped here also loses HB1's exemption and can fade. With that: ~32 of 272
    distinct picks (12%), ~51 of 543 per-turn picks (9%), about 1 ruling lost.
  - `said_by` empty while `status` or `occurred_on` is set, or learned on or after `SAID_BY_SINCE` (2026-10-08,
    0.3.12, store v12) (18): unattributed rows written since `said_by` existed; all but one an event, another
    person's words or the counterpart's own. A row learned before v12 with no marks still passes (about 35 picks,
    most of them early rulings).
  - `kind` self unless `said_by` owner: the counterpart's chapters and self notes. Kind `self` said by the owner
    stays: the motivating ruling (paste-ready text never in a quote block) is one.
  - A title that records a thanks (`THANKS_TITLE`, 3): the only word cue, because no field marks it.
  - Together, as first built: 51 of 272 distinct picks (19%), 81 of 543 picks counted per turn (15%).
- **It removes only part of the junk.** The read found about half the picks were not rulings; this drops about a
  fifth, so roughly 40% of what is still picked is not a ruling. Of the 14 non-rulings the read named, 6 still pass
  (owner-said events, thanks with no "thanks" in the title, family news, a project goal, his words about a family
  member).
- **What the fields can't say.** `occurred_on` is the day a ruling was said as much as the day an event happened
  (most owner rulings since October carry it), so it is not a filter. `status` done is mixed (rulings are marked as
  said with it). Two more were scored and left out: a non-owner person among `memory_subjects` (it flags rulings that
  name a partner or a tool as often as news about other people) and the feelings count (the motivating ruling
  carries the most feelings of any pick). So "memories about other people" is not filtered when the owner said
  them. What still passes: owner-said family news, his views, and one-off events with no status, which no field
  tells from a ruling. A ruling marker
  at write time would be the root fix; this is the cheap step before the 12-22 read.

## 2026-12-18 — FR2: both ask clauses name `lineEnough` (Mike 08:35)

- The read (12-18, 0.4.9, 701 ratings over 6 sessions): 12% answered `lineEnough` (footnotes 10.6%, loud 18.2%),
  every answer a yes, no 0-rated memory answered. Under the ~30% bar the 12-15 entry set, so the fix it named:
  `RATE_CLAUSE` (Stop ask) and `RATE_ASK_CLAUSE` (Desktop write-up ask) now read "`rated` 0–3 each footnote shown
  since you last wrote, each with `lineEnough` true/false, …". "true/false" asks for both answers, not only the
  easy yes. +35 characters per ask;
  the Stop ask's pinned ceiling goes from 970 to 1,000 characters.
- Check in `docs/CHECK-AFTER.md` ("FR2: `lineEnough` in the ask"): about a week after the release carrying it,
  target 30% or more answered; revert the words if it doesn't move.

## 2026-12-22 — LT3-D ended and removed: nothing is held back for low ratings

- The read (`docs/CHECK-AFTER.md`, "LT3-D") found the hold picked the right memories but touched about 4% of
  footnotes and moved nothing visible, so the control arm's path, "shown as today", is everyone's. `demote.ts`, the
  `held` verdict, the see-also check, the `LT3D_*` tunables and the probe's tables went; the 2026-12-01 entry above
  is how it worked.
- `ownerPreference` and `PREFERENCE_TAG` went with it: LT3-D's exemption was their only reader. LT3-P's pick and
  HB1's habituation exemption read `aboutOwnerPreference`, unchanged.
- What it left in a store stays and is ignored: `lt3d`, `arms["lt3d-demote"]` and `steps.lt3dHold` on decision rows
  until they roll up, and the box-3 note `lt3d-hold`. Doctor's step line names `lt3dHold` while such rows are in
  its window, as it does any step it doesn't know. `test/ended-arms.test.ts` holds a store with all of it.
- `surfaceSetFields()` loses `lt3d`, so `tools/parallel`'s surface hash moves, as it did when the field came in.

## 2026-12-22 — OQ4's header arm removed: "may be relevant" for every session

- The by-arm read (`docs/CHECK-AFTER.md`, 2026-12-15) kept step 2. The `oq4-header` entry, its branch in `index.ts`
  and `RenderInput.footnoteHeader` went; `render()` reads `FRAMING.footnoteHeader` alone. The step 0 and 1 strings
  stay beside it, as before, so a step still reverses by one line.
- LT3-P's is now the one live arm. `armOf` and `armedChoice` have no caller in the recall build until a change whose
  "new" is the shipped default is armed; the pattern is kept and tested on made-up changes
  (`test/session-arms.test.ts`).
- Old rows naming `oq4-header` still read; `probe-oq4` prints a by-arm table for live arms only.

## 2026-12-22 — a summary's line leads with the folded memory that matched (lightly held)

**Why it was as it was.** 10-11 (`8b2da4a9`): earlier versions had been shown 55 times after a later
memory settled over them, 51 without it, so the head stands in for what it settled over. A fold is
written through the same door as a change, so its parts got the same rule. 11-14 (`cb3f09b8`,
`2683d2f6`): a fold's part is not out of date, so its label became "folded into", on purpose words
only. What was left: the turn matches a fact by its title, and is shown a summary titled by its week,
with the fact as one bare id among several.

**What changed.** The words again, not the rule: the summary still stands in, and its line names the
part in front. `fold-lead.ts` reads the gate's verdict rather than asking its questions again.

- **Title only from the render.** The verdict and the durable row carry `part`, an id; an erased
  memory's title is nowhere to outlive it.
- **The other parts' ids are left off that line.** They were bare ids, and opening the summary names
  them. A line with no lead keeps them.
- **The part is not recorded as shown.** The summary is, as before, so dedup, habituation and coverage
  count one line once. Its id is the first on the line, though, so a rating or a `drewOn` by it goes to the line,
  unless the memory tools already gave the session that part (opened, found by a question, or listed as a
  neighbour of a save): then both read it as itself, so an open is its one use.
- **LT3-P's pick has no lead, in either arm.** Its full showing is recorded apart (`lt3p.full`), where
  `ledLines` doesn't look; and the arms are compared on opens of the pick, which a lead in the "old"
  arm would draw to the part.
- **The leads give way first.** Before anything else is cut, weakest line first, and each line goes back
  to its old words. `part` is on the row only for a lead that was rendered.
- **What no record shows.** 11-14 also told the night to keep rulings and lessons out of folds, because
  a fold says what holds NOW: the week's own outcome can overtake a part with nothing recorded over it.
  A lead then puts that part's title in front, with the summary after it. Read by hand in the check.
- **A part below reach isn't named.** A fold halves its parts, so a routine one often is. It would
  not have shown by itself either.
- **The folder setting is stricter here than for a memory the words reach alone**, which it does not
  stop at a prompt: this follows see-also, as the title is carried in by another memory's line.

**Cost.** Session start and prompt hooks replayed over 29 questions on store copies, no model: a
turn's block went from 616 to 658 bytes at the default 2,048 budget (629 to 674 at 9,000): +43 on
average, +163 at most, no footnote lost, largest block 1,108 bytes. 36 of 41 summary lines gained a
title (37 of 42 at 9,000); in the other five the words reached the summary itself and no part enough.
Test: `test/fold-lead.test.ts`. Check: `docs/CHECK-AFTER.md`.

## 2026-12-22 — A turn's lines close on whole sentences

- **A loud line** was clipped at 240 bytes mid-word with "...", carried no id, and showed a memory's first paragraph
  as if it were all of it. It now closes on a sentence (`core/excerpt.ts`), brings along what limits sharing, from the
  next paragraph too, and says how much it leaves out with the id. A preference in full (LT3-P) the same, at its 1,000.
- **The budget didn't move, and nothing added costs a line.** When the block doesn't fit, it is the plain one again, each
  line clipped as before, and is trimmed as that one always was. The first version (`tight`) kept the notes, and the
  privacy review of b61460e3 found them costing a footnote. The price: in a block that is full, a line can still end
  mid-word with "..." and lose a condition.
- **A chapter that comes to mind leaves out its sentences about a deleted memory** until the night cuts them
  (`self/mentions.ts#shownBody`), as recall and the wake do; so do the memories listed beside a save, which can be a
  chapter's summary. The same review: the whole body made more of a chapter showable than its first paragraph had.
- **Only as much of a long memory is read as its line could use** (an 80 KB one took 60 to 235 ms).
- **Cost:** no loud line came up in 227 replayed prompts, so blocks were rendered directly, old and new, from an invented
  store's memories, 676 of each shape at 2,048 and 1,500: one loud line and six footnotes, +79 bytes on average, +258 at
  most; three and six at 2,048, +239 and +579; three and fourteen, the same block 663 times in 676. No line lost, never
  over the budget. More blocks count as near it (`pressure`): 138 of 676 for three and six.
- **One-line footnotes stay 150 bytes.** A cut title ends "… (more)" at a word (it was "..." mid-word), and an untitled
  memory's first line ends "(more)" when the memory says more. A title that leaves a condition out ("Priya is unhappy
  at work") still says nothing about it: only the header's "expand an id with recall before citing one" does.

## 2026-12-22 — an old fact keeps its label after its replacement is forgotten

**The problem.** On a copy of a real store, 159 of 2,031 live replaced memories showed no label: their
replacement had been forgotten (146) or itself corrected (13). Recall printed them as current.

**Why it was so.** #311 (10-01) decided a gone holder "hides nothing": an answer whose question was
later removed should come back rather than vanish. That was for the wake, which HIDES a replaced
memory, and almost nothing was being forgotten yet. #408 then gave the label the same rule, so a label
vanished with its holder too. Hiding still follows #311; only the label changed.

- **A lookup beside `headOf`, not a change in it.** About twenty callers use `headOf` to hide, swap,
  skip or close. Following the chain there would have hidden the 52 with a live end behind it.
- **Corrected in the middle.** Read by hand: in all 11 chains with a live end, what corrected the
  replacement carries the thread on, and none says the old memory holds after all. If one ever does,
  the label still points at the memory that says so.
- **Held for deletion.** The label used to print the id of a replacement deleted in chat until it was
  erased (24 hours). It now names the one before it, or one after it that still stands, or nothing.
  Facts mode keeps "a later version" when there is no other.
- **Its replacement deleted, or erased since** (2026-12-23, revised, lightly held): "Earlier (its replacement
  was deleted)", then "(… was erased)", and "Corrected (the correction was erased)", with no id. It had no
  label at all, so it read as current. An erase now keeps the pair (`store/NOTES.md`), and `notCurrent` is
  `headOf` or that; the wake goes on hiding it (`self/index.ts#settledOver`), as during the hold.
- **Past a fold, only live ones** (reviews of #1091): when a fold, or what changed it, was corrected or
  forgotten, the walk stops with the answer it had. What happened to the fold may be about another part.
- **Changed back** (same reviews): when the chain returns to the memory by the last settle made, it
  is current, whatever is live on the way. Last by the settle trail's sequence, not `pairOrder`: a pair the
  dream flagged early can be the last one settled. By an older one, the newer settles still stand.
- **Checked against `headOf`** in `test/earlier-grid.test.ts`: every difference has a reason. **One known
  exception, not in the grid and not fixed:** X replaced by P and by Q, Q held for deletion and itself replaced
  by N. The label says P where `headOf` says N, for the 24 hours of the hold.
- **Beside a fold's lead** (`fold-lead.ts`): a summary whose own replacement has faded now says so,
  and then leads with no part, by that file's rule.

**Cost.** Replayed through the prompt hook at the default 2,048 budget on two copies, before and
after: 459 turns (300 ordinary titles, and the 159 themselves as the question), the same ids in the
same order on every one, no footnote lost, +0.9 bytes on average and +56 at most. Over the last 3,000
recorded turns the labels would have added 0.17 bytes a turn: 12 turns showed such a memory. A lookup
takes about 0.1 ms, only for a memory something replaced.
Test: `test/earlier-after-fade.test.ts`. Check: `docs/CHECK-AFTER.md`.

## 2026-12-23 — who a prompt names (PEOPLE-2, off by default)

`core/person-cards-show.ts`, placed by the host under the recall block in what room is left, so recall, the reminders
and the "since you started" line keep theirs. What a card showed is its own gate kind (`card`), never `surfaced`:
credit, ratings and habituation don't read it, and `loadGateState` skips it, so a card row written at a session's start
can't make the first turn read as a damaged session. Test: `test/person-cards-show.test.ts`.

## 2026-12-23 — a card's facts are not candidates (PEOPLE-2)

A person card's fact is a live memory, so recall brought it up beside its original, with the
switch off and after the card had hidden it. For now it is left out by id everywhere recall looks:
`recallableRow` (the turn, its footnotes, see-also), facts and meaning modes, `scanOne` (the wake),
the link walk, a write's neighbours and the write-up check. The searches take it as `without`, so
thirty facts about someone don't use up the places of what she actually said. By id it opens only
while its card would show it (`person-card.ts#cardFactHidden`). It is still in the index, for the
console's removal search.

## 2026-12-31 — years, and a month named with "last" (lightly held)

"What did we do last year" opened no window: `time-ask.ts` read weeks, months, dates and ranges of years, but not a
year alone, so the first week of January would have answered from every year at once. Nothing had ruled it out (the
P1 follow-ups name "<month> last year" as not yet read). Now read (`yearAsk`, `relativeMonth`):

- **"Last year", "this year", "next year", "in 2026", "2026" alone**, plus the rolling ones ("the past year", "in the
  last year", "the past two years", "the next year") and "earlier / later this year". **Exact.** A week or a month
  stretches two days because a thing is often told a day after it happened; on a year that would put January 1 and 2
  inside "last year" in exactly the week people ask. What is lost: something that happened on December 31 and was
  told on January 1 with no event date is this year's.
- **"This year" asked about the past ends today** ("what did we do this year", "what happened in 2027" asked in
  2027; past verbs only, `RANGE_PAST`, so "what was planned for this year" keeps the whole year), as "this week" and
  "this month" do. Otherwise it is the whole year, so a plan or a reminder dated
  later in it is inside ("my goals this year"). The reason is `mcp/facts.ts`: a window reaching past today reads
  reminder dates, and a whole-year "what did we do this year" listed every repeat due through December.
- **"Last December" is the most recent December before the month we are in**: asked in January 2027, December 2026;
  asked in December 2026, December 2025, as "last Saturday" asked on a Saturday is a week back. In every other month
  it is the same month a bare "in December" names (`yearFor`); they differ only inside that month, where "in
  December" is the one we are in. So "last March" asked in June is this year's March, not last year's: some people
  mean the other, and "March last year" says it outright.
- **A four-digit number is a year only after a word that makes it one** ("in", "during", "throughout", "from", "back
  in", "the year", a bound word), or as the whole question. Never a price, a number with a unit, part of an id, a
  longer number or a date, the start of a span of numbers, "cut it by 2000", or a count of what follows ("in 2000
  characters": a year ends where the text does, before punctuation, or before a word that goes on with the question,
  as a range's year end does).
- **A year that names a thing opens no window**: "the 2026 budget", "2026's budget", "last year's taxes", "this
  year's goals", "last December's trip", "taxes for 2026", "my goals for 2027". Asked on January 4, what was said
  this month about last year's taxes is part of the answer, and an exact fence would hide it (nothing after a past
  window is shown while it holds a match). Nor "the last year of school" or "my last year at the mill".
- **Read after every narrower time**: "yesterday", "last week" or "December 2026" in the same question is the time.
- **A stated year is the person's fence**, as a stated month is (review of #985): the lift (`FACTS_THIN_INSIDE`)
  stays for windows the system guessed. It still hides nothing whole. A year with matches: the header counts what
  matched outside it and the best three from before it follow. A year with none: "Nothing matched inside the time
  asked", then the best few from before or after it under a label that says so (P4(ii)'s block, unchanged).
- **"My goals this year", asked in January**: most of what bears on them was told in December. `mcp/facts.ts` showed
  what was told before a window that began before today and reaches past it only when the window held nothing; now
  also when the question is not about the past (`PAST_ASK`), whatever the window ("what's on in December", asked
  mid-month, too).
- **Not built:** "a year ago" and "N years ago" (around this day then, not a calendar year); "early last year", "the
  end of 2026"; a day with "last year" after it ("5 December last year" is still read by `yearFor`); "between last
  year and this year"; "the summer of 2026"; "for 2027" as a time. The benchmarks were not replayed: their questions that say "in 2023"
  now open a window where they opened none.

Tests: `test/recall-year-windows.test.ts` (three zones at 2027-01-01, 01-04 and mid-year, one instant where the zones
disagree on the year, and through `remember` and `recall`).

### Review of #1216 (2026-12-31): when in doubt, no window

A wrong window hides a person's memories, so the round narrowed what is read.

- **A bound word bounds a month or a year still to come**: "by next March" is every day through March ("zqroof by
  next March" had 0 matches where master had 6: the month alone, exact), "before next year", "after next March". And
  "by / before / until next month", which master read as the month alone, by the same guard. A day still to come
  keeps its own reading ("by tomorrow" is tomorrow), as before.
- **"Year" alone and "from" make no year**: "tax year 2025", "fiscal year 2026", "model year 2019", "the lease
  contract from 2024" name a thing. "The year 2026" still reads; "from 2026 on / onward" is since 2026.
- **A year in a statement before the question is no window** (`inLeadIn`): "Moved to Tarn in 2019, what's my address
  now", "I started in 2021; who is my manager". A year, or a month or year named from today, counts only when no later
  clause asks, or its own clause asks, or it stands alone in its clause ("In 2026, what did we plant"). **The same
  flaw is still there for a month or a full date** ("Moved to Tarn in March, what is my address now" is March;
  "I started on 2021-03-04; who is my manager" is that day): left, not this round's.
- **A year written out is a guess** (`TimeAsk.guessed`: "in 1987", "2026", "back in 2025", "the year 2026"): the
  existing lift applies (`FACTS_THIN_INSIDE`, and as a bare clock, as soon as it holds nothing and elsewhere does),
  and the header says nothing was filtered. "Born in 1987" hid an undated fact told later; "what did Orwell say in
  1984" showed its one match only as outside. "Last year", "this year", "next year", a month named from today and a
  bounded year stay the person's fence.
- **Two years in either order are both meant**: "this year and last year" was last year alone.
- **Beside a soft word a year is not read**: "recently, in 2026" and "lately this year" are the soft week they were.
  A month beside one is still the month, as before.
- **No recorded question set in this repo** to replay without a model. Every string literal in `test/` (34,625) read
  by master's reader and this one at two clocks: 74 readings differ, each on a sentence with a year phrase in it
  (mostly memory bodies, which are never the question), none on a test's question without one.
