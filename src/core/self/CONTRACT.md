# `self/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here, RESOLVED items included, can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

## 1. Purpose

The autobiographical self: identity documents, the first-person episode journal, and the
wake briefing that restores a continuous self — at session start for a live session, and,
composed read-only against a caller's own budget, for any background writer of memories
before it reads a transcript (owner ruling 2026-09-17). A composition bound for a model
call outside this machine stands protected rows out with
`BoundaryRequest.omit`; the published bundle and the identity rotation are written by
`boundary()` and by nothing else, so no such reader can move what a live session wakes to.

## 2. Brain analog

Autobiographical memory and the narrative self — episodic replay feeding a stable
self-schema, re-inhabited on waking rather than looked up. **Named deviations**
(constitution line 12): (a) humans never author their episodes — encoding is involuntary —
while here it is a ritual, which is the authorship thesis; (b) identity-band memories do
not decay here, where flashbulb memories do in humans; (c) **transcript-derived
self-reinforcement is deliberately not copied** — it is the rumination / illusory-truth
pathway, a documented bug of human cognition rather than architecture (owner ruling
2026-08-24); (d) **a reflection's citation counts as a memory coming back, and a
reflection may record a feeling later and mark what a memory is about** (2026-09-27,
working default). This changes the §2(c)/§3 ruling that lived salience is the only
identity input — said explicitly, as the owner's choice, not as drift. The reflection is
an AWAKE, deliberate act by the self, not a transcript sweep, and its guards are
spacing (once a lived day, once a week per memory), citation (it can only touch what it
was handed and cites), and visibility (a promotion on reflection alone is recorded,
counted by doctor, and said in the next morning share).

## 3. Keeps

- **The briefing, grown up.** [v0] `top-60 by strength → Active Context / Core Knowledge /
  Recent Patterns / Fading Context, under 2000 characters` — the ancestor of v1's composed
  bundle and of this module's output. The section vocabulary is v0's and is worth re-reading
  before inventing another.
- **Identity is re-inhabited, not retrieved** — core memories are constitutive, not
  competed for in a ranker — and the briefing is framed as **context, not instruction**.
  [v1 §1] **Mechanized 2026-09-14: the identity lane ROTATES** (`identity.ts#byRotation`,
  least-recently-rendered first, never-rendered ahead of everything; strength, born-day and
  id only break ties), and `Self.boundary` stamps the ids it KEPT with the day
  (`self.rendered.<id>`). Before this the lane sorted by strength and the owner's live store
  rendered the same three of twenty identity beliefs every day (IMPROVEMENTS U6): eight tied
  at the clamp, oldest-born won, and the oldest-born were the ones written on migration day
  under a fresh clock.
