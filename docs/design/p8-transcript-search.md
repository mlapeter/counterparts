# P8: transcript search under memory (design note)

Status: design for review, 2026-12-06. Nothing is built. Every number below is a working default.

## Why

We ran one month of our own work through three setups, with the same model and the same locked
questions. Raw search over the transcripts scored 11.5 of 12. Memory plus raw search ("hybrid")
scored 10.5. Memory alone scored 9, or 8 with per-message footnotes on. Hybrid cost about 60% of
raw. Raw won on facts. Memory won on the long view, on identity, and on cost per turn over a
workday. In a separate personal-question test, a hybrid stand-in was the cheapest setup ($0.72
against memory's $0.78 and raw's $2.00 over a workday) and kept its identity.

Both tests failed in the same place. **Memory goes stale, and a model that has memory trusts it
when it looks complete.** Hybrid searched the logs only when memory felt thin. So it repeated
memory's stale open-items list. It advised on a release that had been re-cut. It missed a dated
deadline that raw search found three times.

We looked at that folder's open items in a copy of the store. The stale ones fell into two
groups:

- **(A) The news never reached memory.** For example, a PR was merged upstream and only a
  session's log showed it.
- **(B) The news did reach memory, in other words.** For example, "GM3 passed" sat beside an open
  "GM3 probe waits". The write-time hint (`close-hint.ts`) matches only versions and same-repo PR
  numbers, so it never listed them.

Where the hint does fire, it works: it listed matches on 25 writes, and 14 closes followed. The
night's own rule (`open-close.ts`, release-supersedes) is exact and narrow by design.

The conclusions:

- **Settling on news is mostly a night job over the day's raw text.** It can't rely on a session
  choosing to write the news down.
- **"What's open" answers must check the log by construction,** not because the model chose to.

## 1. Sources

A core interface, `TranscriptSource`, in a new module `core/transcripts/` ("the diary on the
shelf"). It has three methods:

- `sessions(range)`;
- `turns(session, from, to)`, which returns `{session, seq, at, who: owner|me, text}`;
- `changedSince(mark)`.

Core knows no host.

- **(a) Counterparts' own spans** (`remember/spans.ts`). These ship first and work on every
  hooked host (Claude Code, Codex). What they really give:
  - one joined slice per turn-end, with host text mixed in;
  - nothing after a session's last Stop;
  - about 3 days of text after a write-up, and never more than 14 days.

  The reader strips host text the way `handoff/last-exchange.ts#ownerWords` does. That window is
  enough for the nightly sweep (§3), but too short for month-scale questions.
- **(b) The host's own transcripts, read-only,** through `adapters/claude-code/`. These are the
  `~/.claude/projects/<cwd-slug>/<session>.jsonl` files, top-level only, with subagent sidechains
  skipped. They are classified by the existing `parseTranscript`. Only text from `conversation`
  and the assistant is kept. `injected`, `tool`, `file`, `image`, `foreign`, `ritual`, `dream`,
  `plumbing`, `isMeta` and compaction lines are dropped. The reader then removes, as the
  raw-vs-memory harness does:
  - leftover `<system-reminder>` blocks;
  - `<!-- counterparts:` blocks;
  - "Quietly available" blocks;
  - `[mem_…]` footnote lines;
  - task-notification and slash-command echoes.

  Every `mcp__counterparts__*` call and result is tool traffic and is already gone. A test proves
  none of these markers is left anywhere in an indexed fixture.

  When the host deletes a file, its rows go at the next refresh. The index never outlives the
  host's own retention.

  **This reverses a standing choice.** Since 10-11/10-12 nothing in the package opens
  `~/.claude/projects`. That change was made for the plugin directory's rule 1F (no extracting
  the host's chat history). So (b) is **off by default**, switched on by the owner per install,
  and left out of the plugin build unless that review says otherwise (open question 1).
- **When both sources hold a session,** (b) wins: it has turn granularity and the tail after the
  last Stop.
- **Hosted (claude.ai, ChatGPT, Gemini) gets none of the search.** Those hosts give us no
  transcript, and their sessions capture no conversation spans. They get "last confirmed" and the
  check-before-advising line (§4). Hosted nights are not built yet (hosted decision 6).

## 2. Index

- **Engine.** SQLite FTS5 with the porter tokenizer, in its own file at
  `<dataDir>/cache/transcripts.sqlite`. It sits in the cache box, so it is never backed up,
  never exported, and rebuildable.
  - `store/cache.ts` avoids FTS5 on purpose, because the two runtimes don't promise it. We probed
    it today: FTS5 with porter works on bun, Node 22.23 and Node 24.22 (macOS). Node 22.15 and
    Linux are not checked yet.
  - The difference is acceptable here. A runtime without FTS5 makes transcript search report
    itself unavailable, with a doctor line. Nothing in recall's ranking changes, and the nightly
    sweep (§3) needs no index at all.
  - We are not writing a second engine.
- **Tables.**
  - `sessions(id, folder, source, started, ended)`;
  - `turns(session, seq, at, who, text)`;
  - an `fts5` table over `turns.text`;
  - `files(path, size, mtime, offset)`.
- **Refresh.** Transcript files are append-only, so a refresh reads from the stored offset. If a
  file shrinks or changes its inode, it is re-read whole. A refresh runs in three places:
  - in the background worker after each boundary, for that session;
  - at query time, for this folder's newest files, capped at 150 ms (the rest waits for the next
    query);
  - at night, for everything.
