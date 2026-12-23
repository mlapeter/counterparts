# `self/` — interface gaps

Things this module needs from a neighbour and worked around instead of editing. Each
entry names the owner, the workaround now in the code, and what the real fix looks like.

## 0. The identity core's home row — `schemas/`'s requirement, ADOPTED with one caveat

**Closed 2026-09-24** — the owed seam test is `test/seams.test.ts` (mints via `ensureIdentityCore`, asserts `status-on-identity-refused`).

**Owner:** this module (`schemas/INTERFACE-GAPS.md` §5 filed it here, mid-build).
**Needed:** `schemas/` refuses to birth `kind: "self"` in two independent layers, so the
row that says *the self exists as an entity here* can only come from `self/`. Without it,
its placement rule degrades from `status-on-identity-refused` to `entity-unknown` — the
wrong refusal, silently, on the guarantee that carries the ~72 KB lesson.
**Adopted:** `Self.ensureIdentityCore({ name, aliases })` mints exactly the asked-for
shape — `type: "schema"`, `kind: "self"`, `meta: { role: "entity", name, aliases }` —
idempotently (a second call returns the existing row; a second core is a category error).
`boundary({ identityCore })` is the door that reaches it, so it is not a method waiting
for someone to remember it. `findIdentityCore(store)` is the read.

**The caveat, stated so it is not mistaken for agreement on everything:** this module
mints a PLACE, never a claim, and it does not invent a NAME. `ensureIdentityCore` with a
blank name returns `reason: "no-name"` and writes nothing — the core's name is the
owner's, arriving from the adapter at install. Whoever wires the composition root owns
that string; there is no default and there will not be one.

**Two divergences from what §5's wording assumes, both deliberate:**

1. **There is no identity *document* here to mint.** Identity STATEMENTS are ordinary
   memories carrying strength (contract §4 drops v1's identity index; module-map ruling 2:
   nothing is born into identity; promotion is a core lane at consolidation, `physics/`
   §5.3 — the old N = 3 rule went with the v8 lanes, 2026-09-26). The schema row is
   one empty home, not the self-schema's content, so `schemas/` will index a place with
   nothing in it — which is what "a newborn schema is empty except its names" says, and
   the right outcome, but not what "self writes its core" might suggest.
2. **`schemas/` can also answer its question without this row.** `store.list({ band:
   "identity" })` is the index-free way to know whether an id is identity-band, and it
   needs no cross-module minting contract at all. The row is adopted because §5 asked and
   it is cheap; if the seam test ever gets awkward, that read is the simpler fix.

