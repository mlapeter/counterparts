# `transcripts/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

Status: the interface only (P8 lane A, 2026-12-06). No source reads anything real yet; the
design is `docs/design/p8-transcript-search.md`, and every signature here is a working
default the readers that come next may change.

## 1. Purpose

Hand a host's raw conversation to the readers P8 plans, without knowing the host: the
nightly sweep (a day's turns), the search index (incremental reads from a resume point) and
the `log:` window (a stretch of one session). A source is Counterparts' own spans (a) or
Claude Code's `.jsonl` files (b, opt-in, waiting on the owner), each an implementation
written beside its host.

## 2. Brain analog

**The raw trace before consolidation.** What was lived, word for word, while it lasts. The
sweep is sleep's replay of it into lasting memory; the index is a diary checked on purpose.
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

## 4. Drops

- No index, no search, no model: those are later lanes, and they read through this.
- No async: the store and the worker read synchronously.
- No opaque cursor yet. Source (b) resuming by seq may re-read a file from its start on
  each refresh; if that costs too much, a per-session cursor the source hands back is the
  likely change (review of #958). A working default, revisited when lane 3 builds (b).
