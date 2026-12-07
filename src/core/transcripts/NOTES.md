# `transcripts/` — NOTES

What the build learned. Newest last.

## 2026-12-06 — lane S: the index, source (a), the measurements

- **Porter is porter.** FTS5's porter stems `deployments` to `deploy` and `deploy` to
  `deploi`, so a one-word search can miss its own plural. Questions are searched as an
  OR of their words (bm25 ranks more matched words higher); a model that writes FTS5
  syntax (`"exact phrase"`, `deploy*`) has it tried as written first.
- **A session two sources hold is answered by the first source in the list** (Claude
  Code's file is fuller than its spans: it holds what was said after the last Stop) once
  that source has it up to date; until then the later source's rows stand in, and they go
  when the first catches up. Removals run before the clock: a cursorless session whose
  mark changed (a struck span) loses its rows even when the refresh has no time left.
- **Source (a)'s turns** are one span each: the person's slice read through
  `handoff/last-exchange.ts#ownerWords`, the reply through `stripBoilerplate` and
  `redactSecrets`. `seq` is `2 × from` (+1 for the reply), so a window reads in order.
  A session id under two scopes is read under the first only.
- **A synthetic month** (`tools/bench/transcript-index.ts`, bun, M-series laptop,
  12-06): 30 days, 10 folders, 300 sessions, 443 MB of `.jsonl` (tool results and
  thinking included) → 70,062 kept turns, a 62.3 MB index. A cold full refresh took
  22.3-22.9 s; with nothing new, a refresh took 17-45 ms (it lists the files and reads each
  head for its folder); after three sessions grew, 36 ms; a query-time refresh on an
  empty index stopped at its 150 ms budget with 2 sessions read and 298 counted
  pending; a search took 91-178 ms (an OR of words every synthetic turn holds: the worst case). The worker's 3 s budget a run
  means a first month comes in over about ten turn-ends.
- **The plugin bundle's file count moves with import edges.** An import from a module
  the hook, doctor and the console all reach to the sources and the fence promoted a
  doctor module to an entry and split six shared chunks (directory flavor 438 → 445,
  over its 440 margin). The switch, keys and words moved to a light leaf
  (`adapters/transcripts-switch.ts`), and the FTS5 probe and the counts doctor reads to the
  import-free `index.ts`: 439. It stays fragile: ten lines more in a chunk near the 240 KB
  split line promoted a module and took it to 442 once.
- **FTS5 by runtime** (node smoke on CI and local, 12-06/07): present on bun (macOS and
  Linux), Node 24.22 (Linux, macOS) and Node 22.23 (macOS); **absent on Node 22.15 Linux**,
  where recall answers "search unavailable" and doctor's line is amber. Windows unmeasured.
- **Claude Code's file is read only for a session that left a boundary in this store**
  (`adapters/transcripts.ts#livedSessions`), on top of the folder rule: a session run in a
  captured folder under observer stance or a project's own configuration leaves none, nor
  does history from before Counterparts was there. Boundary records are not struck by
  retention.

## 2026-12-06 — the review of #961

- **Owner deletes, both sources.** An owner's strike record names `windows` (session, previous
  capture, this capture]; a span covers the turns since its session's previous capture, and the
  Stop comes after them, so the stretch holds the struck words in Claude Code's file too. The
  delete-all moment is a store meta key. Both are applied at every refresh before any read and
  again at every answer. Retention strikes name no windows: those copies go when Claude Code deletes the file
  (lane S2; `maxDays` was removed).
- **The fence in the query.** Fetching the top N across all folders and filtering after gave a
  false "no match" in a small folder beside a busy one (200 better-ranked sessions elsewhere).
  The allowed sessions now go into a temporary table the search joins.
- **Heads remembered.** A refresh read the first 64 KB of every file to learn its folder; the
  index now keeps (path, inode, size, folder, first moment) and a source reuses it.
- **"This folder" is exact**: a session started in a home folder no longer searches every project.
- **The size cap never fired until the review round**: `liveBytes` read `PRAGMA page_count` as
  `.n` and got 0. Fixed; at the cap the newest sessions are kept (older unread sessions are
  skipped, not counted as waiting), with hysteresis (stop reading older ones at 90%, trim to
  80% once past 100%) so a full index doesn't read and drop the same sessions each refresh.
