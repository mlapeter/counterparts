# `dashboard/` — NOTES

Working notes from the build. The CONTRACT is the spec; this is what building
against it decided, and why. Everything here is a **working default, revisable
without ceremony** (constitution line 13).

## OQ1 — terminal or local web? **Terminal, for now.**

The contract said the guarantees are identical either way, and they are. Terminal
won on three grounds, none of them permanent:

1. **It is the shape the guarantees are easiest to prove in.** A view that returns
   a string is a pure function of the store, so "byte-identical directory after
   every view renders" is a loop in a test rather than a browser harness. The
   observer guarantee is the reason this adapter exists at all; making it cheap to
   assert is worth more than pixels at this stage.
2. **Zero new surface.** A local web view needs a server, a port, a lifetime, and a
   decision about who may reach it — four things Amendment 15 says are earned after
   the simple thing fails, not before.
3. **It is where the owner already is.** The parallel run against v1 happens in a
   terminal session; the instrument should not require leaving it.

**What would revise this:** the moment the owner wants to *click* — a memory graph,
a strength curve over lived days, a diff between two versions. None of those read
well as text, and none of them are in the five views. The view functions know
nothing about a terminal; a web adapter would reuse the data-shaping and replace
only the last step. Nothing here is a fork in the road.

## OQ1, revisited — 2026-09-04: **both. The web view is built.**

The revision condition the entry above named — *the moment the owner wants to
click* — arrived, and it arrived for exactly the reason it predicted: a memory
graph, a strength curve over lived days, a belief's pressure against its bar.
The owner ruled for a local web view (2026-09-04) and it is in `web/`.

**Nothing in the terminal answer's reasoning is discarded**, because each of its
three grounds was a claim about how to keep a guarantee cheap, not a claim about
pixels:

1. *"A view that returns a string is a pure function of the store."* So is
   `router(url, host, source)`: it takes an already-opened observer source,
   returns a plain `{status, headers, body}`, and binds no socket. The
   byte-identical assertion is the same loop, over endpoints instead of over
   views (`test/dashboard-web.test.ts`). The property did not get harder to
   prove; it got a second shape.
2. *"Zero new surface — a server, a port, a lifetime, and a decision about who
   may reach it."* All four are now answered rather than avoided: `node:http`
   (not `Bun.serve`, so Node is not foreclosed), 127.0.0.1 only, the process's
   own lifetime, and a Host-header allowlist checked before any view is
   computed. Amendment 15 says complexity is *earned*; this is the moment it
   was, and the four answers are the price.
3. *"It is where the owner already is."* Still true, and the five terminal views
   are untouched. `bin/dashboard.ts serve` is a sixth subcommand beside them,
   not a replacement for them.

**What the web shape added that the terminal shape did not have.** Two things,
and both are rules the terminal views should probably adopt:

- **Confidential rows are withheld** (`web/reveal.ts`; retired 2026-10-21 —
  nothing is withheld as confidential now, see the dated note at the end). `recall/activate.ts`
  has a predicate the surfacing gate uses; the terminal views resolve straight
  through it. On a screen that gets screenshotted, that is the one surface in
  the system where the rule would not hold. The row still renders — id, band,
  strength, its dot on the chart — and only the sentence is gone, because a
  memory whose *existence* the owner cannot see would be the worse failure.
- **Refs are resolved BY EVENT NAME.** `recall.decision` carries a session id in
  its `ref`, and the terminal feed puts it through the memory resolver and
  prints `[no longer at this address]` beside a turn that went perfectly well.
  A false absence is worse than no line. Filed against the terminal view.

**What is genuinely new, rather than the same data in colour.** The flow page:
Counterparts' own architecture drawn from a node registry, with each node's
brain analog AND where that analogy deliberately breaks, and an event→node map
declared `satisfies Record<DurableEventName, NodeKey>` — the fourth totality
axis, in the same shape as the other three. A durable event the core learns to
write now fails `tsc` until someone has decided which part of the machine it
belongs to.

