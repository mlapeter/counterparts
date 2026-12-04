# `handoff/` — interface gaps

Things this module needs from a neighbour and worked around instead of editing. Each entry
names the owner, the workaround now in the code, and what the real fix looks like.

## 1. `store/` has no query by prose meta

**Owner:** `store/` (the same gap `schemas/INTERFACE-GAPS §2` records).
**Needed:** "the handoff row for THIS directory", in one query.
**Have:** `findHandoffRow` lists `{ type: "schema", kind: "place", archived: false }` — the
columns box 2 does index — and then reads prose per row to compare `meta.scope`. It is the
same shape `findSelfPage` uses for `meta.role`, and it is bounded by the number of schema
rows about places, which is a handful in any store anyone has.

**The real fix** is a meta-indexed lookup, which F5 may make cheap when bodies move into
rows. Until then: do not put this call on a hot path. It runs at a boundary
(`liveBlockBytes`, one walk), at a wake (`pointer`) and at a write, and nowhere else.

The "since" line (2026-10-09) meets the same gap for `unresolved`, which lives in the
meta and not in a column: `Store#planCandidates` matches the meta's text loosely
(`"unresolved":true`) beside the `status` column, and `Handoffs#plansSince` confirms each
on the prose it reads anyway.

## 2. `expandHandle` has no scope filter