- **Cold start at scale** (`bench --sessions-per-day 50 --turns 220`, 12-06): 1,500 files,
  3.7 GB of `.jsonl` over 30 days. The first query on an empty index took 476 ms (the listing
  and 1,500 file heads, before its 150 ms of reading; it read none and said 1,500 waiting).
  The worker filled the index in 21 runs of 3 s (62.5 s of work, spread over 21 turn-ends) to
  the cap: 492 newest sessions, 192,214 turns, 180 MB. After that, a refresh with nothing new
  took 29 ms (heads remembered), three grown sessions 39 ms, a search 283 ms (worst case:
  words every synthetic turn holds). The synthetic text is far denser than real use (a real
  month of one folder indexed to 7 MB), but on a store this size the cap binds at roughly the
  newest ten days.

## 2026-12-07 — lane S2: safety

- **There is no pause record to reuse.** The scope registry keeps each folder's current mode and
  `since` only; `setScope` overwrites it, so a pause that ended leaves no trace there. The record
  that memory was on for a turn is the span buffer's turn-end boundaries: the Stop hook writes one
  per answered prompt only while the folder is on (off and paused return before a store opens;
  observer stands down before the boundary), they are never struck, and they outlive any cleanup
  period. Per-prompt store events were the other candidate; they are pruned on a short window.
- **Capture has the same gap, and this lane does not fix it.** A session paused mid-way and resumed
  captures the paused turns into its spans at the first Stop after the resume (the cursor never
  moved while paused; `sealJoinedLate` only seals a session with no record). Reproduced on a temp
  store through the adapter's Stop hook: spans-only search finds the paused words. With Claude
  Code's files on, a session the file source can see is never answered from its spans (fix round
  of #965, B3), so the per-turn rule decides alone. On a spans-only install (the plugin build, or transcripts off) they are, and they reach the
  night's write-up as well. A capture-side fix (seal the cursor at the first boundary after a pause)
  belongs to `remember/` and the hook, not here.
- **Cost of the per-turn check**, `tools/bench/transcript-index.ts` with turn-ends ten seconds after
  each prompt (bun, M-series laptop, 12-07). 300 sessions, 443 MB: the cold fill took 27.3 s of
  worker time (22.3-22.9 s before), a search 80-117 ms (the per-row folder check adds about 30 ms
  of `SELECT DISTINCT cwd`). 1,500 files, 3.7 GB: the first query 489 ms (476 before), the worker
  filled to the cap in 25 runs, 77.7 s (21 runs, 62.5 s before), nothing new 31 ms, three sessions
  grown 48 ms, a search 341 ms (worst case). An index on `cwd` saved 20 ms a search for 10% more
  file; not taken.
- **The bundle's split line again.** Item 1 took the plugin's doctor chunk 481 bytes over 240 KB,
  which promoted `host-transcripts.ts` to an entry (directory flavor 439 → 444). The hook and the
  console reached that reader only for `projectSlug` and `claudeCodeProjectsDir`; both moved to the
  light leaf (`adapters/transcripts-switch.ts`) and the reader re-exports them: 439 again.
- **Against Lab's shape census of 12-07** (`TRANSCRIPT-SHAPE-CENSUS-1207.md`, 42 real files, shapes
  only): every typed prompt carries `origin.kind: "human"`, so "from you" now needs it (a
  `promptSource` alone is unverified); peer messages (383) outnumber typed prompts (320) and start
  stretches; the paste tag has an `id` and no closing tag and appeared twice in 504,669 lines, so
  paste labels rarely fire; a prompt typed mid-turn exists only as a `queued_command` attachment
  (28) and is read through capture's `queuedPromptOf`; hooks are attachments, never user entries.
  A queued prompt's user entry is stamped after the previous turn's end (299 of 300), so it does
  not cut that turn's Stop out of its stretch; this is reasoned from the census, not measured
  against Stop boundaries. My earlier fixtures that did not match: a `promptSource: "typed"`
  entry with no origin read as typed; a closed `</pasted_content>` tag; a `<cross-session-message>`
  wrapper inside a typed turn (the census saw none; peers came as their own entries).
  Not indexed: a peer message absorbed mid-turn (a `queued_command` with a peer origin, 106).
- **The 200 MB cap is global and oldest-first**, across every folder: a busy folder's new sessions
  can evict a quiet folder's whole history from the index (its files are untouched and come back
  if the busy folder's rows go). Noted, not fixed; a per-folder floor if someone hits it.
