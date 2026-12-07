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
  again at every answer. Retention strikes name no windows: those copies age on `maxDays`.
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
