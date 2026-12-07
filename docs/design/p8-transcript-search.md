# P8: transcript search under memory (as built)

Status: built, 2026-12-06/07. Lanes W, A, H and H2 are on master; lanes S (#961), S2 (#965) and S3 are on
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
6. **The boundary (lanes S, S2, S3).**
   - A folder is searched only if it is captured, on, and not paused or observer. A session is searched only
     if it left a boundary in this store.
   - **Per prompt (lane S3, PC1's rule).** A stretch of Claude Code's file (one typed prompt to the next, cut
     as capture cuts it) is indexed only when PC1's on-marker vouches for its prompt, by capture's own
     matcher. UserPromptSubmit writes a marker only while the folder is on. So a prompt typed while paused is
     refused whenever its Stop lands (the straddle, Mike 12-07), a `!` line is refused with what rides with
     it, and a prompt absorbed mid-turn rides with its turn. No Stop is needed: a marked turn is answered
     while it runs, though not to its own session: a session's running stretch (after its last Stop) is not
     a hit of its own search, so a person's question doesn't find itself. A marked session Claude Code's file
     holds is never answered from its spans.
   - **From this version on.** A Claude Code file from before the store's first marker has none and is
     refused; the one-time notice and doctor say search covers sessions "from this version on", and doctor
     names the day. Such a session is answered from its spans instead, under the Stop-only rule capture kept
     them by (ROADMAP Q2b); they age out in three days. A session that began before the cut and went on after
     it is answered from its file, so its pre-cut part is in neither. Lightly held: reversible, and three days
     of logs did as well as thirty in the harness (n=51).
   - **Closed by PC1 and S3.** The straddle; capture depositing into spans, at the first boundary after, the
     turns typed while paused or after `cd` into an off subfolder (the capture gap), and with it search
     answering those turns on a spans-only install (the plugin, Claude Code's files off, or the npm install
     before its one-time notice).
   - **What remains, plainly.**
     - Host-started turns (a hand-back, a task notification, another agent's message, a continuation, a
       scheduled wakeup) are no start and ride the stretch before them, in search as in capture. One that
       starts a model turn while paused rides the on stretch before it. PC2 revisits them.
     - After a resume, the model can write about paused text it can still see (`remember`, `session_end`):
       authorship, not capture.
     - On the spans side, a folder set to observer after its turns were captured, and a marked turn whose
       work wandered into an off subfolder, stay in spans (they need a cwd per span, a store change). With
       Claude Code's files on, each turn's own working directory is checked again at every answer, so search
       refuses both there.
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