- **Zero compute, zero model calls, zero network at wake**; the cost was paid by the
  previous boundary, so cold-start cost is constant in store size. [v1 §1 G1] *Since
  2026-10-10 (a working default) a delivery may ASSEMBLE its wake from reads (§5 G1): no
  model, no network, no scan of the store, no state written.* *One exception since
  2026-12-20 (GAUNTLET-R4, a working default): on a store whose wake has no budget (hosted's
  remote door), the first wake of a day whose published bundle was composed for an earlier
  date renders and publishes it again for today first (`Counterpart#catchUpWake`, the
  `refreshWake` render, trigger `day`), so its "Coming up" reads today. Once a day per store.
  Its cost grows with the store, about 40 µs a memory (measured: ~17 ms more at 400 memories,
  ~110 ms at 3,000, ~310 ms at 10,000, ~1 s at 25,000). The render is synchronous in the shared
  door process, so a large store's first wake briefly holds up every account's calls. Every
  later wake is as above, but one: since 2026-12-22, on a hosted store (`keepsWakeFresh`,
  which a local remote door doesn't set), a wake whose bundle a write put
  behind (`self/behind.ts`) renders it again the same way, only up to `WAKE_CATCH_UP_MAX_MEMORIES` live
  memories (200: on the hosted server a render took 7 and 8 ms at 20 memories, 34 and 31 at 250,
  74 and 41 at 470). Above it the wake takes the published bundle, which
  hosted's worker refreshes after a write (`hosted/CONTRACT.md` 15d).*
- **A composed byte budget, a declared trim order (v1: hints → craft → threads → horizon →
  identity last), and untrimmable riders.** A budget on a sub-lane is not a budget, and trim
  order *within* a lane is policy too: *truncation must never be iteration luck.* [v1 §1 G3,
  scar §2.3]
- **Header and tail sentinel each state the bundle's own true counts and bytes**, so a
  truncated injection is detectable from a truncation preview alone. [v1 §1 G2]
- **Delivery telemetry distinct from render telemetry** — v1 shipped 11 days of truncated
  wakes because only the render was instrumented. [v1 §1, scar §2.3]
- **Atomic publish**; an empty or short read is an error, never silently valid. [v1 §1 G5] —
  v1's empty concurrent read printed "your persistent memory is initializing" over a full
  store: identity amnesia disguised as a fresh install.
- **The wake never fails the session** — bootstrap line or nothing, then a clean exit.
  [v1 §1 G7]
- **Episodes are substance-paced, appended live, asked exactly once per blocked moment, the
  advance committed before the ask blocks, and collection never depends on the ritual.**
  [v1 §13 G1–G5] *Broken and restored 2026-09-04: v2 raised a second ask (authorship) on a
  second pacer beside this one, and the two fired on different Stops — about a dozen asks
  in a 13-turn evening. The pacing itself had drifted too: v1 re-asked on bytes AND turns,
  v2 on bytes OR turns with a byte threshold a third of v1's. One ask, one pacer — and a
  cap each SESSION spends on itself alone, per calendar day (`MAX_ASKS_PER_SESSION`).
  Measured 2026-09-17: a cap of four shared by every session a calendar day held refused
  196 of 264 Stops, and the crash-fallback sweep wrote 888 memories to the author's 193.
  Amended 2026-09-18: spent over a session's whole life the same cap starved the long
  sessions instead, so the count starts over with the calendar date — the machine's LOCAL
  one since 2026-09-23 (`calendar.ts`, NOTES §22). Since 2026-09-24 turns are the ones the
  PERSON typed, and an ask is due on typed turns OR conversation text from both roles,
  whichever comes first (NOTES §23).*
- **Episodes are context and source, in that order; each CHAPTER becomes memory as ONE
  SUMMARY, written once.** **"Episode" is not a memory kind.** [v1 §13 G6, Appendix A #11]
  The summary is what the session wants to find the chapter by later, in its own words —
  given with the `chapter` call (`summary`), through the same gate as the chapter — or,
  when it gave none, an AUTOMATIC one the boundary writes from the chapter's title and
  opening lines (`meta.chapterSummary: written | automatic`; doctor counts the two). It is
  an ordinary self-kind memory in the shape the full copy had (`source: episode`,
  `origin_ref` = the chapter's id, `meta.episodeId`) plus `meta.chapter`, so recall's
  fold, use credit and the wake's `about` flag read it unchanged; the
  cards the CHAPTER names are credited to it and linked to it as subjects. Its `about` is
  its OWN chapter's (`meta.abouts` on the episode, carried whole), so the wake's "about
  me, from another directory" now takes a session in when ANY of its chapters is marked
  me, us or owner — before, the latest chapter's mark replaced the earlier ones on the
  one copy. A use of the chapter credits only the summaries recall folded into it that
  carried at least half the pair's match (`recall/activate.ts#FOLD_CREDIT_SHARE`, kept in
  the gate state as `folded`), never every chapter's summary at once. A summary the
  session writes later replaces an automatic one in place (a revision: the engine's words
  are its version); one the session wrote is never replaced. The chapter keeps every word.
  `summaries.ts`, `index.ts#summaryAtChapter`, `#ingestEpisode`. *Reachable only from
  2026-09-04: `ingestEpisode` had no caller outside its own tests, so the journal was a
  file that never became a memory. The door is `reconcileEpisodes` at
  `Counterpart.sessionEnd` — the boundary, not a script.* *Until 2026-10-15 the memory was a
  FULL COPY of the episode, "ingested as an ordinary memory with the same body" and
  rebuilt each time a chapter grew. That design is REVERSED ON PURPOSE (Mike, P1): on the
  owner's store every one of 101 live copies, 320 archived copies and 326 version rows was
  an exact prefix of its chapter — the journal kept three times — while recall already
  showed the chapter for the copy and the decay pass already skipped it. The 101 copies
  stay as they are, frozen; their chapters get no summary
  (`summaries.ts#chaptersCoveredByCopies`); the 320 archived ones wait for the next
  store-format batch.*
- **Forgetting applies to what an episode PRODUCED, never to the episode.** The journal is
  the owner's own account and the source the memory was made from, so it is outside decay,
  dedup, consolidation and the floor prune (`sleep/CONTRACT.md` §5 G15,
  `sleep/types.ts#isJournal`); the memory minted from it fades like anything else.
  Constitution 6 (the owner owns the data, in prose readable in any editor) and 7 (memory
  changes like human memory — which is a claim about memories). *Measured 2026-09-04: all
  224 migrated episodes sit in the episodic band at zero on every dimension, so the phases
  that walk "every row" would have archived the whole journal at the floor — and an
  archived episode stops reconciling, so the memories it had not yet minted would never
  exist.* *2026-10-10 to 10-15 this line was contradicted by the code: the full copy was
  exempted from decay and the prune "like the chapter" (review 03 C4a), so nothing an
  episode produced faded. Since 2026-10-15 it holds again (Mike): a SUMMARY is born with a
  default floor (`claimedDefault`): the self-kind default, 0.4, when its chapter is marked
  me, us, owner or world, and since 2026-10-30 `CHAPTER_SUMMARY_CLAIM`, 0.25, when unmarked or
  work — the copy's zero would have put it below reach from its first day — and fades,
  leaves reach and is pruned like any memory (`store/operational.ts#isChapterSummary`
  narrows `reachExempt` and `sleep/types.ts#isJournalCopy`). The frozen full copies KEEP
  the exemption: they are the only memory their chapters have (no summary is written
  for a chapter a copy covers), they carry the `about` marks the
  wake reads (71 marks on the owner's store) and the links and subject links learned on
  them (about 1,436 edge rows, 419 subject links), and they hold no salience of their own
  — let fade, they would leave at the floor in one wave and take those with them, for no
  gain the chapter does not already keep.*
- **The narration→span join is identity-safe** — spans with no session identity are skipped
  outright, because every anonymous session collapses to the same marker. [v1 §13 G7]
- **Ingestion is ordinary and the gates apply**: a first-person reflection is not exempt from
  never durably encoding a credential. [v1 §13 G8]
- **Nothing regrows (2026-10-15).** *Was: add-first regrowth within a bounded window that
  CLOSES [v1 §13 G11–G12], the new copy inheriting the archived one's links. A summary is
  written once per chapter and a new chapter gets its own, so there is nothing to regrow
  and no window (`REGROW_WINDOW_DAYS` is gone). The once-at-open carry of links stranded on
  copies archived before 2026-10-09 (`Counterpart#relinkRegrownCopies`) stays, for the
  rows a store already holds.*
- **An append is not a revision (2026-10-15).** A chapter is only ever added after the
  last: `store#appendBody` writes the grown body and refuses any that does not begin with
  the stored one whole, so every earlier state of the episode is its own prefix and no
  version row is kept for it — the store's named deviation from "an overwrite keeps the
  prior version" (`store/CONTRACT.md` §5 G5). Each chapter's written moment stays in the
  episode's meta (`CHAPTER_AT_META`); an episode from before is still read from its old
  `episode-chapter` versions (`chapter-address.ts`).
- **Named handles are aliases, not a second lookup path** — "the lighthouse conversation" enters
  through the ordinary rarity-weighted name channel. [v1 §9.2]
- **Lived salience is the only legitimate identity input.** [v1 §14.2, earned 2026-08-24]
  For now, the reflection is the one other route into the core: deviation §2(d).
  *Behind `CORE_FROM_BELIEFS` (wave 2 lane F, 2026-10-22, default off, an experiment): the
  core the page rests on is read as the strongest beliefs about me and us that life backed
  (`measures.ts#coreFromBeliefs`: strength, memories and lived days of support, uncontested)
  — a view, never a promotion — and the reflection writes "## Core" from them (NOTES,
  2026-10-22).*
- **Freeze, but keep counting** — the frozen arm runs the identical walk with identical
  guards, mutates nothing, and emits the same per-occasion event with a frozen marker.
  *The event IS the measurement; the movement is what is withheld.* [v1 earned-mechanism #8]
- **Recompression is render-only and archive-first, and the author's verbatim marks are
  durable state no model-facing path can set or clear** — "a choice that lives in prose is a
  choice the next autonomous run silently overrules." [v1 §7 G1–G4]
- **Every derived surface owes a scheduled reconciler** — "a script the owner runs
  occasionally" is not one — and every identity surface owes an answer to *which door
  reaches this?* (v1's craft file was reachable through neither of its two doors for weeks).
  [v1 §1 known gap]

## 4. Drops / simplifies

- **The v1 self-store tool is superseded by experiencer authorship.** Self-writing became
  the primary path — the doctrine that identity strength comes from lived salience is kept
  whole, and the end-of-session write *is* the front door it names. Not a silent drop: it
  resolves v1's own open watch, which recorded the deliberate channel at zero uses for a
  month while the doctrine named it as one of only three legitimate identity inputs.
  **If a doctrine names the only legitimate inputs, those inputs must be reachable by
  construction, not by a tool description nobody reads.**
- **The frozen-reinforcement machinery simplifies to a rule about authorship.** With the
  transcript sweep demoted to crash fallback, the channel the freeze blocks barely runs. The
  freeze stays — mechanized, on the fallback path, keeping its marker and its count — but as
  a guard on an exception rather than a permanent slice through the main loop. Softening is
  untouched on every kind: **the fallback remains a reporter on identity — it may soften, it
  never strengthens.**
- **The second-signature queue for permanent protection is dropped; legibility is kept.**
  **Decided, for now** (owner, 2026-10-20; settled by module-map Rulings 3 of 2026-08-25); evidence and counter-argument in
  `schemas/CONTRACT.md` §4. The wake's untrimmable second-signature reminder goes with it;
  the self-store pointer goes with the tool.
- **The identity *index* as a separate derived surface — its own budget, warmth ordering,
  promotion path, and reconciler — is dropped.** **Decided, for now** (owner, 2026-10-20; settled by module-map Rulings 3 of 2026-08-25). Why
  it looks safe: the index existed because canonical identity prose was too big to inject,
  and its promotion path had **zero production callers**, so the "warm shelf" could only
  cool. With identity elements as ordinary memories carrying strength, the briefing ranks by
  `strength` — v0's original design, needing no second structure and no reconciler to go
  stale. Recompression then applies to the briefing render, as v1's applied to the index.
- **The wake byte budget is not a core constant.** v1's 9,000 bytes was 90% of one host's
  injection cliff. **In v2 the ceiling is a host capability the adapter reports** (scar
  §2.18). The trim order, the sentinel, and the composed-budget discipline are core; the
  number is not.

## 5. Contract

**Inputs** — identity-kind memories and their strengths; the episode journal; **the written
self page, when the store holds one**; open `unresolved` memories; the prospective horizon;
the host's reported injection ceiling (or, for a read-only composition, the caller's own
byte cap); the lived day; the observer predicate; optionally a caller's `omit` predicate,
which stands rows out before any lane sees them.
**Outputs** — one pre-rendered briefing, published atomically; ingested episode memories;
**one revision of the self page, with its version and a durable row**; recompression
proposals and their archive; render and delivery telemetry.

**Guarantees** — **[M]** mechanized · **[A]** advisory:

1. **[M]** The briefing is pre-rendered by the previous boundary and is that boundary's last
   content write. Wake performs no ranking, no prose read, no model call, no network access.
   *A wake that is a DELIVERY also composes its preface (G3), which costs two meta reads and
   one `COUNT(*)` — the store's size is a delivery-time fact a bundle rendered yesterday
   cannot state. Nothing else, and a non-delivering read still pays one meta row.*
   **A delivery ASSEMBLES the wake (2026-10-10, a working default; Mike approved the
   option, details b2's and random-f8's, lightly held)** — `Self#assemble`, from
   `Counterpart#assembleWake`. A bundle composed at the evening's turn-end was read by the
   next morning's sessions with the day before yesterday's Yesterday line, and a note's
   open question or reminder waited for the next render. So at a delivery the lanes that
   are plain reads are read for that moment and that date — "Still open" (an indexed read
   of the open memories, `Store#openThreadIds`), "Arriving:" (`prospective/`'s horizon for
   the session's date), the Yesterday line, the page — and composed by the same `render`,
   `ROOM_ORDER` and page ladder (`composeLanes`), under the room the turn-end decided
   (`WAKE_SHOWN_KEY`: the composition's budget and what the delivery's rooms lent it).
   "Who I am", craft and "Nearby" are the ids the published bundle showed, in its order,
   because showing them WRITES state the turn-end owns (the rotation's stamps, Nearby's
   habituation rows); one gone, now open, arriving, settled over or — a hint — covered by
   the page is left out. Reads only: no ranking scan of the store, no model, no embedding,
   no write of any state; what it costs is a ring event (`counterpart.wake.assembled`).
   Measured 2026-10-10 on synthetic stores, SessionStart through the hook: 3.7 → 6.6 ms at
   925 memories, 12.3 → 28.2 ms at 9,250 written in one day with 250 open questions. The
   record carries the bundle's hash and is written in the bundle's own transaction, so a
   session start assembles around the bundle published now or not at all. The terms grow
   with open questions, dated
   items and the day's writes, not the store, where the store has the indexes
   (`memories_open`, `memories_created`, `memories_origin_ref`, which ride the v13
   upgrade). Anything missing — no record (a bundle an older build published), another
   ceiling, no date, a damaged published bundle, a throw — delivers the published bundle
   as before. *Named cost: the dashboard and doctor read the published bundle, which is no
   longer byte for byte what a session was handed.*
   **A second caller may compose without publishing** — `build()` ranks and renders and
   writes nothing, so a background reader pays a scan and changes no durable state: not the
   published bundle, not the identity lane's `self.rendered.<id>` rotation, not a counter.
   Pinned by a test that snapshots both across a fallback sweep.
2. **[M]** The budget governs the composed total, not each lane; the trim order is explicit
   and tested; the budget test runs **at production scale** — fixtures cannot reveal an
   overflow (scar §2.3). **The identity lane has a SHARE of that total** (`IDENTITY_SHARE`):
   while the other lanes have content, identity takes at most that fraction, by whole
   elements; when they cannot fill the remainder, identity takes the leftover back. It is
   not a lane budget — the total still governs — it is how the total is SPLIT when lanes
   compete, and it exists because identity trims LAST: measured 2026-09-03/04, a migrated
   store's ~1.1 KB identity elements filled all 9,000 bytes of every session's wake with 8
   identity statements and four empty lanes, while v1's wake the same day carried 20
   elements across four lanes. *Named limit: a share taken by whole elements is
   deterministic at a fixed budget — the host's case — but does not preserve the
   smaller-budget-is-a-subset property across budgets when one element is larger than the
   difference between them (NOTES §9, with the measurement). Truncating a belief to keep
   that property is the worse trade.* **A long list item is a line** (#489 C, 2026-10-16;
   Mike, a lightly held default to look at again after a few days of use): in "How I work",
   "Still open", "Might be relevant" and "Coming up", an item whose first paragraph is
   longer than `WAKE_LINE_BYTES` (240, CAL) prints as `date · title [id]` — its title, else
   `fit/lineOf`'s first line with its cut said by "…" — and recall reads the rest by the id
   (`briefing.ts#asLine`). **"Might be relevant" says what it leaves out** (2026-12-23,
   `identity.ts#hintLine`): a memory whose whole body is within `WAKE_LINE_BYTES` is shown
   whole on one line, every paragraph; a longer one is its title or first line with "…"
   and the id; and a longer one whose title or body limits who may be told, by the English
   phrases `core/excerpt.ts` knows, is not listed (`hintWithheld`) and the next takes its
   place. **The other lists never leave the item out** (2026-12-23, `core/said-line.ts`, one rule for both
   of the wake's shapes): their words as before, with "…" and the id when the memory says more; and where it limits
   who may be told, all of it when short, else its words with that request, else "a memory with a condition: open
   it first" and the id. No section loses a line to a longer one: short of room it says less of each. The id prints once. Whole text stays for shorter items, a plain
   reminder due the day the wake is read, and the identity list on a store with no page.
   Once the lanes fit, the first item of "Still open" and then of "Coming up" goes back to
   whole text when that fits in the room left over and changes no lane's count. Measured
   on a copy of the live store at 9,000 bytes: 3 → 14 lane elements, page still whole; the
   ids offered as lines are the lookup ledger's `fit.index.wake` (written by the adapter at
   session start, since a wake writes nothing), and doctor's Lookups line counts how many a
   session expanded. **A core memory being reconsidered leads "Still open"** (2026-10-11;
   `RECONSIDERING_MAX`, 1, at a time, the rest counted), and they take turns by lived day
   in ONE rotation, unsettled or not (2026-10-20, an experiment, Mike's go: until then the
   unsettled ones went after the plain and never led). One flagged
   `sleep/tunables.ts#CORE_WAITING_DAYS` (7) lived days ago or more takes the first slot
   ahead of the rest (`rankLanes`' `waiting`). Its line says `Core, being reconsidered —
   keep or retire it (remember core) [id]` and, when it also has a standing, that label
   after it (`…; Unsettled — may be out of date, see [b]: `) — both, never one for the
   other. **A lane that lost elements says so** (2026-09-29,
   a working default): what its cap (`rankLanes`' `overflow`), the identity share or the
   trim left out gets one furniture line under the lane — how many more, and the recall
   handle that lists them by title where the lane has one; no bare ids since WK1, 2026-10-30
   (`briefing.ts#moreLine`, `HANDLE_WORDS`). **Nothing is
   dropped without a word** (2026-10-12, Mike's principle; the minimal version, chosen via
   RANDOM, lightly held): the line's room is RESERVED — the trim loop composes with the
   line of every lane that has lost something and pops until items and lines fit together
   — so each lane is whole, shortened (some items and its count) or counted (one line). A
   lane that lost nothing pays nothing. A lane that still lists an item keeps its own count
   under it; when not even the lanes' own lines fit, the lanes that list NOTHING fold into
   one line (`foldedLine`: "More than this wake lists: 3 still open (recall ids: …); 2 on
   how I work (recall ids: …)", each with its own first ids; decided by COUNTERPARTS
   2026-10-12, lightly held), which takes room as a dated line does (`takeRoom` to
   `arrivingFirst`); only when that finds none are ids left unsaid —
   `BriefingResult.untold`, the `self.briefing` row's `untold`, and doctor's Wake line in
   red. The one exception: a due-day plain reminder is said in full even when its lane's
   count then has no room (#442). Identity says nothing while the page replaces the list.
   Nearby counts what its trim popped — hints this wake chose, at most `HINTS_MAX` — and
   never its cap's, which is the rest of the warm store (2026-10-01). Its count is not
   reserved: the least of the lanes, it takes only room nothing else wants — its own line,
   else a place in the fold, else it is `quiet`, a step-down (COUNTERPARTS, 2026-10-12). A
   session start carries those popped hints and lists or counts them in its own room
   (`WAKE_SHOWN_KEY`'s `more.hints`). **A lane that
   kept no element is one line, its heading inside it** (2026-10-09,
   `briefing.ts#collapsedLine`): `Still open: 20 — no room to list them in this wake;
   recall ids …`, never a heading over a count. **The page is never cut for the lanes
   beside it** (review of #350), **nor for anything else** (2026-10-09, §16): it prints on
   the first rung of its ladder that fits `budget − PAGE_FLOOR_RESERVE_BYTES` — with the
   "Work here" reserve (`lendBytes`) lent to each rung before it steps down (review of
   #358) — every rung whole text (2026-10-10). **What gives way to whom is ONE declared
   list** (2026-10-10, a working default, `briefing.ts#ROOM_ORDER`), first to give way to
   last: Nearby, craft, "Today so far here"'s chapter summaries down to titles only
   (2026-10-24; W1 → W1b, Mike 21:11, lightly held; session start only — the trim loop
   steps them before it pops "Still open", `BriefingRequest.todaySoFarSummaries`), "Still
   open" past its first item (the trim loop's), "Work here"
   (the delivery's room, `lendBytes`), "Still open"'s count beside items the trim kept,
   "Today so far here"'s titles (2026-10-24, lane W1, session start only, `self.TODAY_SO_FAR`:
   fewer titles, then none — it rides as a second line in
   the Yesterday line's forms, `briefing.ts#withTodaySoFar`, so it gives way first), the
   Yesterday line's titles (a title at a time given way to its id), "Last here" and the
   handoffs (the delivery's room past the newest handoff's own block, `handoffLendBytes`),
   the "Today, elsewhere" line (session start only, at most 300 bytes; b2+f8, 2026-10-10,
   lightly held; since 2026-10-20 with up to two memory titles a folder inside those
   bytes, given up before a folder, handoff CONTRACT §11; placed here by the review of #380 — the trim loop asks the rooms below it
   on its behalf before it steps down), Arriving past its first line, "Still open"'s first
   item and count, Arriving's first line, at session start only Arriving's lines due from
   that day through 3 days on, not the grace days' "was due" (`Ranked.near`,
   `arrivingNear`; RANDOM's ruling 2026-10-12, lightly held — listed after the head and
   after "Still open"'s first item), the newest handoff's own block (`handoffKeepBytes`,
   lent to a due-day plain reminder alone; review of #367 — the near lines stop at it,
   review of #445), the page
   borrowing past its room, a plain reminder due the day the wake is read (`Ranked.due`),
   the page within its room. After the trim loop
   fits, the lanes that ARE in it are listed again, highest first — Arriving's head (its
   due-day plain reminders, or its first line), then "Still open"'s first item and count
   (review of #350), then the rest of Arriving — each taking
   room only from the lanes below it, lowest first, and only what it needs
   (`takeRoom`); the delivery then shows fewer work lines, drops "Last here" and shows
   fewer handoffs in full, the rest by id, and the render's `budgetBytes` states what was
   lent. All or nothing per lane: when even the last step below it leaves no room, the
   render is what it was and a lane that lists nothing collapses to its one line. Each
   rescue keeps the lanes' reserved lines, and lists a later line only with its lane's
   count (2026-10-12; before, a listed date outranked the count of the others). The
   page is chosen before the lanes and takes room from "Work here" only — past that it
   steps down its own ladder — and gives its borrowing back only to a due-day plain
   reminder (`Self#build`: the page steps down until the reminder is listed, never below
   the first rung that borrows nothing). A render that still left a dated item unlisted
   says so on its durable row (`self.briefing`'s `trimmedLanes`), and doctor's Wake line is
   amber — counted, since 2026-10-12, not gone (a step-down; the row's `counted`). *Named change: until 2026-10-10 "Still open"'s first item
   took Arriving's second line before the Yesterday line's titles, and never touched the
   handoffs' room.*
   **What Nearby and the horizon leave out** (2026-10-01, working defaults): a memory a
   later one settled over (`changed` or `corrected`) is in no lane but identity; a memory
   arriving is under Arriving only; and a hint the self page already covers — cited by the
   reflection that wrote it, or held by one page sentence's rare words (`covered.ts`) — is
   not a hint. A settled-over memory stays hidden only while a live memory holds over it.
   **The "Yesterday" line** (2026-10-01, wake build 3, a
   working default): when the caller hands one (`BriefingRequest.yesterday` — the root
   composes it from yesterday's chapters, titles and ids, no model run,
   `handoff/last-here.ts#yesterdayLine`), it is printed under the framing line, one line,
   FLATTENED, carrying its date ("Yesterday, 09-30: …") so a wake composed at night reads
   right in the morning. It is furniture the trim loop cannot pop — the lanes trim to make
   its room inside the same budget — and it rides only while the floor fits with it: in
   its widest form that does (2026-10-10: a title at a time given way to its id), within
   the budget and what is left of "Work here"'s room, which it outranks; a composition
   that passes `omit` never carries it. Since 2026-10-24 (lane W1, lightly held) the
   furniture under the framing may be TWO lines at a session start: the Yesterday line,
   which leads with day's end's summary when its privacy gate passes
   (`self.YESTERDAY_FROM_SUMMARY`, handoff CONTRACT §12), and "Today so far here"
   (`self.TODAY_SO_FAR`) — one value with one ladder of forms, the second line's steps
   first (`withTodaySoFar`); both switches off, the wake is byte for byte as before. **Craft is the session's directory's work and Nearby is personal**
   (2026-10-01, a working default): a work memory (`work.ts#isWorkMemory` — marked
   `work`, or unmarked and a skill, or an unmarked fact, entity or place written in a
   directory — an absolute path, never a name scope like `claude-desktop:`; an unmarked
   person or self memory is personal wherever it was written) is in no lane of the stored
   bundle — the writer is asked to mark anything personal `owner` or `us` (the field says
   why since 2026-10-20: those reach every folder, work stays with its own though its title
   may be seen elsewhere), and the nightly reflection's marks correct the rest (offered 24
   unmarked a night since 2026-10-20, the most likely personal first: `dream/unmarked.ts`); the delivery splices that directory's
   newest few as "Work here, if it helps:" above the handoff block, in the room the
   handoff and "Last here" leave, with a reserve of its own under the handoff's share
   rule. Furniture: no counts move. **Work stays in its PROJECT, and craft travels**
   (2026-10-21, design §8, `PROJECTS_TRAVEL`, lightly held): a folder belongs to a project
   (`folder_projects`; with no row, its own — nothing is written to say so), "Work here"
   reads every folder of it the host lets be named elsewhere (this folder always, and it
   keeps at least half the ranked places; a joined folder set off or paused shows nothing in
   the others), and the elsewhere lines never name a folder of this one's project. A skill
   with no mark or marked `world`, born on or after the day craft started travelling on the
   store (`CRAFT_SINCE_KEY`; older ones are grandfathered as their folder's work), is craft,
   not work: in no stored lane, and `WORK_HERE_CRAFT_MAX` places of every folder's pool take
   turns showing craft from outside the project, from a folder the host lets be named
   elsewhere, each saying where it is from (`work.ts#isCraft`, `#workHere`). A skill marked
   me, us or owner is never a work line. Off: a folder is its own project and an unmarked
   skill is its folder's work, byte for byte as before. **An identity lane with no elements renders ONE line
   of furniture naming the identity core** (`briefing.ts#identityCoreLine`) when a core
   exists, and nothing when none does — the core is `type: "schema"` and no lane can reach
   it, so a store seeded by `install --name` composed a wake that named nobody (measured
   2026-09-04: 385 bytes, `elements=0`, four empty lanes and the owner's name nowhere in
   it). It is furniture and not an element: the counts and `elements` do not move, it
   carries no date because it has none, and it invents no content — it says who the memory
   is for and how the lane fills, and nothing else — and the name is FLATTENED, like every
   other string that reaches the bundle, because it is the only user-supplied one this
   module renders. **The empty lane guards BOTH seams**: the lookup, on the ranked lane,
   and the render, on the lane as it ARRIVED at `render` — never on the post-trim copy, so
   a store whose identity elements the budget trimmed away can never assert that it has
   none. A store with one identity element neither pays for the lookup nor renders the
   line (NOTES §11).
3. **[M]** Header and sentinel each state true counts and bytes. Because both state a number
   that composing them changes, composition iterates to a fixed point. A delivery-side event
   exists, not only a render-side one. **The delivered bundle carries a preface composed at
   WAKE and never stored** — which system, which lived day, today's date, how many live
   memories — because a bundle composed at a boundary is served unchanged to every session
   until the next one and cannot say any of that about the day it is read (2026-09-03: the
   memory system changed mid-day, the body went on speaking as the old one, and only the
   HTML comment named the new). Both stated byte counts are re-solved for the DELIVERED
   text, the renderer reserves the preface's room from the host's ceiling, and a damaged
   bundle is delivered exactly as found — never rewritten. **The preface ends with the
   whole wake's way back** (2026-10-10, `WAKE_WHOLE_SENTENCE`): a host that cuts a hook
   field saves it to a file and shows a preview of its head (Claude Code 2.1.296: past
   10,000 characters, about the first 2,000 — `adapters/config.ts`), and nothing tells the
   model to read the file; the preface, a line after the opening comment, says to, and
   names the `counterparts:wake/end` line it runs to. No other door reads a session's
   composed wake (INTERFACE-GAPS §13). **Every rendered element opens
   with the date it was learned** — `- YYYY-MM-DD · statement`, and
   `- YYYY-MM-DD (of YYYY-MM-DD) · statement` when the content date differs (neutral,
   because the horizon lane's dates are in the future), `- YYYY-MM-DD (due YYYY-MM-DD) ·
   statement` for an arriving occasion (2026-10-01) — `(due YYYY-MM-DD, every May 14)`
   when its date repeats (2026-10-09), `- due YYYY-MM-DD · statement` when it is due on
   the day it was learned (a migrated row's `by` bound is not printed there: the due date
   is the line's claim), and `was due` for a date already behind the day the wake was
   composed for (2026-10-09) — and no prefix when the statement
   already opens with that same date. **The delivery puts an Arriving date in the past
   tense** (2026-10-09, `briefing.ts#arrivingTense`): it alone knows the reading day, so a
   line due before it reads `(was due YYYY-MM-DD)`, `(was due yesterday, YYYY-MM-DD)` the
   day after — inside the preface's reserve, and only the date prefix of an Arriving line. Leading, not trailing: the age is
   read before the claim, the element's own text still ends the line, and it costs 14 bytes
   at day precision against 21 for a trailing form — counted in the composed budget and in
   the identity share, on the same line the sentinel counts. The element text itself is
   never altered; the annotation lives outside it, so a belief still renders verbatim for
   contradiction detection, and the word "learned" is stated once in `FRAMING.context`
   rather than once per element. An undated row (a chased one reads `learned_on = ''`)
   renders with no prefix rather than an invented date. 2026-09-04: the wake carried no
   date of any kind, and a migrated element learned 2026-07-26 was read as a current fact
   and repeated to the owner as one. **A MIGRATED element's encode date is rendered as an
   upper bound** — `- by 2026-09-03 · statement`, +3 bytes — because the importer writes
   the IMPORT date wherever v1 carried none and nothing in the row tells those apart from
   the ones that kept v1's own: the first dated wake, run live 2026-09-05, read
   `2026-09-03 ·` on all eleven elements, a July incident and a mid-August finding among
   them. A wrong date is worse than no date; it is a confident claim in the one line the
   reader discounts everything else by. The exception is a migrated row carrying a CONTENT
   date, which renders plainly as any other does: `happened_on` is evidence about the thing
   itself and survived the import unaltered, and hedging real evidence would make `by` mean
   nothing. *Named cost: a migrated row that DID keep v1's own date and has no content date
   is hedged too — weaker, never wrong, and the alternative needs a per-row discriminator
   the import did not record.*
4. **[M]** Status does not accumulate on the self. A memory whose truth expires with a date
   is not an identity element, discriminated at encode time by one question: *would this
   still be a true memory worth holding after the date passes?* A standing counter reports
   self-schema bytes and trips before it can dominate a prompt again (earned-mechanism #5:
   ~72 KB, measured). The counter weighs what THIS system accumulates on the self:
   episodes (the journal, not the schema) and migrated rows are excluded and counted
   beside the fallback-minted quarantine — a migrated store read 3 MB tripped on day 0
   before anyone had written to it (2026-09-03).
5. **[M]** Identity strength comes from lived salience only (for now, beside the
   reflection's route into the core, deviation §2(d)). A fallback-authored
   confirmation against a self- or skill-kind element moves nothing — no `uses`, no strength,
   no band crossing, no lived day burned — and emits its frozen marker anyway, on the
   identical walk, so the frozen rate stays comparable to the live one.
6. **[M]** Softening is untouched on every kind. Freezing both directions would make the
   identity model unrevisable in both.
7. **[M]** Claims about other people are ordinary memory — learning about others from what
   they say is not self-narration.
8. **[M]** The freeze is decided on the *resolved* element, so a confirmation addressed to
   the wrong id still freezes.
9. **[M]** Recompression touches the render, never the canonical; the complete proposal set
   — accepted *and* rejected, with reasons and both texts — is archived **before** anything
   is applied; every proposal is re-judged at write time and rejected if empty, over cap, or
   not actually shorter; protected content is excluded independently of any mark.
10. **[M]** A chapter's summary is written once, checked against active *and* archived
    memories, so an archival decision (a prune, a merge) is not undone by a stray touch:
    the boundary writes no second AUTOMATIC summary for a chapter whose summary left. A
    summary the session itself gives later is still written (its words, not the
    engine's). Two processes crossing between the check and the write leave two live
    summaries for a moment; the writer settles them — the session's stands over an
    automatic one, then the oldest — and archives the other `summary-duplicate`
    (`Self#settleSummaries`). (2026-10-15; was: episodes ingest idempotently by
    identity.)

11. **[M]** Observers receive the wake and are never asked for an episode. Accepted cost:
    instrument runs leave no episode (scar E7).
12. **[M]** Every derived surface has a scheduled reconciler, and a test asserts each runs at
    a boundary — not from a script the owner remembers to run. **The episode journal's is
    `reconcileEpisodes`, called by `Counterpart.sessionEnd` before the cycle**, so an
    ingested episode is inside the boundary that decays it and renders the briefing around
    it. It skips on a state read plus a hash, so an episode already ingested at its current
    text costs no scan. Found the day it was wired: `ingestEpisode` had no production
    caller at all, which is precisely the "which door reaches this?" failure §3 names.
   **The owner's out-of-band lever is `counterparts rebrief`** (`Counterpart.rebrief`,
   through the same `selfRenderer` the sleep step uses — there is no second renderer): it
   re-renders and republishes now, reserving the preface's room exactly as the boundary
   does, refusing under observer, and advancing no sleep marker and running no other sleep
   phase. It exists because a change to the lane rules merged mid-day cannot reach a single
   session's wake until the next boundary (measured 2026-09-04, the day the share shipped).
   **Between boundaries the wake keeps up** (2026-09-30, a working default): the page
   written, any memory accepted through any door (`Counterpart.deposit`: `write-up` for
   `session_end`, `memory` for `remember` — `note` too — and the rest, 2026-10-10) and any
   handoff written, retired or cleared (`handoff`, 2026-10-10) mark it behind (`behind.ts`), and
   `Counterpart.refreshWake` — the same render, with a budget or not at all — republishes
   it at the next turn-end worker; the nightly process calls it when its child returns,
   with no mark, naming `run-end` as the trigger. A wake another build published (its
   `self.wake.build` stamp differs from the running package version, or is absent) is
   behind too, under `version` (2026-10-02), so the first turn-end after an install
   re-renders it; the first session start after the install still reads the old one.
   Either way the row records
   `reason: "refresh"` and the triggers. So the bundle is no longer
   rendered once per lived day; it is rendered at the day's first boundary and again when
   one of those writes lands. A same-day re-render is stable: a hint an earlier render
   today showed is scored at its load from before today's step and takes no second step, and identity elements already rendered today keep their place, so the lane rotates
   once a day (NOTES §30).
13. **[A]** The ask's wording is a preference and a probe. That an ask exists at
    every session-ending path, that there is exactly ONE of it per blocked moment, and that
    its orphanable tail is bounded and logged, is mechanized. Tool names and session ids are
    the ADAPTER's vocabulary and live there (constitution 5); this module's `askText` is the
    host-agnostic wording.
14. **[M]** Chapters are counted by what was WRITTEN, asks by what was asked, and the two
    are separate fields. The ask names `chapters + 1`. A second append with no new ask
    continues the chapter it is part of — appending in the moment is the doctrine's headline
    case (§13 G2), not an edge. Measured 2026-09-04: with the ask advancing the chapter
    count, the hook's number reached 7 in a session whose episode held nothing.
    **Where no Stop asks (the remote door: claude.ai, ChatGPT), a later calendar day opens one too**
    (2026-12-23, `newDayOpens`): an append on a later day, by the store's zone and midnight, than the
    last chapter's heading starts a new chapter headed that day, so the day's night reads it. The
    chapters before it stay byte for byte. Every other host: an ask only, as before.
    **An entry the person deleted takes no more chapters** (every host; it threw until 2026-12-23): held or
    erased, the session's next chapter starts a new entry at chapter 1, with nothing of the old one. Undone
    before that, the old entry goes on; undone after, it is back as it was and the session goes on in the new.
    A chapter's heading carries the calendar date it was written on and, when the
    caller knows it, the model that wrote it; the episode's meta keeps `sessionId`,
    `chapters`, and `models` (chapter number → model id) (NOTES §24).

15. **[M]** **The self page is one row, written through one seam, and outside sleep's
    reach** (2026-09-18, owner rulings 8 and 9). `revisePage(body, { reason, by, session?,
    ifVersion? })` is the only door — the MCP tool, the owner's console and the nightly
    writer all arrive there — and it crosses the same gate battery the journal does, so a
    credential cannot land in the one piece of prose every session reads. **A redaction is
    reported**: accepted is not the same as unaltered, and both doors say so. A line of
    the page's own that is a dateline — "Last revised" and a date, standing alone — is left
    out before the caps and the gate see the body (2026-10-09, `page.ts#stripRevisedLines`):
    the wake dates the page, and the revision row counts what went (`datelines`). Prose, a
    list entry, a page's own history and a code block that open with the words stay. Every
    accepted revision leaves a version (`store.revise` archives the prior one first) and a
    durable `self.page.revised` row; every refusal leaves a `self.page.refused` row and a
    named reason; an observer writes neither. The page is `type: "schema"`,
    `kind: "self"`, `meta.role = "page"`, born `protected` — which is what keeps the floor
    prune off it; dedup skips schema rows and (since 2026-09-18) so does the PROMOTION ARM
    of consolidate, so nothing promotes it into the identity band while beliefs go on
    consolidating unchanged, and `scanActive` cannot see it. **It is not a
    recall candidate and cannot be expanded by id**: the page is delivered whole at every
    wake, and a row that is already in the context is not a memory coming to mind. Its OLD
    VERSIONS are all kept, at any age (owner, 2026-12-15, reversing ruling 1 of 2026-09-18):
    the version prune exempts the page's row.
    Proved by a test that runs a full cycle and the prune over a store holding a page with
    two versions.
16. **[M]** **The page is what "Who I am" prints, first and as is** — less any
    dateline of its own ("Last revised" and a date, standing alone), since the wake's
    under it is the page's date (2026-10-09; a page stored before the write-side strip
    printed two) — **NEVER CUT: STORED SEPARATE FROM SHOWN, ON A LADDER OF WHOLE TEXTS**
    (2026-10-09; the ladder 2026-10-10, `briefing.ts#PageRung`). The room is the caller's
    budget **less `PAGE_FLOOR_RESERVE_BYTES`, the furniture the wake wraps it in** — the
    page is furniture the trim loop cannot pop, so a page sized against the whole ceiling
    puts the composition over it with nothing left to trim. The wake prints the first rung
    that fits: **the page whole**; **the short version its writer wrote with this exact
    text** (`page.ts#PAGE_META_SHORT`, tied by the text's hash, so a page rewritten without
    one never shows a stale one); **each `##` section's heading and its first whole
    sentence** (`page.ts#pageOutline`, mechanical); **the headings alone**; **one line**
    naming its bytes and both doors (`pageTooLargeLine`); where there is no room for that
    line either, nothing. **Past the room, with a short version, the short version first**
    (2026-10-20, `PAGE_SHORT_PAST_ROOM`, lightly held, an experiment): a page past
    `PAGE_ROOM_BYTES` that has one skips the whole rung, so the lanes beside it keep their
    room; with none, the page whole when it fits, as before. **Each rung borrows before it steps down** (review of #358): the
    room the delivery holds for "Work here" (`lendBytes`, the owner's wake only) is lent to
    it — only what it needs, the rest still "Still open"'s — and the composition's
    `budgetBytes` states it. **Every rung but the last carries a top line and an end line**
    (`pageTopLine`, `pageEndLine`): what is below and the page's size, the exact line it
    ends with, and — if that line is missing — that it was cut on the way, and both doors;
    the end line prints after the dateline. They protect against cuts this package does
    not make (a host's preview keeps the head). The rung is recorded on the render's row
    (`pageRung`, and `page` on the durable `self.briefing`), and doctor's Self page line
    says it: green for whole or the short version, amber below. **The room is the writer's
    TARGET, not a refusal** — `PAGE_ROOM_BYTES`, **4,600 bytes** since 2026-10-16 (the wake
    trims, lightly held), under `pageRoomBytes` at 9,000 (`PAGE_HOST_BUDGET_BYTES`, the
    install default and the ceiling every host reads): 9,000 less the widest delivery
    reserves (`deliveryReserveBound`: the preface's 224 and an eighth of the ceiling each
    for the handoff pointer and "Work here"), less the furniture, less the top and end
    lines (`PAGE_FRAME_RESERVE_BYTES`), 5,750 bytes. A page within that prints whole at that
    ceiling or a larger one; the target sits about a thousand bytes under it so the lists
    beside the page have room. A page past it is KEPT —
    refused only past the 16,384-byte ceiling (`PAGE_MAX_BYTES`) — and its writer is asked
    for a short version within the same number, in the same call (the nightly writer, the
    reflection, the `self_page` tool's `short`, the console's `--short`). Measured in BYTES
    at both ends. **The nightly writers are held to it** (2026-10-20, Mike's go,
    `PAGE_HELD_TO_ROOM`, lightly held, an experiment): from the page writer or the
    reflection (`PAGE_HELD_DOORS`), each door's first page of a night past the room is
    refused, `past-room`, with its bytes and how far over, the gate's text kept on the
    refusal row (`held`); that door's second send past it in the same session that night is
    kept as above; and a held page never sent again is kept when the nightly process's child
    returns (`Self#keepHeldPage`, `night-run.ts`), or — with no run end (a night launched
    from a session, a run killed after the hold) — at the worker's next boundary once the
    hold is 30 minutes old (`PAGE_HELD_SETTLE_MS`, `bin/runner.ts`; looking back 48 hours,
    `PAGE_HELD_KEEP_MS`), unless the page moved since. "A night" is the last 12 hours by the wall clock (`PAGE_HELD_NIGHT_MS`), so a
    run crossing midnight is one night. The held short version is stored only as its gates
    keep it (review of #541). So a night
    never ends with no page change because of the hold. A session's page and the owner's
    are not held. **A sentence that says a deleted memory is not read from the page, or from an
    earlier version, from the delete on** (2027-01-02, `store/page-words.ts`): stored until the
    erase takes it, back after an undo, and put back into a page written from the shown one
    where its surroundings are unchanged. Day's end's account of the day is read and erased the same way. An erase that cuts
    the page moves its version. Known limit: after `remove --now` in the terminal, a session that had read the
    page before and writes it back without naming a version puts the words back (no version is
    required on a page write, as that would trouble every session for a rare case). It replaces the rotating identity list by
    emptying the lane before the share, the trim order or the counts see it, so
    `counts.identity` and `elements=` state what the bundle actually carries and no
    `TrimEvent` is written for elements nothing dropped. It is furniture, like the day-0
    line: no `- ` bullet, no place in the counts. While NO page exists the wake renders
    exactly what it rendered before (`PAGE_EMPTY_SHOWS_LIST`, the owner's unmade choice),
    and the page's still-forming line is about the PAGE, never about identity.
17. **[M]** **`protected` on the page is the floor prune's word, and it no longer implies
    "stays on this machine."** A composition that filters (`omit`) is one that will leave
    the machine, and whether the page goes with it is `PAGE_ON_EGRESS` — a switch, default
    TRUE, which is the owner's decision of 2026-09-17 (spec §15 item 3: the background
    writer is woken as the self before it reads a transcript). Turned off, that composition
    gets no page and falls back to the identity list the predicate left standing. There is
    one page, and the switch is the decision.
18. **[M]** **ONE ROW FOR THE LIFE OF THE PAGE, and a page is unwritten rather than
    removed.** `clearPage` is an ordinary revision — the body it replaces becomes an
    ordinary version, attributed like any other — to a fixed cleared line, with
    `meta.cleared` set. The row stays live and keeps its whole version chain;
    `readSelfPage` returns null for it, so every reader sees a store with no page and the
    wake goes back to its empty-page behaviour exactly as if none had been written. The
    next write or `restorePage(seq)` revises the SAME row and drops the flag. Two
    properties follow and both are asserted: **there is never a second page row, live or
    archived**, however often it is cleared; and **nothing needs the event log** to find
    the page or its history (attribution still reads it, and says so when a row has been
    pruned). It is the OWNER's door: no MCP tool reaches it, because a session that could
    unwrite the page could erase the self between two turns. The owner's `remove` refuses
    the page row by name and points at it.
19. **[M]** **THE NIGHTLY PAGE WRITER RUNS ON THE CALENDAR, AT MOST ONCE, AND IS NOT A
    SECOND PACER** (`writer.ts`, S2, 2026-09-20 — true for now). A run is ABOUT one
    calendar date, yesterday, and never chases a backlog. Since 2026-11-13 (an
    experiment): when yesterday holds nothing, the night is the last day lived before it
    that no night has closed, at most `NIGHT_LOOKBACK_DAYS` back, and never past a closed
    one, so one day, not a backlog (`pageWriterNight`, NOTES 2026-11-13). Since 2026-09-23 the
    night turns over at LOCAL midnight (`writer.ts#pageWriterNight`, which doctor reads
    too), held back only east of UTC until the provenance date it reads has closed, and a
    claim whose day has ended closes its night (NOTES §22). It is keyed to the
    calendar and not the lived day for I32's reason: the lived clock advances inside the
    cycle the detached worker runs, and a nightly mechanism keyed to a clock the night
    itself advances can miss every night and look on time. **The first durable row for a
    date is the CLAIM**, so two boundaries — or two machines' worth of hooks against one
    store — do not both set a night going; at most `PAGE_WRITER_ASKS_PER_DAY` sessions are
    offered one day. That is a COUNT and not a pacer: guarantee 3's scar is about the
    BLOCKED MOMENT at Stop, where one ask on one conjunction is the rule, and this one
    consults no substance and spends none of `MAX_ASKS_PER_SESSION`.
    **Since 2026-09-28 the session-mode writer runs INSIDE THE NIGHTLY RUN** (working
    default, held lightly): one background agent runs the page writer, then the dream,
    then the reflection (dream CONTRACT §5.2). The writer is the dream tool's `writer`
    phase, the run's first call: it writes the night's claim — the `asked` row, carrying
    the SESSION and the run (`PageWriterRun.session`, `.run`) — and hands the writer the
    day and the page WHOLE through the tool result (`writerInstruction`'s `pageInline`;
    `NIGHT_WRITER_MEMORY_BYTES`, since no wake ceiling binds it). The session-start ask
    that used to hand the day beside the wake is retired, with its `no-room` deferral.
    Writer and reflection are different jobs — sleep's quiet self-update, and waking up
    thinking about yourself — and both may write the page for now, as `writer` and as
    `reflection`, every version kept.
    **A store with no yesterday writes nothing and leaves no row**, so a line about it
    cannot nag from the day a fresh install is made. **No revision is a first-class
    outcome**: the run says it when it moves past the writer without a write; a claim
    nobody closed cannot tell it from "never got to it" and so does not claim to — the
    READING of a claim whose day has ended is `nothing-to-say`, marked `derived` wherever
    it is shown — except an abandoned `started` (a row only the removed host mode wrote),
    which reads `failed`. `by: "writer"` is the DOOR's and is not claimable from a tool call: the
    evidence is the nightly run's open claim naming this session (`nightClaimFor`,
    2026-09-28), or — still read — a date the SessionStart hook wrote on the session's
    registry record (nothing writes it since the ask was retired), honoured only while
    that night's claim is open. (A date pinned onto a windowless child's environment was
    the removed host mode's channel, until 2026-09-29.) The run's claim counts only for a write that NAMES the session in its call
    (the writer instruction says to), not for the session the server is bound to — the
    run's agent shares its session's id, and the owner's own page edit in that session
    stays an ordinary amendment (review of #271). When the run moves past the writer
    without a write, the next phase answers the night `nothing-to-say`.
    **In the nightly run the block carries the page whole**: the background agent never
    got the wake. Beside the wake it names the version instead of repeating a page the
    reader already woke with. A day that did not all fit is delivered
    SHORT with the count on the row.
    **The day is the day, merges included** (`isOfDay`, 2026-09-28): a dream's merge
    archives its originals and is stamped the day it was made, so a live row whose
    `meta.mergedFrom` reaches a memory learned on the night is part of the night; and
    `hasDayBefore` counts archived rows, so a night a dream merged whole is still a night.
    **And it is the day LIVED** (2026-10-01): a memory written up second-hand
    (`meta.secondHand`, the morning's catch-up writing up yesterday) is that day's by its
    `happened_on`, and not the day it was learned (`types.ts#livedOn`), so it is read once,
    on the night of the day it happened.
    **It never says a day was empty that was not.** "The day was empty" and "I could not
    see the day" are different things, and `dropped` is what tells them apart; a room too
    small for the largest memory still carries the smaller ones. **Quoted material carries
    no structure and no authority**: this block's markers and the wake's are stripped from
    every string that reaches it, and the line that says the list is material rather than
    instruction sits WITH the list.
    **A day with nothing in it is not a night**: `no-memories` is returned before anything
    is claimed or asked, so a machine used twice a week is not asked about five empty days.
    A DEFERRAL (the retired session-start ask's; rows written before still read) leaves a
    durable `skipped` row which claims nothing and can never close a night; a REFUSAL does
    not close one either, since
    a refusal is the writer still trying, and a later success supersedes it in the reading
    while both rows stay.
    **Order is salience, then the store's own id order.** Nothing claims "newest": within
    one calendar day `learned_on` is a date, `birth_day` is the lived day and ids are
    random, so there is no recency to sort by. What is guaranteed is that the cut is
    deterministic (§1 G3), not that it is the end of the day.
    **The page's form, one store at a time** (PF1, 2026-11-01, an experiment, review
    2026-11-08): both nightly writers are told "## How I work" is a few short lessons
    (`HOW_I_WORK_RULE`, in `PAGE_WRITING_RULE`), unless the store's meta `self.page_form` is
    `own` (`counterparts page-form own|default`, `writer.ts#pageFormOf`): then they are told
    to amend the page in its own form (`OWN_FORM_RULE`) and no instruction names "## How I
    work". Words only; nothing checks a heading. With no row (every store but one), or a
    store that won't answer, every writer's prompt is byte for byte what it was.
20. **[M]** **THE WRITER CAN WRITE THE PAGE AND ONE ROW, AND NOTHING ELSE.** The page goes
    through `revisePage` — the one seam, with its caps, its gate battery and its version
    chain — and `writer.ts` never touches it; what this module writes is the run's own
    durable row. No memory is created, none promoted, no strength moves. **No model call
    happens in core**: this module composes what the writer is handed and the ADAPTER makes
    the call, exactly as `counterpart-sweep.ts#sweepWake` composes and `interpret-client.ts`
    calls. A writer failure costs the writer: it never fails a wake, a boundary or a
    session, and with the writer off or never run the wake is byte-identical to a build
    without it (asserted).
21. **[M]** **THE JOURNAL HAS A MARKDOWN COPY, AND IT IS DERIVED, WRITE-ONLY AND
    DISPOSABLE** (F6, 2026-09-20; owner decision 2 of 2026-09-17 §15 item 9, ruling 2 of
    2026-09-18). One `.md` per episode under `<store>/journal/<YYYY>/`, rendered by
    `store/render.ts#renderMarkdown` and by nothing else — as is, no summary, front matter
    limited to what identifies the episode. Four properties, each asserted: **nothing in
    `src/` reads a copy back** (the row is the truth); **deleting `journal/` loses nothing**
    — the next chapter, or the detached worker's next bounded backfill pass (`Self.boundary`
    is the consolidation cycle's last content write, not the Stop hook), writes it again; **a copy
    never fails a session** — it cannot throw, and a failure is a durable
    `journal.copy.failed` row with a reason code while the chapter itself is already
    committed; **an observer writes neither the file nor the row**. Written atomically
    (temp beside it, then rename) because a crashed rename otherwise leaves a chapter's
    words in a file nothing owns. **The directory is classified but NOT backed up** (f6f7
    review MAJOR-5): copying a derived directory put removed episodes' words into every
    rotating snapshot as plain markdown, and a restored store regenerates every file from
    its rows at the next boundary. *This is the one module in `self/` that treats `Store.dir` as
    a filesystem root; `remember/spans.ts` is the precedent.* The owner's `remove` chases it
    as a named surface — see `adapters/cli/CONTRACT.md`.

**The briefing's tunables** — every one CAL (scar §2.8), all of them in `tunables.ts`, none
of them a budget. The composed budget is the caller's and lives nowhere in this module.

| Knob | Value | What it bounds |
| --- | --- | --- |
| `IDENTITY_MAX` | 24 | Identity elements *considered*. The budget and the share are the real bounds; this only stops a pathological store from composing a megabyte to throw it away. |
| `IDENTITY_SHARE` | 0.5 | The largest fraction of the composed budget identity may take **while other lanes have content to spend the rest on** (G2). By whole elements; released back to identity when nothing else can use the room. |
| `CRAFT_MAX` | 8 | Craft (skill-kind) elements considered — only while `CRAFT_AT_DELIVERY` is off. |
| `CRAFT_AT_DELIVERY` | true | Craft is the session's directory's work, composed at delivery (`work.ts`); the stored bundle has no craft lane and Nearby leaves work out. Off: craft is skill-kind above the warm floor, store-wide. |
| `WORK_HERE_MAX` | 4 | Work lines one delivery shows for its directory. |
| `WORK_HERE_POOL` | 8 | Work lines ranked for the day's rotation to choose `WORK_HERE_MAX` from (2026-10-02): the newest stays first, the others take turns by lived day (`work.ts#rotateWork`). |
| `WORK_HERE_EXCERPT` | 60 | Characters of a work line's excerpt after its title. |
| `PROJECTS_TRAVEL` | true | Work stays in its project, craft travels (2026-10-21, design §8, G2): "Work here" and the elsewhere lines read a folder's project (`folder_projects`), and a skill not marked `work` is craft that may be a work line anywhere. Off: a folder is its own project and an unmarked skill is its folder's work. |
| `WORK_HERE_CRAFT_MAX` | 2 | With `PROJECTS_TRAVEL`: places of the work pool held by craft from outside the project, taking turns by lived day among the newest. CAL. |
| `THREADS_MAX` | 5 | Open threads considered (12 until 2026-10-01). `note` and `session_end` set the flag since then, and `updates` with `unresolved: false` clears it — INTERFACE-GAPS §8. |
| `HINTS_MAX` | 8 | Warm-shelf hints considered. |
| `HINTS_YOUNG_FILL` | true | A store with no self page fills "Might be relevant" up to `HINTS_MAX` from below `WARM_FLOOR` (2026-12-23, `identity.ts#youngFill`): the strongest first, the newest on a tie, never a skill, never below physics' `REACH`, never in a composition that filters (`omit`). Within the composition every line of the wake without them stands (`briefing.ts#render`), and they stop `HINTS_FILL_LEAVES` short of its room for what a delivery adds after it. What a hint's line says, and which are left out: §5 G2, `hintWithheld`. With a page, or `HINTS_MAX` above the floor, byte for byte as with it off. |
| `HINTS_FILL_LEAVES` | 3000 | Bytes of the room a filled hint must leave unused (2026-12-23): the handoff, "Last here", "Work here" and the shaped wake's other sections go in after the composition, which can't see them. Swept from 1,500 to 9,000 bytes on both wake shapes, no line was lost to the fill; a delivery that adds more than this could still lose one. CAL. |
| `WAKE_SHAPE` | false | The wake designed top-down (WK2, 2026-10-30; Mike's approved shape): frame, page, where this folder stands, elsewhere, coming up, still open, yesterday, last night, one question each, no item twice, composed for each delivery by `core/counterpart-wake-shape.ts`, with every limit named in `WAKE_SHAPE_LIMITS` beside these. The page has first claim: other sections give way before its ladder steps it down, and past-its-room-the-short-first does not apply. A store can say otherwise (`counterparts wake-shape on\|off\|default`, meta `self.wake_shape`), and a NEW store says `on` (WF1, 2026-11-03: `onboarding.ts#beginNewInstall`, the door the starter memories use); a store that already existed keeps its word or this default. Off: every wake byte for byte what it was. On or off, the turn-end still publishes the bundle below, which doctor and the dashboard read and which is what's delivered if the composer declines. |
| `HINTS_IN_WAKE` | false | Whether "Might be relevant:" (the hints lane) is a lane of the wake (WK1, 2026-10-30, ROADMAP's call for Mike's review). Off: empty in every composition on a store with a page — no list, no count line, no fold part; ambient recall does that job per turn. A store with no page yet keeps the lane: it is all that wake has of its memories. A publish closes every open `wake_display` showing. On: the lane as before. |
| `COMING_UP_OVERDUE_LISTED` | 2 | The oldest overdue items "Coming up" lists, by title and age (WK1, the brief's 1–2). They step back when they would cost "Still open" an item (`Self#composeLanes`). The rest are counted behind `recall "still open"`. 0: all counted. |
| `HINT_STEP` | 1 | What one published showing in the hints ("Nearby") lane adds to a memory's habituation load — used while shown or not (2026-09-26). |
| `HINT_RECOVERY_DAYS` | 3 | Lived days for that load to fall to 1/e once the memory stops being shown. |
| `HINT_HABITUATION` | 1 | The pull a load leaves: `1 / (1 + HINT_HABITUATION × load)`. |
| `HORIZON_MAX` | 6 | Arriving occasions considered (source borrowed — INTERFACE-GAPS §3). |
| `WARM_FLOOR` | 0.35 | Decayed strength a non-identity element must reach to be craft or a hint. Identity faces no floor. On a store with no self page, `HINTS_YOUNG_FILL` lists hints from below it when fewer than `HINTS_MAX` pass. |
| `WAKE_LINE_BYTES` | 240 | A list item ("How I work", "Still open", "Might be relevant", "Coming up") longer than this prints as `date · title [id]` (G2, #489 C, 2026-10-16, lightly held). CAL. |
| `BUDGET_PRESSURE` | 0.9 | Fraction of the budget that fires the pressure event (scar §2.4). |
| `PAGE_MAX_BYTES` | 16,384 | The WRITE CEILING, in bytes: a sanity bound. Past it a revision is refused rather than cut — what gets cut at write time is the only copy — and the refusal names it. #358 lowered it to the room (6,078) for one day, 2026-10-09, as a stopgap; the page's history kept missing that by a few hundred bytes. |
| `PAGE_ROOM_BYTES` | 4,600 (`briefing.ts#PAGE_ROOM_BYTES`) | The page's TARGET, in bytes, the one its writer is told (2026-10-16, the wake trims, lightly held; until then the whole room, 5,681), under the most a page — or its short version — may be for the wake to print it whole at 9,000 under the widest reserves, top and end lines counted (`pageRoomBytes(9_000)`, 5,750; §16). Past it the page is kept, and a short version is kept with it only then and only within this. A value above `pageRoomBytes(9_000)` gives up the every-day guarantee. A host may set it (`selfTunables`); since 2026-11-13 the nightly writers (day's end and the reflection) are told the host's number, the one they are sent back at. |
| `PAGE_HELD_TO_ROOM` | true | The nightly page writer and the reflection are refused the night's first page past `PAGE_ROOM_BYTES` (`past-room`, "cut, don't add a short version"); a second send that night is kept, and a held page never sent again is kept at the run's end (2026-10-20, Mike's go, lightly held, an experiment; §16). Off: the room is every writer's target, as from 2026-10-10. |
| `PAGE_SHORT_PAST_ROOM` | true | A page past `PAGE_ROOM_BYTES` with a short version shows the short version, even where the whole page fits (2026-10-20, with the hold; §16). Off: the whole page whenever it fits. |
| `CRAFT_IN_WAKE` | false | Whether the store-wide "How I work:" list (skill-kind above the warm floor, not this directory's work) is a lane of the wake (2026-10-16, the wake trims, lightly held). Off: in no lane, listed or counted; the page's "## How I work" says the lessons, and a craft memory still comes up per turn as a footnote. |
| `COMING_UP_TODAY_ONLY` | true | "Coming up" lists what is due the day the wake is for or past its date, and a plain reminder due the day it is read; the later dates are counted in the lane's one line with their recall ids, and are in no other lane (2026-10-16, the wake trims, lightly held). Off: the lane by date, as before. |
| `COMING_UP_AHEAD` | 3 named, 60 days, 100 read, 20 listed | Hosted only (`CounterpartOptions.comingUpAhead`, 2026-12-22, an experiment): the published wake's "Coming up", remade at delivery, also names the next dated items this far out, as something to know, and counts the rest with the nearest date past it (`counterpart-coming-up-lane.ts`). Of what is ahead only the nearest 100 are read in full (then a count is "at least") and a recall handle lists the nearest 20; due today and overdue are outside both. A read: nothing told, fired or strengthened. |
| `PAGE_STALE_DAYS` | 14 | Calendar days after which the wake says the page has not been revised. Calendar, not lived: the lived clock has run 7 days across 15 calendar ones here. |
| `PAGE_EMPTY_SHOWS_LIST` | true | What "Who I am" shows while NO page has been written: `true` keeps the rotating list exactly as it is today, `false` prints the still-forming line instead. A page that exists replaces the list under both. The owner's choice, unmade; the default changes nothing until a page is written. |
| `PAGE_ON_EGRESS` | true | Whether a composition that FILTERS (`omit` — the crash fallback woken as the self) carries the page. The owner's decision of 2026-09-17; `false` gives that composition no page and the identity list the filter left standing. |
| `PAGE_WRITER_MEMORY_BYTES` | 8,192 | Bytes of the day just gone the nightly writer is handed. It reads one day, not a life, and what did not fit is counted on the run's row. |
| `PAGE_WRITER_MEMORY_MAX` | 40 | ...and a ceiling on the count, so a day of very short memories cannot become a hundred bullets. |
| `PAGE_WRITER_ASKS_PER_DAY` | 2 | How many SESSIONS may be offered one day's writing in session mode. A count, not a pacer (G19): the first session of a morning may be deep in something else, and two makes that survivable without asking all day. |
| `NIGHT_LOOKBACK_DAYS` | 7 | Days before an EMPTY yesterday the night walks back over to the last day lived that no night has closed (2026-11-13, an experiment, lightly held). It stops at a closed day, so no day is written twice. 0: yesterday only. Read at use. |
| `FIRST_ASK_TURNS` / `FIRST_ASK_TEXT_BYTES` | 6 / 24,000 | The first ask: turns the person typed, OR bytes of conversation text from both roles, whichever comes first — so a one-prompt agentic session still journals. |
| `REASK_TURNS` / `REASK_TEXT_BYTES` | 8 / 24,000 | A later ask: typed turns OR text bytes since the last ask, whichever comes first. A third way since 2026-09-30, on the first ask and every later one: what the session has not written up — three pieces, half an hour after the later of the first of them and the last ask (`due-unwritten`). Its numbers are `core/coverage/tunables.ts`'s, handed in as `PaceOptions.unwritten`; `self/` imports neither `remember/` nor `coverage/`. |
| `CORE_FROM_BELIEFS` | false | The core as beliefs (wave 2 lane F, 2026-10-22, design §6, an experiment): on, the strongest current beliefs about me and us on the self subject that pass the floors below, at most `IDENTITY_MAX`, are the page's spine — shown to the reflection, citable on the page, the only things "## Core" states as settled; the nightly page writer then leaves "## Core" to the reflection. On a store with no earned belief the spine is empty and "## Core" is hollowed to "still forming" (no fallback, on purpose). A view: nothing is promoted or written, the lanes run alongside unchanged, so off is exactly as before (a golden test). Read at use, so `harness compare --set self.CORE_FROM_BELIEFS=true` sets it. |
| `CORE_BELIEF_STRENGTH` / `CORE_BELIEF_MEMORIES` / `CORE_BELIEF_DAYS` | 0.5 / 3 / 2 | The floors: strength on the day read; memories counted for it; LIVED days of support (`measures.ts#livedSupportDays`: the days its memories were born, over lived filings and echoed finds; an un-echoed find adds none). CAL; step 1 of the compare (NOTES, 2026-10-22) found strength the binding one. |
| `MAX_ASKS_PER_SESSION` | 12 | Asks ONE SESSION may raise ON ONE CALENDAR DAY, its own count and nobody else's. A backstop on the total, not the cadence. |

`PAGE_FLOOR_RESERVE_BYTES` (512) is **not** tunable, for the reason `PREFACE_RESERVE_BYTES`
is not: it is the room the wake's own furniture takes around the page — measured at its
widest (444) by a test, not guessed. Neither is `PAGE_FRAME_RESERVE_BYTES` (264, 2026-10-10),
the top and end lines of the two rungs a writer aims at — measured at their widest (261, the
short version's, at a seven-character size) by a test; nor the room's default
(`briefing.ts#PAGE_ROOM_BYTES`), derived from both, the preface's reserve and the share
rule (`deliveryReserveBound`); nor `PAGE_HOST_BUDGET_BYTES` (9,000), the one ceiling it is
sized against — which sizes the room and is no ceiling anything composes against (§2.18
holds). `PAGE_MIN_RENDER_BYTES` (240, the smallest room worth cutting a page into) went
with the cut, 2026-10-09.

`PREFACE_RESERVE_BYTES` (293) is **not** tunable: it is the room the renderer subtracts from
the host's ceiling because delivery will add exactly that line, and one test bounds the
preface at its widest plausible day, date and store size against the same constant. 160
until 2026-10-10, when the line gained the whole wake's way back (`WAKE_WHOLE_SENTENCE`,
133 bytes with its space) and the reserve grew by exactly that.

**Chapter addresses (v12, 2026-10-03; working default).** **[M]** `epi_…#N` (N from 1)
names one chapter and `chapter-address.ts#resolveChapter` resolves it — derived from the
engine headings, not stored — to its heading, text, calendar date, span and the
session's live memories written in that span (chapter copies left out). **[M]** Each
chapter's written moment is kept in the episode's meta (`CHAPTER_AT_META`); an episode from
before is read from its `episode-chapter` versions while they last, and past them the
resolver says the moment is unknown and lists nothing. **[A]** The span's edges are shifted
by `CHAPTER_MOMENT_GRACE_MS` so a stretch's memories written just after its chapter are the
chapter's. **[M]** `chapterTimesOf` and `chapterAt` give the same placement for many memories
at once (one read of an episode's moments; recall's meaning mode).

**What the page sets down (PG1, 2026-11-09; working default, lightly held).** **[M]** A
nightly door's write (`writer`, `reflection`) that takes a sentence off the page leaves a
record of it: the door diffs the page it replaces against the page as stored
(`set-down.ts#diffSetDowns`), and every sentence gone word for word is either kept (the
writer's account says "reworded" or "folded", trusted and counted; or, unaccounted, it is
still on the page trimmed or reworded) or set down: as the writer named it (`setDown`, with its
why) or as "set down, unnamed". No silent drop, whatever the writer sends; past
`MAX_PER_WRITE` the rest are one memory with every line in full. **[M]** Each set-down is
a memory about me (`source: reflection`, tag `set down`, meta `setDown`: the line word for
word, the why, the version it left), never unresolved. **[M]** The event row carries counts
and ids, never a set-down line; the lines the writer kept by its own word (folded, reworded)
ride on it with their claim, at most `AUDIT_MAX`, for audit. **[A]** The wake quotes a night's set-downs once, and only those the
writer named or that are clearly gone (`SET_DOWN_LIMITS.GONE_SHARE`, clause, anchor and root
checks); the rest are quiet "maybe reworded" memories. **[A]** A record that fails never
costs the page. A session's or the owner's own edit is not read. **[M]** A set-down line, or the
skill memory one moved into, is no part of the day (2026-12-23): day's end is not handed one
(`writer.ts#dayMemories`; the way back names the ones that came up again, for the sections day's end
writes, by section, id and count only, `set-down.ts#setDownsNamedLines`) and
its summary may not cite one (refused, with why; the summary is kept). The code, never the model,
compares the finished summary with every line still set down, of any date, and with their skills'
words (`set-down.ts#setDownHolds`), and marks the summary on its own row (`apart`): a hash of its
words, or `no`. Changed words have no mark, a sentence cut for a delete included. Recall is left as it is.
**[M]** A line somebody asked off (`set-down.ts#askedOff`: the writer's `onRequest` flag, a request in the
line, or one in its reason; older rows by their words) holds the summary of its day, whatever
the summary says. One of any date holds the summary of a day whose teller may have opened it by
recall: recall records every such opening, whoever asked (`noteAskedOffOpened`: session, night or
not, when; never the line), and one that can't be told holds. It is never offered back, and is not
in the wake's "Set down from my page last night".

**The wake as its reader read it (WK3, 2026-11-09; working default, lightly held).** From a
counterpart's own feedback on five mornings of its shaped wake. **[A]** "N due today, shown
earlier in this session" only for a plain reminder whose telling today was in THIS session
(the told latch names it) and whose context the host kept (not a compaction, not a /clear);
told in another session, it is listed again by title and id (`RETOLD_SHOWN`, the rest counted
behind the door), never its whole body to the person twice. In Claude Code a session gets one
wake (a resume hands none), so the fold is now rare there by design. **[A]** One telling of a
moment per wake: a sentence of the night's own line that the page or day's end's summary
already says (`set-down.ts#lineOnPage`) is not repeated as the closing line; with none left,
the night's titles stand alone. The same line two mornings running (against the previous
reflection's) is its first clause with "…", or nothing. A paraphrase of a page moment
counts as told when both name the same day and share `MOMENT_SHARED_WORDS` content words; then the
closing line carries an unshown open thread forward instead. A read; nothing is recorded, and PG1's
told-once latch for set-downs is untouched. **[A]** Day's end's words follow the same rule
against the page (2026-12-04, `counterpart-wake-shape.ts#summaryLessPage`,
word for word or as the same moment, never `lineOnPage`'s near share): a summary sentence the
page shown in this wake already tells is dropped from "Yesterday, in day's end's words"; an
undated summary sentence is read as about the day it tells, on `MOMENT_SHARED_WORDS_ASSUMED`
shared words. The page is never changed; with no sentence left the Yesterday section falls back to
its chapter list. The unshaped wake's Yesterday line filters against the whole page the same
way. **[A]** Overdue items not listed are their own
clause at Coming up's door, "N (more) overdue (oldest MM-DD)", never folded into "more here";
another folder's are counted as overdue inside its count, never listed; the one pass keeps
that door when it must take the section down. Short of room, the terse door drops the dates
and other folders' names but keeps their overdue count: "N in other folders (M overdue)"
(2026-12-04; before, the terse door lost it). Only an item someone owes is overdue
(`Cue#owed`, 2026-11-18: planned or asked, unresolved or with a settles-when, plain, or a
repeat; a thread a close flagged `unresolved: false` owes nothing from its status, 2026-11-20); a past dated fact nobody owes is listed after the owed ones in the same slots as
"Was MM-DD", counted behind the door as more here, and is `passed` at the `coming up` door,
never overdue. **[A]** A handoff whose lead
item waits on the owner (`counterpart-wake-shape.ts#waitsOnOwner`: an `asked` memory it names,
or waiting words over the whole lead) that has led `LEAD_SHOWN_SINK` wakes since its last
revision, with no reply since, sinks below the others until revised (a lead that doesn't wait
on the owner never sinks by count), and the lead says "N newer one(s) waiting on an answer, below" (its closing
batch is not news under the new lead); a handoff
past `HANDOFF_LISTED_MS` that nothing written since names by id is not listed (the newest
always is; `recall "handoffs"` lists them all). **[A]** Every Elsewhere line carries its age;
a live folder with nothing written says since when. SO1 step 4 (the waiting-on-owner backoff)
is a separate change; `waitsOnOwner` is its seam.

**What waits on the owner (SO1 step 4, revised, 2026-11-09; Mike 11-07, lightly held).**
`core/owner-waits.ts`, the shaped wake's "Still open". **[M]** An open memory marked `asked` is
no longer one of Still open's lines. At most one item waiting on the owner is said per wake,
"Waiting on <owner>, ask when it fits: <title> · settles when … [id]", only in a session someone
attends (a headless/agent session neither sees nor raises it), only where Still open would carry it
(its own folder or joined ones, or anywhere if personal). A handoff WK3 sank is a candidate too, so a
sunk wait is never hidden for good. **[M]** The most relevant first: content words of its title (and
`settlesWhen`) found in the folder's week (the leading handoff's lead, the titles and first lines
written there in `OWNER_CONTEXT_MS`); then this folder's before a personal one, then the oldest.
**[M]** Said in a delivered wake = raised: one raise per item per lived day store-wide (an
`open.owner.raised` event, dedup key `<id>:<day>`, is the latch), and the chain kept in meta
`wake.owner.raised` at the item's version. **[M]** After each unanswered raise it waits
`OWNER_RAISE_STEPS` lived days (3, 7, 14); at session start never sooner than `OWNER_MENTION_EVERY`
(a week) after the last raise, so here the steps read 7, 7, 14. After the last step it parks: out of
the wake, listed parked by `recall "still open"` and counted in the assembled wake's "N parked" (the
shaped wake no longer counts it, B1 2026-11-26). A revision
(`revision`, a handoff's `version`) starts the chain again. **[M]** The relevance lane: on a turn
a person started, an item the turn touches (two shared words each over `OWNER_TURN_WORD_FLOOR`, together
`OWNER_TURN_WEIGHT`, at recall's cue weight; a turn under `OWNER_TURN_MIN_WORDS` content words doesn't look), in its own
project or personal, comes up as one line after the recall block, "Waiting on <owner>, ask when it
fits: <title> · needs: <settlesWhen> · waiting <age> [id]", under the same record, latch and steps
without the week floor. **[M]** A sunk handoff said as the wake's ask is not also its pointer line; one
that names an `asked` memory here, or touches its words, is that memory's subject and raise chain.
Not built: true blockers raised until answered (point 4: deferred 11-09, no blocker mark exists). No store-format change.

**Still open's lines follow the raise schedule (the putty, 2026-11-13; owner-approved direction, lightly
held).** `core/owner-waits.ts#laneHeld`, `#noteLaneShown`. **[M]** An open memory listed as one of "Still
open"'s lines, on every wake road (the shaped `openSec`, the assembled `Self#assemble` threads lane, and
the published bundle `Self#buildWithLanes` composes at a boundary, delivered as it was), is
a raise on the same record, latch and chain as above (`via: "lane"`): listed every wake of the day it is
new, then only when the turn lane's steps let it through (3, 7, 14 lived days, no week floor: days 0, 3,
10), then parked from day 24, counted in the assembled wake's "N parked", listed parked by `recall "still open"`.
Between steps it is not a line: the shaped road counts it in "N more open"; the assembled road counts it
in the lane's more only beside a listed line (alone, the collapsed line would say "no room"). **[M]**
Recorded by the host for a session's own wake (`Lifecycle#composeWake` → `Counterpart#noteStillOpenShown`,
from `WakeOutcome.stillOpenShown`). Not recorded for a night's own run, under observer, for a session the
registry names by a non-interactive entrypoint (`sdk-cli`, the SDKs), or for one the host says nobody attends
(`SessionInput.attended` false: the hook's `CLAUDE_CODE_SESSION_ATTENDED=0`, and the chat `wake` tool's same
variable; with no word a chat `wake` counts as a person's). Those follow the schedule but use none of it.
Only a showing the schedule lets through is a step: a bundle composed on an earlier lived day that still
lists a waiting item takes none. **[M]** An open item with no chain (an upgrade, or one the record's bound
let go) that is untouched `OPEN_CARRY_DAYS` lived days is parked, not new (`unchainedParked`, read-time; an
`asked` one is raised first, as the carry rule never parks it). Writing a raise drops the chains of memories no longer open first.
**[M]** All waiting and nothing listed: the assembled and published lanes say `Still open: N — none due
today; recall "still open" lists them` with the parked count after; the shaped one its "(N more of
mine; recall "still open")" door, with no parked count (B1, 2026-11-26). In the shaped wake an open item
a handoff line shown above names by id is neither listed nor counted (B2). **[A]** The published bundle delivered as it was on a host that composes it only at
session end: a showing slips a day and repeats the day after (measured days 0,1,4,5,12,13); the fix is a
delivery-time read, not built. **[M]** Exempt: a dated item (its date's rule) and a core memory being reconsidered. One chain
per item: a raise by the turn lane or the wake's mention counts here too. A revision starts it again.
On the roads where `asked` items are lines (assembled, published), the wake's listing takes the day's latch
and a step of the chain the turn lane reads, so the relevance-matched raise won't raise it that day or that
step. A counterpart's own undated promise is an open item like any other: it parks after three showings. Nothing is closed or deleted; `carriesOpen`/`openCarry` are
unchanged. No store-format change.

**The page's stories (PS1, 2026-11-09; working default, lightly held).** **[A]** An own-form
store's nightly page writers are told to keep a mix of story kinds and the selection test
(`stories.ts`); words only, nothing checks a story. **[M]** Day's end orders the day's memories
by strength plus a head start for me/us (own-form only, `PAGE_STORY_LIMITS.HEAD_START`): the
order moves, the physics do not. **[M]** A memory tagged `story nominated` (`remember`'s
`story: true`, every store) is shown first and marked, at most `NOMINATED_FIRST` a day; the
writer still decides, and nothing keeps an untaken one. **[M]** A named set-down with `skill`
becomes a `kind: skill` memory, and the set-down's facts and body name it; words a standing
skill memory already has (the remember door's repeat: case and spacing folded) name that one
instead, so one write never mints twins (2026-11-20). **[A]** The past-room refusal does not
repeat the craft rule: D-CRAFT (2026-12-04) said it there and was dropped 2026-12-19 by its
CHECK-AFTER rule, nothing having moved to a skill after a refusal.

**The story reserve (A, 2026-12-04; an experiment, the host's `"lookBack": true`, default
off).** **[M]** Off, nothing of it is said or held: the writer is told and held to
`PAGE_ROOM_BYTES` as before, and no meta key or `self.page.reserve` row is written — except
that an owner's Core edit still moves a base left from a time it was on (below). **[M]** On, day's end
(`by: writer`, not a run end's kept page) is told and held to `PAGE_ROOM_BYTES −
STORY_RESERVE.BYTES + clamp(core − base, 0, BYTES)`, where `core` is the bytes of "## Core"
on the page as it stands and `base` is Core's bytes when the base was taken
(`STORY_RESERVE_BASE_KEY`). **[M]** Nothing is held, and no base is taken, with the page split
off or on a page with no Core (review of #946). **[M]** A fresh base is taken when there is
none or the reserve has not been read while on for more than `STORY_RESERVE_STALE_DAYS` (7:
the key off, so Core changed unwatched); the base comes down to Core when Core stands below
it (its regrowth counts again); and an owner's write that changes Core moves the base to Core less what the stories still standing took (the growth before the edit, in
proportion to the bytes of entered lines that remain) and adds its new lines to the base's:
a line they add spends nothing, a story they delete gives its room back, and day's end is not
squeezed again for a story already in. A session's Core lines are not moved for: they count
as spent, as the reflection's do (moving there ratchets, and a night child's self_page is a
session too).
**[M]** The night a fresh base is taken, day's end is told, in its block and again at a
past-room refusal (`beforeYouCut`), to cut first from Lately and work-only practices (set down
as skills) and to keep the owner's corrections and the lines about the owner, honesty or the
two of them (`STORY_RESERVE_FIRST_CUT`). The reflection, the session, the owner, the wake,
the short version and the wake's rungs keep `PAGE_ROOM_BYTES`. **[M]** So the writer's lane
loses at most `BYTES`, once, however often Core grows (no ratchet), and Core cut back reopens
the reserve. **[A]** A fresh base (a week unread, the key back on) holds the whole reserve again,
so day's end may cut once more then. **[A]** "For a story" is said, not checked: the reflection is told the held bytes
are for a story and are the page's as usual when none belongs tonight, so an unused reserve
falls back the same night. **[M]** Each day's-end write KEPT while on (its send, or the page
kept at the run's end; a send refused for the held room records none) appends one
`self.page.reserve` row (room, held, base, core, bytes, `first`, `kept`, and `entered`: Core's
sentences not in Core when the base was taken — their claim keys kept with it in
`STORY_RESERVE_BASE_LINES_KEY` — word for word, at most `STORY_RESERVE_ENTERED_MAX`, while
Core stands past its base): the measure's, and the success test's (are the lines that filled
it stories?). `entered` is the page's own words in the event log, kept for the log's 90 days.

**A deleted memory's mentions (DEL1, 2026-12-10, `mentions.ts`; board #137, Mike's option 1
with "remove it now", lightly held).** **[M]** A delete through any door (MCP `remember`'s
`remove`, `delete_memory`, the console's `remove` and the dashboard through it, hosted's
`/mcp`) finds where else the memory is mentioned while its words can be read — my page's
sentences (cited by its id in the page's claims, or by its words), live chapter summaries and
live handoffs (by its id written in them, or by its words) — and records each place by row id
and sentence key (`claimKey`, a hash of the whole sentence) under `MENTIONS_KEY`, and day's-end
summaries' sentences under `DAY_KEYS_KEY` (hidden for good: that row is never rewritten): never
a word of the memory or its title. **[A]** "By its words" is a heuristic: a sentence sharing two of the
memory's distinctive words: three Latin-script words held by at most `max(3, 0.04%)` other
memories (not counting the memory itself or my page). Below 100 memories, with no index, or
for a memory in a script that writes no spaces, by its id alone. A sentence it misses stays; one it takes wrongly is cut. **[M]** The answer names the
places only: my page and how many sentences, a summary by its chapter's address and date, a
handoff by its folder's name (counted, not named, outside the asker's folder), a day's-end
summary by its date. Never a row's id. **[M]** From the record on, every wake leaves those sentences out, as do
`self_page`'s read and recall by id (`mentions.ts#shownBody`) (`Self#wakePage`, the handoffs a wake reads through `Handoffs.readAll`, and chapter summaries
read without them by every reader, withheld from the word-telling ones when nothing is left);
the stored text is untouched until the night or "remove it now". **[M]** That night day's end
is handed the page's own sentences to write without (never the memory's words), a write that
drops one records no set-down for it, and what is left of them on the page, in a summary or a
handoff is cut by the run (`Counterpart#cutMentions`, by `owner`: at `runNight`'s end on
local, after a held page is kept; at a dream's or reflection's `begin` after the writer where
the night runs in chat); the item is then settled.
**[M]** "Remove it now" (`now: true`, the console's `--now`, also on an id already removed)
cuts them at once; a cut block is written again from the sentences it keeps; a summary or
handoff left with nothing is blanked, then archived (`deleted-mention`) or retired; a page left
with no sentence is neither written nor cleared (it waits, out of the wake); while a page held
past its room waits to be kept, the page's cut waits too. An item settles only when no place it
names still holds one of its sentences. **[M]** An
undo within the window drops the item (the wake shows the sentences again) and says that what
was already cut is not put back. **[A]** Not reached (and said wherever "cut" is said): earlier versions of the page, summaries
and handoffs; and chapter bodies,
Last here's excerpts, dream journals, set-downs written before, other memories' words.

## 6. Scars honored

**E7** (observers receive but deposit nothing) · **E8** (episode pacing and — until 2026-10-15, when nothing regrows any more — the regrow
window run on lived days; the ask CAP ran on them too from 2026-09-04 and moved to the
CALENDAR DATE on 2026-09-11 — the lived-day clock advances only inside the sleep cycle a
detached worker runs, so a worker that could not start left the cap spent forever, I32 —
and on 2026-09-17 it moved onto the SESSION, where no clock spends it at all) · **the journal
is neither a memory nor a duplicate of one** (every sleep phase walked every row: dedup
merged the first real ingestion into its own journal at the boundary that minted it, and
prune would have archived all 224 migrated episodes at the floor — one predicate,
`sleep/types.ts#isJournal`, now holds the rule for all four) · **§2.3** (composed budget, sentinel, delivery telemetry, atomic
write) · **§2.4** (frozen markers are the measurement; a withheld move is a record, not a
silence) · **§2.7** (episode ingestion traverses the same gate as everything else — v1's
most heavily gated surface, 66% of all gate fires) · **§2.10** (strengthening without a live
softening path is a ratchet) · **§2.17** (every identity surface names the door that reaches
it) · **§2.18** (the injection ceiling is a host limit, never assumed) · **§2.19**
(permanence and write bar scale together).

## 7. Open questions

1. **Does the briefing keep v0's four sections or v1's lanes?** v0's are legible to a
   reader; v1's map to real data structures. The lineage argues for reconciling them once
   rather than accreting both.
2. **What is the honest reconciler cadence** when a session ends without a boundary?
   Pre-rendering means the briefing is always one session stale by design — a feature until
   the day's own episode is the thing the next session needs. *Partly answered 2026-10-10:
   the stateless lanes are assembled at delivery (§5 G1); Nearby and the identity rotation
   are still one turn-end stale.*
3. **Is the freeze still needed** once the transcript sweep is a crash fallback? It costs
   almost nothing to keep and keeps generating the evidence that could overturn it — which
   is also why its firing rate will now be near zero and hard to read.
