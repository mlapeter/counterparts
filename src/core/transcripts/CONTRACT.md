# `transcripts/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

Status: the interface (P8 lane A, 2026-12-06), and since lane S the same day the search
index (`search.ts`), source (a) over the span buffer (`spans-source.ts`) and the rule for
what never enters a log (`strip.ts`). Source (b), Claude Code's `.jsonl` files, is written
beside its host (`adapters/claude-code/host-transcripts.ts`). The design is
`docs/design/p8-transcript-search.md`; every signature here is a working default.

## 1. Purpose

Hand a host's raw conversation to its readers, without knowing the host: the search index
(incremental reads from a resume point) and the `log:` window (a stretch of one session). A
source is Counterparts' own spans (a) or Claude Code's `.jsonl` files (b: on by default on the
npm install after a one-time notice, off in the plugin builds; Mike, 12-06 16:39), each an
implementation written beside its host. A nightly sweep over the same interface was measured
and dropped (`docs/design/p8-transcript-search.md`, "Tried and dropped").

## 2. Brain analog

**The raw trace before consolidation.** What was lived, word for word, while it lasts. The
index is a diary checked on purpose.
**Named deviation** (constitution 12): a person can't search their own day word for word.
The trace here is searchable while it lives, and is never memory: it outlives nothing it
was read from (P8 §5).

## 3. Guarantees

- **No host.** Nothing here imports an adapter or names a host's path or format. A turn
  arrives with its host text already stripped by its source.
- **The fence, for every source** (`fenced`): a session the caller's `allow` refuses is
  neither listed, found nor read. `allow` sees the whole session (id, source, folder). The
  rules behind it (folder off, paused or observer; observer stance; a session or folder this
  store never captured) are the caller's. A read through the fence looks up one session
  (`session(id)`), never lists them all.
- **Stable order, seqs with gaps.** `turns` come in `seq` order; a turn's `seq` is stable
  across reads but seqs **may have gaps** (a dropped turn, host text stripped away). So a
  window is a seq range (`fromSeq`..`toSeq`, both inclusive), never a count: `log:s#a-b`
  reads `{fromSeq: a, toSeq: b}`, and the index resumes at its last seq + 1. `limit` is
  only a cap. `sessions` come oldest first.
- **Reads only.** A source never writes, and holds no copy of its own.
- **A change token and a cursor, optional** (lane S): a session may carry `mark` (the
  same mark means nothing changed, so an index skips it) and a source may offer
  `readFrom(session, cursor)` (the turns after an opaque cursor it handed back, and
  whether to start over). Source (b) has both; source (a) has a mark and is read whole
  when it changes (a span-backed session is small, and a struck span must leave).
- **The index never outlives its source** (`search.ts`, §5, review B4). Each refresh
  lists what the sources hold now; a session no longer listed (struck, deleted, fenced
  out) loses its rows in that refresh. The index has no age of its own (lane S2): a caller
  may pass `maxAgeMs` (none does today), and source (b)'s rows go when its file does; the
  file is capped at 200 MB, oldest sessions first. It
  lives in `<dataDir>/cache/transcripts.sqlite`, which is never backed up or exported.
- **Retention of Claude Code's own text follows the host's setting, not the 09-23
  three-day rule** (Mike, 12-06 16:39 and 12-07 06:48): a session from source (b) stays
  searchable exactly as long as Claude Code keeps its file, and goes when the file does
  (no setting is read). Source (a) rows go with their spans, on the three-day clock; a
  session Claude Code's file holds is not answered from its spans at all.
- **The owner's deletes, for every source** (lane S review): `Exclusion`, the stretches the
  owner's strikes named and the delete-all moment; a turn in either is neither indexed nor
  answered, from any source, and rows already there go at the next refresh whatever the clock.
- **Whose words** (`said`): typed, unverified, pasted, or `agent` (another session's or
  agent's message the host delivered as a user turn), on every person's turn. A search
  for the person's words (`who: "owner"`) returns typed and unverified turns only.
- **Per turn, at every read** (lane S2): a turn may carry the working directory it was
  said in (`cwd`); the index keeps it and the caller's folder rule (`allowCwd`) refuses a
  turn per row at every search, window and listing, not only at index time. A source may
  keep back the last stretch of a session (`ResumedRead.held`): it is read again at the
  next refresh and not counted as waiting.
- **Memory was on when it was typed** (lane S3): which of a host's turns a source hands
  over is the source's rule, written beside its host. Claude Code's (b) hands over a prompt's
  stretch only when PC1's on-marker vouches for it (`adapters/claude-code/CONTRACT.md`);
  source (a) hands over spans, which exist only where capture's gate passed them.
- **The fence twice** (lane S): the index is handed the caller's fence again at every
  read, so a folder switched off after it was indexed is not answered.
- **One engine.** SQLite FTS5 with porter; a runtime without FTS5 gets
  `fts5-unavailable` and the surface says "search unavailable". Every text crosses
  `redactSecrets`, then `strip.ts#redactLogExtras` (card numbers by Luhn, US SSNs; lane
  S2), before it is written. Since 2026-12-22 `redactSecrets` takes both itself, more
  narrowly; the second pass stays, being looser, over a search copy nothing is lost from.
- **Our words never enter** (`strip.ts`): a turn carrying one of this memory's markers
  is dropped whole (unless its source says a person typed it: then only the injected text
  is cut, lane S2), `<system-reminder>` blocks and footnote lines are cut, as the
  raw-vs-memory harness's `build_corpus.py` did.

## 4. Drops

- No model, and no nightly sweep (measured and dropped, 12-06).
- No async: the store and the worker read synchronously.
- The opaque cursor the review of #958 anticipated is `readFrom` (lane S): source (b)
  resumes at a byte offset and never passes a partial last line.