- **Secrets.** Text goes through `encode/secrets.ts#redactSecrets` before it is indexed.
- **Scope.**
  - Only folders whose setting (`scopes.ts`) is `on` are indexed. Observer, off and paused folders
    are never read, and a folder switched off is purged at the next refresh.
  - A query searches this folder (and its project join) by default. `everywhere: true` searches
    every `on` folder, and each hit is labelled with its folder.
  - Search is given only to the owner's session, as `last exchange` is today.
- **Size.** (b) is indexed back at most `transcripts.maxDays` (default 90, even when the host
  keeps longer). The whole file is capped at 200 MB, and the oldest sessions go first. Our busiest
  folder's month came to about 3.5M characters after stripping, so the cap is generous.

## 3. Surfaces, the nightly sweep first

**3.1 The nightly sweep (the primary mechanism).** This is a new child of the existing night run,
placed after the dream and before the reflection, so the reflection sees what it wrote. It uses
the same model and the same budget accounting. It reads the spans written since the last sweep
(source (a); (b) as well where it is on), folder by folder, for `on` folders only.

- **Pre-filter (deterministic, no model).** The sweep keeps only short windows (a turn on each
  side) of two kinds:
  - windows with a calendar date or a deadline phrase, read by `time.ts` and `recall/time-ask.ts`
    ("by Dec 15", "before the end of the month", "due");
  - windows where a done verb (merged, released, published, passed, sent, answered, deleted,
    cancelled) sits beside a **subject key** of a live open or state memory. Subject keys are:
    - a version;
    - a repo-qualified PR (`org/repo#7`, or a PR URL);
    - a card number;
    - a code name made of capitals and digits (GM3, WARM1);
    - an `mem_…` id;
    - the item's `settlesWhen` terms.

  Windows are capped at 40 a night and 24 KB, the newest first.
- **The child returns three lists.** Each entry must carry a quote that the code then finds,
  word for word, in the window. An entry whose quote isn't found is dropped.
  1. `obligations`: new open items with a date, a folder and who owes them.
  2. `closes`: open items the window shows are done.
  3. `news`: state memories the window shows have changed.
- **Writing.** Obligations are written as ordinary open memories:
  - `unresolved: true`, with an `eventDate`, and `settlesWhen` when the window names one;
  - `said_by` set to the speaker, and source `night-sweep`;
  - the quote and the session address in the body, so the proof outlives the span.

  They then appear in the wake's Coming up and Still open, under the existing raise, back-off
  and park rules (`owner-waits.ts`).
- **Dedupe.**
  - No write when an open item or a reminder has the same date and a similar text, using the
    write-time near-duplicate check (the nearest few live memories).
  - No write when the same session already wrote it.
  - No write when its key (a hash of the quote and the date) is in the sweep's ledger. That
    ledger includes items the owner closed or removed, so a dismissed item never comes back from
    the same words.
- **Against flooding.**
  - At most 3 new obligations per folder a night, and 6 in all.
  - Obligations come only from the owner's own words, or from my words stating the owner's
    obligation.
  - The date must be within 60 days, or there must be an explicit deadline word.
  - Never from tool output or another seat's private plan.
  - The morning share counts what the sweep wrote, with ids.
