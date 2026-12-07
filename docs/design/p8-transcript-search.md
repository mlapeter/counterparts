# P8: transcript search under memory (as built)

Status: built, 2026-12-06/07. Lanes W, A, H and H2 are on master; lanes S (#961) and S2 (#965) are on
`feat/p8-transcript-search`. Every number here is a working default. The details live in the module
CONTRACTs: `src/core/transcripts/`, `src/adapters/claude-code/` ("Claude Code's own transcripts, read for
search") and `src/adapters/mcp/` (§6h).

## Why

We ran a month of our own work through three setups. Raw transcript search scored 11.5 of 12, memory plus
raw search 10.5 (at about 60% of raw's cost), and memory alone 9. Each is one run, so read it as a
direction, not proof. The failure we could fix was staleness: memory goes stale, and a model holding memory
trusts it when it looks complete. P8 adds a dated, verbatim second source that is reached on purpose, and
makes the age of what memory holds visible.

## What shipped

1. **Dated things asked for at the source (lane W).** The hand-back and write-up asks tell the model to save
   any dated thing the person must do, or was told to do, as its own dated memory, not as a sentence inside
   another one. A bare "ok" to someone else's ask is not the owner's words (`core/date-hint.ts`, the write-up
   rule).
2. **"Updated", not "confirmed" (lane A).** Still open, Coming up and facts answers show `updated <day>`: the
   day anyone last wrote the item (`core/updated.ts`). It is not a check that the item still holds. Lane A
   also built the host-free source interface (`core/transcripts/index.ts`).
3. **Unconfirmed reminders say so (lanes H, H2).** A dated item the assistant inferred shows "unconfirmed"
   until the owner confirms it. Restating or editing it doesn't clear the mark.
4. **Search on demand (lane S).** `recall` gains mode `"transcripts"` (ranked, dated snippets labelled as log
   text). The handle `"transcripts"` lists past sessions and `"log:<session>#a-b"` reads a stretch of one.
   The newer statement wins, whichever side holds it, and a hit says when a newer memory mentions its
   subject (a word-overlap guess, labelled as one). It is offered only to Claude Code clients. The wake
   carries one check-before-advising line where an index exists. The search entry point (`searchLogs`) has
   no surface of its own, so an unasked trigger can call it later; nothing calls it unasked today.
5. **Two sources.** (a) Counterparts' own span buffer. (b) Claude Code's own `.jsonl` transcripts, read-only.
   Mike decided 12-06 16:39 that (b) is on by default on the npm install, read only after a one-time notice,
   off in every plugin build (`PLUGIN_READS_HOST_TRANSCRIPTS`, rule 1F still open), and off on request
   (`counterparts transcripts --off`).
6. **The boundary (lanes S, S2).**
   - A folder is searched only if it is captured, on, and not paused or observer. A session is searched only
     if it left a boundary in this store.
   - Per turn: a stretch of Claude Code's file (from one entry that makes the model answer to the next) is
     indexed only up to the last Stop this store recorded inside it. The Stop hook writes those only while the
     folder is on. A session Claude Code's file holds is never answered from its spans.
   - **What this does not yet catch, plainly.** A prompt typed while paused whose Stop lands after a resume
     (the straddle) is still indexed: Stop-only evidence can't tell it apart. Mike decided 12-07 it is
     refused. That needs a prompt-time "memory was on" marker, which capture adds in PC1; this reader adopts
     it then, and until then the Stop rule is a stopgap. Capture itself also deposits paused turns into
     spans at the first boundary after a resume (the capture gap PC1 closes); on a spans-only install (the
     plugin, or Claude Code's files off) search can answer those turns.
   - Each turn's working directory is checked again at every answer.
   - A search sees its own project: a git repository with its worktrees, or else the folder exactly. The
     home folder sees only itself. Every folder is searched only with the owner's `"everywhere": true`.
7. **Who said it.** Each hit is labelled "from you" (only where Claude Code says a person sent it,
   `origin.kind: "human"`), "user turn (unverified)", "pasted, or long enough to be", or "another session's or
   agent's message (not the person)". Never "you typed this": a census of real transcripts (12-07) found
   pastes are mostly plain text inside the person's own turn, and the paste tag appeared twice in 504,669
   lines, so paste labelling rarely fires; only length marks a turn as possibly pasted.
8. **What never enters the index.** Our own injected text, tool output and thinking stay out. Secrets are
   redacted (`redactSecrets`, plus card numbers and US SSNs in the log index).
9. **Retention.**
   - The index (`<dataDir>/cache/transcripts.sqlite`, SQLite FTS5) is a rebuildable copy that never
     outlives its source: span rows go with their span, and a file's rows go when Claude Code deletes it.
   - **For Claude Code's own text, retention follows the host, not the 09-23 three-day rule** (Mike, 12-06
     16:39 and 12-07 06:48). A session stays searchable exactly as long as Claude Code keeps its transcript
     file; when Claude Code's own cleanup deletes it, its rows go. None of Claude Code's settings are read,
     and Counterparts has no day count of its own.
   - The owner's strikes and `counterparts delete conversation-text` still win, from both sources. The
     delete command says the words stay in Claude Code's own files until its cleanup deletes them.
   - The whole file is capped at 200 MB, newest sessions kept. Nothing in the index is backed up, exported,
     synced or served by the remote or hosted connector.
10. **No FTS5, no search.** A runtime without FTS5 (Node 22.15 on Linux) answers "search unavailable", and
    doctor says so.

Hosted users (claude.ai, ChatGPT, Gemini) get the staleness labels but no search: they hand us no transcript.

## Tried and dropped

- **The nightly sweep** (a night pass reading the day's transcripts and writing obligations, closes and news
  as memories). Measured first: it caught 0.32 and 0.42 of known dated obligations against a 0.8 target.
  About ten of the misses were already in memory, buried in other memories, and the never-saved ones were
  cheaper to ask for at the source (lane W). As a writer it added about one owner-worded item in five days
  and opened a large injection surface.
- **The H0 freshness clause** (a wake line saying a session ran on past its handoff). In a count of 95 real
  handoffs, 82 sessions ran 15+ minutes past theirs, so the "only with cause" rule would fire nearly always.
  Lab's per-opener count was a wash: 2 better, 1 worse, 4 unchanged. `core/handoff/after.ts` stays as an
  unrendered helper.
- **A forced first-turn search** (one automatic folder-scoped search spliced into the first turn). It made no
  detectable difference: −0.01 ± 0.26 overall, and +0.16 ± 0.41 on the openers the model hadn't searched,
  where raw stayed +0.61 ahead. Search stays on demand.

Not built and not planned for now: promoting buried dates at night (lane P), "may be done" news per open
item (lane N), and the weekly outside trace.

## Two checks

- **Human memory.** People keep diaries and check them when a fact may have changed. Search is that diary,
  read on purpose, and it fades when the host's copy does.
- **Constitution.** Search is the lowest-fidelity tier, reached on purpose (property 9). The wake, salience
  and identity stay memory's. The index is a copy that never outlives its source, not a transcript store of
  our own (thesis 1). Named deviation (line 12): a person can't search their day word for word, and this
  can while the host keeps it.

Code comments cite sections of the full design note (§1-§8, Appendices A and B). That text is in this file's
git history before lane S2 (`git log -- docs/design/p8-transcript-search.md`).
