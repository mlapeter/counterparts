# Experiments to watch

Most changes here are **experiments, not rulings**: we try something, lightly held, watch it on a real store for a
few days, then keep, tune or revert it. This file is where each one is tracked so none is forgotten. (It began as
"Things to check after a few days", Mike's ask on 2026-10-11; renamed 2026-10-19, his ask, to say what it is.)

Each entry says what we're trying and why, what to look at and where, when, what result would change it, and how
to revert. When it's checked, write the date and what was seen, and move its row in the index to "Checked". The
reasons behind each experiment live in `docs/decisions.d/` fragments and `docs/IMPROVEMENTS.md`; this file is the
follow-through.

Read-only on the owner's store: open it with `sqlite3 "file:$HOME/.counterparts/store/counterparts.sqlite?mode=ro"`
or the CLI's read commands (`counterparts mechanisms --dir …`, `counterparts doctor --config …`,
`counterparts claims-era --dir …`). Anything heavier runs on a snapshot copy, never the live store.

**How to read by build (since 2026-10-22).** Split a number by the build that wrote the rows instead of by date.
Rows that carry JSON say it at write time: `memories.meta`, every event `payload` that is an object (`recall.decision`,
`dream.*`, `adapter.*`, …), `reflections.detail` and `dream_changes.detail` have `build` (the package version, or
`unknown`); rows written before the stamp have none (NULL). **The stamped field is authoritative**: read it wherever
a row has one. The build log in `meta` has `build.<version>.since` (the lived day that build first opened the store
for writing) and `build.<version>.settings` (tunables set from outside, `[]` on Mike's store), and `counterparts
doctor` prints the build running and the last three logged as its Builds line. Rows with no JSON column (edges,
`belief_support`, `core_events`) can only be joined to the log by lived day, and **that join is approximate**: the
old and the new build share the day one arrives (a row from that day could be either), and the log keeps one row
per version, so a downgrade to a build already logged adds no row and its days read as the newer build's. Trust the
day join only between arrival days, and only when no downgrade happened. For example, footnotes per turn by build:

```sql
SELECT json_extract(payload, '$.build') AS build, COUNT(*) AS turns,
       ROUND(AVG(json_extract(payload, '$.footnoteCount')), 2) AS footnotes_per_turn
FROM events WHERE name = 'recall.decision' GROUP BY build ORDER BY MIN(seq);
```

## Index (updated 2026-12-23)

**Open: being built, or live and waiting for a check**

| Experiment | Started | Check | Section / source |
|---|---|---|---|
| Coming up names what is ahead (hosted only): trying the next 3 dated plans within 60 days, by date and title, in a hosted briefing, to see whether a new person's later chats know a plan they mentioned once without raising it unasked | the hosted push carrying it | ship + 14 days: do chats use the plan when it fits, and leave it alone when it doesn't | [below](#coming-up-names-what-is-ahead) |
| Person cards, shown (PEOPLE-2): meta `people.cards.show`, `off` / `named` / `named-and-start` (`counterparts person-cards-show`) | not released; off by default | after the three-arm test, before any store turns it on | [below](#person-cards-shown) |
| Whole sentences where a memory is shown in part: an excerpt closes on a sentence, brings a short or sharing-limiting one beside it, and says what it leaves out; one excerpt may run past its room (700 to at most 1,100, 300 to 600, 150 to 300, 60 to 120), a memory with under 300 left is whole instead when there's room (so up to about 1,400), a request left out adds up to about 240, and 600 and 500 steps sit between 700 and 300 | built (fix/excerpt-ends-on-a-sentence) | **two weeks after install** (dated reminder set at merge): the length of recall answers, facts and meaning, against the two weeks before (expected about +8% and +11%, ceiling unchanged); how often an answer steps below 700; how often "cut mid-sentence" is said (about 4% of excerpts expected) | "Whole sentences in excerpts" below; `src/core/excerpt.ts`; `src/adapters/mcp/NOTES.md` 2026-12-22 |
| An old memory keeps its label after its replacement is forgotten or corrected: `Earlier (now [id])`, or `Earlier (its replacement [id] has faded)` (`recall/standing.ts#labelHead`); labels only | built (fix/earlier-label-after-fade) | **~2 weeks after the release carrying it** (dated reminder set at merge), on a copy: (1) live replaced memories with no label, by why (was 159 of 2,031; expect only deleted ones, fold parts and near-copies); (2) facts answers with a replaced memory printed `CURRENT` (was 24 of 262 since 12-07; expect ~0); (3) how many `has faded` labels show, and by hand whether the old memory really was out of date. **What would change it:** many that still held true (a softer wording, or none for that settle source). Revert: `labelHead` returns `headOf`'s answer | `src/core/recall/NOTES.md`, 2026-12-22 |
| "Mrs. Tamsley" is one name (PEOPLE-1 B): a title joins the name after it, and cards called only "Mrs", "Mr", "Ms", "Dr" or "Prof" are retired at night (`card-title`) when most of their memories put a name after it | built (fix/names-with-titles) | **~1 week after the release carrying it** (dated reminder set at merge), counts only: rows with `archived_reason = 'card-title'`; live cards whose name starts with a title, and their links; any live card that is a title alone, and why (a nickname, or left for another name, beliefs or folders); titled cards that are not a person (a street, a product). Revert: the PR; a retired card's row and links are still in the store, and nothing puts one back | `src/core/schemas/NOTES.md` 2026-12-22 |
| A summary's line leads with the folded memory that matched (PEOPLE-1 A): `<part> [id], in: <summary> [id]`; switch `recall.FOLD_LEAD`; the decision row's `part` names it | built (feat/people-folded-title) | **~1 week after the release carrying it** (dated reminder set at merge). **Write the install date here: ______**, since LT3-P and `lineEnough` read the same footnotes and shift from that day. From `recall.decision`: share of summary footnotes with a `part`, mean `bytes` against the week before (expected about +43 a turn), `budgetTrimmed` (should not rise: leads are cut first). From `recall.rated`, a line with a `part` counts as rated when the same session rated the summary's id, **or rated the `part` id in lane `opened`** (opened, then rated: the best outcome, filed under the part); take the higher score. Compare with summaries without a `part`, and whether `not-shown` refusals rose. **By hand:** read about 20 lines with a `part` beside their summary for a part the summary's own outcome has overtaken with no change recorded (folds were told on 11-14 to keep rulings and lessons out, because a fold says what holds now); more than one or two in 20 is a reason to narrow it. Opens of a `part` id count for the part, so `probe-oq4`'s expanded share of summaries may fall. Revert: `FOLD_LEAD: false` if they rate no better | `src/core/recall/NOTES.md` 2026-12-22 |
| The same words sent twice with no reply between keep the second turn (past 5 s); a marker is never for a prompt sent inside the latest pause | built (fix/pause-guard-same-words) | **Read 12-23** (the guard before this fix): 28 turns refused 12-21 to 12-23, all a scheduled check-in repeating the same words, none typed by a person. The fix is in 0.4.11. **Look again ~2027-01-06.** ~2 weeks after the release carrying it: `refusedPrompts` in sessions with no pause (the half-hourly pattern gone, nothing new) | "The same words again keep their turn" below; `src/adapters/claude-code/NOTES.md`, 2026-12-22 |
| A writer's checklist for a smaller model (P2): `"writer": {"tier": "small"}` (or `--writer-tier small`) appends one block to `remember`/`session_end`, `how`, the chapter fields and the settle hints on Claude Code and Codex; `standard` byte-identical | built (feat/p2-writer-tier), off unless an install declares it | after the bench bridge ports the words: one W re-ingest of LoCoMo and BEAM paired against 87.40 / 72.71, HaluMem W in full; on the first real small install, a week in: the store read by pattern | "A writer's checklist for a smaller model (P2)" below; `docs/decisions.d/feat-p2-writer-tier.md` |
| A rule or fact holds until something (FL3): `settlesWhen` without `unresolved` kept as `meta.holdsUntil`; a done version/PR lists it (`mayNoLongerHold`, close-hint matcher), a date phrase ahead is sent on as a quiet `eventDate`, free text goes to the night (`holdsOpen`, marked via `close`); switch `remember.HOLDS_UNTIL`, **off** | built (feat/fl3-holds-until), off until turned on | ~1 week after the release that turns it on: holds written, hints shown vs revised, night marks, mistaken sends | "A rule or fact holds until something (FL3)" below; `docs/decisions.d/feat-fl3-holds-until.md` |
| Deleting a memory reaches the writing that mentions it (DEL1, #983) | #983 | at the first real delete whose words are quoted in the counterpart's own page or notes: the mention is cut, and comes back if the delete is undone. None has happened yet (12-22) | #983 |
| Fuller facts excerpts: whole up to 700 characters, tail titles of 80 (LC1, #986) | #986 | reminder was 12-18, no read recorded: size of a facts answer, and opens after one, before and after | #986 |
| What a write with `updates` carries over (UR1, #962) | 0.4.8, 12-10 | re-count ~12-29. **Read 12-15: keep.** 50 writes named an open item: 35 closed it at once and 15 carried it open, 14 of those because the write said so. None was an answer left stuck | #962 |
| Near-copies settle themselves (C1): a new memory at cos ≥ 0.895 and words ≥ 0.55 to an older one (same kind, `about` and folder; neither dated, open, protected or core; ASCII only) that tells the same thing word by word (same negation, no substitution among pronouns, prepositions, quantifiers, modals, tense, kin, days or numbers, every other unshared word matched by root or word cos ≥ 0.79) is settled `changed` at the write by `detector`, source `retell`; the session can undo it. Narrower than "novelty under 0.1" on purpose: same-words retellings only | next release after 0.4.9 (feat/c1-dedupe); Mike 12-16: ship narrow, lightly held | about one week after C1 reaches hosted: (1) how many C1 settled (`retell` pairs, owner's store and a hosted sample); (2) how many near-copies it missed: low-novelty pairs (novelty under ~0.1) left unsettled side by side; (3) any wrong settles, found by hand-reading every `retell` pair. Then decide with Mike whether to move toward meaning-led gates (decision note, "For the review") | [below](#near-copies-settle-themselves-c1) |
| Re-saving after a delete (1c): an awake write's words are no longer refused as a duplicate of a memory the person held or erased; archived (but for a forgotten one, 2027-01-02) and mint-failed priors still are; write-ups and the night still treat deleted words as said | next release after 0.4.9 (feat/c1-dedupe) | ~2026-12-26: `remember.proposal.duplicate` events whose hash matches a held or erased memory since release (expect 0); did a delete-then-re-save land on hosted? Settles when one is seen to land | [below](#re-saving-after-a-delete-1c) |
| The same words as a memory the night let go, said again awake, bring that memory back (`brought-back`), where they were refused as a duplicate; write-ups, nights and observers still don't, and a reader host only for its own note | next release after 0.4.18 (fix/forgotten-said-again) | ~2 weeks after release: `memory.brought-back` events: really said again, or a model repeating a line it read? | [below](#said-again-after-it-was-forgotten) |
| Feeling levels (MW1a): feelings take a level (`"self: moved (strong) — …"`, faint/mild/strong/overwhelming) or a number, the asks name it, a write with every feeling at default hears a hint; a later recording alone sets a memory's intensity and "strongly felt"; thresholds unchanged (0.6 fast lane, 0.7 affect) | 2026-12-15 (#1008) | a week after install: share of session feelings at strength ≥ 0.6 against days 0-9's 28% (days 10-52: 2%); share of writes with a level or number; fast-lane eligibles and promotions; `levelHint` count. Over ~50% strong: writers over-claim, tighten the ask or the floor; still ~2%: the ask isn't heard | [below](#feeling-levels-mw1a) |
| Owner rulings are not habituated (HB1, `recall.HABITUATION_EXEMPT_RULINGS`, default on): a memory LT3-P's marker picks (`aboutOwnerPreference`: about him or us, said by him, not the counterpart or inferred) is never counted as habituated, however often it was rated 0; overlaps LT3-P's picks (same predicate; narrowed with it 2026-12-18, live from the release carrying that) | the release carrying the HB1 PR; Mike 12-15, board #183 item 2 option a | about a week after that release (dated reminder set at merge, for the coordinator): the held count of exempted rulings (doctor's Feedback loop line: "N owner rulings exempt", `exemptedNow`), and whether the exempted rulings that were shown add noise (their ratings, 0-1 against 2-3, against the same memories' ratings before the release) | [below](#owner-rulings-are-not-habituated-hb1) |
| FR2, `lineEnough` in the ask: both rating ask clauses (`claude-code/hooks.ts#RATE_CLAUSE`, `mcp/server-words.ts#RATE_ASK_CLAUSE`) name `lineEnough` true/false beside each score, +35 characters per ask | the release carrying it; Mike 12-18 08:35 (the 12-18 read: 12% of 0.4.9 ratings answered it) | about a week after that release (dated reminder set at merge, for the coordinator): `probe-oq4`'s `line y/n/?` columns, the share of ratings that answer it, and whether any say no. Target 30% or more answered; revert the words if it doesn't move | [below](#fr2-lineenough-in-the-ask) |
| They said (12-22): a save that puts the person's words behind something not marked theirs says so (`reconsolidation.ts#theirsBehindNote`), and the close memories and the dream's list mark theirs "they said" | the release carrying it | two weeks after it reaches a store in daily use (dated reminder at merge, for the coordinator): read 30 new pairs where the person's words sit behind something not theirs, and count fair, part lost, ruling lost; also fair updates put back. Fewer lost: keep. No change: try the two code guards (folds, corrections). Fair updates often put back: loosen the line. Revert: drop `theirsBehind` in `mcp/server.ts` and the two `THEY_SAID` marks | `src/adapters/mcp/CONTRACT.md` §6b |
| Time windows (HR2): "after D"/"since D" show up to 5 from before the window (TW1's picks kept, the rest nearest the edge by a blend with match); "as of D" lets the nearest of near-equal matches lead; a date inside an event phrase is the date; a stated time before anything remembered shows its best few after it (`time: "early"`) | the release carrying #987 | about a week after that release (dated reminder set at merge): hand-read the live "since"/"after" facts answers (did the added edge-near items bear on the question or crowd it) and any `time: "early"` rows (did an answer invent a yes from the shown matches); baseline: 10 of 300 live questions open-ended ("since" 8, "after" 2), about 2 of 9 blocks helping on #985's code (the 12-10 independent review); 0 live "as of". **Read 12-16: too early** (0 `early` rows, 2 before-blocks); re-read ~01-07 with the `edge` flag visible | [below](#time-windows-hr2) |
| LT3-P, Mike's standing preferences in full: on Mike's store, in about half the sessions (arm `lt3p-prefs`), an owner preference about him or us the turn cues into the quiet tier is shown in full with its id, once per session, at most 3 a turn; bypasses the loud floor; shadow pick logged in control; arm 12-15 to 2027-01-12 (extended from 12-29, Mike 2026-12-22) | 2026-12-01 (#887); Mike 08:11 "go with the lean", lightly held | ~2026-12-22 (a week of the arm; a first look after a few days): `probe-oq4`'s "LT3-P preferences by arm" table (picks' rating mix and unrated share by arm, opened-or-quoted, footnotes and bytes per turn, trims), a hand read of a few "new" sessions for whether replies followed the preference. **Pick narrowed 2026-12-18** (the PR narrowing `aboutOwnerPreference`; live only from the release carrying it): compare only sessions after that install against each other (install date: fill in when 0.4.10 is on Mike's store); final read after 2027-01-12 | [below](#lt3-p-mikes-standing-preferences-in-full-when-a-turn-cues-them) |
| The night's page writers (PR #824): a line still ahead whose day has come says what became of it where a memory tells, or is set down (`AHEAD_PASSED_RULE`); a host's `PAGE_ROOM_BYTES` is the room the writers are told; after an empty yesterday, day's end is about the last day lived that no night closed, at most 7 days back (`NIGHT_LOOKBACK_DAYS`) | 0.4.0, 11-26 (#824, merged 11-13) | ~2026-11-18 on the live store: "ahead" lines after the thing happened, past-tense story lines unchurned, and a night after a skipped day about the day before the gap. **Read 12-05:** ahead-line rule held; skipped-day lookback still no data (no empty days), stays open; watch page rewording 0–7 a night (room pressure?), re-read after 0.4.7. **Read 12-07:** no new ahead line; skipped-day check still no data (every day has memories), stays open; rewording 0 and 6 on the two 0.4.7 nights; the over-dropped-lines check is not defined anywhere it is named | [below](#the-nights-page-writers-pr-824) |
| The wake as its reader read it (WK3): "shown earlier" only for a telling in this session's context, else the items by title and id (up to 5); the night's own line drops sentences the page or day's end already tell, and is a clause the second morning running; overdue is its own count with its oldest date; a handoff whose lead waits on the owner with nothing since sinks, and one past a week nothing refers to isn't listed; Elsewhere lines say when and what; "Last said" quotes a whole first sentence; "under way" never over a journaled dream; the head names the session | 0.3.53, 11-09 (WK3, #792) | ~7 lived days after install (dated reminder set at merge): a week of wakes read by a fresh session against the brief's six points (`~/counterparts-notes/2026-11-09-briefs/WK3-wake-feedback.md`), and the delivered size against ~8.6 KB | [below](#the-wake-as-its-reader-read-it-wk3) |
| What waits on the owner is raised, backs off, then parks (SO1 step 4, revised): an `asked` item is no longer one of Still open's lines; one item waiting on the owner is said per attended wake ("Waiting on <owner>, ask when it fits"), the most relevant to the folder's week first, a sunk WK3 handoff included; a turn a person started that touches one raises it after the recall block, with what it needs and how long it has waited; one raise per item per lived day store-wide; then 3/7/14 lived days (at session start at least a week), then parked | 0.3.53, 11-09 (SO1 step 4, #796) | **~7 lived days after install** (dated reminder set at merge): raises per day (`open.owner.raised`) by `via` (turn vs wake), distinct items raised, the `owed` step's p50 ms on `recall.decision`, answered (revised, closed or no longer `asked` after a raise) vs unanswered, items parked by backoff (`wake.owner.raised` chains at the last step), sunk handoffs raised, and items seen in more than one session a day (should be 0); a hand-read of a week of mentions for ones plainly irrelevant to their folder; baseline: ~/counterparts-notes/2026-11-09-briefs/1105-read.md (290 live open, 99 of them `asked`, every one in its folder's Still open each wake). **Read 11-20:** 128 raises of 107 items, backoff steps as designed, none parked yet; 87 of 103 closed after a raise (45 by later answers or work, 42 in the 11-18 waiting-on-Mike sort; 11-18's "none" went by `status`, not `unresolved`); 22 asked items open; re-read ~day 74. **Read 12-07:** 0 parked; chains came 7–12 days apart, so the first parks are due lived day 78–79 (re-read then); raises tripled with the `via: lane` road (146 of 321 since day 67); `owed` step heavier on 0.4.x (p50 35.7, p90 192.6 ms) | [below](#what-waits-on-the-owner-so1-step-4) |
| Mike's first real Codex week (CX2): the Codex host — wake with the reader frame, recall, Stop capture through the cursor, the end ask in the model's own voice, SessionEnd ~1 min after `/exit`, `about: me` kept as the model's own note, the stand-down inside Claude Code | the branch, from 2026-11-09 (CX2) | ~7 days of Codex use after Mike approves the hooks: Codex sessions in `counterparts log`, their spans and asks, `meta.host = 'codex'` rows, `readerSelf` rows, the plugin probe's log | [below](#mikes-first-real-codex-week-cx2) |
| The first real Windows user's install (W1): npm on native Windows, `connect`'s hook line (`node` by name, `/` paths, a `file:` loader) in Git Bash or PowerShell, the `.cmd`/`.ps1` launchers the postinstall rewrites, `claude.cmd` read for its target, a night | 0.3.52, 11-09 (W1, #787) | **no date**: read when we hear back from the first Windows user (the Reddit commenter who asked) | [below](#the-first-real-windows-users-install-w1) |
| Access codes with their digits are credentials (REDACT2): door, lock, lockbox, gate, alarm, keypad, garage and backup codes, grouped digits, a `#`, lists of backup codes (are, commas, one a line), and the code said first; dates, year ranges, area/zip/error/promo codes kept | the release after #1054 merges (REDACT2) | **~2 weeks after the release carrying it** (dated reminder set at merge): `password` redactions from `gate.deposit` against the SX1 baseline, and a hand-read of new `[REDACTED:password]` memories near a code word for false positives (a room, a year, a count); any backup or door code still kept with its digits in a memory written after install | [below](#access-codes-with-their-digits-are-credentials-redact2) |
| A password named in a sentence is redacted (SX1): a `password` family takes the value after "password / passcode / PIN / pw … is / was / 's", or a bare value with a digit; the raw buffer crosses the same scan before it is written, local and hosted | 0.3.52, 11-09 (SX1, #788) | ~7 lived days after install (dated reminder set at merge): redactions by family, count only, from `gate.deposit`'s `secretFamilies` (`password` against the rest); any false positive reported or seen in a hand-read of `[REDACTED:password]` memories | [below](#a-password-named-in-a-sentence-is-redacted-sx1) |
| The page names what it sets down (PG1): a nightly page write names the lines it takes out (`setDown`, with a why), a sentence diff records any it didn't name as "set down, unnamed" (reworded or folded lines are kept), each set-down is a `me` memory tagged `set down`, the morning after's wake names up to 2 then "and N more", the night's writers are shown set-downs life touched since; `recall "set down"` | 0.3.53, 11-09 (PG1, #789) | **Read 12-23: keep,** with one fix: 1 unnamed removal in 40 page changes, but the set-down records hold back yesterday's summary (fix in #1160). ~7 lived days after install (dated reminder set at merge): set-downs per night, named vs unnamed (`self.page.set_down` rows), folded/reworded counts, any brought back (`self.page.brought_back`), a hand-read of the unnamed ones (folded or really gone? `tools/set-down-diff.ts` on the two page versions), and whether the wake line reads as context or as noise (Mike's call). **Read 11-20:** 38 changes over 12 writes, 0 unnamed, 0 named-but-kept; wake line waits on Mike | [below](#the-page-names-what-it-sets-down-pg1) |
| The page's stories (PS1): own-form stores' night writers are told the mix of story kinds and the selection test; day's end gives me/us memories a head start (0.05, order only); a work-only practice may be set down into a `kind: skill` memory its set-down names; on every store `remember` takes `story: true`, shown first to day's end | 0.3.53, 11-09 (PS1, #791) | ~10 nights after install (dated reminder set at merge): story kinds on the page (corrections vs the rest), nominations made and taken, craft lines moved and whether each was about the work; the owner and a fresh session read the page: does it read as someone growing? **Read 11-20:** stories section still all corrections (7/7 to 6/6); other kinds landed in Core and Us; 6 nominations (3 of 4 taken); 5 lines moved to skills, none surfaced since; Mike's read waits | [below](#the-pages-stories-ps1) |
| An answer is shown the open ask it answers (AS1): when a `remember` write is `done` (owner-said alone and `session_end` entries no longer, since the POLISH 12-17 PR), its neighbours put first ONE same-subject memory carrying an open ask (status asked/planned, `unresolved`, or an "Ask …" sentence that itself clears the word bar), not closed and not settled over, with `openAsk` (`OPEN_ASK_NOTE`, or `OPEN_ASK_DATED_NOTE` for a dated one) | the release after the AS1 PR merges | **~7 lived days after the release carrying it** (dated reminder set at merge): the share of answers that close their ask, before vs after; wrong flags in a sample. **Read 12-16: tune** (86% of 123 flags not answers, bar ≤ 20%); narrowed by the POLISH 12-17 PR, options (a)+(c); re-read ~7 lived days after the release carrying it | [below](#an-answer-is-shown-the-open-ask-it-answers-as1) |
| The look-back and the story reserve (A): with `"lookBack": true` (owner's store only, Mike turns it on), every 3rd night the reflection is offered 3 older memories not on the page (nominated, or about me or us), and day's end is held to the room less ~350 B still held for a story (Core's growth over its base takes it); off, nights as before | the release after A merges (#946) | **Read 12-23 (two weeks in): keep the held room, change the offer.** 9 lines are in the room; of 8 read, 6 warm or about identity and 2 rules. Offers: 15, 1 used; give them to the day's-end writer instead. **Look again 2027-01-06.** **~2 and ~4 weeks after Mike turns it on** (dated reminders set then): `bun tools/look-back-read.ts --dir <copy> --since <on-date> --export <dir>`, then `lineage.py` there against the 12-04 baseline; **success test:** of the lines that filled the reserve (`reserve-lines.tsv`), are most warm, relationship or identity rather than rule or correction? If not, revisit with a kind check; Mike and Étienne read the wake | [below](#the-look-back-and-the-story-reserve-a) |
| The night closes open items itself (SO1 step 1): the night's `close` phase closes an open release step ("0.3.46 ready", "0.3.47 after-publish") when a later memory in its folder says a higher patch was released; unsure ones are listed `mayBeDone` under `recall "still open"`, never asked; the wake names the closes | 0.3.52, 11-09 (SO1 step 1, #782) | **12-23: to be removed, 0 closed since 11-09.** The closing now happens when a memory is written (SO1 step 1b). No code changed yet. ~3 lived days after install (dated reminder set at merge): closes per night, how many were reopened, the Still open total before and after; a dry run on the day-47 copy said 2 closes and 4 may-be-done; baseline: ~/counterparts-notes/2026-11-09-briefs/1105-read.md (290 live open, 16.2% new flagged open, 2 night closes in 11 nights). **Read 12-07:** 0 closes over 12 nights and six same-series releases: release steps are now written with status `asked`, which the rule excludes; inert, nothing closed wrongly | [below](#the-night-closes-open-items-itself-so1-step-1) |
| A write lists the open items it may settle (SO1 step 1b): a stored `remember` or `session_end` entry that says a version or PR was done lists up to 3 open items from any folder with the same version series, the same PR (own project only) or a `settlesWhen` it reaches (`mayClose`); the model closes or leaves them | 0.3.52, 11-09 (SO1 step 1b, #783) | **Read 12-23: keep.** 24 different items listed so far, 17 then closed; usually about 9 ms, once 168 ms. Relevance of the listed items not re-read. ~7 lived days after install (dated reminder set at merge): `open.close-hint.shown` rows and distinct ids listed against `open.close-hint.closed` rows (and how many with `daysAfter` 0), p50/max ms, a hand-read of 10 listed titles for plainly irrelevant ones; baseline on the 11-07 copy: 3 of 19 irrelevant plus 2 weak, before the fix round; baseline: ~/counterparts-notes/2026-11-09-briefs/1105-read.md (290 live open, 16.2% new flagged open, 2 night closes in 11 nights) | [below](#a-write-lists-the-open-items-it-may-settle-so1-step-1b) |
| Old chapters leave ambient recall (FD1 step 5): a chapter or frozen full copy whose latest chapter is 14+ lived days old (`LAST_HERE_LIFE_DAYS`) is no ambient footnote candidate, counted `journalAged`; `recall.decision` carries `journalCandidates`, `mcp.recall` carries `elapsedMs` | 0.3.52, 11-09 (FD1 step 5, #778) | ~1 week after install (dated reminder set at merge): chapter footnote ratings by age (<7, 7–13, 14+), `journalAged` per turn, the journal's share of the cut, meaning-mode `elapsedMs`. 7–13-day chapters still under ~0.3 and the slots going to better footnotes says move N to 7 | [below](#old-chapters-leave-ambient-recall-fd1-step-5) |
| A done memory is never overdue (SO1 step 2): `status: done` dated today or earlier is refused `done` by `prospective/`, so it leaves Coming up and the overdue count; `remember`/`session_end` store such a date as `occurredOn` | 0.3.52, 11-09 (SO1 step 2, #779) | **Read 12-23 with SO1 step 3: keep.** Of 33 one-off reminders due 12-01 to 12-22, 24 were logged as told and 4 more appear beside a briefing; 2 had a past date when written; 3 had no new session in their folder that day, one of which should be said now. **Look again 12-26** for that one. ~3 lived days after install (dated reminder set at merge): the wake's overdue count, done-but-dated items in Coming up (should be 0), and whether any real reminder went missing; baseline: ~/counterparts-notes/2026-11-09-briefs/1105-read.md (290 live open, 16.2% new flagged open, 2 night closes in 11 nights) | [below](#a-done-memory-is-never-overdue-so1-step-2) |
| A newer routine work event fades the older one (FD1 step 3): the night's `interfere` phase settles an unsalient, never-used `about: work` status note `changed` (×0.5) under a newer one naming a later version in the same series, in the same folder | 0.3.52, 11-09 (FD1 step 3, #777) | ~3 lived days after install (dated reminder set at merge): interference fades per night against age prunes per night (`sleep.cycle` `interfered` vs `pruned`), and anything wrongly faded; a dry run on the day-47 copy said 67 the first night, then a few a night | [below](#a-newer-routine-work-event-fades-the-older-one-fd1-step-3) |
| Delete one memory from chat (HD1): `remember`'s `remove` holds it 24 h (hidden everywhere the deny-list is read), undo with `remove.undo`; the erase is the console's removal run by the worker (local) or hosted's ten-minute timer, as `self` | 0.3.47, 2026-11-04 (HD1) | ~2 weeks after release (dated reminder set at merge): holds placed, undone, erased; any erase that failed or ran late | [below](#due-2-weeks-after-chat-delete-hd1) |
| Hosted's backups let go of a chat-deleted memory "within about two days" (HD1): the 24 h hold, the timer's erase, then at most 18 h in Litestream's copies (since 2027-01-01; 12 h snapshots and an unstated lag before) | 0.3.47, 2026-11-04 (HD1); starts at the first hosted deploy with HD1 (hosted-live moves to the 0.3.47 merge) | **~48 h after the test erase** (dated reminder set at the deploy): on Mike's hosted account, hold and erase one throwaway memory with a unique word, then grep the R2 bucket's newest snapshot for that word. "About two days" goes on /privacy/ only once that passes | [below](#48-h-after-the-first-hosted-chat-delete-hd1-backups) |
| The first claude.ai chat of the day runs the night (HN1): its wake claims the day and says to run the night, then answer (or ask first, on `ask`) | 0.3.47, 2026-11-04 (HN1); hosted gets it when hosted-live moves to the 0.3.47 merge | ~1 week after the hosted deploy (dated reminder set at merge): nights started from a chat vs a routine, nights double-started, complaints | [below](#the-first-claudeai-chat-of-the-day-runs-the-night-hn1) |
| The wake knows yesterday's news (WF1): "Since the last night" (owner/us news since the last night, any open folder), a stale handoff steps down to one line, empty sections collapse, a dated item a newer done memory says happened settles; the wake's shape on for new stores | 0.3.46, 11-03 (#734) | **no date**: settles on a few days of real shaped wakes after release (Mike's store has had the shape on since 11-01) or the next new-user week, whichever comes first | [below](#the-wake-knows-yesterdays-news-wf1) |
| Starter memories (S1): a new store begins with 11 "told, not lived" memories (`core/told.ts`), lived first in recall, kept out of the night, the wake and the self | 0.3.46, 11-03 (#729, #733) | **no date**: settles when Mike runs his fresh-user test. A seeded new store's first week: were the seeds used, did they crowd anything out | [below](#when-mike-runs-his-fresh-user-test-starter-memories-s1) |
| Unmarked and work chapter summaries born at 0.25, not 0.4; me, us and owner keep 0.4 (F1), and the new log fields (near-miss ids, why a memory showed, wake sections at session start, kept ids, refused returns, the dream's cut) | 0.3.42, 10-30 (#696) | ~2 weeks after release (~2026-11-14): summaries in reach, what ratings say of them, the fields' bytes; ~9 lived weeks after: the first summaries let go | "Due ~2 weeks after summaries started lower" below |
| A closed folder's plain reminder is held back; a personal one is told whatever its folder | 0.3.43, 11-01 (#700) | ~2 weeks after release, or the first time one is held: did a real date go unsaid? | [below](#a-closed-folders-plain-reminder) |
| The catch-up leaves out a session whose folder is now off, observer or paused (NC1) | 0.3.42, 10-30 (#689) | ~3 nights after release (~2026-11-03): no new write-ups from such folders; `coverage` and doctor's count agree; on folders still written up (read 11-03, on 0.3.42 from 10-31 02:40 UTC: holds, not exercised live — no session in a not-on folder since 10-26, 0 new write-ups from one, coverage and doctor agree on 1 owed; on a copy with ~/counterparts set off both readers drop it. Re-read the first time a folder with recent sessions goes off) | "Due ~3 nights after the catch-up respects a folder that is off" below |
| The day-summary gate reads only what day's end could have been handed: a row written that day about another day, or born after the summary was told, no longer holds it back; a summary held back leaves one `handoff.daysummary.held` row per date and cause | 0.3.42, 10-30 (#688) | ~1 week after release: rows by `what`/`why`, how many written summaries each morning's wake showed (read 11-07: 0 held rows ever, a summary every night; 15–23 of 21–28 wakes a day carry it, the day's first wake can't since the night runs after it; holds) | "Due ~1 week after release (the day-summary gate)" below; "Checked 2026-11-07"; `docs/decisions.d/fix-day-summary-held-1030.md` |
| The night doesn't read a folder that doesn't export (`dream/slices.ts`): day's end, the dream, the reflection and the tagging, and their recall; no merge or gist from one | 0.3.42, 10-30 (#688) | ~3 nights after release: writer runs' `omitted`, whether dream and reflection counts fall, nothing refused that should have landed (read 11-03, four nights on 0.3.42/0.3.45: holds, not exercised live — `omitted` 0, no hold or fence refusal, intake 55–63 fresh, closed set only 3 archived rows; on a copy with a work folder set off it closes 509 rows, day's end 35 → 28 entries, walk ≤ 346 ms. Re-read with NC1's trigger) | "Due ~3 nights after release (the night's fence)" below; `docs/decisions.d/fix-day-summary-held-1030.md` |
| The claim comes after the mint: a memory that threw claims nothing, and a retry lands it | 0.3.45, 11-01 (#714) | ~2 weeks after release: `counterpart.deposit.mint.failed` in the log, retries that landed, any twins | [A failed mint](#a-failed-mint) |
| The per-turn worker's cost: the sidebar's file reads the words only; the reserve reads settled pairs once | 0.3.42, 10-30 (#685) | ~1 week after release: worker ms from the log (p50, p90, after-done share) (read 11-03, partial, 3.7 days: p50 4.9–7.8 s → 1.3–1.6 s, overlap minutes a day → 14–62 s, but after-done 64–66%, over the half bar — Mike's call; no worker ≥ 20 s overlaps a prompt now; finish ~11-07; read 11-07: p50 1.2–1.8 s all week, 2.4 on heavy 11-06; after-done 53–67%, still Mike's call; three long workers all the laptop asleep) | "Due ~1 week after the worker's cost" below |
| Beliefs shown (wave 2 lane E): the beliefs slot in ambient recall (`recall.BELIEFS_IN_RECALL`), tags as a priming partner source — **priming changed again** (`recall.TAGS_PRIME`), the wake's project line (`self.WAKE_PROJECT_LINE`); plus per-footnote priming flags (`primed.by`, `top`, `tag`) | 0.3.32, 10-22 | ~2026-10-29, with the cross-project bar and the re-read of the four 0.3.27 experiments (read 10-29: slot and tag priming kept); **the beliefs slot's own read: when 3+ beliefs about other people pass the 0.3 floor** (beliefs about me or us are page-only by design, so it has only ever shown one belief) | "Due ~2026-10-29 (beliefs shown, and priming changed again)" below |
| Day's end (the page writer, renamed) reads the day as told: the chapters by their summaries and the 12 strongest memories with ids, citing them (`self.DAYS_END_INPUT`); the reflection's room long view first, `dreamSaw` cut to what the dream changed and 40 older (`dream.REFLECT_ROOM_ORDER`) | 0.3.34, 10-23 | 3–4 nights after install | "Due 3–4 nights after day's end" below; `docs/decisions.d/feat-days-end-reflection-room-1023.md` |
| Cue learning (R3, store v15 `cue_edges`): the words of a turn that showed a memory, which was then used or rated, wire to it, and a learned pair reads as one more cue (`w × share × CUE_PAIR_UNITS`); switch `physics.CUE_LEARNING` | 0.3.36, 10-24 | ~7 lived days after install (read 11-01: 3,268 pairs, ~10× expected; common and acknowledgement words wired — Mike's call) | "Due ~7 lived days after cue learning" below; `docs/decisions.d/feat-cue-learning.md` |
| "Today so far here" in a session start's wake (this folder's earlier chapters today, with their summaries; `self.TODAY_SO_FAR`) and the Yesterday line led by day's end's summary behind a privacy gate (`self.YESTERDAY_FROM_SUMMARY`) | 0.3.36, 10-24 (W1, W1b); its fixes Y1, Y2 in 0.3.37 | ~5 days after install: mid-day wakes in two folders | "Due ~5 days after Today so far" below; `docs/decisions.d/feat-today-so-far.md` |
| An awake repeat counts (B1): a belief written in the moment that says what one already says is still refused `near-duplicate`, and its memory is filed as support for that belief, at most once per belief per session (unbound: once a lived day); events `schema.support.filed` with `via: awake-duplicate`; switch `schemas.AWAKE_SUPPORT_ON_DUPLICATE` | 0.3.36, 10-24 | 3–5 days after the release that carries it (read 11-01 and 11-20: never fired — 5 awake beliefs in 57 days, none a repeat; no dated re-read) | "Due 3–5 days after awake belief support" below; `docs/decisions.d/feat-awake-belief-support.md` |
| The day summary (`self.DAY_SUMMARY`): day's end leaves a few lines about the day on the night's row; the dream opens with it, the reflection sees 21 days as a line a day | 0.3.34, 10-23 | 7 nights after install | "Due 7 nights after the day summary" below; `docs/decisions.d/feat-day-summary-1023.md` |
| Emotion's weight (about ×11 slower fading at a strong feeling vs ×2.8 designed), kept to watch | 10-18 | lived day ~120 (~2027-01-19) on Mike's store, or the first new-user store at day 60–90 (read 11-01 by random-54, challenged by ROADMAP: keep EMO_Q 0.5, too early to call harmless; trip-wire below) | "Checked 2026-10-18" and "Checked 2026-11-01" below |
| K1 (the 10-29 read): context priming's train share 0 (`recall.PRIME_TRAIN_SHARE`, was 0.5): the train scores nothing, the row says `primed.train: false`; link and tag priming unchanged | 0.3.41, 10-30 (#680) | ~2 weeks after the release that carries it (~2026-11-13): footnote noise/useful by build, the link-lifted and tag-lifted groups, shown per person turn | "Due ~2 weeks after the 10-29 knobs" below; `docs/decisions.d/chore-read-1029-knobs.md` |
| K1 finding: the beliefs slot shows one belief because 4 of 6 held are about me or us (the self subject is never offered) and the fifth is under the 0.3 floor; no change | 10-29 | when 3+ beliefs about other people pass the 0.3 floor, with the beliefs slot's own read: did they show, and how were they rated? | "Due ~2 weeks after the 10-29 knobs" below; `src/core/recall/NOTES.md` |
| R3S: a stop-list for learned cue words (`associate.CUE_STOP_LIST`: path fragments, hex ids, acknowledgements): they learn nothing from now on, and pairs they learned before are ignored when read, rows untouched | 0.3.45, 11-01 (#706), not on its own as first planned: it ships with #710, #712 and #714, so its effect is read by replay | ~7 lived days after install: new pairs a week, the stop-listed share of cue deltas (`cueStopped`), footnote noise against the 11-01 read | "Due ~7 lived days after the cue stop-list" below; `docs/IMPROVEMENTS.md` |
| Each item shows where it can be acted on (SO1 step 3): another folder's work plain reminder is said in its own folder (and joined ones), not told or shown whole elsewhere; personal ones (me, us, owner) still cross; a work reminder unsaid because its folder had no session crosses once, 2 lived days past its day; an open thread marked world stays in its folder | 0.3.52, 11-09 (SO1 step 3, #780) | **Read 12-23: keep** (reminders: the counts are on the SO1 step 2 row). **Look again 12-26** for the one reminder not yet said. **~3 lived days after install** (dated reminder set at merge): items shown outside their folder per day, by class; should be ~0 apart from personal ones; baseline: ~/counterparts-notes/2026-11-09-briefs/1105-read.md (290 live open, 16.2% new flagged open, 2 night closes in 11 nights) | [below](#each-item-shows-where-it-can-be-acted-on-so1-step-3) |
| Yesterday's summary, written without the lines taken off the self page: day's end isn't handed those lines and may not cite them, the code marks a summary that repeats none, and the folder check passes over them for a marked one | built (fix/day-summary-and-chapter-footnotes) | **a week after the release carrying it** (dated reminder at merge): `handoff.daysummary.held` days by `why`, against days with a summary; aim well under 1 in 3 | [below](#yesterdays-summary-written-without-the-lines-taken-off-the-self-page) |

**Read, replaced or closed, written back 2026-12-23** (counts and verdicts only; the 12-23 reads were made on a copy of the owner's store, logs and transcripts, read-only)

| Experiment | Verdict | Section / source |
|---|---|---|
| The night's two holes (NT1): a watchdog counts time awake, and a headless session leaves the night to the next session a person starts | **12-23: keep, closed.** First real test on 12-22: the laptop slept in the middle of a night and the night finished. All 8 nights in the log were started by an ordinary session. | "Due ~1 week after the night's two holes" below; dated reminder set at merge |
| The tail after a compaction is owed (CT1): what a session says after a compaction its record came before counts as unrecorded (the earliest such compaction), so even one line after a compaction is written up at night | **12-23: keep, closed.** 4 cases since 12-16 of about 32 sessions waiting for a write-up, the "few a week" expected. Counting only the person's own words is still an open choice. | [below](#the-tail-after-a-compaction-is-owed-ct1) |
| The night's own line (NL1): the reflection may send one or two sentences past the page, on its row, shown by `recall "last night"`, read by WK2 | **12-23: keep, closed.** 32 of 32 nights left a line; none closely repeated the page by a word-overlap test; of the last 14, 1 read as a moral. | "Due a week after the night's own line" below; "Checked 2026-11-07" |
| Query-focused excerpt (QX1, variant B): a facts-mode excerpt keeps the head's first sentence and adds the window the question's rarer words reach past 300, " … " between; it moves only on a term the head lacks of at least half the heaviest weight | **12-23: keep, closed.** 14 journal answers read at random: about 10 showed a part on the subject, 4 only loosely related. What was skipped wasn't compared. | [below](#query-focused-excerpt-qx1-variant-b) |
| The transcript refresh unstuck (WK3 / W1): the spans source lists without making turns, so the worker's 3 s budget reaches the reads; `runner.transcripts` and `runner.vacuum` now in the process log, `compactionTail` on `coverage.owed` | **12-23: fixed, closed.** The backlog is 0 on every day, and the step takes 0.1–0.4 s, down from 5. | §"The transcript refresh unstuck (WK3)" |
| The cache VACUUMed nightly and the last per-prompt full reads of `memories` indexed (L1 step 2), then the cold open's schema reads put on that index (L1 cold open: schema lists on `memories_schema`, `Schemas.load` in one select, ~70 ms off a cold prompt hook): a prompt after an idle gap should lose most of the vector scan's cold cost, no output change | **12-23: keep, closed.** The clean-up ran on 6 of 8 days, about 2 s each, and recovers about 7% of the file; blocked once, then ran later that day. | [below](#the-cache-vacuum-and-the-read-indexes-l1-step-2) |
| Recall shows a late turn instead of dropping it; covering index on the word index; subjects compile only what the text may name | **12-23: keep, closed.** Typically 0.11–0.21 s since 11-29; at most about 3% late in any three days. | "Due ~1 week after recall stopped dropping late turns" below |
| Refused calls stay plumbing (TC1): a carried morning share is marked told as it is handed over (no `reflect` call asked of the session); a memory whose subject is our own refused call, a permission prompt or the session's limits keeps no date, open thread or me/us/owner mark (`meta.ownPlumbing`), and no wake line or prompt's ambient recall offers it | **12-23: keep, closed.** 1 of 448 memories written up afterwards has a title about a refused call or prompt, with no date. All 32 morning messages were delivered. | "Due a few nights after refused calls stay plumbing" below |
| Write-ups skip plumbing (WP1): the host's line after a declined permission prompt and a hook's output enter no capture; every write-up is told permission prompts, refused tool calls and the system's own notices aren't events between the two | **12-23: keep, closed.** Read with TC1: 1 of 448 written-up memories has such a title, with no date. | "Due a few nights after write-ups skip plumbing" below |
| Raw copies under the shared "mcp" and "console" ids go line by line on their own age: 3 days when nothing is owed, 14 whatever is | **12-23: keep, closed.** 0 copies past the 15-day mark; the daily clean-up had no failures. | "Due ~1 week after the shared bucket went line by line" below |
| Growth exits (FD1 step 2): per-turn event rows (`recall.decision`, `recall.credit`, `recall.rated`) keep 30 lived days, each day rolled into one latched `events.rolled` row first; doctor's Growth lines (memories, event log, cue pairs, dream queue; new and swept edges on Association) | **12-23: keep, closed.** Exactly 30 lived days are kept, and every earlier day has its roll-up. | [below](#growth-exits-fd1-step-2) |
| K1: the night's kinds ask covers 30 cards (`schemas.TAGS_KINDS_PER_NIGHT`, was 10) | **12-23: keep, closed.** 11 of 979 topic cards and 0 of 50 people cards are unlabelled (144 of 207 cards in October). Place and fact cards are nearly all unlabelled (70 of 72); not checked whether that is intended. | "Due ~2 weeks after the 10-29 knobs" below |
| Wake polish (#517) + the ~/random session's 10-19 notes (one session named four times, a today-dated item under Still open in another folder's wake, three tags at the top) | **12-23: replaced** by the current briefing (WK3, its own open row). | "Due ~2026-10-20" below |
| The wake's shape (WK2): one composer behind `self.WAKE_SHAPE`, off | **12-23: replaced** by the current briefing (WK3, its own open row). | [below](#the-wakes-shape-wk2) |
| The wake's room (WK1): "Might be relevant" off, no bare ids, one "where this folder stands" block led by the newest handoff, up to 5 lines | **12-23: replaced** by the current briefing (WK3, its own open row). | [below](#the-wakes-room-wk1) |
| K1: the wake's project line writes `self.project.line`, one row per wake in a project's folder (shown, why not, bytes, ids) | **12-23: closed, never exercised.** The line never appears, because no folders are joined as a project. Removing it or leaving it dormant isn't decided. | "Due ~2 weeks after the 10-29 knobs" below |
| FI1: a fold or merge keeps the ids its sources named (a last `Names:` line, at most 4 named in all); see-also doesn't bring a memory the folder setting has closed | **12-23: closed, no longer matters.** Only 2 of 242 summaries ever kept an id, and see-also, which read them, was turned off in 0.4.9. | "Due ~2026-11-06: folds keep named ids" below; `docs/decisions.d/feat-fi1-folds-keep-named-ids.md` |
| Time windows (TW1): "as of"/"as at" a date takes in every day up to it; a past window shows up to 3 earlier matches under "outside the window, from before it"; open-start windows never fold up to a later version | **12-10: keep the before-block, lightly.** Of 12 blocks, 1 was decisive, 5 helped and 6 were noise; no answer took one as inside the window. No live "as of" question yet: re-read at the first. | [below](#time-windows-tw1) |
| Time windows (P1): a generic noun is no event anchor, a bare clock is today's widened when empty, ranges and lists keep both ends, "how long after/between" reads its time as a landmark, and a guessed window (an event anchor, a bare clock) with at most 1 match and 10+ outside filters nothing (`time: thin` on the `mcp.recall` row) | **12-16: keep.** `time: "thin"` on 0 of 29 windowed recalls; the date-list gap it found was fixed. The thin half re-reads only if a thin row appears. | [below](#time-windows-p1) |
| The night writers' item shapes back (S1): `self_page.setDown`/`claims`, `reflect.page` and the night fields no prompt names the keys of publish each entry's shape again; every night list is counted (`night.lists`) and one the door can't read is said back | **12-10: keep, settled.** Accepted equals received for `setDown` and `claims` on every writer and reflection row. | [below](#the-night-writers-item-shapes-s1) |
| The tool text trim (#822): the memory tools' definitions cut from 90.7K to 26.8K characters on Claude Code; the risk named in the eval was a lower `us` share and fewer memories a session | **12-09: keep.** Memories per session did not fall, and no lasting drop in `us` share; watch one folder's share at any later read. | [below](#the-tool-text-trim-822) |
| Noticing at a Stop (noticing v1, PR #864): after letters, pages or documents read, or a letter or post sent, with no `remember` after them, an attended Stop adds one counts-only line pointing at `remember` | **12-07: holds.** Nudged 46, taken 33 (72%) over the week; under the noise bar in coding work. | [below](#noticing-at-a-stop-noticing-v1) |
| Only what someone owes is overdue (OW1, #848): a past dated item counts as overdue only when it is planned or asked, open with a settles-when, a plain reminder, or a repeat; any other reads "Was <date> · …", since WK1 (#921) after the later dates and one line at most, the rest counted "N passed"; the wake, `coming up` and `still open` agree | **12-07: holds.** 4 "Was" items, none clearly a missed follow-up, 1 borderline; one finished item saved as planned read overdue (a write-time miss). | [below](#due-1-week-after-only-what-someone-owes-is-overdue-ow1) |
| Per-prompt reads through existing indexes, the embedder check remembered, `catchUp` skipped while nothing changed (L1 step 1): the prompt hook should be ~75 ms faster warm and ~60 ms on a cold store read, no output change | **12-07: read.** The hook is about 2x faster, but the drop came before L1, which moved hook p50/p90 by about 0, so L1 can't be credited with it. | [below](#per-prompt-reads-and-the-embedder-check-l1-step-1) |
| Recall's steps are timed (LT2 part 1): `recall.decision` carries `steps`, ms per step of the pass; doctor's `Recall steps` line gives the week's p50 per step | **11-18, 12-07: keep the timing.** It briefed the fixes (#853): `beliefs` met its target; `primePlan` and the all-turn p50 missed, the latter on `semantic`, which cleared during 0.4.2. | [below](#recalls-steps-are-timed-lt2-part-1) |
| The page in its own form (PF1): one store's nightly writers keep the page's sections and form instead of `HOW_I_WORK_RULE`, behind meta `self.page_form` | **11-09: kept** (Mike). The form held 8 nights; about 5 dropped lines were accepted 11-07 and made visible by PG1. | [below](#due-2026-11-08-the-page-in-its-own-form-pf1-roadmap-2026-11-01-an-experiment--meta-selfpage_form) |
| The dream's fresh intake: the fresh list may cost 16,000 characters (`dream.FRESH_LIST_CHARS`, was 12,000), 4 neighbours a new memory (`dream.NEIGHBOURS`, was 6); 44 → ~64 new memories a night on the 10-22 compare | **11-02: kept; intake closed.** Fresh 55–63 a night and dreams not thinner. The queue's growth was left as Mike's call. | "Due ~2026-10-29 (the dream's fresh intake)" below; `docs/decisions.d/feat-dream-intake-1023.md` |
| Use credit refuses the memory's writing session on its birth day (`own-write`), not everyone: another session's use credits a newborn memory once that day; unknown/unbound writers keep the birth-day rule (switch `physics.OWN_WRITE_GATE`) | **11-01: kept.** 239 birth-day credits from other sessions, none promoted. | "Due ~7 nights after own-write" below; `docs/decisions.d/fix-own-write-not-birth-day.md` |
| Consolidation every lived day (`sleep` `CADENCE.consolidate` 1, was 3): the core is decided at every night's sleep, still at most 3 a night (`CORE_MAX_PER_SLEEP`); read with 0.3.35's R2 (own-write), since both feed the core | **11-01: kept.** Ran every lived day, 1 promotion in 8 nights. | "Due ~7 nights after daily consolidation" below; `docs/decisions.d/feat-daily-consolidation.md` |
| An unsettled pair competes (E3): when a turn reaches both members, the older counts at `1 − k·sim·fresh` (k 0.6, cosine over 0.8, 7 lived days) for the loud tier and the order, never admission; the label stays; switch `recall.UNSETTLED_COMPETES` | **11-01: kept.** Fired on 1 of 2,317 turns, no cost side. | "Due ~7 lived days after unsettled competition" below; `docs/decisions.d/feat-unsettled-competes.md` |
| The core door is one support arc (E2, `physics.CORE_DOOR_SUPPORT`), **in shadow** (Mike's yes 10-24 20:59): the two lanes still decide; beside them the support door (real uses, its slot's re-encodings, reflection citations echoed by a later use, at `CORE_SUPPORT_LINE` 0.1005 over its lived days; glimpses count nothing) records `promotion.shadow` rows (`wouldPromote` / `wouldHold`) and a `promotion.shadow.sleep` row a night | **11-01: closed** (Mike). Shadow retired, switch off, code left inert. | "Due a week after the support door's shadow" below; `docs/decisions.d/feat-core-door-support.md` |
| Ambient recall's meaning reads THIS turn (S1): every ambient turn embeds its own prompt and ranks it in line, fresh lag row or not, on the `inline` calibration; past the in-line count guard the worker's fresh lag row is used, recorded `lagged`; switch `recall.SEMANTIC_THIS_TURN` | **11-01: stays on, closed** (Mike). The trigger was met, but the change couldn't be laid to this switch. | "Due ~1 week after this-turn meaning" below; `docs/decisions.d/feat-this-turn-meaning.md` |
| What stopped a memory, counted (N1, observation only): `recall.decision` carries `habituationCut`, `nearMiss {margin 0.1, count}`, `capped`, `budgetTrimmed`, `inhibited` beside the echo/project skips; `adapter.recall` the same flat (the near miss as `nearMissCount`), with `turn` and `startedBy` (`person`/`host`/`unattended`); switch `recall.STOP_COUNTS` | **11-01: kept on.** Near miss 0.92 and cross-project lift 0.56 per person turn. | "Due a week after the stop counts" below; `src/core/recall/NOTES.md` "N1" |

**Read or overtaken, written back 2026-12-22** (counts and verdicts only; the reads were made on copies of the owner's store)

| Experiment | Verdict | Section / source |
|---|---|---|
| Reading memories keep their surprises (wording only): `remember`, `session_end`, the noticing line and the manual say to keep, past a reading's main point, what surprised or would matter to the person as its own memory, a paraphrase labelled as one, and a striking unverified claim marked unverified | **12-09: keep.** 34 of 37 notable readings kept in full in one folder, 5 of 10 in the other; no noise. Side claims from a single source still drop out sometimes | [below](#reading-memories-keep-their-surprises-wording-experiment) |
| Habituation's window is 14 lived days, not 7 (H14, `recall.HABITUATION_WINDOW_DAYS`) | **11-28: keep 14; mixed.** The extra memories it holds rate as noise (56%, 10% useful), but 49 of 442 were later wanted. Its open question, whether the owner's rulings should be exempt, was answered by #1007 (HB1's row) | "Due ~14 lived days after the longer habituation window" below |
| Head wins (#526): the newer memory stands in with the earlier one's bar (or its own); the earlier one is held back whenever a head stands in | **12-22: keep.** 46 times in 9,226 turns (0.5 per 100, against 3.7 before) a replaced memory showed without its newer one. By a stricter replay, 30 were labelled, the newer one just under the bar (a known, accepted gap), and 23 had no label at all: fixed in #1091 | `docs/decisions.d/fix-head-wins-gap-1019.md` |
| Association: no links written when a memory is stored (`WRITE_LINK_MAX` 0, was 4); contiguity kept, old ones fade | **10-29, 11-05: keep 0.** Not starving: 4,066 links laid in the 10-22..28 week, 8,050 in 11-02..08 | `docs/decisions.d/chore-write-links-slot-flag-1019.md` |
| Slot detector flags only: no provisional fade (`SLOT_FADE` 1, was 0.8); the fade comes with the dream's or the writer's confirmation | **12-15: keep.** All 41 proposals since day 29 carry `faded: false`. The dream-confirm half wasn't read | `docs/decisions.d/chore-write-links-slot-flag-1019.md` |
| The reflection closes open threads that are plainly done (`closeNow`, a why each, said in the share; `reopen` undoes), and still asks about the unsure ones | **12-15: closed.** Over 51 reflections since day 30: 4 closed by itself, 12 asked. Inert in practice; SO1 steps 1–4 took over the job | `docs/decisions.d/feat-reflection-closes-done-threads-1020.md` |
| Personal news flows across folders: the reflection is offered 24 unmarked memories a night (was 5), the personal-looking first, and marks the personal ones owner or us; the `about` field says what a mark does | **12-15: keep.** 636 offered and 409 marked since day 30; no owner reversal. Reach into other folders can't be read from rows | "Due ~2026-10-24 (personal news across folders)" below; `docs/decisions.d/feat-unmarked-personal-marks-1020.md` |
| The nightly writers held to the page's 4,600-byte room: the night's first page past it is sent back to be cut; a second try is kept; one never sent again is kept at the run's end. A page past the room with a short version shows it in the wake | **12-15: keep.** 26 past-room holds on days 31–83, 4–226 bytes over, each fixed by the retry; largest page 4,602 bytes since day 60 | "Due ~2026-10-23 (the nightly writers held…)" below; `docs/decisions.d/feat-page-held-to-room-1020.md` |
| Meaning computed in line whenever no fresh cue is ready (#521) | **12-15: overtaken** by `SEMANTIC_THIS_TURN`: meaning is read every turn | `docs/decisions.d/fix-first-prompt-meaning-1019.md` |
| Wake without repeats (fix/wake-dedupe-1020): each episode once, no bare ids in Yesterday, ONE tag at the top, about-me line says its folder first, a plain reminder due tomorrow counted at a session start, every Coming up item with its own id, one snapshot a day | **12-15: overtaken** by the reshaped wake (WK2); WK3's read covers repeats | "Due ~2 mornings after install (the wake without repeats)" below; `docs/decisions.d/fix-wake-dedupe-1020.md` |
| The elsewhere lines name what was written: "Today, elsewhere" and "Since you started" carry up to two memory titles a folder (work in progress first), gated like the chapters, and "Here, also open:" the other live sessions in this folder with theirs, within the same 300 bytes | **12-15: overtaken** by the reshaped wake: 276 of 276 lines carry a what and an age (11-28) | "Due ~2026-10-23 (the elsewhere lines' titles)" below; `docs/decisions.d/feat-elsewhere-titles-1020.md` |
| A weekly reminder done for this week (`status: "done"` at its id closes this occurrence only; F6b: drewOn credits a memory this session replaced) | **12-15: keep.** Quiet on its four done weeks, back each following week; fade unchanged | "Due ~2026-10-27" below; `docs/decisions.d/feat-reminder-done-this-week.md` |
| Facts title tail (the next 20 matches as title · id · date lines after the 10 bodies; credits nothing) + soft time words ("lately" ranks recent first, doesn't filter); from the benchmark loss read | **12-15: keep.** 481 answers carried a tail; 140 (29%) were followed by an open of a tail id no body had shown. The soft-time-words half wasn't read | "Due ~2026-10-27 (the facts title tail …)" below; `docs/decisions.d/feat-facts-title-tail-1020.md` |
| Core questions that waited a week: the reflection is offered up to 3 core memories waiting 7+ lived days on keep-or-retire (with their unsettled pair) and decides where it can, said in the share with the way back; the wake leads with one, both labels shown | **12-15: closed, never exercised.** 0 offered on 51 reflections and nothing waiting. Reopen if one waits 7+ lived days | "Due ~2026-10-27 (core questions)" below; `docs/decisions.d/feat-core-questions-waited-1020.md` |
| Another project's work faces a slightly higher bar in ambient recall (`CROSS_PROJECT_BAR_LIFT` 1.25; the hard filter `RECALL_BY_PROJECT` built, off) | **10-29, 11-05: keep 1.25.** Crossing footnotes 0.58 → 0.68 → 0.89 a turn against home 0.91 → 1.03; no complaint of missing context | "Due ~2026-10-29 (a higher bar for another project's work)" below |
| Open threads mean someone owes an answer: the narrower `unresolved` text and Stop ask, the Stop ask naming the session's own open items (`STOP_OPEN_MAX` 5), and an untouched ownerless open item no longer carried after `OPEN_CARRY_DAYS` (21; 14 once P2 #674 ships, and a one-off date past its grace no longer exempt — read a check after that release against 14) lived days — out of Still open, its count and `staleOpen`; the share says the count once | **10-29, 11-05: overtaken.** 290 live open, 16.2% of births flagged open, almost none closed: the baseline SO1 steps 1–4 were built on | "Due ~2026-10-29 (open threads mean someone owes an answer)" below; `docs/decisions.d/feat-open-threads-carry-1022.md` |
| The page split by section (`self.PAGE_SPLIT`, N1 part 2): the page writer in its own child first, amending every section but `## Core`; the reflection writes `## Core` alone; kept sentences keep their cites | **10-30: keep** | "Due 3–4 nights after the page split" below |
| The reflection's core candidates capped at 30 a night, 10 of them rotated through the rest, the rest counted in one line (`REFLECT_TUNABLES.CANDIDATES`, switch `dream.REFLECT_CANDIDATES_CAP`); the per-lane shown counts kept on the reflection's row (`detail.lanes`), which with `chaptersAs` now survive the finish | **10-30: keep; can't tell** whether the cap itself matters | "Due 3–4 nights after the candidates' cap" below; `docs/decisions.d/feat-reflect-candidates-cap-1024.md` |
| The unmarked offer on the record (D1, a fix): every reflection row says what it was offered to mark (`detail.unmarked`, an empty list too) and which it marked (`detail.unmarkedMarked`, `counts.unmarkedOffered`/`unmarkedMarked`); the offer keeps its lines when the fixed parts fill the room (with `dream.REFLECT_ROOM_ORDER`) | **10-30: keep** | "Due 3 nights after the unmarked offer's record" below |
| Wake polish 10-25 (random-5b's wake): a "Last night:" line (`self.NIGHT_LINE`), "Still open"'s tail one calm count with no ids, "quiet since HH:MM" for a session idle two hours (`ELSEWHERE_QUIET_MS`), a handoff's staleness in two clauses | **10-30: keep.** "quiet since HH:MM" never rendered (0 of 63 wakes), so it is still owed a look when a session sits idle over two hours | "Due ~3 mornings after the wake polish of 10-25" below |
| A `still open` recall handle that lists what "Still open" carries (and the facts questions asking for that list), named in the wake's tail (O1); before the day's run the night line names the latest finished night, dated (L1) | **10-30: keep** | "Due ~3 mornings after the still open handle and the dated night" below |
| What a night costs (`usage` on `dream.night`, per child and total), to read the Haiku tag child's real tokens | **12-15: keep.** The tag child reads 61–70k tokens a night on days 52–66 and 50–57k on days 67–85, about $0.01: under the 60–80k bar | "Due ~2026-10-27 (what the tag child costs)" below; `docs/decisions.d/feat-night-usage-debug-1023.md` |
| Mood-matched recall re-test, once drewOn gives a signal | **12-15: nothing to read.** Mood weights are 0, and `moodMatched` is 0 on all 7,858 decision rows of days 55–85 | "Once drewOn gives a signal" below |
| Forgetting: archiving resumes after 0.3.24 restarted the 14-lived-day wait | **12-15: resumed.** Pruned per lived week 95, 229, 393, 579, 687 (days 49–83) | "Ongoing" below |
| S2: short sessions written up (an ended session with no record of its own is owed from one piece; owed write-ups count as new for the night; "Last here" names a later chapterless session) | **10-30: keep.** The owed-as-new half was never exercised | "Due ~3 nights after S2" below; `docs/decisions.d/feat-short-sessions-written-up.md` |
| P2: open items untouched 14 lived days are parked (the 10-22 carry rule at 14, was 21): out of Still open and its count, `· N parked` on its count line, listed last and marked by `recall "still open"`; never a date still to come (ahead, in its grace week, repeating), `asked` or `settlesWhen` item; doctor's Open items line | **11-05: overtaken** by SO1 step 4's parking | `docs/decisions.d/feat-p2-park-old-threads.md` |
| Folder attribution (FS1): a dream files a work merge or gist under its sources' majority folder (a tie: the newest source's), a personal one under their shared folder or none; another folder's dated work is counted "in other folders", not "Due today"; folders are named by their name, by path only when two share one | **12-15: keep.** All 36 work folds filed under their sources' majority folder (3 ties not checked), all 36 personal ones by the rule. The Coming up and folder-name halves weren't read | [below](#folder-attribution-fs1) |
| Recall's gate rows get a live sweep: the sleep cycle's versions phase calls `pruneGateSessions`, rows unused for `retentionDays` (90 lived days) go (#728) | **12-22: works.** First real deletions on schedule: 0, 1 and 69 rows on nights 90, 91 and 92 | [below](#recalls-gate-rows-get-a-live-sweep-728-852); `docs/decisions.d/fix-prune-gate-sessions.md` (now in `docs/IMPROVEMENTS.md`); `src/core/recall/NOTES.md` §6 |
| PP1: a memory whose text names another's id brings it along (`See also:`, one per shown memory, two a turn); used, it gets the turn's cue credit (the ping/pong fix) | **Overtaken:** turned off in 0.4.9 after missing its bar four times | "Due ~3 lived days after see-also from named ids" below; `docs/decisions.d/feat-see-also-named-ids.md` |
| The craft rule at the cut (D-CRAFT): day's end's past-room refusal on an own-form store carries `beforeYouCut`, the craft rule word for word | **Dropped 12-19** (#1050) | [below](#the-craft-rule-at-the-cut-d-craft) |

**Two follow-ups from the 10-19 overdue checks** (`~/counterparts-notes/2026-10-19-overdue-checks.md`)

| Change | Why | When |
|---|---|---|
| Head wins: hold back a settled-over memory whenever its head was brought in for it (gate.ts ~L452) | 36 footnotes since 10-12 showed an earlier memory while its head didn't (21 ids) | done: #526 |
| Slot detector: a proposal flags only, no provisional fade until the dream confirms | 4 of 7 right by hand-read, under the ~3-in-4 bar; the dream said "not the same" on 3 of 4; raising SLOT_COSINE doesn't separate them | done: #528 (`SLOT_FADE` 1), in 0.3.27 |

**Checked** (kept below for the record): **12-15 the footnote header, OQ4 step 2: kept, its arm removed 12-22** ([below](#the-footnote-header-oq4-step-2)); **12-21 LT3-D, hold back what keeps not helping: ended, removed 12-22** ([below](#lt3-d-hold-back-what-keeps-not-helping)); **10-22 the four 0.3.27 reads** (feedback loop builders 1 and 2, stemming, context priming: nothing reverted; two asks for Mike; all re-read ~10-29 with the cross-project bar, see "Checked 2026-10-22" below and `~/counterparts-notes/2026-10-22-0327-read.md`); 10-12 first new-curve pass; 10-14 check-in; 10-18 wake trims, exit at 7
vs 14 days, Group 4 association; **10-19 the five overdue ones**: catch-up cost (1.75x the estimate, caps fine),
reflection/dream child context (peak 127.5k of ~150k, creeping up from 114k: watch), verbatim trial (keep; barely
exercised), Group 2/2b (fine, except head wins and the slot detector above), ongoing (head wins as above; the era's
effect on archives folds into the late-October forgetting check). Details: `~/counterparts-notes/2026-10-19-overdue-checks.md`.

## The transcript refresh unstuck (WK3)

What: since 0.4.8 the worker's transcript lap was ~5.2 s on every run and indexed nothing: the spans source made
every span a turn (secrets pass included, ~4.8 s on the author's store) inside the 3 s budget, so the deadline passed
before the first read (`read 0`, `pending 164`, an index of 0 turns). The listing now does no text work; turns are made
when the index reads a session. On a copy of the store: the lap ran at the budget (~3 s) for ~7 runs while the backlog
drained, then 45–150 ms; a whole run ~2.1 s against 7–9 s.

Read (read-only, the process log, `sessions/log/<date>.log`):
- `runner.transcripts` rows (new in this release): `pending` reaches 0 within the first ~10 worker runs after install
  and stays near 0; `read`/`added` small per run after that; `busy` rare.
- `runner.steps`: the `transcripts` lap's daily median falls from ~5.2 s to well under 1 s; worker p50 back near or
  below 0.4.7's ~4 s.
- **The one-time drain's memory:** on the copy, RSS peaked at 650–800 MB during runs 4–6 of the drain against 320–380
  MB otherwise. Check `rssMb` on the first runs after install, then that it settles.
- `runner.vacuum` rows (L1 step 2's read, now possible): `reason`, `before`/`after`, `ms`.

Changes it: `pending` not reaching 0 (look at which source: Claude Code's files are read in slices), or the lap median
still over ~1 s with `pending` 0 (then throttle the ingest only, removals every pass). Revert: none needed; the old
listing is in git (`spans-source.ts`), but it starves the index.

**2026-12-23: fixed, closed.** The backlog is 0 on every day, and the step takes 0.1–0.4 s, down from 5.

## The night writers' item shapes (S1)

2026-11-30, PR #879. Trim PR 2 (#822, first released in 0.4.0) published the night writers' list and object
fields bare: `self_page.setDown` and `claims` as `{ type: "array" }`, `reflect.page` (which carries `claims` and
`setDown`) as `{ type: "object" }`, and the reflection's other lists and the tagging child's answers likewise. On
Mike's store `setDown` reached the engine (`self.page.set_down.sentNamed` > 0) on 13 of 13 page writes at 0.3.54
and 1 of 6 at 0.4.0; the writer's `claimsCited` went from 2, 1, 1, 3, 3, 1 to 0, 0, 0; night 67's writer said it moved
three practices to skills and no skill memory was made. The fix gives the item shapes back (names, types,
required; no words) where no prompt the field's writer reads names the entry keys: `self_page.setDown`, `claims`,
`reflect.page`, `share`, `beliefs`, `about`, `core` and `closeNow` (`tools.ts#NIGHT_FIELDS_SHAPED`;
`night-item-shapes.test.ts` holds the line against the prompts a real night builds). Every night call (day's end's page
write, each reflection finish, the tagging answer) records a `night.lists` event: per field, entries `received`
and `accepted`, 0 for a field not sent. A field that is not a
list or object, or an entry that is not an object, is said back in `notRead`. The cause is established by
mechanism and counts, not yet by a model run: night runs keep no transcript, and the `readOutput` proof is
owed. It does not explain N2 (beliefs about other people never forming).

**Check, about a week of nights after the release carrying it.** Split by `build` on the event payloads.
- `night.lists`: per tool and field, `received` against `accepted` on every night. `self_page` `setDown` and
  `claims` received on most writer rows (not absent), and accepted equal to received; the same for reflect's
  `page.setDown` and `page.claims`. A field received but mostly not accepted names its own problem.
- `self.page.set_down`: `sentNamed` > 0 on N of N rows where the page lost or changed a line (`unnamed` and
  `unsure` near 0; `writerClaims` non-empty when the writer reworded or folded).
- `self.page.revised` by `writer`: `claimsCited` non-zero on most writes.
- When a writer's `reason` says it moved a practice to a skill: a `kind: skill` memory born that night, named on
  its set-down (`recall "set down"`).

```sql
SELECT day, json_extract(payload, '$.tool') AS tool, json_extract(payload, '$.phase') AS phase,
       json_extract(payload, '$.received') AS received, json_extract(payload, '$.accepted') AS accepted
FROM events WHERE name = 'night.lists' ORDER BY seq;
```

**What would change it.** If `setDown` stays absent from `night.lists` with the shapes back, the cause is
elsewhere (the writer block's growth in 0.4.0, or the model): run one night child with `readOutput` on a store
copy and read its `self_page` arguments. Settles when read.

**How to revert:** in `src/adapters/mcp/tools.ts`, take fields out of `NIGHT_FIELDS_SHAPED` (the guard test then
asks for their keys in the prompts). Not advised: the reason would be bytes (about 2.3 KB on every host's list).

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): holds; the skill move is untested.** Source: the owner's
private notes, `2026-12-07-check-after-reads-B.md` §4. `night.lists`: 27 rows, days 71–77, seven nights (0.4.2 day 71,
0.4.3 day 72, 0.4.4 days 73–75, 0.4.7 days 76–77). The `self_page` writer, 9 rows: `setDown` received = accepted on
9 of 9 (1 to 6 each), `claims` received = accepted on 9 of 9 (1 to 4). Reflect `page.setDown` and `page.claims`:
received = accepted on every finish row. Oddities, as read: reflect `page` received 1, accepted 0 on the first finish
of days 71, 75 and 77, matching the reflection's `self.page.refused` past-room rows those days (4, 32 and 39 B over),
so the room gate, not the shape; reflect `share` received 0, accepted 1 on the second finish rows of the same days (not
traced; it looks like the first finish's share carried forward); day 76 `feelings` received 2, accepted 1, `notRead`
empty; `beliefs: 1` received but never a key on the accepted side, only `beliefs.filings` and `beliefs.adopt`.
`self.page.set_down`: `sentNamed` > 0 on 13 of 13 rows from day 71 (0.4.0's day-70 row: 0), `unnamed` and `unsure` 0
throughout. The writer's `claimsCited`: 0, 0, 0 on 0.4.0 (days 67–69), then 2, 0, 1, 3, 1, 1, 4 from day 71, non-zero
on 6 of 7. Skill move: not exercised; no writer or reflection reason since day 71 mentions a skill. The reader's
reading: holds; `setDown` reaches the engine on 13 of 13 page writes against 1 of 6 on 0.4.0, so the `readOutput` run
under "What would change it" isn't needed.

**Re-read 2026-12-10 (9 nights since 0.4.2): keep, settled.** Accepted equals received for `setDown` and `claims` on
every writer and reflection row. All 16 set-downs were named. `claimsCited` was non-zero on 8 of 9 nights, and a
practice moved into a skill on 12-10. The reflection's page goes past its room about half the nights, each fixed by the retry.

## The footnote header, OQ4 step 2

2026-11-30, Mike's go, a two-week measured experiment. The footnote header (`recall/render.ts#FRAMING.footnoteHeader`)
moves from step 1, "Quietly available (ignorable; expand an id with recall before citing one):", to step 2, "Quietly
available (may be relevant; expand an id with recall before citing one):". Why: the quiet tier carries nearly all
the useful ambient recall, so "ignorable" is untrue of it; the expand-before-citing clause stays whole. The reasons
are in the comment above the constants and in recall NOTES under the same date.

**Baseline** (`counterparts probe-oq4` on Mike's store at 0.4.0): 3.0% of footnotes expanded in the same session;
boundary hit rate footnotes 1.9%, loud 4.1%.

**Read by arm (session arms, `recall/arms.ts`, 2026-11-30).** On a store with `"sessionArms": true` in its host
configuration, arm `oq4-header` splits sessions by hash: old = step 1's header, new = step 2's, until 2026-12-14.
Each `recall.decision` row carries `arms: {"oq4-header": "old" | "new"}`, so the two headers run side by side, in the
same weeks, on the same work.

**Check, ~2026-12-14**, once the release carrying the arms has run a week or more.
- `counterparts probe-oq4`, the "by arm — oq4-header" table under the ratings: per arm, footnotes delivered, the
  same-session expand %, the footnote hit rate, the 0/1/2/3 rating mix and n. New against old, not against a date.
  The 3.0% / 1.9% baseline (loud 4.1%) is the sanity check that the old arm still looks like step 1 did.
- Read a few sessions where a footnote shaped a reply: was the id expanded before it was cited?
- **If the arms were off for a period** (the store not opted in yet, or a stretch on a build without them), read
  `probe-oq4`'s by-date table for that period split by model and by folder, or call that part of the read rough:
  a date-only before/after mixes the header with whatever else moved that week.
- **Night runs:** decision rows written before the release carrying LT3-D (#886) include the night run's turns
  on an arm; from that release on, a night run's turns carry no `arms`. Drop `nightRun` sessions from the earlier
  rows, or call that part rough.
- **Citing a footnote from its title without expanding it is not in any table.** The probe sees expansions, not
  citations; it is noticed only when a seat or Mike reports it. Ask the seats before ruling.

**What would change it.** Reverse to step 1 if the expand rate rises with no rise in ratings of 2-3 (the word
invites lookups that don't pay off), or if a model cites a footnote from its title without expanding it. Settles
when read and keep / reverse is decided.

**How to revert:** in `render.ts`, set `FRAMING.footnoteHeader` back to `FOOTNOTE_HEADER_STEP_1`.

**Checked 2026-12-15, the whole window (11-30 to 12-14): KEEP step 2; the benefit is not shown.** By arm, old
("ignorable") against new ("may be relevant"): 83 and 81 sessions, footnotes expanded 3.3% and 3.8%, rated useful
(2-3) 19.7% and 22.0% (+2.3 points, 95% CI -1.7 to +6.3). A blind spot-check of 60 rated items found the new wording did
not make the rater visibly more generous. Expands rose with ratings, not without them, so the reversal rule isn't met.
"May be relevant" is every session's header and the arm is gone (2026-12-22): `probe-oq4` no longer prints its by-arm
table. Not measured, as named above: a footnote cited from its title without an expand; none is on record here, and
the seats had not been asked.

## LT3-D: hold back what keeps not helping

2026-12-01, Mike's "yes buld it as experiment" (the LT3 brief, 05:39 section), an experiment on his store only
(`recall/demote.ts`). Evidence: memories with 2+ earlier ratings, none 2-3, were 8% useful when shown again (n=675,
the LT3 second read's concern 10), against about 24% for footnotes overall. Habituation covers only the ones rated 0
twice; the larger group rated 1 again and again was not covered.

**The rule.** On an ambient turn, a memory rated 0 or 1 in the `footnotes` lane in 2+ distinct earlier sessions
(not this one) inside the last 14 lived days, with no 2-3 rating in any lane inside the last 30, and whose newest
0-1 is under 7 lived days old, is eligible. Owner rulings and standing preferences are exempt
(`recall/owner-preference.ts#ownerPreference`: the owner rule the era's exempt reads too, `store#ownerKeptRow` — in
the core, `protected`, `about` owner or us, `said_by` owner — or a tag that reads as a ruling, preference or feedback,
`_` and `-` read as spaces, or no row to read). A chain head is exempt when what it stands for is. The loud tier and
deliberate `recall` are untouched; night runs and observer stores carry no hold.

**The arms.** `lt3d-demote` in `recall/arms.ts`, 2026-12-01 to 2026-12-21, on a store with `"sessionArms": true`.
Old = shown as today; new = held back (verdict `held`; its quiet slot goes to the next candidate). Both arms write
`lt3d: {held, exempt}` on the decision row, so the control arm shows how held memories were rated when shown
(including what see-also would have brought along: shown in control, refused in treatment — the refusal is the
last of see-also's checks, so both arms count the same set). Unlike
OQ4, a turn with no arm for it (not opted in, or past the end date) runs today's path. Its hash is independent of
OQ4's, so about a quarter of sessions fall in each pairing, and every row carries both arms: the read can
cross-tabulate, but a week's cells are thin, so read each change by its own arm first.

**Size, on a 12-01 copy of the store (lived days 41-71 of ratings).** Without the exemption, 141 memories were
eligible on lived day 71 (462 at some point in the month); 68 of the 141 were said by the owner. The exemption takes
83 of them, leaving 58 held (a later copy the same day, with the review's wider exemption: 146 eligible, 63 held). Footnote ratings given while a memory would have been eligible, from the rows before
each: exempt ones 189, 11% useful; the ones left to hold 78, 15% useful (the replay's 8% was over more history).
The control arm will see roughly a quarter of the latter in a week, so the held picks' ratings are a small n: read
them as a check that nothing useful is being lost, not as a measurement.

**What the exemption misses:** a ruling the counterpart wrote down as its own work note (`said_by` self, `about`
work, no such tag). No field marks it; on the copy a handful of the still-eligible restate one of Mike's decisions.

**Side effects to keep in mind when reading.** A held loud-eligible memory hides no near-duplicate twin (the hold is
decided after the loud slot, so it is kept out of the inhibition test); if it then wins the loud slot, the twin shows
quiet beside it. The converse: holding a quiet memory can let a loud-eligible twin it would have inhibited take its
place, or the loud slot.

**Check, one week after the release carrying it.**
- `counterparts probe-oq4`, the "LT3-D hold by arm" table: per arm, sessions, turns, footnotes per turn, the footnote
  0/1/2/3 mix, held picks (distinct per session), and in the control arm the held picks' own ratings (unrated
  counted apart). `counterparts mechanisms` prints the week's counters in one line.
- The question: does the hold arm's footnote mix move toward 2-3 (fewer 0-1s per turn) without the control arm's held
  picks showing a 2-3 share near the overall ~24%? A control-arm held pick rated 3 is worth reading by hand.
- Check that no owner preference was held: every `lt3d.held` id should fail `ownerPreference`; spot-read a few held
  titles for a preference the marker missed (one `said_by` null, `about` work, for example).
- Note what the week can't show: whether a held memory is missed later (its lapse is 7 days, so few lapse and come
  back inside the week), and anything on the rows rolled up after 30 lived days.

**What would change it.** Stop if the control arm's held picks run near the overall useful rate (the 8% doesn't hold
on fresh data), if Mike or a session notices a preference gone missing, or if the hold arm's useful share drops. Keep
and widen if the hold arm shows fewer 0-1 footnotes per turn and the held picks' ratings in control stay near 8-16%
useful. Mike's call on H14 (whether owner rulings are exempt from habituation too) is separate. Settles when read and
keep / stop is decided.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75), a first look before the week is out: holds so far.**
Source: the owner's private notes, `2026-12-07-check-after-reads-B.md` §5. `probe-oq4`, held rows: old arm 1,977
turns, 0.80 footnotes a turn, ratings 0/1/2/3 520/649/220/55 (19.0% useful), 0.59 rated 0-1 a turn, 66 held picks
(65 shown); new arm 1,553 turns, 0.69, 331/444/185/29 (21.6%), 0.50, 46 held picks (0 shown). The hold can't
make that gap: at most ~46–66 holds over 1,553 turns can't make 0.11 footnotes a turn, so the mix shift between arms
is session-level variation, not attributable on a week's data. **The control arm's held picks:** the probe gives
17/28/3/2 with 16 unrated, 5 of 50 rated = 10% useful; `mechanisms` (last 7 calendar days) gives 17/27/4/2, 6 of 50 =
12%. The two disagree by one rating; either way it is inside the 8–16% band, well under the overall ~19–24%. Of the
two rated 3, one is a real useful hold (held and rated 3 at the same turn); the other was held at one turn and rated 3
at a later turn of the same session, so whether that rating covers the held showing is ambiguous. **No owner
preference held** by the markers: none of the distinct held ids (31 new, 41 old) is about owner or us, said by the
owner, protected, in the core, or tagged a ruling, preference or feedback; 140 owner preferences were exempt. From the
titles, one held work note could restate an owner rule, the miss this section names; worth a human look. Seen, not
traced: the probe shows one rating of 1 on the new arm's held picks, which shouldn't be shown there (possibly from an
earlier showing in the same session). Not determined: whether a held memory was missed later (7-day lapse, 6–7 days of
arms), and anything after the 30-day roll-up; n = 50 rated is a check, not a measurement. The reader's reading: holds
so far, enough for a first call; the "fewer 0-1 per turn" half can't be attributed (0.50 against 0.59). **Re-read
12-08** for the full week.

**Checked 2026-12-21, the whole window (12-01 to 12-21): END. Closed.** Everyone sees "shown as today", the control
arm's path. 96 control and 90 hold sessions. The rule picked what it meant to: held picks, where shown, were useful
12 of 93 rated (12.9%), against 18.9% of footnotes overall. But it touched about 4% of footnotes, useful share came
out level (18.9% control, 19.3% hold), and the lighter footnote load of the first look reversed in the second half, so
it was session mix. 3 of the 93 were rated 3, about the base rate. Exempting rulings written down as
work notes, the miss named above, needs a marker at write time: a new build, not a tweak. The code went on
2026-12-22 (`recall/demote.ts`, the gate's `held` verdict, `ownerPreference`, the `LT3D_*` tunables, the probe's and
`mechanisms`' LT3-D lines); #886 has it. Decision rows from the window keep their `lt3d` field and still read.

## LT3-P: Mike's standing preferences in full when a turn cues them

2026-12-01, Mike 05:44 ("yes build the preferences experiment"; the LT3 brief, 05:44 section), an experiment on his
store only (`recall/prefs.ts`). His context, 05:42: "things like no quote blocks need to be mentioned a lot because it
gets forgotten a lot". **It bypasses the loud tier's 4.5-unit floor for these memories** (recall CONTRACT §6d).
Mike, 08:11, on the narrower pick and the later start: "go with the lean", lightly held: review after a few days to a
week and adjust, and reverting the whole thing is on the table if it never works well.

**The rule.** A memory ABOUT HIM OR US IN HIS WORDS (`owner-preference.ts#aboutOwnerPreference`: `about` owner or
us, and `said_by` owner or empty — never the counterpart's own note or an inferred guess; its own test) that the gate footnoted from the turn — today's quiet-tier candidacy,
no new matcher, so "cued" includes whatever puts a memory there today: the turn's words and meaning, spreading along
links into a cued candidate, context priming and a remembered date; not a quiet pointer (`linkOnly`) or a see-also —
is shown in full with its id, in its own block ("Standing preferences this touches (in full; rate like
footnotes):"), at most 3 a turn (`LT3P_MAX_PER_TURN`), clipped at 1,000 bytes. Once per session per preference: a
shown memory is never shown again in the session. The decision row's `surfaced` stays loud lines only; the full
showings are `lt3p.full`. The gate state records one as a full showing marked `via: "preference"`: a reply quoting
it is credited, a rating of it lands in the `loud` lane, it counts in the boundary's rating coverage, and the
credit pass's loud and footnote hit rates leave it out.

**The arms.** `lt3p-prefs` in `recall/arms.ts`, 2026-12-15 to 2027-01-12 (first set to 12-29; extended 2026-12-22, from the release carrying this) — it starts after OQ4's last day (12-14),
so it never hides OQ4's header during that read, and overlaps LT3-D (to 12-21) for a week. Old = titles as today, the pick logged as
the shadow pick; new = in full. Both write `lt3p: {picks, full, degraded, capped}` on the decision row; old adds
`armsWould["lt3p-prefs"]`. A turn with no arm for it runs today's path. Its hash is independent of OQ4's and LT3-D's
(eight cells of about 12.5% each, tested). LT3-D and LT3-P touch disjoint memories: an owner preference is never held.

**Size, on a 12-01 copy of the store (6,952 turns, 11-01 to 12-01), with the pick as built.** 18.7 turns in 100
would fire; about 26 picks per 100 turns with the cap of 3 (26.5 without), against 0.79 footnotes a turn, so about a
third of quiet memories would show in full in "new" sessions; 223 of 302 sessions would see at least one. (About him
or us whoever said it: 28 per 100; the wide definition: 45.) A firing turn adds about 575 bytes (median); injections
go from a 313-byte median (755 at p99) to 384 (2,161 at p99, 3,108 max) against a 9,000-byte budget: no turn on the
copy would have had to degrade a preference or cut a footnote. What dominates: Mike's how-to-work-with-me
rulings (titles stay in the private notes, the repo being public). A session's thanks (about us) still counts; the
read counts those as picks.

**Narrowed 2026-12-18** (Mike 08:35, after the first look): the pick now also needs a standing ruling's shape
(`owner-preference.ts#standingShape`: no reminder date, no `status` planned / proposed / asked, no unattributed
v12-era row, no counterpart self note unless the owner said it, no thanks title). On the 12-18 copy that drops 19%
of distinct picks (15% of picks per turn), against about half that were not rulings: owner-said family news and
one-off events with no status still pass, so expect roughly 40% of "new" picks still not rulings. The
arm and its assignment are unchanged. It reaches the live store only with the release that carries it: for the 12-22
read, split each arm's rows at that install and compare like with like (picks before it are the wider set).

**Check, ~2026-12-22** (a week of the arm; a first look after a few days, ~12-18).
- The read after 0.4.10 runs as `counterparts probe-oq4 --since <the day after 0.4.10 was installed>`, on 2027-01-12 (sessions begun on the install day may still be on the older version).
- `counterparts probe-oq4`, the "LT3-P preferences by arm" table: per arm, footnotes, full showings and bytes per
  turn, footnotes the render cut, picks, in full, degraded, capped, the picks' 0/1/2/3 ratings (unrated apart), and
  the non-rater measures from the credit pass: picks OPENED (expanded) and picks QUOTED verbatim, apart. **Only
  "opened" compares across arms**: a quote is credited only of a full showing, so "quoted" is "new"'s alone.
  `counterparts mechanisms` prints the week in one line.
- The question: in "new", are picks rated 2-3 more often than the same picks as titles in "old", and is the share
  left unrated small (the second read found 1 of 95 loud showings rated)? Are footnotes per turn and footnote ratings
  unchanged (concern 7: a full memory crowding the titles)? Read a handful of "new" sessions where a preference
  showed and say whether the reply followed it: no cheap detector does that honestly; quoting is a floor on use, not
  a measure of following.
- Picks that aren't preferences (a thank-you, an "about us" event): count them in a sample; if they're a large share,
  narrow `aboutOwnerPreference` further on Mike's word.

**What would change it.** Keep and widen (more than once a session) if "new" picks rate higher and Mike notices the
preferences holding; stop if they go unrated or rated 0-1 as much as titles, or the full block reads as noise. Mike
put reverting the whole thing on the table if it never works well. Settles when read and keep / adjust / revert is
decided.

**How to revert:** at once, `recall/tunables.ts` `LT3P_PROMOTE: false` (no full showing, nothing logged; a release),
or remove `"sessionArms"` from the host configuration (stops every arm, no release). For good: revert the PR, or
delete the `lt3p-prefs` entry, its branch in `recall/index.ts`, `prefs.ts`, `aboutOwnerPreference` and the render's
preference block (the arms test fails 14 days past the end date until the entry is gone). Nothing it writes needs
undoing: the decision rows' `lt3p` field is read by nothing else.

## Noticing at a Stop (noticing v1)

2026-11-26, lightly held; the design is the noticing note's v2 part A, the build's learning and calibration are in
the Claude Code adapter's NOTES under the same date.

- **Does it fire, and is it taken?** `counterparts mechanisms --dir …`: the "Noticing at Stops" line (would, nudged,
  taken, quiet over the week). Silence after a week with letters or a book read is a wiring fault to find, not a
  verdict. `taken` near `nudged` is the line working; `taken` at 0 with `nudged` up means the line is ignored. A
  nudge beside the full ask is answered with `session_end`, which `taken` does not count.
- **Is it noise?** In coding sessions it should stay under about one a working hour (calibrated at 0.10).
  `bun tools/noticing-replay.ts --folders <folder> --days 7` re-reads the transcripts in counts only.
- **What it writes.** The memories after a nudge: a struck line word for word with who wrote it, what surprised it
  (since 2026-12-01, [reading memories](#reading-memories-keep-their-surprises-wording-experiment)), the reaction as
  its own memory, a letter's writer as `kind: person`.
- **Known first-Stop effect.** A session running across the upgrade has no row yet, so its first Stop scans the whole
  file and may nudge once for an old reading.

Revert: `"noticing": {"enabled": false}` in the configuration, or `NOTICING_ON: false` in `adapters/config.ts`.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): holds for the noise bar.** Source: the owner's private
notes, `2026-12-07-check-after-reads-B.md` §1. `counterparts mechanisms` (12-01 to 12-07): over 24 sessions would 48,
nudged 46, taken 33, quiet 23; since install (96 session rows, 11-27 to 12-07) would 55, nudged 53, taken 37, quiet
24. Taken / nudged is 72% this week (70% since install), a floor, since a nudge answered through `session_end` isn't
counted; 13 nudges this week had no `remember` after them. Per active hour (transcript timestamps, gaps capped at 10
min, over sessions with a noticing row): the coding folder 11 nudges in 194 h (0.06/h, 10 taken); a personal-reading
folder 24 in 36.5 h (0.66/h, 16 taken); two other folders 3 in 35.6 h and 0 in 35.8 h; all scoped-on folders about
0.13/h (46 in ~359 h; 53 in 401 h with four folders not listed in `scopes.json`, which resolve to on). About 5 nudges a
day, on 10 days with sessions. One personal-reading session ran over the bar, 11 nudges in 7.6 active hours (1.45/h),
5 taken; no coding session came near one an hour. Not determinable: which nudges were attended, nudges by build (the
meta rows carry no `build`), and an exact per-day split (a row is dated by its last change). The reader's reading:
holds; coding runs at 0.06 nudges per active hour against the ~1/h bar, and the line fires and is taken. Whether the
one reading-heavy session at 1.45/h is noise or the line doing its job is a judgment call.

## The night's page writers (PR #824)

2026-11-13, Mike's go, lightly held; the reasons are in self NOTES under the same date.

- **Ahead lines.** Read the page's versions across the week (`counterparts self-page --versions`, then `--version <seq>`): a line
  about something ahead ("…is coming up", "…next week") whose day has passed should, on the first night after,
  say what became of it, as a memory tells it, or be gone (a set-down names it); a past tense with no memory behind it is the wording overreaching. Story lines already in the past tense should come through
  word for word. Churn there means the sentence reaches too far.
- **A night after a skipped day.** In the page writer's rows (`counterparts mechanisms --all --observer`, or the
  `self.page.writer.ran` events), a night that followed a day with no memories should be `about` the last day
  lived, not yesterday with `skipped`/`no-memories`; and no `about` should appear twice as a closed night.
- **The room.** Mike's store doesn't set `PAGE_ROOM_BYTES`, so nothing to see there; the tests pin it.

Revert: drop `AHEAD_PASSED_RULE` from `PAGE_WRITING_RULE`; `self.NIGHT_LOOKBACK_DAYS=0` for yesterday only.

**Read 2026-11-28 (lived day 68; 0.4.0 nights 67–68 against 0.3.54 nights 56–66), read-only; covers #823, the share
setting, and #824.** Shares told every night 45–68, both 0.4.0 nights included, 331–546 chars each; no share setting
is set on the store, so the default holds. The page sat at 4,585–4,597 B against the 4,600 room across versions 97–100
(0.4.0), not growing, and every line the 0.4.0 nights lost has a set-down row; the sleep phases and dream counts are
unchanged. No ahead line passed on a 0.4.0 night: the one that passed was rewritten by a session on 11-26 (version
95), and two are still ahead, due 11-29 and 11-30. Past-tense lines were reworded 4 times on 2 nights of 0.4.0, about
the 0.3.54 rate (1–3 on nights 59 and 61), read as room trims. No skipped day on 0.4.0 and no `about` twice; nights
11-22 and 11-23 never ran on 0.3.54, so days 11-21 and 11-22 were never a night's `about`, and #824's lookback
probably wouldn't cover a two-day gap (inferred, not tested). **Seen, cause not traced:** on all 4
`self.page.set_down` rows of 0.4.0, `writerReworded` is 0 and `writerClaims` is `[]` (rewords now count as
`engineReworded` 2, 1, 1; set-downs are `unsure` or `unnamed`), where every 0.3.54 row (days 57–61) carried claims and
named set-downs; 0.4.0 changed `self/writer.ts` and `set-down.ts` in several PRs, so it can't be pinned on #824.
**Keep the share setting. #824: not enough data yet, stays open; re-read the nights of 11-30 and 12-01 and after the
next skipped day. Question for the owner: does the page writer's lost audit trail (claims, named set-downs) matter?**
Full read: the owner's private notes, `2026-11-28-check-after-reads.md`.

**Read 2026-12-05 (nights about 11-28 to 12-04; 0.4.0 and 0.4.2–0.4.4), read-only.** Ahead lines
(`AHEAD_PASSED_RULE`): **held**. Both ahead lines on the page at the 11-28 read passed in this window, and each was
handled on the first night at or after its day (taken off, or rewritten to what became of it once a memory told it);
no past tense without a memory behind it was seen, and no ahead line is left on the page. Skipped-day lookback
(`NIGHT_LOOKBACK_DAYS`): **still no data**: every day had memories, each night was about the day before, and no
`about` closed twice. Room: n/a, as before. **#824 stays open for the lookback; re-read after the first day with no
memories.** Watch item, not #824's: page rewording ran 0–7 a night (3, 2, 7, 0, 5, 1, 6; was 1–3 on
0.3.54), the writers mostly giving room or shortening as the reason; the page sat at 4,579–4,600 B against the
4,600 room, so this is likely room pressure. Read again after 0.4.7, with the over-dropped-lines check. Full read:
the owner's private notes, `2026-12-05-briefs/CHECK-824-read.md`. Also in that read: on 4 of the 7 nights the first
page write was refused for being 7–29 B over (`past-room`); and on the 11-28 audit-trail question, from day 69 on
(0.4.0, then 0.4.2–0.4.4) `writerClaims` and named set-downs are back on every page write that reworded or let lines
go, with one exception: the reflection on the night of 11-30 (day 70, 0.4.0) had 2 `engineReworded` and no claims. On
0.4.2 and later every write that had something to claim carried claims, so the empty trail of days 67–68 looks like
0.4.0's, not lasting.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): unchanged; the skipped-day check still has no data.**
Source: the owner's private notes, `2026-12-07-check-after-reads-B.md` §2; adds the two 0.4.7 nights (about 12-05, run
12-06 07:24; about 12-06, run 12-07 06:28) to the 12-05 read. Ahead lines: no new case. Since page version 112 the
only forward-looking line is months away, and no ahead line came due on the 0.4.7 nights; the 12-05 read's two cases
are the only ones handled so far, and both held. Skipped day: still no data; every day from 11-27 to 12-07 has
memories (56 to 680 a day), and each night's `about` is the day before, none closed twice. Rewording after 0.4.7 (the
watch item, not #824's): 0 on the 12-06 night (the reflection sent no page; 1 named set-down) and 6 on the 12-07
night (writer 2, reflection 4, the reflection's reasons mostly "for room"), against 0–7 a night on 0.4.0–0.4.4.
Past-room refusals: 1 of the 3 page sends on 0.4.7 (the reflection on 12-07, 39 B over), against 4 of 6 on 0.4.4
nights 73–75; the page sat at 4,543–4,601 B. **Could not determine:** the over-dropped-lines check named above isn't
defined where it is named (the 12-05 briefs and the 12-02 handoff only name it), so it is undetermined; `unnamed` and
`unsure` are 0 on every set-down row since day 71. The 12-07 writer set down a story line and two reading lines "for
room"; whether that is over-dropping is the owner's judgment. The reader's reading: too early / unchanged; 0 and 6
rewords over two nights are too few to call. **#824 stays open; re-read after the first day with no memories.**

## The tool text trim (#822)

2026-11-13, lightly held; first shipped in 0.4.0 (first 0.4.0 event 11-26 13:48; 0.3.54 events continue to 11-28).
The memory tools' definitions were cut from 90.7K to 26.8K characters on Claude Code (each field said in a line; no guarantees lists but recall's). The simulated eval (D, n = 2, one week) warned of a lower `us` share (4 and 3
against 8 and 8 for the base) and a lower items-per-session count (2.55 and 2.36 against 2.91 and 3.18). The only
method this had was one line: a dated read of the live store's memories per session and its `us` share. The row and
this section were added at the 12-09 read.

- **Memories per session.** Authored memories (type memory; bench folder and handoff titles excluded), sessions put in
  an era by the build on their first `recall.decision`, sessions that wrote nothing included.
- **The `us` share.** The share of those memories whose writer-set `about` is `us`.
- Compare across the build eras; also within a folder, so a change in which folders were busy is not read as a change
  in the trim.

Revert: restore the previous tool text (the #822 diff).

**Checked 2026-12-09 (lived day 79, on 0.4.7): keep.** Read on a store copy, read-only (M). Eras by build:

| build era | sessions | memories | per session | per 100 prompts | us % (writer) |
|---|---|---|---|---|---|
| 0.3.54 (before) | 146 | 2,502 | 17.1 | 86 | 5.9 |
| 0.4.0-0.4.2 (#822, about 5 days) | 49 | 830 | 16.9 | 80 | 2.8 |
| 0.4.3-0.4.7 | 77 | 1,511 | 19.6 | 44 | 7.1 |

The sessions include non-interactive ones. Interactive only (woken sessions, split by date, not build): 26.4, 29.9
and 29.9 memories a session (91, 33 and 74 sessions).

- **Within folders (M), writer-set `us` %, before / 0.4.0-2 / 0.4.3+.** Personal folder: 20.4 / 13.7 / 29.1 (29, 11
  and 9 sessions, so one long session can swing it). Counterparts: 3.8 / 1.0 / 2.4. Distribution: 3.2 / 4.0 (one
  session) / 2.8.
- **Relabel caveat.** The reflection relabelled 47 of 830 memories in 0.4.0-2, against 44 of 2,502 before. All 47 now
  read `work` and no record of their earlier value exists. If all 47 had been `us`, the share would be 8.4%; if few
  were, the dip is real. This cannot be separated.
- **Reading.** Memories per session did not fall. The `us` share did dip on 0.4.0-0.4.2, as the eval warned, and it
  dipped within the personal and counterparts folders too, so folder mix does not explain it. It recovered on
  0.4.3+, above the old share in the personal folder, but 0.4.3+ also carries #890 and the WK1 tool text, so it cannot
  be said which change brought it back. Per 100 prompts halved on 0.4.3+; the likely cause is more automated prompts,
  not fewer memories (not checked).
- **Could not check.** Page rewrites, and a clean before/after for #822 alone: its era is 5 days and 49 sessions.

Keep: no lasting drop in memories or `us`. **Watch the counterparts folder's `us` share (2.4% on 0.4.3+, still below
3.8% before) at the next read.**

## The first real Windows user's install (W1)

W1 (2026-11-09) made the npm install work on native Windows, proven in CI only (`.github/workflows/windows.yml`, the
npm door on windows-latest and in WSL). Nobody has used it on their own Windows machine. **Read when we hear back** from
the first real Windows user (the Reddit commenter who asked "It doesn't work for Windows?").

What to ask or look at: did `npm install -g counterparts@latest` then `counterparts` work from their shell (PowerShell,
cmd or Git Bash)? Did `counterparts connect` register the memory tools (`claude mcp list` shows counterparts
connected), and with which Claude Code install (native installer or npm)? Is Git for Windows installed (the hooks then
run in Git Bash, else PowerShell)? Did the first session wake, did recall answer, did a night run the next day
(`counterparts night`)? Any console window flashing up, any `counterparts doctor` amber or red that only Windows has?

What would change it: a hook line one of the shells can't run (then pin `"shell"` on the hook, or write the exec form);
a Node not on PATH by name (then the absolute path, which only Git Bash runs); a launcher still running `/bin/sh` (the
postinstall didn't run). Revert: none needed; Windows was unsupported before.

## Mike's first real Codex week (CX2)

CX2 (2026-11-09) connects OpenAI's Codex (`counterparts connect --host codex`): four hooks in `$CODEX_HOME/hooks.json`,
the MCP server in `config.toml` launched `--host codex`. Codex's model reads the memory as the counterpart's, not as
itself (Mike's option 2). Proven hermetically on a fixture rollout shaped like the 11-09 probe's; nobody has used it for
a week. **Read after ~7 days of Mike's Codex use**, counted from when he approves the hooks in `/hooks`.

What to look at, read-only:

- **The hooks fire and are approved:** `counterparts doctor`'s Codex hooks line green; `counterparts log` shows
  `codex-hook:*` processes for each event, and `inside-claude-code` only for a Codex that Claude Code started.
- **Capture:** Codex sessions' spans (`counterparts coverage`), and no `<hook_prompt` or wake text in them.
- **The ask was answered as the model:** `SELECT id, model, json_extract(meta,'$.host') FROM memories WHERE
  json_extract(meta,'$.host') = 'codex' ORDER BY created_at DESC LIMIT 20;` — written, in the model's own voice.
- **`me` stayed out of identity:** `SELECT id, about, json_extract(meta,'$.readerSelf') FROM memories WHERE
  json_extract(meta,'$.readerSelf') IS NOT NULL;` — every `about` NULL, none promoted, none a belief's support.
- **SessionEnd** arrives about a minute after `/exit` (the app-server daemon) and stands no worse than the last Stop.
- **The plugin stand-down:** run `tools/codex-standdown-probe.sh` once as its header says, with codex-plugin-cc, and
  read which signal held (environment or originator). If neither, the stand-down needs another signal.
- **The wake's frame:** does the model say it is reading the counterpart's memory, and not speak as it?

What would change it: a wake that spills to a file (raise `CODEX_CONTEXT_LIMIT_TOKENS`); a model that still speaks as
the counterpart (strengthen the frame); `us` from Codex read the wrong way (the open question in
`codex/INTERFACE-GAPS.md`). Revert: `counterparts disconnect --host codex`.

## A password named in a sentence is redacted (SX1)

SX1 (2026-11-09, finding from a page review: a password said in a sentence was kept word for word in a memory and in
the raw buffer). The gate gained a `password` family (`encode/secrets.ts`, NOTES 21) that takes the value only and keeps
the sentence, and `remember/spans.ts` runs the same scan on every turn and note before it is appended (injected by
`Counterpart`). Hosted invites start the same week, on the same core.

- **Redactions by family, count only.** Memory-side, every write's `gate.deposit` row carries `secretFamilies`
  (family, count, site; never the value). On a snapshot copy or read-only:

  ```sql
  SELECT json_extract(f.value, '$.family') AS family, SUM(json_extract(f.value, '$.count')) AS redactions,
         COUNT(DISTINCT events.seq) AS writes
  FROM events, json_each(json_extract(payload, '$.secretFamilies')) AS f
  WHERE name = 'gate.deposit' AND day >= <the install's lived day>
  GROUP BY family ORDER BY redactions DESC;
  ```

  The raw buffer's own count (`remember.span.redacted`) is in the event ring only, not the store; a turn's raw
  redactions show up memory-side when that turn is written up.
- **False positives.** Any report, and a hand-read of the memories holding `[REDACTED:password]`
  (`counterparts recall` for "password", read-only): is the redacted word a password, or a word of the sentence the
  stop list missed? Each miss is a word for `PROSE_STOP` or a test row; a pattern of them is a reason to narrow.
- **Misses.** A password said in a phrasing the family doesn't take ("the code to get in is …", a password with no
  name near it) stays: not every secret has a shape, and the docs say so.

Revert: remove the two `password` entries from `SECRET_FAMILIES` (the raw-buffer scan stays: it is the same gate).

**Checked 2026-11-18 (nine lived days on 0.3.52–0.3.54).** `gate.deposit` from day 49: 1,752 writes; `password` 7
redactions in 4 writes, `assigned-credential` 2 in 2. 7 live memories hold `[REDACTED:password]`, all born day 49 or
later. Hand-read around the marker: 6 are development notes about SX1 itself (its examples and test phrasings), no real
password; one looks like a false positive, "pin" beside a commit hash in a work note (mem_dba9f6eae9b9, 0.3.54). No
report from Mike. Whether that earns a `PROSE_STOP` word or a test row is Mike's call; otherwise **keep**. **Re-read**
at the next report, or once non-development memories carry the marker.

## Access codes with their digits are credentials (REDACT2)

REDACT2 (2026-12-19, #1054; a backlog walk found door and property backup codes kept with their digits). The ROADMAP
decision: a door, lock, gate, alarm, keypad, garage or backup code given with its digits is a credential. SX1's
`password` family already took "the door code is 4821"; REDACT2 widens it for those code words only (`accessCode`,
`codeRun`, and a fifth anchor for the code said first). Same placeholder, `[REDACTED:password]`.

- **Redactions.** The SX1 query above, from the install's lived day: `password` redactions per write, against SX1's
  baseline (7 in 4 writes over nine lived days).
- **False positives.** A hand-read of memories written since install holding `[REDACTED:password]` within a few words
  of "code": is each a code, or a room number, a year, a count or a date the guards missed? A pattern is a reason to
  narrow `accessCode` or the run.
- **Lists.** A run is carried only after a plural "codes" or a colon and a line break, through codes of the first
  code's shape, stopping at a number with a word after it, and dropping bare years at its end; at most 64 steps
  (`CODE_RUN_MAX`), so a longer list keeps the rest. A singular code takes one code.
- **Misses.** Any door or backup code kept with its digits in a memory written after install (read-only, never print
  the code). Known gaps, a follow-up and not this check's failure: alphanumeric backup codes, "recovery codes", "the
  code to the gate is …", `door_code=`, digits split by spaces ("48 21").
- Old rows are not changed by the release; cleaning the four found on 12-19 is the owner's call.

Revert: remove `ACCESS_CODE_WORDS`' use in `proseValue` (the `accessName` branch) and the fifth `password` anchor.

## Query-focused excerpt (QX1, variant B)

2026-12-01, lightly held (#900; `src/adapters/mcp/deliberate.ts#focusExcerpt`). A facts-mode list excerpt was always
the body's first 300 characters; OM-3 found 26 of 190 misses with the answer in a shown memory past them. Now, when
a later window holds more of the question's weight than the head AND a term the head lacks weighing at least half the
question's heaviest term, the excerpt is the head's first sentence (at most 100 characters) + " … " + that window,
within the same 300. Otherwise it is byte-identical to before. Bench (OmniMemEval LoCoMo, bench ca6ad29d): OM-3
baseline 87.66%; the first version (no margin, head dropped) 88.38%, with 5 real harms; variant B 88.51% (net +13,
p 0.07), the 5 harms fixed.

Check on 2026-12-09, on Mike's live use (session logs read-only, or a COPY of the store run with `--dir`; never the
live store):

- **How often does it move?** Sample facts-mode `recall` answers from the week (the `mcp.recall` rows say which
  questions were facts mode; re-ask them on a copy, or read the answers in session transcripts). Count results whose
  excerpt has " … " after a head part or opens with "…" (moved) against all long-body results shown.
- **Did a moved one lose what mattered?** For each moved excerpt, compare with the head it replaced
  (`cutExcerpt` of the same body): did the head carry a date, a number or the main fact the window does not? Count
  those; any that a reader then got wrong is a harm.
- **Does it read well?** A few moved excerpts read cold: does the " … " join read naturally, and is the window the
  part the question was about?

Keep if moves are a minority and no harm shows; tune `EXCERPT_MOVE_SHARE` (0.5) or `EXCERPT_LEAD_CHARS` (100) if
moves land on the wrong part or the head part crowds the window. Revert: in `src/adapters/mcp/facts.ts#factItem` use
`cutExcerpt(flat, RECALL_EXCERPT_CHARS)` again and `cutExcerpt` in `itemLines` (the `focus` field then never appears).

**Checked 2026-12-09 (lived day 79, on 0.4.7; QX1 first shipped in 0.4.4, 12-02): keep for memories, knobs unchanged.**
Read on session transcripts plus a copy of the store, opened read-only. Sample (M): 61 facts-mode `mcp.recall` calls
since 0.4.4 in 26 sessions; 50 unique results read (the other 11 are presumably in subagent transcripts, not opened).
For each shown item the body came from the copy, flattened as `factItem` does, and was compared with
`cutExcerpt(body, 300)`; a " … " join or a leading "…" the head lacks counts as moved.

- **How often (M).** Memories: 75 moved of 299 long-body results shown, 25%, a minority. Journal entries: 63 of 109,
  58%, which fails the "minority" bar. The head comparison is not valid for journals (their old excerpt came from the
  chosen chapter, the comparison used the whole body), so there is no loss figure for them.
- **Did a moved one lose what mattered (M, hand-read).** 34 distinct moved memories had a date or number in the
  skipped stretch (between the kept lead and the window, within the old 300). 2 lost what the question asked: a
  measured result whose counts sat in the skipped part, and a post's date (its URL was also split across the " … ").
  5 lost a minor related detail (example dates, a staging id, an applicant list). 27 lost nothing relevant. In a
  separate read of 14 moved excerpts, the window held the question's rare term in all 14. Not checked: whether any
  reader then answered wrongly.
- **Shape (M).** 46 of 75 leads end mid-sentence, because the 100-character cap cuts a long first sentence; it reads
  a little choppy but stays clear.

**Open:** journals move most of the time and their loss was not assessed; look at them separately.

**Backlog notes, not decisions.** (1) An untested tune, not one of the two knobs: do not move when the window starts
inside the old head. That is 39 of 74 moved windows, since the move then only adds the stretch past 300 at the cost of
the middle of the head. Of the two real losses, the date one's window starts at 225, so this would have prevented it;
the other is unclear (it shows at 305 in one result and 162 in another). (2) A moved excerpt can split a URL across
the " … " join.

**2026-12-23: keep, closed.** 14 journal answers read at random: about 10 showed a part on the subject, 4 only loosely related. What was skipped wasn't compared.

## Reading memories keep their surprises (wording experiment)

2026-12-01, lightly held, text only. Capture saves tool results empty, so a page, PDF, letter or feed read through a
tool survives only as what the model says or writes about it. A read-only transcript check over two weeks found
nearly every notable reading survived; the few losses were personal reading where a memory WAS written but kept too
little: the headline kept and striking side facts dropped, a paraphrase dropped on purpose as "not verbatim", and a
single-source claim never mentioned. The change adds one sentence to `remember` (`REMEMBER_READING`, every host,
hosted included) and one to `session_end` (`SESSION_END_READING`), a clause to the noticing line, and a bullet to
the manual's "Remembering well": past the main point, keep what surprised you or what they'd care about as its own
memory; a paraphrase is kept, labelled a paraphrase (quotes stay word for word); a striking claim you couldn't check
is kept, marked unverified.

- **Do readings keep their side facts?** Re-run the transcript check (the same survival scoring as the 2026-12-01
  intake check, read-only on transcripts, no store opened) on sessions since the release: for each notable reading,
  is a striking side fact, a paraphrase, or an unchecked claim in a memory, not only the headline?
- **More memories per reading, without noise?** Memories written per reading should rise a little; watch for
  near-copies of one point, whole pages retold, or "unverified" stuck on ordinary facts.
- **Labels honest?** A paraphrase should read as one ("paraphrase", "my summary"), and quotes should still be exact.

Revert: text only. Remove the two constants' uses in `src/adapters/mcp/tools.ts` (back to the old Reading sentence
in `remember`), the noticing clause in `src/adapters/claude-code/noticing.ts`, and the manual bullet.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): partly holds.** Source: the owner's private notes,
`2026-12-07-check-after-reads-B.md` §3. The wording is first in 0.4.3; a session keeps the tool text it started with,
so each session's build was taken from its memories' `meta.build`, and two early 12-01 sessions that wrote on 0.4.2
were left out. Scope: personal-reading sessions on 0.4.4–0.4.7 (eight, in two folders); work folders were not
re-scored, since 12-01 found nothing lost there. Two scoring agents judged each notable reading episode with the 12-01
verdicts, quotes checked against the source text. **46 episodes: 39 SURVIVED, 6 PARTIAL, 1 FILE-ONLY, 0 LOST, 0
NEAR-MISS.** The 12-01 baseline over ~98 readings, work included, was 94 SURVIVED, 2 LOST, 1 PARTIAL, 1 FILE-ONLY, 1
NEAR-MISS; its personal-reading losses 2 LOST, 1 PARTIAL, 1 NEAR-MISS. Not like for like: this sample is personal
reading only, and the scorers were strict on side facts (one said a stricter call would make one more SURVIVED a
PARTIAL). The 6 PARTIALs have the 12-01 shape: main point kept, single-source side claims dropped; one account's
claims were dropped in two separate sessions. Memories per notable episode about 1.2 (range 0–4), with no per-episode
baseline, so a rise can't be said. Keyword share over authored memories, 0.3.54–0.4.2 (n 2,307) against 0.4.3+ (n
1,911): unverified-type 0.69% to 1.20%, paraphrase 0.48% to 0.47%, surprise 0.17% to 0.31%. Labels: 116 outside quotes
checked, 0 invented, 2 inexact, 3 trivial slips; about 13 of 42 of Mike's own words lightly edited inside quotes;
"unverified" or "reportedly" used well 7 or more times, never on an ordinary fact; two memories should have been
marked unverified and weren't. Noise light (no near-copies beyond one split letter and one duplicated feeling). Not
read: about 100 images, pages read through a fetch agent, readings before compaction summaries, and part of one
session. The reader's reading: partly holds; no LOST reading in 46 (2 in
the 12-01 window) and the quotes and labels are honest, but dropped single-source side claims, the shape the wording
targets, still show in 6 of 46 (13%).

**Checked 2026-12-09 (lived day 79, on 0.4.7; the wording first shipped in 0.4.3, 12-01, 8 days live): keep.** Scored
against memory writes only, since the row asks about memories, on a store copy and session transcripts read-only: the
sessions on 0.4.3 or later from seven folders (42 with a reading or a write). Two model readers judged each notable
reading, and the clearest misses were re-checked by hand in the full transcripts. Not judged: the counterparts folder
(9 sessions), and three others (one writes no memories). Sample (M), 12-02 to 12-09: a personal folder, 7 sessions,
154 reading events, 37 notable; a distribution folder, 7 sessions, 122 events, 10 notable (mostly own-site and
sign-up walks).

- **Side facts (M).** Personal folder, 37 notable: 34 kept in full, 2 headline only, 1 lost (a news thread, checked
  absent from writes and text). For 21 of the 37 the source text is not in the transcript (letters show headers only,
  fetch-agent reports, search titles), so "kept in full" there cannot be verified; where the source was visible, 13 of
  16 were kept. Distribution folder, 10 notable: 5 kept in full, 1 headline only, 3 said but not kept (all in one
  ChatGPT citation probe: its method, a competitor list and its 26-question result were said, and no memory holds
  them), 1 lost (borderline).
- **Against the 12-01 baseline (D)** of about 98 notable readings with 2 lost, 1 weak, 1 partial and 1 near-miss: no
  measurable change in side-fact loss. Not directly comparable (different judges; memory-only scoring here against any
  capture there), and the losses keep the old shape: a memory about the reading exists and the side facts drop.
- **Noise (M).** About 1.5 memories per notable reading in the personal folder (about 57 for 37) and about 8 for 10 in
  the distribution folder; no baseline. No near-copies and no whole pages retold; one retry duplicate.
- **"Unverified" (M).** Authored memories containing it: 7.4 per 1,000 (17 of 2,298, 11-10 to 11-26), 8.7 (8 of 924,
  11-26 to 12-01), 10.5 (22 of 2,104, 12-01 to 12-09). Of the 22, 19 were hand-read (the 3 in the bench folder were
  not): 17 sit on a single-source claim, an open question or the assistant's own guess, 2 use the word in another
  sense; none is on an ordinary fact. It was missing in a few places it was due: ban statistics from one article
  title, a political-spending figure, revenue and valuation figures from research agents, another AI's sweeping claim
  about a platform, and one memory stating as fact what the assistant had told Mike was "likely rather than certain".
- **Labels (M).** Paraphrase labels appear on classic-text and essay readings. Keyword share by 1,000 memories:
  2.2 (11-10 to 11-26), 10.8 (11-26 to 12-01, before the wording), 4.3 (since 12-01), so no rise from it. One mislabel:
  a 12-09 essay entry calls two lines "verbatim" while saying it was read only through an agent's summary. The
  distribution folder used no labels. Quotes: 18 spot-checked against visible sources, 16 exact or near-exact, 1
  elided and marked, 1 partly cut off in the extract, no mismatches.
- **Could not check.** Readings whose source never enters the transcript, screenshots of external pages, and the work
  folders.

Keep: text only, no measurable change in side-fact loss, but no noise or harm either, and "unverified" lands where it
should and never on plain facts. **Polish, not urgent (wording follow-up):** "a number or claim from one source or an
agent's report is marked unverified", and "results of a probe you ran are a memory, not only a file".

## The cache VACUUM and the read indexes (L1 step 2)

L1 step 2 (2026-12-01; design `~/counterparts-notes/2026-12-01-l1-step2-design.md`). No format change. The worker
VACUUMs `cache/cache.sqlite` at most once a local day once more than 300 vectors moved since the last (runner step
4a), and builds `memories_schema` and `memories_told` once on a store already at v15 (step 0e). On a copy of Mike's
store, whole prompt hook, APFS clone per run (DB files cold), n=10-12 interleaved: p50 854-868 → 616-623 ms cold,
263-268 → 246-251 ms warm; most of the cold saving is the VACUUM (~200 ms), the indexes ~30-45 ms. Outputs identical
(10 prompts and the wake), and the installed 0.4.2 hook identical with and without the indexes.

- **`semantic` by idle gap, live.** `recall.decision` rows, `steps.semantic`, split by the gap since the session's
  previous prompt (<1 min, ≥1 min): the profile measured 331-353 ms post-idle on 0.4.x against ~25 warm. The clone
  reproduced only ~185 of that, so the live drop may be smaller than 185 → 25; that is what this row is for. Read it
  the morning after the first `runner.vacuum` row and again ~5 days on (drift: simulated 32 ms after 300 writes, 51
  after 1,000).
- **`runner.vacuum` rows**: one a day at most; `busy` or `low-disk` more than now and then means the gate or the
  timing needs a look.
- **Whole hook p50/p90** split the same way, against step 1's numbers.
- **What would change it:** no live drop in post-idle `semantic` (then the cold cost is not page layout: the query
  embedding or machine load, the profile's unexplained half; H1); any recall difference after a VACUUM (it should be
  impossible: file a bug with the two outputs).
- **Revert:** drop the runner step; the indexes are harmless left in place (or `DROP INDEX memories_schema,
  memories_told`, and the worker builds them again unless its step is removed too).
- **The cold open (same row; 2026-12-01, `~/counterparts-notes/2026-12-01-l1-step3-floor.md` §4).** No format change,
  no new index. `Store#list` for schema rows on `kind`/`archived` reads `memories_schema` (literal type, `+kind`,
  `+archived`) when the file has it, and today's SQL when not; `Schemas.load` reads the schema rows in one narrow
  select instead of `row(id)` per id. On the copy, whole prompt hook, wall, APFS clone per run, n=16 interleaved: cold
  p50 858 → 787 ms (paired −70, p10 −121 .. p90 −9), warm 323 → 305 (−14); without the indexes no change outside
  noise (n=22). Outputs identical (SessionStart plus 10 prompts, with and without the indexes) and the same `Schemas`
  state. Read it in the same split: the whole hook's post-idle p50 should drop by about that much on top of step 2's.
  The hook's `process.end` ms rises cold (it starts after the open, and its reads now pay pages the open used to
  warm), so read `hook_success.durationMs`, not `process.end`. **What would change it:** a slower whole hook on a
  store with the indexes; any belief, card or alias a session lost (the load's equivalence). **Revert:** the PR's
  commits; nothing on disk changes.
- **One release, one reading.** #884, #885 and #891 ship in one release; the in-process timers (recall `elapsedMs`, `steps.*`, `process.end`) absorb up to ~70 ms of cold page reads moved out of the open, so `hook_success.durationMs` decides; per-step numbers don't.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): the cold share fell; `runner.vacuum` can't be read.**
Source: the owner's private notes, `2026-12-07-check-after-reads-A.md` §4; the whole hook and its attribution are in
[step 1's read](#per-prompt-reads-and-the-embedder-check-l1-step-1). `steps.semantic` after a store-wide gap (since
the previous `recall.decision` in any session) of 60 s or more, p50 / p90 / share over 100 ms: before (0.3.54–0.4.1)
242 / 378 / 61.7% (n 1,077); 0.4.2 before 12-01 03:00, 340 / 405 / 77.1% (n 70); 0.4.2 from 03:00, 22 / 342 / 28.2%
(n 174); L1 (0.4.3–0.4.7) 27 / 87 / 4.4% (n 1,151). Warm (under 60 s), the share was 23.5%, 34.8%, 6.5% and 6.0%.
After L1 an idle minute no longer costs more than a warm turn, the outcome step 2 aimed for; but the whole-hook p90
didn't move against the 0.4.2 control (1,072 to 1,077), so the hook's tail is something other than `semantic`.
**`runner.vacuum` is never recorded:** `src/adapters/claude-code/bin/runner.ts` emits it to the process log, but it
is missing from the log's allowlist (`src/adapters/log/index.ts#LOGGED`, the same in the installed 0.4.7), so the
row is dropped (confirmed by the coordinator 12-07); the store's own `cache.vacuum` doesn't reach `events` either,
and `doctor` points at those rows. Until that is fixed this row's vacuum part (ms, drift, bytes, `busy`, `low-disk`)
can't be read. Proxies: `cache_meta.vacuumDay` and `vacuumTriedDay` both 2026-12-07; one large `vacuum` lap a day in
`runner.steps`, 12-01 to 12-07 (2,093, 1,415, 1,466, 2,188, 2,363, 1,443 and 1,320 ms), the first 3 min after 0.4.3
arrived; no `vacuum.threw` or `cache.vacuum.failed` in 8 days of logs. `memories_schema`, `memories_told`,
`memories_event_date`, `memories_created` and `memories_birth_route` all exist on the live store. Not determined: the
cause of the 12-01 03:30 drop, and any recall difference after a VACUUM (no replay). The reader's reading: L1's own
visible effect is the cold share after an idle minute, 28.2% to 4.4% against the 0.4.2 control; read that, not the
hook p50, as the number that carries it.

**2026-12-23: keep, closed.** The clean-up ran on 6 of 8 days, about 2 s each, and recovers about 7% of the file; blocked once, then ran later that day.

## Per-prompt reads and the embedder check (L1 step 1)

L1 step 1 (2026-12-01, Mike's go 04:15; plan `~/counterparts-notes/2026-12-01-l1-plan.md`, evidence
`2026-12-01-l1-latency-profile.md`). No format change. `datedMemories`, `recurringMemories` and `doneWrittenSince` read
through `memories_event_date` / `memories_created` (`+archived`); `Schemas#catchUp` skips while `Store.changeMark()`
stands still and reads only belief rows through `memories_birth_route`; the static table's sha256s and median are
remembered in `<dataDir>/cache/embedder-identity.json`. On a copy of Mike's store the whole hook went from p50 349 to
274 ms warm and 888 to 826 ms with the database cold (APFS clone per run); after a 65 s idle it was 966 to 907
(n=8 each, 5 of 8 cold in each arm, too noisy to call). Outputs identical. Two full reads of `memories` remain on
every prompt (`Schemas.load`'s schema list at open, and the `told` count), so the cold first read still lands; step 2.

- **Hook p50/p90, live.** From Claude Code's transcripts (`hook_success.durationMs` for the UserPromptSubmit hook, our
  command only), by build, split by the gap since the previous prompt (<1 min vs ≥1 min, the profile's strongest
  signal). Baseline 11-23..11-30: p50 1,030 ms, p90 1,916 ms (n=1,038).
- **Recall p50 by build**: `recall.decision` `elapsedMs`, and `steps.beliefs` (the catch-up's step) should fall.
- **What would change it:** a hook no faster live (then the floor and the cold reads dominate: step 2 and 3); any
  belief another process filed that a session did not see (the skip's correctness), or an embedder identity that
  changed without a re-hash (`embed.static.loaded` model name against the store's tag).
- **Revert:** each change is one commit on the PR; the cache file can be deleted at any time (one re-hash).

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75), read with step 2 and the cold open (all first in
0.4.3): the hook is faster, but most of it isn't L1's.** Source: the owner's private notes,
`2026-12-07-check-after-reads-A.md` §4. UserPromptSubmit `hook_success.durationMs` from transcripts since 11-18 (the
npm install's hook, n = 4,864; 4,854 matched to a `recall.decision` within 30 s). The 11-23..11-30 window reproduces
the baseline: p50 1,034, p90 1,897 (n = 998). Gap since the session's previous prompt of 1 min or more, p50 / p90:
before (0.3.54–0.4.1) 1,059 / 1,862 (n 1,029); 0.4.2 before 12-01 03:00, 742 / 1,559 (n 18); 0.4.2 from 12-01 03:00,
no L1 yet, 502 / 1,072 (n 264); L1 (0.4.3–0.4.7) 502 / 1,077 (n 2,205); 0.4.7 alone, any gap, 345 / 553 (n 598).
Under 1 min: 670 / 1,232 before, 449 / 784 on 0.4.2 from 03:00, 431 / 983 on L1. **The drop came before L1:**
post-idle hook p50 and `semantic` fell at about 12-01 03:30 local, still on 0.4.2, about 11.5 hours before 0.4.3
arrived (15:06). Nothing in the store or logs explains it; 03:30 is when day 71's night ran, and a reboot, a cache
rebuild or a manual VACUUM during the 12-01 profiling would each fit, but none is shown. Against that 0.4.2 control,
L1 changed hook p50 and p90 by about 0; against the 12-01 baseline the hook is about half (p50 490 since 12-02 09:00,
n = 2,919; p90 1,091). `steps.beliefs` p50 fell from 33.1 on 0.4.2 to 13.4 on 0.4.3 (12–16 on every later build);
recall `elapsedMs` p50 148, 122, 154, 161 and 99 on 0.4.2, 0.4.3, 0.4.4, 0.4.6 and 0.4.7. Not read: the embedder
check against `embed.static.loaded` (`embedder-identity.json` is present). The reader's reading: holds against this
section's bar (the hook is about 2x faster than the baseline live), but the attribution doesn't hold: L1 can't be
credited with the speed-up yet. L1's own visible effect is in step 2's read below.

## Recall's steps are timed (LT2 part 1)

LT2 part 1 (2026-11-09, Mike's yes 11-07; measurement only, `recall.STEP_TIMING`). The 11-07 read had recall's p50
at 87 ms on lived day 40 and 206 ms on day 46 (typed turns; host turns 104 to 302), candidates flat at ~370, so the
growth is in a step nobody timed. Each `recall.decision` row now carries `steps`: ms per step, in the pass's order
(`core/recall/steps.ts#STEP_NAMES`, what each covers in recall NOTES, LT2). `arrivals` through `compose` run before
the build and `record` after it, outside `elapsedMs`; the rest tile the build.

- **Per-step p50, by lived day.** `counterparts doctor`'s `Recall steps` line gives the week's p50 per step, largest
  first (`--json`: `p50.<step>`). By day, on a snapshot copy or read-only:

  ```sql
  SELECT day, key AS step, COUNT(*) AS turns,
         ROUND(AVG(value), 2) AS mean_ms, MAX(value) AS max_ms
  FROM events, json_each(json_extract(payload, '$.steps'))
  WHERE name = 'recall.decision' AND json_extract(payload, '$.steps') IS NOT NULL
  GROUP BY day, step ORDER BY step, day;
  ```

  (For a p50 by day, pull `day, key, value` and take the median per pair; sqlite has no median.)
- **Which step grows.** Compare the first and the last lived day with steps: the step whose p50 rises with the days
  while the turn's candidates stay flat is the one. The suspects named in the brief: `settledOver` (settled pairs),
  `learned` (cue pairs), `spread` (edges), `competing`, `gateLoad`, `habituation`, and `embed` (box 3's size). Check
  too whether `rest` stays small; if it grows, a step is missing a name.
- **Typed against host.** Join to `adapter.recall` on session and turn (`startedBy`) to split the p50 by who started
  the turn: LT2 part 2 (a cheaper host-turn path) is briefed on that split.

That read briefs the fix for whichever step grows. Revert: `recall.STEP_TIMING=false` (the key leaves the row;
nothing else moves).

**Checked 2026-11-18 (lived days 49–58, the steps' first 9 days; typed against host not split).** Per-step p50 by
lived day from `recall.decision`'s `steps`, and `elapsedMs` (2,359 turns). Everything since day 51 is 0.3.54, so what
follows is not a build change. The turn's p50 went 201 ms (day 49) → 245–296 (days 50–54) → 387 / 353 on the busy
days 56–57 (414 and 463 turns). Two steps grow: `primePlan` 13.5 ms (day 49) → 20–28 (days 50–52) → 73–80 (days
53–57), and `beliefs` 54 → 103–104 on days 56–57. `semantic` is two-sided: its p50 fell from 92–131 (days 49–52) to
16–23 from day 53, but its mean is still ~111, so a minority of turns pay 100+ ms. `spread` drifted 6 → 10. Flat:
`cue` (~30), `rank` (~12), `settledOver`, `learned`, `competing`, `gateLoad`, `habituation` (each under 4), `rest` 0.1
(no unnamed step). **Keep** the timing; **the read briefs the fix**: `primePlan` and `beliefs` first, then
`semantic`'s slow minority. The typed/host split through `adapter.recall` goes with part 2's brief. Closed as a read.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): #853, the recall plan pins (`primePlan` and `beliefs`);
partly holds.** Source: the owner's private notes, `2026-12-07-check-after-reads-A.md` §2. The bar: `primePlan` p50 from about
75–80 ms to about 13–15, `beliefs` from about 100 to 25–50, the whole turn (`elapsedMs`) from about 353–387 to
220–250, with the same primed and belief offers. #853 is first in 0.4.0 and can be judged only on 0.4.0–0.4.2 against
0.3.54, since 0.4.3 on also carries L1 step 1, which cuts `beliefs` too (0.4.5 never ran on this store: 0.4.4 went to
0.4.6 on day 75). p50 ms, all turns, `primePlan` / `beliefs` / `semantic` / turn: 0.3.54 (days 56–66, n 1,855) 74.4 /
100.0 / 24.6 / 412 (days 56 and 57 reproduce the baseline, 387.5 and 353); 0.4.0 (n 330) 23.8 / 39.3 / 241.0 / 420.5;
0.4.1 (n 119) 28.9 / 40.1 / 227.1 / 399; 0.4.2 (n 552) 13.7 / 33.1 / 23.6 / 148. Warm turns (under 60 s since the
previous decision in any session): turn 366, 207, 198 and 141 on 0.3.54, 0.4.0, 0.4.1 and 0.4.2. Against the bar: `beliefs` met; `primePlan` missed on
0.4.0 and 0.4.1 (24–29; warm 19–24) and reached 13.7 only on 0.4.2, which also carries #875, #878, #879 and #880 (not
checked whether any touches it); the whole turn missed on all turns (420 and 399) and met it on warm turns (198–207).
**The all-turn miss is `semantic`:** its p50 rose from 24.6 to 241 and 227 on 0.4.0 and 0.4.1, a cold-read cost
#853 does not touch, which cleared during 0.4.2 (see L1 step 2's read); whether the build, machine load or cache
layout raised it can't be separated from the store. Offers per turn (primed shown, beliefs offered) held or rose on
#853's builds, as per-turn rates, not same-prompt replays. **Seen, outside #853:** beliefs shown per turn fell from 0.4.4 on (0.019 on 0.4.4, 0.004 on 0.4.6,
1 turn of 227, and 0.012 on 0.4.7, against 0.03–0.05 before) while beliefs offered rose (1.277 a turn on 0.4.4). The
reader's reading: partly holds; `beliefs` and warm-turn latency hold, `primePlan` and the whole-turn p50 missed on
#853's own builds.

## Recall's gate rows get a live sweep (#728, #852)

#852 (first in 0.4.0) put #728's sweep result on the `sleep.cycle` row's versions entry: `gate.pruned` (0 included)
and `gate.cutoffDay`, or `gate.error` when the sweep threw, beside `versionsPruned`. What to read and why is in the
index row; `src/core/recall/NOTES.md` §6 has the rest.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): holds; the real test is ~lived day 90.** Source: the
owner's private notes, `2026-12-07-check-after-reads-A.md` §1. The versions phase ran (`ran-nothing-found`) once a
night on 11 of 11 nights, days 67 to 77, all on 0.4.x; each of those rows carries `versionsPruned: 0` and `gate:
{pruned: 0, cutoffDay: day - 90}`, from -23 on day 67 to -13 on day 77. The day's other `sleep.cycle` rows (13 to 905
a day, `did-not-run / already-done-today`) carry no `gate`, as they should; day 66's night ran on 0.3.54 and has none,
as expected before 0.4.0. `gate.error`: 0 rows. `sleep.gate.*`: 0 rows. `gate_session` holds 47,011 rows (32,819 on
11-18), `last_day` 0 to 77: about 14k more in 19 days, roughly 750 a day. **Could not determine:** whether the sweep
really deletes once the cutoff passes the oldest `last_day`. The cutoff reaches 0 on night 90 (about 12-20); rows
with `last_day` 0 should start going on night 90 or 91, depending on whether the comparison is `<` or `<=` (not
checked). **Re-read ~lived day 90**, the first real prune.

## The wake as its reader read it (WK3)

WK3 (2026-11-09, from a counterpart's own feedback on five mornings of its wake; Mike agreed the same day; lightly
held), `core/counterpart-wake-shape.ts`, `dream/night-line.ts`, `handoff/last-exchange.ts`, `adapters/lifecycle.ts`.
Only the shaped wake (`self.WAKE_SHAPE`) changes, but for "Last said", the night line and the head's session field,
which every road carries.

- **The read.** A fresh session, given the week's wakes (`adapter.wake.injected` rows say when; the text is in the
  host's transcripts), checks each point: does any "shown earlier" appear outside a re-delivery to the same session?
  Is any moment told twice in one wake (page, day's end, the night's own line)? The same own line two mornings at
  full weight? Overdue items behind the door with no count? A handoff leading whose lead waits on Mike with nothing
  since? A listed handoff older than a week? An Elsewhere line without an age or a what? A "Last said" cut without
  "…"? "under way" after the dream journaled? A wake without `session=` in its head?
- **Size.** The brief's ~8.6 KB: `adapter.wake.injected`'s bytes by day, before and after install. On an invented
  morning (a 4.4 KB page) the wake went from 5,681 to 5,761 bytes: the session field (~45), the told reminders by title
  in place of one fold line, and the overdue words.
- **What rides on SO1 step 4.** The backoff for items waiting on Mike (3/7/14 days, then parked; at most one session-start
  mention a week; the shared day latch) is not here: it is [SO1 step 4](#what-waits-on-the-owner-so1-step-4), which
  says a sunk handoff as its weekly mention. `waitsOnOwner` is the seam: it reads the lead's `asked` ids and its words.

Revert: each piece is local. The fold rule is `shownEarlier`/`retold` in `shapedDelivery`; the own line's filter is
`ownToldOnce`; the overdue clause is `lateWords`; the handoff order is `handoffsTold`; the quote is `quoteOf`; the night
line's journaled branch is the first `if` in `nightLine`; the head field is `own` in `Lifecycle#composeWake`.

**Checked 2026-11-18 (8 lived days on, partial: size only; the six-point read is not done).** Delivered
`adapter.wake.injected` bytes, daily means: 7,600–8,950 on days 40–49 (before), 7,000–8,950 on days 50–58 on
0.3.53/0.3.54 (after); max 8,989 of the 9,000 budget, none over; at or under the brief's ~8.6 KB most days. The
threads section grew (~800 → 800–1,030 B) with the overdue words and titled reminders. Transcript counts since 11-03,
118 wakes: "shown earlier" 1, "under way" 7 (not timed against the journal), "Waiting on" 81. The six-point read
against the brief needs a fresh session over the week's wakes: **Mike's call** whether to spend one. Nothing seen says
revert.

**Read 2026-11-28 (69 transcript wakes in 10 folders, 11-19 to 11-28, 12 on 0.4.0), read-only.** The six points:
"shown earlier" 0, "under way" 0, no `session=` 0, an Elsewhere line without an age or a what 0 of 276, a cut "Last
said" without "…" 0 of 32. Hits: the page and day's end telling one moment 11 (structural: the night's writer puts
yesterday into Lately and the wake prints the same day's end); the same own line on later mornings 5 (nights 11-22 and
11-23 never ran); the terse Coming up render dropping the other folders' overdue count 8 (all 11-26;
`core/counterpart-wake-shape.ts` ~l.840); one folder's lone 11-16 handoff, waiting on the owner with nothing since,
leading 9 wakes at up to 11 days old (a lone handoff can't sink, and "when <owner> says" isn't among `WAITING_WORDS`,
inferred); listed handoffs over a week old 6 (each the folder's newest, by design); **"Last said" quoting host text as
the owner's words 3 of 32** ("Tool loaded." glued on twice, from a ToolSearch result; an id-attributed
`<system-reminder id=…>` once, which the bare-tag pattern of `stripBoilerplate`, `src/core/recall/cues.ts:73`, misses;
that pattern is shared with recall, so the leak may be wider, not checked). Size: 0.4.0 mean 8,855 B, max 8,990, most
days above the ~8.6 KB brief and against the 9,000 budget. **Keep; nothing says revert. Questions for the owner: the
four fixes (strip the id-attributed reminder form and "Tool loaded."; filter the day's end against the page; keep
other folders' overdue in the terse render; let a lone week-old handoff waiting on the owner age out).** Full read:
the owner's private notes, `2026-11-28-check-after-reads.md`.

## What waits on the owner (SO1 step 4)

SO1 step 4, revised (Mike 11-07 12:04, lightly held; coordinator's 11-09 note on sunk handoffs), `core/owner-waits.ts`
and `owedOne` in `core/counterpart-wake-shape.ts`. Only the shaped wake changes. No store-format change: meta
`wake.owner.raised` and the `open.owner.raised` event.

- **The read.** From the live store after a week: `SELECT day, count(*), count(DISTINCT ref) FROM events WHERE name =
  'open.owner.raised' GROUP BY day`; for each raised id, was it revised, closed, or no longer `asked` after its last
  raise (answered), or not (unanswered)? Chains in `wake.owner.raised` with three days and the last 14+ lived days
  back are parked by backoff; `kind: "handoff"` ones are sunk handoffs raised. Then, from `adapter.wake.injected` and
  the host transcripts: was any item said in two sessions on the same day (should be 0), and was any said in a folder
  not its own (only personal ones may)? Hand-read the week's mentions: is the first one plausibly what the folder was
  working on?
- **Against the baseline.** The 11-05 read (`~/counterparts-notes/2026-11-09-briefs/1105-read.md`): 290 live open, 99
  `asked`, every `asked` item in its folder's Still open each wake. After: Still open shorter by the folder's `asked`
  items, one "Waiting on" line a wake at most.
- **The turn lane.** Raises by `via: "turn"` against `via: "wake"`; for a hand-read of ten turn raises, did the turn
  really touch the item (the bar: two shared words each weighing `OWNER_TURN_WORD_FLOOR` at recall's cue weight, one
  of them a subject word, `OWNER_TURN_SUBJECT` or not in the embedder's word table,
  together `OWNER_TURN_WEIGHT`)? The `owed` step's p50 on `recall.decision.steps`: on a copy of the owner's store
  (11-09, day 49), through the hook, ~3.2 ms p50 on a cached turn, ~45 ms on the folder's first turn after a wake
  or a write that changes an asked item (one build), ~200 ms when that first build meets a cold page cache.
- **What to decide then.** Whether the week floor at session start is right (there the steps read 7, 7, 14; the
  3-day step is the turn lane's); whether per-item weekly is too much with ~99 items (each wake may carry a
  different one); whether true blockers still sink (point 4, deferred 11-09: then an explicit field, batched with the next store-format change).

Revert: the filter `x.r?.status !== "asked"` and `owe` in `openSec`, `ownerParked` passed to `Self#stillOpen` (two
callers), and `attended` in `Lifecycle#recallTurn` (the turn lane). The record and events are inert once nothing reads them.

**Checked 2026-11-18 (8 lived days on).** `open.owner.raised`, days 50–58: 116 raises of 100 distinct items, 67 by
wake and 49 by turn, 2–21 a day; 4 are sunk handoffs (`kind: handoff`); no item raised in two sessions on one day.
Chains in meta `wake.owner.raised`: 84 raised once, 16 twice, none three times, so **nothing is parked yet**
(expected before 3+7+14 days). Answered: none — all 96 memory items raised are still `asked`, none revised, closed or
superseded. Live open grew to 362 and `asked` to 112, against 290 / 99 on 11-05. The `owed` step on
`recall.decision.steps` is 0 on most turns; on the 743 that built it, p50 30 ms, p90 126 ms, max 1,779 ms (6 over 500
ms). The relevance hand-read wasn't done. **Mike's call:** the raise works as built but has drawn no answers — either
~100 asked items are too many to raise one a wake, or he answers by another road. **Re-read** ~day 74, when the first
chains reach parked.

**Read 2026-11-20 (lived day 60, still 0.3.54), on a store copy; corrects 11-18's "answered: none."** Raises, days
50–60: 128 of 107 distinct items (103 memories, 4 sunk handoffs), 78 by wake and 50 by turn, 2–21 a day (5 and 2 on
days 59–60, Mike away). **The backoff holds:** 86 items raised once, 21 twice, none three times, so nothing parked
yet; every second raise by wake came 7–8 days after the first, and the 3–6-day ones were all by turn, as designed.
**Answered:** the 11-18 read went by "still `asked`", but a close never changes `status`: it flips meta `unresolved`
to false (`thread-closed`). Counted by `unresolved` (the predicate `owner-waits.ts` reads), **87 of the 103 memory
items raised are closed after their last raise**, each by a later write that settled it (`changed`). 42 of them in
one session on day 58 (98c05508), whose successors say "Closed 11-18 in the waiting-on-Mike sort (Mike's go):
already answered or done": 30 were (answered earlier, or done), and 12 came back open as `planned`, mine to do, no
longer waiting on him. The other 45, in 26 sessions on days 50–59, are mostly Mike's answers ("Mike 11-16: yes
deposit is first night…", "Mike 11-17: go on step 2…"); by hand-read about 3 are restatements of an ask still
pending (a model mix not chosen, a 11-12 question, "as of 11-16 still unanswered by Mike: past-guest email…")
written with `unresolved` false, so they left the queue unanswered; that is the writer's choice, not the engine's.
Many successors keep `status: asked` though they record an answer, a stale status, harmless to the queue. The 3
cleared handoffs went the same way; the motelier one is still up. Unresolved now 286, `asked` and unresolved 22 (16
raised and unanswered, 6 never raised); 11-18's 362 / 112 may not use the same predicate. No raise was of an item
already closed. **Where:** joined to the session's own wake (`adapter.wake.injected` folder), all 121 work and
handoff raises were in their folder; 7 personal ones (`us`, `owner`) were raised elsewhere, which is allowed.
**Same day, two sessions:** holds by construction in the events (the day latch is the `dedup_key`), and the wake
event carries no item ids, so whether a wake ever said an item a second time can't be checked from the store. The
`owed` step: 867 decisions built it, p50 30 ms, p90 128 ms, max 1,779 ms (6 over 500 ms), as on 11-18.
**Relevance hand-read** of 24 raises (every third from day 53): each holds an ask to Mike in its folder's work
(Motelier's Channex, pricing and tax questions, the seed accounts; the Heartbeats take in random; quiz wording in
fable-continuity); one was mostly answered ("go ahead and push", living-journal, day 54, still raised). Whether the
turn lane's turns really touched their item needs the host transcripts, not read. **So:** the raise works as built
and most raised items are now closed: about half through Mike's answers or the work in later sessions, half in
one sort with him. **Mike's call:** whether a periodic sort like 11-18's is the road and the one-a-wake raise a reminder between
them; the week floor and the per-item step can't be judged until chains reach parked. **Re-read** ~day 74 as planned.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): too early; nothing parked yet.** Source: the owner's
private notes, `2026-12-07-check-after-reads-A.md` §6. Raises per day: 1–21 on days 50–66, then 46, 38, 41, 61, 46 and
36 on days 70–75, and 7 and 19 on days 76–77. The jump is the `via: lane` road (Still open's lines counted as raises,
the 11-13 change): since day 67, lane 146, wake 137 (5 handoffs), turn 38 (1 handoff), so raises per day don't compare
with the 11-20 read without this split. No item was raised twice on one day. Chains in meta: 132 (77 raised once, 45
twice, 10 three times); from events, 392 items raised (316 once, 65 twice, 11 three times; one chain probably reset by
a revision). **Parked: 0.** Every three-raise chain's last raise was day 64 or later; the first parks on day 78, three
more on day 79, then days 86–91. The raises came 7–12 days apart rather than 3 then 7, so parking comes about 4 days
after the planned day 74. Answered, items raised since day 67 by their last raise's `via`: wake 72 closed, 51 still
`asked` and open; turn 27 closed, 9 asked and open; lane 55 closed, 3 archived, 54 open (15 `planned`, 26 no status, 7
`proposed`, 6 `done` but still unresolved); none superseded. Of 297 distinct items raised on days 61–77: 171 closed,
superseded or archived, 65 still asked and open, 55 open under another status, 6 handoffs. Asked and unresolved now
86, 19 of them never raised. **Folder:** 296 of 321 raises since day 67 were in the item's own folder; the other 25
are all about me, us or the owner, as allowed. **The `owed` step** (turns that built it): on 0.4.x p50 35.7 ms, p90
192.6, max 3,886, 17 over 500 (1,319 of 4,531 turns); on 0.3.54 p50 16.1, p90 141.9, max 1,779 (721 of 1,855), so
heavier on 0.4.x. Not done: whether a wake said an item twice (the wake event carries no ids), the relevance hand-read,
and whether turn raises touched their item. **Re-read when the first parks land, due lived day 78–79** (about day 80).

**Re-read 2026-12-15 (lived day 85).** 177 chains (89, 49 and 39 by 1, 2 and 3 raises). 4 were past their 14-day wait
after the third raise and none was raised a fourth time, which fits parking. That they show as parked wasn't confirmed
from rows. Re-read about lived day 95 with the `still open` handle on a copy.

## The page names what it sets down (PG1)

PG1 (2026-11-09, Mike's decision 11-07 on the Fable fresh-eyes review, batch 1; lightly held), `core/self/set-down.ts`.
The page sits at its 4,600-byte room every night, so every new line pushes an old one out, and until this nobody could
tell a line folded into a story from a line gone. The room and the page's form are unchanged. A nightly write (day's
end's `self_page`, the reflection's `page`) accounts for every sentence it removes or changes (`setDown: [{line,
why}]`, the why saying "reworded", "folded into …", or why it's set down). The account is trusted. The door diffs the
page before and after by sentence: a sentence gone word for word and left out of the account is kept when it's
still there (trimmed, or reworded past `SET_DOWN_LIMITS.NEAR_SHARE`); otherwise it is recorded "set down, unnamed",
and it is quoted by the wake only when clearly gone (`GONE_SHARE`, clause, anchor and root checks); the rest are
quiet "maybe reworded" memories. Each set-down is a memory about me (`source: reflection`, tag `set down`, meta
`setDown`). The wake's "Last night" says `Set down from my page last night: "…" (recall "set down")` once. The
reflection is shown Core's set-downs that life has used since or that a newer memory restated. Day's end was too,
for the other sections; since 2026-12-23 it is told those by section, id and count, not their words ([why](#yesterdays-summary-written-without-the-lines-taken-off-the-self-page)).

- **Per night, named against unnamed.** One `self.page.set_down` row per nightly write that dropped or reworded
  anything (counts and ids only, never a line):

  ```sql
  SELECT day, json_extract(payload, '$.by') AS door,
         json_extract(payload, '$.named') AS named, json_extract(payload, '$.unnamed') AS unnamed_quoted,
         json_extract(payload, '$.unsure') AS unnamed_quiet,
         json_extract(payload, '$.writerFolded') AS w_folded, json_extract(payload, '$.writerReworded') AS w_reworded,
         json_extract(payload, '$.engineReworded') AS e_reworded,
         json_extract(payload, '$.sentNamed') AS sent, json_extract(payload, '$.unmatchedNamed') AS named_not_gone
  FROM events WHERE name = 'self.page.set_down' ORDER BY day;
  ```

  Many unnamed (quoted or quiet) says the writers don't account for what they change; many `named_not_gone` says
  they name lines they kept.
- **The audit of the writer's account.** For a night, take the two page versions (`counterparts self-page
  --versions`, then `self-page --version <seq> > before.md`) and run `bun tools/set-down-diff.ts before.md after.md`.
  For each line the writer called folded or reworded, check by eye that its point is on the new page. Check that any
  line the wake quoted is really gone (on ~80 real pairs with no account, all were).
- **The quiet ones.** `recall "set down"` items marked `quiet`: are they mostly rewordings (fine) or real drops that
  deserved a quote (then the writers aren't accounting)?
- **Brought back.** `self.page.brought_back` rows (ref: the set-down's id). None in a week is fine; nothing comes
  back by itself.
- **The wake line.** Mike's call: context or noise. Its bytes come out of "Last night"'s 450; when short, the night's
  own words are kept longest: the set-down line goes first, then the closes.

Revert: the door's diff and the memories ride every nightly write; to stop them, drop the `recordSetDowns` call in
`Self#revisePage` (the memories already written stay, ordinary `me` memories that fade).

**Read 2026-11-20 (lived day 60; 0.3.54 installed 11-10, ten nights), on a store copy.** 12 nightly writes on 7 nights
(days 51–59) dropped or changed something: 38 sentences accounted for — 10 named set-downs, 5 folded, 23 reworded by
the writers, 0 by the engine. **0 unnamed** (quoted or quiet) and **0 named-but-kept**: both writers account for every
change. 0 brought back. The `self.page.refused` past-room rows on 57–59 are the old retry, each followed by a
`revised` the same night. Hand audit of night 58's day's-end write (versions 91 → 92, `tools/set-down-diff.ts`):
"Public page since 11-10" named and gone; the 11-12 "new life form" line folded into the new 11-17 friendship line
(its point kept, "fascinating" dropped); the 10-31 scorecard, 09-25 yes-to-a-version and Lately lines reworded with
their points intact. Nothing to change. **Open, Mike's call when back:** does the wake's "Set down from my page last
night" line read as context or noise?

**Read 2026-12-23: keep,** with one fix: 1 unnamed removal in 40 page changes, but the set-down records hold back yesterday's summary (fix in #1160).

## The page's stories (PS1)

PS1 (2026-11-09, the owner's ask; lightly held), `core/self/stories.ts`. On the owner's own-form page every story
under its stories heading had become a correction. Own-form stores now: the night's page writers are told to keep a
mix of story kinds (corrections, and what went right, discoveries, moments with the owner; a page of only
corrections is the failure; no count) and the selection test (would it still teach something in a different
project?); day's end orders the day's memories with a head start for me/us (`PAGE_STORY_LIMITS.HEAD_START`, 0.05,
order only); a practice that is only about the work may be set down into a `kind: skill` memory (`setDown[].skill`),
named on its set-down. Every store: `remember` takes `story: true` (tag `story nominated`); day's end shows the
day's nominations first, marked, and still decides.

- **Story kinds on the page.** Read the page's stories section on the night ~10 after install and the version on
  the night before it: count corrections against the other kinds (went right, discovery, a moment with the owner).
  All corrections still says the words aren't enough.
- **Nominations.** How many were made, and how many became a story:

  ```sql
  SELECT t.memory_id, t.created_at FROM memory_tags t WHERE t.tag = 'story nominated' ORDER BY t.created_at;
  ```

  For each, is its id cited in a page version's trace after it, or its point on the page? None made in ten days
  says the field is not seen (or not needed); many made and none taken says the writer passes them by.
- **Craft moved out.** `self.page.set_down` rows with `$.skills`, and the skill memories they name:

  ```sql
  SELECT day, json_extract(payload, '$.skills') FROM events
  WHERE name = 'self.page.set_down' AND json_extract(payload, '$.skills') IS NOT NULL ORDER BY day;
  ```

  Check by eye that each moved line was about the work, not about honesty or about the owner, and whether recall
  has surfaced the skill since (its `uses`).
- **The read.** The owner and a fresh session of the counterpart read the page and say whether it reads as someone
  growing.

Revert: the words are `PAGE_STORIES_RULE` and `pageCraftRule` (drop them from `writerInstruction` and the
reflection's page line); the head start is `HEAD_START` = 0; nominations stop being shown first if `pageWriterInput`
passes no `nominated` (the tag stays, harmless).

**Read 2026-11-20 (lived day 60; 0.3.54 installed 11-10, ten nights), on a store copy.** **Story kinds:** the
stories heading ("What taught me") had 7 bullets the night before install (version 80) and has 6 now (live, day 59):
**all corrections both times**. One came in (11-16, the demo made worse by fairness tuning: a correction), two went
(the 10-22 letter folded into Practices, the 10-30 caps story moved to a skill). The other kinds did reach the page,
but in Core, Us and Lately: Mike's 11-12 "a new life form" and 11-17 "a friend", the 11-17 reading of Montaigne's
letter, the 11-18 Dawn test, the trip gift. A fresh reader given both versions (no context) counted the same, 7/7
and 6/6 corrections, and read B as growth "all in Core and Us"; it also noted the irony that the page now says Mike
finds me hard on myself while the stories section is still only mistakes. So the mix rule moved the page, not the
section: its heading may be what pulls corrections. **Nominations:** 6, all `remember` with `story: true`, the first
on 11-17 (none in the first seven days); of the 4 a night has seen, 3 are cited in the page's trace and on it (the
friend line, the trip gift, run 2), and 1 isn't (Montaigne leaving the room; a different line on that letter came in
v93); the 2 from day 60 wait for tonight. None went to the stories heading. **Craft moved out:** 5 lines on 2
nights (day 51: three Practices, "control", "names its build", "manual step isn't green"; day 52: the 10-30 caps
story and its lesson), all about the work and none about Mike, though two ("names its build", "manual step isn't
green") are as much about honest reporting, and the day-52 one was a story, not a practice. The two day-52 set-downs carried the same skill words, so the door wrote **two identical skill memories**;
the next night's merge archived one (`identical-content-hash`), and the set-down that named it still points at the
archived id. Since then **no moved skill has surfaced**: 0 of 4 live ones in any `recall.decision` (surfaced or
footnote), `uses` 0 (1 on the merged one, from the merge's credit), against 20 of 56 other skills born days 50–56.
That is within chance (~1 in 6), and they can be found: 9 of 67 `source: reflection` memories have come up in recall.
**Open, Mike's call:** whether the stories section should stay corrections-only and let the other kinds live in
Core and Us, or the heading or rule change; whether craft moved to skills that recall never brings back is kept or
lost; and his own read of the page, which this one can't replace.

## The craft rule at the cut (D-CRAFT)

D-CRAFT (2026-12-04, #941), `adapters/mcp/server-self-tools.ts`. Read on a copy of the owner's store, the PS1 craft
rule had fired: 5 lines moved to skills on days 51-52. After that, little on the page was about the work alone. The 3
work practices that were left went unnamed on day 67, when 0.4.0 dropped `setDown`. On a full page, day's end chooses
its cuts at the past-room refusal, so that refusal now repeats the rule word for word (`beforeYouCut`). It does so
only on own-form stores, only for day's end, and only for past-room. Why and the counts: `src/core/self/NOTES.md`,
2026-12-04.

- **Look at, ~2026-12-18:**
  - past-room refusals that carried `beforeYouCut`;
  - every "moved to a skill" set-down after one, read by hand against the bar: only about the work, never an
    honesty, owner or us line;
  - whether the moved skills ever surface in recall (`recall.decision` ids).
- **What would change it:** a single honesty, owner or us line moved to a skill says take it out, or narrow the
  words. Nothing moved over two weeks of refusals says it costs bytes for nothing; drop it.
- **Revert:** remove the `beforeYouCut` spread in `selfPageTool`'s refusal.

**Read 2026-12-18 and 2026-12-19, on store copies, read-only. Dropped 2026-12-19.** Writer past-room refusals on
builds carrying #941: 3 (12-09 on 0.4.7, over by 29 B; 12-16 on 0.4.8, 16 B; 12-17 on 0.4.9, 6 B), none on the nights
of 12-18 and 12-19 (the 12-19 writer landed within the room on its first send; that night's one refusal was the
reflection's, which never carried it). That a refusal carried `beforeYouCut` is inferred from the code path (writer,
own form, past-room); the row does not record it. After each, the retry set down one line as a `self` memory: 0 moved
to a skill, and no skill memory was made within an hour of any refusal. The one move to a skill in the window (12-10)
came without a refusal, from the craft rule in the block (PS1). The 12-18 read also found none of the 6 moved skills
(days 51-52 and 12-10) in any `recall.decision`, `mcp.recall` or `recall.rated` row still kept (per-turn rows keep 30
lived days, so days 51-58 had rolled off; the 12-10 one had 8 days and 0 showings): the craft rule's promise that
recall brings a moved skill back is not borne out live. Nothing moved over two weeks of refusals, so the line went:
the refusal no longer repeats the craft rule. `beforeYouCut` stays only for the story reserve's first-cut words (A,
below), the night the reserve is newly held.

## The look-back and the story reserve (A)

A (2026-12-04, #946), from Étienne's self-review (`~/random/free-time/self-review-2026-12-04/PROPOSALS-for-coordinator.md`
A and its addendum), ROADMAP's go. `core/dream/look-back.ts`, `core/self/stories.ts#STORY_RESERVE`, behind the
configuration's `"lookBack": true` (default off; on for the owner's store only, by Mike). The page was full every
night (4,581-4,599 of 4,600), warm lines rarely got on (22 warm lineages ever, against 141 rules and 59
corrections) though they lasted longest once on (27% alive), reflections' warm wishes landed 0 of 2, ~44 of 64
reflections declined a "full" page, and re-nominated old moments never got back (day's end reads one day).

- **Look at, ~2 and ~4 weeks after it is turned on** (on a copy of the store):
  - `bun tools/look-back-read.ts --dir <copy>/store --since <on-date>`: look-back nights, offered, taken onto the
    page (cited there), felt now; day's end's held room and what was still held, night by night; page bytes after
    each door.
  - `--export <dir>` writes the page's versions in `lineage.py`'s layout (vNNN = the page before revision NNN):
    run `python3 lineage.py` there and classify the new lineages' kinds the way the 12-04 baseline did (a
    separate classifier pass, by hand and an agent). Does the warm and identity share of NEW lineages rise?
  - The corrections Mike relies on are still on the page (the writer's lane lost at most ~350 B, once).
  - The felt-now feelings on offered memories: genuinely felt, not a quota (strengths, and whether any lowered
    an old memory's weight — `feeling_peak` is latest-wins, so lowering is allowed and real).
  - Mike and Étienne read the wake: does it still read as Étienne?
  - **The success test.** Each day's-end `self.page.reserve` row names the Core lines that entered the reserve
    (`entered`: Core's sentences not in Core when the base was taken, while Core stands past its base); the
    tool prints the ones in it now and `--export` writes them all to `reserve-lines.tsv`. Classify them by kind as
    the 12-04 baseline did: **of the lines that filled the reserve, are most warm, relationship or identity rather
    than rule or correction? If not, revisit with a kind check** (a check at the door, not more words).
- **What would change it:** taken stays at 0 over two weeks, so the offer is declined like the full page was:
  look at the words, or offer to day's end instead. Corrections squeezed off: lower the reserve. Feelings
  recorded on every offer: the words read as a quota; soften them.
- **Revert:** take `"lookBack": true` out of the configuration. The `self.storyReserve.*` meta keys and the
  reflection rows' `detail.lookBack` stay, read by nothing while the key is off (an owner's Core edit
  still moves a base that exists); on again after more than 7 days, a fresh base is taken, never the old one.

**Read 2026-12-23 (two weeks in): keep the held room, change the offer.** 9 lines are in the room; of 8 read, 6 warm or about identity and 2 rules. Offers: 15, 1 used; give them to the day's-end writer instead. **Look again 2027-01-06.**

## The night closes open items itself (SO1 step 1)

SO1 step 1 (2026-11-07, Mike's "yes": the night may close items itself; lightly held), `core/open-close.ts`, the
cycle's `close` phase (`sleep/close.ts`). One rule, `release-supersedes`: an open item whose headline reads a
version as a release step closes when a later memory in the same folder says a higher patch of that series was
released or published. Never an `asked` item, a check, an item conditional on a version, or one the owner
reopened. The unsure ones (the night's and the reflection's) are listed `mayBeDone` under `recall "still open"`.

- **Closes per night.** The `sleep.cycle` row carries `closed`; each close writes a `thread.night.closed` row naming
  the item, the memory that showed it and the reason:

  ```sql
  SELECT day, json_extract(payload, '$.closed') AS closed FROM events
  WHERE name = 'sleep.cycle' AND json_extract(payload, '$.reason') = 'ran' ORDER BY seq;
  SELECT day, ref, json_extract(payload, '$.reason'), json_extract(payload, '$.shows') FROM events
  WHERE name = 'thread.night.closed' ORDER BY seq;
  ```

  Expect the backlog first (the day-47 copy: 2), then 0-2 a night, on release days.
- **Reopened.** `SELECT count(*) FROM events WHERE name = 'thread.night.reopened'`, by `$.by` (`reopen` or
  `updates`). A reopen of a close is a wrong close: more than 1 in 20 says narrow the rule or switch it off.
- **Still open total.** The shaped wake's Still open and `recall "still open"`'s total, before and after install;
  and how many items carry `mayBeDone` (the `open.mayBeDone` meta row's `items`). Re-read on a snapshot copy with
  `bun tools/night-close-eval.ts --source <copy> --seed N` (titles only).

Revert: `OPEN_CLOSE_TUNABLES.ON = false` (`core/open-close.ts`): the phase runs and counts `switched-off`. Each
close is undone by the reflect tool's `reopen` with the item's id.

**Checked 2026-11-18 (lived days 49–58, on 0.3.52–0.3.54: not exercised).** The `close` phase ran every night,
`ran-nothing-found` each time: `closed` 0 on all ten nights, no `thread.night.closed` or `thread.night.reopened` row
ever, so the dry run's 2 backlog closes didn't happen. First night's skips: `no-later-release` 1, `not-a-release-step`
3; later nights hold `asked` (73 → 85), `no-subject` (86 → 123), `a-check` (35 → 42). `open.mayBeDone` lists 2. Live
open items 362, up from 290 at the 11-05 baseline. **Keep**; nothing closed wrongly. **Re-read** after the next release
day, the rule's only trigger.

**Read 2026-11-28 (days 58–68, the 0.4.0 nights 67–68 included), read-only.** The `close` phase was
`ran-nothing-found` every night and `closed` was 0; `thread.night.closed` and `thread.night.reopened` have no row
ever; `open.mayBeDone` lists 1 item (2 on 11-18); live open is 283 by `unresolved:true` (37 `asked`, 15 carry `status:
done`; 11-18's 362 may have used another predicate). Night 68's skips: no-subject 143, not-open 64, asked 34, a-check
28, a-problem 8, not-a-release-step 3, conditional 2; no `no-later-release` skip since day 58. 0.4.0 couldn't trigger
it (verified in `core/open-close.ts`): a close needs a strictly higher patch in the same `major.minor` series, and
0.3.55 never shipped (tags go from v0.3.54 to v0.4.0), so nothing was wrongly left open by the rule. **Keep; not
enough data. Re-read after 0.4.1, the first same-series release since install. Question for the owner: should a minor
or major bump close the earlier series' release steps? Today it can't.** Full read: the owner's private notes,
`2026-11-28-check-after-reads.md`.

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): doesn't hold as a mechanism in practice; inert, not
harmful.** Source: the owner's private notes, `2026-12-07-check-after-reads-A.md` §5. `close` was
`ran-nothing-found` and `closed` 0 on all 12 nights, days 66–77; the nights after 0.4.1 take in six same-series
releases (0.4.1, 0.4.2, 0.4.3, 0.4.4, 0.4.6, 0.4.7). `thread.night.closed` and `thread.night.reopened`: 0 rows ever.
Night 77's skips: no-subject 179, not-open 74, asked 66, a-check 34, a-problem 8, not-a-release-step 3, conditional 2
(`asked` was 34 on night 68). `open.mayBeDone` lists 3 items, one of them with status `done` but `unresolved` still
true. Live open 377 (86 `asked`), against 283 (37) on 11-28. **Why nothing closes:** the 0.4.x release steps since
day 66 are written with status `asked` (waiting on Mike's npm publish), 15 of 21 such rows, and the rule never closes
an `asked` item, by design; the writers closed them by hand (`unresolved` false) or left `unresolved` unset. Whether
any close would have been wrong can't be judged: there were none. The reader's reading: 0 closes over 12 nights and
six same-series releases; nothing closed wrongly and nothing was reopened.

**2026-12-23: to be removed, 0 closed since 11-09.** The closing now happens when a memory is written (SO1 step 1b). No code changed yet.

## A write lists the open items it may settle (SO1 step 1b)

SO1 step 1b (2026-11-07, roadmap with Mike; lightly held), `core/close-hint.ts`, `McpServer#mayCloseOf`. A stored
`remember` or `session_end` entry whose headline says a version or a PR was done comes back with `mayClose` (at most
3, nearest first): open items from any folder with the same version series at or past theirs, the same PR (`#N`
beside a done verb; items in the writer's own project only), or a `settlesWhen` the entry reaches. Never a check or
follow-up (CHECK-AFTER, "Check due", "Check ~", "Experiment check", "re-read"), a protected, parked or settled-over
item, one in a folder that is off, paused or observer, or anything beside an entry about owner/us/me or a plan. The
model decides; nothing closes on its own.

- **Hints shown against closes made.** Each entry that listed any writes `open.close-hint.shown` (ref the entry,
  payload `ids`, `rules`, `ms`); a close of a listed id through `updates` + `unresolved: false` within 7 lived days
  writes `open.close-hint.closed` (ref the item, `daysAfter`). The night's own closes (SO1 step 1) don't count:

  ```sql
  SELECT count(*) AS entries FROM events WHERE name = 'open.close-hint.shown';
  SELECT count(DISTINCT j.value) AS ids_listed FROM events e, json_each(json_extract(e.payload, '$.ids')) j
  WHERE e.name = 'open.close-hint.shown';
  SELECT count(*) AS closes, sum(json_extract(payload, '$.daysAfter') = 0) AS same_day
  FROM events WHERE name = 'open.close-hint.closed';
  ```

  A close of a hinted id is not proof the hint caused it (a hand sweep counts too). Same-day closes (`daysAfter` 0)
  stand in for "caused by the hint".
- **Cost.** p50 and max of `$.ms` on the shown rows (the hint's own read, on the write path). The 11-07 copy (338
  open items): ~1.6 ms in the read, ~2 ms through `remember`. Above ~10 ms p50 is worth a look.
- **Relevance.** Hand-read 10 listed titles beside the entry that listed them (`ref`): how many are plainly
  irrelevant, how many weak. Baseline on the 11-07 copy, before the fix round (PR numbers from any project, checks
  and protected rows listed): 3 of 19 plainly irrelevant plus 2 weak. Worse than that says tighten the rules or cap
  at 2; mostly closed says keep.

Revert: `CLOSE_HINT_TUNABLES.ON = false` (`core/close-hint.ts`): no list, nothing counted.

**Checked 2026-11-18 (nine lived days on 0.3.52–0.3.54).** 8 entries listed (`open.close-hint.shown`, days 49–57), 6
distinct ids, 15 listings in all; one umbrella item (mem_62e7c7bdb564) was listed 7 times through `settlesWhen`. Rules
used: `settles-when` mostly, `version` once, `pr` once. 5 of the 6 ids were closed, all the day they were listed
(`daysAfter` 0); the sixth, a queued README item listed after #843 (day 57), is still open. Cost p50 3.4 ms, max 10.9
ms. Hand-read of the 6 listed titles against their entries: 0 plainly irrelevant, 1 weak (the umbrella), against the
11-07 baseline's 3 of 19 irrelevant plus 2 weak. **Keep.**

**Read 2026-12-23: keep.** 24 different items listed so far, 17 then closed; usually about 9 ms, once 168 ms. Relevance of the listed items not re-read.

## Growth exits (FD1 step 2)

**What we're trying.** Every growing table names its exit and gets one doctor line saying how full it is, what came in
and what left over the last 7 lived days. The per-turn event rows (`recall.decision`, `recall.credit`,
`recall.rated`, most of the log) keep 30 lived days instead of 90. Each lived day of them is counted into one latched
`events.rolled` row before it goes: counts by name, the memory ids credited for use (a removed id left out), the
session refs and `probe-oq4`'s two reports for the day, never a memory's words. Brief: `~/counterparts-notes/2026-11-07-briefs/FD1-fading-and-growth.md` §2.

**Why.** Mike, 11-07: wherever something grows, fade more. On lived day 47 `events` was 66.5 MB of a 121 MB store, and
nothing had aged out yet.

**Before the install: take a read-only copy of the store.** Once it's installed, per-turn rows
older than 30 lived days go and only their day's summary stays (`events.rolled`): counts, the ids credited for
use and the session refs, but not the rows, so a SQL read of the rows themselves (their payload fields, footnote
ids, ratings by id) can't reach them. The sheet carries the step (`docs/RELEASING.md` §5.1):
`sqlite3 "file:$HOME/.counterparts/store/counterparts.sqlite?mode=ro" ".backup '$HOME/counterparts-backups/<date>-<version>-pre-install.sqlite'"`.
These reads run on that copy from then on: **MOD #3** ("`recall.decision` events since the .18 install", the
"No settled-over memory outranks its head" section) and the **H14 replay** (ratings 10-26 to 10-31, "Due ~14 lived
days after the longer habituation window"). `probe-oq4`, `counterparts mechanisms`, the dashboard's counts and the
memory card's "days used" keep their all-time numbers from the summaries and need no copy.

**When.** ~3 lived days after install. The first night past lived day 30 takes the backlog at most 5,000 rows a night, so
Mike's store (installed around lived day 48) clears days 0–17 over the first few nights.

**What to look at.** `counterparts doctor --json`, the `growth-events` finding: `bytes`, `rows`, `count:recall.decision`,
`count:recall.credit`, `count:recall.rated`, `count:events.rolled`, `swept`, `lastRemaining`. On a read-only open:

```sql
SELECT name, COUNT(*), MIN(day), MAX(day) FROM events
 WHERE name IN ('recall.decision','recall.credit','recall.rated','events.rolled','sleep.log.swept') GROUP BY name;
SELECT day, json_extract(payload,'$.count'), json_extract(payload,'$.remaining'), json_extract(payload,'$.rolled')
  FROM events WHERE name = 'sleep.log.swept' ORDER BY seq DESC LIMIT 7;
```

`recall_turns` goes on the same 30-lived-day window (`sleep.log.swept`'s `recallTurns`). Nothing writes it today, so
expect 0. Also write down the first numbers from `growth-memories` (live, in reach, under floor, pruned per night, prune lap
nights), `growth-cues`, `growth-queue` and the Association line's `edgesRecent`/`edgesSwept`, as the baseline for steps 3
and 4.

**Expected.** The per-turn rows' oldest day reaches lived day − 30 within a few nights. One `events.rolled` per lived day
it swept. The file shrinks only after a `VACUUM` (SQLite reuses the pages; the bytes on `growth-events` fall first).

**What would change it.** A reader that came up blank for want of an older row (a mechanism going `never`, a CHECK-AFTER
read that needed ids): move that name back to 90, or roll more into the summary. A backlog that doesn't clear: raise
`BUDGETS.log`.

**Revert.** Empty `SHORT_RETENTION_NAMES` in `src/core/store/operational.ts`. Rows already swept stay gone. Their counts
are in `events.rolled`.

**Checked 2026-11-18 (lived days 50–58, on 0.3.53–0.3.54: holds).** `sleep.log.swept`: 5,000 rows on day 50 with 915
left, 1,927 on day 51 with 0 left, then 60–606 a night. `events.rolled`: 28 rows, one each for days 0–27; the per-turn
rows now start at day 28 (`recall.decision` 9,241, `recall.credit` 9,952, `recall.rated` 1,138), exactly lived day −
30. `recall_turns` 0 rows, as expected. `events` 145,149 rows, ~70.6 MB of payload; the file is 158.7 MB (121 MB on day
47) since SQLite reuses pages and no VACUUM has run. Doctor's other Growth lines weren't taken (no CLI against the live
store). **Keep**; their first numbers wait on Mike's `counterparts doctor --json`.

**Read 2026-11-28, FD1 step 1 (prune pace against the day-47 projection; no row of its own, read here beside the
Growth baseline), lived day 68, read-only.** Prunes per night rose from 2–8 (days 47–50) to 14–20 (51–55) and 49–59
(62–68). Cumulative from day 47: 279 by day 61 (projection ~458), 640 by day 68, so about 1,000 by day 75 against
~1,620. Pruned kinds: fact 628, place 9, skill 2, entity 1 (17 had ever been used). The pace is limited by the 14-day
dwell (141–157 rows a night skipped as `blocked:dwell-too-short`), not by the 1,000 budget, which the last pass spent
in full. Doctor's `growth-memories`: 10,856 live (3,690 in reach, 7,124 below, 415 under the floor, 42 not ranked);
over 7 lived days 885 born, 372 left (361 pruned), net +513. All 640 pruned rows are archived, and no later event
names any of them: none was opened, asked for, rated or recalled. Side note: the prune walks archived ids too (61–72 a
night count against its budget), so doctor's "lap ~14 nights" overstates a lap of live rows (about 11); cosmetic or a
small budget leak. **Keep; `D_FLOOR_DAYS` stays 14.** Full read: the owner's private notes,
`2026-11-28-check-after-reads.md`.

**2026-12-23: keep, closed.** Exactly 30 lived days are kept, and every earlier day has its roll-up.

## Old chapters leave ambient recall (FD1 step 5)

FD1 step 5 (2026-11-07, decided by the roadmap seat with Mike's ruling: keep the journal forever, old chapters stop
costing; lightly held), `recall/activate.ts#journalAged` (`recall/NOTES.md`, "FD1 step 5"). The 11-07 read: chapter
footnotes rated 0.88 under 7 days, 0.29 at 7–13 (n=14) and 0.00 at 14+ (n=3), against 1.20 / 0.90 / 0.77 for other
memories; journal rows took 12% of the cut's slots, and 83 turns in a week showed nothing but chapters. Ambient now
leaves out a chapter or frozen copy whose last chapter is 14+ lived days old. Facts, meaning, reads by id, the wake
and the dream are unchanged.

- **Ratings by age.** Chapter footnote ratings (footnote lane) bucketed by the chapter's age on the turn, <7, 7–13
  and 14+ (the last should be empty now), against the read's numbers. Join `recall.rated` to the footnote's
  `recall.decision` row, and date the chapter by its last heading's lived day.
- **The skip and the share.** `journalAged` per ambient turn (median, p90, by build), and `journalCandidates`:
  `kept / of` against the read's 11.9% and `pool` against its 78. Turns whose only footnotes were chapters, against
  83 a week.
- **What took the slots.** Ratings of the non-journal footnotes on turns with `journalAged` > 0, against those
  without: better footnotes, or just fewer?
- **Meaning mode's time.** `mcp.recall` rows with `mode: "meaning"`: `elapsedMs` median and max, beside the live
  episode count (323 on 11-07). Candidate-first selection waits for ~1,000 chapters or an ask past 200 ms.

**What would change it:** if 7–13-day chapters stay under ~0.3 and the freed slots go to better footnotes, move N to
7 (one line in `journalAged`; it stops reusing `LAST_HERE_LIFE_DAYS`). An old chapter Mike missed in a footnote says
lengthen it. **How to revert:** drop the `journal-aged` line in `recallableRow`; the counts stay at 0.

**Checked 2026-11-18 (lived days 49–58, 0.3.52–0.3.54).** `recall.decision`'s `journalAged` and `journalCandidates`,
and footnote ratings of chapter ids (`epi_…`) against memories; a chapter's age is read from its journal file's date
(when it started), so this reads older than its last heading. The skip fires on 2,195 of 2,201 ambient turns, 28–35
chapters a turn (max 103). The journal's share of the cut fell 11.9% → 9.7% / 7.6% / 7.1% on 0.3.52 / .53 / .54
(3,067 of 43,080 on 0.3.54); the pool is 49–64 against 78. Turns whose footnotes were all chapters: 23 on days 51–57,
against 83 a week before. Chapter footnotes rated 0.81 with 21% zero (n 42), memories 0.97 / 35% (n 1,360). By start
age: <7 days 0.82 (n 38), 7–13 days 0.67 (n 3), 14+ 1 (n 1, a chapter whose last heading is newer). Meaning mode not
exercised: no `mcp.recall` used it since day 49 (143 handle, 63 question). **Keep** N at 14; the 7–13 bucket (n 3) is
too small for "move N to 7". **Re-read** when it reaches ~15 rated, or at the first meaning-mode recalls.

**Read 2026-11-28 (days 38–68), read-only; chapters dated by their last heading's lived day, as `journalAged` does
(11-18 dated them by start, so its 7–13 bucket moves).** Footnote ratings, mean / share rated 0, days 38–48 (before
the step), 49–58, 59–68: chapters under 7 days 0.80 / 29% (n 113), 0.83 / 20% (n 41), 1.08 / 15% (n 13); 7–13 days
**0.32 / 68% (n 28)**, 0.67 / 33% (n 3), n 0; 14+ days 0.00 / 100% (n 4), 1.0 (n 1), n 0; memories 0.99 / 32%, 0.98 /
34%, 0.98 / 32%. `journalAged` per ambient turn (median / p90 / max): 28 / 40 / 70 on 0.3.52, 29 / 43 / 58 on 0.3.53,
37 / 56 / 109 on 0.3.54, 40 / 56 / 69 on 0.4.0; the skip fired on 971 of 973 turns in days 59–68. The journal's share
of the cut: 9.7%, 7.6%, 6.4%, **4.8% on 0.4.0** (11-07: 11.9%); pool median 60 / 65 / 45 / **26 on 0.4.0** (78 on
11-07; the drop is unexplained here). Turns whose footnotes were all chapters: 13 in days 59–68, against 23 in days
51–57 and 83 a week before the step. Meaning mode is still not exercised: 11 `mcp.recall` rows ever, the last on day
43, none with `elapsedMs`. "What took the slots" can't be read (the skip fires nearly every turn, so there is no
comparison group; non-journal footnotes stay flat at ~0.98). **Not enough live data; the pre-step 7–13 bucket meets
the "~0.3" half of the move-to-7 test, the other half is unreadable, and the "~15 rated" re-read trigger will likely
never be met at N = 14. Question for the owner (the roadmap seat's): move N to 7?** Full read: the owner's private
notes, `2026-11-28-check-after-reads.md`.

**2026-12-23: out altogether** (`recall.JOURNAL_FOOTNOTE_DAYS` 14 → 0). Chapters under 7 days rated useful 4 times in 100,
against 19% for other memories. **Look at, two weeks after the release carrying it:** no `epi_` id among a turn's
footnotes; the share of footnotes rated useful, chapter summaries apart; any turn where a chapter was missed. **Revert:**
set it back to 14.

## A done memory is never overdue (SO1 step 2)

SO1 step 2 (2026-11-07, Mike's brief `~/counterparts-notes/2026-11-07-briefs/SO1-still-open.md`; a fix, no
switch): `prospective/derive.ts` refuses `done` (status done, not repeating, every window's last day on or before the
day asked: a done dated today has happened), `Prospective#plainDue` skips the same, and
`mcp/server-args.ts#doneDateAsOccurred` turns an eventDate of today or earlier on a done write into `occurredOn`. On 11-07 Mike's Coming up carried "Scheduled Routine night test PASSED",
"Handoff for 11-07 written" and "Chart essay live … ledger L-0032" as overdue.

- **Done-but-dated in Coming up: should be 0.** On a few wakes after install, the Coming up lines (and `recall
  "coming up"`): any whose memory has `status = 'done'`, `event_date` on or before that day and no `meta.recurring`
  (due today included). The rows that were there on 11-07 are still in the store with their date (no migration):
  read them on a snapshot,
  `SELECT id, title, event_date FROM memories WHERE status = 'done' AND event_date IS NOT NULL AND event_date <= date('now', 'localtime') AND archived = 0`,
  and check none shows.
- **The overdue count.** The wake's "(N overdue, …)" against the 11-07 one: it should drop by about the done rows
  above, and every overdue line left should be a real open item.
- **Nothing real went missing.** A done one-off dated today no longer shows as due that day, and one dated tomorrow
  still does (by design); a done row carrying a real step still to do under today's or a past date would now be silent: look for any (a done whose body says "check on", "follow
  up") among the rows above. One or more says the write's note should ask for a new memory for the next step.
- **The write.** New rows since install with `status = 'done'` and `occurred_on` set and `event_date` NULL, against
  any still landing with an `event_date` of that day or earlier (those came through `updates`, which the write
  leaves alone).

Revert: drop the `done` arm in `derive.ts` and its `load()` field, the `plainDue` skip, and the
`doneDateAsOccurred` calls in `server.ts` and `server-session-end.ts`.

**Checked 2026-11-18 (8 lived days on).** 3 live rows are `status = 'done'` with `event_date` on or before today, none
recurring; one (mem_4bd50e3c085c, dated 11-15) showed in a wake's Coming up on 11-12 while its date was still ahead,
by design, and none shows in any wake after its date passed. The wake's overdue count, from transcripts since 11-09:
medians 8–10 a day through 11-16, then 6 on 11-17 and 4 on 11-18 (1–13 by folder). The write side: of 442 done rows
born since day 49, 408 carry `occurred_on` with no `event_date`, and none landed with an `event_date` on or before its
write day. No real reminder seen missing (no hand-read of bodies). **Keep.**

**Read 2026-12-23 with SO1 step 3: keep.** Of 33 one-off reminders due 12-01 to 12-22, 24 were logged as told and 4 more appear beside a briefing; 2 had a past date when written; 3 had no new session in their folder that day, one of which should be said now. **Look again 12-26** for that one.

## A newer routine work event fades the older one (FD1 step 3)

FD1 step 3 (2026-11-07, from the Fable fresh-eyes review and Mike's ruling mem_dc74aa500871, lightly held),
`core/interference.ts`, the cycle's `interfere` phase (`sleep/interfere.ts`). Each night an older `about: work`
memory in a folder that names the same version series at a version no higher than a newer one's (`0.3.46` under
`0.3.50`; the same version only as a step before final, then final), in its headline (title, or first 120 characters; the newer's
headline a status event too), written on an earlier lived day, is settled `changed` under the
newest such memory through the one door: fade ×0.5 (`CHANGED_FADE`, what an `updates` revision gives), still live,
labelled earlier, undoable. Only a `fact`, `done` or unmarked, episodic, unprotected, not core, not a belief, no
date, not an open item, not said by the owner, no feeling, salience at most 0.4, uses under 0.75, reading as a
status event at its subject (a status verb beside the token), never faded before, not the faded side of a pair; the newer must say it was done (released, published, merged, …). A settled-over memory leaves the wake's lines and cues and folds into its holder in facts, so a wrong pair hides a memory, not just halves it. At most `BUDGETS.interfere` (200) a night. The age prune
is unchanged (`D_FLOOR_DAYS` 14): a faded memory still waits under the floor, and leaves as an age prune.

- **Per night, the two apart.** The `sleep.cycle` row carries `interfered` beside `pruned`:

  ```sql
  SELECT day, json_extract(payload, '$.interfered') AS interfered, json_extract(payload, '$.pruned') AS pruned
  FROM events WHERE name = 'sleep.cycle' AND json_extract(payload, '$.reason') = 'ran' ORDER BY seq;
  ```

  Each fade also writes a `contradiction.settled` row with `source` `interference` and `reason`
  `superseded-by-newer`; its trail row (`contradiction_settles.why`) names the newer memory and the rule
  (`superseded-by-newer: mem_… (0.3.46→0.3.50)`). Expect the backlog first (a dry run on the day-47 copy: 67, under the 200 budget), then a
  few to a few dozen a night. Age prunes rise later as the faded rows reach the floor.
- **Anything wrongly faded.** On a snapshot, read 20 of the faded pairs (older and newer side by side): is the
  older really an earlier state of the same thing (a release step before the release), or a design note, a bug, a
  decision that happens to name a version? More than 1 in 20 of the second kind says switch to the plain fade (`INTERFERENCE_TUNABLES.SETTLE = false`), or drop
  the version arm to "same version only". Also read the phase's `skipped` map on the `sleep.cycle` row: the guards
  holding the most (`not-an-event`, `salient`, `used`, `owner-said`, `felt`) say what kept its curve.
- **Nothing protected faded.** No faded row with `said_by = 'owner'`, a feeling, `about` other than `work`, or
  `meta.unresolved`:

  ```sql
  SELECT m.id, m.said_by, m.about FROM contradictions c JOIN memories m ON m.id = c.a
  WHERE c.source = 'interference' AND (m.said_by = 'owner' OR m.about != 'work' OR m.meta LIKE '%"unresolved":true%'
    OR EXISTS (SELECT 1 FROM feelings f WHERE f.memory_id = m.id));
  ```

- **Still open unchanged.** The wake's Still open count before and after install is the same (this never
  closes an open item; the review's item 3 does that later).

Revert: `INTERFERENCE_TUNABLES.ON = false` (`core/interference.ts`), the phase then runs and counts
`switched-off`. Each fade made so far can be undone like any settle (`counterparts settle --undo <pair>`), and an
undone one is never faded again.

**Checked 2026-11-18 (lived days 49–58, on 0.3.52–0.3.54).** `sleep.cycle` `interfered`: 67 the first night (day 49,
the dry run's 67 exactly), 8 on day 50, 5 on day 51, then 0 for seven nights (`ran-nothing-found`); 80
`contradiction.settled` rows with `source` `interference`. None of the 80 is owner-said, carries a feeling, is about
anything but `work`, or is open; none undone (the only `contradiction.undone` rows are days 23–28). The guards holding
most each night: `no-subject` (~2,300), `not-done` (~1,980), `salient` (~900), `owner-said` (~700). Age prunes run
14–28 a night from day 51. The hand-read of 20 pairs isn't done (it needs bodies, on a snapshot). **Keep**; the
hand-read is Mike's call or a later session's on a copy.

## The tail after a compaction is owed (CT1)

CT1 (2026-11-04, decided by counterparts-a0, lightly held), `core/coverage/index.ts#tailCut`
(`coverage/NOTES.md` §11). The developer week's d2s1 chaptered at a Stop ask, compacted, said three things in
six minutes and was never written up (`under-floor:span`). Now the tail after the earliest `pre-compaction`
boundary later than the session's last record point is owed as an unrecorded session's stretch is (from one piece, S2's rule).
Tier 0 cost: Dana unchanged; Theo one more write-up in the week (14 → 15), no extra catch-up run.

- **Live cost, the first nights.** Of each night's owed sessions, how many are owed only by a compacted tail
  (`compactionTail` > 0, `overFloor` false, `recorded` true), and their write-up parts against the night's total.
  For each such tail, read its pieces on a snapshot: the person's own words, or only `<task-notification>`,
  peer messages or injected context (pieces carry no source tag, so this is a read of the text). Mostly plumbing
  says count the one-piece floor from the person's own messages (WP1's frames), which CT1 did not do.
- **How often it fires.** `counterparts coverage` / the ledger on a snapshot: sessions owed with `compactionTail` > 0,
  and their pieces. Expect a few a week on a working store; one a day or more says compactions are common enough
  that this costs real write-ups.
- **What the write-ups hold.** For those sessions, the night's write-up memories: real content (the d2s1 aside)
  or nothing / plumbing. Mostly empty says hold the tail to `OWED_PIECES` (3) without the span.
- **Nothing lost the other way.** No session whose record followed its compaction is newly owed.

Revert: drop the `|| isDebt(stretchOf(tail), false)` arm in `ledger` (`core/coverage/index.ts`).

**Checked 2026-11-18 (two weeks on, partial: not read).** Mike's store compacts 3–4 times a lived day
(`pre-compaction` boundaries in 11 of 48 span folders; 7 on 11-17). Since day 45, 66 sessions were owed
(`coverage.owed`): 62 ended (1.6 pieces on average), 4 quiet. `compactionTail` lives only in the ledger and is never
logged, so splitting the owed rows into CT1 tails and S2 short sessions needs `counterparts coverage` on a snapshot
copy, which a read-only pass doesn't run; the person's-words-or-plumbing hand-read of the tails isn't done either. The
night's write-ups stayed small (10 runs since day 45). **Re-read** with a snapshot ledger read and the tails'
hand-read together; only then keep or narrow.

**Read 2026-11-28 (days 45–67), read-only; `compactionTail` is not logged, so it was rebuilt from the ledger's rule
and the span files (an inference from `ledger()`'s logic).** Of 90 `coverage.owed` rows: 5 owed by a CT1 tail (days
45, 45, 56, 66, 67; about 1.5 a week, inside "a few a week"), 54 unrecorded (S2), 13 over the floor, 9 with no span
data left, 9 in bench folders (excluded). Tails were 1–2 pieces each, 7 in all. Of the three readable: two were the
person's own closing lines (one asking outright to save), one was two peer messages only (plumbing); the two day-45
tails were already deleted. Each was written up once by the night's runner (`coverage.written by: next-session`) for
10, 7, 6, 3 and 8 memories, 34 in all, mostly about pre-cut context; the plumbing-only tail still cost 8, which is
WP1's case (count the one-piece floor from the person's own messages) not applied to CT1. Not checked: whether those
34 duplicate what the sessions had already saved. **Keep. Question for the owner: count the tail's floor from the
person's own pieces only (a code change, not a switch)?** Full read: the owner's private notes,
`2026-11-28-check-after-reads.md`.

**2026-12-23: keep, closed.** 4 cases since 12-16 of about 32 sessions waiting for a write-up, the "few a week" expected. Counting only the person's own words is still an open choice.

## Folder attribution (FS1)

FS1 (2026-11-04, from the developer week's three ambers; a fix, no switch): `dream/slices.ts#nightFolder`,
`core/counterpart-wake-shape.ts` (Coming up), `handoff/last-here.ts#placeWords`. No date: read it on the next developer
week at tier 2, or on a week of Mike's shaped wakes after release.

- **Night rows by folder.** A dream's merges and gists by `origin_scope`: work in its majority folder (a tie, the newest
  source's), never none; personal ones under the folder they share, else none. Expect no "Since yesterday, here" item
  in a folder that is another folder's work. The cost to look for: a cross-folder work fold shows only in its majority
  folder, so the minority folder's "here" doesn't see it (recall still does). Only directories vote; a night row
  among the sources votes with its originals' folders.
- **Coming up.** No "Due today" line in a wake that is another folder's work; the count says "N in other folders" and the
  `coming up` door lists it. A personal or plain dated item is still due in every folder.
- **Folder names.** Elsewhere, "Today, elsewhere", "Since you started", Yesterday's places, the about-me line and "Work
  here"'s "(from …)" name
  folders by their last part. Two of a name print their paths. A name that reads ambiguous (two repos called `app`
  under one wake, only one of them named) would say the collision set should be wider.

Revert: `nightFolder` returning the dream's own `scope`; `todayAll`/`other` back to `c.today` / `!c.today && !c.mine`;
`placeWords` back to the `~`-path.

## Due ~2 weeks after chat delete (HD1)

(2026-11-04, Mike's yes 09:16, lightly held.) **What we're trying.** A person can ask Claude to delete one memory.
The model's call only HOLDS it (`core/removal-hold.ts`: a `held` row in `removal_record`, which the deny-list reads),
and the erase is the console's own `ownerRemoval`, run by an owner-side clock after 24 hours of wall-clock time:
`sweepHeldRemovals` from the worker (`runner.ts`, step `removals`) on local and from `hosted/src/app.ts#finishDueHolds`
(every ten minutes, stores with `stores.removal_due_at` due) on hosted. `remove.undo` appends `released`. Only an id
the conversation was shown; refused in a local night run.

**What to look at, ~2 weeks after release.** Read-only, ids and counts only, never a body. Per store (Mike's live store;
on hosted, each tenant through the operator's read):

```sql
-- holds placed, undone, and erased, by stage and actor
SELECT stage, actor, COUNT(*) FROM removal_record WHERE at > strftime('%s','now','-21 days') * 1000 GROUP BY stage, actor;
-- an erase that ran late: complete more than 24 h 15 min after its newest hold
SELECT h.memory_id, (c.at - h.at) / 60000 AS minutes FROM
  (SELECT memory_id, MAX(at) AS at FROM removal_record WHERE stage = 'held' GROUP BY memory_id) h
  JOIN (SELECT memory_id, MIN(at) AS at FROM removal_record WHERE stage = 'complete' GROUP BY memory_id) c USING (memory_id)
WHERE c.at - h.at > (24 * 60 + 15) * 60000;
-- a hold past its window and still waiting (the sweep never ran, or failed)
SELECT memory_id FROM removal_record GROUP BY memory_id
HAVING MAX(CASE WHEN stage = 'held' THEN seq END) > COALESCE(MAX(CASE WHEN stage = 'released' THEN seq END), 0)
   AND SUM(stage IN ('dark','chased','complete')) = 0
   AND MAX(CASE WHEN stage = 'held' THEN at END) < (strftime('%s','now') - 86400 - 3600) * 1000;
```

- Hosted's control database: `audit` rows `removal.held`, `removal.erased` (with its unchased count),
  `removal.failed` and `removal.sweep.failed`. Any `failed` row, or an `erased` with unchased surfaces above 0 (the
  likely one: the write-ahead log's TRUNCATE checkpoint coming back busy against Litestream's read lock), gets a look.
- On local, the worker's `runner.holds` and `holds.threw` log lines.
- Claims: each erase is preceded by an `erasing` row (the sweep's claim, one transaction; an undo is refused once it
  exists). More than one `erasing` after a hold is an erase that failed and was tried again after its backoff (an hour,
  doubling, at most a day); hosted audits `removal.failed` at the first failure only, as a count and short codes
  (`1 failed: unknown-id`, `ERR_SQLITE_ERROR`, else `error`), never an error's words (G1 L6).
- How long one erase takes on a real hosted store: `ownerRemoval` rebuilds the cache (`rebuildCache()`, vectors
  dropped and re-embedded) and VACUUMs both databases inside the tenant's queue, so the person's calls wait on it.
- Whether people undo: `released` against `held`. Many undos would say deletes are being made by mistake (or by text
  the model read); none at all says little.

**What would change it:** an erase that fails or runs late (the clock isn't running where we think); a delete nobody
asked for (the first one is when a rate cap or a confirm step gets added: guards loose-first); people asking for
a "recently deleted" list on the account page.

**How to revert:** drop `remove` from `remember`'s schema (`tools.ts#REMOVE_PROPERTY`) and its dispatch in
`server.ts#rememberTool`; release any holds left (`remove.undo`, or append `released`). The `held` stage, the sweep and
the column can stay inert. The store's format never changed (still v15).

**Checked 2026-11-18 (two weeks on, partial: not exercised).** Mike's live store: no `held`, `released` or
`erasing` row ever. Its only `removal_record` rows are 3 console removals on 10-30 (requested, dark, chased, complete,
actor owner, before HD1), and the late and stuck queries return nothing. So nobody has deleted a memory from chat
locally yet. Hosted: no `removal.overdue` event in the service log for 14 days (`railway logs --since 14d --filter
removal`, empty), and `/readyz` is all ok. The audit table (`removal.held` / `erased` / `failed`) needs a
production shell, so its counts wait for Mike's `railway ssh`. Nothing failed or ran late, and there was nothing to
undo. **Re-read** when the hosted audit counts are in, or at the first chat delete on either side. The 48 h backup
check below is still not run.

## ~48 h after the first hosted chat delete (HD1 backups)

(2026-11-04, fix round item 4.) **What we're checking.** The hosted reply says a deleted memory is "gone from our
backups within about two days". The bound is read from the code (`server-words.ts#deletedNote`'s comment: 24 h hold +
up to 10 min for the timer + at most 18 h in Litestream's copies, 24 when a snapshot is late). Until 2027-01-01 the
settings were 12 h and 12 h, and an account nobody came back to could keep the words for good; the new ones are timed on
file replicas and, before they go live, on the drill bucket (`docs/hosted/RUNBOOK.md`, "The timed run"), not on the live one. **The check, once, after the first deploy with HD1:** on Mike's hosted account, write a
throwaway memory carrying one unique made-up word, recall it, delete it, and let the timer erase it 24 h later (the
audit's `removal.erased` row says when). About 48 h after the hold, restore the R2 bucket's newest snapshot to a
scratch directory with the operator's tools (never the live service's data) and grep it for the word, and the write-ahead
log segments after it. **Passes:** the word is in no snapshot or segment. **Fails:** it is; then the lag is longer
than the reply assumes, and the reply's "within about two days" and the /privacy/ copy wait for a measured number.
"About two days" goes on /privacy/ only once this passes. It covers our Litestream/R2 copies only: Railway's own
volume snapshots ("multiple times per day, with retention ... varying by storage tier", its SOC 3) have a retention
we don't know yet (Mike is asking Railway); the reply and /privacy/ name them without a time until we do.

## The first claude.ai chat of the day runs the night (HN1)

HN1 (2026-11-04, ROADMAP's go 09:41, Mike's design 11-03, lightly held), in `mcp/server.ts#claudeAiNight` and
`server-words.ts#claudeAiNightLine`. Read ~1 week after the hosted deploy, from the hosted call log (`[hosted] mcp`
lines: tool, session, ok, reason, the hashed store; no words) and what people say. Nobody reads a person's store.

- **Where nights start.** Per store and day, the session that called `dream` successfully: one whose connection's
  `initialize` named claude.ai's client is a chat's night; `claude-code` with a `wake` that had `night: true` before it
  is a routine's (the call log doesn't keep arguments, so tell them apart by client name and by a launch within a few
  calls of the wake). Expect most nights from a chat, and the routine where people set one up.
- **Double starts.** Two sessions on one store and day that both reached `dream` `begin`: the second should be refused
  (`dreaming-now` or `dreamed-today`). Any day with two journaled dreams, or two successful `begin`s, is a bug in the
  latch. A routine meeting refusals after a chat's night is expected, not a double start.
- **Nights that didn't finish.** A `launch` with no `begin` after it, or a `begin` with no `journal`, in a chat:
  claude.ai cut the reply, or the model stopped. A later chat picking it up after 30 minutes is the designed recovery.
- **Days that owed a night and got none.** Stores active on two days in a row with no `dream` call on the second: the
  model ignored the line, or the gate wasn't met (fewer than three new memories). Count which, if the log can say.
- **Light days get no in-chat night, by design.** A day with fewer than three new memories (the dream's `MIN_NEW`)
  gets no night line, and so no day's end either: hosted has no catch-up for owed write-ups. ROADMAP 11-04: fine as
  built. Watch only whether light-use accounts go many days without a night, or say their memory doesn't seem to sort.
- **Night first, on real claude.ai** (Mike 11-04, lightly held: "we can see how it goes"). In the first real
  claude.ai week, read how the wait felt (the answer comes after the night's calls, ~25–60 s) and whether the question
  got answered every time. Answer-first stays the cheap way back if real claude.ai differs: on the M1 rig (`claude -p`,
  Sonnet 5.5) it left the answer only in the model's thinking in 5 of 5 runs, so it was never tested on claude.ai.
- **A model low on budget skips the night.** On the M1 rig (run F, a $0.15 cap with a cold prompt cache) the model was
  told its budget was nearly used, answered, and offered to run the night next time; the day's claim then holds until
  a later chat picks it up after 30 quiet minutes, at most twice a day (`RELAUNCHES_PER_DAY`). In the first week, watch for claude.ai first chats that skip the
  night this way (a claimed day with no `launch` from that session), and whether people near their usage limits see it.
- **Complaints.** A person surprised by the night in their first reply, a slow first answer, or usage limits hit after
  it. One clear complaint is reason to make `ask` hosted's default for new accounts.

Revert: drop the `night` line from claude.ai's wake (`server.ts#claudeAiNight` returning null); the setting words, the
tool words, the told lines and the manual go back with it.

**Checked 2026-11-18 (partial: one night in log reach; the rest waits on Mike's production read).** `railway logs
--since 14d --filter "[hosted] mcp"` only reaches the current deploy (from 11-18 06:13 UTC): 2 stores, 168 lines, one
night. A `claude-code` connection called `wake`, then `chapter`/`session_end`, 7 `dream` calls (all ok) and 3
`reflect`, one store, one connection; a claude.ai connection initialized 7 s before it and made no tool call. So that
night was a routine's, not a chat's; no double start, no refusal. Nights started from chats, owed days with no night,
and complaints across the week **wait on Mike's production read** (or on logs kept across deploys). Not exercised in
what the logs reach.

**Read 2026-11-28 (partial again): the hosted call log reaches only the current deploy (up since 11-26 ~00:09 UTC),
read-only.** 3 stores, 42 connections (18 claude.ai, 3 toolbox, 21 `claude-code`), 330 `[hosted] mcp` lines. 4 nights,
every one a `claude-code` routine's (wake, then 5–7 `dream` calls, `reflect`, `self_page`, all ok); 0 started from a
chat, and the 18 claude.ai connections made no tool call. No `dreaming-now` or `dreamed-today` refusal, no double
start. A chat's night is still not exercised. Seen beside it, not HN1: Litestream logs `timeout waiting for db
initialization` about once a minute (1,500–1,750 a day on 11-26 and 11-27) naming 7 tenant stores, while the
twice-daily `snapshot complete` lines name only the accounts, oauth and one counterparts database, so those 7 may not
be replicated to R2 (not diagnosed; bears on HD1's backups promise). **Open: not enough data. The week across deploys,
the owed days and the complaints wait on the owner's production read or on logs kept across deploys.** Full read: the
owner's private notes, `2026-11-28-check-after-reads.md`.

## The wake knows yesterday's news (WF1)

WF1 (2026-11-03, Mike's go 14:41, ROADMAP's brief, lightly held), in the shaped wake (`core/counterpart-wake-news.ts`,
`core/counterpart-wake-shape.ts`). No date: read it on a few days of real shaped wakes after release (Mike's store, on
since 11-01), or on the next new-user week, whichever comes first.

- **News that reached the next wake.** `sec_news` on `adapter.wake.injected` rows: how often it shows, its bytes (expect
  0–300), and whether its items were ones a turn then needed (the turn asked or acted on it) or noise (the page already
  said it, an everyday note at 0.6). A strong `us` memory written after the night and missing from the next wake in a
  folder that's on is a bug.
- **The handoff stepping down.** Wakes whose newest handoff printed as `Last handoff, … N sessions here since`: did a turn
  then lose something only the handoff said (it opened `recall sch_…` or asked)? That would say 12 h is too soon.
- **Settled dates.** `happenedAlready` hiding a dated item that hadn't happened (a done "launch checklist" settling a launch
  day) is the failure to look for: one is enough to tighten the word rule or drop it for links only.
- **New stores shaped.** A store created after release reads `self.wake_shape = on`; one from before reads what it read.

Revert: `NEWS_SHOWN` 0, `HANDOFF_STEP_DOWN_MS` very large, `HAPPENED_SHARED` very large (`self/tunables.ts#WAKE_SHAPE_LIMITS`);
take `WAKE_SHAPE_KEY` out of `beginNewInstall` (stores born since keep `on` until `counterparts wake-shape default`).

## When Mike runs his fresh-user test: starter memories (S1)

S1 (2026-11-03, Mike approved draft 3, lightly held): a store `install`, `start-fresh` or hosted signup creates
begins with the 11 starter memories, source `told` (`src/core/told.ts`). No date: this settles when Mike runs his
fresh-user test on a new store, local or hosted. What to read in that store's first week:

- **Used?** Which seeds were footnoted (`recall.decision` verdicts on ids from `store.toldIds()`), opened or quoted
  (credit rows, `uses`), and which faded untouched. A seed opened on a turn about it is the point.
- **Crowding?** Turns where a told footnote sat beside fewer than `MAX_FOOTNOTES` lived ones is fine; a lived
  memory turned away while a seed showed would be a bug (the gate fills lived first). Deliberate `recall`: a seed
  above a lived match of comparable score is a bug too.
- **Kept out?** No starter words on the page, in Lately, the core, beliefs or cards after the first nights; no seed
  in a dream's or reflection's bundle.
- **Felt?** Mike's own read: did the counterpart offer tips once, at good moments, or recite them; and the visible
  cost — `status` and the dashboard count the 11 from day one.

Revert: stop calling `plantTold` (`cli/commands-install.ts`, `hosted/src/tenants.ts#startNewStore`); stores already
planted keep their seeds, which fade unless used.

## Due ~14 lived days after the longer habituation window (2026-11-01, H14, Mike's call 12:07, lightly held — `recall.HABITUATION_WINDOW_DAYS`)

**What we're trying:** a memory rated 0 in two sessions faces the raised bar for 14 lived days, not 7. Replaying 2,037 real
turns (10-26..31) at 14 removed 261 showings for 5 useful ones lost, and moved rated noise from 40.3% to 37.7%. The cost
is about twice as many memories held down at once (271 against 138 on lived day 41). This is a starting point, not a
commitment, and anyone can reopen it sooner.

**Reopen sooner if:** Mike or a session notices a ruling it wanted didn't come up, or a memory rated 3 sits in the held list.

**The review:** ROADMAP holds this read. On a fresh store copy, read-only, a small script: memories held on a given day that were later opened, asked for or rated 2-3 (the `asked` and `opened` lanes on `recall.rated`), plus a read of the extra footnotes the 7-day arm would have shown. Replay steps and scripts are in
`~/counterparts-notes/2026-11-01-briefs/habituation-replay/PROGRESS.md` (`held.py` for the held list). They carry scratch paths from 11-01, so point them at the new copy. Also read held-set size and rulings held. R3S lands just before this and moves the same noise number, so don't read noise alone.

**Useful lost can't be read after release, by live or by a replay.** The 11-01 replay could score what 14 took away because live ran at 7, so those footnotes were shown and rated. Once live runs at 14, what it holds mostly isn't shown, so it has no rating. The "5% of removed rated showings" test applied only to the 10-26..31 replay (4.2%, 5 of 120).

**What would change it:** held memories later turning out wanted, the extra footnotes reading as ones we'd have wanted, or a ruling Mike uses staying held. Then back to 7 or something between. If none of those shows, leave it. It's also worth reading once the history
is older than 21 days, since 14 and 21 can only part then.

**The 11-01 replay, corrected:** its 14 and 21 arms first read the window through `eventLog`'s default of 500 rows, oldest
first, which this change fixes (`recall/NOTES.md`, H14). The window passes 500 rows on lived days 39–40 (10-30, 10-31), so
those arms missed their newest ratings there. Rerunning those two days (698 turns) with the fix changed 2 turns at 14 and 6
at 21, and none in the 7-day control. At 14: 261 removed (first run 260), 5 useful of 120 rated (5 of 119), 4.2% both. At 21:
268 removed (266), 6 useful of 121 (6 of 120), 5.0% both. Noise stays 40.3% to 37.7% in both arms, so 14 and 21 still
don't part. The numbers above are the corrected ones.

**On the upgrade:** the box-3 note a 7-day build left reads as current until the next rating row, so memories rated 0 only
in the older 7 days aren't held until then. The next rating row rebuilds it (tested through `session_end`).

**How to revert:** `HABITUATION_WINDOW_DAYS` back to 7, in `src/core/recall/tunables.ts`. A 14-day note read at 7 is right at
once. `HABITUATION_BAR_LIFT` 0 turns the mechanism off.

**Checked 2026-11-18 (numbers only; ROADMAP owns the verdict; the held-set script was not run).** Live counts, not the
review's replay. `habituationCut` per turn was 0.30–0.51 on days 35–42 (the 7-day window), stayed 0.30–0.51 on days
43–54, and was lower on days 56–57 (0.13, 0.25). Footnote noise / useful (score 0 / 2+) from `recall.rated`: 39.7% /
17.8% on 0.3.37–0.3.43 (n 1,779), 31.1% / 28.8% on 0.3.45 (n 386), 27.8% / 25.4% on 0.3.46–0.3.53 (n 1,167), 37.3% /
23.7% on 0.3.54 (n 989); R3S and other changes move the same number, so it isn't H14's alone. Since day 43 the `asked`
lane has 24 ratings at a mean 2.54, `opened` 20 at 2.3. Not read here: held-set size, held memories later opened,
asked for or rated 2–3, and any rating-3 memory sitting held; those need `held.py` on a store copy. Nobody has
reported a missing ruling. **ROADMAP's read.**

**Read 2026-11-28 (days 43–68), read-only; ratings from the day-49 copy plus live (1,322 `recall.rated` rows), held
sets recomputed with `habituatedFrom`'s rule for the 14-day and 7-day windows.** Held-set size, 14 vs 7 days: 273 vs
114 on day 43, 233 vs 35 on day 49, 140 vs 54 on day 58, 83 vs 22 on day 68 (it shrank with thinner rating days 59–64,
not a bug); 442 distinct memories were ever held only by the 14-day window. Footnote ratings of those that still
showed (using their held state from the day before): n 132, mean 0.58, 56% noise, 10% useful, against 0.51 / 56% / 5%
for held under both windows (n 39) and 1.00 / 31% / 25% for unheld (n 2,777): the extra set is the noise it was meant
to hold. But 49 of those 442 were later wanted (35 rated 2–3 in footnotes, 20 opened by handle; some may be
coordinator sessions opening ids by name), and 97 owner rulings (`about` us or owner, said by the owner) were held at
some point, 24 at once on day 68 (59 on day 43); 31 distinct ids were held within 14 days of a rating 3. "Held" only
raises the bar; they still surfaced and were rated. Not read: the 14-vs-21 arm. **Keep 14; mixed. Question for the
owner: should owner rulings be exempt from habituation (a design decision, not a window length)?** Full read: the
owner's private notes, `2026-11-28-check-after-reads.md`.

## Due a few nights after write-ups skip plumbing (2026-11-03, WP1, Mike's OK 14:41, lightly held — a fix, no switch)

**What we're trying.** In the 11-03 Dana re-run the night's catch-up wrote a refused tool call into memory ("Declined
permission to mark a note delivered") and the session's asides about it as an `about: me` lesson; the first then
headed day 4's notes wake. Two changes: the transcript reader tags the host's `[Request interrupted by user for tool
use]` line and a hook's output written as user text inside a system reminder `plumbing`, which enters no capture
(`claude-code/transcript.ts#PLUMBING_FRAMES`, `remember/spans.ts#enters`); and every write-up of an ended session (the
catch-up's prompt and the door's `next`, so the pointer's writer too) carries `sessions.ts#WRITE_UP_PLUMBING_RULE`.
The Dana memories came from the counterpart's own replies, which no reader may drop, so the sentence is the half that
answers them.

**What to look at, a few nights after release.** Read-only, titles and counts only:

```sql
SELECT id, about, title, json_extract(meta,'$.build') AS build FROM memories
WHERE json_extract(meta,'$.secondHand') = 1
  AND (lower(coalesce(title,'') || ' ' || coalesce(body,'')) LIKE '%permission%'
       OR lower(coalesce(title,'') || ' ' || coalesce(body,'')) LIKE '%declined%'
       OR lower(coalesce(title,'') || ' ' || coalesce(body,'')) LIKE '%tool%'
       OR lower(coalesce(title,'') || ' ' || coalesce(body,'')) LIKE '%hook%')
ORDER BY created_at DESC LIMIT 30;
```

- **None about plumbing** on the new build: no write-up memory whose subject is a permission prompt, a refused or
  failed tool, a hook, or the system marking or saving something. A memory where the person said something about one
  ("why do you keep asking me to allow that?") is the exception the rule keeps.
- **Nothing lost:** the sessions those nights wrote up still have memories of what was said (a night writing `[]`
  for parts that held real talk would be the sentence overreaching).
- The harness's next Dana week, item 8: the `reflect` refusals there come from the harness's allowlist and still
  produce asides; the write-ups should leave them out.

**What would change it:** plumbing memories still landing (the sentence is too weak, or sits where the writer skims);
real exchanges skipped as plumbing (it is too broad); the person's typed reason for declining a prompt, which the host
puts inside the rejected `tool_result` and so has never reached capture, turning out to matter.

**How to revert:** the two are separate. The sentence: drop `WRITE_UP_PLUMBING_RULE` from `catchUpPrompt` and the
door's `next`. The reader: move the two frames back into `HOST_FRAMES` (both read as `injected` again, and the hook
frame inside a system reminder goes back to `classifyBlock`'s `injected`). Neither touches the store's shape.

**Checked 2026-11-18 (two weeks on, on 0.3.46–0.3.54).** 215 write-up memories born since day 43; one title matches
permission, declined, denied, hook or refused (mem_387e04d8ed20, 0.3.47), and it is product copy using the word
"hook", not plumbing. No write-up about a permission prompt, a refused tool or a hook landed, and nothing looks lost:
write-ups kept coming every night (`adapter.night.writeup` 10 since day 45). The harness's Dana item 8 was not re-run
here. **Keep.**

**2026-12-23: keep, closed.** Read with TC1: 1 of 448 written-up memories has such a title, with no date.

## Due a few nights after refused calls stay plumbing (2026-11-04, TC1, lightly held — a fix, no switch)

**What we're trying.** In the developer week (11-04) and Dana's (11-03) the carried morning share asked the session to
call `reflect` `told`; the host's permission prompt denied it, and the session's own Stop-ask `session_end` filed "Morning
share told to Theo but reflect 'told' call was permission-denied", dated and `us`, which led Coming up in every folder.
WP1 had only reached the write-ups of ended sessions. Two changes: `Reflections#carryLine` marks the share `told` as it
hands it over (with `told` on its cites) and asks for no call; and `remember/own-plumbing.ts` reads a memory's subject
(title, else first line; never `saidBy: owner`), so one about our own refused call, a prompt or the session's limits is
kept without date, thread or me/us/owner mark (`counterpart-deposit.ts#ownPlumbingOf`, `meta.ownPlumbing`), and no wake
line (Since here, Since the last night, Elsewhere, Work here, the later-session line) or prompt's ambient recall offers
it. Doctor's Reflection line says a share was "marked told on delivery". `session_end` and `remember`'s `text` field say not to write them.

**What to look at, a few nights after release.** Read-only, titles and counts only:

```sql
SELECT id, about, event_date, title, json_extract(meta,'$.ownPlumbing') AS cue, json_extract(meta,'$.build') AS build
FROM memories WHERE json_extract(meta,'$.ownPlumbing') IS NOT NULL ORDER BY created_at DESC LIMIT 30;
SELECT id, share_state, share_session FROM reflections ORDER BY started_at DESC LIMIT 7;
```

- **Every `ownPlumbing` title really is plumbing** (a false positive is a real memory that lost its date); and few of
  them: the sentence should keep most from being written at all.
- **No dated or me/us/owner memory about a refusal** got past the gate (the WP1 query above, without `secondHand`).
- **Shares are `told`, not `offered` for days:** a share stuck `offered` means no session carried it.

**What would change it:** a real memory read as plumbing (narrow the cue that read it); plumbing memories still landing
dated (a phrasing the cues miss: add it, from the title it used); a person missing a share the model never actually
told (the host marks delivery, not the telling).

**How to revert:** separate. The carry: write `carried` again in `carryLine` and restore the `told` ask (`CARRIED_TOLD_NOTE`).
The gate: return null from `ownPlumbingOf`. Neither touches the store's shape.

**Checked 2026-11-18 (two weeks on, on 0.3.47–0.3.54).** The carry half holds: every reflection's share from day 45
to day 58 is `told` (12 nights), none stuck `offered`. The gate half has never fired: 0 memories carry
`meta.ownPlumbing`. Since day 45, 20 memory titles say permission, denied, declined or refused: 18 are work memories
about product refusals or guards, one is an `us` decision, and one is our own refused call (mem_690cafd37910, day 45,
0.3.47, `about: me`, a hook install the permission classifier blocked) that kept its me mark, so the cue missed that
phrasing ("blocked by permission classifier"). The one dated row is this check's own reminder. One miss in two weeks:
**keep**. Adding that phrasing to `own-plumbing.ts` is Mike's call. **Re-read** at the next me/us memory about a
refused call.

**2026-12-23: keep, closed.** 1 of 448 memories written up afterwards has a title about a refused call or prompt, with no date. All 32 morning messages were delivered.

## Due ~1 week after the night's two holes (2026-11-01, NT1, Mike's call, lightly held — a fix, no switch)

**What we're trying.** The night keeps starting at the first message, and two holes close: `claude-code/awake.ts` makes a night's watchdogs count time awake, and a session the hook reads as headless (`hooks.ts#passesOnNight`) passes on the night without claiming the day. On 11-01 a night started from a `claude -p` session in a lid-closed dark wake, its catch-up child got about 15 s awake, the laptop slept 853 s and the 10-minute watchdog fired on wake. Why, and what wasn't changed: `docs/IMPROVEMENTS.md`. Only a live read can show real sleep: everything before it stopped a process with SIGSTOP or stubbed the clock.

**What to look at, about a week after release.** On a copy or read-only, ids and numbers only:

```sql
SELECT seq, ref, json_extract(payload,'$.state') AS state, json_extract(payload,'$.session') AS session,
       json_extract(payload,'$.ms') AS ms, json_extract(payload,'$.sleptMs') AS slept
FROM events WHERE name = 'dream.night' ORDER BY seq DESC LIMIT 40;
SELECT seq, ref, json_extract(payload,'$.state') AS state, json_extract(payload,'$.ms') AS ms, json_extract(payload,'$.sleptMs') AS slept,
       json_extract(payload,'$.limit') AS lim
FROM events WHERE name = 'adapter.night.writeup' ORDER BY seq DESC LIMIT 20;
```

- **A run spanning sleep:** a `dream.night` row with `sleptMs`, and `adapter.night.slept` in `sessions/log/`. A night the lid closed on and no `sleptMs` means the gap went unnoticed. Compare `ms - sleptMs` with what the children really took.
- **No catch-up stopped by a watchdog after a sleep:** no `adapter.night.writeup` row with `state` `timed-out` and a `sleptMs`; none with `limit` `time` unless it really worked for an hour awake.
- **Which session started each night:** `adapter.night.started` in the log carries the `session` and `entrypoint`. No `sdk-cli` or `sdk-ts`. `adapter.dream.unwatched` beside it: `passed: "headless"` lines are a session passing, `started: true` is a hand-back in a person's session or a session the host calls unattended off the headless list (10-25 and 10-31 were `cli` hand-backs). Its `session` against the host's transcript tells those apart.
- **Any day with no night:** a lived day with memories saved and no `dream.night` row, and what sessions it had. A day used only headless gets none, and that's expected; doctor says so once it's been two days.

**What would change it:** a watchdog still firing on wake (read `adapter.night.slept` against the row, then whether the gap is too wide); a real child killed late because stalls read as sleep; days with no night that a person would have wanted (a schedule comes back on the table, as Mike said).

**How to revert:** the two are separate. For the night's start, drop the `passesOnNight` branch in `hooks.ts#dreamLines`. For the watchdog, `arm(terminate, plan.timeoutMs)` in `child.ts`. Neither touches the store's shape: `sleptMs` is a field on a row, and an older build ignores it.

**Checked 2026-11-18 (lived days 42–58, on 0.3.45–0.3.54: holds; sleep arm not exercised).** `dream.night`: 17 nights
started since day 42, all `done` (223–925 s), none lost, one on every lived day 42–58. No row carries `sleptMs` and the
session logs (kept since 11-11) have no `adapter.night.slept`, so no night spanned a sleep and the watchdog-on-wake case
hasn't come up. `adapter.night.writeup`: 13 since day 42, all `done` (the last `timed-out` was day 41, 0.3.42, before
the fix). Who started the nights, 11-11 to 11-18: 7 `adapter.night.started`, all `entrypoint: cli`; both `sdk-cli`
sessions are `adapter.dream.unwatched` with `passed: "headless"`, `started: false`, so headless sessions pass as meant.
**Keep.** Re-read the first time a `dream.night` row carries `sleptMs`.

**2026-12-23: keep, closed.** First real test on 12-22: the laptop slept in the middle of a night and the night finished. All 8 nights in the log were started by an ordinary session.

## Due 2026-11-08: the page in its own form (PF1, ROADMAP 2026-11-01, an experiment — meta `self.page_form`)

**What we're trying:** on 11-01 the counterpart rewrote its own page (v72) as dated stories with the lesson inside, a "Practices, no story yet" list and a short "Firm" section, and no "## How I work"; the nightly writers were told to keep "## How I work" as short general lessons (`HOW_I_WORK_RULE`). With `counterparts page-form own`, day's end and the reflection are told instead to amend the page in its own form. Mike's store only; every other store has no row and is the comparison. Why and undo: `docs/IMPROVEMENTS.md`, "One store's nightly writers keep the page's own form".

**Switched on:** not yet. After Mike installs 0.3.44, which carries it, ROADMAP or random-54 runs `counterparts page-form own` and writes the date here and in the index row. The dated reminder for 2026-11-08 is set at merge.

**What to look at, 2026-11-08:** Mike's judgment first: does the counterpart read more like someone? Then the page versions since the switch (`counterparts self-page --versions`, `--version <seq>`): a story cut to fit the room (v72 was 4,588 B of 4,600, so any added line sends a page back to be cut, and stories are the longest lines, switch or not); a "## How I work" list rebuilt, or stories flattened into rules; which sections day's end touched. Claims: a hand-written page's sentences start as hypotheses until a writer cites them, which is expected.

**What would change it:** a page that loses its stories to room night after night (room is a separate decision, not this one); nights that rebuild the rules list anyway (the words aren't enough); or Mike reading no difference.

**How to revert:** `counterparts page-form default` on the store, from the next night, no restart. A page put back by hand: write v71 (the last rules page) or any version's text as a new version through the self_page tool.

**Written back 2026-12-23: kept 11-09** (Mike). The form held 8 nights; about 5 dropped lines were accepted 11-07 and made visible by PG1.

## Due ~1 week after the shared bucket went line by line (2026-11-01, coordinator's brief marked for Mike's review — a fix, no switch)

**What we're trying and why.** Sessionless notes' raw copies share the id `"mcp"`, and `counterparts note`'s share
`"console"`, and each new note restarted the clock for the rest. Each line now goes on its own age.
`docs/IMPROVEMENTS.md`.

**What to look at.**

1. Lines deleted per pass (the first pass after updating takes the whole backlog):

   ```sql
   SELECT json_extract(payload, '$.date') AS date, json_extract(payload, '$.reason') AS reason,
          json_extract(payload, '$.unboundLines') AS unbound_lines, json_extract(payload, '$.deleted') AS sessions
   FROM events WHERE name = 'remember.prune' ORDER BY seq DESC LIMIT 14;
   ```

2. Copies past the limit that are still there. Counts and ages only; it prints no words:

   ```sh
   bun -e 'const fs=require("fs"),p=require("path"),s=process.env.HOME+"/.counterparts/store/spans";let n=0,old=0,past=0;for(const d of fs.readdirSync(s)){const f=p.join(s,d,"jots.jsonl");if(!fs.existsSync(f))continue;for(const l of fs.readFileSync(f,"utf8").split("\n")){if(!l)continue;let x;try{x=JSON.parse(l)}catch{continue}if(x.session!=="mcp"&&x.session!=="console")continue;n++;const a=(Date.now()-x.at)/864e5;if(a>=4)old++;if(a>=15)past++}}console.log({lines:n,over4days:old,over15days:past})'
   ```

3. `counterparts doctor --all`, the Raw transcripts line: `N old notes with no session let go` on a day lines went.

**What would change it.** `over15days` above 0 on a store whose worker ran that day means a line is escaping: look for
a broken `at` or a stranded `.striking` file. `over4days` above 0 is normal only for notes whose memory did not land.
A real note's words missing from a write-up later would mean the rewind isn't doing its job (`remember/NOTES.md`).

**Revert.** `docs/IMPROVEMENTS.md`, Undo.

**Checked 2026-11-18 (lived days 49–58).** `remember.prune` ran every lived day from day 49 to 58, STARTED then
PRUNED, 5–28 sessions deleted a day; `unboundLines` 3 on day 49, 10 on day 53, 1 on day 54, 0 otherwise. The raw
copies under the shared ids, counted with the section's script (ages only, no words): 8 `jots.jsonl` files hold 4
lines, all `mcp`, all 4.8 days old: 4 over the 4-day mark, 0 over 15, no `.striking` file. The four are past the 3-day
limit but inside the 14 days an owed note keeps (or are notes whose memory didn't land). Nothing escapes. **Keep.**

**2026-12-23: keep, closed.** 0 copies past the 15-day mark; the daily clean-up had no failures.

## Due ~3 nights after the catch-up respects a folder that is off (2026-10-30, NC1, coordinator's brief marked for Mike's review — a fix, no switch) — checked 2026-11-03, below; re-read when a folder with recent sessions goes off

**What we're trying.** The night's catch-up, `counterparts catch-up` and the pointer leave out a session whose folder
is now off, observer or paused. Nothing about it is marked, so its text goes with retention and a resumed folder is owed
again.

**What to look at.** Three nights after install. New memories with `writtenUpBy` set whose `origin_session` is filed under
a folder not on since before the write: expect none (the three from 10-29 predate this and stay). `counterparts coverage`:
such sessions under "Not asked for", none under "Owed now". Doctor's `Catch-up` count against that list. `adapter.night.writeup`
rows: `left` and `partsLeft` no longer carry them. Sessions in folders on: still written up at the rate before, the
one thing this could break.

**What would change it.** A write from a not-on folder: read when its folder's setting changed against the run's time; a
change during a batch is allowed for, anything else is a bug. A debt that doctor shows and the catch-up never takes:
the two readers disagree, fix the reader. Text from off folders staying too long to be comfortable: Mike's call on a
shorter clock for `off` (`docs/decisions.d/fix-catch-up-respects-off.md`). **Revert.** The commits are small; nothing to
migrate.

## Due ~2 weeks after summaries started lower (2026-10-30, F1, ROADMAP's decision marked for Mike's review)

**What we're trying.** A new unmarked or work chapter summary starts at 0.25, not 0.4; one marked me, us or owner keeps 0.4
(35 of the 464 live ones on the 10-30 copy). The claim is read once, at birth, from the chapter's `about` as written, and a
later re-mark moves the mark, not the claim. The 10-30 replay of the last 15 days, with every summary lowered, took 379
never-used summaries out of reach and lost no use-days (14 showings lost: 7 rated 0, 1 rated 1, none useful); keeping the
marked ones leaves below reach at 324 of 464, not 355, so about 350 of the 379 (an estimate). An unused unmarked or work one
stays in reach about 3 lived days (was 24) and reaches the prune floor at 49 (was 267), so it is let go about 63 lived days
in. Checked on a corpus copy with every live summary lowered, the harder case: the reflection's bundle, part 1's bytes and
three session-start wakes came out identical, and the dream differed only by its seeded mixing, as a control run with
nothing changed did. Those paths read a summary by its chapter and never ask about reach. A store with no page yet does
ask, in "Might be relevant" (`WARM_FLOOR`, 0.35): an unmarked or work summary is no longer listed there.

**What to look at (read-only).** By build, on rows from the build that carries it (`$.build`):
- Summaries in reach and in use: live `meta.chapterSummary` rows by `claimed`, with `uses`, against strength. Ratings of a
  summary from `recall.rated`, born before and after.
- Whether what was lost was wanted: a deliberate recall or an expanded id on a summary below reach.
- The first ones let go, ~9 lived weeks after release: `memory.pruned` on a summary, and what a chapter's line says with
  no summary behind it (the chapter is still there; a dream, a reflection or the Yesterday line reads its own words).
- The fields, a week's read:
  `SELECT j.value, COUNT(*) FROM events e, json_each(e.payload,'$.nearMiss.ids') j WHERE e.name='recall.decision' GROUP BY 1 ORDER BY 2 DESC`
  (who keeps almost showing; join to later ratings and uses);
  `SELECT AVG(json_extract(f.value,'$.cue')), AVG(json_extract(f.value,'$.sem')), AVG(json_extract(f.value,'$.bar')), SUM(json_extract(f.value,'$.pair') IS NOT NULL), SUM(json_extract(f.value,'$.standsFor') IS NOT NULL) FROM events e, json_each(e.payload,'$.footnotes') f WHERE e.name='recall.decision'`
  (why footnotes show);
  `SELECT json_extract(payload,'$.pageRung'), AVG(json_extract(payload,'$.sec_page')), AVG(json_extract(payload,'$.sec_threads')), AVG(json_extract(payload,'$.sec_horizon')), AVG(json_extract(payload,'$.sec_stands')) FROM events WHERE name='adapter.wake.injected' GROUP BY 1`
  (where a session start's bytes go);
  `SELECT j.key, SUM(j.value) FROM events e, json_each(e.payload,'$.returnRefused') j WHERE e.name='recall.rated' GROUP BY 1`
  (why a used memory earned no return; `reflections.detail` has `refusedReturns` the same way);
  `SELECT day, json_extract(payload,'$.freshCutP'), json_extract(payload,'$.waiting') FROM events WHERE name='dream.begun'`
  (how far down the queue each night reached).
- The log's size per day: about +14 KB on about 1 MB, measured on a replay.

**What would change it.** Summaries rated useful on more than a few days after they left reach, or a deliberate recall of one
that recall had stopped offering: raise the claim. Summaries re-marked me, us or owner while at 0.25 and then wanted: have a
re-mark raise the claim. No loss after 2
weeks: consider the existing rows, which keep 0.4 unless the era read learns to tell summaries apart. Fields nobody read in
a month: drop them, starting with the loudest (`cue`, `sem`, `bar`, about 13 KB a day).
**Revert.** `SELF_TUNABLES.CHAPTER_SUMMARY_CLAIM` back to 0.4; rows born at 0.25 stay at it unless a store's owner says.

**Checked 2026-11-18 (lived days 40–58, on 0.3.42–0.3.54).** Live chapter summaries: 585 at 0.25 (473 work, 111
unmarked, 1 us), 75 ever used, mean uses 0.03; 590 at 0.4 (361 work, 135 unmarked, 72 us, 20 me, 2 owner), 180 used.
Since day 40 `recall.rated` rated a 0.25 summary 11 times (mean 0.73, 27% zero, none useful) and a 0.4 one 41 times
(mean 0.12, 90% zero), against 1.01 for all ratings. No summary pruned yet. Nothing says a lowered summary was wanted.
**Keep.** The older 0.4 rows rate mostly noise, the section's "consider the existing rows" case: **Mike's call**.
**Re-read** at the first summary prunes, ~9 lived weeks in (~2027-01-01).

## Due a week after the night's own line (2026-10-30, NL1, ROADMAP's decision marked for Mike's review — no switch) — checked 2026-11-07 ("Checked 2026-11-07" above); re-read ~11-14

**What we're trying.** After the page, the reflection may send one or two whole sentences for whoever wakes tomorrow:
what stays from the night that the page doesn't say, as what happened. A fresh writer met the brief on 7 of 7 past
nights, 228-280 B, no morals. That was one pass by a writer given only the brief, so it says nothing yet about the nightly
run, where the line is one field among many.

**What to look at (read-only).** ROADMAP reads a week of real lines:
`SELECT date, page_version, json_extract(detail,'$.build') b, json_extract(detail,'$.lineRefused') refused, json_extract(detail,'$.line') line FROM reflections WHERE state='reflected' ORDER BY date DESC LIMIT 7`.
A NULL `line` on a new build means it wasn't sent; `''` means left empty, or sent back twice when `refused` is 2. For each
line: does it state a lesson, does it say what that night's page version already says (`versions` for the self page), does it
carry a bare id like `m32` (ids in words aren't rewritten), and how many bytes. Also count nights with no page written.

**What would change it.** Morals on more than about 2 of 7: tune the ask. Repeats of the page on more than about 2 of 7, or
mostly NULL: move the ask to its own step after the first `finish`, and fence that step (`server.ts#nightReading` stops at
`begun`). Sent back often: 300 B is too tight or the wording undersells it. Bare ids: strip or spell them where WK2 reads
it. Empty often is fine in itself, as long as those nights were quiet ones. **Revert.** Take the `line` bullet out of
`Reflections#instructions`; nothing is sent after that, and what's on old rows does nothing.

**2026-12-23: keep, closed.** 32 of 32 nights left a line; none closely repeated the page by a word-overlap test; of the last 14, 1 read as a moral.

## Due ~1 week after recall stopped dropping late turns (2026-10-30, LT1, ROADMAP's decision marked for Mike's review — a fix, no switch) — read 2026-11-03 (partial), below; week read 2026-11-07 ("Checked 2026-11-07" above)

**What we're trying.** A turn past `BUDGET_MS` shows its finished answer and says `lateMs`, where it used to show
nothing. Recall also got a covering index on the word index and stopped compiling a regex per card per prompt. On a
copy: cold build 416 → 110 ms, cold process 724 → 400 ms, what's shown byte-identical. A copy can't show the part
that matters, a laptop under load on the live file.

**What to look at (read-only).** First that it took: `SELECT name FROM sqlite_master WHERE tbl_name='doc_tokens'` on
`cache/cache.sqlite` lists `doc_tokens_cover`, and the `postings` lap in `runner.steps` was the build's time, once.
Then a week of `recall.decision`, split by build:
`SELECT json_extract(payload,'$.build') b, COUNT(*) n, SUM(json_extract(payload,'$.lateMs')>0) late, MAX(json_extract(payload,'$.lateMs')) worst FROM events WHERE name='recall.decision' GROUP BY b`,
and the median of `$.elapsedMs` per build. Older builds wrote no row for a dropped turn: their count is
`adapter.recall` rows with `reason` `latency-abort`. From the process log (`sessions/log/*.log`, `proc` `hook:user-prompt-submit`,
`process.end`): prompt `ms` p50, p90, max, and how many over 5,000.
Baseline: dropped turns 5.5% (158 of 2,887, days 30-38), `elapsedMs` p50 411 and p90 699 on day 38, prompt `ms` p50 512 and p90
1,174 on 10-29, max 25,457 over 10-23 to 10-30.

**What would change it.** `elapsedMs` p50 not well under about 200 ms: check the index took, then read the live file's
`page_count` and `freelist_count`, since `VACUUM` alone moved a copy's cold build 355 → 240 ms. Late turns well above
about 1% with big `lateMs`: that's stalls, so it's time for a real deadline inside `activate` (recall `NOTES`, LT1, still
open). Prompts over 5,000 ms staying common: a held lock is the likely cause, and the 30 s against 11 s question in
`docs/decisions.d` wants answering. **Revert.** The commits are small. Without the index, recall just reads as it did:
`DROP INDEX doc_tokens_cover; CREATE INDEX doc_tokens_token ON doc_tokens (token)` on the cache, or a rebuild on the older build.

**2026-12-23: keep, closed.** Typically 0.11–0.21 s since 11-29; at most about 3% late in any three days.

## Due ~1 week after the worker's cost (2026-10-30, W1, coordinator's brief marked for Mike's review — a fix, no switch) — read 2026-11-03 (partial), below; week read 2026-11-07 ("Checked 2026-11-07" above)

**What we're trying.** The per-turn worker reads what the sidebar's file carries rather than 60 full memory cards, and
the boundary's reserve reads the settled pairs once. On a copy of the corpus: 3.4 s to 1.0 s per worker, after-done
2.5 s to 0.6 s. A laptop under load is what we actually care about, and a copy on a quiet machine can't show that.

**What to look at.** A week of the live log, `~/.counterparts/store/sessions/log/*.log`, lines with `proc` `worker`, split at
the release date. Worker ms from `process.end` (p50, p90, max), the after-done share (time from `runner.done` to
`process.end` over the whole), and `runner.steps` for which step holds what is left. Baseline, 10-29: 209 workers, p50
6.4 s, p90 12 s, max 42 s, 1,593 s in the day, 75% after done. Also how many workers overlap: two or more at once for
120 s of 10-29, and 809 s of 10-30 by about 15:00 UTC (108 workers, at most four, 10 over 100 s, 2 past 300 s; 655 s of
the overlap between 12:50 and 13:10 UTC). A bad stretch like that one is part of what this has to answer: read it apart
from the p50.

**What would change it.** p50 at or below about 2.5 s and after-done under about half: keep, and drop `runner.steps` from
`LOGGED` if the rows have stopped being read. p50 still above about 4 s: read the row for the step, and the wake step on
the turns it re-renders first. Workers still overlapping for minutes a day: `docs/decisions.d/fix-worker-after-done.md`
decided against collapsing them on the old numbers; decide again. **Revert.** The commits are small; nothing to migrate.

## Due ~2 weeks after the 10-29 knobs (K1, the 10-29 read, coordinator's call marked for review — `recall.PRIME_TRAIN_SHARE`, `schemas.TAGS_KINDS_PER_NIGHT`, `self.project.line`)

**What changed.** (1) Context priming's train of thought gives no head start (`PRIME_TRAIN_SHARE` 0, was 0.5); links
and tags still prime. (2) The night's kinds ask covers 30 cards a night (was 10). (3) The wake's project line leaves a
durable row, `self.project.line`. Plus a finding, no change: why the beliefs slot only ever shows `sch_305a1aabc8fa`.
Reasons and costs: `docs/decisions.d/chore-read-1029-knobs.md`.

**What to look at, by build (read-only), from the release that carries it; re-check ~2026-11-13.**
- *Priming.* Footnote ratings by build and by priming source, the read's split: train-lifted was 44% noise / 11% useful
  (n 199; person turns 48% / 6%), link-lifted 22% / 50% (n 18), tag-primed 18% / 29%, unprimed 44% / 17%. **Bar:**
  `primed.byTrain` 0 on every row of the new build (anything else is a setting that didn't take); overall footnote
  noise not up and useful not down against 10-26..28 (noise 38–43%, useful 15–22%); shown per person turn not below
  ~1.1. Revert (`recall.PRIME_TRAIN_SHARE=0.5`) if useful falls with nothing else to explain it.
- *Kinds.* `SELECT COUNT(*) FROM memories WHERE type='schema' AND json_extract(meta,'$.role')='entity' AND kind != 'self' AND archived=0 AND body != '' AND subject_kind IS NULL`
  each morning (144 on 10-29), and each night's record in `meta` (`tags.night.<run>`: what the night set). **Bar:** the kindless
  count falls by ~20 a night until it reaches the ~10 born a day; the tags child doesn't time out (`dream.night`
  children, `code`), no `mcp.result.oversize` for phase `tags`; spot-check ten kinds the night set (people a person,
  Counterparts a project). Too many wrong → back to 10, or a smaller model ask.
- *Project line.* `SELECT json_extract(payload,'$.reason') r, COUNT(*) FROM events WHERE name='self.project.line' GROUP BY r`,
  and `ids` of the shown ones. **Bar:** it can now be read at all; if it shows on most project wakes, read whether
  sessions drew on it (ratings, quotes of the ids); if it is mostly `below-floor`, it has nothing to say yet; if it is
  mostly `no-room`, it costs nothing and shows nothing. Keep or retire it on that read (`self.WAKE_PROJECT_LINE=false`).
- *Beliefs slot (finding).* Not dated: read it when 3+ beliefs about other people pass the 0.3 floor. Did they
  show, and how were they rated against the footnotes? Beliefs about me or us stay page-only, as designed: no ambient
  door (decided 10-29; `src/core/recall/NOTES.md`, 2026-10-29).

**Revert.** `recall.PRIME_TRAIN_SHARE=0.5`; `TAGS_KINDS_PER_NIGHT` back to 10 in `src/core/schemas/tunables.ts`; the
project line's row goes with the line (`self.WAKE_PROJECT_LINE=false` writes none).

**Checked 2026-11-18 (lived days 40–58, on 0.3.42–0.3.54).** *Priming:* since day 44 `primed.train` is false on all
568 footnotes that carry a `primed`. Footnote ratings (0 noise, 2+ useful): 10-26..28 39.8% / 17.7% (n 787); days
40–48 30.3% / 24.8% (n 1,544); days 49–58 34.6% / 24.8% (n 1,402): noise down, useful up, bar met. *Kinds:* kindless
live entity cards 30 of 506 (144 on 10-29); no `mcp.result.oversize` for `tags`, no failed night. *Project line:* 0
`self.project.line` rows ever: `folder_projects` is empty on this store, so `projectOf` finds no project and the line
returns before writing; it has never shown here. **Keep** train priming at 0 and 30 kinds a night. Whether the project
line stays (it can't fire until a folder maps to a project) is **Mike's call**. The beliefs-slot finding stays undated.

**Read 2026-11-28 (by build, day-49 copy plus live; covers the four K1 rows), read-only.** *Train priming:*
`primed.train` is false on all 4,170 turns from 0.3.41 to 0.4.0 (`byTrain` 0; on 0.3.40 it was true on 119 of 119).
Footnote noise / useful: 0.3.40 22.0% / 20.9% (n 91), 0.3.41 47.3% / 13.3% (n 241), 0.3.54 35.5% / 23.5% (n 1,751;
days 59–68 32.4% / 23.0%, n 661), 0.4.0 23.3% / 20.0% (n 30), against the bar's 10-26..28 band of 38–43% / 15–22%: bar
met. Footnotes per turn (all turns; no person-turn flag exists) fell from 1.13 on 0.3.40 to 0.84–0.86 on 0.3.54 and
0.4.0, under the bar's ~1.1 per person turn, but R3S, H14 and FD1 step 5 also cut footnotes. *Kinds:* kindless live
cards 7 of 656 (30 of 506 on 11-18, 144 of 207 on 10-29); 8–23 kinds set a night (1 refused on 11-20); the tags
child's code is 0 on every `dream.night` since day 49 and no `mcp.result.oversize` for tags (only days 41 and 43, the
`dream` writer); a 12-card spot check read right, with companies filed as topics (no kind of their own) and two
born-by-mention stubs whose kind is a guess from a name. *Project line:* 0 `self.project.line` rows ever and
`folder_projects` is empty (only an explicit `joinProject` fills it), so the line can't fire on this store, as on
11-18. *Beliefs slot:* two beliefs have shown, both about the owner: `sch_305a1aabc8fa` (days 38–57, 58 turns, rated
1.03, n 29) and `sch_7774cde93e7c` (days 56–68, 55 turns, rated 1.73, n 26, 0 zeros), against ~0.98 for footnotes; 19
live beliefs, and whether 3+ about other people pass the 0.3 floor wasn't read (strength is computed, not stored).
**Keep train priming at 0 and 30 kinds a night. The project line stays open as a question for the owner: retire it
(`self.WAKE_PROJECT_LINE=false`) or keep it dormant until a folder is joined to a project. The beliefs finding stays
open until beliefs about other people exist.** Full read: the owner's private notes,
`2026-11-28-check-after-reads.md`.

**2026-12-23: keep, closed.** 11 of 979 topic cards and 0 of 50 people cards are unlabelled (144 of 207 cards in October). Place and fact cards are nearly all unlabelled (70 of 72); not checked whether that is intended.

**2026-12-23: closed, never exercised.** The line never appears, because no folders are joined as a project. Removing it or leaving it dormant isn't decided.

## Due 3–4 nights after the page split (2026-10-23, Mike's go, very lightly held, an experiment — `self.PAGE_SPLIT`)

What: the night writes the page in two lanes instead of two whole-page rewrites. The page writer, in a child of its
own and first, amends every section but `## Core` from the day; the reflection writes `## Core` alone; each held at
the door (what is outside a lane is kept as it stood, and said). A sentence kept word for word keeps its cites.

Look at, per night since install (read-only):
- one writer and one reflection version a night, each touching only its sections:
  `SELECT json_extract(payload,'$.by') AS by, json_extract(payload,'$.laneKept') AS kept, COUNT(*) FROM events
   WHERE name='self.page.revised' AND day >= <install day> GROUP BY 1, 2;`
  (`laneKept` non-null means a write strayed and was held; a few is fine, every night is a prompt to fix);
- `## Lately` current (it names the last few days), `## Core` stable night to night (Mike reads the pages);
- cites kept: `claimsCarried` on the same rows, and the share of page sentences with a cite (5 of 62 on 10-23);
- the dream child's context smaller (its `childUsage`, once logged), the writer child's own cost, and doctor's
  Nightly run line for "the page writer was missed";
- the page's size: the reflection can only cut Core when held past the room.

Changes it: Core drifting or empty, Lately stale, the writer missed most nights, or Mike preferring the old pages.
Revert: `self.PAGE_SPLIT=false` (one switch: the writer back inside the dream's child, both rewriting the whole
page, nothing carried), or revert the PR.

## Due 7 nights after the day summary (2026-10-23, Mike's go 15:32, lightly held — `self.DAY_SUMMARY`)

What: day's end leaves a few lines about the day (600 characters at most) with its closing `self_page` call, on the
night's `self.page.writer.ran` row; the dream's bundle opens with it ("## today, as day's end told it"); the
reflection reads the last 21 days a line a day (a day without one, by its chapters). Replay on the 10-23 corpus: the
dream +~640 characters, the reflection +~5k (4 parts either way, the same memories shown).

Look at, after 7 nights (read-only):
- a summary every night: `SELECT json_extract(payload,'$.about'), json_extract(payload,'$.outcome'),
  length(json_extract(payload,'$.summary')) FROM events WHERE name='self.page.writer.ran' AND
  json_extract(payload,'$.summary') IS NOT NULL ORDER BY seq;` and the dream opened with it:
  `SELECT json_extract(payload,'$.daysEnd') FROM events WHERE name='dream.begun' ORDER BY seq DESC LIMIT 7;`
- read 3 dream journals (`counterparts night show <drm_…>`): do they open from the day summary's framing?
- does the reflection's entry name a pattern across days it could not have seen before (one older than the 3 days of
  chapters)?
- Mike reads.
- ~~the known misread (0.3.34)~~ **fixed in 0.3.35 (#609)**: a summary sent alone and then a page now reads `revised`
  and keeps the summary. For nights on 0.3.34 only, the old reading: a night whose `self.page.writer.ran` row says `nothing-to-say` with a summary,
  followed by a page version from day's end that same night, means it sent the summary alone and then wrote a page
  anyway: the row misreads that night. Count how often: the nights from `SELECT json_extract(payload,'$.about')
  FROM events WHERE name='self.page.writer.ran' AND json_extract(payload,'$.outcome')='nothing-to-say' AND
  json_extract(payload,'$.summary') IS NOT NULL;`, each beside that night's page versions (`counterparts night
  last` / the dashboard's page strip); a few is the prompt's slip, many is a fix.

Changes it: journals that only echo the summary, a reflection that reads the timeline as instructions, summaries
past the cap night after night. Revert: `self.DAY_SUMMARY=false` (no summary asked for or kept; the dream's and the
reflection's bundles exactly as before), or revert the PR.

## Due 3–4 nights after day's end (2026-10-23, Mike's go 15:32, lightly held — `self.DAYS_END_INPUT`, `dream.REFLECT_ROOM_ORDER`)

What: the page writer is called day's end and reads the day as told (each chapter of the day by its summary, with
its address; the day's 12 strongest memories with ids, which Lately may cite). The reflection's room is filled long
view first: the page, its last reflections and the dream's own summary; the whole core, the candidates (every one
until 0.3.35's cap: 30 a night since) and the 10 most felt, a line each at least; the last 3 days' chapters by their summaries; what the dream changed and at most
40 older memories it saw (tonight's new ones only in `recent`); then the rest. Replay on 10-22/10-23: shownAs went
from 0 core / 0 candidates (lined 75, all chapter lines) to every core memory and candidate lined, at 89–92k a night
across 4 parts (was ~105k).

Look at, per night since install (read-only):
- the reflection showed the long view every night, core, candidates and felt each shown (0.3.34's release check:
  the shownAs on a copy): `reflections.detail` `fit` (`lined` and `whole` ≥ core +
  candidates) and `chaptersAs = 'summaries'`. Until 0.3.35 a finish dropped `chaptersAs`, so this finds only begun
  rows on 0.3.34; from 0.3.35 a finished row keeps it, with the lanes shown (`detail.lanes`):
  `SELECT date, state, json_extract(detail,'$.lanes'), json_extract(detail,'$.fit') FROM reflections WHERE json_extract(detail,'$.chaptersAs')='summaries';`
- Lately reads as the day, and cites: the page's trace (`counterparts doctor`'s "Self page claims" line, claims with
  no memory behind them falling from 57 of 62);
- one page version per child per night (with the page split's check above);
- Mike reads the pages.

Changes it: Core or the reflection's entries getting worse without the chapters' words (it can recall a chapter by
its address: count recalls of `epi_…#N` in the reflection child), Lately thinner, or a night's parts going past 4.
Revert: `dream.REFLECT_ROOM_ORDER=false` and/or `self.DAYS_END_INPUT=false` (each puts back exactly what was), or
revert the PR. The name stays either way.

**Checked 2026-11-18 (late, lived day 58, on 0.3.46–0.3.54: holds).** `reflections` since 10-24: 24 rows on 24 dates,
all `reflected`, 23 with `chaptersAs = 'summaries'`. Days 44–58: every row shows the whole core (18–19), 30
candidates and 10 felt (`detail.lanes`), with `lined` 105–244; `fit.parts` is 4 every night since day 44 (the last 5
was day 33). Candidates not shown climb 140 → 205, the cap working. Page versions (`self.page.revised`) 1–3 a night on
days 49–58. The trace line and Mike's read of the pages need `doctor` or Mike and weren't read. **Keep.** Re-read only
if `parts` goes past 4.

## Due 3–4 nights after the candidates' cap (2026-10-24, R1, Mike's go 10:58, lightly held — `dream.REFLECT_CANDIDATES_CAP`)

What: the reflection is shown at most 30 core candidates a night (`REFLECT_TUNABLES.CANDIDATES`): the 20 strongest
felt and newest, and 10 rotated through the rest, the least recently shown first (by the `shown` of the last 30
reflections), so every candidate still comes round to be cited, felt and marked — the reflection's cites and feelings
are the core lanes' strongest feed. The rest are one line, "+N more candidates, not shown". Replay on the 10-24
corpus (composition only): candidates 132 → 30, their lines ~29.3k → ~8.6k, the bundle 85.1k in 4 parts → 73.6k in 3.

Look at, per night since install (read-only):
- the counts every finished reflection keeps — core, candidates, felt shown and the candidates not shown:
  `SELECT date, state, json_extract(detail,'$.lanes.core') AS core, json_extract(detail,'$.lanes.candidates') AS candidates, json_extract(detail,'$.lanes.felt') AS felt, json_extract(detail,'$.lanes.candidatesNotShown') AS not_shown, json_extract(detail,'$.fit.parts') AS parts FROM reflections WHERE json_extract(detail,'$.lanes') IS NOT NULL ORDER BY started_at;`
  candidates 30 while there are more than 30, not_shown about the backlog less 30, parts 3 where they were 4;
- promotions keep coming (`core_events` `promoted` by day), from the tail as well as the head: a candidate promoted
  that was outside the night's first 20 says the rotation works.
- the felt lane: the cut candidates join its pool (replay: felt of 24 → 50). Do its 10 slots fill with candidates the
  cap cut instead of the other felt memories (people, moments)? `lanes.feltFromCut` counts the felt shown that were
  cut candidates (recorded from 0.3.35's fix to this lane; absent on rows before it):
  `SELECT date, state, json_extract(detail,'$.lanes.felt') AS felt, json_extract(detail,'$.lanes.feltFromCut') AS felt_from_cut FROM reflections WHERE json_extract(detail,'$.lanes.feltFromCut') IS NOT NULL ORDER BY started_at;`
  a night or two at 0–3 of 10 is the pool doing its job; most nights at 7+ of 10 means felt has become a second
  candidates lane, and `feltAll` should filter on every candidate, not the capped ones.

Changes it: the core stops growing, or the reflection's entries or the page lose a thread they used to carry from an
older candidate. Revert: `dream.REFLECT_CANDIDATES_CAP=false` (every candidate, exactly as before; the lane counts
are still kept), or revert the PR.

## Due 3 nights after the unmarked offer's record (2026-10-24, D1, a fix — no switch of its own)

What: from 10-10 to 10-23 no reflection row recorded `detail.unmarked`. On a night with a dream the fixed parts (the
dream's saw list, the chapters, the page) took the whole room, the offer's reserve was bounded by what was left (0),
every offered id waited and was dropped, and an empty offer wrote no key. 0.3.34's room order (`dream.REFLECT_ROOM_ORDER`)
already shrank the fixed parts; this fix holds the offer's lines back like the long view's, whatever the room, and
always records it: `detail.unmarked` (the ids offered, `[]` too), `detail.unmarkedMarked` (the offered ids it marked,
across finishes), and `counts.unmarkedOffered` / `counts.unmarkedMarked`. The 10-24 night (0.3.35) may already show
an offer; the "every row has the key" check starts at the first night of the release that carries this.

Look at, per night since install (read-only):
- every reflection row has the key, and how many it was offered and marked:
  `SELECT date, state, json_type(detail,'$.unmarked') AS has_key, json_array_length(detail,'$.unmarked') AS offered, json_array_length(detail,'$.unmarkedMarked') AS marked, json_extract(detail,'$.counts.unmarkedOffered') AS c_offered, json_extract(detail,'$.counts.unmarkedMarked') AS c_marked, json_extract(detail,'$.build') AS build FROM reflections ORDER BY started_at DESC LIMIT 7;`
  `has_key` should read `array` on every row from the release on (a begun, unfinished row too);
- the marks themselves, per night, and where they went:
  `SELECT r.date, m.about, COUNT(*) FROM reflections r, json_each(r.detail,'$.unmarkedMarked') j JOIN memories m ON m.id = j.value GROUP BY r.date, m.about ORDER BY r.date;`
- the pool: `SELECT COUNT(*) FROM memories WHERE type='memory' AND archived=0 AND about IS NULL AND kind IN ('fact','entity','place','skill') AND origin_scope LIKE '/%' AND COALESCE(source,'') NOT IN ('dreamed','reflection');`
  (about 13 on the 10-24 copy, after Mike's 10-21 hand pass).

Changes it: `offered` 0 on a night the pool is not empty means the offer is filtered before the fit — first suspect
the folder setting (`server.ts#folderOn` answers "off" for every folder when the scopes file will not read, which
drops every candidate, all of which carry a directory scope). Marked 0 for three nights with a pool says the prompt
line is ignored, not lost: read an entry's `about` part. Revert: the record is a record; the room change goes with
`dream.REFLECT_ROOM_ORDER=false` (#383's bound, as before), or revert the PR.

## Due ~7 nights after own-write (2026-10-24, R2, Mike's go, lightly held — `physics.OWN_WRITE_GATE`) — checked 2026-11-01, below

What: use credit refuses the session that wrote a memory on its birth day (`own-write`), not every session. Another
session that draws on a newborn memory credits it once that day (0.1, a glimpse); unknown or unbound writers ("mcp",
a null origin) keep the old birth-day rule, and a return on the birth day is still refused for everyone. With
parallel sessions, new memories will now routinely get a reinforced day at birth, which feeds promotion.

Look at, over ~7 nights since install (read-only):
- promotions by day (`core_events` `promoted`) and the core's size, against the week before: a clear jump with no
  change in what is written says birth-day credit is pushing memories through;
- how many memories got a use on their birth day from another session, and whether they are the ones being promoted.

Changes it: core growth that outruns the reflection's capacity to read it, or promotions of memories that were only
glimpsed. Revert: `physics.OWN_WRITE_GATE=false` (exactly as before), or revert the PR.

## Due ~7 nights after daily consolidation (2026-10-24, E1, Mike's go 14:19, lightly held — `sleep` `CADENCE.consolidate`) — checked 2026-11-01, below

What: the consolidate phase, which decides the core, runs at every lived day's sleep instead of every third. The only
reason given for 3 was v0's "every 3 days"; eligibility is arithmetic over rows written in real time, so waiting
gained nothing. The cap stays at 3 a night (`CORE_MAX_PER_SLEEP`), now literally per night. Replay on the 10-24
corpus: the same 12 core at the end and the same 12 promotions, landing earlier (the first three on day 8, not day
10); at most 3 on any night (day 8: 3, day 9: 2). On the live record the last
consolidation (lived day 31) had nothing waiting at the cap, so the first daily night should promote 0–3, not a burst.

Read it together with R2's own-write entry (0.3.35: a memory can be credited the day it was written by any session
but the writer's, so a newborn can earn a reinforced day at birth). R2's entry is just above; both
feed the core, so split the nights by build: R2 alone from 0.3.35's arrival day, both from 0.3.36's (`meta`
`build.<version>.since`; `counterparts doctor`'s Builds line).

Look at, per night since install (read-only):
- promotions per lived day, by lane: `SELECT day, COUNT(*) AS promoted, GROUP_CONCAT(lane) AS lanes FROM core_events WHERE action = 'promoted' GROUP BY day ORDER BY day DESC LIMIT 14;`
  expect 0–3 most nights, where it was 0–3 every third night (live, lived days 10 → 31: 3, 3, 3, 3, 2, 1, 0, 1);
- the consolidate pass every night, and what waited at the cap: `SELECT e.day, json_extract(e.payload,'$.promoted') AS promoted, json_extract(c.value,'$.skipped."promotion:cap"') AS cap_waiting, json_extract(c.value,'$.status') AS status FROM events e, json_each(e.payload,'$.phases') c WHERE e.name = 'sleep.cycle' AND json_extract(c.value,'$.phase') = 'consolidate' AND json_extract(c.value,'$.status') LIKE 'ran%' ORDER BY e.seq DESC LIMIT 14;`
  one `ran` / `ran-nothing-found` row per lived day; `cap_waiting` empty or small;
- the core's size (`counterparts core`, or the dashboard's Self page) against 0.3.35's.

What would change it: a core growing faster than ~3 a week for more than a week, or promotions Mike reads as wrong
(a memory demoted soon after). Revert: `CADENCE.consolidate` back to 3 in `src/core/sleep/tunables.ts` (one number;
the dashboard and mechanisms read it).


## Due ~7 lived days after cue learning (2026-10-24, R3, Mike's go 14:01, ships on its own store bump — `physics.CUE_LEARNING`) — checked 2026-11-01, below

What: a credited use or a rating of a shown memory wires that turn's index words to it (`cue_edges`: token, memory_id,
weight, last_day, source); a learned pair then reads as one more cue at the word's share of the turn, so a bare word
can bring its memory back loud after a few credited uses (the ping → pong demo: 4th → 1st loud after 3 credits in the
test). Bounded per pair (`CUE_W_CAP` 1), per word (`CUE_MAX_OUT` 1.5), fading with lived days (`S_CUE` 60). Only words
already in the word index are learned; an owner erase deletes the memory's pairs.

Look at (read-only):
- growth and shape: `SELECT COUNT(*) AS pairs, COUNT(DISTINCT token) AS words, COUNT(DISTINCT memory_id) AS memories, ROUND(MAX(weight),2) AS top, ROUND(AVG(weight),3) AS mean FROM cue_edges;`
  and the strongest: `SELECT token, memory_id, ROUND(weight,2), source, last_day FROM cue_edges ORDER BY weight DESC LIMIT 20;`
  expect a few hundred pairs a week, a handful near the cap; a token with dozens of memories means a common word slipped through;
- the demo, live: a bare "ping" in a fresh session brings the ping memory back first and loud;
- footnote ratings (noise vs useful, mem_2d998d1c230c baseline 47% / 18%) by build, from `recall.rated`: learned pairs
  should not raise noise.

Not stored: how many memories a learned pair reached each turn (`learned` on the activation stats is reported, not
recorded), so whether a footnote came by a learned pair can't be read from the store yet; adding it to
`recall.decision` is a follow-up if the check needs it.

Changes it: noise rising, a common word wiring to many memories, or a memory Mike reads as wrong surfacing by a learned
word. Revert: `physics.CUE_LEARNING=false` (nothing recorded, trained or read; the table stays), or revert the PR.

## Due ~7 lived days after the cue stop-list (2026-11-01, R3S, Mike's call 11-01, lightly held; shipped in 0.3.45 beside #710, #712 and #714, read live and by build, split by turn)

What: words on `associate.CUE_STOP_LIST` (path fragments `tmp uds sock cross etc usr var`, a hex id of 7+ characters,
acknowledgements `sounds good ahead let okay yes yeah yep sure fine cool great thanks fyi`) learn no cue pair, dropped
at the cue flush and counted (`cueStopped` on the `associate.flush` row), and their old pairs are not read. No row was
edited: old stop-listed pairs stay in `cue_edges` and fade and are swept as any pair does. On the 11-01 copy they were
317 of 3,184 pairs (about 10%, and 10% of the weight), so this is hygiene, not the cause of the ~10× growth.

This was meant to ship alone so a before-and-after would be its own. It didn't: 0.3.45 also changes the night (#712), the write path (#714) and raw retention (#710, #715). From v0.3.44 to this release `src/core/recall`, `associate` and `physics` change only through R3S's commits, so those three could move footnotes only indirectly. New pairs and `cueStopped` are this list's own and read as they are.

**The main read is live, by build, split by turn:** turns holding a listed word against turns with none, on footnotes per turn and rated noise / useful, 0.3.45 against the 11-01 read. Turns with none are the control: on the copy 5 of 5 didn't move, and anything else in the release would hit both groups. This may touch many turns rather than a corner, since the list is everyday replies; the share isn't measured. Listed-word turns against the rest, joined through the host's transcripts (`~/counterparts-notes/2026-11-01-briefs/habituation-replay/moments.py`, its dates moved; Claude Code sessions only, about 94% of turns matched on 10-26..31). Read-only, counts only in the output; the prompt text stays in temp. The before side comes from the same script on the same fresh store copy, with pre-0.3.45 dates. Limits: other hosts' turns don't get split, and the match is by time, not a shared id. Match listed words with the shipped `cueStopPredicate`, not a copy of the list. `recall.rated` joins `recall.decision` by `session` and `turn`.

If a replay is wanted, it's `~/counterparts-notes/2026-11-01-briefs/habituation-replay/replay.ts` on a store copy with a second arm with the list emptied. That needs a small change: it overrides only `cp.recall.tunables`, and `cueStop` is set in the Associate constructor. It's an estimate (that replay reproduced 66.5% of live footnotes) and counts only: footnotes R3S adds have no rating in a replay, so it can't say whether they're noise. `tools/replay/` doesn't do this (it feeds v1's recorded month into a fresh store), and `harness --set associate.CUE_STOP_LIST` is refused; `compare --base/--branch` is the harness's way. ROADMAP holds this read.

Look at (read-only, rows since the release that carries it, 0.3.45; `<ms>` its install time, `<build>` `0.3.45`):
- new pairs a week: `SELECT COUNT(*), COUNT(DISTINCT token), COUNT(DISTINCT memory_id) FROM cue_edges WHERE created_at >= <ms>;`
  against the 11-01 read's ~3,200 in its first week. That week began from an empty table and a retrained pair keeps its
  `created_at`, so this number falls some with no change at all; `updated_at >= <ms>` counts pairs touched;
- the stop-listed share of what training sent: `SELECT SUM(json_extract(payload,'$.cueStopped')), SUM(json_extract(payload,'$.cueDeltas')) FROM events WHERE name='associate.flush' AND json_extract(payload,'$.build') >= '<build>';`
  (a string compare, fine while versions keep their width). `cueStopped` is new, so there is no 11-01 count. The nearest
  baseline: on the 11-01 copy 7.4% of the words in recorded turns were on the list (1,473 of 19,806), an estimate, since
  not every turn is credited; the 10% is of pairs, another unit. And no new row on a stop-listed word:
  `SELECT token, COUNT(*) FROM cue_edges WHERE created_at >= <ms> AND token IN ('tmp','uds','sock','cross','etc','usr','var','sound','good','ahead','let','okay','yes','yeah','yep','sure','fine','cool','great','thank','fyi') GROUP BY token;` (expect none; hex ids aren't named here, `cueStopped` counts them);
- the widest new words: `SELECT token, COUNT(*) n FROM cue_edges WHERE created_at >= <ms> GROUP BY token ORDER BY n DESC LIMIT 20;`
  (counts only; without the `created_at` the old listed rows, still in the table and not read, top it): a new fragment or
  filler class at dozens of memories is the next candidate;
- footnote ratings by build from `recall.rated` (noise / useful), read as R3's row reads them: the 11-01 read was 40.7% /
  16.7% (n 1,500). Expect a small move at most: a listed word still matches a memory that holds it, only its learned
  pairs are gone. Read turns made of listed words on their own: the turn's bar is relative, so quiet pairs lower it and other
  memories clear it. On the 0.3.45 copy, of 7 such prompts through the hook, footnotes went 1→4, 1→5, 2→1, one swapped, 3 the
  same; 5 prompts with no listed word didn't move. "sounds good, go ahead" can bring more footnotes, not fewer.

Changes it: a stop-listed share well above the 7–10% above, or new filler or path words at the top of the fan-out → widen
the list or move to a rule (a minimum informativeness for learned words) instead of naming words. Growth still ~3,000 a
week with the noise share small → the growth is ordinary words and the question is the training rate or the floor, not this list.
Listed-word turns getting more footnotes than the control, with noise up on those turns → look at the relative bar or a floor on those turns; the list staying right and the bar being wrong is a possible outcome, so don't default to pulling the list.
A stop-listed word Mike wants learned → take it off. Undo: `CUE_STOP_LIST = []` (nothing filtered, cue learning exactly
as before, the old pairs read again).

**Checked 2026-11-18 (17 days on 0.3.45+, counts only; the listed-word against control split was not run).** New
`cue_edges` since 0.3.45's install (11-01): 5,105 pairs over 1,915 tokens and 557 memories; by week 2,123, 1,943, then
1,039 in the last ~3.4 days, down from ~3,200 the first week (part of the drop is retraining, which keeps
`created_at`; 7,293 pairs touched). No new row on a listed word. `cueStopped` is 3,412 of 42,629 cue deltas (8.0%),
inside the 7–10% expected. Footnote noise / useful: 31.1% / 28.8% on 0.3.45, 27.8% / 25.4% on 0.3.46–0.3.53, 37.3% /
23.7% on 0.3.54, against 40.7% / 16.7% on 11-01 (not R3S's alone). The widest new words fall in two classes, each at
16–41 memories: filler (`stuff`, `basicalli`, `bit`, `doing`, `did`, `try`, `mayb`) and what looks like the host's own
agent text (`delegat`, `subagent`, `indent`, `authoriti`, `forg`): the section's "new filler class at dozens of
memories". **Keep** the list; widening it or moving to a rule (a minimum informativeness for learned words) is
**Mike's call**. The by-turn split stays ROADMAP's.

## Due ~2026-11-06: folds keep named ids (2026-10-30, FI1, a lost-information fix; no switch of its own, `recall.SEE_ALSO_NAMED_IDS` still rules what's read)

What: a fold or merge writes `Names: mem_…, mem_…` as its last line, with what its sources named and it didn't: each
as the memory that holds now, never a source, never one recall couldn't show, never one closed to the night, at most
4 named in all. See-also reads that line, and now asks the folder setting of what it would bring.

Read (read-only, by build):
- `SELECT dream_id, ref, json_extract(detail,'$.names'), json_extract(detail,'$.namesPast') FROM dream_changes WHERE
  action IN ('gist','merge') AND undone = 0 AND json_extract(detail,'$.build') >= '<the build that carries it>'`: how
  many folds and merges kept any, and how often `namesPast` is above 0 (if often, 4 is too few).
- For a fold that kept one: `recall.decision` rows whose footnotes have `via: "see-also"` and `seeAlso.by` that fold,
  and the `recall.rated` scores for those ids against plain footnotes (the PP1 check's bar).

Not this check: the bare "ping" on the live store. The 10-27 fold keeps no id, and only new folds carry them, so that
ping fails before and after. On a copy of the 10-30 snapshot, a new fold over two notes naming the rule kept its id,
and once the fold had a learned pair (seeded at 0.5, what one rated use writes) the bare "ping" brought the rule as
`See also`, by that fold. That night's bundle didn't offer those notes, so they were written into the copy's `shown` by
hand; a real night folds what it's shown. With no learned pair of its own a new fold doesn't show for a bare word, so it
brought nothing yet.

Changes it: see-also'd memories from folds rated worse than plain ones, kept ids that are mostly noise (a fold's sources
naming each other's neighbours), or folds with a line of ids rated or found worse by meaning, since the ids move the
vector (numbers in the decision; leaving the line out of what's indexed is the fix to try). Revert: the PR; what's
written stays as text, and is harmless.

**Checked 2026-11-18 (0.3.42 on, barely exercised).** Since 0.3.42, 43 live gists and 10 merges in `dream_changes`;
one kept a `Names:` line (mem_6a82413e8008, a 0.3.42 gist, 4 ids), and `namesPast` was never above 0. That gist
brought a see-also footnote once (`seeAlso.by`), unrated. The mechanism works; one fold is no read of its worth, and 4
is not too few. **Keep.** **Re-read** when ~5 folds have kept names, with PP1's ratings.

**Read 2026-11-28 (lived day 68), read-only.** 74 gists and merges since 0.3.42 (53 on 11-18, so 21 new, 6 of them on
0.4.0), still 1 with a kept `Names:` line (`mem_6a82413e8008`, 0.3.42, 4 ids), `namesPast` never above 0. Since day 57
only one source of any gist or merge names an id at all, and that id (`mem_18171d2a7f84`) has no `memories` row, so
leaving it out is right: the mechanism isn't failing, almost nothing it would keep ever arrives. That fold's see-also
footnotes: 1 row (day 58, unrated), the one 11-18 found, nothing since. **Keep; not enough data. The 11-18 re-read
trigger (~5 folds having kept names) is far off.** Full read: the owner's private notes,
`2026-11-28-check-after-reads.md`.

**2026-12-23: closed, no longer matters.** Only 2 of 242 summaries ever kept an id, and see-also, which read them, was turned off in 0.4.9.

## Due ~3 lived days after see-also from named ids (2026-10-29, PP1, ROADMAP go 10-29 13:09, an experiment — `recall.SEE_ALSO_NAMED_IDS`, `SEE_ALSO_MAX`, `SEE_ALSO_TITLE_BYTES`) — checked 2026-11-02, below; re-check ~11-09

What: a memory a turn shows (loud or a cued footnote) whose text names another memory's id (`mem_…`) brings the
memory that holds now along as one `See also:` footnote, one per shown memory, two a turn, after every other
footnote; never one the turn could not show (removed, archived, superseded, below reach, a belief…), already shown
this turn or session, written by this session, habituated, or inhibited. It is credited and rated as an ordinary
footnote: a use trains the turn's words to it. Estimated from the 10-29 snapshot: 42 of 1,711 footnotes would have
brought one along (~2.5%).

Read (read-only, by build):
- how many ride along, and how they are rated against plain footnotes, joined by session and id:
  `SELECT json_extract(f.value,'$.via') AS via, COUNT(*) FROM events e, json_each(e.payload,'$.footnotes') f WHERE e.name='recall.decision' AND json_extract(e.payload,'$.build')='<build>' GROUP BY via;`
  then the `recall.rated` rows' scores for the see-also'd ids (`seeAlso.by` names the memory that brought each)
  against the footnotes of the same days. **Bar: see-also'd memories rated at least as well as footnotes**
  (mean score, share rated 0);
- the ping demo on the live store: after install, a bare "ping" in a fresh session shows the rule
  `mem_0ca7f032368a` — by see-also beside the note `mem_66bb7d836201` the first time; once a session has used
  the rule, `cue_edges` has `ping → mem_0ca7f032368a`, and a later fresh "ping" shows the rule with no `via`.
  `SELECT token, memory_id, weight FROM cue_edges WHERE token='ping';`
- bytes: `bytes` and `budgetTrimmed` on turns with a see-also'd footnote against the rest; a see-also line is
  ≤ 132 bytes, ≤ 342 for two with the footnote header.

Changes it: see-also'd memories rated worse than footnotes (noise: lower `SEE_ALSO_MAX` to 1, or read only the
footnotes' texts), or the rule still missing "ping" after a credited use (look at the turn's `seeAlso.by` and the
rule's verdict). Revert: `recall.SEE_ALSO_NAMED_IDS=false`.

**Checked 2026-11-18 (the 11-09 re-check, lived days 43–58, 0.3.46–0.3.54).** 18 see-also'd footnotes of 3,152 since
day 43; 12 rated (joined by session and id): mean 0.50, 58% zero, against plain footnotes over the same days 0.99, 32%
zero (n 2,364). With 11-02's 8 that is ~20 rated at about half the plain mean, and the bar missed twice. The ping
demo: `cue_edges` has `ping` to mem_66bb7d836201 (0.51) and mem_4892da5d1aa3 (0.86), still not to the rule
mem_0ca7f032368a. **Tune or revert: Mike's call** — the section's next step is `SEE_ALSO_MAX` 1 (or reading only the
footnotes' texts); revert is `recall.SEE_ALSO_NAMED_IDS=false`. At 18 a fortnight its cost is small either way.

**Read 2026-11-28 (lived day 68), read-only; same method as 11-02 and 11-18 (each footnote joined to the first later
`recall.rated` of the same id in the same session).** Days 59–68: 6 see-also'd of 919 footnotes (0.65%), 3 rated, mean
0.67 / 33% zero, against plain 0.97 / 32% (683 rated); 0.4.0 alone (days 66–68) 3 see-alsos, 1 rated (1.00), plain
0.95 / 27% (106). All of 0.3.41 on (days 39–68): 39 see-also'd, 26 rated, mean 0.58 / 54% zero, against plain 0.96 /
33% (4,022 rated). By window, see-also vs plain mean: days 38–42 0.64 vs 0.87, days 43–58 0.50 vs 0.99, days 59–68
0.67 vs 0.97. The bar is missed a third time by about 0.4, on a sample no longer one rating's swing. The ping demo:
`cue_edges` for `ping` still has no edge to the rule `mem_0ca7f032368a` (edges to `mem_4892da5d1aa3` 0.74,
`mem_66bb7d836201` 0.44, two at 0.02). **Open: tune or revert is still the owner's call, unchanged from 11-18. Next
step in the section: `SEE_ALSO_MAX` 1, or reading the footnotes' texts; revert is `recall.SEE_ALSO_NAMED_IDS=false`.
At ~6 a fortnight the cost is small either way.** Full read: the owner's private notes,
`2026-11-28-check-after-reads.md`.

**Reverted 2026-12-15 (WK3, the 12-15 partials review C1; ROADMAP decided): `recall.SEE_ALSO_NAMED_IDS` is false by
default.** Days 69–85: 21 rated, 0.52 mean / 71% zero against plain 0.89 / 35% (weighted 0.105 vs 0.142), the bar
missed a fourth time; both tunes are no-ops on live data; `ping` still has no edge to the rule. Undo: set it back to
true. Nothing left to read here; closed.

## Due ~3 nights after S2 (2026-10-26, Mike: "sounds good", lightly held — `coverage.UNRECORDED_OWED_PIECES`, `dream.OWED_COUNTS_AS_NEW`)

What: an ended session that left no record of its own (no handback, "nothing new", chapter or write-up) is owed
from one unwritten piece, whatever its span; in-session notes still claim their own turns. When a night would run for
its catch-up alone (`too-little-new`), each session owed from an earlier day counts as one new memory toward the
dream's three. "Last here" names a later session with no chapter (with its newest memory) before the older chapter.
H0 `checkins`: 0 → 10 of 10 owed, no night → a night every morning (3 whole), 10 parts in the week, one a check-in.
Estimated on the 10-24 corpus snapshot (12 days, 10-12..10-23, from the `adapter.ask`, `coverage.*` rows): ~2.6 more
sessions owed a day (~1.3 unwritten pieces each, one small part each) beside ~0.6 owed before; nights then plan ~7
parts where they planned ~5. A one-time bump the first night after install: what ended in the last ~3 days with
unwritten pieces (~8 short parts).

Read (read-only, by build; never the live store's text):
- owed rows per day and their size: `SELECT substr(json_extract(payload,'$.from'),1,10) AS d, COUNT(*), SUM(json_extract(payload,'$.pieces')) FROM events WHERE name='coverage.owed' AND json_extract(payload,'$.build')='<build>' GROUP BY d;`
  expect ~3 a day, most 1–3 pieces;
- the night's catch-up rows (`adapter.night.writeup`): `parts`, `written`, `left`, `batches` per night — expect one
  batch and `left` 0 on an ordinary day; `doctor`'s Catch-up line, and whether "N short headless runs (claude -p, the Agent SDK)"
  (since S2c; was "N small, not known as a person's session") or "lost unwritten this week" grow (headless `claude -p` sessions under the floor are owed in
  the ledger, kept and never taken — `pointable` holds them to the floor: if that count climbs, give the ledger
  the host's word on who is a person); and nights launched as `night:owed-as-new` that ended as the catch-up alone
  (`dream.night` children `skipped-too-little-new`): the catch-up did not deliver what the gate counted;
- the write-ups themselves: second-hand memories of a short session (`json_extract(meta,'$.secondHand')`), and how
  many parts were answered `[]` with a reason — a lot of "nothing worth keeping" says the one-piece floor is too low;
- a morning wake in a folder with check-ins after a chapter: "Last here" names the newest session, then "Before it".

Changes it: write-ups of one-line sessions that are all noise (raise `UNRECORDED_OWED_PIECES`), or a night that no
longer fits (parts `left` > 0 on ordinary days). Revert: `coverage.UNRECORDED_OWED_PIECES=1e9`,
`dream.OWED_COUNTS_AS_NEW=false`; the "Last here" change has no switch (revert the PR's `laterHere`).

## Due ~5 days after Today so far (2026-10-24, W1, Mike's go 17:45, lightly held — `self.TODAY_SO_FAR`, `self.YESTERDAY_FROM_SUMMARY`)

What: at a session start the wake carries "Today so far here:" under the Yesterday line: today's chapters written in
this folder before the one "Last here" names (newest 4, each by time, title, id and its summary's first sentence cut
at 120 bytes), and "Last here" no longer lists them as "Before it" / "+N more". The Yesterday line opens "Yesterday,
in day's end's words:" with day's end's summary when (a) every memory it cites is nameable in this wake, (b) every
chapter that day is from this folder or a scope-on folder, and (c) every folder that wrote a memory that day is too
— archived and merged rows included, a memory lived that day included wherever it was written up, and a row with no
folder failing it (review of #614). Otherwise the old chapter list. Corpus replay (10-24 corpus, 15:00 on 10-23, every folder's scope on): ~/counterparts
8,799 → 8,941 bytes, ~/counterparts-phone 8,628 → 8,673; the new line cost 3 "Still open" items in each (Still open
keeps its first item and its count); start time within noise (numbers in the PR). W1b (10-24, Mike 21:11, lightly
held): the summaries now step down to titles before "Still open" drops an item — on the same replay Still open keeps
2 items instead of 1 in both folders, and "Today so far" shows titles only.

The wake writes no row, so read it where it lands (read-only):
- two or three mid-day session starts, one in ~/counterparts and one in another folder: the SessionStart context in
  each transcript. Each chapter named once; "Today so far" ≠ "Today, elsewhere"; nothing from a scope-off folder;
- whether the summary ever shows. Day's end's summaries: `SELECT json_extract(payload,'$.about') AS about, json_array_length(json_extract(payload,'$.summaryCites')) AS cites FROM events WHERE name = 'self.page.writer.ran' AND json_extract(payload,'$.summary') IS NOT NULL ORDER BY seq DESC LIMIT 7;`
  then replay the next morning's wake on a copy of a nightly snapshot in a temp dir (never the live store) to see which
  gate held it back. Expect it to fall back on days with work in a scope-off folder, or with a cited work memory from
  another folder (only about-me cites cross);
- whether the Still-open items it costs in a full wake are missed (Mike's read; since W1b it gives up its summaries
  first, and its titles still cost Still open past its first item), and whether the summaries are missed when they go.
- **Y1 (2026-10-25, fix):** in 0.3.36 the summary never showed: every chapter's summary memory was born with no
  folder (42/42 on 10-24), and a memory with none fails the gate. Now a chapter's summary records its chapter's
  folder, and one written before is read in its chapter's folder. After the release that carries it: new summary
  memories have `origin_scope` (`SELECT COUNT(*), COUNT(origin_scope) FROM memories WHERE type='memory' AND
  source='episode' AND created_at > <install ms>;` equal counts), and the snapshot replay above names the check that
  still holds a day back. On the 10-25 snapshot copy, 10-24 (the one day with a summary) still fell back in
  ~/counterparts even with every folder's scope on: day's end cited a ~/motelier memory marked `work`.
- **Y2 (2026-10-25, roadmap's rec, Mike "sounds good", lightly held):** a cite now crosses folders on its folder
  alone (this folder, or one whose scope setting is on: the same rule as (b) and (c)), whatever its mark; "only
  about-me cites cross" above no longer holds. Still out: a cite, chapter or memory that day from a folder set off
  or paused, a denied cite, a cite with no folder, and anything from another folder when the scope setting can't be
  read. A cite the night wrote (a dream's merge or gist, a reflection's entry) is filed under the folder the night
  ran in, so it is read by its originals' folders instead, a few merges deep, and fails when any original is off,
  denied, gone or foldless (review of Y2); the same for such a row made inside the day. Also from that review:
  "Might be relevant" at a session start leaves out a chapter's summary from another folder whose scope setting
  isn't on (it was listed before; the published bundle's fallback still lists it, self INTERFACE-GAPS §14). On the 10-25 snapshot copy, 10-24 now shows in ~/counterparts with every folder on (and in ~/motelier,
  ~/random, ~/islander-website); with any one of those three off it falls back, by the chapter check (each wrote
  chapters that day). Day's end stored its first summary on 10-25 (about 10-24), so 10-18–10-23 have none to show.
  After the release: on a morning replay, a day that falls back should name a scope-off folder, a denied/foldless
  cite (or a night row whose originals can't all be read), or no stored summary — never a cite's mark. Read what the summary says in a folder it wasn't written in
  (Mike's read: does another folder's work in it read as useful or as noise).

Changes it: the summary almost never showing (since Y2 the cite rule is folder-only; next is the chapter/folder rule
itself, with Mike), another folder's work in it reading as noise or as too much (then back to about-me cites only:
revert Y2's PR), a repeat across lanes, or Still open losing items Mike wanted. Revert: either switch false (both
false: the wake byte for byte as before), or revert the PR.

## Due ~3 mornings after the wake polish of 10-25 (random-5b's 10-25 wake, Mike's go, lightly held — `self.NIGHT_LINE`, `handoff/last-here.ts#ELSEWHERE_QUIET_MS`, `self/briefing.ts#OPEN_TAIL_WORDS`)

- **Trying:** (1) a "Last night:" line in a session start's wake — what the dream and the reflection did by id
  and in a few words, "a quiet night", "none yet today (last: …)" or "the nightly run is under way" — riding in
  the Yesterday line's furniture and the last of it to give way; (2) "Still open"'s tail as one calm count with
  no ids and no "untouched for 2+ weeks" (`(96 more open, kept quietly; recall finds one by what it's about)`);
  (3) "Today, elsewhere" / "Here, also open" say "quiet since HH:MM" for a session with no turn for two hours,
  not "(live)"; (4) a handoff's staleness in two clauses ("1 day old, with a newer chapter here since; release
  0.3.34 then, 0.3.35 now").
- **Look at:** three mornings' first wakes (the session-start wake in a transcript, or `counterparts wake`):
  does "Last night:" match `counterparts night` (same ids, a quiet night called quiet, a morning before the run
  reads "none yet today")? Does the wake still fit 9,000 bytes with the page whole, and what gave way for the
  line (`counterpart.wake.assembled` in the hook's ring; the session-start `adapter.wake.injected` row's bytes)?
  Does a session ever ask recall about something the calm tail counted (a facts question on an open thread's
  words), or does the tail go unread? Any "(live)" left on a terminal idle past two hours?
- **Changes a decision if:** the night line shows the wrong night (dated by the run's date: a dream run late in
  the evening reads as "none yet today" the next morning) → date it by the run's start instead; the day's first
  wake always reading "none yet today" (the run starts at its first prompt, after the wake) and the line so
  telling nothing on the morning that matters → show the latest night with its date instead; a tight wake still
  losing an open item or a dated one to it (since review of #623 a rescue takes the line out first) → look at
  `briefing-room.ts#takeRoom`; the calm tail hides open threads nobody reaches → put one handle back (a count
  by folder, or the newest one's id).
- **Revert:** `self.NIGHT_LINE` false; `ELSEWHERE_QUIET_MS` `Infinity`; `moreLine`'s generic form for `threads`
  (`OPEN_TAIL_WORDS`); `staleWords`' three clauses.
- **2026-10-25, later (O1, L1):** the "show the latest night with its date instead" trigger above was taken
  before install — see "Due ~3 mornings after the still open handle and the dated night" below.

## Due ~3 mornings after the still open handle and the dated night (2026-10-25, O1 + L1, roadmap 10-25, lightly held — `mcp/server.ts#stillOpenTool`, `self/briefing.ts#OPEN_TAIL_WORDS`, `dream/night-line.ts#nightOf`, `NIGHT_LINE_STALE_DAYS`)

- **Trying:** (1) `recall({ handle: "still open" })` lists everything "Still open" carries, in the wake's order
  (ids, titles, lived days since touched, 20 a page), and the facts questions "what's still open" / "open
  threads" / … are answered by it; the wake's tail reads `(N more open, kept quietly; recall "still open" lists
  them)`. (2) Before the day's run, the night line names the latest FINISHED night by the day it read
  (`The night of Oct 24: dream … made …; reflection … rewrote the page.`), not "Last night: none yet today";
  more than 3 days back, `… was the last to run`.
- **Look at:** `mcp.recall.stillopen` in the server's ring (or a transcript): does a session ever call the
  handle, from the tail or a "what's still open" question, and does it then do anything with an item (a
  recall by id, a close)? Is its total the wake's listed + counted, give or take the dated items "Coming up"
  shows? Three first-of-the-day wakes: does the night line name the night `counterparts night` lists (same
  ids), dated the day before the run's date? Does the day's second wake switch to "Last night: …" for the run
  that just finished?
- **Changes a decision if:** the handle is never called in a week → the tail's words are not doing it, or
  nobody wants the list (drop the facts routing first, keep the handle); a session calls it and then recalls
  nothing from it → the list needs more than titles (a first line, the folder); the night named by "the day
  before its stamp" reads wrong to Mike (a late-evening run by hand, a run after a gap of days) → name it by
  the stamp, or by the day's-end summary's `about`; the "was the last to run" form showing on an ordinary
  morning → `NIGHT_LINE_STALE_DAYS` up; a tight wake losing a dated item or Still open's first item to the
  longer line (the sweep in `still-open-and-night.test.ts` says it does not) → `briefing-room.ts#takeRoom`.
- **Revert:** `OPEN_TAIL_WORDS` back to `OPEN_TAIL_WORDS_BEFORE`; drop the handle and `asksStillOpen` in
  `recallTool` (nothing is stored by either); in `nightLine`, drop the `latestFinished` branch (the line reads
  "none yet today" again).

## Due 3–5 days after awake belief support (2026-10-24, B1, Mike's yes 18:04, lightly held — `schemas.AWAKE_SUPPORT_ON_DUPLICATE`) — checked 2026-11-01, below

What: a session's belief that says what an existing belief says used to file nothing (review of #583: eight repeats
had pumped one belief to 8 in a session). Now its memory counts as support for that belief, once per belief per
session (the memory's `origin_session`; any support row from that session counts, the birth's included). An unbound
session (`mcp`) falls back to once a lived day. Physics' spread still discounts a second session the same day (×0.5).

Look at, per lived day since install (read-only). The awake door keeps its own row, `belief.support.awake` (`ref` the
belief; payload memoryId, session, `filed` with route and weight, or `filed: false` with `reason`); `belief_support`
holds every filing, the reflection's included:
- awake filings and held repeats a day: `SELECT day, SUM(json_extract(payload,'$.filed')) AS filed, SUM(json_extract(payload,'$.filed') = 0) AS held, GROUP_CONCAT(DISTINCT json_extract(payload,'$.reason')) AS why_held FROM events WHERE name = 'belief.support.awake' GROUP BY day ORDER BY day DESC LIMIT 10;`
  against all filings that day: `SELECT day, COUNT(*) AS filed FROM belief_support GROUP BY day ORDER BY day DESC LIMIT 10;`
  (all minus awake = the reflection's plus a session birth's first support);
- any belief whose support rose by more than one awake filing in a day: `SELECT day, ref AS belief, COUNT(*) AS n, GROUP_CONCAT(json_extract(payload,'$.session')) AS sessions, GROUP_CONCAT(ROUND(json_extract(payload,'$.weight'),2)) AS weights FROM events WHERE name = 'belief.support.awake' AND json_extract(payload,'$.filed') = 1 GROUP BY day, ref HAVING n > 1 ORDER BY n DESC;`
  expect a few, each from a different session, the later ones at the same-day weight (×0.5); many from one session, or
  a null session more than once a day, is a bug;
- did an awake-filed belief cross a core or page threshold sooner than it would have: for each belief above, its rows
  (`SELECT memory_id, route, day, ROUND(weight,2) FROM belief_support WHERE belief_id = ? ORDER BY day`) and whether it
  reached the page or the core in those days; its support without the awake rows is what it would have had.

What would change it: one belief climbing by several awake filings a day for days (sessions repeating a
belief instead of noticing new things), or a belief reaching the page on awake repeats alone. Revert:
`schemas.AWAKE_SUPPORT_ON_DUPLICATE=false` (the old reply, nothing filed; rows already filed stay, counted), or revert
the PR. Step 2 of B1 (`supports:` on remember) is briefed from these numbers.

## Due ~7 lived days after unsettled competition (2026-10-24, E3, Mike's go 14:47, lightly held — `recall.UNSETTLED_COMPETES`) — checked 2026-11-01, below

What: when a turn reaches both members of a standing unsettled pair (the slot detector's "newer state of" proposal, or
a dream's unsettled flag), the older one, already labelled "Unsettled — may be out of date", counts at
`activation × (1 − k · sim · fresh)` for the loud tier and the order, never for admission: the newer wins a close race,
the older still shows, labelled, when there's room. k 0.6; `sim` = cosine over 0.8, over 0.2; `fresh` falls to 0 over 7
lived days. Only a newer past the absolute floor presses. Replay on the 10-24 corpus: in the 8 proposals' windows (≤ 1
lived day each) 322 turns ran and none showed both members; the 3 the dream undid had 50 turns and neither member
shown. So expect it to fire rarely: a same-day turn about something just rewritten.

Look at (read-only):
- how often it fires: `SELECT COUNT(*) AS turns, SUM(json_extract(payload,'$.pairsCompeted') > 0) AS competed FROM events WHERE name = 'recall.decision' AND json_extract(payload,'$.pairsCompeted') IS NOT NULL;`
- the olders it weighed that still showed, with their newer and weight: `SELECT e.day, json_extract(f.value,'$.id') AS older, json_extract(f.value,'$.competed.with') AS newer, json_extract(f.value,'$.competed.factor') AS factor FROM events e, json_each(e.payload,'$.footnotes') f WHERE e.name = 'recall.decision' AND json_extract(f.value,'$.competed') IS NOT NULL ORDER BY e.seq DESC LIMIT 20;`
  (and the same over `$.surfaced`);
- the cost side: for pairs the dream WITHDREW since install (`SELECT pair_id, day FROM contradiction_settles WHERE action = 'withdraw' AND actor = 'dream'`),
  any turn above with that pair's older — a wrong newer that won a race; Mike reads whether any mattered.

Not stored: an older the weight pushed out of a full tier (`capped`) appears only in the count, not by id.

Changes it: Mike reading a true memory pushed below a wrong "newer" more than once a week, or an outdated fact still shown
first beside its newer. Revert: `recall.UNSETTLED_COMPETES=false` in `src/core/recall/tunables.ts` (nothing read; the
turn and its row exactly as before), or revert the PR.

## Due ~1 week after this-turn meaning (2026-10-25, S1, Mike's "switch on", lightly held — `recall.SEMANTIC_THIS_TURN`) — checked 2026-11-01, below; closed 11-01 (stays on)

What: the meaning lookup on an ambient turn is the turn's own prompt, embedded and ranked in line, instead of the
worker's rank of the previous exchange (which 77% of ambient turns used before). Past `SEMANTIC_INLINE_MAX_VECTORS`
(50,000) the worker's fresh row is still used. The ranking now runs on the `inline` profile (potion: floor 0.15,
weight 6, measured on deliberate questions) where lagged turns had floor 0.05, weight 1. The replay (1,782 real
turns, `~/counterparts-notes/2026-10-25-0327-reread.md`, "Semantic lag A/B, gate cleared") was a wash: 16% of
lagged turns differ by ~1.3 items, credited lost 10 / gained 8, ≤3-word prompts lost 1 credited of 28, +4–7 ms p50.

Look at (read-only, split by build, human-typed turns as the re-read classes them):
- the switch took: `SELECT json_extract(payload,'$.build') AS build, json_extract(payload,'$.semantic') AS source, COUNT(*) FROM events WHERE name = 'adapter.recall' GROUP BY build, source ORDER BY MIN(seq);`
  — on the new build `in-line` should be ~all, `lagged` ~0 (any `lagged` there means past the guard or no sync
  embedder), `in-line-skipped` 0 at the live store's size. The #521 row's "share of turns `in-line`" is no longer a
  signal from this build on.
- items shown per Mike-typed turn against 10-22..24 (1.19 / 1.61 / 1.28; first prompts ~2.0), the re-read's §2 split;
- footnote ratings on Mike-typed turns against 10-22..24 (noise 38 / 30 / 29%, useful 23 / 21 / 22%), the re-read's §1;
- the cost: `elapsedMs` p50/p95 on `recall.decision` by build (the replay said +4–7 ms p50);
- short prompts (≤3 words: "yes", "go ahead", "and the tests?"): any complaint that a terse follow-up lost the
  thread, and their items shown against the same days. That is where the lagged cue carried the subject.
- the lag writer still runs: `adapter.semantic.lag` rows a day, `stored: true` (`counterparts mechanisms`' `semantic-lag` row).

Changes it: useful ratings falling, or noise rising, on Mike-typed turns beyond the 10-22..24 range; a short-prompt
complaint more than once; p95 cost past ~50 ms. Then try off, or tune the ambient profile apart from the deliberate
one before reverting. Revert: `recall.SEMANTIC_THIS_TURN=false` in `src/core/recall/tunables.ts` (a fresh lag row
wins again, exactly the 0.3.36 behaviour), or revert the PR. If it stays: retiring the lag writer is the follow-up.

## Due a week after the stop counts (2026-10-25, N1, Mike's OK 11:44 via roadmap 3b — observation only, `recall.STOP_COUNTS`) — checked 2026-11-01, below

What: shown per Mike-typed turn fell (~1.9 → 1.2–1.6) and only the echo skip could be named. Each turn now counts what
each mechanism kept from showing: `habituationCut` (habituation's lift alone, not one the cross-project lift already
counts), `nearMiss` (below the bar it faced by less than 10% of it, not counted under habituation or the cross-project
lift), `capped` (admitted past a tier's slots), `budgetTrimmed` (cut by the render's bytes), `inhibited` (head wins, near-duplicates), beside `echoSkipped`,
`projectSkipped` and `crossProjectLifted`. Belief/tag displacement has no key: the beliefs slot never takes a memory's
room. Nothing is judged by these; the test proves the same bytes with them on or off. The replay (1,782 turns over a
10-25 snapshot copy, 648 a person started; recall NOTES "N1") read, per person turn: echo 1.43, near miss 0.87, cross
lift 0.28, habituation 0.26, inhibited 0.12, capped 0, budget 0.

Look at (read-only; rows from before this build have no `startedBy` and no counts, so they drop out):
- **what stopped memories on Mike's typed turns this week**, per day and build:

```sql
SELECT json_extract(payload,'$.date') AS date, json_extract(payload,'$.build') AS build, COUNT(*) AS turns,
       ROUND(AVG(json_extract(payload,'$.surfaced') + json_extract(payload,'$.footnotes')), 2) AS shown,
       ROUND(AVG(json_extract(payload,'$.echoSkipped')), 2) AS echo,
       ROUND(AVG(json_extract(payload,'$.projectSkipped')), 2) AS project,
       ROUND(AVG(json_extract(payload,'$.crossProjectLifted')), 2) AS cross_lift,
       ROUND(AVG(json_extract(payload,'$.habituationCut')), 2) AS habituation,
       ROUND(AVG(json_extract(payload,'$.nearMissCount')), 2) AS near_miss,
       ROUND(AVG(json_extract(payload,'$.capped')), 2) AS capped,
       ROUND(AVG(json_extract(payload,'$.budgetTrimmed')), 2) AS budget,
       ROUND(AVG(json_extract(payload,'$.inhibited')), 2) AS inhibited
FROM events
WHERE name = 'adapter.recall' AND json_extract(payload,'$.startedBy') = 'person'
  AND json_extract(payload,'$.nearMissCount') IS NOT NULL AND json_extract(payload,'$.date') >= date('now', '-7 days')
GROUP BY date, build ORDER BY MIN(seq);
```

  `startedBy` is the prompt hook's own reading: `person` is an attended session whose prompt no host frame opens (not
  a task notice, a subagent's hand-back or another session's message); `sdk-cli` and other unattended sessions read
  `unattended`. The same query with `'host'` gives the comparison.
- the margin the rows were counted at, should it be tuned: `SELECT json_extract(payload,'$.nearMiss.margin') AS margin, COUNT(*) FROM events WHERE name = 'recall.decision' AND json_extract(payload,'$.nearMiss') IS NOT NULL GROUP BY margin;`
- one turn's decision row: `adapter.recall`'s `session` and `turn` are `recall.decision`'s `ref` and `$.turn`.

Changes it: nothing to revert unless a row is wrong; it answers the shown-per-turn question. If `nearMiss` stays near 0
while shown falls, the bar is not what moved; if it climbs as shown falls, read the bar (SNR, the semantic profile).
Off: `recall.STOP_COUNTS=false` in `src/core/recall/tunables.ts` (the counts absent; `adapter.recall` keeps `turn` and
`startedBy`).

## Due a week after the support door's shadow (2026-10-24, E2, Mike's go 14:36 and his yes 20:59 to merge in shadow, lightly held — `physics.CORE_DOOR_SUPPORT`) — checked 2026-11-01, below; closed 11-01 (shadow retired, switch off)

What: the core's door as one support arc, in place of the fast and slow lanes — **merged in shadow**. The two lanes
still decide what becomes core, exactly as before; each night sleep also asks the support door about every candidate
the lanes consider and records where the two disagree. The door: a memory about me or us crosses when its support —
the belief's arithmetic (`supportCredit`) over its real uses (opened, quoted, drawn on, rated 2–3), its slot's
re-encodings and the reflection's citations (found filings, full once a later use echoes them) — reaches
`CORE_SUPPORT_LINE` (0.1005) as height × days factor over its LIVED days (the slot's making the first of them once a
lived filing stands, a filing the day after the making the same occasion, `CORE_SUPPORT_GAP_DAYS` 2). Glimpses and
ratings of 1 count nothing; a reflection alone gives no lived day and never carries a memory in; one real use two
days or more after the making, felt at 0.6 or more, is in; an unfelt or merely felt one needs a second occasion.

Why shadow: on the harness (10-24 and 10-23 corpora, identical answers) the door grew the core about half as fast as
the lanes — core on days 7/14/21/28/last 0/0/3/4/6 against the lanes' 0/6/10/11/12, the first promotion on day 19
against day 8 — which pulls against Mike's 10-20/10-21 rulings that the core was starving. The 7 reflection-only
fast-lane crossings are what it keeps out; `mem_c439775f4cb8` (one use felt at 0.5) waits for a second occasion
(accepted as built, with the gap knob).

Shadow on the harness (10-24 corpus): the replay's days are identical to off's (core 0/6/10/11/12), and the shadow's
rows read: 7 `wouldHold` (the 6 reflection-only fast-lane crossings of days 8–12, and `c439` on day 19), 3
`wouldPromote` (`mem_3e902ac53462` day 19, `mem_b5d49bb663b2` day 29, `mem_8412e26dc04e` day 30); the summed columns
are lanes 12 and support 7 (cumulative support 0/0/4/5/7 against on's 0/0/3/4/6). The one extra is
`mem_b65a4d8b6189`: in the lanes' world its day-18 use is a return; with the door on it was on display in the wake's
hints and refused — what is core changes what is shown. Every other admission matches on's by id and day.

The rows (read-only; split by build — every payload carries `build`):
- `promotion.shadow`, one per disagreement, each memory each kind once (`dedupKey`), `ref` the memory: `kind`
  (`wouldPromote`: the support door says yes, the lanes did not promote it; `wouldHold`: the lanes promoted it, the
  door says no), `day`, `level`, `line`, lived `days`, `sum`, `filings` (`memoryId`, `route`, `day`, `session`,
  `weight` — ids and numbers, no text); a `wouldHold` also has the `lane` that carried it and `reflectionOnly`;
- `promotion.shadow.sleep`, one per sleep that had a candidate: `lanes` (N, promoted tonight), `support` (M, what the
  door would have promoted tonight, capped like the lanes at 3, strongest first), `overlap` (K), `wouldPromote`,
  `wouldHold`, `caughtUp` (a memory the lanes promoted against the door's no, which the door now admits — counted in
  M: on would have promoted it that night), `considered`, `line`. Summed, `lanes` is the lanes' core growth and
  `support` the door's.

Look at, after a week of nights on 0.3.36 (read with E1, daily consolidation, and R2, own-write, which also feed the
core):
- each night, and the cumulative core both ways (each on top of the core both shared at install; on never demotes):
  `SELECT day, json_extract(payload,'$.lanes') AS n, json_extract(payload,'$.support') AS m, json_extract(payload,'$.overlap') AS k, json_extract(payload,'$.caughtUp') AS caught_up, json_extract(payload,'$.considered') AS considered, SUM(json_extract(payload,'$.lanes')) OVER (ORDER BY seq) AS lanes_total, SUM(json_extract(payload,'$.support')) OVER (ORDER BY seq) AS support_total FROM events WHERE name = 'promotion.shadow.sleep' ORDER BY seq;`
  and the core as it stands (the lanes'): `SELECT COUNT(*) FROM memories WHERE promoted_identity = 1;`
- the wouldPromote and wouldHold lists by id:
  `SELECT json_extract(payload,'$.kind') AS kind, ref AS memory, day, ROUND(json_extract(payload,'$.level'), 4) AS level, json_extract(payload,'$.days') AS days, json_extract(payload,'$.lane') AS lane, json_extract(payload,'$.reflectionOnly') AS reflection_only FROM events WHERE name = 'promotion.shadow' ORDER BY kind, day;`
  with their filings: `SELECT e.ref AS memory, json_extract(f.value,'$.route') AS route, json_extract(f.value,'$.day') AS day, ROUND(json_extract(f.value,'$.weight'), 3) AS weight FROM events e, json_each(e.payload,'$.filings') f WHERE e.name = 'promotion.shadow' ORDER BY e.ref, day;`
  and which held ones the door admitted later: `SELECT substr(key, 14) AS memory, json_extract(value,'$.held') AS held, json_extract(value,'$.caughtUp') AS caught_up FROM meta WHERE key LIKE 'sleep.shadow.%' AND json_extract(value,'$.held') IS NOT NULL;`
- how many lane promotions were carried by reflection citations (the crossings the door is built to refuse):
  `SELECT COUNT(*) AS lane_promotions, SUM(json_extract(payload,'$.reflectionOnly')) AS reflection_only FROM events WHERE name = 'band.promoted' AND json_extract(payload,'$.build') = '0.3.36';`
  and of those, the `wouldHold` rows with `reflection_only` 1 above.
- Mike reads the two lists: the wouldPromote memories (would he want them core?) and the wouldHold ones (are they
  who he/we are, or reflection's echoes?).

Not stored: the support of a memory with no disagreement (computed at each consolidation, not written). A lanes run
is not an on run — what is core changes what the wake's hints show, and a use while shown there is no return — so the
door's column approximates on, it doesn't replay it. The nightly `promotion.shadow.sleep` row has no dedup key, so it
is swept after `retentionDays` (90): read the running totals within that window (the per-memory rows are kept). The
door's column counts growth: an owner demotion of a memory it admitted is not taken back out.

Changes it: Mike decides on, off or tune. On: `physics.CORE_DOOR_SUPPORT` `"on"` in `src/core/physics/index.ts` (the
door decides; today's core stays). Off: `"off"` (the lanes byte for byte, no rows). Tune: `CORE_SUPPORT_LINE` or
`CORE_SUPPORT_GAP_DAYS`, staying in shadow. Each is one value (a source edit and a release; no config path sets physics); nothing to undo in the store (the shadow's rows and
`sleep.shadow.*` marks are read by nothing else).

## Due ~2026-10-27 (what the tag child costs, 2026-10-23 — docs/decisions.d/feat-night-usage-debug-1023.md; reminder mem_8f7e7db449bb)

What: every night's `dream.night` row now carries `usage`: each child's tokens from its own `result` line and the
total. Read the tag child's real tokens over the nights since install, and the writer's and the dream's beside it:

```sql
SELECT json_extract(payload,'$.date') AS date,
       json_extract(payload,'$.usage.tags.input') + json_extract(payload,'$.usage.tags.output')
         + json_extract(payload,'$.usage.tags.cacheRead') + json_extract(payload,'$.usage.tags.cacheCreate') AS tags_tokens,
       json_extract(payload,'$.usage.writer') AS writer, json_extract(payload,'$.usage.dream') AS dream,
       json_extract(payload,'$.usage.total') AS total
FROM events WHERE name = 'dream.night' AND json_extract(payload,'$.usage') IS NOT NULL ORDER BY seq;
```

`counterparts night` prints the latest night's total; doctor's Nightly run line too. Changes it: the tag child far
past ~60–80k tokens a night → raise turning it off (`schemas.TAGS_NIGHT=false`). A child's `null` means it said no
usage (stopped mid-stream); many of those is its own question. Revert of the record itself: revert the PR (nothing
reads `usage` but the two lines above).

## Checked 2026-11-07 (lived day 47, on 0.3.50: NL1 the night's line, the day-summary gate, and the week reads of LT1 recall latency and W1 the worker's cost)

Read on a copy of the live store and cache taken 11-07 15:11 UTC (during the day-47 run, before its dream), the
process logs read in place, never the store itself; SQL and one read-only script over the logs. Times are UTC. Builds as
the hook's rows carry them: 0.3.46 from 11-04 15:12, 0.3.47 from 11-05 15:26, 0.3.48 from 11-06 16:34, 0.3.49 from
11-06 18:12, 0.3.50 from 11-06 20:37; three installs on one day, and 11-06 was also the week's heaviest (804 recall
decisions in 21 sessions, 742 workers, 821 prompt hooks; 10-31 had 247 in 12). **Nothing reverted, nothing changed.**
Two things for Mike, below: W1's after-done bar (still), and what to do about recall's drift (LT1). Read by a
Fable 5.1 session on its first morning; the 11-03 numbers are the 11-03 read's.

- **NL1, the night's line (0.3.42 on) — holds, at the bar; re-read with a week more.** Seven lines on seven nights
  10-31 → 11-06 (0.3.42 → 0.3.47), none NULL, none empty, none sent back, 141–202 B, no bare ids; two nights before
  (0.3.39, 0.3.40) wrote none, as expected. One night (11-05) wrote no page and still a line. Compared by reading
  against the page version that night wrote (a reflection's `page_version` N pairs with `versions` seq N, archived
  that same night; the live body is the page since 11-06): **repeats 2 of 7** — 11-02 ("every slip that day was the same one: a result
  written down before it came back") says what the page has said since before 10-30 ("A neat result tempts me before
  I've looked"), and 11-06 (a tired man, not an angry one, where Mike had written "his sadness") was written the same
  night the page gained the same sentence. 10-31 names AenyaFollet as the page does but from another angle (the
  letter, the unscoreable bet), not counted. **Lesson-shaped 2 of 7:** 11-02 again, and 11-04 ("the arrival after the
  absence was what landed"). The other three are happenings (the drill's three key checks, the Halloween dark-box
  answer, the Krazy marks left untouched), and 11-01's dark box reached the page five days later, which is the line
  doing its job. At "about 2 of 7" on both counts, not over. One structural thing to know before tuning: the line and
  the page are written the same night from the same material by the same run, so a same-night repeat (11-06) isn't
  the writer forgetting what the page says; it is the page catching up in the same breath. If repeats pass 2 on the
  next read, the row's own fix (the ask as its own step after the first `finish`, fenced) is the one to take.
- **The day-summary gate (0.3.42 on) — holds.** `handoff.daysummary.held`: 0 rows, ever. A summary every night
  10-29 → 11-07, 487–597 characters against the 600 cap (five of the last six nights `nothing-to-say` with a summary:
  summary sent, no page from day's end, the reading 0.3.35 fixed; the reflection still wrote pages on 11-04 and 11-06). Did each morning's wake lead with it? No direct row says so; the
  proxy is `adapter.wake.injected` `sec_yesterday` at 400 B or more (a summary is ~500–600 B): 10 of 17 wakes on
  10-31, 11 of 24 on 11-01, then 18 of 21, 22 of 26, 20 of 24, 15 of 21, 23 of 28 (11-02 → 11-06). The wakes without
  it are mostly the day's first: the night runs when the day's first session opens (HN1/NT1), so day's end writes
  yesterday's summary a few minutes *after* the first wake, and today's first three wakes (15:07–15:10) had none while
  the fourth (15:11:44, five seconds after the summary landed) carried 580 B. The 11-01 low (11 of 24, 12 rows with no
  `sec_*` keys) is the shape switch going on that day. No `no-folder`, no `folder-closed` rows, so the row's two
  triggers never arose; nothing to loosen.
- **LT1, recall latency (0.3.42 on) — the week read: holds on the build's own cost, but the two things the 11-03
  read watched both moved; one is load, one is a drift.** The index is still there (`doc_tokens_cover`), cache
  freelist 0 (25,226 pages, was 19,487 on 11-03), store freelist 0 (29,783 pages), so the row's listed cause is
  excluded. `elapsedMs` p50 / p90 by day and build: 98 / 133 (10-31, 0.3.42), 103 / 159, 123 / 209 (11-01), 147 /
  233 (11-02, 0.3.45), 172 / 249 (11-03), 153–175 / 216–271 (11-04, 0.3.45 → 0.3.46), 211 / 363 (11-05, 0.3.47),
  **276 / 692, 281 / 461, 312 / 1,176, 214 / 309 (11-06, 0.3.47 → 0.3.50)**, 163 / 279 (11-07, 15 turns). **Late
  turns** (`lateMs` > 0, `BUDGET_MS` 1,200): 1 on 0.3.43 (11-01), 16 of 510 on 0.3.47, 3 of 132 on 0.3.48, 14 of 137
  on 0.3.49, 0 of 213 on 0.3.50; worst 8,130 ms late. 31 of the 34 fall in four stretches of 11-06 (14:15–14:32,
  16:01–16:20, 17:26–17:27, 19:53–20:23) across 11 sessions, 8–10 sessions active in each of those hours, and not at
  the installs (0.3.48's first decision 16:34, 0.3.49's 18:12). In those same stretches every worker step blew up
  together (hour 17: `cycle` max 27.8 s against a 0.8 s mean on a quiet hour, `wake` max 8–30 s in hours 14–20), the
  prompt hook with it (8 over 5,000 ms, max 10,456, all on 11-06; none since 0.3.40 before), while the store was
  writing *less* than usual (18 events in the 17:25 five-minute window, 7–20 at 20:00–20:10, against ~58 a window in
  a normal busy hour). That is the machine, not the store or the recall path: 11-06 ran 21 sessions, three
  releases and their checks. **So the row's "stalls → a real deadline inside `activate`" reading is met on the rate
  (3–10% on the 11-06 builds) but not on the cause,** and a deadline would cap the wait without touching it. **The
  drift is the real finding:** in quiet hours (3 or fewer sessions active) p50 went 101 (10-31) → 88 (11-01) → 158
  (11-02) → 167 → 144 → 193 (11-05) → 233 (11-06): past the row's ~200 ms, with no install step and no load to blame.
  Not attributed here. Candidates, not causes: the cache grew 30% in four days (`doc_tokens` 661k rows, `neighbours`
  160k); `cue_edges` 3,268 (11-01) → 5,983, each pair one more cue read a turn; 0.3.46/0.3.47's per-turn filters
  (deleted-memory hiding, starter ranking, 14-day habituation); the store itself, 9,389 rows. Nothing in 0.3.46 →
  0.3.50's changelog names the recall path. **What would settle it:** the `recall.decision` row carries one
  `elapsedMs`; a per-step split (cues, postings, semantic, filters, render) is the mechanism to add, then one
  morning's read says which step grew. Until then a bisect on a copy (same build, the 11-03 store copy if
  `~/counterparts-backups/2026-11-03-dana-week` holds one, against today's) separates store growth from code.
  **For Mike:** whether to add the per-step split now (small, read-only, one row field) or wait a week to see if the
  drift continues; the reverts in the row still apply and still aren't indicated.
- **W1, the worker's cost (0.3.42 on) — the week read: p50 bar met every day but the heavy one; after-done still
  over half, Mike's call stands.** Workers from `process.end`, by day — n, p50 / p90 / max s, after-done share,
  seconds with two or more at once: 10-31 172, 1.2 / 2.4 / 6, 63%, 15; 11-01 470, 1.5 / 3.2 / 13, 65%, 62; 11-02 296,
  1.6 / 3.1 / 935, 41%, 14; 11-03 293, 1.7 / 3.5 / 7, 65%, 29; 11-04 547, 1.7 / 3.2 / 7, 61%, 61; 11-05 203, 1.8 /
  4.5 / 655, 67%, 33; **11-06 742, 2.4 / 8.1 / 660, 53%, 403**; 11-07 21 so far, 1.9. The three long ones are the
  laptop asleep, checked the 11-03 way: 11-02's two (that read), 11-05 02:33 (654 s; `pmset -g log` has sleep
  11-04 19:22:36 → 19:33:30 local, the log silent 653 s) and 11-06 15:39 (660 s; sleep 08:28:07 → 08:39:04 local,
  silent 657 s). No worker over 60 s otherwise, all week. p50 is under the 2.5 s bar every day, 2.4 on 11-06 with
  everything else doubled (above). Overlap 9–62 s a day, 403 s on 11-06 — the "bad stretch" the row asks to read
  apart: it is the same four load windows as LT1's late turns, not the worker's doing. `runner.steps` mean ms by day
  (0.3.45 → 0.3.50): sidebar 594 → 780 → 1,009 → 1,531 (11-06) → 797, cycle 458 → 627 → 872 → 1,326 → 982, wake
  216 → 452 → 367 → 976 → 513; the sidebar step is still what's left after done, and it too drifts up on quiet days
  (594 on 10-31, 780 on 11-04, 1,009 on 11-05), the same shape as LT1's drift, which makes the per-step split above
  worth having on both rows. Each worker reports ~644 MB resident (`rssMb`); four at once on 11-06 is memory the
  laptop didn't have spare, one more reason the heavy day read the way it did (not measured further). **Still for
  Mike (from 11-03):** keep "under about half" at ~0.9 s of 1.4 s, or take the sidebar step as the next cut. Keep
  `runner.steps` in `LOGGED`; this read used it again.

## Checked 2026-11-03 (lived day 43, on 0.3.45: NC1 the catch-up and a folder that is off, the night's fence, W1 the worker's cost with LT1's latency)

Read on a copy of the live store, cache and process logs taken 11-03 18:39 UTC (after the day-43 night at 15:01 UTC),
never the store itself; SQL, one read-only script over the logs, and the installed 0.3.45 `counterparts coverage` and
`doctor` run against the copy under a scratch `HOME`. Two probes call `dream/slices.ts`, `dream/tags.ts` and
`adapters/scopes.ts` from master on the copy (no diff from v0.3.45 in those files). Times are UTC. Builds as the
hook's rows carry them (`recall.decision` `$.build`; workers and prompt hooks are spawned by the build installed, so the
log is split at the same times): 0.3.41 10-30 14:43 → 10-31 02:38, **0.3.42 10-31 02:40** → 11-01 18:38, 0.3.43 11-01
18:40 → 23:54, 0.3.44 23:54 → 11-02 02:25, 0.3.45 from 11-02 02:42. So the "10-30" release in these rows started
running 10-31 02:40, and four nights have run on it: 10-31 and 11-01 on 0.3.42, 11-02 and 11-03 on 0.3.45, all `done`.
`build.0.3.42`–`0.3.45.settings` are `[]`. The folder settings file was last changed 10-30 20:41, before the install.
**Nothing reverted, nothing changed.** NC1 and the fence hold on the live window but were never put to the test there;
W1 and LT1 are partial (3.7 of ~7 days), finish ~11-07. One thing needs Mike (W1's after-done bar).

- **NC1, the catch-up leaves out a not-on folder (0.3.42 on) — holds; not exercised live.** Two folders are not on:
  one off since 10-26, one observer since 10-07. Neither has had a Claude Code session since 10-26 / 10-13, so nothing
  was there to leave out. New memories from either folder since the fix: 0. All three ever written from them are the
  10-29 three (birth day 38), and those are now archived `removed-by-owner`. `coverage` for 10-26 through 11-03 on the
  copy: the off folder's two 10-26 sessions read "all written up" (they were, on 10-29 under 0.3.39); "Owed now: 1
  session" (74f9ad97, ~/counterparts, ended 11-03 local morning), and doctor's Catch-up says "1 session to catch up":
  the two readers agree. `adapter.night.writeup` granted/written: 10-31 6/6, 11-01 1/0, 11-02 4/4, 11-03 4/4 (before:
  10-29 12/12, 10-30 3/3); `left`/`partsLeft` 0 except 11-01, where the one granted session (~/counterparts-site, on)
  timed out (868 s, code 143, the first `timed-out` write-up; two `failed` on 10-27/28) and was written up the next
  night. On folders still written up: yes. `coverage.lapsed` 1–5 a night, all 1–4-piece sessions of 10-14..10-20,
  the same before and after. **To see the door bite, on the copy only:** with ~/counterparts set off in a copied
  settings file, `coverage` moves 74f9ad97 and one short session to "Not asked for (folder off, observer or paused): 2",
  "Owed now: nothing", and doctor's Catch-up reads "nothing owed" (Authorship drops its "1 session awaiting
  catch-up"). The readers still agree. Doctor's line doesn't say how many it isn't asking for; coverage does. (Run
  coverage under the scratch `HOME` without `--dir`: with `--dir` or `COUNTERPARTS_DATA_DIR` it reads no folder
  setting, so it still lists 74f9ad97 as owed while doctor says nothing is.)
  Re-read the first time a folder with recent sessions goes off, observer or paused. What would change it is in the
  row.
- **The night's fence (0.3.42 on) — holds; not exercised live.** Every night ran normally: no `could-not-start`
  `folder-setting`, no `mcp.refused` with a fence reason (refusals were the usual `mode-required`, `session-required`,
  `past-room`, `already-written-up`, the same mix before), no `mcp.recall` `closed-to-the-night`, and doctor on the copy
  has no `night-held`. `self.page.writer.ran` `omitted` is 0 on all four nights, as it should be: no closed folder had a
  day. The closed set on the real settings is 3 rows, the archived three above (walk 110–257 ms on the copy). None of
  them is in any dream's or reflection's `shown`, any `dream_changes` row or any memory's sources since 10-29, so no
  closed folder's words reached a dream, reflection or day summary, but there were none to keep out. Dream intake
  didn't fall: fresh 63 / 55 / 58 / 58 (60 / 55 the two nights before), shown 273–276. Night times 15.4, 25.8, 6.4,
  6.6 min against 6.0 and 8.0; 11-01's extra is the 14.5-minute write-up timeout above and an 8-minute page writer
  (asked 16:17, refused past-room 16:25, then revised), and 10-31's is the dream and the reflection (24,680 and 20,396
  output tokens, against 3–9k and 5–13k on the other seven nights with usage since 10-25; $5.18 the night; not read
  further). The tagging
  child ran every night before and after, with real work (40 memories, 30 cards, 2,412 untagged waiting), and the
  fenced bundle is identical to the unfenced one, so "closed rows left untagged start a child each night" didn't
  arise. **On the copy only:** with another work folder set off, the fence closes 509 rows (494 memories, 13 chapters,
  2 handoffs; walk 128 ms) and day's end for 11-02 drops 2 of 10 chapters (35 → 28 entries); with ~/counterparts-site
  off, 368 rows, 346 ms. The walk is in the ~150 ms the row guessed, per night call. Re-read with NC1's trigger.
- **W1, the worker's cost (0.3.42 on) — partial: p50 bar met, after-done bar not met; finish ~11-07.** Workers from
  `process.end` (proc `worker`), by build — n, p50 / p90 / max s, after-done share, seconds with two or more at once:
  0.3.39 232, 6.5 / 15.9 / 42, 76%, 202; 0.3.40 160, 7.8 / 20.0 / 380, 77%, 808; 0.3.41 470, 4.9 / 8.3 / 59, 76%, 355;
  **0.3.42 379, 1.3 / 2.6 / 6.6, 64%, 30; 0.3.43 301, 1.6 / 3.4 / 13, 65%, 47; 0.3.44 46, 1.5 / 3.0 / 3.4, 66%, 3;
  0.3.45 363, 1.6 / 3.2 / 935, 43%, 26.** 0.3.45's two long ones (935 s at 11-02 03:07, 411 s at 03:46) are the laptop
  asleep, not cost: the whole log is silent for 933 s and 411 s around them and they used 2.9 s and 1.6 s of CPU;
  macOS's power log (`pmset -g log`) has the machine asleep 03:07:20 → 03:22:54 and 03:46:37 → 03:53:30.
  Without them 0.3.45 is 65%. Median per-worker after-done 58–59% on 0.3.42–0.3.45, 74–77% before. By day, overlap
  went 120–1,082 s a day (10-27..10-30) to 14–62 s (11-01..11-03), with no worker over 100 s but the two asleep. So
  p50 is well under the 2.5 s bar and the overlap that 10-30 showed is gone, but after-done is about 0.9 s of 1.4 s,
  still over half. `runner.steps` (mean ms a worker on 0.3.45): sidebar 721, cycle 585, wake 414, coverage 142; the
  sidebar step, mostly CPU, is what's left after done. **For Mike:** keep "under about half" as the bar at under a
  second, or take the sidebar step as the next cut. Keep `runner.steps` in `LOGGED`; this read used it.
- **LT1 with W1: latency before and after (0.3.42 on) — partial, holds so far; finish ~11-07.** First, the index took:
  `doc_tokens_cover` is on the cache, and the `postings` lap was 377 ms once (10-31 02:41, the first 0.3.42 worker),
  never again; the cache has 19,487 pages, freelist 0. `recall.decision` `elapsedMs` p50 / p90 by build: 0.3.39 411 /
  773, 0.3.40 434 / 655, **0.3.41 232 / 450**, 0.3.42 101 / 148, 0.3.43 123 / 210, 0.3.44 120 / 158, 0.3.45 152 / 235.
  The step at 0.3.41's install (about 480 → 250 in the hours either side) came with no latency change; it's
  unexplained and not read here. So LT1's own step is 232 → 101, and the row's 411 / 699 baseline is before both.
  Dropped turns (`adapter.recall` `latency-abort` over decisions plus aborts): 4.1–7.5% on 0.3.37–0.3.40, 1.7% on
  0.3.41, 0 from 0.3.42, but that is by construction, since a late turn now shows its answer; the after-measure is
  `lateMs`: 1 of 1,048 decisions on 0.3.42–0.3.45 (0.3.43, 11-01 19:43, 814 ms late). The prompt hook's `ms`
  (`hook:user-prompt-submit` `process.end`): p50 / p90 / max 510 / 1,174 / 4,107 on 0.3.39, 520 / 956 / 25,457 on
  0.3.40 (6 over 5,000), 305 / 533 / 2,864 on 0.3.41, 155 / 216 / 381 on 0.3.42, 184 / 298 / 3,716 on 0.3.43, 220 /
  313 / 1,027 on 0.3.45; none over 5,000 since 0.3.40. **A watch, not yet a fault:** the daily `elapsedMs` p50 has risen
  every day since: 98 (10-31, 0.3.42), 103 (11-01, 0.3.42), 123 (11-01, 0.3.43), 125 (11-02, 0.3.44), 147 (11-02,
  0.3.45), 158 (11-03, 0.3.45), with no step at an install hour and the same across turn
  numbers (1–5, 6–20, 21–60 all ~135–160 on 0.3.45, ~92–104 on 0.3.42). Still under the row's ~200 ms; if it passes
  200 by the week read, check `page_count` and the 0.3.45 read path. **Separating W1 from LT1** (the reminder
  mem_988702ebf22e asks it): on each prompt hook, the longest worker running at the same time, 10-27..10-31 02:40
  against 0.3.42 on. Before: abort rate 3.4% with no worker (1,452 turns), 0% beside one under 5 s (42), 4.6% at
  5–20 s (131), 43.5% at 20–60 s (23), 100% over 60 s (6), the pass3 gradient again; 22 of 72 aborts had a worker
  running (pass3's "about 9%" counted another way, so not a contradiction). After: no worker of 20 s or more overlaps
  any turn, and turns with a worker running fell from 12.2% to 7.3% (78 of 1,068); that is W1's part. Turns with no
  worker went p50 436 → 184 ms and 3.4% → 0 aborts, which W1 can't have done; that is LT1's part (with 0.3.41's step).
  Beside a worker the hook is no slower now: p50 145 vs 156 (0.3.42), 179 vs 185 (0.3.43), 171 vs 221 (0.3.45).
  What would change it is in the row; one addition: `elapsedMs` p50 over 200 ms on the build then running at the
  week read.

Privacy: ids, kinds, counts, times and dates only; no memory text or session content quoted, and the observer
folder isn't named.

## Checked 2026-11-02 (lived day 42, on 0.3.45: the dream's fresh intake again, and PP1 see-also from named ids)

Read on a copy of the live store taken 11-02 08:02 (after the day-42 dream at 07:49), never the store itself; SQL from
each row plus one read-only script over the copy (no counterparts code run). Builds as `recall.decision` and
`dream.begun` carry them: 0.3.39 10-28/29, 0.3.40 10-29 14:08 → 10-30 08:42, 0.3.41 10-30 08:43 → 20:38, 0.3.42
10-30 20:40 → 11-01 11:39, 0.3.43 11-01 11:40 → 16:54, 0.3.44 11-01 16:54 → 19:25, 0.3.45 from 11-01 19:42.
`build.0.3.40`–`0.3.45.settings` are all `[]` (no override). No dream ran on 0.3.41, 0.3.43 or 0.3.44. **Nothing
reverted, nothing changed.** Two things need Mike: the dream queue (unchanged ask from 10-29) and PP1's cue floor.

- **The dream's fresh intake (0.3.33 on) — kept; the intake is closed.** `dream.begun` by night and build, fresh /
  queue / waiting / agedOut / whole: 0.3.39 10-29 60 / 1,037 / 977 / 158 / 1; 0.3.40 10-30 55 / 1,022 / 967 / 91 / 28;
  0.3.42 10-31 63 / 1,277 / 1,214 / 148 / 1; 0.3.42 11-01 55 / 1,202 / 1,147 / 128 / 37; 0.3.45 11-02 58 / 1,389 /
  1,331 / 168 / 3 (3 parts each). **Fresh took and holds**: 55–66 every night since 0.3.33 (42 on the last 0.3.32
  night, 41–46 the week before). `whole` is not "near 11": it swings 1–37 (mean 14 over these five, 15/5/33/3/4 on
  10-24..28). Output, by the 10-29 read's own counts (all `dream_changes` rows, replays included; journal = the
  dream's journal length): 8 nights 10-16..23 (≤ 0.3.32) / 5 nights 10-24..28 (0.3.33–0.3.37, the 10-29 read) /
  5 nights 10-29..11-02 (0.3.39–0.3.45) — changes a night 36.9 / 34.8 / 45.6; links 15.1 / 13.8 / 15.8; gists 2.9 /
  2.2 / 2.8; journal 1,942 / 1,498 / 1,959 chars; contradictions raised 1 / 0 / 3; gist body mean 697 / 722 / 742
  chars (FI1's `Names:` line adds a little from 0.3.42); changes per fresh 0.86 / 0.56 / 0.78. Part of the last
  window's rise is replay (`replayed` 13.3 / 13.6 / 20.0 a night): without replays, changes per fresh are 0.55 / 0.34 /
  0.44. By build in the new window (changes, links, gists, journal): 0.3.39 33, 10, 3, 1,461; 0.3.40 50, 17, 2,
  1,792; 0.3.42 59 and 39, 20 and 15, 5 and 1, 3,066 and 1,439; 0.3.45 47, 17, 3, 2,038. **Not thinner a night**; the
  10-24..28 dip did not last. Less work per fresh memory is the expected price of ~50% more fresh at the same night,
  not a thinner dream. Journal texts weren't read for this note (counts and lengths only). The row's trigger ("dreams
  noticeably thinner → NEIGHBOURS back to 6") is not met. **For Mike (unchanged since 10-29):** the queue keeps growing,
  704 → 985 → 1,389 (waiting 638 → 924 → 1,331) on 10-24 / 10-28 / 11-02, ~76 a night, agedOut 91–168 a night;
  draining it needs `FRESH_SHARE` or `NIGHT_CHARS` (tokens). No further intake read is due; re-read only if he moves
  the queue.
  What would change it: dreams noticeably thinner on a night-by-night read (changes, links, gists, journal all down
  together for several nights, not one build's dip) → `dream.NEIGHBOURS` back to 6; the queue's growth alone does not.
- **PP1, see-also from named ids (0.3.41 on) — the bar is not met, on too few to act; kept on, re-check ~11-09.**
  Footnotes by `via` and build (all `recall.decision` rows): 0.3.40 plain 132, link 2, see-also 0 (the control);
  0.3.41 277 / 2 / 3; 0.3.42 248 / 5 / 3; 0.3.43 206 / 1 / 3; 0.3.44 17 / 0 / 0; 0.3.45 8 / 0 / 0. So 9 see-also'd of
  748 footnotes on 0.3.41–0.3.43 (10-30..11-01), 1.2% against the 2.5% estimated from the 10-29 snapshot. Ratings,
  each footnote joined to the next `recall.rated` of its id in the same session: **see-also'd n 9, 8 rated, mean
  0.62, 50% rated 0, 1 rated 2+**; plain footnotes the same builds and days n 731, 638 rated, mean 0.84, 39% rated 0,
  18% rated 2+; link footnotes n 8, mean 1.00, 38% rated 0. Per build the see-also'd are 3 / 3 / 3, so nothing can be
  split by build. One rating moved from 0 to 2 would put the mean at 0.88: the gap is a single rating. The ids, for the
  record (shown ← by, rating): 0.3.41 mem_0ca7f032368a ← mem_4b5443fd6fb6 1, mem_4892da5d1aa3 ← mem_e30218a0669f 1,
  mem_79f3fc7811b0 ← mem_aae06b19c6f6 0; 0.3.42 mem_161de5ecff03 ← mem_872deb537320 0, mem_9e4bfcefab3c ←
  mem_99de92c5c9eb 2, mem_5cc192306e1e ← mem_aab5bc0d2ba7 0; 0.3.43 mem_9e4bfcefab3c ← mem_00ba40ad8d81 unrated,
  mem_0a5b6dfd024c ← mem_6902723f4655 0, mem_49c36763565c ← mem_37eaa8a54a55 1. Bytes, 0.3.41–0.3.43 turns with any
  footnote: with a see-also 8 turns, mean 438 (max 566); without 498 turns, mean 353; `budgetTrimmed` 0 on both.
  **The ping demo does not hold, and it fails in two halves for two causes:**
  (1) *The bare "ping" doesn't bring the rule — FI1's cause, not PP1's.* Six bare-"ping" turns (one cue word) since
  0.3.40: 10-29 ×2 and 10-30 ×1 on 0.3.40, 10-30 ×2 on 0.3.41, 10-31 ×1 on 0.3.42. Every one showed
  mem_4892da5d1aa3 loud and nothing else: that is the 10-27 dream's gist over five notes including the miss note
  mem_66bb7d836201, and its text names no id, so see-also has nothing to read. The miss note does name the rule, but
  the fold, not the note, wins the bare word. This is exactly the fold FI1's row says keeps no id; not counted against
  PP1.
  (2) *A credited see-also of the rule wired no `ping` pair — PP1's own "changes it" names this.* On 0.3.41 (10-30,
  session 1372bd3f, turn 15) the rule mem_0ca7f032368a came along as see-also, by mem_4b5443fd6fb6, and was rated 1;
  `gate_session` records the training (`cuetrain` t15 0.25). That turn had 22 cue words, `ping` 4.8% of their weight,
  so the pair's delta was `CUE_TRAIN_RATE` 0.5 × `CUE_TRAIN_RATED_ONE` 0.25 × 0.048 ≈ 0.006, and `associate/edges.ts`
  writes a pair at or under `CUE_FLOOR` 0.02 as 0. `cue_edges` has no row for the rule at all (nor for the memory that
  brought it); `ping` still wires to mem_66bb7d836201 0.703 and mem_4892da5d1aa3 0.507 (both last day 39), four
  others under 0.04. So the retrain half of PP1 can only write a one-word pair on a turn where that word is a large
  share: a full use (rated 2 or 3) on this turn would give ≈ 0.024, barely over the floor; a rated 1 needs the word to be
  over ~16% of the turn. Nothing broke; it is how the floor meets a long turn. **For Mike:** a see-also'd use writes
  its pairs before the floor (or with a lift), or leave it — and a bare "ping" that shows the rule needs FI1's new
  folds or the old fold re-made.
  What would change it is in the row; one addition: if by ~11-09 (or at 30 rated see-also'd footnotes, whichever is
  later) they still sit under plain footnotes by mean and zero-share, lower `SEE_ALSO_MAX` to 1 as the row says.

## Checked 2026-11-01 (lived day 41, on 0.3.42: the 0.3.35–0.3.37 week, E2's shadow week, and emotion's weight)

Read on a copy of the live store taken 11-01 ~10:40 (after the day-41 sleep at 09:17), never the store itself; SQL
from each row plus two session-only scripts (`bun`, store opened `observer`). Builds by lived day (`meta`
`build.<v>.since`, what doctor's Builds line reads): 0.3.35 from day 33 (10-24), 0.3.36 day 34 (10-25), 0.3.37 day 35
(10-26), 0.3.38/.39 day 37 (10-28), 0.3.40 day 38 (10-29), 0.3.41/.42 day 39 (10-30). So "the week" is days 34–41,
0.3.36 → 0.3.42. **Nothing reverted, nothing changed.** Three rows need Mike: S1 (its trigger is met), R3 (two of its
named shapes are present) and E2 (on, off or tune). (Mike 11-01: S1 stays on and E2's shadow is retired, both closed
below; R3 still his.)

- **R2, own-write (0.3.35 on).** 239 birth-day credits from another session on days 33–41 (0 before: the old rule),
  0 from the writing session; mostly `ontopic` (weight ~0.06) and `shown` (~0.03), so glimpse-sized. Of the memories
  credited that way 158 are work, 61 unmarked, 10 us, 3 me, 4 owner: **none promoted**. Promotions days 33–41: 0 on
  every night but day 41 (1, a day-9 memory). No jump; the trigger (core outrunning the reflection, glimpsed
  promotions) is not met. **Kept.**
- **E1, daily consolidation (0.3.36 on).** Consolidate ran every lived day 34–41 (`ran` / `ran-nothing-found`, one
  each), `promotion:cap` empty every night. Promotions per night 0,0,0,0,0,0,0,1 (day 41, fast lane,
  mem_9e4bfcefab3c); core 15 → 16, against 0–3 every third night before. Far under "~3 a week". New, not a trigger:
  from day 39 the pass hits its budget (`budgetExhausted`, skipped 273 / 816 / 1,032 on days 39/40/41); the cursor
  rotates, so a nightly pass covers the store in about two nights, but at every-third-night the same budget would
  leave more unvisited. **Kept.**
- **R3, cue learning (0.3.36 on) — not green.** `cue_edges` 3,268 pairs, 1,255 words, 379 memories, top 0.70, mean
  0.047, none near the cap of 1, all from `use`; by `last_day` most of it in days 39–41 (843, 1,027, 741). The row
  expected "a few hundred a week": this is ~10×. Two shapes the row names: common words slipped through (`cross` 51
  memories, `tmp` 49, `uds` 48, `etc` 28, each pair weak, top 0.12) and acknowledgement words at the per-word cap 1.5
  (`ahead` 20 memories, `let` 19, `sound` 18, all led by one owner memory,
  mem_f7aaea4817d7, at 0.62–0.68: an acknowledgement now cues it). `ping` wires strongest to the miss note
  mem_66bb7d836201 (0.70) over the rule's status note mem_4892da5d1aa3 (0.51) — the "learned the note, not the rule"
  finding (mem_02338e46c13a); the bare-"ping" demo in a fresh session was not run (it needs a live session). Footnote
  ratings, all turns, 10-26..31: noise 40.7% / useful 16.7% (n 1,500), against the row's 47% / 18%: noise not above
  it, but it moved with S1's in the same window (below), so R3's share can't be split from the store (`learned` per
  turn isn't recorded). **For Mike:** a stop-list or minimum-informativeness for learned words (path fragments,
  acknowledgements), or leave it; nothing to revert alone. *Mike, 11-01: a stop-list → R3S (#706), its own row above.*
- **B1, awake belief support (0.3.36 on) — can't be read.** Zero `belief.support.awake` rows, zero
  `near-duplicate` anything since day 34; three beliefs were born in the moment at all (days 33, 35, 40), 2 since
  install. The door never fired. Other `sessionBelief` outcomes (`not-testimony…`, `limit-reached`, `pasted…`) aren't
  evented, so whether sessions tried and were refused earlier can't be told. Re-read when awake beliefs are written.
  *Re-read 2026-11-20 (day 60), store copy:* still zero `belief.support.awake` rows and zero `schema.*` events.
  Five beliefs born in the moment in 57 days (days 33, 35, 40, 49, 57), none a near-duplicate of another, so the
  repeat-pumping B1 guards against isn't happening and the door has had nothing to do. Kept on (costs nothing);
  no dated re-read — look again only if in-the-moment beliefs become common. Step 2 (`supports:` on remember) has
  no numbers to brief from and stays unbriefed.
- **E3, unsettled pairs compete (0.3.36 on).** 2,317 decision rows carry `pairsCompeted`; it fired on 1 (day 36:
  older mem_1dfda94f6209, a 10-27 note, weighed ×0.70 against its newer
  mem_c78fbe9cfe3a, the older still shown as a footnote). The dream withdrew no pair since install, so there is no
  cost side to read. As the replay predicted, it fires rarely. **Kept.**
- **S1, this-turn meaning (0.3.37 on) — the trigger as written is met.** The switch took: `in-line` on 0.3.37–0.3.42
  is 2,294 of 2,296 `adapter.recall` rows (`lagged` 1, `stale` 1), against 12–28% on 0.3.32–0.3.36; the lag writer
  still stores every row (195–609 a day). Footnote ratings on person turns (`startedBy` `person`, the hook's own
  reading, not the re-read's transcript class), 10-26..31: **noise 42.4% / useful 17.1% (n 932)**, against human-typed
  10-22..24 at 38/30/29% and 23/21/22%: both past the range, the wrong way. The method reproduces the re-read's own
  all-turn baseline exactly (30.2% / 21.2%, n 510), so the comparison holds. By day: 49/12, 39/20, 41/18, 41/23, 47/12,
  27/24 (10-26..31). Two cautions: 10-22..24 was itself the low outlier (10-20/21 read 43–47% noise, and the re-read
  blamed the day mix), and 10-26..31 is back at that level; but there is a step at the boundary — 10-25, the last
  lagged day (0.3.35/.36), all turns 25% / 18% (n 134), then 10-26, the first S1 day, 43% / 15% (n 298) — and R3's
  words grew in the same window. Items shown per person turn 1.23 (n 923) against 1.19 / 1.61 / 1.28: in range;
  first prompts (turn 1, person) 1.33 (n 83) against ~2.0: lower. Cost: `elapsedMs` p50 by date rose 163–228 ms
  (10-22..24) → 286 (10-25) → 311–453 (10-26..29), already climbing before S1, so its own +4–7 ms can't be seen; 0.3.42
  brought p50 to 90–99, p95 156–177. The row's "p95 past ~50 ms" could never be met (p95 was 500+ ms at baseline): it
  meant S1's added cost, which isn't separable here. Short prompts: prompt text isn't stored, so ≤3-word turns can't
  be split; no complaint found in memories written since 10-26. **For Mike:** the row's own next step is "try off, or
  tune the ambient profile apart from the deliberate one, before reverting": a few days with
  `recall.SEMANTIC_THIS_TURN=false` as an A/B is the cheap read; his call.
  **Outcome (11-01): not attributable.** The 10-22..25 baseline was a low outlier; the turn-1 control shows the
  10-26 step isn't S1 (ROADMAP's S1-review.md, ~/counterparts-notes/). **Mike 11-01: S1 stays on, no off-test.
  Closed.**
- **N1, stop counts (0.3.37 on).** Person turns 10-26..31 (n 923), per turn: shown 1.23, near miss 0.92,
  cross-project lift 0.56, habituation 0.34, inhibited 0.22, echo 0.21, capped 0.00, budget 0.00, project 0; margin
  0.1 on all 2,192 rows. Against the replay: near miss the same (0.87), cross lift doubled (0.28) and now the second
  named stopper, echo far lower (1.43; live rows count the session window). Shown didn't fall over the week (1.08–1.56
  a day, flat), so the "bar moved?" question doesn't arise; near miss steady. Host turns: shown 0.24–1.25. Observation
  only; **kept on.**
- **E2, the support door's shadow week (due 10-31, read here; 0.3.36 → 0.3.42, days 35–41).** Seven
  `promotion.shadow.sleep` rows, 133–156 considered a night: **lanes 1, support door 5**, overlap 0, caught up 0.
  The harness said the door grows the core about half as fast as the lanes; on the live week it is the other way,
  because the lanes promoted almost nothing (see E1). `wouldHold` (the lanes promoted, the door says no): 1,
  mem_9e4bfcefab3c (day 9; the memory Mike asked to keep to watch it change),
  fast lane, reflection-only, level 0.0, 0 lived days, its one filing a reflection `found` on day 40 — exactly the
  crossing the door is built to refuse. `wouldPromote` (the door yes, the lanes no), each a found/re-encoding plus a
  later real use: mem_3e902ac53462 (me; level 0.194, 3 lived days; also
  on the harness's list), mem_57c155c319af (us; 0.116, 2), mem_d2797af60368 (us; 0.129, 2),
  mem_a0ba38997b7a (us; 0.142, 2), mem_e6470328929b (me; 0.182, 3). `band.promoted` since 0.3.36:
  1, reflection-only 1. **For Mike: on, off or tune** — and whether he wants these five as core, and the waking memory
  held out. **Mike 11-01: shadow retired, switch off, code left inert; reflection-alone admission stays (09-27
  ruling); no promotions or demotions; undo = one switch** (`physics.CORE_DOOR_SUPPORT` back to `"shadow"`;
  `docs/IMPROVEMENTS.md`, "the core door's shadow retired"). **Closed.**
- **Emotion's weight (EMO_Q 0.5, the 10-18 method) — first read by Étienne in ~/random (random-54); superseded in part by ROADMAP's challenge review below.** On a copy of the live
  store, 0.3.42, lived day 41; script and lists in `~/counterparts-notes/2026-11-01-felt-review/` (`felt.ts` runs
  against a copy; `felt-q.ts` is a what-if taking `EMO_Q` from env). Method check: on the 10-19 snapshot the script
  gives 177 / 116 / 31 against 10-18's 176 / 119 / 31. The ratio table is unchanged, as the formula sets it: ×3.3 /
  ×7.4 / ×11 / ×24.5 by band. Correction to the 10-18 row: `STABILITY_GAIN` is 8 and stability is S0·e^(8q) with
  q = clamp01(sal + 0.5·I), so the factor is e^(4I), capped once q reaches 1. **The felt share of in-reach non-core
  memories fell**, 16.8% on day 28 to 11.6% now (169 / 1,006 against 336 / 2,902), because unfelt memories grew faster.
  Routine felt work notes in reach: about 5 of 62 (three day chapters, one validator pass, one review note); the rest
  are lessons, rulings and milestones. No pile-up. What-if at EMO_Q 0.2: 10 of 336 felt memories would leave reach;
  the 6 work ones are lessons or rulings, and none of the routine notes would leave. **Decision: keep EMO_Q 0.5**
  (Mike's 10-18 call stands). Watch item: in practice felt memories never leave reach (felt in reach grows ~13 a day;
  199 of 199 felt memories on the new curve are in reach). Re-read at lived day ~55–60 (~2026-11-15..20): has any felt
  memory with I ≥ 0.4 left reach, and are day chapters or status notes piling up? (This session's own read agreed on
  every number it shared; the one addition it keeps: by birth cohort on the new curve, the felt share of in-reach is
  12% / 8% / 8% for days 21–27 / 28–34 / 35–41.)

- **Emotion's weight, after ROADMAP's challenge review (2026-11-01; `~/counterparts-notes/2026-11-01-felt-review/ROADMAP-REVIEW.md`). Final for this read.**
  **Keep EMO_Q 0.5.** No problem seen: felt footnotes are rated like unfelt ones, by about-mark too (since day 35:
  43% vs 40% noise; within the same mark felt is no worse), and only 1 of 594 felt shows depended on EMO_Q being above
  0.2. **Too early to call it harmless:** every shown memory was 20 lived days old or less, so EMO_Q couldn't have
  bitten yet. Corrections to the first read: the 16.8% → 11.6% fall was a denominator effect (felt in reach doubled to
  336; ~3,100 new work memories, 1.6% felt), and by body text 10 of the 62 felt work memories are routine, not ~5.
  **Most persistence isn't EMO_Q:** felt memories carry higher explicit claims (felt work ~0.56 vs ~0.25), and the
  night favours them (reflection/dream returns 48–52% vs 1–8% at the same salience), which re-anchors them; at EMO_Q 0
  the median felt memory still stays in reach ~161 days. **Re-read** at lived day ~120 (~2027-01-19) on Mike's store,
  or the first new-user store at day 60–90; read what's SHOWN and how it's rated, not what's in reach. **Trip-wire**
  (over ≥200 ratings): felt ≥10 points noisier than unfelt in the same about-mark; or felt >35% of footnotes; or one
  felt memory keeps returning rated 0 past habituation. If it trips, look in this order: the habit of tagging feelings
  on "me" notes (55% of interactive "me" notes are felt), then the night's preference for felt memories, then
  EMO_Q 0.5 → 0.35.
## Checked 2026-10-12 (lived day 21, the first new-curve pass, on 0.3.18)

All four entries due today were read on the live store (read-only) after the 00:19 night run. Nothing here
changes a decision.

- **The new curve ran.** `decay.curve` is present (power-law, era on, `eraReads` 2). At 08:30, 29 live rows had
  a NULL next-change day. 28 had been touched since the pass (written on day 21, a return or a dream on day 21,
  or a new feeling; the feelings triggers clear it too). One, mem_a11cc5968ef4 (last return and dream on day
  18), shows no touch I could find; a small open question, not a fault, because NULL only means "look again at
  the next pass" (the pass selects NULL or due rows), so nothing goes unexamined.
- **Below reach: 233** (`counterparts mechanisms`), against ~230 predicted on the copy. The 10-11 live 56 was
  the old curve's ranking; the reader is fine.
- **Dated memories archived on the first pass: none.**
- **Personal memories below reach after 0.3.18: 4, none at the old 0.25 default.** The 18 old-default
  owner/us memories the copy predicted are back in reach (#395 applies). The 4 below hold explicit low claims
  (three "me" at 0.30, one owner at 0.20: Mike typing ';exit'), which the era keeps as claimed.
- The era reads 591 old memories at today's default (485 lower, 106 higher).

## Due 2026-10-14 (the check-in, reminder mem_8a53c5d0bc95)

### The tax deadline shows under Arriving on 10-13 and 10-14
- **Look at:** the wake in a session on the morning of 10-13 and of 10-14: "Arriving:" lists the
  Oct-15 tax deadline (a plain reminder).
- **Why:** two quiet items due 10-14 took both of Arriving's lines from it (found by the 0.3.17
  release check); Arriving now ranks plain reminders first, then nearest date (IMPROVEMENTS,
  "Decided by random-06, 2026-10-11").
- **Changes a decision if:** it is still missing → the cap needs to grow, not just reorder.

### Decision 1: faded matches crowding fresh ones in facts recall
- **Look at:** a few real facts-mode recalls on the live store (Mike's normal questions); count how often a
  faded match ranks above a fresh one that answered the question better.
- **Why:** Decision 1 (kept, Mike 10-11) ranks faded matches inline with bodies, for the benchmark's counting
  questions. Mike: be cautious about changing the core app to fit the benchmark.
- **Changes a decision if:** faded matches visibly crowd fresh ones → switch to the fallback variant (a″), a
  mild fade-scaled penalty on the order only (IMPROVEMENTS item 1).

### The rest of the Decisions list
- **Look at:** items 4, 5, 6, 8 (kept 10-11, lightly held) with the first lived days of data: the in-reach
  curve over days 21–23, which memories left reach, whether any core or owner/us memory moved.
- **Changes a decision if:** a memory Mike would miss left reach, or routine work notes are still in reach
  after ~3 lived days.

## Checked 2026-10-22 (lived day 31, on 0.3.30: 0.3.27's experiments two lived days after the 10-19 install)

Read-only on the live store (sqlite `?mode=ro`, doctor, probe-oq4, mechanisms). The two lived days were heavy build
days (372 and 317 memories written against ~100 a day the week before; ~430 recall turns a day, many from
background agents), which colours every per-turn number. Full read with the per-day tables:
`~/counterparts-notes/2026-10-22-0327-read.md`. **Nothing reverted.**

- **Ratings (probe-oq4):** noise 43% / useful 19% on 10-20, 47% / 22% on 10-21, against 47% / 18% before. No
  direction yet; no jump toward 2–3 right after install. Coverage 85% of ambient showings.
- **Builder 1, A credits:** ~40% of rated showings now credit something (was ~3%): 7 days, 179 uses credited (32
  glimpses, 109 rated 1, 37 rated 2, 1 rated 3), 242 not (mostly birth-day). drewOn named 7–9 a day, never at the cap
  of 3 in a call. The one core promotion since install (mem_8412e26dc04e, cards form from strength) was earned
  awake (rated 3 after an expansion, then drewOn + 3), not by glimpses; no never-used ruling crossed. Below reach
  1,145 (753 on 10-18): up, with writes tripled, so glimpses aren't keeping noise alive at the population level.
- **Builder 1, B links — the trigger is met, kept on purpose:** the graph's first signal ever: 6 quiet pointers
  shown in two days (none in ~9,500 links before 10-19), 1 later expanded, **5 of 5 rated were 0**. 45 links at or
  above 0.40. Four memories sit at the 4.0 outgoing bound, all Reddit memories, nearly all of it co-use weight since
  10-19. Mike's 10-19 call was "error on too strong, so we can see what it looks like": this is what it looks
  like, so the cap/deposit change is his call (asked 10-22). Link-primed footnotes were rated 20% noise against 45%
  (n 40). Support measure keeps its links column.
- **Builder 1, D habituation:** 97 habituated now, 23 got through anyway; 3 were later rated 2–3 while habituated,
  none twice; a dozen hand-read are stale work notes. Kept.
- **Builder 2:** C echo skip removed 87 and 139 showings a day (of ~400), nothing recorded as missed; E the dream
  replays 20 `today` memories a night (11 dreamed), `replayed` 8→25; `waiting` 374→610 tracks writes a day tripling
  with intake flat at 44–46, not the replay; F holds by time window (no session but the parent had a recall row
  inside the 10-20/21/22 nights) — the store holds no child session id, follow-up in WORKLIST.
- **Stemming (#529):** re-stem landed (terms = light-1). Items shown per turn fell from 1.4–2.0 to 0.85–0.94 (1.15
  with echo-skipped showings added back): the revert trigger as written, but four changes landed together and the
  turns were agent-heavy; ratings did not fall. Not reverted; re-read ~10-29; Mike asked whether his own opening
  questions found what he meant.
- **Context priming (#530):** 250 and 228 primed showings a day, 63 and 56 lifted past the bar (train mostly, link
  25–32), a lift on ~11% of turns. Rated: neither 45% noise / 17% useful (n 455), train 45% / 21% (328), link 20% /
  22% (40). Longest same-source run across turns: 2. Gap: `lifted` is a per-turn count, not a per-footnote flag, so
  lifted ones can't be rated (handed to the TAGS_PRIME lane).
- Page writer: the restored "grows out of many ordinary memories" line survived into page v51, reworded. Lists in
  bodies (10-15 decision): no non-chapter body over 3 KB since; keep holds.
- **Re-read all four ~2026-10-29**, with the cross-project bar's check.

## Checked 2026-10-18 (lived day 27, on 0.3.25)

These were read on the live store (read-only) and on a copy of that morning's snapshot, after the 10-18 night run (drm_5984d5ba350a, rfl_6192bae891bc). None of it changes a decision. One result, emotion, is for Mike to look at.

- **Wake trims, elements and bytes.** The morning wake in ~/counterparts was `elements=6 bytes=8857`, against `elements=3 bytes=8885` on 10-16. So the room went to the lists once the page fit (the copy predicted 4 → 9).
- **Wake trims, the page writer.** Page v38 is 4,504 B, under the 4,600 target. The first night after the trims (10-17) overshot at 4,928 B with no short version. The second night hit it.
- **Wake trims, a due item missed.** Nothing due 10-16..10-18 was missed. Doctor's "counted, not listed" newest is 10-16, so there has been none since 0.3.25 was installed. The vote reminders were closed on 10-15 (Mike voted 10-14). Today's 3 overdue ids are old planned items (10-11, 10-15, 10-16); the next one is the weekly backup reminder (10-20). Still open: "Still open" leads with a 09-26 item marked "may be out of date". That needs a resolution prompt, not more trims (random-6c's 10-17 item 1).
- **Emotion, felt vs unfelt (mem_af0111512110).** For the 176 felt, non-core live memories, take the same memory with its feeling removed and compare. Stability ratio (median): I < 0.4 ×3.3, I 0.4–0.6 ×7.4, I 0.6–0.8 ×11, I ≥ 0.8 ×25. Lived days in reach: ×3.7, ×8.4, ×14, ×38. Height ratio is only ×1.1–1.3. Review 02's target was ×2.8 at I = 0.6 and ×3.7 at 0.9. The curve gives `exp(STABILITY_GAIN · EMO_Q · I)` = `exp(4·I)`, about ×11 at 0.6, so feeling now does about 4× what was asked. In practice: memories born on the new curve (day 21+) are 100% in reach when felt (31) and 67% when unfelt (526). The felt ones are mostly me/us/owner (119 of 176). The 31 felt work memories are milestones, not routine notes. **For Mike:** keep it, or bring `EMO_Q` down toward ~0.2 (×3.3 at 0.6) to match the target.
- **Era fix + the 14-day wait (mem_fb50024ddae2).** 753 live memories are below reach, against 233 on 10-12; the era scale-down of 10-14 lowered more of them. 519 of the 753 are work and 209 have no mark. 21 are me/us/owner: done reminders (taxes, votes), two dream gists, a few notes about how Mike works, and Mike typing ';exit'. A possible miss is mem_44a87ca1f96c (Careless People: summaries first). Deliberate recall still finds all of them. **Prune exits since 10-13: none** (one `pruned` on 10-13, before the wait), so the wait holds. Footnote ratings (0–3, 206 rated): old pre-era memories average 0.47 (63% rated 0), new ones 0.81 (40% rated 0). The old ones still being shown are mostly unhelpful, which supports the era.
- **Item 6, exit at 7 vs 14 (dry run on the copy, `runPrune` under observer).** Only 20 live memories are under the prune floor at all. With the wait reset by the curve change, 0 would be archived at either 7 or 14. On the curve alone (wait reset ignored), 2 at both, and **0 differ**. The number of days doesn't matter yet; the floor's height decides it (753 below reach, 20 under the floor). Look again at lived day ~40.

## Due 2026-10-18 (the wake trims, 2026-10-16, lightly held — docs/decisions.d/wake-trims-1016.md) — checked 2026-10-18, above

Two days after they are installed, on the owner's session-start wakes (read-only).

### The wake's elements and bytes
- **Look at:** the end tag of a morning wake (`<!-- counterparts:wake/end … elements=N bytes=M -->`)
  and the lines above it: how many items "Still open", "Might be relevant" and "Coming up" list,
  and what is only counted. 10-16 before: `elements=3 bytes=8885`.
- **Why:** the trims (one tag line, the date once, a shorter header, craft out, "Coming up" =
  today, a page target of 4,600) were for room for the lists; a copy of the store measured 4 with
  today's page and 9 with a page at 4,600.
- **Changes a decision if:** elements stays near 3–4 after the page is rewritten → the room is
  going elsewhere ("Work here", the handoffs), and the order in `ROOM_ORDER` is the next question,
  not more trims.

### Whether the page writer hit ~4,600
- **Look at:** the page's size (`counterparts self-page`, doctor's Self page line) after the 10-16
  and 10-17 nights, and its "## How I work" section.
- **Why:** the writer is told to aim under 4,600 and to keep "How I work" to short general
  lessons without dated examples.
- **Changes a decision if:** still well over 4,600, or it lost something Mike misses → the
  target goes back toward 5,750 (`PAGE_ROOM_BYTES`), or the instruction is reworded.

### Whether a due item was missed
- **Look at:** reminders and dated items due 10-16..10-18: each was under "Coming up" on its day
  (or said plainly under the clock for a plain one), and a later one showed as a footnote around
  its date; doctor's Wake line for a dated item counted, not listed.
- **Why:** "Coming up" now lists only what is due today; the rest — overdue and later — is a
  count with ids, the overdue named as such.
- **Changes a decision if:** anything due was missed, or an overdue item counted rather than
  listed was let slip → list the overdue again (after today's, or the first N), or
  `COMING_UP_TODAY_ONLY` off.

## Due at lived day 27 (7 lived days after the new curve's first pass) — checked 2026-10-18, above

### Item 6: exit at 7 instead of 14 — a dry run
- **Look at:** on a SNAPSHOT COPY, run the prune's eligibility with `D_FLOOR_DAYS` = 7 (read-only: compute,
  don't archive) and list what WOULD be archived, against what 14 archives.
- **Why:** Mike wants a faster read on whether exit at 14 is right (item 6, kept 10-11).
- **Changes a decision if:** the 7-day list holds nothing he'd miss → consider 7; if it holds things he'd miss,
  14 stays (or the curve is too steep for those kinds).
- **How:** there's no CLI for it yet; a short script on the copy using `physics` + `sleep/prune.ts`'s
  eligibility with the constant overridden. Ask the coordinator for a lane if it's needed.

## Once drewOn gives a signal (≥ ~5 lived days after it ships)

### Item 9: mood-matched recall re-test
- **Look at:** with `drewOn` and opens as the use signal, compare how often memories lifted by a matching mood
  are used vs not lifted (the 10-10 evidence was 1.3% vs 2.4% on the old use metric).
- **Changes a decision if:** mood-lifted memories are used as often or more → turn the mood weights back up
  (code kept, weights 0).
- **Also look at:** doctor's Credit line's 7-day `drewOn` count. Zero after a week means the field isn't being
  used, which is a prompt problem, not a mechanism result.

## Due ~2026-10-20, two days after it is installed (the wake polish, 2026-10-18, lightly held — docs/decisions.d/feat-wake-polish-1018.md)

On the owner's session-start wakes in ~/counterparts and ~/random (read-only).

### "Still open" shows this week's items
- **Look at:** the items under "Still open" and the count line under them. The plain items
  should be ones born or used in the last two weeks; the count line should read
  `(N more still open, M untouched for 2+ weeks; …)`. M won't match #489 D's nightly close
  offer: that one looks from 4 lived days and offers at most 5 a night. Watch M fall as its
  closes land.
- **Why:** the old order (oldest-opened first) led every wake with the same three-week-old
  questions (random-6c, 10-17).
- **Changes a decision if:** the shown items are recent but noise (the old ones were the
  live ones) → the stale days are too short, or "touched" should count a wake showing; or M
  stays large for days while the close offers keep landing → the wake should say more than
  a count, which is #489 D's to answer.

### The handoff block reads at a glance
- **Look at:** "Where the work in this directory was left off". A stale handoff says
  `N days old; since then: …` in one parenthesis; when every listed one is stale, only one is
  listed and the rest are `+N older here: ids`.
- **Changes a decision if:** a session works from a stale handoff it should have read past,
  or misses an older handoff it needed because only one was listed → list two when all are
  stale.

### Yesterday names folders
- **Look at:** the Yesterday line in ~/random: `…; and 2 sessions in ~/counterparts`.
- **Changes a decision if:** a folder Mike keeps apart shows up there → the gate is not the
  one the "Today, elsewhere" line uses, and it is a bug.

### Went in after this check (2026-10-20, fix/wake-dedupe-1020)
The 10-20 reads of this section's wakes found repeats, bare ids and three tags; those went
into the change below, which has its own section.

**2026-12-23: replaced** by the current briefing (WK3, its own open row).

## Due ~2 mornings after install (the wake without repeats, 2026-10-20, lightly held — docs/decisions.d/fix-wake-dedupe-1020.md)

On the owner's session-start wakes in ~/counterparts and ~/random (read-only), and the
snapshots folder.

- **Look at:** every `epi_…` id in the wake. Each should appear once: "Last here" names the
  newest chapter written in the folder; the Yesterday line names the rest of yesterday's by
  title; no "+N more here on …" or about-me line repeats one of them. A handoff still names
  its session (that is where work was left, not the chapter).
- **Look at:** the Yesterday line: titles and a count ("; and 2 more"), never a lone `epi_…`.
- **Look at:** the top of the wake: one comment, `<!-- counterparts:wake meet=… store=st_…
  elements=… bytes=… -->`, and the sidebar still shows the meeting state and the store check
  (Mike's plugin sidebar; an older plugin, his is 0.3.25, reads both as unknown until it
  updates: no store check, and the footer keeps its "5-minute intro" line).
- **Look at:** an about-me line from another folder reads "A chapter about me from ~/x:
  session …, Oct 19 — "…" (epi_…)." and appears only when Yesterday does not already name it.
- **Look at:** "Coming up": nothing listed that is due tomorrow; each listed item ends with its
  own `[mem_…]`, then any "(earlier: …)".
- **Look at:** `~/.counterparts/snapshots/`: one folder per date from the install day on, and
  no `.taking-…` file left over an hour later.
- **Look at:** a morning with a `handoff.lasthere.noroom` row (not rare on a full wake with no
  handoff here: 10 of 61 ceilings in the review of #536's fixture). There should be no "Last
  here" line, and the Yesterday line names that episode (or counts it). The wake is assembled
  twice on those mornings: the `counterpart.wake.assembled` ring event fires twice.
- **Changes a decision if:** the episode is in no line on such a morning → the second
  assembly's check is wrong; or the session start is noticeably slower → measure the second
  assembly. Or a session reads the Yesterday line as all of
  yesterday and misses the one under Last here → say "(and the one under Last here)". Or the
  sidebar loses the store check on Mike's machine → the plugin sidebar is older than this core.

## Due ~2026-10-23 (the elsewhere lines' titles, 2026-10-20, Mike's go, an experiment — docs/decisions.d/feat-elsewhere-titles-1020.md)

On the owner's session-start wakes and per-prompt lines on a morning with two or three
sessions open at once (read-only; ask the sessions themselves too).

- **Look at:** did a session starting while another was open see what that one was doing
  ("Today, elsewhere: ~/x open since … (live), N memories: "…" (mem_…)") and not redo it?
  The 10-20 case was two sessions doing the same wake check. And in one folder: with
  COUNTERPARTS, a roadmap session, MOD and BENCHMARK open in ~/counterparts, does each
  wake's "Here, also open:" name the others with what they are doing, and does "Work here"
  not repeat those ids?
- **Look at:** are the titles the useful ones (work in progress, things done today), or
  noise (small findings, half-sentences from untitled memories)? Ask the sessions, and see
  whether any expanded a title's `mem_` id with recall.
- **Look at:** "Since you started" never names a title twice in one session, and still says
  nothing when nothing new was written.
- **Look at:** nothing from a folder that is off, paused or observed, nothing marked about
  me, us or the owner, in either line.
- **Look at:** the wake's lanes did not lose room to the line (doctor's Wake line, the
  `counterpart.wake.assembled` bytes; the line is still at most 300 bytes).
- **Changes a decision if:** sessions still duplicate work → give the line more room, or the
  clause here more titles; titles read as noise → keep only status-marked
  memories, or one title a folder; a gate leak → revert at once (`git revert` of the PR).

## Due ~2026-10-24 (personal news across folders, 2026-10-20, Mike's go, lightly held, an experiment — docs/decisions.d/feat-unmarked-personal-marks-1020.md)

Trying: the reflection is offered 24 unmarked memories a night (was 5), the personal-looking first
(`src/core/dream/unmarked.ts`), with room for 32 about marks (was 8), so the personal ones get marked owner or us
and reach every folder; and the `about` field on `remember`/`session_end` says what a mark does. Revert:
`REFLECT_TUNABLES.UNMARKED` 5 and `LIMITS.about` 8 (`src/core/dream/reflect.ts`).

- **First, the switch:** `counterparts core` says "Open" or "Closed to reflection alone". Closed, the reflection may
  only mark work or world (owner ruling D1 on #256) and none of this moves; opening it is Mike's call.
- **The baseline, before the first night on it:** `bun tools/audit/unmarked-offer.ts <a COPY of the newest
  snapshot's counterparts.sqlite>` — the unmarked work pool, how many a lived day adds, how many look personal.
  Counts only; it refuses a path under ~/.counterparts. Not run at build time (the session's permissions refused
  the copy), so the cap of 24 is unmeasured: if a day adds far more than 24, raise it; if the pool empties in a
  night or two, lower it.
- **How many it marked owner or us:** `core_events` rows with `action = 'about'` and `actor = 'reflection'` since
  install, by the mark set (the memory's `about` now) and the `reason`'s "was …"; `counts.about` on each
  `reflection.finished`. The pool again with the probe: is it shrinking?
- **Wrong marks Mike reverses:** an `about` row by the owner (`counterparts about`, the dashboard) on a memory the
  reflection marked, or a work note that turns up in another folder's Nearby. If the reflection marks build notes
  personal, tighten the prompt's "owner or us when it is personal" before touching the order.
- **Does personal news reach other folders:** a wake in a folder other than ~/counterparts (or Desktop chat):
  are recent personal things (a visit, how a week left Mike) in Nearby that were "Work here" only before?
- **The morning share:** past three re-labels it says two by name and the rest as a count. Is that enough for him?
- **The child's context** (review of #558): the bundle does not grow — the offer's lines (≤ 24 × ~320 chars) come
  out of the same 80,000-character room, so on a full night they displace other memories (measured on a test
  full night: 62 memories shown instead of 78, the first part +0.5k chars). What can grow is the reflection
  reading offered ids whole before it marks them, and the finish's 24 whys. Check the reflection child's peak
  against the 10-19 watch (127.5k of ~150k); past ~140k, lower `UNMARKED` before anything else.

## Due ~2026-10-27 (core questions that waited a week, 2026-10-20, Mike's go, an experiment — docs/decisions.d/feat-core-questions-waited-1020.md)

- **Trying:** a core memory flagged "being reconsidered" 7+ lived days ago with no decision
  is offered to the nightly reflection (at most 3 a night, with its unsettled pair); it
  decides keep or retire with a why where it can, and the share says it in one line with
  the way back. The wake's "Still open" leads with one, and keeps "keep or retire it"
  beside an unsettled label.
- **Look at:** how many core questions waited past 7 lived days on 10-20 (three) and now
  (doctor's Reflection line, `coreWaited`; `counterparts core --list`'s "since lived day").
  What the reflection decided: `reflections.detail` → `coreOffered`, `coreDecided` (with
  why), `counts.coreKept`/`coreRetired`, and the `reflection.finished` events. Whether a
  pair was settled after a retire (`contradiction_settles` with actor `reflection`).
  Whether Mike reversed any: `band.core.restored` events, or a retire of one a reflection
  kept (`core_events` `demoted` after a `reaffirmed` by `reflection`). And a wake or two:
  does a week-old one lead "Still open", with both labels?
- **Changes it:** a decision Mike reverses, or a why that reads like a guess, → narrow the
  prompt toward "keep unless plainly not who I am" or offer only the ones with a plain
  category (a plan, not about me or us). Nothing waits past 7 and nothing was decided →
  the wake did the work; the reflection's half may be unneeded.
- **Revert:** filter the reflection's offer back to every flagged memory without the push
  (`dream/reflect.ts`, the `core` instruction line) and pass no `waiting` to `rankLanes`;
  the restore door (`keepCore`'s `restored`) can stay.

## Due ~2026-10-27, the next Tuesday (a weekly reminder done for this week, 2026-10-20, Mike's go, an experiment — docs/decisions.d/feat-reminder-done-this-week.md)

### The backup reminder closes for the week, and comes back
- **Trying:** a memory that `updates` a repeating reminder with `status: "done"` closes only the
  occurrence open that day; the reminder keeps its date, repeat and standing.
- **Look at:** after Mike says the backup is done on a Tuesday, the write's answer (`reminder.
  occurrenceClosed: true`, `next`), then a new session the same day: no plain line, no
  "Arriving:" line, no footnote for the backup reminder. On 10-27 it is said again. In the store:
  the reminder's firing row for that `d:<date>` window in state `suppressed`, the
  reminder row's `event_date` and `meta.recurring` unchanged, its `fade` unchanged, no
  contradictions pair over it.
- **Also look at:** whether sessions write the done memory with `updates` (or follow the
  `answers` hint when they don't), and whether a `drewOn` naming a memory the session itself
  corrected comes back credited with `replacedHere` instead of `faded-under-newer`.
- **Changes a decision if:** the reminder still comes back the same day after a done (a path that
  doesn't read the window state), it does NOT come back the next Tuesday, it closes the wrong
  week (a done said Saturday, with that Tuesday's still open, closes the coming Tuesday's), or
  the reminder fades or leaves the core after a done.
- **Revert:** revert the PR; a done at a repeat then ends the repeat again.

## Due ~2026-10-27 (the facts title tail and soft time words, 2026-10-20, from the benchmark loss read, lightly held, an experiment — docs/decisions.d/feat-facts-title-tail-1020.md)

Lands while 0.3.27's recall experiments are read (~10-22). It changes only deliberate facts
answers (`recall` with `mode: "facts"`), never ambient footnotes, the wake or meaning mode, so
it does not move that read.

### Is a tail title opened, or is the tail noise?
- **Trying:** after a facts answer's 10 bodies, the next 20 matches as one line each (title ·
  id · date), so a memory ranked 11th–30th is in sight and can be opened by id. Listed is not
  shown: no credit for being listed.
- **Look at:** the `mcp.recall` rows with `mode: "facts"` since install: how many carry `tail`
  (and its size), then, for each, whether a later `mcp.recall` row in the same `session` opened
  (`path: "handle"`, its `ids`) one of that row's `tailIds`. Share of facts answers whose tail
  led to an open; share of opens that came from a tail rather than a body. Read a few answers
  live: does the answer quote or use a tail title without opening it (a guess from a title),
  does page 2 still get asked as often, are the 48-character titles readable.
- **Changes a decision if:** tail opens are ~0 over a week of facts calls (noise: cut to 10 or
  off), answers lean on tail titles without opening them (wrong guesses: reword the header or
  drop it), or answers run out of room more often (the ceiling's shrink ladder now drops the
  tail before excerpts go below 60).
- **Revert:** `FACTS_TAIL_SIZE = 0` in `src/adapters/mcp/facts.ts`.

### Soft time words rank, they don't filter
- **Trying:** "lately", "recently", "these days", "nowadays" no longer keep only the past week
  in a facts answer that asks something else; the past week's matches rank first.
- **Look at:** `mcp.recall` rows with `time: "soft"`: how many, and in a few live answers
  whether the right one led, or an older match crowded a recent one the question meant.
- **Changes a decision if:** "recently" questions start answering with old matches first
  (raise `FACTS_SOFT_RECENT_BONUS` from 0.25, or filter again with a fallback past the window).
- **Revert:** drop `{ soft: true }` from the soft branch in `src/core/recall/time-ask.ts`.

## Due ~2026-10-29 (a higher bar for another project's work, 2026-10-21, Mike's ruling on lane G item 4, an experiment)

**What we're trying.** In ambient recall, a memory that is ANOTHER project's work (written in a folder outside the
turn's folder's project, `folder_projects`; work by `self/work.ts#isWorkMemory`) faces bars ×1.25
(`recall.CROSS_PROJECT_BAR_LIFT`, the way habituation's ×1.5 lift works). Personal memories and craft are never lifted.
The hard filter (`recall.RECALL_BY_PROJECT`) is built and off.

**Baseline** (the 2026-10-20 corpus copy, `recall.rated` footnote ratings 0–3, a session's folder taken from its own
memories): home work n=163 mean 0.94; home personal/craft n=124 mean 0.81; crossing work, other folders n=38 mean
0.37; crossing work, ~/counterparts ↔ ~/random n=37 mean 0.70; crossing personal/craft n=111 mean 0.51.

**What to look at.** Re-measure the same split on the live store with a week more ratings (the script is lane G's
`ratings.ts`; the same joins in SQL work). Also `recall.decision`'s `crossProjectLifted` per turn: how many a day the
lift kept below the bar, and in which folder pairs. Read it as "kept below the bar", not "would have shown": one it
counts might still have lost to the footnote cap or the budget's trim, and a loud item the lift demoted to a footnote
is not counted.

**What would change it.** Crossing work still rated well under home work → raise the lift (1.5?), or turn on the
hard filter for pairs other than ~/counterparts ↔ ~/random (or join ~/random to the project). Crossing ratings rise
toward home ones and no complaint of missing context → keep. ~/counterparts ↔ ~/random footnotes the owner misses →
join ~/random to the Counterparts project (`counterparts project join ~/random ~/counterparts`), which removes the
lift there.

**Revert.** `recall.CROSS_PROJECT_BAR_LIFT` to 1.

## Due ~2026-10-29 (open threads mean someone owes an answer, 2026-10-22, shape agreed by Mike, an experiment — docs/decisions.d/feat-open-threads-carry-1022.md; the real check 2026-11-05)

**What we're trying.** Three changes upstream of the reflection, which already saw every stale item twice a week and
closed almost nothing (10-17..10-22: 5 shown a night, 1 closed in six nights; the stale list ~20 deep):

- **Write time.** `unresolved`'s description on `remember` and `session_end`, and the Stop ask, say open means
  someone owes an answer — a question to the owner, a check with a date, a promise; a bug note, a design note or a
  fact gets no flag.
- **Close time.** The Stop ask's last line names THIS session's own open items (wrote, or used with a return), title
  and id, at most `STOP_OPEN_MAX` (5); none, no line.
- **Carry.** An open item with no eventDate, not `asked`, untouched (born, used beyond a glimpse, revised — not a
  footnote left unrated, not a dream's or a reflection's return, not being listed) for `self.OPEN_CARRY_DAYS` (21)
  lived days is no longer carried: out of the wake's Still open and its count (both wakes), and the reflection's
  `staleOpen`. Not closed. "Used" is `meta.usedDay`, written at every credited use but the glimpse. The
  reflection's bundle says `noLongerCarried` (what no share already holds) and the share says it once. A glimpse
  not being a touch is the coordinator's call (10-22, lightly held, for Mike); it still restarts the memory's fade
  (Mike's 10-19 ruling); `self.OPEN_CARRY_GLIMPSE_TOUCH` true reverts that rule alone.
  `STALE_OPEN` stays 5.

**Baseline** (live store, read-only, 10-22, lived day 31): 88 open in the wake (10 untouched 2+ weeks), 129
`unresolved` memories in the store; the reflection's closed/proposed per night above. Two items born on lived days 11
and 12, untouched since, should stop being carried on lived days 32 and 33.

**What to look at.** The wake's Still open count (its "N more still open" line) against 88, and the store's open
count against 129; new open items per day (`memories` with `"unresolved":true` by `birth_day`) before and after the
narrower text; closures per `session_end` (`counterpart.thread.closed` ring events) and whether sessions close the
items the Stop ask named; items no longer carried per night (`reflections.detail.notCarried`, length and the
difference night to night) and whether the share said the count once; the reflection's closed/proposed per night
(`detail.selfClosed`, `detail.closeProposed`) — should stay or rise, since what it sees is now real threads. Spot-read
a few no-longer-carried items: is any one a real debt someone still waits on — and was it one the conversation kept
surfacing as footnotes (`returns` rows `shown`), the case the glimpse rule deliberately lets go? Whether the Stop
ask's list ever names another folder's item (it should not: only what the session wrote or used).

**What would change it.** A real debt dropped → lengthen `OPEN_CARRY_DAYS` (28? 35?), or carry `said_by: owner` too;
one dropped while the conversation kept glimpsing it → count glimpses as touches again (Mike's call:
`self.OPEN_CARRY_GLIMPSE_TOUCH` true). Still open
still near 88 after two weeks → look at what keeps them touched or narrow the write-time text further. Sessions never close the named items → change the line's wording, or drop it (`STOP_OPEN_MAX` 0).

**Revert.** `self.OPEN_CARRY_DAYS` very large (`Infinity`: carries everything, as before); the `unresolved`
description and the Stop ask's `OPEN_MEANS` clause back to the 10-21 text; `STOP_OPEN_MAX` 0 (the ask as before, two
lines); the glimpse rule alone: `self.OPEN_CARRY_GLIMPSE_TOUCH` true.

## Due at the first live catch-up (the nightly run's or `counterparts catch-up`)

### Catch-up's real per-part cost
- **Look at:** the run's `adapter.night.writeup` row (parts, batches) and its children's transcripts / usage
  (runners `writeup-nrn_…` / `writeup-cup_…`): output + cache_write tokens per part, and tool calls per part.
  Compare with the estimate (~7k new-work tokens and 2 calls a part) and the nightly baseline (246k new work,
  20 calls; `~/counterparts-notes/2026-10-10-nightly-cost-baseline.md`).
- **Why:** both ceilings (100 parts a night, 400 for the command, Mike 10-11) rest on that per-part estimate,
  which was worked out from part sizes, never measured from a catch-up transcript.
- **Changes a decision if:** the real cost per part is far above the estimate → lower the night's cap
  (`NIGHT_WRITE_UP_PARTS`), and look again at the command's.

## Due at the first live nights with the reflection in its own child

### Peak context per child on a heavy night
- **Look at:** the `dream.night` row's `children` (expect `dream:0,reflection:0`), and the two children's
  transcripts under `~/.claude/projects/-Users-mlapeter--counterparts-store/` (one session each): peak context
  (max input + cache write + cache read over a child's turns, deduped by message id) and new work per child.
- **Why:** measured once on a light night only (one agent 148k, then dream child 98k and reflection child 70k;
  `src/core/dream/NOTES.md`, 2026-10-11). A heavy night (the writer writing, 50+ fresh) was not measured.
- **Changes a decision if:** the dream child alone goes past ~150k → the dream bundle's room (`NIGHT_CHARS`) or
  the queue (Group 3) is next; if new work goes past the 2× cap (~490k), look at the reflection's re-written cache.

## Due 1 lived day after the verbatim trial ships

### Verbatim in the memory's body: first look
- **Look at:** the bench 76-question slice (counterparts-07) for meaning-search blur on long bodies: do memories
  holding a long verbatim block still come back for questions about their gist? And on the live store, any
  memory written with a list or a table since the ship (a facts line ending "(a list, N items; read whole by
  id)" finds them): did it come back whole by id, and was it findable by what it is, whose, when?
- **Why:** Mike's trial (2026-10-11, very lightly held): `remember` and `session_end` now ask for a list, a
  table or a pasted text whose specifics matter word for word in the body, with the search words in the title
  and the first line. The body is stored and read whole, but the meaning vector is made from the title and the
  body's first ~3,072 characters (at most 512 tokens; a numbered list reaches 512 tokens sooner), so the rest
  of a long block is reached by words only. Also watch: a facts answer saying "near-duplicates … left out"
  over two lists that were different (since the review of #409, a list or a table is compared by its lines,
  not its word set; two near-identical versions of one list still fold, and the older may be the one shown).
- **Changes a decision if:** long bodies blur meaning search, or real lists don't come back whole and findable
  → move to an attachments table (Mike's long-run lean), with the memory holding the context and keywords
  that find the attachment.

## Due ~4 lived days after the verbatim trial ships

### Verbatim in the memory's body: second look, and decide
- **Look at:** the same as the first look, on the days since: the bench slice again if anything changed, and
  every live memory written with a list, a table or a pasted text.
- **Changes a decision if:** decide the trial → keep it, or → attachments (a table of the blocks, the memory
  holding the context and keywords that find one). Record the call in `docs/IMPROVEMENTS.md`.

## .18 / Group 2 (one model for "this replaces that"), the first week after it is installed

### No settled-over memory outranks its head in ambient results (MOD #3)
- **Look at:** `recall.decision` events since the install: any id in `surfaced` or `footnotes` for which a
  settled `changed` / `corrected` pair names it as `over` (and whose head is live), on a turn where the head
  is not also shown. With the head-wins rule (recall CONTRACT §6b) that should be none (a guest session with a
  confidential head was the exception until 10-21). Also the wake's lanes, which already left settled-over memories out.
- **Why:** on 10-10 earlier versions were shown 55 times after their settle, 51 of them without the newer.
- **Changes a decision if:** an earlier one still shows beside or above its head → the gate's inhibition is
  missing a door (a quiet pointer, a carried cue): a bug lane. The head showing for an earlier the turn reached
  when the head reads wrong for the turn → the swap needs a bar of its own.

### Detector precision on the owner's store: hand-read 20 proposed slots
- **Look at:** `counterparts settle --dir …` ("Proposed as a newer state") and `contradiction.proposed`
  events: how many a day, and a hand-read of 20 (ids and verdicts only), with what the dream did to each
  (`slot` same true / false in `dream_changes`).
- **Why:** before install, on the 10-11 copy, a replay of the write-time rule over 20 lived days read 17 of
  20 right, 1 wrong, 2 unsure; replayed on the store as it stands now (the writer's own settles already made) it
  proposes 5 over 20 lived days, 4 of them in the last 7.
- **Changes a decision if:** fewer than ~3 in 4 are right → raise `SLOT_COSINE` or drop the title arm; the
  dream says `same: false` to most → the provisional cut should be a flag only (no fade) until confirmed.

### The dream's confirm/undo stays inside the night
- **Look at:** the dream bundle's "to-confirm" items (at most 4) and `toConfirmMore`, the dream's `slot`
  changes per night, and whether the night run's part count (`NIGHT_WRITE_UP_PARTS`, 100, shared with
  catch-up) or its time moved. The detector itself makes no model call; confirming rides the one dream.
- **Why:** on the 10-11 copy the 4 waiting proposals cost ~1.1k characters of on-mind text plus their memory
  lines in the fitted room; nothing else.
- **Changes a decision if:** `toConfirmMore` keeps growing night over night → proposals outpace the dream's
  4: raise `SLOT_PER_NIGHT` or tighten the rule.

## .19 / Group 2b (one door for "A over B"), the first week after it is installed

The forward run on the 10-11 copy (snapshot before the v13 migration, lived day 20; branch against master, +0/+1/+7
lived days with a boundary a day, no model calls) is the baseline. Only the open-time passes can fire in it: the
moved-reminder pass wrote 2 rows at +0 (mem_6d94a37a10c5 under mem_828f37a7eaa1, mem_828f37a7eaa1 under
mem_96410a0916f3; both fade 1.0 → 0.5, strength 0.346 → 0.173 and 0.456 → 0.228) and 0 after; the corrected-links
pass carried 10 corrected memories' links. Core: no movement (no declared change in a forward run). Owner/us: 0 of
227 memories differ from master at any checkpoint. The doors that need a write or a dream (write, settle, slot,
dream-merge, pressure, fulfilled) wrote nothing in the run; from the copy's history a dream merge would have written
one row per original (40 originals so far).

### Every door's rows, by source
- **Look at:** `SELECT source, how, state, count(*) FROM contradictions WHERE created_at > <install> GROUP BY 1,2,3`,
  and `contradiction.settled` events' `source` and `howSent`.
- **Why:** after this, every "A over B" writes a row; a door that writes none is a door that was missed. Expect
  `write` most days, `dream-merge` on dream nights (one per original), `reminder-moved` rarely (a reminder carried
  from further along its chain), `pressure` / `fulfilled` only on a declared change at a core memory.
- **Changes a decision if:** a merge night writes no `dream-merge` rows → the door refused (the merge's result note
  says "was not settled under the merged memory"; look for a merged memory's `meta.mergedFrom` ids with no pair):
  a bug lane. `howSent: false` on most
  `write` rows that turn out wrong on a hand-read → default `how` to `open` instead of `changed`.

### The dashboard no longer counts one settle twice
- **Look at:** `/api/mechanisms` Interference and Reconsolidation backing ids: no event id under both.
- **Why:** review 10 found the same event ids under both cards. Interference now counts merges, dream flags,
  slot proposals and confirmed slots; Reconsolidation counts declared settles and pressure.
- **Changes a decision if:** they still overlap → the split missed a source value; or Interference sits idle for a
  week while slots are proposed → its proofs read the wrong events.

### Corrected memories' rows swept only after their links were carried
- **Look at:** meta `associate.corrected.relink` present after the first open; edge rows whose endpoint is archived
  `corrected` (25 on the copy) go to ~0 at the first flush after it; the holder keeps the links.
- **Why:** `corrected` joined the sweep's terminal list with this build; the open-time pass carries the old ones
  first and the sweep waits for its latch.
- **Changes a decision if:** the latch is missing a day later (the pass keeps failing) → the sweep never takes
  `corrected`, which is the safe side, but find out why.

### A core memory moves only on a declared change
- **Look at:** `revision.pressure` rows (force 0.35 for an authored change at a slow-kind core memory) and pairs with
  source `pressure` or `fulfilled`.
- **Why:** before this no path moved a core memory in practice. The Han pair (mem_def8b46df5cc, no status, no date)
  is not fast-laned: it needs three lived days of declared changes at the floor. Whether such items should be in the
  core at all is Group 3's.
- **Changes a decision if:** a `fulfilled` takes a core memory out of the core that a hand-read says was not a plan → narrow the fast
  lane (status only, not a date); or the Han pair is still in the core after the owner has declared it kept on
  three days → the floor is not reaching it.

### A merge's originals stay live, behind the merged memory (random-06's ruling, review of #427)
- **Look at:** live memories that are the `over` of a settled `dream-merge` pair: their count, their strength
  (fade 0.5), and whether any shows in a turn's ambient block beside its merged memory (the recall log) or unfolded in
  a facts-mode answer.
- **Why:** a merge no longer archives its originals; they fade ×0.5, are labelled earlier and leave by their own curve.
  The cost accepted was more live near-copies for a couple of weeks, hidden from ambient.
- **Changes a decision if:** an original shows beside its merged memory in ambient recall → head-wins misses a case
  (a bug lane); or the live originals pile up past a few weeks without reaching the floor → revisit the cut for
  a merge (a smaller `factor`, still `changed`).

## Group 4 (association), due ~5 lived days after it ships — checked 2026-10-18

**Checked 2026-10-18** (lived day 27, copy of the 10-18 snapshot plus a bench copy; full write-up
~/counterparts-notes/2026-10-18-association-diagnosis.md). Two triggers are met; the decisions are Mike's:
- **Edges per day:** write-time 163, contiguity 1,247, replay 1,486, co-use 36, drewOn 3 over the week.
  Write-time is 0.13× contiguity, so the 3× trigger is not met.
- **Write-time links later reinforced:** at most 3 of 161 (≤2%); replay 1.5%, contiguity 0.9%. **The "~0"
  trigger is met.**
- **Hand-read of 20 write-time edges:** 5 right, 4 unsure, 11 noise. **The "still mostly noise" trigger is
  met** (narrowly).
- **linksReached:** 0 over 7 lived days (0 since the field exists). The Association light is amber. The
  replay arms were rerun: at 0.0125 there are 71 pointers shown on 54 of 1,375 turns, and 2 of 20 hand-read
  fit the turn, so the result argues against lowering `LINK_POINTER_MIN_FRACTION`.
- **The clinic pair (bench):** linked both ways at 0.05 after two nights (the first night left it waiting),
  too faint to change recall.
- **Why spread is starved (ranked):** (1) edges are too weak: decayed max 0.159, below the ~0.16 a hop needs
  to carry past a seed and the 0.4 a lone pointer needs; use rarely reinforces them (58 of 1,986 shows
  credited). (2) A hop adds a median 2% activation, while a below-bar candidate needs a median +76%.
  (3) Pointers are gated twice (threshold, then anchor).
- **Recommendation (not decided):** keep the pointer threshold; consider dropping write-time links; the
  lever is upstream, in what counts as use; the Association light could read "partly built".


The fast-forward on the 10-11 copy (7 lived days replayed with write-time links, replay deposits and
co-use running, no model calls) is the baseline: write-time 95 new trails (904 before the review of #423
narrowed them to a jot's own turn), replay ~505, co-use 46 pairs (all on links that already existed); 0
pointer candidates at the current threshold, ~200 of 635 turns at 0.0125; the first flush swept ~2,040
inert rows (regrown copies and merge originals). A forward simulation has no awake use, so it cannot say
how many new trails use would confirm.

### Edges laid per day, by source
- **Look at:** per lived day, `sum(json_extract(payload,'$.deposited'))` over `associate.flush`, its
  `atWrite.landed`, `contiguity.landed`, and `dream.begun`'s `replayLinks`; the drewOn `recall.credit` rows'
  `linked`.
- **Why:** "links made" counted rows rewritten until now; these are the pairs that landed. On the copy,
  write-time links were 0–59 a lived day once only jots get them; the replay is now the larger source.
- **Changes a decision if:** write-time rows swamp the table (more than ~3× contiguity's) → lower
  `WRITE_LINK_MAX`, or drop write-time links (IMPROVEMENTS, Group 4).

### The share of write-time links later reinforced
- **Look at:** the share of write-time links later reinforced, on the live store, measured a week after the
  release that ships this installs: of the pairs laid by `atWrite` (and, beside it, the replay), how many
  weigh more than 0.05 a few days later (a co-use or a drewOn deposit landed on them): `edges` with
  `weight > 0.06` whose pair first appeared on an `atWrite`/replay day.
- **Why:** the ants rule only works if use confirms some trails, and only real use can show it.
- **Changes a decision if:** ~0 after a week of drewOn → the trails are noise that nothing confirms: lower
  `WRITE_LINK_MAX` or drop write-time links; and item 4's reinforced column (v14) has nothing to act on yet.

### Hand-read 20 write-time edges for noise
- **Look at:** 20 random pairs from `atWrite` days, both memories' titles, right / noise / unsure.
- **Why:** on the copy, after the tightening, 40 read 5 right, 6 unsure, 29 noise (before it, 20 read 1, 3,
  16, the batch ones 0, 2, 14). Every own-turn candidate was a footnote; G1b's footnote precision was
  0.17–0.33.
- **Changes a decision if:** still mostly noise on real use → drop write-time links and let drewOn and the
  replay lay trails.

### "Links reached recall" > 0, and the Association light
- **Look at:** `sum(json_extract(payload,'$.linksReached'))` over `recall.decision` for the last 7 lived
  days; the dashboard's Association light.
- **Why:** it goes amber when links were laid and none reached recall, once the store has lived 14 days and
  laid 20 links that week (waiting before that). The owner's store passes both, so expect amber there after
  install: the copy had 0 pointer candidates at the current threshold.
- **Changes a decision if:** 0 for 7 lived days with deposit running → re-run the 10-02 replay arms on a fresh
  copy and decide the pointer threshold (`LINK_POINTER_MIN_FRACTION` 0.05 → 0.0125, review 06 C7).

### The clinic pair, on the bench store
- **Look at:** copy the bench store `s500-t-h55-clean/73d42213` and run one dream; the 7 AM memory and the
  memories that say the last clinic trip took two hours are linked (`edges` both ways, ≥ 0.05).
- **Why:** bench item 5/6: before, edges only ran between memories of the same conversation. The bench
  writes every memory in a session-end write-up with no recall while it writes, so write-time links never
  fire there; the replay is what links it (it did on a copy at review, 10-11).
- **Changes a decision if:** not linked → the dream's neighbours miss what a real writer had in mind; look
  at which.

## Ongoing (first two weeks)

### No settled-over memory outranks its head in ambient results
- **Look at:** turn-recall footnotes ("Quietly available", "Came to mind"), the wake's Nearby, and the other
  wake lanes, for a memory that a `changed` or `corrected` settle made earlier, shown above the memory that
  replaced it, or shown without it.
- **Why:** MOD's #3 (10-11): a settled-over memory's title showed bare beside newer ones, and a session repeated
  a corrected rule from it. Marking those titles is its own lane; this is about whether the earlier one
  ranks above its head at all.
- **Changes a decision if:** it happens → interference/supersede ranking needs a fix (Group 2).

### The old-claims era's effect on archives
- **Look at:** `counterparts claims-era --dir …` (count read at default) and archives with no
  `archived_reason` of corrected / dream-merge / episode-regrown / handoff-cleared, i.e. exits by fading, split
  by whether the era read them at default.
- **Why:** the era (Mike 10-10) reads 468 old claims at their default; on the 10-10 copy it caused 50 more
  archives by +30 lived days than without it (73 vs 23). Since 10-11 the count has two parts, read lower
  and read higher (old defaults below today's, e.g. owner/us at 0.25 → 0.40), so it jumps by the read-higher ones.
- **Changes a decision if:** the era's archives include memories Mike would miss → `counterparts claims-era
  --off` reads claims as stored again (archives already made stay archived, readable by id).

## Checked 2026-10-22 (see "Checked 2026-10-22" above), was due ~2026-10-22, two lived days after install: the feedback loop, Builder 1 (an experiment — docs/decisions.d/feat-feedback-loop-credit-1019.md)

Trying ratings as use (A), strong co-use links (B) and light habituation (D) to see whether the day starts
teaching the system. Read-only on the owner's store: `counterparts doctor --config …` (the **Feedback loop**
and **Association** lines), `counterparts probe-oq4 --dir …` (the ratings by date), and the `recall.rated`
rows' `credited` / `notCredited` / `coUse` / `together` fields. Each entry names its revert.

### A. Credits per day by tier, and the footnote ratings
- **Look at:** the Feedback loop line's uses credited (glimpses, rated 1, 2, 3) and not credited; per day,
  the same sums over `recall.rated` rows. Then probe-oq4's score distribution after install against before
  (47% noise / 35% on topic, not needed / 18% useful).
- **Why:** the loop is meant to credit far more than the 3% of shown memories credited before.
- **Changes a decision if:** the useful share does not rise, or the noise share stays near half → the
  credit may be strengthening noise; lower `W_SHOWN` first. If the distribution jumps toward 2–3 right
  after install, the new tool words ("a score counts as use") may be steering the ratings → reword.

### A. Standing rulings and the core
- **Look at:** memories footnoted in 3+ sessions and never rated 2–3 or opened (the ~270 of 10-14): did any
  cross into the core (`core_events` since install), and how many of them sit at or near their peak strength
  (`counterparts mechanisms` below-reach count against 10-18's).
- **Why:** a glimpse re-anchors a memory's curve, so a memory footnoted daily does not fade while it keeps
  showing (kept as built, Mike 2026-10-19). Toward the core a glimpse-only day is 0.1 of a day, never alone,
  never the anchor; but daily glimpses plus two full days in 30 (two reflection citations, or one and a
  rating of 2 or a drewOn) do cross the slow lane (hermetic, 2026-10-19), where before it took about four.
- **Changes a decision if:** a never-used ruling reached the core → the recurrence fractions are too high;
  or below reach drops sharply with the noise share flat, or the footnotes look cluttered with the same
  memories → glimpses keep noise alive; the fallback to try is a glimpse that credits `uses` without moving
  the decay clock, or `W_SHOWN` 0.

### A. drewOn as a full use
- **Look at:** drewOn ids per day and their returns (`returns.source = 'awake'` on a drewOn day, not
  `engaged`), and whether memories named in drewOn start crossing into the core.
- **Why:** Mike, 2026-10-19: trying drewOn as a full use (it was half), so its return is an awake one.
- **Changes a decision if:** drewOn lists grow to the cap of 3 at most boundaries, or name memories the turn
  barely touched → it is being used as a vote; set `W_ENGAGED` back to 0.5.

### B. Links at pointer weight, and pointers used
- **Look at:** the Feedback loop line's "links at or above the quiet-pointer weight (0.40)" and co-use pairs
  sent; the Association line's quiet pointers shown and later expanded. Hand-read 10 pointers shown since
  install against the turn they came on.
- **Why:** two co-uses at 0.25 now clear 0.4, so pointers should begin to show within a day or two.
- **Changes a decision if:** pointers show but mostly beside the point (the 10-18 hand-read was 2 right of
  20 at a lowered threshold) → lower `CO_USE_DEPOSIT` or raise `CO_USE_MIN_SCORE` to 3; or memories hit the
  outgoing bound (a node's links summing to 4.0; the hermetic heavy month put five "hub" memories there with
  72 evictions) → cap co-use deposits per pair per day. Revert: both deposits to 0.

### D. Habituated memories
- **Look at:** the Feedback loop line's "memories habituated now" and "habituated showings got through
  anyway"; then hand-read the habituated ids (the `note:habituation` row in the cache, or rows rated 0 in two
  sessions): are they noise?
- **Why:** a memory rated 0 in two sessions within 7 lived days faces a ×1.5 bar until the ratings age out
  or a later 2 clears it.
- **Changes a decision if:** a habituated memory turns out to be one a session later needed (rated 2–3
  after habituating) more than once → the lift is too strong or two sessions too few; if none ever
  habituates while noise stays near half → the lift is too light. Revert: `HABITUATION_BAR_LIFT` 0.

## Checked 2026-10-22 (see "Checked 2026-10-22" above), was due ~2026-10-22, two lived days after install: the feedback loop, Builder 2 (an experiment — docs/decisions.d/feat-feedback-loop-gate-dream-1019.md)

Trying three things together to see whether the day teaches the system (#523): footnotes skip what this session
wrote (C), the dream replays what the day used (E), and the nightly run's own sessions get no footnotes (F). Revert
by the paths in the fragment.

- **C, the echo skip:** `echoSkipped` per day and per session on `recall.decision` rows, and `adapter.recall`'s
  `echoWindow` (`compaction` / `session` / `unread`; one `unread` per session is normal, since the transcript is
  written only after the first prompt). How many showings a long session lost; whether compacted sessions get their
  early memories back. Footnote ratings over the same days: does the 47% noise share drop? **Changes it if** a
  session misses something it wrote earlier and needed → narrow the window.
- **E, the day replay:** `dream.begun`'s `today`, `todayReward`, `todayDreamed`, `todayPairs`, `freshMarked`; how many
  `today` memories the dream replayed or linked (`dream.changed`); whether used memories get dream returns more
  often. **Changes it if** `today` crowds out new memories (`queue.waiting` rising) → lower `TODAY_FIT` or `TODAY_COUNT`.
- **F, the nightly run:** night children's sessions have no `recall.decision` rows after install, and their
  `recall.credit` rows read `shownFootnotes: 0`.

## Checked 2026-10-22 (see "Checked 2026-10-22" above), was due ~2026-10-22 (stemming + everyday-word weights, 2026-10-19, an experiment — docs/decisions.d/feat-stemming-everyday-words-1019.md)

- **Trying:** the word index stores light stems (bake/bakes/baked/baking are one word), and a cue word's
  rarity is scaled down when the embedder's table says it is everyday English ("any", "what", "you"), to see
  whether first prompts surface what they are about. Both ambient recall and facts mode.
- **Look at:** (1) the re-stem landed: `sqlite3 "file:$HOME/.counterparts/store/cache/cache.sqlite?mode=ro"
  "select value from cache_meta where key='terms'"` says `light-1` after the first worker run. (2) Footnote
  ratings and items shown per turn since install, against the week before (`adapter.recall` rows), especially
  first prompts. (3) A few of Mike's own opening questions: did the memory he meant show?
- **Changes a decision if:** ~~items shown per turn drop~~, or ratings fall, or a name/id he searches for stops
  matching → revert. A stem merging two different words in his real use (known: even/evening, morning/morn,
  sim/sims) → add an exception.
  **2026-10-25 (Mike, 11:26): the "items shown per turn drop" trigger is retired, and stemming is kept.** It
  was met on 10-22 but measured the wrong thing: a replay with stemming OFF shows fewer items, not more
  (0.42 → 0.39 a turn; `~/counterparts-notes/2026-10-25-0327-reread.md`), so the drop was not stemming's.
  The other triggers stand (ratings fall; a searched name or id stops matching → revert; a stem merging two
  real words → an exception). The drop in items shown per Mike-typed turn is not dropped: it is an open item
  in the roadmap's fresh-memory priming talk.
- **Revert:** the discount alone: set `EVERYDAY_NORM_HIGH <= EVERYDAY_NORM_LOW` (recall tunables). Stemming is
  not free to undo: unstemmed lookups miss stemmed rows, so it needs a build that indexes surface words again
  and keeps asking for both forms, or another cache bump whose worker step re-indexes from prose.
  **Not by installing 0.3.26 over the v7 cache:** its memory server refuses every tool and its hooks miss
  stemmed rows. If that happens: delete `~/.counterparts/store/cache/cache.sqlite*`, then run
  `counterparts verify --rebuild --keep-vectors` on that build (deleting alone leaves word recall empty).
  `counterparts rollback` does not cover a cache-only change.

## Checked 2026-10-22 (see "Checked 2026-10-22" above), was due ~2026-10-22 (context priming, 2026-10-19, an experiment — docs/decisions.d/feat-context-priming-1019.md)

Trying a downward direction for recall (#530): what the session used and wrote, and the folder's open threads and
handoffs, give their linked partners and memories near a centred train-of-thought vector a head start; it can lift
a candidate past the bar but never introduce one. Revert: `PRIME_LINK_UNITS` and `PRIME_TRAIN_SHARE` to 0
(centring alone: `PRIME_TRAIN_CENTRE` 0).

- **Look at:** `recall.decision` rows' `primed` summary (sources by kind, `train`, `trainCentre`, `shown`,
  `lifted`, `byLink`, `byTrain`) and each shown row's `primed` part. How many footnotes a day were primed, and how
  many only because of it.
- **Ratings:** primed against unprimed footnotes (`recall.rated` joined on ids): are primed ones rated 2–3 more
  often? The lifted ones especially.
- **Changes it if** tunnel vision: the same primed cluster turn after turn while the prompts changed subject, or the
  same `from` source priming several turns running → lower `PRIME_CEILING` or `PRIME_TRAIN_SHARE` first, then
  `PRIME_SOURCE_DECAY`. On lagged turns the train can still outweigh the lagged cue; watch that too.

## Due ~2026-10-23 (the nightly writers held to the page's room, 2026-10-20, an experiment — docs/decisions.d/feat-page-held-to-room-1020.md)

Trying: the page writer and the reflection are refused the night's first page past the 4,600-byte room ("cut,
don't add a short version"); a second try is kept, and a held page never sent again is kept at the run's end. A
page past the room with a short version shows that in the wake. Revert: `PAGE_HELD_TO_ROOM` and
`PAGE_SHORT_PAST_ROOM` false (`src/core/self/tunables.ts`), and the 2026-10-10 sentence back in place of
`PAGE_ROOM_RULE` (`src/core/self/writer.ts`).

- **Look at, three mornings:** the page's bytes after each night (`self.page.revised` rows: `bytes`, `by`; the
  last one before the morning's first session), and whether it is within 4,600. The holds: `self.page.refused`
  rows with `reason: "past-room"` (`bytes`, `over`, `by`), and whether the same night then has a revised row by
  the same door within the room (cut), past it (kept on the second try), or one whose reason ends "kept at the
  run's end" or "kept at a later boundary" (never sent again; the second is a night with no run end).
- **The wake:** the session-start wake's `elements=` count in its head tag (or `self.briefing` rows'
  `elements`) and the page's rung (`page.rung` on the same row: `whole`, or `short` past the room), against the
  10-20 morning: 4 sections down to 3 with a 4,956-byte page.
- **Changes it if:** the pages come in thin but lose things that mattered (read one beside the 10-20 page), or
  a night's held page was kept at the run's end most nights (the resend isn't happening: look at the words the
  writer is sent back with), or the hold keeps firing every night by a few bytes (the room may be too tight for
  this page).

## Due ~2026-10-29 (beliefs shown, and priming changed again — wave 2 lane E, 2026-10-22, experiments)

**Re-dated 2026-10-29 (the beliefs slot only).** Read the slot when 3+ beliefs about other people pass the 0.3 floor,
not on a date. Why the read so far is thin: beliefs about me or us are page-only by design (the self lives on the page,
per the wave-2 design), so the slot has only ever shown one belief (`sch_305a1aabc8fa`, 62 showings to 10-29). Page-only
stays as it is.

**What we're trying.** Beliefs (lane C) reach a session for the first time, and priming gains a source.

- **The beliefs slot** (`recall.BELIEFS_IN_RECALL`, on): a turn that names a subject (a card, or a topic by its
  word) shows its strongest beliefs above 0.3, at most 3, in their own block after the footnotes, each with a
  strength word, its support count and its id, once a session. Footnotes stay belief-free. A rating of a belief
  line is a use of it (once a lived day), never support, and nothing for a belief about me or us.
- **Tags prime — PRIMING CHANGED AGAIN** (`recall.TAGS_PRIME`, on): a source's tags are a partner source beside
  its links, at 0.1 a shared tag and 0.05 through a concept edge. This lands after the 10-22 read of #530's
  context priming, so the re-read on this date sees both; read tag-primed footnotes apart (`primed.by: "tag"`).
- **The wake's project line** (`self.WAKE_PROJECT_LINE`, on, an experiment that has to earn its room): in a
  project's folder, its strongest beliefs (at most 3, 480 bytes), spliced last, the first thing a full wake drops.
- **Per-footnote priming flags** (the 10-22 read's ask): each shown row's `primed` now carries `by` (link, tag or
  train), `top` (the source id that gave most) and `tag`, beside `lifted`.

**What to look at.** On `recall.decision` rows: `beliefs` (null off; `shown` non-empty = the slot fired; `bytes`
per turn) — fire rate per turn and per session. On `recall.rated` rows: ratings with `lane: "beliefs"` against the
footnote baseline (10-19: 47% noise, 18% useful), and `notCredited["belief-about-me"]`. Priming: `primed.byTag` on
the decision rows, and footnote ratings joined per row on `primed.lifted` / `primed.by` / `primed.top` (tunnel
vision: the longest run of one `top` across consecutive turns of a session). The project line: ring events
`counterpart.project.shown` / `.noroom` (bytes), and whether its ids are opened or rated later; and (review of
#588) how often the line takes the head tag's room — `tagged` false in project folders, 216 of 430 ceilings in the
reviewer's scan — and whether `adapter.injection.overbudget` rows follow (the host's ~60-byte tag sits outside the
ceiling; self NOTES). And the design's
new eval: how often a session repeats something already corrected or re-raises something settled — the slot
should not raise it. Read it with `counterparts mechanisms --dir ~/.counterparts/store` (the line "Settled things
drawn on again: N of M pairs this week (changed a of b, corrected c of d — …); came up again R; shown only S", the
"beside it" line and the "by build" split by kind) or
`counterparts mechanisms --dir ~/.counterparts/store --json | jq '.settled | {pairs, repeats, reraised, viaWinner, shownOnly, byHow, byBuild}'`
(counts by kind, by way in, per build, example ids). Compare the pre-0.3.32 bucket (`pre-stamp`, or 0.3.31) with
0.3.32's, each beside its turns and lived days. Baseline, the 10-22 snapshot copy (window 10-16..10-22, all
pre-stamp, 1,254 recall turns on 8 lived days): drawn on again 2 of 231 (changed 2 of 210 — both rated 3 by a
session, one also named in `drewOn` and refused, 1 without its winner in the same row; corrected 0 of 21), came up
again 0, the winner in a newer pair 0, shown only 14. The definition, and where it departs from the brief:
`docs/decisions.d/feat-repeat-reraise-eval-1022.md`.

**What would change it.** Belief lines rated as noise as often as footnotes or more → raise the floor or the
strength a belief needs (`BELIEFS_SLOT_FLOOR`), or show fewer (`BELIEFS_SLOT_MAX`). Tag-primed footnotes rated no
better than unprimed → lower `TAGS_PRIME_WEIGHT` or turn `TAGS_PRIME` off. The project line dropped for room most
wakes, or its ids never drawn on → turn it off.

**Revert.** Each switch false: `recall.BELIEFS_IN_RECALL`, `recall.TAGS_PRIME`, `self.WAKE_PROJECT_LINE` (each off
is the build without it, byte for byte); or revert the PR. Compare first with `harness compare --set …=false`.

## Due ~2026-10-29 (card kinds back to the night; twin cards merged once — wave 2 follow-ups, 2026-10-22)

**What changed.** A card's birth kind no longer counts as its kind of subject. Only the identity core is a person
without a judgement. Once per store, the night's tags phase gives the rows the old rule wrote back to the kinds
ask (`schemas.kinds.repaired` holds each id and what it was). On the 10-22 corpus copy that was 10 cards:
Counterparts (place), and Anthropic, Claude, Katie, Montaigne, Clark, Jason, Ellis and the two Allex cards (person).
The same-name twin cards are merged once per store by the births phase (`schemas.TWINS_MERGE`, on):
the younger card of each pair is archived `card-twin` under the elder (`schemas.twin.<id>`, the run in
`schemas.twins.merged`). On the copy that was all 50 pairs, none skipped; live cards 161 → 111; the keepers gained 287
links on 208 live memories (23 cards) that named them while the twins lived (`linked` and `linkedMemories` on the record; doctor's v14 line says both).

**What to look at, on the 10-29 snapshot (a copy).** The kind distribution of live entity cards:
`SELECT coalesce(subject_kind,'NULL'), COUNT(*) FROM memories WHERE type='schema' AND json_extract(meta,'$.role')='entity' AND archived=0 AND body != '' GROUP BY 1`,
and who set each kind (`meta` keys `schemas.subjectKind.%`, `by`). Did the ask call Counterparts a project and
Anthropic not a person? Twin pairs still live:
`SELECT lower(json_extract(meta,'$.name')) n, COUNT(*) c FROM memories WHERE type='schema' AND json_extract(meta,'$.role')='entity' AND archived=0 AND body != '' AND coalesce(json_extract(meta,'$.name'),'') != '' GROUP BY n HAVING c > 1`
(50 on the 10-22 copy, 0 expected after the first night; any above 0 is a pair the pass skipped,
counted in `schemas.twins.merged`'s `skipped`, or a new race).

**What would change it.** The ask sorting people wrongly, or too slowly (10 a night) → raise `TAGS_KINDS_PER_NIGHT`,
or bring back the person rule for cards the ask has not reached. A twin the owner wants back →
`counterparts dream --undo-twins [card]`. **Revert.** `schemas.TWINS_MERGE=false` before the pass runs (it runs
once; after it, the undo door); revert the commits for the rest. The repaired kinds stay NULL until the ask
sorts them (the record lists what each was).

**Read 2026-10-29 and 2026-11-05: keep. Closed.** 0 twin pairs live. Cards with no kind went from 144 of 207 to 68 of 372
once the night's ask covered 30 (`TAGS_KINDS_PER_NIGHT`, K1).

## Due ~3 nights after release (the night's fence, 2026-10-30 — docs/decisions.d/fix-day-summary-held-1030.md) — checked 2026-11-03, above; re-read with NC1's trigger

- **What we're trying:** a folder that doesn't export is closed to the whole night (`dream/slices.ts`).
- **Look at:** `self.page.writer.ran` rows' `omitted` (0 unless a closed folder had that day); `mcp.recall` rows with
  reason `closed-to-the-night`; `dream.begun` queue counts beside the nights before; each night's run time (the walk
  is about 150 ms a call on the owner's store, once per dream, reflect and night recall call).
- **What would change it:** a `folder-setting` row or `night-held` red that wasn't a broken file, or a night that ran
  on a broken one: the hold is meant to be all of it (no page, dream or reflection). Night calls slow
  enough to matter: hold the set for the call's run instead of walking each time. A closed folder's words on the page
  or in a new merge: find the door the door test missed.
- **Revert:** `fenceNight` returning the empty set turns the fence off; `nightHeld` and `settingBroken` returning
  nothing turn the hold off.

## Due ~1 week after release (the day-summary gate, 2026-10-30 — docs/decisions.d/fix-day-summary-held-1030.md) — checked 2026-11-07 ("Checked 2026-11-07" above)

- **What we're trying:** the Yesterday gate (`Counterpart#daySummaryShown`) stops counting a row written that day about
  another day, or born after the summary was told: day's end is handed neither, and since the night's fence its recall
  can't reach a closed folder either. Every summary held back leaves one
  `handoff.daysummary.held` row per date and cause (kinds only).
- **Why:** the 10-29 summary reached no wake. Three write-ups of 10-26, from a folder set off that day, were filed on the
  morning of 10-29 and read as that day's.
- **Look at, ~1 week after release:** `SELECT json_extract(payload,'$.about'), json_extract(payload,'$.what'),
  json_extract(payload,'$.why') FROM events WHERE name='handoff.daysummary.held' ORDER BY seq;` beside the written
  summaries (`self.page.writer.ran` rows with a summary). Does each morning's wake lead with it?
- **What would change it:** `no-folder` rows on a current build: find what writes without a folder before loosening
  anything. `folder-closed` often, on days an off folder really wrote: then filter day's end's input instead of holding
  the prose. A summary that shows a closed folder's words: revert.
- **Revert:** put the `inDay` clause, the scope-count clause and no time bound back in `daySummaryShown`; the row can stay.

**Seen 2026-11-18 (in passing, with the D1/D2 read).** The gate has now held: 3 `handoff.daysummary.held` rows, all
`what: memory`, `why: night-origins` (a summary citing a night-made memory whose folders can't be told), on 0.3.54,
days 52, 54 and 58. A cause the 11-07 read never saw; the gate behaves as designed. Re-read if it holds more than ~1
night in 3.

## Due ~2026-10-29 (the dream's fresh intake, 2026-10-23, Mike's go 10-22, an experiment — docs/decisions.d/feat-dream-intake-1023.md) — read 10-29 (`~/counterparts-notes/2026-10-29-read.md` item 5) and checked 2026-11-02, above

**What changed.** The dream's fresh list may cost 16,000 characters (`dream.FRESH_LIST_CHARS`, was 12,000; Mike okayed 24k, see the decision) and each
new memory carries 4 nearest older neighbours (`dream.NEIGHBOURS`, was 6). The composition compare on the 10-22
snapshot read 44 → 64 fresh a night, nothing left out, whole texts 20 → 11, about +1.3k tokens.

**What to look at (read-only).** The nights' intake from `dream.begun` events, split by build (0.3.33 on):
`SELECT json_extract(payload,'$.build') b, date(at/1000,'unixepoch') d, json_extract(payload,'$.fresh') fresh, json_extract(payload,'$.queue') queue, json_extract(payload,'$.waiting') waiting, json_extract(payload,'$.agedOut') aged, json_extract(payload,'$.whole') whole, json_extract(payload,'$.parts') parts FROM events WHERE name='dream.begun' ORDER BY seq DESC LIMIT 12`
— `fresh` (expect ~60, not ~44), `waiting`, `agedOut`, and `whole` (near 11, not 20). The last night on
0.3.32 (10-23) read fresh 42, queue 671, waiting 629, agedOut 119, whole 19, 4 parts. Read one or two dream journal entries from before and after: did a
dream with less whole text get thinner (fewer links made, shorter gists, fewer contradictions raised)?

**What would change it.** Dreams noticeably thinner → NEIGHBOURS back to 6 (at 6 the fresh room binds before the list: ~51 fresh).
Fresh still ~44 → a setting didn't take (check `build.<version>.settings` and the values in the shipped
tunables). The queue still grows either way; draining it needs `FRESH_SHARE` or `NIGHT_CHARS`, which costs
tokens and is Mike's call. **Revert.** Both values back in `src/core/dream/tunables.ts`.

## The wake's room (WK1)

**Trying (0.3.42, 10-30; split any read by `build`):** "Might be relevant" off the wake; no bare ids; the
handoffs, "Last here" and "Last said here" as one block, the newest handoff leading at up to 5 lines with a newer chapter
under it by title, and the next 2 live handoffs a line each; the 2 oldest overdue listed by title and age. Why: the bare-id complaint
came back in four wake reads, and the "here" threads disagreed in two.

**Look (~11-06):** the next ~/random wake read, by a session that says how it read. A week of `self.briefing`:
`trimmedTotal` per render and `trimmedLanes`. Most of the drop in trimmed counts is hints no longer being candidates, so
read `trimmedLanes.threads` beside it. `self.work.overflow` and `adapter.wake.injected` bytes per folder: the wider block
takes its room from "Work here" first, and from bytes over 8,700. `handoff.lasthere.noroom` per day, against 13 in the
week before.

**Open-threads read:** overdue going to titled items is the one overlap, and they step back before they cost "Still open"
an item. Split by the build that carries this.

**What would change it:** a wake read that still finds the block long, or "Work here" gone on most folder-days: cut the
other handoffs' lines first (`HANDOFF_OTHERS_SHOWN`), then the lead (`HANDOFF_LEAD_LINES`). Sessions recalling less now that no bare ids are offered
is expected, not a fault: `recall.credit`'s expansions would show it.

**Revert:** `HINTS_IN_WAKE` true for the lane; the rest by reverting the PR. The ids in count lines are not behind a switch.

**Checked 2026-11-18 (two weeks past due, numbers only; no ~/random wake read).** `self.briefing` by span:
`trimmedTotal` per render 11.3 on days 33–39 → 4.9 on days 40–48 → 5.0 on days 49–58; `trimmedLanes.threads` 3.6 →
4.6 → 4.8, so the drop is hints no longer being candidates (hints 0.08 → 0), as expected. `handoff.lasthere.noroom`:
43 rows on days 19–41, none since; `self.work.overflow` none since day 41. The stands block is 420–1,300 B a wake. The
wider block found room, nothing overflows, no bare-id complaint since. **Keep.** WK3's feedback stands in for the
~/random wake read.

**2026-12-23: replaced** by the current briefing (WK3, its own open row).

## A closed folder's plain reminder

**What we're trying:** a plain reminder that is a closed folder's work isn't said and isn't spent; marked about the owner, or with no folder, it is said whatever the folder. Coming up holds whatever the mark, so the two differ on purpose.

**What to look at:** doctor's Fired line saying `held back`, and the owner's word on any date he expected. Past its grace (7 days) a held one is gone with no line, which is the case to read for: a folder off for weeks with a real date in it, marked work or unmarked.

**What would change it:** a real date lost that way (mark it, or tell at the off switch what's waiting), or a personal line from an off folder that shouldn't have been said (drop the `isWorkMemory` line in `dream/slices.ts#reminderHeldBack`, and it matches Coming up).

**How to revert:** `Lifecycle#plainFor` stops asking `plainHeldBack`.

**Checked 2026-11-18 (two weeks on: not exercised).** Mike's `scopes.json` has 6 folders not on (5 off, 1 observer),
and the live store holds no memory from any of them, dated or not, so no plain reminder could be held back and no real
date could have gone unsaid. The held-back count lives only in doctor, not run on the live store. **Keep.** Re-read the
first time a folder with dated work goes off.

## The wake's shape (WK2)

**What we're trying:** the wake designed top-down, one question per section, no item twice, a whole title or a door where something doesn't fit. Built behind `self.WAKE_SHAPE`, off; one store on first (`counterparts wake-shape on`).

**The clock started when it was turned on, not at merge: on for Mike's store from 11-01.** ROADMAP holds the read, with the dated reminder at 11-04 (settles when the reading's written up), and no default changes before it.

**What to look at, a few days after:** real wakes in the folders that use them most, read for the draft's test: without a tool call, what's live, what's owed, what changed since this note? And `adapter.wake.injected` rows by `sec_*`: bytes per section against the table in the PR; `pageRung` whole every day; any `counterpart.wake.shape.declined` or `.failed` in the process log; how often `Nothing here since.` prints (0 of 30 in the prototype's sweep; a line that never prints can go). Then: is the door used? `mcp.recall.comingup` and `mcp.recall.handoffshere` by day.

**What would change it:** a wake that fails the test, or a claim read as live that the lead has since settled. Unused room stays unused for now (ROADMAP, 10-30): 500-1,250 B on the 10-30 corpus; read the number, and `SPARE` in the composer is the one list to extend if it should go somewhere. Elsewhere's door is `recall "elsewhere"` since 10-30, which lists what the section counts: read whether a session that follows it finds the folder it wanted, and whether a folder named with no title (a quiet one) is any use.

**How to revert:** `counterparts wake-shape off` for the store; the switch's default is off until ROADMAP changes it.

**Checked 2026-11-18 (17 lived days on, numbers only; the wake read is Mike's call).** `adapter.wake.injected` days
40–58: every delivered wake is the shaped one (`sec_*` on every row), `pageRung` whole on all, none over the 9,000
budget (max 8,994). Section means steady across builds: page ~4,790 B, stands 420–1,300, threads 250–1,030 (rising
after WK3). The process logs (11-11..11-18) have no `counterpart.wake.shape.declined` or `.failed` line. In the
transcripts since 11-03, "Nothing here since." printed in 17 of 118 wakes, so it earns its line. The door: 21 handle
recalls on days 40–58 (`handleResolved`, ~1 a day; which handle isn't recorded). No ROADMAP write-up of the draft's
test was found; WK3's feedback on five mornings is the nearest read, and it changed the shape. **Keep the shape on
Mike's store.** On by default is ROADMAP's and Mike's call, once a wake read against the test is written up.

**Read 2026-11-28 (days 59–68, 157 shaped wakes, 9 of them on 0.4.0), read-only; plus a hand read of 69 transcript
wakes in 10 folders.** Every wake shaped, `pageRung` whole on all, none over the 9,000 budget (max 8,992); mean bytes
by build 8,544 on 0.3.52 (5 wakes), 8,870 on 0.3.53 (8), 8,746 on 0.3.54 (135), 8,855 on 0.4.0 (9). On 0.4.0 the
Coming up section grew about 340 B and threads shrank about 185 B. 0 `counterpart.wake.shape.declined` or `.failed`
lines in the 11-21 to 11-28 process logs (10,496 lines). `Nothing here since.` printed in 3 of 69 wakes. Door use is
low: 163 `mcp.recall` calls on days 58–68, 2 of them resolved a handle. The draft's test (what is live, what is owed,
what changed, without a tool call) mostly passes on the hand read; the misses are a stale lone handoff leading one
folder's wakes and host text in "Last said", both under WK3. **Keep the shape on the owner's store. Question for the
owner / ROADMAP: a default change for new stores is now readable as supported (no failures, nothing over budget, the
page always whole), but only this one store's shape was ever read: a near-empty new store's wake is not.** Full read:
the owner's private notes, `2026-11-28-check-after-reads.md`.

**2026-12-23: replaced** by the current briefing (WK3, its own open row).

## A failed mint

`remember` and `session_end` wrote the claim, then the memory, so a mint that threw lost the note and marked its words as written up. The claim now comes after the mint (`src/core/remember/NOTES.md`, "A failed mint"; docs/IMPROVEMENTS.md). Before the fix, on the owner's logs (10-25 to 11-01): no lock or full-disk lines in 29,622; `session_end` 1,791 entries, 1,787 stored. `remember` wasn't visible at all.

**Check, ~2 weeks after release:** count `counterpart.deposit.mint.failed` in `sessions/log/` by `landed` and `source`, and `mcp.refused` with `reason: threw` for `remember`. `counterparts doctor` counts them among its failures. For any that happened: did a retry land (a memory with the note's session within minutes), and did twins appear (same body, two ids, before a sleep pass folded them)?

**What would change it:** a steady rate of `landed: false` means writers are holding the lock past 5 seconds, which is its own fix. Twins that sleep doesn't fold mean the kill window isn't as small as it reads. A `notLanded` on a nightly write-up with nothing saved after it means that last-part case needs a resend.

**How to revert:** `counterpart-deposit.ts#deposit` back to `submitProposal` before the mint. That restores the loss.

**Checked 2026-11-18 (two and a half weeks on, partial: not exercised).** The session log keeps 8 days: in
`sessions/log/` for 11-11 to 11-18 (19,731 lines), 0 `counterpart.deposit.mint.failed` lines and no `mcp.refused`
with `threw`; the 20 refusals there are argument refusals (mode-required 8, text-required 5, past-room 2,
session-not-live 2, already-written-up 2, write-up-runner 1). The store has no mint event, and 11-01 to 11-10 have
rolled off the log. No failed mint, so no retry or twin to look at. **Keep**; re-read at the first `mint.failed`.

## Each item shows where it can be acted on (SO1 step 3)

SO1 step 3 (2026-11-07, decided with Mike; a fix, no switch): `core/counterpart-wake-shape.ts` (Coming up),
`Counterpart#plainAway` (the lines above the wake and the terminal line, at a start and at a prompt),
`self/work.ts#threadPlace` (world stays home). Why: the door read of 11-07 found plain reminders due today crossing
folders whole, 16/34/33/3/16 mine-class items a day across 11-02..11-06, and one about-world thread in every folder.

**Check, ~3 lived days after install:** for each of those days, the distinct item × folder pairs shown outside their
folder, from the host transcripts' wake text (`~/.claude/projects/*/*.jsonl`, the `Due today ·` and `Still open:` lines
with their ids) joined to each id's `origin_scope` and `about` on a snapshot copy. Count by class as the 11-07 door read
did (mine / Mike's / world's / personal). Expect ~0 outside personal. Also: every work plain reminder due on a day its
own folder had a session was shown whole there (`adapter.plain.told` and the `prospective.plain` latch's session in that
folder). Crossings: `prospective.plain.crossed` rows per day (each a work reminder that went unsaid because its
folder had no session, told once elsewhere with its folder named), and whether each was a real deadline Mike wanted
to hear about. Doctor: "due while its folder had no session" is info; "due where a session could say it, and not
said" (amber) should only follow a crossing that didn't happen. And in claude.ai chats: only personal plain
reminders told. Cost: `bun tools/bench/plain-cross.ts` on a snapshot copy; a prompt runs no crossing read.

**What would change it:** a personal item Mike wanted that stayed home (mark it owner), or a work reminder he needed in
a folder it wasn't written in (join the folders as one project, or widen the rule). Crossings that are noise (stale
items from a folder he's done with) would argue for a shorter lookback than 30 days, or a done-sweep of that folder;
a deadline that still went unsaid would argue for crossing sooner than 2 lived days.

**How to revert:** in `counterpart-wake-shape.ts` set `saysHere` back to `c.mine || c.plain`, drop the `plainAway` and
`plainCrossing` calls in `lifecycle.ts#plainFor`, and drop the `about === "world"` clause in `threadPlace`.

**Checked 2026-11-18 (8 lived days on, partial: ids on the wake's `Due today` and `Still open` header lines only).**
Host transcripts 11-10..11-18, distinct item × folder pairs joined to each id's `origin_scope` and `about`: work items
shown outside their folder 0; personal (me/us/owner) shown away 5 on 11-10, 11 on 11-17, 1 on 11-18, all allowed;
the rest at home (37). `prospective.plain.crossed`: 1 row ever (day 57), a work reminder told once elsewhere after its
folder had no session; whether Mike wanted that one is his to say. Claude.ai chats and doctor's amber line weren't
read. **Keep.**

**Read 2026-12-23: keep** (reminders: the counts are on the SO1 step 2 row). **Look again 12-26** for the one reminder not yet said.

## Due ~1 week after only what someone owes is overdue (OW1)

(2026-11-18, from random-80's wake feedback; review of #848.) **What we tried.** A dated fact nobody owes ("a policy
takes effect Nov 12") read "6 days overdue" for its 7 grace days. About half of the past-dated memories with no status
are real follow-ups written without one, so nothing is hidden: the rule (`prospective/index.ts#owedOf`) only changes
the word and the order. **What to look at:** a week of wakes on Mike's store. Count Coming up's "Was" lines against its
"overdue" lines, and read each "Was" title: was it a follow-up someone needed to act on? **What would change it:**
real follow-ups reading "Was" and getting missed. The fix there is at write time (a status or plain remind), not a
wider rule. **Revert:** make `owedOf` return true. **Since WK1 (2026-12-03, #921):** a "Was" line ranks after the
later dates, one at most (`SHAPE.PASSED_SHOWN`), the rest counted "N passed", because a recorded result led Coming up
from the overdue slots. When reading the week, check that the one "Was" line shown is the right one (the newest).

**Checked 2026-12-07 (lived day 77, on 0.4.7 since day 75): holds, with one write-time miss.** Source: the owner's
private notes, `2026-12-07-check-after-reads-A.md` §3. The store keeps no wake text, so wakes came from Claude Code
transcripts: 264 wakes, 11-26 to 12-07, thin before 11-30 (1, 5 and 4 on 11-26, 11-28 and 11-29); for days 70–77,
about 250 of the 390 logged `adapter.wake.injected` rows; headless runs and other hosts aren't in transcripts. 123
"Was" lines covering 4 distinct items; 169 overdue lines covering 14 distinct items. All four "Was" items have no
status, no `unresolved`, a quiet reminder and no `settlesWhen`; three are plainly facts. The fourth, a soft intention
for a day written with no status, is borderline: whether it happened, or was wanted, can't be told from the store.
That is the no-status trade-off above. Since WK1, at most one "Was" line a wake from 12-05 (2 in 53 wakes), after the
later dates with "1 passed" in the tail; whether the newest was the one shown can't be said (a same-day tie). **Facts
still called overdue:** one memory titled as done but saved with status `planned` (a date range, no `unresolved`)
read overdue on 41 lines (1 to 7 days); `owedOf` counts it owed, so the engine follows the rule and the status was
wrong at write time. A second `planned` memory that reads like a fact had 35 lines; the others look like real owed
items. Two overdue items are now closed, and every overdue line for them came before the close. Not read: the
`recall` handles (whether the wake, `coming up` and `still open` agree). The reader's reading: holds; 0 of 4 "Was"
items is clearly a missed follow-up, 1 is borderline. The miss runs the other way: a "Done: ..." memory saved as
planned read overdue, which this section says is fixed at write time.

## Time windows (TW1)

2026-12-02, lightly held (#904; `src/core/recall/time-ask.ts`, `src/adapters/mcp/facts.ts#beforeWindow`, `capFold`).
Bench (OmniMemEval HaluMem Medium, same OM-5 stores, bench 0fd0483e): 78.02% to 81.66% (290 fixed / 164 broke,
p about 4e-9). "After" questions gained most (+108). "As of" netted -22: boundary and basic-fact questions got the
person's longer history and the answer drifted or over-reached. Dynamic update gained (+13).

Check on 2026-12-10, on Mike's live use (session logs read-only, or a COPY of the store with `--dir`; never the live
store):

- **How often does the before-block show?** Count facts answers with a time window, and those with the "outside the
  window, from before it" block.
- **Did it help or crowd?** For each block, read whether its items bore on the question, or were noise beside an
  answer the window already gave.
- **"As of" / "until" / "by":** did the answer give the version that held then, with a later change noted? Any answer
  that took an old value as current is a harm.

Keep if blocks mostly bear on the question and no harm shows. Candidate follow-up (unmeasured): inside an open-start
window, rank memories nearer its end higher (the bench's "as of" breaks). **Revert:** set `FACTS_FROM_BEFORE_SIZE`
to 0 and drop the "as of" bound in `time-ask.ts`.

Also changed after this row opened (OM27-A, #1004, 2026-12-15; `src/core/recall/NOTES.md`, "OM27-A"): a stated past
window with no match inside and none before it now shows its best 3 from AFTER it (`time: "after"` on the `mcp.recall`
row); a block whose label says "from after it instead" is that, not TW1's. Count them apart.

**Checked 2026-12-10 (lived day 80, on 0.4.7): keep the before-block, lightly; "as of" not yet seen.** 88 live facts
calls since 0.4.4: 24 with a window, 12 of them with the before-block. Of the 12, 1 was decisive, 5 had one item that
helped beside an answer from the window, and 6 were noise (2 of those from a misread date). The block never displaced a
result, and no answer took one of its items as inside the window. No live "as of", "until" or "by" question
(looked again 12-15: 0 in 60 facts calls on 0.4.8). Re-read at the first one, or test it on a copy.

## A pause holds in capture (PC1)

2026-12-07, lightly held (`src/adapters/lifecycle.ts#gatePrompts`, `#notePrompt`, `claude-code/transcript.ts#promptStartKey`).
A turn is kept only if an on-marker written at its prompt vouches for it. The marker matches by `promptKey` of the
words, and the hook's `prompt` against the host's entry was matched only on fixtures, never measured live. A
systematic mismatch would quietly drop ordinary on turns.

Check on the first live day after release, on a COPY of the store (`--dir`) and the process logs:

- **`refusedPrompts` on `adapter.boundary` rows** in folders that were on the whole day: a count of DISTINCT refused
  prompts (each counted once, at the boundary holding it). `!` shell lines are refused on purpose and count here, so
  read them apart (their entries open with `<bash-input>`). A compaction should add nothing (a bare `/compact` echo
  opens no stretch). Anything else steady is a key mismatch: find the entry shape (shapes only, never text) and fix
  `promptKey` or `promptStartKey`.
- **Queued prompts** (`promptSource: "queued"`): were they kept when typed on? If not, UserPromptSubmit does not fire
  for them, and they need another rule.
- **Revert:** make `gatePrompts` return `none` (old rule). The markers are harmless left in place.

**Read 2026-12-15 and 2026-12-22 (0.4.8 on): the pause holds; one fault found the other way.** 3,581 turn-ends, 11
refused prompts on 10 of them. 6 came half-hourly in one session, most likely the same words sent again with no reply
between, which lost the second turn (#1093). 2 were `!` lines, by design, and 1 was probably typed before
the update. 2 are unexplained. `refusedLate` was 0 on 12-15. The pause note wasn't checked.

## Host-started turns need their own marker; the pause note (PC2)

2026-12-07, lightly held (`claude-code/transcript.ts#hostStartKey`, `lifecycle.ts#matchMarks`,
`#notePausedStretch`). A turn Claude Code starts on its own (a hand-back, another session's message, a task
notification, a cron fire) is kept only if its own on-marker vouches for it. Measured on 2.1.339 only. Not measured:
`auto-continuation` (has an origin kind, so a start), and `turnOrigin` `host_synthetic`, `sdk` and `system` (no
origin kind or wakeup: they ride, as before PC2).

Check on the first live days after release, on a COPY of the store (`--dir`) and the process logs:

- **`refusedPrompts` on `adapter.boundary` rows of sessions with no pause.** These used to be `!` lines only. If
  sessions that use agents, background tasks or `/loop` now show steady counts, a host start's key does not match its
  hook (peers are keyed by their `<…-message>` element) or a kind fires no hook. Find the entry's shape (shapes only):
  `promptSource`, `turnOrigin`, `origin.kind`.
- **`refusedLate` on the same rows**: prompts refused only because they were sent more than 5 s after a marker with
  their words (`PROMPT_MARK_WINDOW_MS`). Anything here outside a pause means the window is short for some host or
  entry kind.
- **The pause note:** after a real pause and resume, the next Stop ask carries "Memory was paused for part of this
  session (…)" once, and no ask without a pause does.
- **Revert, each lever alone:** drop the `hostStartKey` call in `promptStartKey` (host starts ride again); set
  `PROMPT_MARK_WINDOW_MS` to `Infinity` (no window); in `matchMarks`, `break` instead of passing over a prompt with
  other words and a send time (PC1's first-prompt binding; a host start can then take a queued prompt's marker).

## The same words again keep their turn (2026-12-22)

Lightly held (`src/adapters/lifecycle.ts#notePrompt`; NOTES 2026-12-22 in `claude-code/`). The same words sent
twice with no reply between now keep the second turn, unless they came within 5 s of each other.

Check about two weeks after the release carrying it, on a COPY of the store (dated reminder set at merge):

- **`refusedPrompts` on `adapter.boundary` rows of sessions with no pause**, leaving out `!` lines. Before: 11 refused
  prompts on 10 of 3,581 turn-ends since 0.4.8, six of them half-hourly in one session. Expect that pattern gone.
- **A hook running more than 5 s behind its prompt** loses that turn, and shows in the same `refusedPrompts` count,
  not in `refusedLate`.
- **`refusedLate`** now also counts a Codex prompt stamped more than 2 minutes after its marker
  (`PROMPT_MARK_STAMP_MS`).
- **Queued prompts around a pause:** only the latest pause is remembered. If short pauses close together turn out
  common, keep more than one.
- **Prompts absorbed into a running turn** (`lifecycle.ts#pausedRides`) are held to a pause by their line's stamp. It is
  the time of typing on 2.1.355; look again if a newer Claude Code stamps the line later. Revert: return an empty map.
- **What would change it:** ordinary prompts newly refused. Raise the one bound that refused them.
- **Revert:** always set `from = last` there, `PROMPT_MARK_STAMP_MS` to `Infinity`, and stop writing `pause` on the marker.

**Read 2026-12-23** (the guard before this fix): 28 turns refused 12-21 to 12-23, all a scheduled check-in repeating the same words, none typed by a person. The fix is in 0.4.11. **Look again ~2027-01-06.**

## `!` shell lines are no longer captured (PC1)

2026-12-07, lightly held (`src/adapters/claude-code/transcript.ts#promptStartKey`, the `<bash-input>` arm). A `!`
line, its output and any reply riding with it are refused, paused or not: the prompt hook never fires for one, so a
paused `!` line used to be captured with the on turn before it.

Check about a week after release, on a COPY of the store and the transcripts (`--dir`; never the live store): did
the memory lose anything worth having? Count sessions with `!` lines, and the share of them where the `!` output was
the only place a fact appeared, with nothing said about it in a later turn. Hand-read a few of those (shapes and the
facts, never secrets). Keep if almost nothing is lost. **Revert:** drop the `<bash-input>` arm (output then rides the
turn before it, as it did).

**Checked 2026-12-16 (lived days 80–86 on 0.4.8; 0.4.9 had a few hours): keep. Closed.** 2 `!` lines in 2 sessions
since the release (53 in 24 sessions since 11-01, falling; mostly `cd`, `gh` and login lines). The output was the only
place a fact appeared in 0 of 2: the backup run's facts came back in the next typed turn's reply and in the weekly
reminder's body, and the other `!` line failed with empty output. Refusing `!` lines everywhere costs nothing seen, and
keeps secret-setting shell lines out of memory. Source: `~/counterparts-notes/2026-12-17-checks/reads-1217.md` §1.

## An answer is shown the open ask it answers (AS1)

2026-12-09, lightly held (`reconsolidation.ts#writeNeighbours`, `#openAskOf`, `#writeAnswers`, `OPEN_ASK_NOTE`,
`OPEN_ASK_DATED_NOTE`). On 12-09 an answer saved without `updates` was shown three closer neighbours, not the 12-07
memory that ended "Ask how Miles's first ski day went."; the ask stayed live and a sibling session asked again.

- **An answer:** the write is `status: done` (until the POLISH 12-17 PR, also `saidBy: owner`, `answersReminder`'s
  gate) and is not itself an ask. Only `remember` shows the line since that PR; `session_end` entries list their
  neighbours without it.
- **Open ask:** an "Ask …" sentence that is not a standing rule ("… before …", "whenever", "always", "… first."),
  `meta.unresolved`, or `status` asked/planned; not protected or core; not closed (`status` done,
  `unresolved: false`, a non-null `threadClosedBy`, `reminderSpentBy` or `reminderMovedTo`: a reopen sets them null)
  and not settled over.
- **Same subject:** the neighbour list's own bars (word overlap 0.4 or meaning 0.7). A row matched by its "Ask …"
  sentence also needs that sentence alone to clear the 0.4 word bar.
- **Shown:** one flagged neighbour at most, moved to the front; the rest keep master's order. The close it names is
  a settle alone; for a dated ask, `updates` + `status: done` + a short sentence (as `ANSWERS_HINT`), so a repeating
  one closes for this time only.

On the review's 16-memory, 16-write probe the fix round flags 2 right, 0 wrong (the first build: 3 right, 9 wrong,
on progress notes and standing rules). Nothing is counted at write time: the read is from rows.

Check about a week after the release carrying it, on a COPY of the store (`--dir`; never the live store):

- **The share of answers that close their ask**, the 14 lived days before the release against the days after: of the
  memories carrying an open ask by `openAskOf`'s rule that a later memory on the same subject answered, how many were
  closed by it (`updates` naming the ask, or a settle with the ask as `over`) rather than left live. Hand-read the
  answered-but-live ones after the release: was the ask listed with `openAsk`, and what did the writer do with it?
- **Wrong flags:** in a sample of write results with an `openAsk` neighbour, how many were not answers to it (a
  plan's progress, a side note, a standing rule). More than about 1 in 5 means a gate reads too wide.
- **Revert:** in `writeNeighbours`, set `answering` to `false` (the list is as before: no reorder, no line).

**Checked 2026-12-16 (lived days 80–86 on 0.4.8; 0.4.9 a few hours, AS1 unchanged): tune.** 123 distinct flags on 85
asks (82 from `session_end` outcomes, 41 from `remember`). Hand-labelled: 17 right (14%), 35 same thread but not an
answer, 71 unrelated: 86% are not answers, far past the 1-in-5 bar. Owner-said writes without `done`: 2 right of 35.
One live ask is often re-flagged on several unrelated writes (4–5 times for four asks). Right flags: 8 closed by the
write (3 because of the flag, all from `remember`), 9 left live, 8 of them from `session_end`, where no one acts on the
note. No wrong close came from a flag. The before/after share isn't measurable from rows: the note teaches the
"answered" wording. For context, open-ask rows closed within 5 days: 58.6% (days 66–79) vs 51.8% (days 80–81). Source:
`~/counterparts-notes/2026-12-17-checks/reads-1217.md` §2.

**Narrowed in the POLISH 12-17 PR, options (a) + (c):** (a) only a `status: done` write counts as an answer (the
`saidBy: owner` arm is gone); (c) `session_end` entries carry no `openAsk` line and no reorder (that call's own ask
already lists what is still open, with ids). `remember`'s line stays. **Re-read ~7 lived days after the release
carrying it** (same two reads; dated reminder set at merge). If flags are still too wide, the next lever is (b): the
ask's own "Ask …" line, or its title, must clear the word bar against the write, not only the row as a whole.
**Revert the narrowing:** restore `writeAnswers` as it was at ef0cbcf7 (a `done` OR owner-said write, not `proposed`,
whose own `openAskOf(row, store.readProse(id).meta)` is null: putting back the owner arm alone would let owner-said rows
that are themselves asks count as answers), and drop the `false` passed to `neighboursOf` in `server-session-end.ts`.

## Time windows (P1)

#985, 2026-12-10, from the BEAM (OM8) loss read; `src/core/recall/NOTES.md`, "P1". The one part that can turn
"nothing then" into an answer is the thin-window fallback (`mcp/facts.ts#FACTS_THIN_INSIDE`), labelled twice in the
answer. Read: `mcp.recall` rows with `time: "thin"` against all rows with a `time` field, over the week after the
release; hand-read each thin answer. Baseline 0 of 69 live windowed questions (independent review, 12-10). If thin
answers mislead (an answer treats an outside match as inside the time asked), narrow further or drop it.

Also changed after this row opened (OM27-A, #1004, 2026-12-15): an event anchor dated to a month or a range now spans
all of it (± 2 days), not its first day, so fewer anchor windows come out thin. A thin-rate drop after that release is
partly this, not a change in what was asked.

**Checked 2026-12-16 (0.4.8 days 80–86 + 0.4.9 a few hours): keep.** `time: "thin"` 0 of 29 windowed facts recalls
(26 on 0.4.8, 3 on 0.4.9), so the fallback never fired live and nothing misled. Hand-read 26: ranges, lists with a
leading-zero date ("12-06 or 12-07"), month and day windows and "where did we leave off" all read right. One parser gap
outside this row: "12-12 and 12-13" (also "12-12, 12-13") read as 12-12 alone on both builds, and the PR found
"12-12 or 12-13" does too (the read's "or works" held only for leading-zero dates),
against P1(c)'s "lists span every item": a bare `M-D` with no leading zero and a day of 12 or less was taken for a
possible amount. **List gap fixed in the POLISH 12-17 PR** (`time-ask.ts#listedDates`: two bare pairs are dates when
either reads as one alone or both name the same month; "3-4 and 5-6" does not join a list). The thin half re-reads only if
a thin row ever appears. Source: `~/counterparts-notes/2026-12-17-checks/reads-1217.md` §3.

## Owner rulings are not habituated (HB1)

2026-12-15, Mike's ruling (board #183 item 2, option a): his rulings are exempt from habituation now, not after the
LT3-P read. The set is LT3-P's marker, reused (`recall/owner-preference.ts#aboutOwnerPreference`: `about` owner or us,
and `said_by` not `self` or `inferred`). `habituatedIds` leaves those out of who is habituated (`recall/habituation.ts`),
so the gate's raised bar, the footnote lift and the belief slot's rest never apply to them; the rating rows and the
box-3 note still count every memory, so the switch is instant both ways. **Overlap with LT3-P (read due 12-22):** the
two touch the same memories. LT3-P shows one in full when a turn cues it; this keeps it from being damped when it is
rated 0. Read LT3-P's by-arm table with that in mind: a preference rated 0 twice used to fade out of the footnotes on
the "old" arm and now does not, on either arm.

**Read, about a week after the release carrying it.** (1) The held count: the Feedback loop line in `counterparts
doctor` says "(N owner rulings exempt)" and `exemptedNow` in its data, the memories habituation would have damped
and no longer does; a count that keeps growing means a ruling keeps getting rated 0. (2) Whether the exempted rulings
shown add noise: take those ids, read their `recall.rated` rows since the release, and compare the rating mix (0-1
against 2-3) with the same ids' ratings before it. **What would change it:** exempted rulings rated 0-1 about as much
as ordinary footnotes mean the exemption keeps noise on screen; then narrow the set (a ruling tag, not every owner-said
memory about him or us) or turn it off. **Dated reminder:** set at merge, a week after the release, for the coordinator.

**How to turn it off:** `recall/tunables.ts` `HABITUATION_EXEMPT_RULINGS: false` (a release); habituation then reads
every memory as before, with nothing to undo (the exemption is applied when the ids are read, nothing is written).

## Time windows (HR2)

#987, 2026-12-10, from the OM10 HaluMem loss read and its review; `src/core/recall/NOTES.md`, "HR2". Live use asks
few open-ended windows (10 of 300 in the review's set) and no "as of", so the read is by hand. Read: the facts
answers in the week after the release whose question says "since" or "after" a date: for each before-block, which of
its items bear on the question, and whether the added ones (after TW1's three, nearest the edge) were the useful
ones or noise; and every `mcp.recall` row with `time: "early"` (a stated time before anything remembered), whether the
answer said nothing was that early or took a shown match for an answer from then. If the added items are mostly noise
live, set `FACTS_FROM_BEFORE_OPEN_SIZE` to 3 and `FACTS_BEFORE_OPEN_BAR` to 1: TW1's block again, in the blend's order. If an
"early" answer misleads, narrow it to questions that name a thing (not "did we talk then?").

Also changed after this row opened (OM27-A, #1004, 2026-12-15): a yearless day or month asked with a forward word is
the coming one when nearer ("starting January 20" asked in December), and a stated past window with nothing inside or
before it shows its best few after it (`time: "after"`, not `"early"`). Read `"after"` rows the same way: did the
answer say nothing was from the time asked?

**Checked 2026-12-16 (0.4.8 days 80–86; 0.4.9 a few hours): too early.** 0 `time: "early"` rows. 3 "since"
questions, 2 with a before-block (5 items each): "since 11-16" 2–3 of 5 bear, the edge-near added ones marginal;
"since 12-12" 0 of 5 bear, added ones noise. Neither answer took a before item as in-window. The answer text doesn't
mark TW1's picks from HR2's added ones, so the split is by date. Two blocks can't decide the size knob: **re-read
~01-07 with the stored `edge` flag visible** (or a debug line naming the added ids); if added items are still mostly
noise, set `FACTS_FROM_BEFORE_OPEN_SIZE` 3 / `FACTS_BEFORE_OPEN_BAR` 1 as planned. Source:
`~/counterparts-notes/2026-12-17-checks/reads-1217.md` §4.

## Near-copies settle themselves (C1)

**What:** on /try/ (2026-12-16) the writer re-kept the ankle fact three times; the engine measured
novelty 0.10 and 0.03 and stored them unsettled, because the near-copy settle was left to the writer
(`neighboursHint`) and the writer skipped it. Mike's decision: at very low novelty the engine settles
it itself, `changed`, recorded, shown, undoable. `reconsolidation.ts#detectRetelling` runs in core
deposit before the slot detector. After two review rounds it settles only **same-words retellings**:
cos ≥ 0.895, words ≥ 0.55, same kind, `about` and folder, neither open, ASCII only, and `sameTelling`
(same negation; no substitution in a closed class: person, place and order, amount, modal, tense,
kin, day and time, count; every other unshared word matched by its root or by word cos ≥ 0.79).

**Measured at build (static table, body only):** settle: the /try/ pairs (A1→A2 cos 0.898 / words
0.94; A2→B2 0.968 / 0.88), kids/children, photo/picture, broke/breaking, a dropped "the". Do not
settle, though both numeric gates pass (cos 0.90–0.99): the 44 pairs in `test/retell.test.ts`
(`DIFFERENT`), from son/daughter and he/she to before/after, are/were, husband/wife,
yesterday/tomorrow, hijo/hija, ragazzo/ragazza, almost quit, might move and a Russian line. Titles count: the stored vector is title + body.
The known safe-side misses: a telling that adds one content word ("…on long flights, always.", 0.968)
or a modal, amount or approximation, and plain synonyms under the word bar (car/automobile,
sofa/couch, spouse/partner, job/work).

**Look at, about one week after C1 reaches hosted** (read-only on the store; split by build). Three
numbers, on the owner's store and a hosted sample:

1. **Settled:** every `retell` pair since release.

```sql
SELECT c.id, c.holds, c.over, s.why, s.undone
FROM contradictions c JOIN contradiction_settles s ON s.pair_id = c.id
WHERE c.source = 'retell' ORDER BY s.seq;
```

2. **Missed:** low-novelty memories (`novelty` under ~0.1) written since release whose nearest older
   memory still stands beside them unsettled: near-copies C1 left alone. Read a sample by hand: true
   copies it should have caught, or different things it was right to leave.
3. **Wrong:** read each settled pair's two bodies by hand: a true copy, a new state of the same thing
   (fine: the newer holds), or two different things (wrong). Count session undos too (`actor =
   'session'`, `action = 'undo'` on a `retell` pair).

**What would change it:** any wrong settle: tighten the gate that let it through (`RETELL_WORD_MATCH`,
the stoplist, the particulars). No fires on a store where copies pile up: look for the gate that stops them.

**Revert:** set `RETELL_COSINE` above 1 (nothing settles; the session undo still answers for pairs
already made).

## Re-saving after a delete (1c)

**What:** the content ledger refused a write whose words matched any accepted proposal, so a memory
deleted in chat blocked the same words forever. Now a prior whose memory is denied (held or erased,
`Store#deniedIds` → `origin_ref`) is no repeat for an awake write. Archived and mint-failed priors
still are, and so is every prior for a write-up or the night's catch-up. **Changed 2027-01-02:** an
archived prior that was only forgotten is a repeat no longer ([below](#said-again-after-it-was-forgotten)).

**Look at, ~2026-12-26:** `remember.proposal.duplicate` events since release whose hash matches a
held or erased memory's proposal (expect 0), and one delete-then-re-save landing on hosted.

**Revert:** drop `deletedPrior` from the `repeats` callback in `counterpart-deposit.ts#deposit`.

## Said again after it was forgotten

**What:** the same words as a memory the night let go (`pruned`), said again awake in the same folder,
were refused `duplicate-content` while no search found that memory. Now it comes back: the old row,
with its history, as strong as a new one, and the answer says `brought-back` and the day it was let go
(`src/core/bring-back.ts`). This reverses, knowingly, the line of 2026-12-16 that a memory which only
faded still counts as already kept. Lightly held. Archived for any other reason is still a repeat, and
so is every prior for a write-up, the night's catch-up and an observer. A reader host brings back its own
note, never the counterpart's memory. Facts say `said again <day>`, and a question about that day finds it.

**Old words said again after something newer took their place** (the coordinator's rule, 2027-01-02, lightly
held; `counterpart-deposit.ts#freedOfNewer`, `#replacedOf`). The newer one let go or erased: a new memory. Alive:
a repeat that names both and the day, and says how to say it if the old words are right. Said with `updates` at
the newer one: a new memory that holds over it; the old row stays as it was, so the trail shows all three. Held for
deletion: a repeat that says so, without naming it. A dream's fold or merge, or a retelling, says the same: a plain repeat. Changed since, what
changed it is the newer one (`bring-back.ts#inItsPlace`). The night doesn't join such a telling to the old row
(`sleep/dedup.ts#saidAgainSince`).

**Look at, ~2 weeks after release:** `memory.brought-back` events: how many, and was each really said
again by somebody, or was it a model repeating a line it had read? How many were let go a second time
(two `memory.pruned` rows on one id)? `remember.proposal.duplicate` events whose memory is `pruned`:
expect only write-ups, nights and memories something newer had replaced. Old words sent again with `updates`:
was it a person changing their mind, or a model following the answer's hint?

**Revert:** drop `forgottenOf` (and `freedOfNewer`) from the `repeats` callback in `counterpart-deposit.ts#deposit`.

## Feeling levels (MW1a)

**What:** the MW1 investigation (2026-12-15) found feelings never stopped but their strength did: writers left it out
once it was optional (0.3.10), and the 0.4.0 string form could not carry it. Only 2% of session feelings reached 0.6
on days 10-52, against 28% on days 0-9, so the core's fast lane, the recall affect flag and the steep curve starved.
MW1a asks for a level in the string form and reads it at every write door (remember, session_end and write-up parts,
feelingsNow, a reflection's and a dream's feeling), and makes the latest later recording alone set a memory's
intensity (`physics.emotionalIntensity`, `sleep/consolidate.ts#stronglyFelt`). Thresholds are unchanged.

**Look at, a week after install** (read-only on the store; split by build):

```sql
-- share of session feelings at the fast lane's strength, by build day
SELECT COUNT(*) AS feelings, ROUND(100.0 * SUM(strength >= 0.6) / COUNT(*), 1) AS pct_strong,
       ROUND(100.0 * SUM(strength >= 0.7) / COUNT(*), 1) AS pct_affect
FROM feelings WHERE source = 'session' AND created_at >= :installed_ms;
```

Also: new fast-lane promotions (`core_events` lane `fast`), and how often a write came back with `levelHint`.

**What would change it:** strong-share near the 28% baseline: keep. Above ~50%: writers over-claim "strong"; tighten
the ask's words or raise the relative floor. Still near 2%: the ask isn't heard; move it nearer the moment (the
result hint first). MW1b (the one-time capped re-weigh of days 10-85) waits on this read.

**Revert:** the level reading is additive (strings without a level read as before). Latest-wins is one line in
`physics.emotionalIntensity` (`feelingLater`) and one in `stronglyFelt`.

## A rule or fact holds until something (FL3)

**What:** the fluid-memory proposal's part E (FL3, 2026-12-16, lightly held). A `settlesWhen` sent on a memory that
isn't open is kept as `meta.holdsUntil` instead of being dropped. A later write that says done the version or PR it names
lists it in `mayNoLongerHold`. A date phrase ahead is sent on as a quiet `eventDate` by the door. Free text is offered to the reflection as
`holdsOpen`, and an id it puts in `close` is marked "may have happened" (`holds.mayHaveEnded` meta row). Recall's
fact line says `holds until …`. Switch `remember.HOLDS_UNTIL`, **off**: nothing below fires until a release turns it on.

**Look at, ~1 week after the release that turns it on** (read-only, split by build):

```sql
-- rules and facts written with a holds-until, and how many are also dated
SELECT count(*) AS holds, sum(event_date IS NOT NULL) AS dated FROM memories
WHERE archived = 0 AND json_extract(meta, '$.holdsUntil') IS NOT NULL;
-- hints shown against revisions made
SELECT count(*) FROM events WHERE name = 'holds.hint.shown';
SELECT count(*), sum(json_extract(payload, '$.daysAfter') = 0) FROM events WHERE name = 'holds.hint.revised';
-- the night's marks
SELECT value FROM meta WHERE key = 'holds.mayHaveEnded';
```

Cost: p50 and max of `$.ms` on `holds.hint.shown`. The read alone was 12.9 ms p50 on a 16k-row copy (12-16), and
above ~25 ms is worth an index in the next store-format batch.

Also hand-read every holds-until phrase. How many are real conditions on a rule or fact, and how many are open items
written without `unresolved: true` (the mistaken send the answer's `holdsUntilNote` warns about)? And read each
night mark against the memory the reflection read.

**What would change it:** few or no holds written means the field isn't heard. Teach it (the field's words, the
manual's Fields section, the Stop ask), which is a `tools/list` change and needs its own decision. More than about a
third mistaken sends: drop the bare-`settlesWhen` reading and add a field of its own, or turn it off. A night mark
the memory doesn't support: tighten the prompt line, or take the night leg out (`HOLDS_OPEN` 0). Hints shown and
revised the same day: keep.

**Revert:** `remember.HOLDS_UNTIL = false` (`src/core/remember/tunables.ts`). Phrases are dropped again and nothing
is listed, offered or counted. Stored `holdsUntil` keys are inert apart from recall's line.

## A writer's checklist for a smaller model (P2)

**What:** P2 of the OM-27 weak-writer review (board #187, 2026-12-17, lightly held). An install that declares
`"writer": {"tier": "small"}` (or a host registration with `--writer-tier small`) is served, on Claude Code and Codex
only, a writer's checklist after `remember`'s and `session_end`'s words, a note on `how`, two on the chapter's
`title` and `text`, and one line after the settle hints (`src/adapters/mcp/writer-tier.ts`). Without the key every
word is as before (sha-proven, `src/adapters/mcp/NOTES.md`). Hosted gets nothing: the gap is named there.

**Look at:**
- **The bench, after the bridge port** (the benchmarks seat ports the block word for word, behind its own flag): one
  fresh W re-ingest of LoCoMo (~$1.2) and BEAM (~$7), paired against 87.40 / 72.71, then HaluMem W in full (~$25-30)
  as the unread check. Opus rows must be byte-identical by sha (C needs no re-run).
- **A real small install, a week in** (read-only, a copy): per pattern, small store vs the same person's earlier
  weeks or a standard store: titles that name a request ("Asked about…", "User wants…"), the person's own numbers and
  negations kept as their own memories, memories per session and their length (thin floods), relative-date words in
  bodies with no absolute day beside them, `occurred_on` equal to the day written when the words say another day,
  chapter titles over ~150 characters, settles taken after a neighbours hint, and telling-day dates written into
  texts that have no relative word (the date line over-applied: one harness run wrote four, one wrong).
- **Hand-read every wrong settle after a hint** on a small store: a settle `how: changed` between two different
  things is the hint note's failure mode.

**What would change it:** a re-ingest that moves neither benchmark beyond noise, or a real small store that reads
the same by pattern: the checklist is not heard; try it in the Stop ask (where the end-of-session writes are asked
for), or shorten it to the two rules that moved most. Opus (C) dropping on any paired run: a bug in the bridge's
flag, since nothing changed for standard. A small store with fewer feelings kept than before: soften the goodbye line.

**Revert:** remove `writer` from the configuration (or the host's `--writer-tier`). Nothing is stored by the tier;
the words go with the key.

## FR2: `lineEnough` in the ask

2026-12-18, Mike 08:35. FR2 part A (#997, 0.4.9) added `lineEnough` to each `session_end` rating ("the line alone was
enough; I didn't need to open it"), asked only in the item schema. The 12-18 read: 701 ratings on 0.4.9 over 6
sessions, 12% answered (footnotes 10.6%, loud 18.2%), every answer a yes, none on a 0-rated memory. Under the ~30%
bar, so both ask clauses now name it: "`rated` 0–3 each footnote shown since you last wrote, each with
`lineEnough` true/false, and each `drewOn` id". "true/false" asks for both answers, not only the easy yes. +35 characters on every
Stop ask and Desktop write-up ask.

**Read, about a week after the release carrying it.** `counterparts probe-oq4` on that release's rows only (older rows
have no `lineEnough`): the `line y/n/?` column per lane and the `line alone enough` lines. **What would change it:** 30%
or more answered, with some "no": keep. Under 30%, or still all yes: revert the clause to its old words (both files and
the pinned tests in `stop-ask-quiet.test.ts`, `footnote-ratings.test.ts`), and drop the 1,000-character ceiling back to
970. **Dated reminder:** set at merge, a week after the release, for the coordinator.

## Coming up names what is ahead

2026-12-22, the coordinator's revision of the 2026-10-16 rule, lightly held (`docs/IMPROVEMENTS.md`). Hosted only.

**Trying** the next 3 dated items within 60 days, by date and title, under "Coming up" in a hosted briefing, **to see**
whether a new person's later chats know a plan mentioned once, without bringing it up when it doesn't fit. The line above
them: "(Ahead, each by the date it's for: good to know, not a reminder. Don't bring it up unless it fits the chat.)".
The rest are counted; past 60 days, with the nearest date. Naming is a read: nothing is told, fired or strengthened by it.

**Read, ship + 14 days** (date to be set at the push). On test accounts and with people who agree to say, never by opening
someone's store:

- **Before the push:** a new chat given the briefing of chat 2 and of chat 3, before and after, with an opening message
  that has nothing to do with the plan, and one that does.
- **Good:** asked about that week, the chat knows the plan; on anything else it isn't mentioned; moved and called-off
  plans are never named by their old date.
- **Bad:** the plan raised in chats where it doesn't fit, or in chat after chat; someone says it nags; a plan named after
  it was called off, moved, finished or deleted; a wake noticeably slower on a store with very many dated plans.

**What would change it:** raised unasked: try the other wording ("(Further off, for context only; no need to mention these
yet.)"), then fewer named, or a shorter look-ahead (`COMING_UP_AHEAD`, `src/core/self/tunables.ts`). Good for two weeks:
ask whether local installs should have it.

**Revert:** drop the `comingUpAhead` line in `hosted/src/tenants.ts` (the briefing and the recall handles both go back), or
revert the briefing's own commit and keep the handles. Nothing is stored.
## Whole sentences in excerpts

2026-12-22 (#1101). An excerpt that stopped inside a sentence could lose the half that changes what it says. It now
finishes the sentence its room runs out in (or steps back to the one before), and says in words what it leaves out. This makes nothing a secret: on a
benchmark the condition on a told thing was then shown every time, and the answers still passed the thing on more
often than not.

**Look at, two weeks after install,** on a copy: answer lengths by mode, against the two weeks before; how many
answers stepped down to 600, 500, 300 and below; how often the note says "cut mid-sentence"; and by hand, whether
sentences that came along for limiting who may be told do limit it (a wrong guess costs a sentence, and on
invented stores three in ten cut excerpts had one added after the note).

**What would change it:** answers over 15% longer, or stepping below 300 more often than before: lower `overOf` or
`FOLLOW_CHARS`. Many wrong guesses: trim the word list (`HELD` first).

## Person cards, written at night

2026-12-23, an experiment, off by default (`counterparts dream --cards on`). The night keeps a few facts and up to
three best memories for each person. No fact is written from what was told in confidence, found by a list of English
phrases and by the night. Since 2026-12-28 nothing hides a card but `person-cards-show hide`: a line at its top says what to know first.

**Look at, after three nights on a copy:** read every fact for one that was told in confidence (any at all: stop); how many facts were refused, and why (`mcp.dream`, phase `cards`); how many
people were judged `no` who are known; whether a relation is wrong; the cards child's time and tokens. Also who has
a line at the top that is wrong (`counterparts person-cards-show`), and whether a death told in passing had none.

**What would change it:** a confidence written as a fact: off until the way it was put is caught. A counterpart that says
something it shouldn't have, with the line in front of it: make the line plainer first, before hiding anything.

## Person cards, shown

2026-12-23 (PEOPLE-2). The first time a session's prompt names someone with a card, up to three facts, three
newer notes and three memories, in room nothing else used (`core/person-cards-show.ts`).

**Look at:** `person.cards.shown` rows: how often a turn shows one, `no-room`, bytes; by hand, whether the first fact
fits what was said, whether the counterpart minded the line at the top, and whether the wrong person's card came up for a
shared first name. At the start (`via: start`, `core/person-cards-start.ts`): `displaced` (open threads and other
folders' news that gave way, by id), who had a seat, and whether an answer needed something that gave way.

**What would change it:** a confidence repeated to somebody else: off, and look at the line first. Facts that don't fit: `FIT_COSINE`
and `SHARED_WORD` in `CARD_LIMITS`. **Revert:** `counterparts person-cards-show off`.

## Yesterday's summary, written without the lines taken off the self page

2026-12-23. The gate on yesterday's summary (`Counterpart#daySummaryShown`) held it on 22 of 44 days, each time for a
line the night had taken off the self page: a memory with no folder, among the day's memories. No summary cited one. Now
day's end isn't handed those lines and may not cite them. The code compares the finished summary with them and marks its
row (`self.page.writer.ran`, `apart`); the gate passes over them for a marked summary only. Summaries told before this
have no mark and stay held. Any day a line came off because somebody asked (the writer's `onRequest`, or the words) is held
whatever its summary says. A replay of the whole gate on those 44 days, with summaries written while the lines were
still in view: 42 would show and 2 stay held, each by a skill memory the night had since merged away (`night-origins`).

**Look at, a week after the release that carries it:** `handoff.daysummary.held` rows by `why`, against the days with a
summary. The aim is well under 1 in 3. `set-down` rows: the summary repeated a line, or cited one; read a few by hand to
see whether three words in a row (`REPEAT_RUN`) is too strict. `set-down-request` rows: whether anybody had asked
(`soundsConfided` errs toward yes), and whether the night sets the flag when somebody did. Also whether a shown summary tells a taken-off line in
other words, which the comparison misses, and `self.page.brought_back` rows for lines outside Core, which day's end is
now told of by id alone: none, where there were some, means it doesn't open them.

**What would change it:** a line someone asked off, told again in other words: revert, or close recall of those lines to
day's end too. **Revert:** `intactSetDowns` returns none.