- **Closing.**
  - `closes` and `news` go through the existing settle doors.
  - An open item is closed with `closeThread`, rule `news-in-log`, and `threadClosedBy` carries
    `{by: "night", quote, address}`.
  - A state memory is settled `changed` (labelled "earlier") under a short news memory the sweep
    writes ("PR org/repo#7 merged, 12-01, seen in session ab12cd34"). That way the news itself
    survives span deletion, and the existing labels and `interference.ts` handle the rest.
  - The same refusals as today apply: never a check item, a protected row, a problem ("fix",
    "broke"), or an item the owner reopened.
  - An `asked` item closes only when the quote is the owner's own words answering it. Otherwise
    it goes to `mayBeDone`.
  - At most 8 closes a night. Each is listed in the share and can be undone with the reflect
    tool's `reopen`.
  - An item the sweep itself opened closes the same way. Its `settlesWhen` is the first thing
    the pre-filter keys on.
- **Retention.** A session's spans are kept until the sweep has read them, within the 14-day
  ceiling. This is another "owes", like the write-up, not a change to the clocks
  (open question 3).
- **When the night is off.** The pre-filter still runs in the worker. Its findings are listed
  under `recall "still open"` as "found in the log, not kept", and nothing is written.

**3.2 Search, as a recall mode.**

- `recall {mode: "transcripts", question, from?, to?, who?, everywhere?}` returns ranked
  snippets. Each has an address `log:ab12cd34#412`, a local time and who spoke. The default is 20
  hits (at most 50), 32-token snippets and 12 KB in total.
- `recall {handle: "log:ab12cd34#400-430"}` reads a window, at most 40 turns or 24 KB.
- `mode: "transcripts"` with no question lists sessions in the given range.
- There is no SQL tool. The raw arm's SQL calls were mostly date listing, which `from`/`to`
  covers.
- This is one door rather than a new tool, because the hybrid side used recall freely and a
  result can point into the log. Lab should test a separate tool if the mode goes unused.
- The mode is listed only by a server whose host has a source.

**3.3 The second line on "what's open" (automatic, not chosen by the model).** The `still open`
and `coming up` handles, a routed `asksStillOpen` question, and a facts question with a forward
time window ("anything before the end of the month?") all run the search themselves:

- for each listed item, its subject keys plus done verbs, after its last confirmation;
- for the window, date phrases not already in memory.

The answer then carries `news since: "<quote>" (log:…, 12-01)` under an item, at most 8 such
lines a page and 300 bytes each, plus a short "From the log, not in memory" block. This puts the
signal in the result, where the evidence says it has to be. It works on source (a) alone, for the
last few days.

**3.4 Per-message hint: none.** Footnotes didn't help on these questions, and raw search on every
turn costs several times memory's tokens.

**3.5 Outside trace (flag only).** About once a week, the reflection is given each self-page claim
with a count of supporting log turns and two snippets. It may flag a claim as "ahead of the
record" in its share. It never edits the page. This runs only with (b), because three days of
spans can't support or contradict a page.

## 4. Staleness fixes

- **(i) Settle on news** happens in three places:
  - **at night,** the primary place (§3.1);
  - **at write time,** where `close-hint.ts` gains the repo-qualified PR and code-name keys, so a
    PR in another repo and "GM3 passed" match. It still only lists matches, and the writer
    decides;
  - **at read time,** as "news since" (§3.3).

  False closes are held off by four things:
  - exact subject keys;
  - a done verb beside the key (`interference.ts#subjectKeys` "done" reading, which already
    refuses plans and negation);
  - a quote that must be found word for word;
  - the existing refusals and the undo.
- **(ii) "Last confirmed."** This is the latest authored write about the item: its birth, an
  `updates` revision, a settle, or the owner's answer. It is read from the item's version history
  (no store-format change). It is **not** `touchedDay`, which counts recall and quoting, so
  reading a stale item would make it look fresh. It appears:
  - in Still open, in place of today's age, as `(confirmed 12-02)`;
  - on recall facts rows about work state;
  - on `still open` lines.
- **(iii) Check before advising.** One line goes in the recall tool's guidance and above Still
  open: "Before reporting the state of open work or recommending a step, check the log since its
  last confirmation (recall mode transcripts)." It is a backstop. §3.3 does the work.

