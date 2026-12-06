# P8: transcript search under memory (design note)

Status: design for review, 2026-12-06. Nothing is built. Every number below is a working default.

## Why

We ran a month of our own work through three setups, with the same model and the same locked
questions. Raw transcript search scored **11.5 of 12**. Memory plus raw search ("hybrid") scored
**10.5**, at about 60% of raw's cost. Memory alone scored **9** (8 with per-message footnotes on).
In a second test with personal questions, a hybrid stand-in was the cheapest over a workday ($0.72,
against $0.78 for memory and $2.00 for raw) and kept its identity.

Both tests failed in the same place: **memory goes stale, and a model holding memory trusts it
when it looks complete.** Hybrid searched the logs only when memory felt thin. So it repeated a
stale open-items list. It advised on a release that had been re-cut. It missed a dated deadline
that raw search found three times.

In a copy of the store, the stale items fell into two groups:

- **(A) The news never reached memory.** A PR merged upstream, and only a session's log said so.
  The memory describing that work kept saying it was waiting.
- **(B) The news reached memory in other words.** For example, "AB3 passed" was written beside an
  open "AB3 probe waits".

Today's write-time hint (`close-hint.ts`) matches only versions and same-repo PR numbers. Where it
fires it works: 25 writes listed matches, and 14 closes followed. The night's own rule
(`open-close.ts`) is exact and narrow by design.

So:

- **settling on news has to be a night job over the day's raw text;**
- **"what's open" answers have to check the log by construction,** not because the model chose to.

## 1. Sources

There is a core interface, `TranscriptSource`: `sessions(range)`, `turns(session, from, to)` →
`{session, seq, at, who: owner|me, text}`, and `changedSince(mark)`. It lives in a new module,
`core/transcripts/`, and knows no host.

- **(a) Counterparts' own spans** (`remember/spans.ts`). This source ships first and serves every
  hooked host (Claude Code, Codex). A span is one joined slice per turn-end, with host text mixed
  in. It holds nothing after a session's last Stop. It lasts about 3 days after the write-up and
  never more than 14. Host text is stripped the way `handoff/last-exchange.ts#ownerWords` strips
  it. That is enough for the nightly sweep, but not for month-scale questions.
- **(b) Claude Code's transcripts, read-only,** through `adapters/claude-code/`. These are the
  top-level `~/.claude/projects/<cwd-slug>/<session>.jsonl` files; sidechains are skipped.
  - **What is kept.** The files are classified by the existing `parseTranscript`. Only
    `conversation` text and assistant text are kept, so tool traffic is dropped, every
    `mcp__counterparts__*` call and result included.
  - **What else is stripped.** The same residue the raw-vs-memory harness removed: leftover
    `<system-reminder>` blocks, `<!-- counterparts:` blocks, "Quietly available" blocks, `[mem_…]`
    footnote lines, and task-notification and command echoes. A test proves no marker survives in
    a fixture.
  - **Host deletion.** When the host deletes a file, its rows go at the next refresh.
  - **This reverses a standing choice.** Since 10-12, nothing in the package opens
    `~/.claude/projects`, because of the plugin directory's rule 1F (no extracting the host's chat
    history). So (b) is **off by default**, is turned on by the owner, and stays out of the plugin
    build (question 1). Where a session is in both sources, (b) wins.
- **Hosted (claude.ai, ChatGPT, Gemini).** These hosts hand us no transcript and capture no
  conversation spans, so they get **no search, no sweep and no check line**. The one thing they get
  is "last confirmed" (§4), because that is core rendering.

## 2. Index

- **Engine.** SQLite FTS5 (porter) in its own file, `<dataDir>/cache/transcripts.sqlite`. Like the
  rest of the cache box, it is never backed up or exported, and it can be rebuilt.
  - `store/cache.ts` avoids FTS5 on purpose, because the runtimes don't promise it. A probe today
    found it working on bun, Node 22.23 and Node 24.22 (macOS). Node 22.15 and Linux are not
    checked yet.
  - Without FTS5, search reports itself unavailable and doctor says so. Recall's ranking doesn't
    change, and the sweep needs no index. We are not writing a second engine.
- **Tables.** `sessions`, `turns(session, seq, at, who, text)`, an FTS table over `text`, and
  `files(path, size, mtime, offset)`.
- **Refresh.** Reads are incremental, from the stored offset, since the files are append-only. A
  file that shrinks or changes its inode is re-read. Refresh runs in three places: the worker after
  each boundary, at query time for this folder (capped at 150 ms), and at night.
- **Privacy at write.** Text passes `redactSecrets` before it is indexed.
- **Scope.**
  - Only folders that `scopes.ts` has `on` are ever read. Observer, off and paused folders are not,
    and a folder switched off is purged.
  - A query covers this folder and its project join. `everywhere: true` covers every `on` folder,
    with each hit labelled by folder.
  - Search is for the owner's session only, like `last exchange`.
