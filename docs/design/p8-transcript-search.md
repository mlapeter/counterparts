# P8: transcript search under memory (design note)

Status: design, revised after the Skeptic review, 2026-12-06. Nothing is built, and every number is
a working default. The details are in the appendices.


## Re-plan after measurement (12-06, supersedes the lane order below)

Step 0 measured the nightly sweep against two independent hand keys of real dated obligations
(five days, folders where Counterparts is on). The sweep as specified caught 0.32 and 0.42 against a
0.8 target, but the larger finding was where the gap is. Of 26 in-scope hard deadlines:
- **9 surfaced** on their day or in Still open;
- **about 10 were held but buried**: only a sentence inside another memory, never a dated item;
- **2 were held without their date**;
- **5 were never saved**: 4 of those 5 came from sessions that wrote themselves up after the item was said.

A transcript sweep fixes none of the buried ones (the fact is already in memory), and the never-saved
ones are caught more cheaply at the source. New order:

1. **Ask at the source (lane W).** One line in the hand-back / write-up ask and the catch-up write-up:
   any dated thing the person must do, or that you told them they must do, is saved as its own dated
   memory (eventDate), not as a sentence inside another. No new reader, retention or injection path.
2. **Promote buried dates (lane P).** A night pass over *memories* (not transcripts): find dated
   obligations sitting inside other memories without an eventDate and propose them as dated items,
   listed in the morning share for two weeks before writing on its own.
3. **Handoff freshness (lane H), pending Lab's pinned replay.** First the no-index version: a metadata
   line in the wake ("written 18:36; the session ran N more turns after it"). Log text only if that
   is not enough: a few lines, same folder, dated, labelled as log text, never tool output.
4. **News as "may be done" (lane N).** Top-down search per open item; list only, two-week hand count
   (measured 13 of 20 right).
5. **Transcript search on demand (lane S).** The recall mode over (a), and (b) if Mike says yes.
   Built 12-06 (PR #961): Mike said yes to (b) that day, on by default with a notice (below).
   Fresh facts were raw's clearest win in run 1.

Dropped: the nightly whole-day transcript reader as a writer (adds about one owner-worded item in five
days; large injection surface), and the "middle path" acknowledgment (it admitted 33 of 87 soft asks
and 47 of 213 traps). Kept items need the owner's own words, checked by code on the quote.

## Why, and what this note can claim

We ran a month of our own work through three setups. Raw transcript search scored **11.5 of 12**.
Memory plus raw search ("hybrid") scored **10.5**, at about 60% of raw's cost. Memory alone scored
**9**. Each result is one run, so treat it as direction, not proof.

The failure we can fix showed up in this run and again in a real-days replay: **memory goes
stale, and a model holding memory trusts it when it looks complete.** Hybrid searched the logs only
when memory felt thin, so it kept a stale open-items list and stale plans. (A dated deadline that raw
search found and memory missed came from a folder in observer mode, which P8 must not read; it is
not a miss.)

In a copy of the store, the stale items fell into two groups:

- **(A) The news never reached memory.** A PR merged upstream, and only a session's log said so.
- **(B) The news reached memory in other words**, which today's write-time hint (`close-hint.ts`,
  versions and same-repo PRs only) doesn't match.

**What ships depends on source (b)** (§1):

- **Without (b)**, P8 is a nightly sweep plus three staleness fixes. That is memory with a better
  night, not month-scale search. The 11.5 / 10.5 result does not transfer to it.
- **With (b)**, P8 also includes month-scale search, which is what that result measured.
- **Hosted users** (claude.ai, ChatGPT, Gemini) get neither. They hand us no transcript.

## 1. Sources

A core interface, `TranscriptSource` (`core/transcripts/`), knows no host.

- **(a) Counterparts' own spans.** These come from hooked hosts only. A span is one joined slice per
  turn-end, with host text mixed in. It holds nothing after the last Stop, and it lasts about 3 days
  after the write-up (never more than 14). That is enough for the nightly sweep and for "what changed
  this week", but not for a month.
