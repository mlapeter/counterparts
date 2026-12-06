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
- **The fence, for every source** (`fenced`): a session whose folder the caller's `allow`
  refuses is neither listed nor read. The rules behind `allow` (folder off, paused or
  observer; observer stance; a folder this store never captured) are the caller's.
- **Stable order.** `turns` come in `seq` order; `seq` is stable across reads, so a reader
  can resume after the last `seq` it took. `sessions` come oldest first.
- **Reads only.** A source never writes, and holds no copy of its own.

## 4. Drops

- No index, no search, no model: those are later lanes, and they read through this.
- No async: the store and the worker read synchronously.