**Closed 2026-12-04.** `deliberate.ts#expandHandle` takes the asker's folder
(`DeliberateOptions.scope`; the MCP server always passes it) and a handoff left in another
folder answers `handle-unknown`, exactly as an id that does not exist: by id, among `ids`,
and by its exact title (where it is skipped before matches are counted, so two of another
folder's handoffs are not named as a choice). The two folders are compared trimmed, as
strings; `write` stores the meta's folder trimmed, so this agrees with `liveHandoffsFor`, and
a handoff opens in the folder it was left in and in no other. A retired or expired one still
opens there, as before. The owner's console passes no folder and reads every row.

**The updates road, closed the same day (fix round of #945).** A write's `updates` and a
settle's `over` or `holds` are addresses too, and they reached handoffs from any folder: the new
memory took the handoff's title (`titleCarried`), was linked to it (`link-only`), or a held
update showed its words, while a missing `sch_` id answered differently. That made it an
existence check as well. Now a handoff is never one of those addresses, from ANY folder,
its own included, because it is revised only through session_end's `handoff` field:
- `counterpart-sweep.ts#resolveUpdatesFor` leaves a declared handoff unresolved and offers
  none as a content match;
- `revision.ts#applyRevision` answers one `target-unresolvable`;
- `reconsolidation.ts#doorRefusal` answers `unknown-memory` ("There is no memory …"), not
  "a schema row".

Each answer is the one a missing id gets. `retireHandoff` already answered `not-here` for both
and is unchanged.

Tests: `test/handoff-read-scope.test.ts`, through MCP `recall`, `remember` and `session_end`,
each set beside a twin store asked with a missing id. The record of the gap as it stood is
kept below.

**Owner:** `mcp/deliberate.ts`.
**Needed:** a handoff reachable by id from the directory it belongs to, and only there.
**Have:** `recall({ handle: <id> })` expands any live row by exact id or title, and a handoff
is deliberately NOT refused there — the pointer's shape is "a line of it, and its id".
Credit is refused (`counterpart.ts#creditReferences`), so expanding one reinforces nothing;
what is not refused is the READ.

**The exposure, stated plainly:** a session that is handed another directory's handoff id can
read that body. The id appears only in that directory's own wake, so this needs a session to
be *told* an id, not to find one. It is the same shape as any other id in this store, which
is why it was not closed unilaterally — a scope filter on `expandHandle` is a change to how
every id resolves, and that belongs to `mcp/`.

**The real fix:** `expandHandle` consults the caller's scope for rows that carry one, and
says "handle-unknown" rather than "refused" so the answer carries no information.

## 3. `self/briefing.ts` owns the splice; this module owns the block

**Owner:** shared, on purpose.
**Needed:** insert two lines above the tail sentinel and keep both byte counts true.
**Have:** `spliceBeforeSentinel` lives in `self/briefing.ts` beside `applyPreface`, because
the byte fixed point, the two comment regexes and the "a damaged bundle is left alone" rule
all live there and a second copy would be the staleness the first one exists to prevent.
This module composes the block and knows nothing about the bundle.

**What it costs:** a change to the wake's comment format is now a change two modules must
agree on, and `handoff/` has no test of the bundle's shape of its own — `test/handoff.test.ts`
asserts it through `readSentinel`, which is `self/`'s own reader.

## 4. Nothing shows the handoff to the OWNER outside the fired view

**Owner:** `cli/` and `dashboard/`.
**Needed:** constitution 16 — the owner can read what the system is carrying.
**Have:** `handoff.written` / `handoff.shown` rows in the fired view and the dashboard's
event log, and the row itself readable by `counterparts show <id>` like anything else.
There is no `counterparts handoff` command, no dashboard panel, and no way for the owner to
clear one by hand short of `remove`.

**The real fix** is a small console door — list the handoffs by directory, print one, clear
one — shaped like `counterparts self-page`. It was left out rather than guessed at: the
owner has not used this mechanism yet, and the first thing he wants from it is not a thing
to decide in advance (constitution line 15).

## 5. Every handoff row is one more file `Schemas.load` reads at open

**Closed 2026-09-24** — F5 landed (store schema v6): bodies are rows, so there is no prose file to go missing; `MEMORY_BODY_MISSING` replaced `PROSE_FILE_MISSING` (`store/errors.ts`).

**Owner:** `store/` (F5 closes it).
**Needed:** nothing — this is recorded, not worked around.
**Have:** `Schemas.load` reads every `type: "schema"` row's prose at open, and on a v5 store
a missing prose file throws `PROSE_FILE_MISSING` from `Counterpart.open` before anything
else runs: the session stands down and doctor reads RED. That is the self page's hazard
(`docs/adversarial-review-s1c-2026-09-20.md` MAJOR-1), and a handoff row is one more of the
same, once per directory the owner works in.

**The real fix is F5**, which moves bodies into rows and removes the class. Nothing is done
here: adding a second read path for one row would be machinery bought against a failure that
is already being fixed at its root.

## 6. An AWS SECRET access key survives the shared battery — CLOSED 2026-09-23

**Fixed in `core/encode/secrets.ts`, where every entrance gets it at once** (encode NOTES,
item 18): a new `aws-secret-access-key` family catches the secret under its own name and
within 200 characters of its key id, either way round, by context and shape together —
and, since the PR #189 review, every copy of a caught value wherever it stands. The
review's own sentence now stores as `[REDACTED:aws-access-key-id] and the secret
[REDACTED:aws-secret-access-key]`, and `test/secrets-aws.test.ts` proves it through the
handoff field of `session_end` beside every other door. A handoff an older build stored
half-redacted is not rewritten in place; a re-scan of it finishes the job (the family
anchors on the id's placeholder), which is what a revision of that row would do.

*As filed:*

**Owner:** `core/encode/secrets.ts`, through `bridge.episodeGate()` — NOT this module, and
NOT fixed here.
**Needed:** the gate every entrance passes takes credentials out.
**Have:** it takes most of them out. The adversarial review of 2026-09-20 put a fake AWS
key pair in a handoff and measured this:

```
aws-looking: written=true reason=revised redacted=yes gate=null
   stored = "[REDACTED:aws-access-key-id] and the secret wJalr…EXAMPLEKEY (…)"
```

The access key **id** is redacted; the **secret** beside it is stored verbatim. Everything
else thrown at it behaved: a body that is only a key is refused `empty-after-redaction`, a
model-provider key inside prose is redacted and the writer is told, a GitHub token and a
PEM block are refused.

This is the SHARED battery, so the journal and the self page have it too. It is recorded
here because E1's own CONTRACT calls a handoff "the prose most likely to carry a token",
which makes it this module's business to say the guarantee is narrower than it sounds — and
because a fix belongs in `encode/secrets.ts` where every entrance gets it at once, not in a
special case for one row class.

## 7. The self page is excluded too, as a working default — and a vector already made is never retracted

**Owner of the question:** `self/` (S1). **Still open with the owner.**
**What it was:** E1 excluded the handoff from embedding and left the self page in
`missingVectors()`, flagged loudly here rather than fixed, because setting another
module's policy in a one-line predicate is not a seam's business.

**What happened, said exactly.** The coordinating session asked for the page to be
excluded too, on 2026-09-20. **That is a WORKING DEFAULT and not a ruling: the owner has
not been asked, and a coordinator's ask is never his word.** It is revisable without
ceremony (CLAUDE.md), and one line in `store/#noVector` reverses it.

**The three reasons it was asked for, which are the whole of the argument.** It is never
recalled (`activate` skips it; it is delivered at the wake only), so a vector buys
retrieval nothing; it is up to 16 KB of the most identity-bearing prose in the store, which
would leave the machine for an embedding API for that nothing (constitution 6 — data leaves
by the owner's choice, and "the indexer indexes everything" is not a choice); and it would
sit in `doctor`'s embed backlog for ever on a keyless store. If the owner wants the page
searchable by meaning one day, all three stop being true at once and this goes.

**And the fix is at the WRITE seam, which is the part that nearly went wrong.** The first
version filtered only `unembeddedIds`, the backfill. The live adapter wires a SYNC embedder
(`claude-code/index.ts`), so `indexOne` embeds at every `put` and `revise` — measured with a
stub: three calls, two of them carrying prose that can never reach a turn. `noVector` is
asked at all three doors now (`indexOne`, `unembeddedIds`, `embedOne`), and the test that
caught it is the one the coordinating session asked for.

**Checked by the same test and deliberately left alone.** The JOURNAL (`type: "episode"`)
is a real recall candidate — `activate` does not skip it, `expandHandle` returns it with
`journal: true`, and the backfill puts episodes in the FIRST group on purpose — so a vector
buys it something and it keeps one. Beliefs and entities likewise. S2's nightly writer
mints no row of its own: it revises the PAGE row and writes events, so excluding the page
covers it whole.

**THE OPEN HALF: nothing retracts a vector that already exists.** Measured, on this floor:

```
embedOne(page) -> {"found":true,"vector":true}   vector present: true
after revise(page)                               vector present: true   (now STALE)
after archive(page)                              vector present: true
after pruneDeadIndex()                           vector present: true   (removed=0)
```

`deindexDoc` deletes `doc_tokens` and `doc_lens` and leaves `embeddings` alone — named in
its own docblock as an open problem, with `nearestTo` scanning the table with no liveness
filter (`recall/NOTES.md` §13). `pruneDeadIndex` walks the token table, not the vector one.
The only path that clears a vector is `rebuildCache()`, which drops the whole table and
rebuilds from live rows — and after this change a rebuild will not re-embed either role.

**What that means in practice, stated plainly rather than fixed here.** A store that ran an
earlier build with an embedder wired holds vectors for its page and its handoffs; nothing
removes them, and a stale one can still displace a live neighbour on the semantic slate.
`counterparts verify --rebuild` is the owner's door if it ever matters. **The owner's live
store has never had a page written, so nothing has been embedded there.** No retraction
path is built now: it would be machinery bought against a state no store this project owns
is in, and `rebuildCache` already reaches it.

## 8. No host but Claude Code passes a scope at wake

*(Noted 2026-10-09: no longer true. Since 2026-09-30 the host-neutral
`adapters/lifecycle.ts#composeWake` passes the session's scope to `wake` (#292), and
Claude Desktop chat's `wake` tool calls it with the server's scope (#294). The ask stands
for the next host. Kept as written.)*

**Owner:** whoever writes the next adapter.
**Needed:** `Counterpart.wake(budget, delivery, here)`'s third argument.
**Have:** only `claude-code/hooks.ts#sessionStart` passes it. Every other caller — the CLI,
the dashboard, replay — passes nothing and gets the published bundle with no pointer, which
is correct for all of them. A host that resolves a working directory and does not pass it
gets no pointer and no error, which is the quiet direction.

## 9. A span does not say where one turn ends (2026-10-11, "Last said here")

**Owner:** `remember/` (`spans.ts#capture`).
**Needed:** the owner's last message in a session, and the assistant's last reply to it,
as the turns they were.
**Have:** a span is one turn-end's whole slice, every user-side turn joined with `\n\n`
and their sources dropped, so `last-exchange.ts#ownerWords` finds the owner's words by
shape — wrapped host text stripped, the slice cut at the first host-framed paragraph, a
slice that opens with a compaction summary passed over (NOTES §13). Two typed messages in
one slice (a prompt queued mid-turn, a retry after an interrupt) read as one. And host
text that carries no mark of its own — a coordinator's message (`isMeta`, origin
`coordinator`), a scheduled prompt, `/context`'s output — reads as typed words when it
opens a turn (review of #392: pinned as `test.todo` in `test/last-exchange.test.ts`).

**The real fix** is a per-turn mark in the span (each turn's offset and source, or one
line per turn), which is a change to the buffer's format: grouped with the next store
format change, not taken alone.