## 5. Retention and privacy

- The 09-23 ruling stands: spans are deleted 3 days after the write-up, with a 14-day ceiling.
  Only the swept-before-delete hold in §3.1 is added. Keeping raw text longer (option c) is the
  owner's later call, after (a) and (b) show their worth.
- The owner sees and sets four things, under `counterparts doctor` and the dashboard's Health
  page:
  - `transcripts.host` (off by default);
  - `transcripts.maxDays`;
  - the nightly sweep's switch (on, following dreaming);
  - the index size, with a "drop index" action.
- The index and the sweep's windows stay on this machine. They are never backed up, exported,
  synced, or served by the remote or hosted connector. Like any recall result, a hit is shown to
  the session's own model.
- Nothing in this note reaches hosted.

## 6. Lanes

Each lane is one PR. Each has a test through the real door: MCP `recall`, or the night run's
entry point, on a temp store. Each also has a Lab check with the raw-vs-memory harness
(`run_arm.sh`, same isolation, frozen inputs, new arms on the branch).

1. **Nightly sweep (§3.1), with "last confirmed" (§4 ii) and the wider close-hint keys.**
   - Test: capture fixture spans that hold "org/repo#7 merged" and "pay by the 15th", then run
     the night. `recall "still open"` shows the open PR item closed, with its quote. The deadline
     appears under Coming up, and a second night writes nothing new.
   - Lab: q09, the "anything before month end" question, and the PR-merged state question. The
     target is zero stale items and the deadline present.
2. **The index and the recall mode over spans (§2, §3.2), plus the automatic second line
   (§3.3).**
   - Test: `recall {mode:"transcripts"}` and `handle log:…` through MCP. The fixture is seeded
     with every injected-text marker, and none appears in a result.
   - Lab: the hybrid arm with only Counterparts' own tools. Compare the score and cost with run 1
     (hybrid 10.5, $2.69).
3. **The Claude Code host source, opt-in (§1 b).** Waits on open question 1.
   - Test: a fixture `projects/` directory. Off means nothing is opened. On means it is indexed.
     A deleted file means its rows are gone. An off folder is never read.
   - Lab: the full month question set. The target is hybrid at or above raw's 11.5, at less than
     raw's cost.
4. **Check-before-advising line (§4 iii) and the outside trace (§3.5).**
   - Test: the line is present in the wake and the recall guidance. A reflection fixture flags a
     claim and leaves the page unchanged.
   - Lab: the self and identity questions. The target is that identity is unchanged and the flags
     are sensible.

## 7. Two checks

**Human memory.** People don't keep transcripts. They keep diaries, receipts and email, and they
look them up when a fact matters or might have changed. That is §3.2 and §3.3. The nightly sweep
is sleep's replay of the day's raw trace into lasting memory before the trace fades, so the
detail survives as structure. Settling on news is reconsolidation: a memory recalled beside new
evidence gets rewritten. A new obligation becomes a prospective-memory cue for the day it falls
due.

**Constitution.** Thesis 1 says everyone stores the transcripts and the signal is in the
structure. P8 adds no transcript store:

- (b) indexes what the host already keeps, and forgets when the host forgets;
- (a) keeps the 09-23 clocks;
- the sweep's job is to turn raw text into structure (open items, closes, news) and then let the
  raw text go. That is thesis 3: keep the lesson, forget the trials.

Search sits under memory, as property 9's lowest-fidelity tier, reached on purpose:

- the wake, salience and identity are still memory's;
- search never ranks or surfaces anything on its own;
- what the sweep writes lives under memory's rules.

One deviation is named (line 12): the sweep writes what a session lived but didn't write down, as
the crash-fallback sweep already does. The defence is that it writes the same night, in the
experiencer's own words, with the address. Complexity is earned (line 15), because every
mechanism here answers a named failure above.

## 8. Open questions for Mike

1. Should Counterparts read Claude Code's own transcripts (source b): opt-in, npm install only,
   and left out of the plugin build because of rule 1F?
2. Should the nightly sweep close items on its own from the first night, or only list them as
   "may be done" for the first two weeks?
3. Should a session's spans be kept until the night has swept them (inside the 14-day ceiling)?