**Seam test still owed (the coordinator's, not mine — it must not import `schemas/`):**
mint through `Self.ensureIdentityCore`, then assert
`schemas.addCurrentState({ entityId: coreId, ... }).reason === "status-on-identity-refused"`.

## 1. The episode input shape is a SEAM, not an import — `remember/` owns authorship

**Owner:** `remember/`.
**Needed:** episodes arrive from the experiencer's authorship path (contract §3: the
end-of-session write *is* the front door the lived-salience doctrine names). v1's
self-store tool is superseded by exactly that path, so `self/` has no tool surface and
depends on someone else handing it prose.
**Have:** `remember/proposals.ts` exports `ProposalDraft` / `Proposal` with the fields
this module needs (`content`, `title`, `aliases`, `claimed`, `salience`) plus a great
many it does not, and the dependency direction is wrong: authorship is upstream of the
self, so `self/` must not import `remember/` (a test asserts the absence of that import).
**Workaround:** `episodes.ts` restates the shape it accepts as `EpisodeProposal`
(`sessionId`, `content`, `title?`, `handles?`, `happenedOn?`, `claimed?`, `salience?`,
`day?`) with its own `intakeEpisode()` validator returning reasons. `handles` is this
module's name for what `remember` calls `aliases` — named handles are aliases, not a
second lookup path (contract §3, §9.2).
**Real fix (the coordinator's, at the seam pass):** one direction of dependency, declared.
Either `remember/` calls `Self.appendChapter` / `Self.ingestEpisode` with its own
`Proposal` narrowed to these fields, or a shared `core/types.ts` grows an
`AuthoredMemory` both modules read. Until then the two shapes must be kept honest by
hand, which is the thing this file exists to make visible rather than silent.

## 2. `store/` has no metadata index — `unresolved` and `protected` cost a full scan

**Owner:** `store/`.
**Needed:** the threads lane is "memories flagged `unresolved`" and the enumeration is
"memories flagged `protected`" (contract §5, constitution 16, scar §2.19).
**Have:** `list({ type, kind, band, archived })` — no `protected` filter, and prose `meta`
is not queryable at all. `protected` is a real column in box 2; `unresolved` is a prose
`meta` key.
**Workaround:** `scanActive()` reads every active memory's prose once per boundary, and
`enumerate()` reads them again for the protected list. Correct, and O(store) per boundary
call — acceptable because it runs at a boundary and never at wake, but it is the wrong
shape at 10⁴ memories.

**Amended 2026-09-04:** wake no longer reads *only* one meta row. A wake that is a
DELIVERY also reads the lived day and one `COUNT(*)` over `memories`, because the delivery
preface states how big the store is and a bundle rendered at yesterday's boundary cannot
know that. `Store.countMemories(filter)` is `list()`'s WHERE counted in SQL — deliberately
not `list().length`, which would materialize every id — and it is the one aggregate on the
wake path. A read that is not a delivery still pays exactly one meta row.
**Real fix:** `list({ protected: true })` (the column is already there) and either an
`unresolved` column or a store-side `meta` index. `episodes.ts`'s `findIngested()` and
`memoriesForEpisode()` scan for the same reason and would collapse to one indexed query.

## 3. `prospective/` does not exist — the horizon is caller-supplied

**Closed 2026-09-24** — `Prospective.horizon()` feeds the lane through `core/briefing.ts`.

**Owner:** `prospective/`.
**Needed:** "arriving occasions" is a briefing lane (behavioral-spec §1, contract §5
INPUTS: *the prospective horizon*).
**Have:** `Store.prospectiveFor(id)` answers "what windows does THIS memory have"; there
is no "what is due on day d" read, and no module owning the ordering.
**Workaround:** `BoundaryRequest.horizon?: HorizonItem[]` — the caller passes ids, in the
order it wants them, and `self/` ranks nothing: it resolves them at render time like any
other lane and trims them in `TRIM_ORDER` position. A caller that passes nothing gets an
empty lane, which is silent by design (an empty horizon is a real state).
**Real fix:** `prospective.due(day)` returning ordered memory ids, consumed here directly.
The lane, its heading, and its trim position are already built; only the source is
borrowed.

## 4. The published briefing lives in a `meta` row, not a render file

**Owner:** `store/`.
**Needed:** atomic publish of one text blob that the wake path reads with no computation
(contract §5 G1, §1 G5 — "an empty or short read is an error, never silently valid").
**Have:** `setMeta(key, value)`, transactional in box 2 — genuinely atomic, so a
concurrent reader sees the old bundle or the new one and never an empty string, which is
the property v1's non-atomic `wake.md` lacked. What it is not is a FILE: the owner cannot
read their own briefing in an editor, which is a constitution-6 smell ("prose readable in
any editor"), and box 2 is not where large text belongs.
**Workaround:** `BRIEFING_KEY = "self.briefing"`, one `setMeta` per boundary, integrity
verified from the sentinel on read.
**Real fix (store's call):** a `render/` top-level directory with a `LAYOUT` entry —
`paths.ts` is store-owned and this module may not edit it — written tmp+rename, with the
same sentinel check on read. The reader would then be `readFileSync` + `readSentinel`,
which is the same two lines.

## 5. The episode gate is injected, and its default REFUSES

**Closed 2026-09-24** — `core/bridge.ts#episodeGate` is wired in `counterpart.ts`, so the refusing default is unreachable in production.

**Owner:** `encode/` (the gate battery: secrets, precision, the emotion exemption).
**Needed:** "ingestion is ordinary and the gates apply — a first-person reflection is not
exempt from never durably encoding a credential" (contract §3, scar §2.7: episode
ingestion was v1's most heavily gated surface, 66% of all gate fires).
**Have:** `encode/battery.ts` exists but its input shape (`GateInput`) is `remember`'s
proposal-shaped one, and SEAMS.md items 2–3 record that it is still missing channels.
**Workaround:** `EpisodeGate` — `(text, handles, sessionId) => ok | {gate, reason}` — with
`NO_GATE` as the default, which REFUSES, exactly as `remember`'s does. An absent gate is
not an open one, and "NO_GATE_INJECTED" is a loud reason in the ingest result.
**Real fix:** the coordinator wires `encode`'s battery in at the composition root, and
this module's default stops being reachable in production. The `self.episode.ingest.refused`
event already carries the gate name, so the day the battery is wired the telemetry
distinguishes "refused by the real gate" from "nobody wired one".

## 6. `sleep/` expects a `RenderFn`; `Self.boundary` is it, minus the budget

**Closed 2026-09-24** — `budgetBytes` is a cycle option (`sleep/cycle.ts`) passed to `runBriefing`.

**Owner:** the coordinator (both modules were built in parallel and neither imports the
other — `sleep/briefing.ts` says so in its header, and a test on each side asserts it).
**Needed:** the re-render must be the cycle's LAST content write, after revision, so it
sees this boundary's own supersedes, promotions, merges and prunes.
**Have:** `sleep` injects `RenderFn = (ctx: { store, day, observer }) => { bytes?, elements? }`.
`Self.boundary({ budgetBytes, day, horizon? })` returns `{ briefing: { bytes, elements }, ... }`,
so the adapter is a one-liner **except for `budgetBytes`**, which `sleep`'s context does
not carry and this module refuses to invent (scar §2.18: the ceiling is a host
capability). The wiring is therefore a closure over the host's reported ceiling:

    const render: RenderFn = (ctx) =>
      new Self({ store: ctx.store }).boundary({ budgetBytes: host.ceiling, day: ctx.day })
        .briefing;

**Real fix:** `budgetBytes` joins `sleep`'s cycle options, sourced from the adapter, so
the closure is not the only thing standing between a host's real cliff and the render.
Until then: whoever writes that line owns the number, and a wrong one is visible — an
under-floor ceiling fires `self.briefing.overbudget` at every boundary.

## 7. Reference resolution for confirmations has no caller yet

**Closed 2026-09-24** — `core/mint.ts` routes a self-claim confirmation to `self.noteSelfConfirmation`.

`Self.noteSelfConfirmation` is the freeze seam: whoever decides that a fallback sweep has
produced a confirmation against an existing element calls it, and it resolves, decides,
counts and (only in the live arm) reinforces. Deciding *that* — which claim in a sweep is
a repeat of which element — is `remember/`'s crash-fallback path plus `schemas/`'s dedup,
and neither wires it today. Recorded here so the freeze does not become v1's
"documented in three places, enforced in one, consumed by nobody" (scar §2.6). The
guarantee that this seam is reachable is the coordinator's, not this module's.

## 8. The threads lane has no source on a migrated store — nothing carries `unresolved` — CLOSED FOR (1) AND (2) 2026-10-01 (`52384b0`, #313)

**Owner:** `remember/` (who mints and revises memories) plus `tools/migrate` (what came
across from v1).
**Needed:** the threads lane is "memories flagged `unresolved`", person-scoped first, oldest
first (contract §5, behavioral-spec §1). It is the lane that says *what we were in the
middle of*, and it is second only to identity in what a waking session actually uses.
**Have, measured on the live store 2026-09-04:** of 14,700 migrated memories, **zero** carry
the `unresolved` flag. v1's open threads did not migrate as threads — they came across as
ordinary memories — and nothing in v2 sets the flag yet, because opening and closing a
thread is a lifecycle this module deliberately does not own (NOTES §7). The store holds
2,862 skill-kind memories, so craft fills the moment it is given room; threads stay dark
regardless of `THREADS_MAX`, of the identity share, or of any other cap. Said plainly here
rather than papered over: **the empty "Still open:" lane is a missing source, not a tuning
problem, and no number in `tunables.ts` will light it.**
**Workaround:** none, and none is wanted. The lane, its heading, its ordering and its trim
position exist and are tested; an empty lane renders as no lane at all, which is honest.
**Real fix, in the order they would land:** (1) whoever mints memories sets `unresolved` on
the ones that are genuinely open — the end-of-session authorship path is the obvious door,
since the experiencer knows what it left hanging; (2) something closes them, or they are
worse than nothing within a week; (3) optionally, a migration pass that re-reads v1's own
open-thread list and flags the memories it can still resolve — cheap, one-shot, and it is
the only way the pre-migration years get a threads lane at all.
**Status 2026-10-01 (lane 8): (1) and (2) are built.** `note` and a `session_end` entry take
`unresolved: true`; a later write that `updates` one and says `unresolved: false` clears the
old row's flag (`counterpart-deposit.ts#closeThread`; `true` moves the thread onto the newer row),
and `how: changed` or `corrected` takes it out of the lane by `settledOver`. The write-up
ask says to close what got done. `THREADS_MAX` is 5 now. (3) is not built.

---

## The cap has a day again, so the zone question is live again — REOPENED 2026-09-18, CLOSED FOR THE CAP 2026-09-23

**Closed for the cap and the page writer's night (owner's ruling 2026-09-23):** both take
the machine's LOCAL calendar day (`calendar.ts`, NOTES §22). What survives is the other
half named below and in NOTES §22: provenance dates — `learned_on`, the `date` on every
`adapter.ask` row — are still UTC, and they are `store/`'s and the hooks' to move.
**That half CLOSED 2026-09-25 by #231 (`ab9b6eb`), noted 2026-10-09:** `Store#today` is
the person's local date, so `learned_on` is too, and the hook stamps its rows with the
local date (`bin/hook.ts`). Rows written before then keep their UTC dates.

*The entry as it stood before, for the record:*

This closed on 2026-09-17, when the cap became the session's own for the
session's whole life: no day, so no zone. The cap is now the session's own **per
calendar day** (`MAX_ASKS_PER_SESSION`, owner's ruling 2026-09-18), and that day
is `Store#today` — UTC, the same zone as every other `date` in this store, on
purpose: two clocks in one store is a scar this repo already has a name for.

**The consequence, named rather than hidden:** an owner at UTC−6 gets the day's
allowance back at 18:00 local. A session working through the evening therefore
starts a fresh six mid-evening rather than at midnight. Nobody has reported
feeling it, and the pacer still spaces asks at roughly eight turns apart, so the
visible effect is at most a few more asks in a late session. The fix, if it is
ever wanted, is a per-owner zone — one clock, read wherever a day is decided —
and not a second clock bolted on here. **What the zone question also survives
in** is the `date` stamped on every `adapter.ask` row, which is the number any
"how often today" reading is grouped by.

## The tail verdict and the ask read the same state — CLOSED 2026-09-17

This said `noteOrphanTail` had to be handed the same `date` as the ask, or the
"what did the last ask not cover" telemetry would be computed against a
different day counter and report a cap for a day that had asks left — the shape
of finding one bug twice. With the cap on the session, both sides read the
session's own `asks` and there is no second counter to disagree with. The
guarantee is unchanged and now free: the tail verdict is the ask's verdict.

## 9. The nightly writer's claim wants a compare-and-swap the store does not have (2026-09-20, S2)

`writer.ts` claims a night by appending one durable row and then refusing to start a second
run while it stands. Between the read that finds no claim and the append that writes one
there is a window — small, but real — in which two hooks on two terminals, or two machines
against one synced store, can both claim the same night.

What would close it is a conditional write: `appendEvent` with a uniqueness constraint on
`(name, about)`, or a `setMeta` that fails when the key already holds a value. `store/` has
neither today; `setMeta` is insert-or-replace and `appendEvent` has no unique key but
`dedup_key`, which silently collapses rather than reporting that it collapsed — "the write
landed" and "somebody else was here first" are the same return.

**Not raised as an ask yet, because the cost of losing the race is small and bounded.** A
duplicated ask is one extra block beside one wake, inside an allowance that already permits
two; a duplicated `claude -p` is one extra model call and a second revision that the page's
own `ifVersion` refuses with a row saying so. The gap is filed rather than fixed so that if
`store/` ever grows a conditional write — F5's row work is the likely moment — this is one
of the callers waiting for it.

A `dedupKey` that REPORTED the collapse (`appendEvent` returning 0 for "already there"
rather than a seq) would be enough on its own, and is the smaller of the two asks.

## 10. There is no recency to sort a single day by (2026-09-20, S2 review)

`writer.ts#dayMemories` orders the day by salience and then by the store's own id order,
and the contract now says exactly that. What it would rather say is "and then the newest
first", because within one calendar day salience ties on almost every pair — every row has
the same `birth_day`, no uses, and identical decay — so the tie-break is what actually
decides which 40 of 400 the writer sees.

Nothing in the `Store` API can break that tie. `learned_on` is a DATE. `birth_day` is the
lived day. `newId` is six random bytes (`store/index.ts#newId`), so ids carry no time.
`list()` returns `ORDER BY id`, which is therefore arbitrary-but-stable rather than
chronological.

**The ask, if it is ever wanted:** an ordering key on `MemoryRow` that is monotonic in
insertion — the rowid `list` already sorts against, exposed; or `list({ order: "minted" })`.
It is one column that already exists in box 2 and is not published.

**Why it is filed rather than pressed.** The property the cut actually needs is that it was
CHOSEN rather than iteration luck (§1 G3), and a deterministic id order has that. What is
lost is only that "the end of the day" — often the part a person would most want written
about — has no better chance than the middle of it. Worth revisiting the first time the
page reads as if it were written about the wrong half of a day.
## 11. `store/` has no "give me this row's directory" seam — OPEN 2026-09-20 (F6)

`journal-file.ts` reaches `Store.dir` and joins paths under it. That is the owner's
decision 2 and it is stated at the top of the module rather than hidden, but it
does mean `self/` now holds a second piece of layout knowledge beside
`remember/spans.ts`'s: which directory it owns, and that the store classifies it
(`store/paths.ts#LAYOUT`). Nothing enforces the pairing from this side — a module
that wrote to a directory the layout does not know would break the store's own
`assertLayout()` at the next open, loudly, which is the safe direction but is a
runtime answer to a compile-time question.

**What would close it:** a store-owned seam that hands a module its own
classified subdirectory (`store.ownedDir("journal")`), refusing at the seam what
`assertLayout` today refuses at the next open. It is the same ask
`INTERFACE-GAPS #4` makes for the briefing's render file, and the two should be
answered together rather than twice.
Recorded against the store, where it would be declared: `store/CONTRACT.md` §7 question 5
(that module keeps no `INTERFACE-GAPS.md` of its own, so its open asks live in its §7).

**What does not need it:** correctness. `journal` was classified before anything
wrote it (scar §2.11) and a test asserts a snapshot carries the copies.

## 12. The hints lane is ranked once a day, for every directory — 2026-09-26

The wake is composed at the first boundary of a lived day and read from every directory,
so "Nearby" cannot prefer what was learned HERE (#238 tried a scope boost that followed
the boundary's scope, not the reader's, and it was dropped). Choosing per directory at
wake time would put ranking on the wake path, which is meant to compute nothing. Open.

- **The page writer's `off` mode does not reach the reflection** (2026-09-27): the
  reflection writes the page from the MCP server, which does not read the host
  configuration. Named in dream INTERFACE-GAPS §7. *(CLOSED 2026-09-27 by #256
  (`39ca6d0`), noted 2026-10-09: the server reads `pageWriter.mode` from the host's
  config, and with `off` the reflection writes no page.)*

## 13. No door reads a session's whole composed wake — OPEN 2026-10-10

What a Claude Code session is handed at its start is composed per session: the published
bundle (`Self#wake`), the delivery preface, this directory's handoffs, "Last here" and
"Work here" lines spliced in at delivery (`Counterpart#wake`), and the clock and plain
reminders above it (`claude-code/hooks.ts#sessionStart`). Nothing prints that composition
back. `counterparts rebrief` re-renders the stored bundle and prints its numbers, not its
text; the MCP `wake` tool composes the same text but is Claude Desktop's, and calling it
starts a NEW session; the dashboard reads the stored bundle, not a session's delivery.

It matters when a host cuts the wake. Claude Code 2.1.296 (measured 2026-10-10,
`adapters/config.ts#HOST_OUTPUT_CHARS`, `HOST_PREVIEW_CHARS`) saves a hook field past
10,000 characters to a file and shows the model about its first 2,000. The file is the
door today, and the preface says so (`briefing.ts#WAKE_WHOLE_SENTENCE`); the self page's
own top line names its doors, the `self_page` tool and `counterparts self-page`. A wake
that is cut and whose host saves no file has no way back to its lanes.

**What would close it:** a read-only door that composes this session's wake as the hook
would — the CLI (`counterparts wake --scope <dir>`, printing it) or an MCP read that does
not start a session — and the preface naming it beside the file. Not built on purpose
(2026-10-10): the owner's brief was to name the door if it existed and file it if not.

## 14. The published bundle's Yesterday line has no scope gate — OPEN 2026-10-11 (narrowed)

At a session start the Yesterday line is gated since 2026-10-11 (`Counterpart#yesterdayFor`
with a reader, `#nameableHere`): another directory's chapter is named by title only on the
About-me gate, and counted otherwise. The PUBLISHED render — the turn-end's and `rebrief`'s,
composed for no one session — still names every folder's titles (confidential chapters left
out, `handoff/last-here.ts#chaptersOn`), because the gate is relative to a reader it does not
have. That text reaches a session only when the session-start assembly falls back to the
published bundle (`Self#assemble` returns null): a bundle an older build published, or a host
whose ceiling differs from the one the bundle was composed under — which can last, for a second
host on another budget, rather than one boundary. The dashboard reads it too, as the owner.

**What would close it:** the published line counting what no reader may be shown (another
directory's chapters not about me, or from a directory whose scope is off), with the
session-start assembly naming them where they belong; or a fallback that re-renders the
Yesterday line gated instead of delivering the published one.

**"Might be relevant" too, narrowed 2026-10-25 (review of Y2):** the hints lane is chosen
store-wide (§12), so a chapter's summary from a folder the owner set off, paused or to observe
was listed in every other folder's SessionStart wake — before Y1 (#621) as after it (Y1 gave
summaries their chapter's folder; the lane reads a folder only for work, and a summary is a
journal row). The session-start assembly now leaves such a summary out
(`AssembleRequest.hintKeptOut`, `Counterpart#hintKeptOut`). Since 2026-12-23 any other hint from
a folder whose setting is read and is not on is left out too, on both roads (the fallback
delivery has taken the same read since P1). Still open: the published render itself lists
them; threads and identity rows from a scope-off folder (written before it was set off) still
travel store-wide, as recall does; and a hint left out leaves its place empty, since the lane
was chosen for no reader.

**The fallback's "Might be relevant" closed 2026-10-25 (P1):** a delivery of the published
bundle as it is takes the same read (`Self#wake`'s `hintKeptOut`,
`briefing-delivery.ts#hintsForReader`): a kept-out summary's listed line is taken out (matched
by the published record's order, `WAKE_SHOWN_KEY`, when the record speaks for that bundle), its
id out of the lane's count lines, and the byte counts re-solved. With no record (a bundle an
older build published) no line can be told apart, so the lane is not printed. A delivery that
names no folder keeps out every summary that recorded one, on both roads. Still open: the
published render itself (the dashboard's, the owner's), and the other rows named in the
paragraph before.

**The fallback's Yesterday line closed 2026-10-25 (review of P1):** the second close named
above. On the same road the published line (every folder's titles, for no reader) is replaced by
this reader's gated line (`Counterpart#yesterdayFor` with a reader, through `Self#wake`'s
`dayForms` and `briefing-delivery.ts#dayLineForReader`): its widest form no longer in bytes than
the published line, or no line, so the bundle never grows. A start with no date gets none. As at
an assembled start, the newest own episode is left to "Last here"; a fallback whose "Last here"
has no room names it in neither line (the assembly re-runs for that, the fallback does not). The
crash sweep's wake (`counterpart-sweep.ts#sweepWake`, one composition for every crashed folder)
leaves out every chapter summary that recorded a folder, as a reader that names none does.

**"Still open" for one reader, 2026-10-26 (O2; Mike agreed the lean that morning, lightly
held):** the session-start assembly and the `still open` handle now read the lane for their
folder (`AssembleRequest.reader`, `rankLanes`' `threadPlace`, `work.ts#threadPlace`): this
folder's and its joined folders' threads first, personal ones after, another folder's work in
neither the list nor its count. A reader that names no folder fails closed (no folder's work).
Still open: the fallback road. A start that cannot assemble delivers the published bundle,
whose "Still open" was ranked store-wide for no reader, so another folder's work can lead it
there as before. Not a `hintsForReader` mirror (O2's review, 2026-10-26): dropping another
folder's work bullets by `THREADS_SHOWN_KEY`'s order is the easy half, but the lane's tail
(`moreLine`'s calm form) names no ids and `WakeShown` records no thread overflow, so the tail's
count could not be told truly without reading the reader's whole list again (`Self#stillOpen`
with a reader) — and a lane left with no bullets would need a collapsed line built from those
ids; `restated` lowers only the sentinel's `hints=`, so `threads=` needs it too. The
reconsidering core memories ride in the same id list and must stay. The `still open` handle has
no fallback and is covered. The crash sweep's wake (`counterpart-sweep.ts#sweepWake`) leaves out
every folder's open work, as a reader that names none (O2's review). How often the fallback road
is taken, read at review: the bundle is published at the session's reported ceiling (the config's
`injectionBudgetBytes`, Claude Code's default when unset), so a start misses the assembly mainly
after a ceiling change, on an older build's bundle, or when the assembly throws.

## 15. The wake's other lists leave a later part of a memory out without saying so — OPEN 2026-12-23

"Might be relevant" shows a memory whole, marks what it leaves out, or skips one whose left-out part limits who may
be told (`identity.ts#hintLine`, `hintWithheld`). The other lists don't. For a memory whose request to keep it
private is in its second paragraph, probed on 2026-12-23:

- "Who I am" with no page, "How I work", "Still open" and "Coming up", as `render` composes them
  (`Self#resolveStatement`): the first paragraph, no "…"; only "Coming up" adds the id. One over `WAKE_LINE_BYTES`:
  its title and id, no "…".
- The wake's shape (`counterpart-wake-shape.ts#titleOfRow`), the default on a new store: "Still open" and "Coming up"
  print the title or the first sentence, with the id and no "…"; a plain reminder due today prints its whole body.
  "Since yesterday" prints the same with NO id, and "Elsewhere" likewise; what either names is skipped as a hint, so
  a line there can stand in place of a hint that would have said the whole.
- "Work here" (`work.ts#workLine`) and the lines of "Where this folder stands" made from handoffs: a title or an
  excerpt, with the id. The last session's memory there is done (`handoff/index.ts#laterQuote`).

**A line that prints a memory only because no other line named it** can say what a hint left out. Read for on both
shapes and both deliveries, 2026-12-23: one asks what the hints list, "Since yesterday, here" / "Since, here" in the
shape, and with no page it leaves out what `hintWithheld` does (`counterpart-wake-shape.ts#shapedDelivery`). Every
other section either says its item whatever the hints list, and they skip it ("Since yesterday", "Elsewhere",
"Coming up", "Still open"), or never asks ("Work here", the last session's line, "Today, elsewhere").

A self page is the counterpart's own words and is printed whole, or by its own short version.