- **(b) Claude Code's own `.jsonl` transcripts, read-only.** This reverses a standing choice: since
  10-12 nothing opens `~/.claude/projects`, because of the plugin directory's rule 1F. **Decided by
  Mike 12-06 16:39: on by default for the npm install, with a one-time notice to the person**, and
  read only after that notice has been shown. Off in every plugin build for now, behind one switch
  (`transcripts-switch.ts#PLUGIN_READS_HOST_TRANSCRIPTS`), while rule 1F is open with him.

**Boundary, for every source.** No folder is ever swept or indexed if:

- its setting is off, paused or observer;
- its sessions run in observer stance (`COUNTERPARTS_OBSERVER`);
- this store has never captured a session there.

The last rule keeps (b) away from folders that run under another configuration. Question 4 asks
which personal folders count as books folders.

## 2. The nightly sweep (lane 1, the primary mechanism)

The sweep is a child of the existing night run, after the dream and before the reflection. It reads
the day's spans, and (b) where it is on.

1. **Pre-filter, with no model.** It cuts **sentence-sized** windows of two kinds: a date or
   deadline phrase, or a done verb beside a subject key of a live memory (a version, a
   repo-qualified PR, a card number, a code name, or `settlesWhen` terms).
2. **Ranking.** Windows are ranked, not taken newest first:
   - the owner's own words first;
   - then an explicit deadline word, a date within 60 days, and nothing in memory on it yet.

   Whatever doesn't fit tonight's budget **carries to the next night** while its span lives. A span
   with unswept windows is held, inside the 14-day ceiling (question 3). The morning share **counts
   what was dropped**.
3. **What the model returns.** Obligations, closes and news, each with a quote the code then finds
   word for word.
4. **Writes, conservative by default.**
   - **An obligation becomes an open item only when the owner said it, or acknowledged it nearby.**
     Anything that rests on my words alone is listed under "found in the log, not kept" in the morning
     share and in `recall "still open"`. My words can restate a web page, an email or a peer's letter,
     and the wake must not become a channel for those.
   - **For the first two weeks, closes are not made.** They are listed as "may be done", and we
     hand-count them (question 2). Conditional phrasing ("once / when / if / not yet … merged") is
     rejected first.
   - **News** about a state memory is written as a short dated memory, and the stale memory is
     labelled "earlier" under it.
5. **Dedupe and dismissals.** An obligation is not written when it is already in memory, already
   dismissed, or both said and done the same day. The full rules are in Appendix A.

**Step 0 of lane 1 is a measurement, before any write path is built.** On Lab's frozen corpora,
cut the way spans are cut: how many known dated obligations survive the pre-filter, the ranking and
the caps on the night they were said, and what the volume is. A busy day had 92 date-phrase turns
(median) and up to 298, with 112 done-verb windows (median) and up to 469. If the known items don't
survive, the ranking changes before anything else is built.

## 3. Search, and the automatic second line (lane 2, and lane 3 for (b))

- **The recall mode.** `recall {mode: "transcripts", question, from?, to?, who?}` gives ranked
  snippets. **Every hit carries its date**, and a hit that has a newer memory on the same subject says
  so ("a newer memory mentions this: 12-03"; a word-overlap guess, labelled as one). The guidance adds one line: the newer statement wins, whichever side
  holds it. `handle: "log:<session>#a-b"` reads a window. There is no SQL.
- **Other folders.** Searching every `on` folder is an owner setting, off by default. A work session
  should not receive personal folders' verbatim text unasked.
- **The automatic second line.** The `still open` and `coming up` handles, and facts questions about
  what is open, due or waiting, run the search themselves. Under each item they add
  `news since: "<quote>" (12-01)`, plus a short "From the log, not in memory" block. The model doesn't
  have to choose to look. The evidence says it didn't.