- **Size.** At most `transcripts.maxDays` (90) and 200 MB; the oldest go first. Our busiest folder's
  month was about 3.5M characters after stripping.

## 3. Surfaces, the nightly sweep first

**3.1 The nightly sweep, the primary mechanism.** A new child of the existing night run, after the
dream and before the reflection. It uses the same model and the same budget accounting. It reads
the spans captured since the last sweep (and (b) where it is on), folder by folder.

- **Pre-filter, with no model.** It keeps short windows (one turn either side) of two kinds:
  - a date or deadline phrase (`time.ts`, `recall/time-ask.ts`);
  - a done verb (merged, released, passed, sent, answered, cancelled) beside a **subject key** of
    a live open or state memory. A subject key is a version, a repo-qualified PR or PR URL, a card
    number, a capitals-and-digits code name, a `mem_…` id, or the item's `settlesWhen` terms.

  Windows are capped at 40 a night and 24 KB, newest first.
- **What the child returns.** Three lists: `obligations` (new dated open items), `closes` (open
  items shown done) and `news` (state memories shown changed). Every entry carries a quote, and the
  code checks that the quote appears word for word in its window. An entry whose quote doesn't is
  dropped.
- **Writes.**
  - **Obligations** become ordinary open memories with `eventDate`, `settlesWhen`, `said_by`, and
    the quote plus session address in the body, so the proof outlives the span. They show in the
    wake's Coming up and Still open, under the existing raise, back-off and park rules.
  - **Closes** go through `closeThread` under a new rule, `news-in-log`, with
    `{by: "night", quote, address}`.
  - **News** becomes a short memory ("PR org/repo#7 merged, 12-01, seen in session ab12cd34"), and
    the stale state memory is settled `changed` under it. That reuses the "earlier" label and
    `interference.ts`.
  - The sweep's own memories are marked by a new `source` value. The column is free text, but
    readers that switch on `source` need a case. This is an assumption to check at build.
- **Dedupe.** Nothing is written when:
  - an open item or reminder has the same date and the write-time near-duplicate check matches;
  - the same session already wrote it;
  - its key (a hash of the quote and the date) is in the sweep's ledger. The ledger keeps items the
    owner closed or removed, so a dismissed item never returns from the same words.
- **Against flooding.**
  - At most 3 new obligations per folder a night, and 6 in all.
  - Only from the owner's own words, or from mine stating the owner's obligation.
  - Only with a date within 60 days or an explicit deadline word.
  - Never from tool output.
  - At most 8 closes a night.
  - The morning share lists every write and close, and each close can be undone with the reflect
    tool's `reopen`.
- **What the sweep never closes.** The same refusals as `open-close.ts`: a check item, a protected
  row, a problem, or an item the owner reopened. An `asked` item closes only when the quote is the
  owner's own answer; otherwise it goes to `mayBeDone`.
- **Items it opened** close the same way, since their `settlesWhen` feeds the pre-filter.
- **Retention.** Spans are kept until they are swept, inside the 14-day ceiling. This is another
  "owes", not a new clock (question 3).
- **With the night off,** the pre-filter still runs in the worker. What it finds is listed under
  `recall "still open"` as "found in the log, not kept", and nothing is written.

**3.2 Search, as a recall mode.**

- `recall {mode: "transcripts", question, from?, to?, who?, everywhere?}` returns ranked snippets,
  each with an address (`log:ab12cd34#412`), a local time and who spoke. The default is 20 hits
  (50 at most) in 12 KB.
- `handle: "log:ab12cd34#400-430"` reads a window: at most 40 turns or 24 KB.
- Without a question, the mode lists sessions.
- There is no SQL. The raw side's SQL calls were mostly date listing, which `from`/`to` covers.
- It is a mode, not a new tool, because hybrid used recall freely and a recall result can point
  into the log. Lab should try a separate tool if the mode goes unused.
- Only servers whose host has a source list it.

**3.3 The automatic second line on "what's open".** These run the search themselves:

- the `still open` and `coming up` handles;
- a routed `asksStillOpen` question;
- a facts question with a forward window ("anything before the end of the month?").

For each item they look for its subject keys beside done verbs, since its last confirmation. For the
window they look for date phrases that aren't in memory yet. The answer then carries
`news since: "<quote>" (log:…, 12-01)` under an item (at most 8 such lines a page, 300 bytes each),
plus a short "From the log, not in memory" block. The signal sits in the result, where the evidence
says it has to be.

**3.4 Per-message hint: none.** Footnotes didn't help on these questions, and searching raw text on
every turn costs several times what memory costs.