**One exception was opened, narrowly.** `web/server.ts` is the only file in this
directory that may import `node:fs` — `readFileSync`, for the static files
that ship beside it (two HTML pages, and since the 2026-09-25 module split the
page's own `.js`/`.css` under `web/`, via `web/static.ts`) — and `node:http`. The directory-wide ban mechanizes "there
is no dashboard state file because nothing here can open one"; a read-only
import keeps that exactly, and the test pins the binding by name so it cannot
widen into a write. It also joins the enumerated network-verb list in
`test/claude-code.test.ts`, with the inbound-only claim asserted beside it.

## The web view, second pass — 2026-09-04, after a design review

A design director scored the first pass **6.5/10** against a ship bar of 8.5,
with measurements rather than taste. The console-error bar passed cleanly; what
held it back was presentation of content the same review called better than any
dev-tool dashboard it had judged. Nine findings were acted on, and four of them
turned out to be *bugs* rather than styling:

**The one that mattered most.** "How I changed my mind" rendered `it began as X…`
and `it now says X…` as byte-identical strings — the one surface whose whole job
is to show a change showed none. The cause was not truncation: `contestedRows`
resolved BOTH ends with `reveal`, which walks the supersede chain, so both
resolved to the same row. The origin is now read with `revealHere` (unfollowed),
which is what `stories.ts` had been doing all along and for exactly this reason.
On top of that, `divergentPair` shows both versions around the point they
DIVERGE rather than from character zero, because a revision usually keeps most
of its sentence — truncating from the start spends the width on the shared
prefix and cuts the change off the end.

**A filesystem path was in every screenshot.** The header chip rendered the data
dir's absolute path and the memory modal's subtitle was 150 characters of
somebody's tmpdir. The chip is now the store's NAME with the path in `title=`;
the modal shows the path relative to the store, with the absolute one behind a
copy button. What identifies a memory's file is its place inside the store; the
machine it is sitting on is not part of that.

**Contrast was a measured failure, not a dark-theme choice.** `--faint` (the
per-memory metadata row — the line constitution 16 is actually about) measured
**1.86:1**, and `--dim` (the narration lede, the nav, the legends, the table
headers) measured **3.35:1**. They are now **4.97:1** and **6.36:1**, with
`--ink` unchanged at 11.8:1, so the hierarchy survives as a real three-step ramp
and only the floor moved. AA is 4.5.

**The page scrolled sideways at 390** on two of five pages — the task's
never-allowed case. Grid items default to `min-width:auto`, so a seven-column
table refused to shrink and `.tablewrap{overflow-x:auto}` never engaged; the
emulator then widened the layout viewport to 448 to swallow it, which is why
`scrollLeft` looked innocent. One line: `.cols>*,.cols-wide>*{min-width:0}`.

**And a UA-stylesheet trap worth remembering.** `[hidden]{display:none}` loses
to any selector carrying an id, so `#flowcv{display:block}` kept the canvas on
screen after `hidden` was set and the new mobile flow list rendered below an
invisible blank box. `[hidden]{display:none!important}` is now declared once.

### What the loop learned to measure

The two findings above were found by a human reading pixel values, and neither
should ever have to be found that way again. `tools/visual-loop` now computes
WCAG contrast in the page against the background an ancestor actually paints,
records the layout viewport every request actually got, shoots 1024×768 (where
the flow diagram's silent clipping and colliding edge labels lived and nowhere
else), and — because two of this page's claims cannot be checked from a still —
**causes one real event**: it deposits a memory through the real door of its own
temp store, waits for a comet to be in flight, photographs it, and asserts the
flow node's counter moved. The counters had been fetched once at boot, so a page
left open reported yesterday.

### Two things deliberately not done

- **The all-monospace type system.** One proportional face for prose against
  mono for data would lift every page at once, and the review names it as the
  reason a 9 is not available. It is also the change with the widest blast
  radius, and it is not what stands between this and shipping.
- **The health page's identifier wall.** `adapter.wake.injected`, `gate.chunk`,
  `sweep.gate` — 24 dotted names across two tables that partly repeat each
  other. The honest fix is to lead each row with the plain-English gloss it
  already carries in its third column and merge the two tables; that is a
  restructuring, not a patch, and it is filed rather than half-done.

## The web view, third pass — 2026-09-04, and the number that disagreed with itself

Two of the four findings this round were the same shape as last round's: a
presentation complaint with a bug underneath it.

**A note left the page reporting a number the server no longer agreed with.**
`counterparts note` deposits a memory and writes **no durable event**. The flow
page polled the event log to know whether anything had happened — which is the
wrong question, because the log is not the whole truth — so the sequence never
moved, the refetch never fired, and a page left open said `143 came through`
indefinitely while `/api/flow` already answered 144. Straight after the
console's flagship "remember this". `/api/meta` now carries a row count, the
poll compares it, and a deposit that left no trace in the log still refreshes
the counters and lights the path it actually took: session → remember → encode →
store, on **named** edges, because the first edge into ENCODE is the dotted
crash fallback and a note did not crash. No feed row is invented — the feed IS
the durable log, and a row there would be a claim that something was recorded.
The chip says `last deposit`, not `last event`, for the same reason.

*Postscript, 2026-09-05:* `counterparts note` is no longer an example of this.
`gate.deposit` (replay §2a) gives the authored door a durable row like every
other door, so a note moves the sequence and takes the event branch, and its
animation is driven by the row's own node rather than by the synthesized
three-edge path. The fingerprint stays: a freshness check that is only correct
while one particular writer happens to log is not a freshness check, and a store
seeded around the door still gains rows the log never sees. The `last deposit`
arm is now what it should always have claimed to be — the arm for those.

**The overview counted beliefs as memories.** `census()` keeps every live row
that is not the journal, and that includes schema rows — entities, and the
beliefs about them. So the headline tile read 145 while `counterparts status`
said 121 memories beside 24 beliefs and entities, on the same store, in the same
second. Two of this product's own surfaces disagreeing about its most basic
number is worse than either number being wrong. The census still keeps both
populations, because the bands, the kinds and the constellation are true of a
belief exactly as they are of a memory — but each row now says which it is, and
every surface that uses the word counts only memories. Beliefs and entities got
a tile of their own beside the first; hiding them would have been the other half
of the same mistake. The test reads the definition off the store rather than off
either surface, so the console and the dashboard are held to one rule instead of
to each other.

**The date that never changed.** Fifteen identity rows of `learned 2026-09-04`
under fifteen rows of `strength 1.00` — two of three visible fields constant, in
the README's first image. It had been filed as a limitation of the demo store.
It was not: `learnedOn` is the day a row ENTERED the store, which for anything
built or migrated in one run is the same morning, while the lived days spread
across the whole month and were already in the store. Rows carry `born day N ·
last used day M` now; the calendar date moved to the memory's card, labelled
`recorded`, saying what it means on a migrated store.

**Tap targets.** 29.2px nav links and an 18px `brain` link on a phone, against
44. Below 720px the nav stops wrapping and becomes one scrolling strip with real
44px hits, and the header lost a row (150px → 132.6px). Literally one row is not
available at 390 with six sections and four chips; three tidy rows — identity,
state, navigation — is the honest floor.

The loop measures tap heights the way it measures contrast, shoots a fold-height
frame at the size the README publishes, takes `--name` so the store in every
screenshot has a name a person would give it (`fernbrook-demo`, not
`counterparts-vl-rich-zjReXw` — the round-2 basename fix was only ever as good
as the directory's name), and, after the durable deposit it already caused,
types a note and asserts the counters moved on screen. That last check fails on
the build before this one, which is the only kind of regression test worth
having for a bug that only exists while somebody is looking.

## OQ2 — which views ship during the parallel run?

The contract asked what the minimum is "beyond status + revision stories". Answer:
all five, because the two it named are unreadable without the other three.

- `stories` names ids constantly (challenger, successor, entity). Without `browse`
  the owner cannot follow one, and the story becomes a column of hex.
- `status` reports counts. Without `identity` the two counts that are *permanent* —
  identity band and protected set — are numbers with no list behind them, which is
  precisely the shape scar §2.19 rejects.
- `activity` is the only view where the render-time-resolution rule is visible as a
  behaviour rather than as an implementation note.

Five is still minimal-first: v1's 3.1k-line panel system is not ported, there is no
navigation, no state, no interactivity, and nothing is cached.

## Narration

The brain voice ("I have lived 4 days", "what I let go") is not decoration. Two
things fall out of it that a legend-and-table dashboard does not get:

- It forces the view to state what it does **not** know. "Ways out, counted since
  birth — never a per-cycle number I do not durably hold" is a sentence the first
  person made unavoidable; a table of numbers would have silently implied a
  per-cycle figure that box 2 does not carry.
- It makes an absence a claim. `(none yet)` next to `place` says *I have never held
  a place*, which is a fact the owner can act on. A blank row says nothing.

## Absence has two words, deliberately

`(none yet)` — asked, and the answer is zero.
`(never run)` — never asked.

Scar §2.4 is about exactly this distinction, and v1's "zero births" ambiguity is
the case study: a count of zero that could equally mean *refused* or *never
proposed* is not evidence about anything. The cycle-phase table uses `(never run)`;
the count tables use `(none yet)`.

**And a third, for one node, added 2026-09-04 — and RETIRED 2026-09-05, one day
later.** ENCODE on the flow diagram rendered `(never run)` beside STORE's `143
memories held` — a flat contradiction to anyone who did not click it, and both
words were false. The gate battery HAD run, on all 143; it wrote a durable record
on one of its two paths. The crash-sweep path recorded what it gated, because
nobody was watching it happen. The authored path was gated in line, in front of
the person who asked, and wrote no row at all. So the node said `143 passed · no
gate record yet` and `UNLOGGED_PATH` (in `web/flow.ts`) carried the whole
sentence for the panel behind it, including where that would change — replay §2a.

§2a closed the next day: `gate.deposit` is the authored door's own record, so
both of encode's paths are in the log, the node has an ordinary count to show,
and the `UNLOGGED_PATH` entry went away with the condition it described. **The
map stays, empty.** The word is still needed the moment another node's work is
real and deliberately unrecorded, and the rule it obeys is the same as the first
two: never borrow an absence word that means something else, and never render an
absence that is not one. The one sentence that survives the retirement is the
fallback line for a store whose memories PREDATE the gate log (or were seeded
around the door) — `N passed · no gate record for them`, which is a fact about
those rows and not a claim about the machinery.

## What the totality rule is anchored to

Three registries, none of them a copy (`registries.ts` has the full argument):

| axis | source | staleness caught by |
|---|---|---|
| kinds | `Object.keys(physics.TUNABLES.KINDS)` | nothing to catch — it *is* the registry |
| bands | `BAND_ORDER … satisfies Record<Band, number>` | `tsc`, in this directory |
| cycle phases | `sleep`'s exported `PHASES` tuple | nothing to catch — imported |
| durable events | `DURABLE_EVENTS … satisfies Record<DurableEventName, string>` | `tsc`, in this directory |

The fourth was not in the task. It was added when the build found that `sleep/`
appends three durable event names beside `schemas/`'s one, and that a feed showing
only what happened to fire is the starvation failure with the log as its hiding
place. `band.promoted (never run)` is now a line the owner reads.

## Two things the build learned by running

- **`self.enumerate` drops what it cannot read.** A removed identity element left
  no trace in the enumeration — right for a briefing, wrong for an inspection
  surface. The identity band is queryable, so that half is recovered here and
  printed as a named absence; the protected half is not recoverable and is filed
  (INTERFACE-GAPS §3).
- **A read-only tool cannot leave the directory bit-identical.** `openCache` writes
  its schema-version row on every construction. Box 3, rebuildable, nothing
  canonical — but it is a stance-blind write on the read path, and it is filed
  (INTERFACE-GAPS §1). The suite proves the strict property for boxes 1 and 2 and
  the across-renders property for box 3, rather than excluding the file quietly.

## 2026-09-04 — three fixes from the launch inventory (§E-W2, §I4)

1. **`browse` listed episodes as memories.** `store.list()` returns the whole
   `memories` table and its filter has no "memories only" switch, so an `epi_…`
   row printed as `kind self`, `band episodic`, strength 0.00, and the footer
   over-counted by one per lived day (the inventory saw `27 memories` over 26).
   `renderList` now skips `isJournal(row)` — the same door `status.ts` has used
   since it started counting the journal apart. Opening one by address still
   works: `browse --id epi_…` renders the episode. Skipping it from the CENSUS is
   not hiding it from the owner who asks for it.
2. **`stories` admitted any row with pressure.** `contestedBeliefs` unions the
   durable pressure log with rows still carrying pressure, and that second half
   walked every row. Same skip: nothing argues with the account of a day, and an
   episode admitted there would open a story with no challenge log behind it.
   `status.ts`'s `everContested` reads through this function, so it is fixed too.
3. **The entry script printed a stack trace for every store code but one.**
   `run()` caught `STORE_UNINITIALIZED` and rethrew the rest, so a data dir with
   `claude-code.json` inside it gave nine frames of `LAYOUT_UNCLASSIFIED` and
   exit 1 — to the exact stranger who most needs a sentence. Now one
   `describeStoreError` handles EVERY `StoreError`, at open and at render: the
   named codes get their sentence, an unknown code gets its code and detail (ids
   and counts only, never prose — `store/errors.ts` §5 G10), and anything that is
   not a `StoreError` still throws, because that would be a bug here.
   `LAYOUT_UNCLASSIFIED` repeats what `cli/commands.ts`'s `init` teaches, in the
   same words: the adapter's configuration goes BESIDE the store, never inside it.

   One trap found while writing it: the dir the sentence NAMES cannot be resolved
   eagerly, because `dataDir()` throws `DATA_DIR_FORBIDDEN` when the env points
   inside v1's live store — a handler that throws while describing an error is
   the same bug one frame further down. `targetDir()` is the defensive read, and
   there is a test for the code no branch was written for.

**`browse` and `stories` now filter the journal, the way `status` always has.**
Three views, one rule, three copies of it — if a fourth view ever needs it, that
is the moment the skip becomes a helper rather than the moment it becomes a
policy.

## The web view, fourth pass — 2026-09-05, the leftovers

Four of the six things the third pass filed as NOT done, plus the two refusals
the cold stranger asked for. What they had in common is that each one was a
surface telling the truth to somebody who already knew the system.

**The overview was not on the signal the flow page was on.** The third pass
gave the poll a second question — `/api/meta`'s row count, because the event
log is not the whole truth and a `note` writes nothing into it — and then
refreshed the flow diagram alone. So the page the dashboard OPENS on kept its
boot-time tiles: `memories held` frozen at whatever it was when the tab was
opened, on the first screen of the product, beside a tab that moved. The same
bug, one page over, found by reading the fix rather than by watching the page.
`renderOverview` splits into a fetch and a `paintOverview(d, withFeed)`; the
refresh path calls the paint without the feed, because the poll prepends
flashed rows into that panel and a repaint underneath would wipe them
mid-flash — unless the feed is still its absence line, where there is nothing
of the poll's to lose and a store's first event should not need a reload. The
loop types a note and reads the tile back off the DOM: a page that never
repaints answers the payload correctly, so the assertion cannot ask the payload.

**The health page's identifier wall.** Filed twice as "a restructuring, not a
patch", and it was: eleven `adapter.*` names in one table and all nineteen in
the other, seven of them listed twice on one screen with near-duplicate
glosses, and a first screen of 23 dotted names against a column of `(never
run)`. One table now. The gloss the registry already carried LEADS each row and
the dotted name is the second line, which is the order a reader needs them in —
what this records, then what it is called. `host` marks the rows an adapter
wrote, which is the only thing the split was really saying, and the
adapter-specific caveat rides beside the name. Two columns rather than three,
which is also most of what the shredded third column at 390 was about. The
merge is only safe if totality survives it, so the test asserts both halves:
every durable name, exactly once, each led by a sentence that is not its own
name. And what has actually happened is listed above what never has, with the
rule stated on the page — a reference table nobody can read is not a reference.

**`serve` refuses the default store.** It printed a loud line and opened it: on
a machine with an install that is the owner's live memory, every element of it,
on a socket, in a browser — and the warning arrives after the socket is bound,
which is the wrong end of the transaction. `--dir` names a store, `--yes` means
the default, and neither is a warning. The refusal is a pure function of the
parsed arguments, so the test needs no store and no socket, and the install
loop asserts it on the INSTALLED binary under a `perl alarm` — because the
failure mode of a regression here is a server that starts and never returns,
and a hanging loop is a loop nobody reads.

**And the refusal says two different things, because it knows two different
amounts.** `~/.counterparts/store` on a machine with an install IS the owner's
live memory — that is what the layout means, and the sentence may say so.
`COUNTERPARTS_DATA_DIR` is whatever somebody exported: an adversarial review
pointed `serve` at a scratch demo store through that variable and got a refusal
asserting it was live memory, which was simply false about that directory. It
still refuses on the variable — QUICKSTART §7 instructs the reader to export it
with the live store's path in it, so honouring it would put the hole straight
back — but it now names the variable and says why the choice is made in the
command, rather than claiming whose memory is at the other end. A refusal that
overstates its case teaches the reader to discount the next one.

**A view of a store that is not there is a refusal, not a render.** Both
consoles said the right sentence and exited 0, so a script wrapping either one
sailed past a mistyped `--dir`. `runReport` carries the second half of the
answer and the entry point spends it: stderr, exit 1. And the remedy names the
dir that was actually passed — `counterparts init` offered on its own, under a
line that had just named `--dir /somewhere`, is advice that works, somewhere
else.

**`strength 1.00` is gone from the identity rows.** Every element in that band
is at 1.00 by construction, so the field said one thing fifteen times in the
README's first image — a tautology dressed as a measurement. The row says
`promoted day N` where the log recorded a crossing, and nothing where it did
not: a seeded or migrated core was never watched crossing, and an invented day
would be worse than an absent one. With `born day` and `last used day` beside
it, three numbers vary where two were constant.

**And the loop shoots `brain.html` at 390 for the first time.** The phone pass
skipped the page on the argument that a 390-wide hologram proves nothing. True
of the hologram; false of its header, which is where the page's two links out
live — and they measured 13px against a 44px minimum, unseen for as long as
nobody took the picture. A shot nobody takes is a surface nobody checks. 51
shots now, zero findings.

**Still open, and named rather than half-done:** the all-monospace type system
(the 9.5 item, unchanged in its reasoning); the mobile flow list flattening a
branching architecture into one arrow chain; edge labels dropped silently on
collision at 1024; the letterboxed canvas at 1024x768; the event modal's raw
`band.transition` title; the empty store's one sentence five times over; and
the heatmap's row labels, which are still a third list of raw dotted names —
the merged table above is where their glosses live now, and the heatmap has no
room for a sentence per row.

## 2026-09-05 — `--yes` means one thing, so `serve` takes `--default-store`

**The rule.** `--yes` means exactly one thing everywhere in this package: "skip an
interactive confirmation." It never means "use the default store." Owner ruling,
2026-09-05, after the console caught two of its own commands disagreeing about the
flag (cli NOTES, same date; LAUNCH-STATUS G31).

**Why the rename.** `serve --yes` was the last flag with the second meaning. The
fourth pass (above) made the default store opt-in by name, and the name it chose was
the console's confirmation-skipper. That reads fine on this binary alone — it is
read-only, and "yes, I mean it" is a fair gloss — and wrongly across the package,
where the same token on `migrate-cache --apply --yes` skips a typed `yes` and still
demands `--dir`. A flag that puts a whole store on a socket should say WHICH store,
so it is `--default-store`: the noun, not the assent. `serve` has no confirmation to
skip, so `--yes` did not stay behind as a no-op; it is an unknown flag. Nothing is
published, so nothing needed a deprecation.

**Where it is enforced.** `parseServe` reads `--default-store` (and `=true`);
`serveRefusal` gates on it, and both of its sentences — the env-var case and the
default case — name it as the way through. `unknownFlag` is new and bin-wide:
`parseArgv` collected every `--flag` into a map and read the ones it knew, so an
undeclared flag was silently dropped — the same silence the console closed on
2026-09-04. Two allowlists in the bin, one per subcommand; checked after help and
before the store is resolved; one line, in this binary's refusal shape (`Refused: …
Nothing was opened.`), listing what the subcommand takes. `serve()` prints it to
stderr and returns 1 before the server module is loaded; `runReport` returns it as a
refusal and the entry point spends it as stderr, exit 1. The views' half is the one
deliberate behaviour change beyond the rename: `status --dirr <path>` used to render
the default store without a word about the flag.

**Tests** (`test/dashboard-web.test.ts`): `serve --yes` refused as unknown — alone,
as `--yes=true`, and beside `--dir` — with `COUNTERPARTS_DATA_DIR` at an empty scratch
dir that stays empty; `serve --default-store` with the variable at a missing store
refused BY THAT DIR'S NAME, so the variable was read past the gate; and a spawned
`serve --default-store` against the seeded scratch store — explicit env carrying
preload's temp `HOME`, read until `ctrl-c to stop.`, then killed — the shape
preload.ts names as safe for a spawned child. The install loop's `serve` step asserts
both refusals under its `perl alarm`, in the same step, so the step count QUICKSTART
quotes did not move.


## 2026-09-26 — dreaming and the core lanes, shown

The dreaming + consolidation build (`core/dream/`, physics §5.3/§5.11) gave the
dashboard three things to show, all read-only:

- **The dream journal** (`views/dreams.ts#dreamsView`, `/api/dreams`, and the
  `dreams` part of `/api/mind`; drawn by `pages/self/sections/dreams.js` under
  the journal). Each dream: date, state (`begun` → "dreaming", `journaled` →
  "woke", `undone`), title, the journal entry rendered as markdown, and every
  change in order. A merge names the memory it made and then its originals
  through `revealHere`, so they read as they stood rather than as what they
  became; everything else goes through `reveal`. The journal is the owner's to read in
  full — it lives in the `dreams` table and is never a memory.
- **What crossed lately** (`views/dreams.ts#coreHistory`, `settling.history`,
  drawn at the top of the settling section): the newest crossings into the core
  with the lane that carried each (fast: strongly felt and came back; slow: kept
  coming back over weeks), the owner's demotions with his reason, and a dream's
  nominations — which are only that; a lane promotes.
- **The seven new durable names** (`dream.begun`, `dream.changed`,
  `dream.journaled`, `dream.undone`, `dream.ask`, `band.demoted`,
  `physics.upgrade.census`) are in `DURABLE_EVENTS` with a gloss, a narrator, a
  flow node (a dream is a kind of sleep, so `sleep`; the ask is put to a
  `session`; a demotion is the owner reaching into the `store`) and a ref kind
  (a dream's rows point at the DREAM, not at a memory, so `none`). The
  `band.promoted` narrator now names the lane when the row carries one.

Two small things the build learned. The candidates on the settling section are
now memories about me or about us, measured by the lanes (`views/mind.ts`), and a
place or a plain fact is counted apart as "not for the core" rather than "out of
reach by use". And the adapter's import scan reads a quote right after the word
`from` as a module path, so `d["from"]` in a view is written as a destructure.

The Consolidation and Dreaming LIGHTS are deliberately not here: master moved the
mechanism lights into `src/adapters/mechanism-evidence.ts` (#250), and the
builder wires those two there after the rebase.

## 2026-10-01 — Health's known bugs, fixed (no redesign)

From Fable's review of Health (2026-09-28) and the open follow-ups of #277:

- **A full wake is green, and says it is normal** (Mike's ruling on H2): the
  composition fills the room it is given, so a trim or under 3% room left
  (`FULL_SHARE`) reads "full — normal". AMBER only when being full cost
  something, and the line names it (`views/health.ts#wakeCosts`): the self page
  cut or left out (read off the published wake's own marker), handoffs a
  session start had no room for (`handoff.refused` `no-room` rows since the
  render), the page writer held back for room (its newest night's `no-room`).
  A "Last here" line dropped for room is shown too since 2026-10-01: it leaves
  a durable `handoff.lasthere.noroom` row (one per chapter per lived day), and
  the bar counts the distinct chapters since the render.
- **The archive list is one line per memory.** A chapter rebuilt from the
  journal archives its previous copy each time, so the list read 61 rows for
  23 memories. The copies of one chapter (one `episodeId`) are one item with
  `times`; any other row is its own item, even when two memories share their
  words. `listed` counts the rows the items cover, so "older, not listed"
  still counts rows.
- **"When" the last sleep ran skips checks.** `cycle.at` took the newest
  `sleep.cycle` row, which a session end on an already-slept day writes as a
  check ("nothing was due"); it reads past those now (`lanes.ts#isSleepCheck`).
- **The folded doctor lines use the same plain words as the rows.** "Old
  settings" no longer says "you may remove them" under "all fine" (the
  terminal's `doctor --all` still does), and Lookups is named and said in words.
- **The map's `?`** describes the three named rings, not the legend before them.
- **#277's follow-ups:** `dream.begun` narrates what waits for the next night
  and what aged out (a floor said as "at least"); a dream's merge or gist says how it saw an original that
  was less than whole (`detail.fidelity`). Already moot: Tonight's "N new"
  (Tonight left home in round 4) and `onMindMore` (it lives only in the
  bundle a dream is handed; no durable row carries it).
- **Counts** (329 vs 322 vs 296) were already labelled by 09-28/09-30 work:
  Health's line says it leaves out the people and project cards, and the
  memories grid says its journal chapters aren't scored.

## 2026-10-09 — Ask reads the answers 0.3.12 gives

0.3.12 gave recall a required mode (#323) and the console's `ask --json` started
printing a `FactsResult`. The Memories page's Ask kept reading the answer it was
built for: a confidence `tier` (gone with the tiers), a `from` chapter link (folded
into the answer by facts mode itself, so `/api/chapters` answered `{}`), a date
written at the front of the body (facts carries `occurredOn` / `learned`), and
`journal: false` written in by the page. So the match words, the links and most
dates vanished without an error, and "by meaning" was answered in facts mode — the
console had no other. Every test of it passed: they fed the page answers written by
hand, in the old shape.

- **Three ways to find.** The switch is "by word | facts | by meaning". By word is
  unchanged; facts and by meaning ask on Enter with `act("ask", {json, mode, page})`,
  which is `counterparts ask --json --mode meaning` for meaning — a flag the console
  did not have (`--mode`, facts by default, as the MCP tool's `mode`). A third
  position, rather than turning "by meaning" into facts or Enter-in-by-word into an
  ask, because the 09-30 switch was the owner's (M3) and adding to it reverses
  nothing; whether three is right is his to say.
- **Facts, as the answer says it.** The head counts every match (`matched`), the
  pager pages it (`page`, `pages`, ten a page), and the notes say what it was about,
  the time it named, words only, and what was left out. A row's date is when it
  happened, else when it was learned (the hover says which); under the words, only
  what the answer carries: who said it, its status, when it was learned, which
  chapter, "earlier: …" with a link to the earlier memory, corrected ones counted,
  "disagrees with" as a link. A journal answer's heading is taken off the front of
  its words, display only.
- **Meaning, as an arc.** The head names the subject and counts its chapters and
  moments; each chapter is a row titled by its day that opens its journal, with its
  line, its marks (start, latest, a turn), whose feelings side by side, and its
  moments as links; a session's moments with no chapter are a row that opens
  nothing. Then faded moments, earlier readings, what is still open, what recurs.
  `--voiced` finally decides something: the dashboard asks in my voice, so "mine"
  in a meaning answer is mine.
- **Dropped, not invented:** the match-strength word, `fold.js`, and `/api/chapters`
  with `views/search.ts#chapterLinks` — their only reader was the fold.
- **The drawing is pure and fed real answers.** `factsHead`, `factsRows`,
  `meaningHead`, `meaningRows` and `askPager` in `sections/search.js` take the
  parsed answer; `test/dashboard-ask-answers.test.ts` gets every answer it draws
  through `runAction("ask", …)` on a seeded temp store and reads each field it
  checks off the typed `FactsResult` / `MeaningResult`, so a renamed field breaks
  the build there before it can vanish from the page again.
- **An id in a memory's words is a link** (`memory-marks.js#idMark`): "(mem_…)"
  shows as "memory ↗" and opens it, "epi_…#2" as "journal chapter 2 ↗", the id on
  hover. Inside something already clickable (a moment's title) it is drawn the same
  but not linked. The memory card's own body still prints ids as written.
- **Review of #333: in meaning mode the owner's "I" becomes "you", not his name.**
  The voice rewrite turned "what has Ilya been to me" into "… to Rosalind", and
  meaning takes the card with the most memories as its subject: the owner's own
  card, usually the biggest, won, and the person asked about went under "also
  named". The answer tests ran the action with no owner name, as the server never
  does. Facts still gets his name, where words are what match.
  (2026-10-09: meaning now takes the card the question is about, and in my voice
  "you" asked about is the owner's card, so "what have I been like" finds his card
  again with no change here; see mcp NOTES of that day.)

## 2026-10-09 — the card's "Written" day is local

The memory card's "Written …" line took the UTC date of `createdAt`
(`shared/memory-modal.js#writtenOn`), so in Denver a memory written in the
evening said the next day, beside a "recorded" chip that said the right one.
It now reads `shared/dates.js#localIso`, the browser's calendar, as the Health
cycle line already did. The "written" row under the card's details still prints
its UTC minute and says "UTC", so it was left alone.

The browser's zone is the dashboard's zone for now (review of #335):
`Dashboard.open` passes no `timeZone`, so the server views (`mind.ts`,
`traits.ts`, `activity.ts`) also read the machine's zone, which is the browser's
on a local dashboard. The hooks do read the config's `timeZone`, so with one set
that differs from the machine's, `learnedOn` ("recorded") follows the config while
everything the dashboard dates itself follows the machine. If the dashboard learns
the config's zone (`cli/commands.ts#zoneBeside`), this day and the Health cycle
line should come from the server too.

How it got through: `test/time.test.ts` scans `src/` for hand-built dates, but
only `.ts` files, so the browser modules here are not scanned at all. Widening
the scan to `.js` would also catch `dates.js` and `cycle.js`, which build dates
on purpose, so it needs its own allow-list decisions; left as a follow-up.

## 2026-10-09 (later) — the dashboard reads the configured zone

Done, the same day. `Dashboard.open` takes a `timeZone`, and with none given it
reads the configuration beside a named `dir` (`config.ts#zoneBeside`, moved there
from `cli/commands.ts` so the dashboard need not import the console);
`startDashboard` reads the named configuration's first (`zoneOfConfig`). The store
then opens in that zone, so every server view that dates through `store.zone()`
follows it with no change of its own.

The browser no longer turns a moment into a day. `/api/memory` carries `writtenOn`
and `writtenClock` (`views/memory.ts#writtenWhen`; the clock is `core/time.ts#localClockZone`,
"11:47 MDT"), `/api/health`'s cycle carries `on` and `today`, `/api/fired` carries
its `zone` for the footer (which still said "(UTC)" after the reading went local).
`dates.js` lost `localIso` and `stampWords`. What the browser still reads off its
own clock: `dateWords` leaving out "this year" (wrong only in the hours a New Year
falls on one side of the zones and not the other), and the Health checklist's
"checked 14:05", the moment the browser ran doctor. Both are left as they are.
One edge left too: the page's `ask` runs the console, which dates in the zone beside the
store (`cli/commands-shared.ts#openCounterpart`), not a named configuration kept somewhere else.
On an install the configuration is beside the store, and the two agree.
Test: `test/dashboard-zone.test.ts`, on a store configured to a zone 20 hours or
more from the machine's.

## 2026-10-09 (later) — Ask names corrected versions

A facts answer now names its corrected versions (`FactItem.correctedShown`; the mcp
NOTES of this day), and `search.js#factLines` draws them under the words as it draws an
earlier one: `corrected (was wrong): “…”`, when it was learned and when corrected, and
its id as a link that opens it; `+N more corrected (was wrong)` for the rest. "N
corrected versions hidden" stays only for an answer that names none (one a non-owner
may not be told of). "Ask reads the answers 0.3.12 gives" above says "corrected ones
counted": that was the answer then. Test: `test/dashboard-ask-answers.test.ts`.

## 2026-10-12 — The wake's words, and doctor's

#456 renamed the wake's lanes ("Coming up:", "Might be relevant:") and made doctor say
"day N of use"; the dashboard still said "Arriving", "memories nearby" and "lived day
N". What a person reads now matches: the self tab's wake list and the health tab's wake
bar (`mind.ts#PART_LABEL`) use the lanes' new words; "lived day N" is "day N of use" and
"N lived days" is "N days of use" everywhere a person reads them, the console's
`counterparts mechanisms` included (its test holds the two surfaces to one judgement);
"the owner" in the feed, the event glossary and the help is "you"; "directory" is
"project". The status opening prints its last active date as "Oct 11" (`stampWords`).
Untouched: ids, JSON keys, CSS classes (`jd-lived`, `wk-*`), and the readers of stored
text — `memory-words.ts` and `search.js` still read a chapter heading's "lived day N",
and the Lookups line reads doctor's "last N lived days" (it says "days of use").
The web view's own dates stay "Sep 4th" (`dates.js#dateWords`): they were never MM-DD.

## 2026-10-20 — Consolidation and Interference read 0 on a day with work

Mike asked why the sidebar's "Mechanisms today" showed Interference 0 and Consolidation 0.
Part of it was a quiet day, but three proofs in `mechanism-evidence.ts` missed real work:
- **A dream's folds counted nowhere.** `dream.changed` keeps a fold under `fold`, not `gist`
  (`dream/index.ts#foldKey`). A `folded` proof now sums it under Consolidation and
  Interference, as `dreamMerged` does. The settles a fold writes over its parts (source
  `fold`) leave Reconsolidation's `settled`, as a dream merge's did already: one fold of five
  parts read as one fold and five contradictions settled.
- **"Rose a band" could not fire.** It read `band.transition` at site `consolidate`, which no
  code writes: every crossing is recorded by the decay pass (`sleep/decay.ts`'s header).
  The writer is right and the reader was wrong. A rise is now any move up, except the
  crossing into identity (cause `promoted`, a lived day after the `band.promoted` row that is
  already counted) and a `recurve` (the build's constants moved it).
- **"Exact duplicate merged" is rare by design, not dead.** A repeat in the same project is
  refused at the door (`DUPLICATE_CONTENT`), and that refusal leaves no durable row: the
  `counterpart.deposit.refused` event stays in the process, and no `gate.deposit` row is
  written because the battery never ran. A copy from a second project still merges at sleep
  (`cli/NOTES.md`), so the proof stays, worded "exact copy merged into the one already
  held". Counting the refusals would take a new store write, which was not added.
  The rules audit (2026-10-20, row 27) found `TAU_DUP` unreachable, and it is:
  `sessionEnd` hands `runCycle` no similarity source (`counterpart-boundary.ts`), so
  the cosine arm of `dedupVerdict` never runs. The identical-body arm does not need
  one (`contentHashCandidates` runs every cycle), and `test/mechanism-evidence.test.ts`
  proves it through `sessionEnd`: a copy from a second folder merges at the next
  cycle and counts here. So the proof stays. **Open, for the calibration pass:**
  wiring a cosine source so `TAU_DUP` can merge near-copies at sleep. Until then
  near-copies are a dream's to merge.
The leads (`views/mechanisms.ts`), the console's lines and the feed's dream sentence say
folds too.

## 2026-10-21 — nothing is withheld as confidential

- `reveal.ts` no longer withholds a confidential row (the `WITHHELD` sentence and
  `confidentialAt` are gone); `Revealed.confidential` and every row type's
  `confidential` field stay, always false, until the leftover types go. The memory
  card shows the body, the content hash, the feelings line and what carried each
  feeling; the list, search, Today, traits and the journal show their words. The
  absent-row fold stays: `shownOf`'s option is `absent` / `absentLabel` now (it was
  `confidential` / `withheld`, and folded in `!present` too).
- Narrate: `UNNAMEABLE_VERDICTS` is empty (an old `blockedBy` row's
  `confidential-withheld` is read like any verdict); `sweep.wake` says "permanent"
  lines; an old `store.export` row's `omittedConfidential` is still said, since it is
  true of that copy.
- The export action's `includeConfidential` is still passed through; the console
  ignores it and says so on stderr, which reaches the action's `err`.
- The client JS still takes `said(text, confidential)` and keeps `.withheld`; with the
  field always false they render words. They go with the leftover types.

## 2026-10-21 — the always-false confidential fields removed

- `Revealed.confidential`, `gistOfDoc().confidential` and the `confidential` field on
  every view's rows are gone; the client's `said(text)` takes one argument and the
  `.withheld` styles and branches are gone.

## 2026-10-21 — the subjects tab (wave 2 lane D)

Design §7: a page per subject, a tag cloud, and (to follow, on lane C's correction method)
a "this is wrong" button on each belief.

- **Where it lives: a new tab, `subjects`, between memories and self.** `#subjects` is the
  cloud and every subject by kind; `#subjects/<id>` one subject's page; `#subjects/me` the
  subject that is me (`Store#selfSubject`), or its absence until lane C makes it. Each thing
  is shown once: the memory card links a card, or a belief, to its page; the
  self tab links to `#subjects/me`; the page links each memory to its card. Nothing about a
  subject is repeated on another tab.
- **Read from the store, not from `schemas`.** `Schemas` reads its cards' meta once, at its
  open; the dashboard's source lives as long as the server, so `schemas.beliefs()` would miss
  every belief born after the server started. `views/subjects.ts` reads the live `schema`
  rows' meta itself (a few hundred rows; one pass per request).
- **Every live entity card has a page.** The v14 upgrade judged only people and places
  (`subject_kind`); the rest are "not sorted yet" until lane B's night sorts them, rather
  than left without a page (totality). Two cards with one name (the store has a few) are one
  word in the cloud and two chips in the list.
- **The cloud: tags with subjects emphasized**, not subjects alone (the brief's lean). A tag
  that is a subject's name or alias merges into the subject; concept edges
  (`Store#tagNeighbours`) ride on each word, lit on hover or focus, not drawn as lines. With
  no tags yet (every store until lane B's writers run), the cloud is the subjects alone,
  sized by the memories that name them (`memory_subjects`), and says so. A plain tag opens a
  small panel under the cloud (`/api/tag`): its newest memories and what it comes up with.
- **A belief line:** its words (open its card), a strength meter, "held up by N memories
  over D days" (`belief_support`, each memory once; contrary counted apart), how it was born
  (`birth_route`), confidence when set, and the memories behind it in a fold — counted
  support, then what argues against it, then a `groundedIn` source the ledger has not
  counted ("cited"). Strongest first, twelve shown.
- **One theme exists** (`tokens.css`, glow), so the pages were checked in it only, at 1400
  and 390 wide, against an empty store, an un-upgraded v13 copy of the corpus, and a v14
  copy seeded with tags, a self subject, nine beliefs and their support.

## Core's plugin bundle carries the page bundled (2026-12-04)

- **Why.** The core plugin reached 508 of the 512 files a plugin may hold, ~170 of them this
  page's. `tools/plugin-bundle/build.ts` now bundles the page's browser modules for core
  (`WEB_BUNDLE_FLAVORS`, through `bundle-js.ts` with `target: "browser"`) and joins its sheets
  (`JOINED_SHEET_FLAVORS`): 387 files. The source tree, the npm install and the full flavor
  keep every module and sheet separate; nothing here changed.
- **What the bundle has to keep true.** `shared/api.js` finds the page's base from its own
  `import.meta.url`, so every `.js` module's URL is marked and resolved as the server-side
  `.ts` ones are (the bundle refuses a module that reads `import.meta` unmarked).
  `shared/dates.js` is imported by `narrate.ts` and `views/mind.ts` too, so core carries it as
  it is besides. three.js stays a file at its path: `respond.ts#BRAIN_LIBRARY` turns the
  picture on by finding it on disk, and the brain chunk imports it from there. Chunks land
  in `shared/chunks/`, inside `static.ts`'s served folders, so the server needed no change.
- **A new page module** needs nothing: it is reached from `app.js` or it would not load in
  the source tree either. A new `<script>` in `app.html` would be a second entry the build
  does not know; `test/plugin-core-web.test.ts` fetches everything core's page loads.

## The server pegged a core with a tab open (DB3, 2026-12-09)

- **Cause, measured.** On a 13,000-memory store with a writer every 5 s, the server used 89% of a core. Every tab is
  built at boot, and every store move re-read all six (about 5 s of work). The views walk every row several times,
  at about five statements per row per pass.
- **Now.** Only the tab on screen is re-read, and the others when shown (`shell/pulse.js`, `shell/tabs.js`).
  `web/memo.ts` keeps per-row reads and view bodies for one store version (`changeMark()` + `today()`, bodies at
  most 60 s). Same setup: 6–9% of a core. A cold home is about 300 ms, at the edge of the target; a bulk row read
  in the store would be the next step.
- **The trade.** The local server now holds one version's rows in memory (13k rows, docs, physics) between
  requests. Hosted opens a source per request, so its memo lives one request.