- **No per-message hint.** Footnotes didn't help on these questions, and searching raw text every
  turn costs several times memory's tokens.

## 4. Staleness fixes

- **Settle on news** happens at night (§2), at write time (`close-hint.ts` gains repo-qualified PR
  and code-name keys, and still only lists), and at read time (§3).
- **"Updated", not "confirmed".** Still open shows `(updated 12-02)`: the head row's last authored
  write, ignoring dream merges and the sweep's own writes. A true "last confirmed" waits until we
  record evidence-carrying events: a quote, the owner's answer, a settle. A sweep that looked and
  found nothing is never a confirmation.
- **Check before advising.** Where a source exists, one line in recall's guidance and above Still
  open: "Before reporting the state of open work or recommending a step, check the log since it was
  last updated." It is a backstop; §3's second line does the work.

## 5. Retention and privacy

- **The 09-23 ruling stands.** The only addition is the swept-before-delete hold, inside the 14-day
  ceiling. Option (c), keeping text longer, stays Mike's later call.
- **The index is a copy.** It lives in `<dataDir>/cache/transcripts.sqlite`, can be rebuilt, and is
  **never allowed to outlive its source**.
  - Rows from (a) are deleted in the same worker run that strikes their span: retention's strike
    names the sessions, and the index drops them. A refresh backstop drops rows whose span hash is gone.
  - Rows from (b) go when the host deletes the file, or when the session is older than Claude Code's own
    cleanup period (`cleanupPeriodDays`, its default 30 days): kept exactly as long as Claude Code keeps it
    (Mike, 12-07; lane S2). No day count of ours.
- **Quotes do outlive spans.** Obligation, news and close records keep one quoted sentence as proof,
  which is raw text kept past the 09-23 clock, sentence-sized and on purpose.
- **Never shared.** Nothing is backed up, exported, synced, or served over the remote or hosted
  connector.
- **Secrets.** `redactSecrets` is pattern matching, and keys pasted in odd formats can get through.
  The "drop index" action is the remedy.
- **Visible.** The settings sit in doctor and on the dashboard's Health page.

## 6. Lanes and gates