**3.5 Outside trace, flag only, and only with (b).** About once a week the reflection sees each
self-page claim with its count of supporting log turns and two snippets. It may flag a claim as
"ahead of the record" in its share. It never edits the page.

## 4. Staleness fixes

- **(i) Settle on news** happens in three places:
  - **at night** (§3.1), the primary place;
  - **at write time,** where `close-hint.ts` gains repo-qualified PR and code-name keys. It still
    only lists; the writer decides;
  - **at read time** (§3.3).

  False closes are held off by four things: exact keys; a done verb beside the key (the
  `interference.ts` "done" reading, which already refuses plans); a quote found word for word; and
  the existing refusals and undo.
- **(ii) "Last confirmed"** is the creation time of the item's head row. An `updates` write makes a
  new head, so it counts; a settle or the owner's answer counts too. It is **not** `touchedDay`.
  Recalling or quoting an item touches it, so a stale item that is read often looks fresh.
  Mechanical revisions (`reminder-moved`, `handoff`) don't count. No store-format change. It shows
  as `(confirmed 12-02)` in place of Still open's age, and on recall's work-state rows.
- **(iii) Check before advising.** Only where a source exists, one line goes in recall's guidance
  and above Still open: "Before reporting the state of open work or recommending a step, check the
  log since it was last confirmed." It is a backstop; §3.3 does the work.

## 5. Retention and privacy

- **The 09-23 ruling stands:** spans go 3 days after the write-up, 14 days at most. The only
  addition is §3.1's swept-before-delete hold. Keeping raw text longer (option c) stays the owner's
  later call.
- **Settings the owner sees** in doctor and on the dashboard's Health page:
  - `transcripts.host`, off by default;
  - `transcripts.maxDays`;
  - the sweep's switch, which follows dreaming;
  - the index size, with "drop index".
- **Nothing leaves the machine.** The index and the sweep's windows are never backed up, exported,
  synced, or served over the remote or hosted connector. As with any recall result, the session's
  own model reads the hits.

## 6. Lanes

Each lane is one PR, tested through the real door: MCP `recall`, or the night run's entry, on a temp
store. Lab uses the raw-vs-memory harness (`run_arm.sh`, same isolation). Its month of spans is long
gone, so Lab replays the sweep day by day over the frozen corpus through a `TranscriptSource`
fixture.

1. **Nightly sweep (§3.1), "last confirmed", and the wider close-hint keys.**
   - Test: fixture spans saying "org/repo#7 merged" and "pay it by the 15th", then one night.
     `recall "still open"` shows the PR item closed with its quote, the deadline appears in Coming
     up, and a second night writes nothing.
   - Lab: the open-items and month-end questions. Target: no stale items, and the deadline present.
2. **The index, the recall mode over spans, and the automatic second line (§2, §3.2, §3.3).**
   - Test: the mode and `log:` handle through MCP, on a fixture seeded with every injected marker;
     no marker appears in a result.
   - Lab: hybrid with Counterparts' own tools only, against run 1 (10.5 for $2.69).
3. **The Claude Code source, opt-in (§1 b).** Waits on question 1.
   - Test: off opens nothing; on indexes; a deleted file drops its rows; an off folder is never
     read.
   - Lab: the full month. Target: hybrid at or above 11.5, at less than raw's cost.
4. **The check line and the outside trace (§4 iii, §3.5).**
   - Test: the line appears only where a source exists; a reflection fixture flags a claim and the
     page is unchanged.
   - Lab: identity questions. Target: identity unchanged.

## 7. Two checks

**Human memory.** People keep no transcripts, but they keep diaries and receipts, and they check
them when a fact may have changed: that is §3.2 and §3.3. The sweep is sleep's replay of the day's
raw trace into lasting memory before the trace fades. Settling on news is reconsolidation: a
recalled memory is rewritten beside new evidence. A new obligation becomes a prospective cue for
its day.

**Constitution.** Thesis 1 says everyone stores the transcripts and the signal is in the structure.
P8 adds no transcript store:

- (b) indexes what the host already keeps, and forgets when the host forgets;
- (a) keeps the 09-23 clocks;
- the sweep turns raw text into structure (obligations, closes, news), then lets it go. That is
  thesis 3: keep the lesson, forget the trials.

Search is property 9's lowest-fidelity tier, reached on purpose. The wake, salience and identity
stay memory's, and search never surfaces anything by itself.

One deviation is named (line 12): the sweep writes what a session lived but didn't record, as the
crash-fallback sweep already does. It does so the same night, in the experiencer's words, with the
address. Each mechanism here answers a named failure (line 15).

## 8. Open questions for Mike

1. Read Claude Code's transcripts (b), opt-in, npm install only, kept out of the plugin (rule 1F)?
2. Should the sweep close items itself from night one, or list "may be done" for two weeks first?
3. Should spans be kept until the night has swept them, inside the 14-day ceiling?