**The gate is a fresh question set** from a later window, written and locked by Lab and the Skeptic
before the fixes land. The old locked set is a regression check only. Every lane tests through the
real door (MCP `recall` or the night run's entry) on a temp store.

| Lane | Builds | Lab target |
|---|---|---|
| 1 | Step 0 measurement; then the sweep, "updated", and the close-hint keys | A night-by-night replay of 12-01..12-05 against Lab's hand key: **zero false closes**, dated-obligation recall **≥ 0.8** (list-only counts as found), with fixtures cut like spans |
| 2 | The index over (a), the recall mode, the automatic second line, and a flag pointing the mode at any raw-verbatim corpus | The fresh set, with the raw side filtered to folders where Counterparts is on. No score target over (a): there is no evidence for one yet |
| 3 | The Claude Code source, opt-in (waits on question 1) | The fresh set: hybrid at or above raw, at less than raw's cost |
| 4 | The check line, and the weekly outside trace (only with (b): page claims against the log, flag only) | One known positive (a page claim the hand key marks as ahead of the record) and one known negative (no dated fact flagged) |

## 7. Two checks

**Human memory.** People keep diaries and receipts and check them when a fact may have changed
(§3). The sweep is sleep's replay of the day's raw trace into lasting memory before the trace fades.
Settling on news is reconsolidation. A kept obligation is a prospective cue for its day.

**Constitution.**

- **Thesis 1** (the signal is in the structure). P8 keeps one rebuildable search copy that never
  outlives its source, and no transcript store of its own. The sweep's job is to turn the day's raw
  text into structure, then let the text go (thesis 3).
- **Property 9.** Search is the lowest-fidelity tier, reached on purpose. The wake, salience and
  identity stay memory's.
- **Named deviation (line 12).** The sweep writes what a session lived but didn't record, as the
  crash-fallback sweep does. It writes only what the owner said or acknowledged, and it keeps the
  address.

## 8. Open questions for Mike

1. Read Claude Code's transcripts (b), opt-in, npm install only, kept out of the plugin (rule 1F)?
   **Answered 12-06 16:39: on by default, with a notice.** Still open: whether the plugin build may
   read them (rule 1F); off there until he says.
2. Two weeks of "may be done" with a hand count before any automatic close? (This is the
   recommendation.)
3. Keep a session's spans until the night has swept them, inside the 14-day ceiling?
4. Does a personal finance folder count as a books folder (never swept, never indexed)?

---

## Appendix A: sweep details

- **Windows.** A window is the sentence holding the cue, plus the sentence before and after it from
  the same speaker, at most 600 bytes. Host text is stripped as in
  `handoff/last-exchange.ts#ownerWords`.
- **Budget.** 16 KB of windows a night across folders. Every folder with the owner's dated words gets
  at least one window before any folder gets a second.
- **The backlog** is a ledger of `(span hash, window offset)` pairs not yet read. It is dropped when
  its span is struck. The share says "N windows read, M carried, K dropped at the ceiling".
- **Done-verb windows** are rejected first by a conditional check: once, when, if, after, until,
  not yet, waiting for, or a question mark within the clause. Lab measured 13% of such windows as
  conditional. The rejection is measured on the frozen corpus in step 0.
- **"Nearby" acknowledgment** means the owner's own turn within two turns of the window, with an
  assent, a restatement, or a date of their own on the same subject. My own sentence about it is not
  enough.
- **Same day.** An obligation and a matching done-window in the same night are not written; they are
  counted.
- **Dismissals.** A dismissed item is kept as an archived row. The near-duplicate check runs against
  dismissed rows as well as live ones, so a reworded repeat is caught. Two different things due the
  same day are merged only if the near-duplicate check matches, not because the dates are equal.
- **Flood caps.** At most 3 new obligations per folder a night and 6 in all. Anything over the cap
  goes to the backlog, not away, and the share counts it.
- **After the two weeks**, if the hand count supports it, closes go through `closeThread` under the
  rule `news-in-log` with `{by: "night", quote, address}`, undoable with `reopen`. They follow the
  same refusals as `open-close.ts`: never a check, a protected row, a problem, or an item the owner
  reopened. An `asked` item closes only on the owner's own answer.
- **Source value.** The sweep's memories carry a new `source` value. The column is free text, but
  readers that switch on it need a case.

## Appendix B: index details

- **Engine.** SQLite FTS5 with porter. `store/cache.ts` avoids FTS5 because the runtimes don't
  promise it. Our probe found it working on bun and on Node 22.23 and 24.22 (macOS); Node 22.15 and
  Linux were unchecked; lane S measured them (12-07): bun on Linux has it, Node 24 on Linux has it,
  **Node 22.15 on Linux does not** (search unavailable there). Windows is unmeasured. Without FTS5, search reports itself unavailable and doctor says so. The sweep
  needs no index.
- **Tables.** `sessions`, `turns(session, seq, at, who, text, src, span_hash)`, an FTS table over
  `text`, and `files(path, size, mtime, offset)`.
- **(b) stripping.** `parseTranscript` keeps `conversation` text and assistant text. On top of that
  we remove `<system-reminder>` blocks, `<!-- counterparts:` blocks, "Quietly available" blocks,
  `[mem_…]` lines and command echoes, as the raw-vs-memory harness does. A test proves no marker
  survives.
- **Refresh.** Reads are incremental from the stored offset. They run in the worker after each
  boundary and at night. At query time a refresh is capped at 150 ms. A cold index (say, after a week
  away) answers with what it has, says "N sessions not yet indexed", and the worker catches up.
- **Caps.** Search returns 20 hits (50 at most) in 12 KB. A `log:` window is at most 40 turns or
  24 KB. The whole index is capped at 200 MB, oldest first.
