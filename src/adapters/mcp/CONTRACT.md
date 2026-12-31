# `adapters/mcp/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here, RESOLVED items included, can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

## 1. Purpose

The deliberate tools — remember, recall, status — plus the two return channels the Stop ask
needs (`session_end` for memories, `chapter` for the episode), exposed over MCP to any host
that speaks it. Ten tools today: those five, and `scope` (this directory's setting,
2026-09-15), `self_page` (the page the wake opens with, 2026-09-18), `dream` (the
dreamer's phases, 2026-09-26), `reflect` (the waking self's, 2026-09-27) and `meet` (the
first meeting, 2026-10-11: its script as a result, its answers as ordinary memories through
`remember`'s door, `core/onboarding.ts`) — each added on purpose (`tools.ts#TOOL_NAMES`).

**`note` is `remember` (2026-10-10, Group 1c).** The old name still answers
(`tools.ts#TOOL_ALIASES`, resolved first in `toolSpec` and `McpServer#call`, counted as
`mcp.tool.alias` in the process log) and is never listed, so a session whose host cached
the old tool list keeps working; every refusal and row names the tool `remember`. Kept for
at least one release. Where this page says `note` below, read `remember`: the guarantees
are the same door's. With the rename the door's words changed (review 01 C1): it is the
in-the-moment half of the only road from conversation to memory — the keyless sweep has
been off since 2026-09-24 — and it asks for what caught attention, one idea per call.

**Which host (2026-09-30).** A result's words ABOUT the host — how to reconnect after an
update, what switching the scope does — come from the host this server serves
(`McpServerOptions.host`, looked up in `adapters/hosts.ts`). Claude Code's are unchanged.

**Claude Desktop's chat (2026-09-30, PR B).** Desktop has no hooks, so for a client that
says it is Desktop (§5 G18) this server is its own hook: a tenth tool, `wake` — offered to
Desktop only, never in `TOOL_NAMES` — mints the session and returns the briefing
SessionStart composes (G20); calls bind per call (G19); and the write-up ask rides on a tool
result. Every Desktop chat shares one place, the pseudo-scope `claude-desktop:`. Desktop's
Code tab calls this same server, and a call naming its Claude Code session is served as
that session (G21).

## 2. Brain analog

Effortful, voluntary retrieval and rehearsal, as distinct from the ambient reminding that
`recall/` provides. **Named deviation** (constitution line 8): deliberate remembering is
**the exception, not the interface**. A tool the model must remember to call cannot be
load-bearing, and this adapter is designed on the assumption that it will be used rarely.

## 3. Keeps

- **An explicit "remember this" channel exists, and is never the interface.** [v1]
  decisions-triage 07-23, constitution line 8.
- **One tool, not two.** [v1] test-triage `mcp.test.ts` — a real design decision, kept.
- **Deliberate recall is its own path, not the ambient one with lower thresholds.** [v1]
  behavioral-spec §9.1 G2 kept the ambient ranking and added a labeled lower-confidence
  tier; **dropped 2026-10-03 (Release B, Mike's design of 10-02/10-03):** a question asked
  on purpose gets every memory it matches, in one of two modes with their own ranking
  (§6f), and the vivid / quiet / dim tiers and the hard gates effort could not overturn are
  gone.
- **One kind of ask per call**: a handle (or `ids`) reads *that* memory exactly; a question
  runs a search in the mode it names. Expansion must never degrade into fuzzy search. [v1]
  §9.1 G1.
- **Exposure is not recording; retrieval is.** A SEARCH strengthens nothing — `build()` is
  pure, and nothing on that path calls `resolveUse` or `coactivate`, so a memory that was
  merely ranked and listed is no stronger for it. EXPANDING one in full, by id or by title
  handle, is USING it, and the owner's credit ruling of 2026-09-14 credits it at the
  session boundary, once per lived day, in the other adapter. So the handle path leaves one
  HOST-STATE line (`adapters/expansions.ts`: a salted hash of the handle, the id it reached
  or `null`, a timestamp, the project) so that boundary can tell which memory a TITLE
  reached. No tool here writes a memory and none touches physics.
  **Named deviation** (2026-09-15/16, G50 + G58): the rule this replaces was "[v1] §9.1 G4 —
  ranking is not recording, deliberate recall trains nothing", an ABSOLUTE written against
  the wake/footnote rich-get-richer problem. That is an EXPOSURE problem, and the absolute
  over-reached past it: the brain's rule — the testing effect, spacing — is that RETRIEVAL
  strengthens, and a memory read in full was retrieved. Corrected by owner ruling
  2026-09-16: "Exposure never strengthens. Retrieval always does." `core/recall/CONTRACT.md`
  still carries the absolute in §3 and §5 guarantee 8; correcting it is the open half.
- **A candidate count must not become an undercount** — a top-K tuned for surfacing is
  wrong for an aggregation question. [v1] §9.1 G3.
- **A census surface exists and includes what was removed** — counts and dates, never
  bodies or hashes. [v1] §9.1 G6, scar §2.20.
- **Observer stands down over the wire.** [v1] test-triage `mcp.test.ts`, scar E7. Every
  write; `recall` reads there without a trace since 2026-12-31 (§5 G5).

## 4. Drops / simplifies

- **Confidentiality at the boundary of the ask is dropped** (2026-10-21, Mike's call; it
  was kept from [v1] §9.1 G5 until then). Nothing in the product set the mark, nobody used
  it, and v1 never exercised it either. A memory marked through the store API's meta key is
  answered like any other; the column is inert (store CONTRACT §5 G13).
- **The v1 self-store tool is superseded by experiencer authorship** — self-writing became
  the primary path (owner decision, settled). This adapter therefore exposes **no tool that
  writes an identity element**: what enters the identity band is decided by promotion and
  reinforcement at the boundary, by construction, not through a tool description. The plain
  note survives as the named exception it always was.
  *Amended 2026-09-18 (owner rulings 8 and 9, `docs/plan-parallel-rebuild-2026-09-18.md`
  §2), and the amendment is narrower than it looks: `self_page` writes the PAGE — the prose
  the wake now opens with, one row with versions — and touches the identity band not at all.
  It cannot promote a memory, protect one, or move a strength. The doctrine the drop
  protected is "identity strength comes from lived salience", and that is exactly what still
  decides what the page has to work with. Written down is not the same as earned.
  Nor can it UNWRITE the page: clearing and restoring are the owner's console alone, because
  a session that could erase the self between two turns would be a different kind of tool.*
- **`protected.add` as a callable operation is dropped** with the second-signature queue.
  **Decided, for now** (owner, 2026-10-20; settled by module-map Rulings 3 of 2026-08-25); see `schemas/CONTRACT.md` §4 for the evidence and
  counter-argument.
- **No tool writes an entity, a belief, or a revision.** Entities are born by mention and
  die by decay; revision is `updates:` plus arithmetic (owner decisions, settled). The
  vocabulary this adapter exposes was deliberately three verbs wide, plus the return
  channels — a return channel is not a fourth verb, it is the other end of an ask the
  system already makes. It is ten tools now (§1; `meet`, the first meeting, 2026-10-11); none of the five added since writes an
  entity, a belief or a revision either.
- **`chapter` is NOT the self-store tool coming back** (added 2026-09-04). The dropped v1
  tool wrote identity prose directly. This one appends to the session's own journal, and
  what it writes becomes memory only through `ingestEpisode`'s ordinary gated path at the
  boundary — a self-kind memory like any other. It exists because the ask has said "add
  chapter N to this session's episode" since the ritual shipped while nothing on this host
  could accept one: zero episode files, eleven chapters written as `note`s titled
  "chapter N". *If a doctrine names the only legitimate inputs, those inputs must be
  reachable by construction* — the sentence that justified the ask now justifies its door.

## 5. Contract

**Inputs** — MCP tool calls:
`note(text[, salience, relevance, emotional, predictive, kind, title, updates])`,
`recall(handle | ids[, part] | question[, mode][, page])`, `status()`, `session_end(session, memories[], handoff?,
writeUp?, part?)` whose
entries take the same optional dimensions — `handoff` (2026-09-20, E1) is a FIELD on the
call and never one of the entries: it is this directory's working context, filed by
`core/handoff/`, never a memory, and it is written before the `memories` check so a dump
with a malformed array does not also lose it. Three answers, and only the first is silence:
ABSENT leaves what stands; PRESENT AND BLANK retires this directory's pointer; anything
that is not text is a named, durable refusal. A handoff that LANDED with an empty
`memories` array is a success and not `memories-required` (2026-09-21, new-user finding
12): nothing worth keeping is a real answer, and only a call that lands neither is
refused. The no-scope rule (an empty scope, or one
that is the store's own directory) is asked here because this side has the canonicaliser,
and the durable row is written by `core/handoff/`, which owns that guarantee —
`chapter(session, text[, title][, about])`; `scope(mode)` for this directory; `self_page` (read,
or write with `ifVersion`); `dream(session, phase, …)` and `reflect(session, phase, …)`,
each bound to one session as `session_end` is (their fields are `tools.ts`'s); `meet`
(the script, or `step` with `answer`, `like`, `traits`, and the `session` it holds — while the meeting runs there the write-up ask waits, and its `done` hands the write-up over; `core/onboarding.ts#meetingHold`); for a
Claude Desktop client only, `wake()` (§5 G20) and the `prompts/list` / `prompts/get` pair; the
session's observer role; the launch's session, scope, data dir and host when the host can
supply them.
**Outputs** — a stored memory (note), a mode's answer as labeled lines or memories read
whole (recall), a
census (status), an appended chapter with the episode's id and the chapter number the store
actually wrote (chapter), the written self page or the version a write to it produced
(`self_page`, 2026-09-18); telemetry by reference.

**Guarantees** — **[M]** mechanized, **[A]** advisory:

1. **[M] `note` traverses the same write seam as every other entrance** — the gate battery
   included (scar §2.7).
2. **[M] Every privilege the tool description states is mechanized.** v1's note claimed a
   high-salience floor **in its prompt only**, with no engine backstop — the single place a
   stated guarantee had no enforcement (§4.1 known gap). Here the claimed salience is a
   floor clamped in `physics/` §5.2, or the description does not claim it.
   The same guarantee now covers **silence**: an entry that claims no salience gets the
   authored channel's default floor at the mint seam rather than a zero (measured
   2026-09-04: 48 authored rows, all dimensions zero, most unclaimed — the deliberate
   channel's own deposits were the weakest things in the store). The ask never told the
   model to set salience, so silence is the common case, and a mechanism that only works
   when the model remembers to speak is the same class of gap this guarantee exists for.
   An author's own **dimensions** (relevance, emotional, predictive) may be given per note
   and per session-end entry; one in range reaches the row exactly as written, and `novelty`
   remains unclaimable — prediction error is measured, never asserted. Since 2026-11-13
   (the write tools fail open, §6d″) a dimension, like every optional field, is **dropped
   and said, never refused by name**: a number sent as text is read; one out of range is
   never clamped — read on a 0-10 or 0-100 scale (7 as 0.7, 70 as 0.7) and echoed in
   `readAs`, or, negative or past 100, dropped and named in `dropped` along with one that is
   no number — the memory kept either way. (It was refused by name before, on the ground
   that a dimension quietly vanishing is worse than one never offered; it is not quiet now,
   and the refusal cost the memory.)

   **Stated ⇒ mechanized; mechanized ⇏ stated (2026-10-11, the context-trims lane).** A
   description is loaded into the model's context every time its tool is (`session_end`
   and `chapter` at every end-of-session ask), so it serves only the claims that change
   what the model writes or calls, or name a refusal it can avoid by how it calls. The
   rest of each tool's guarantees are its `engine` rows in `tools.ts` (`ToolSpec.engine`):
   kept beside their `mechanizedBy` pointers, walked by the same audit (`test/mcp.test.ts`),
   and asserted NOT served. They are still guaranteed; they are not read. What each holds,
   by tool:
   - `remember`: the default floor for an unclaimed memory; the three dimensions stored as
     given, novelty unclaimable; one chokepoint and the gate battery; credentials
     redacted; own words ride the buffer as their own span; the two reminder rows (a plain
     one said once per beat, a quiet one a capped cue; a revision owns the reminder);
     observer stand-down; `how` settling and the unrelated-update hold; `settle` rewrites
     neither memory; `feelingsNow`'s rules; `remark` recorded as yours.
   - `session_end`: `memories: []` is a real answer and what it records; the id checked
     against the hooks' registry, refused by which of four; the gate battery; authorship
     engine-set; per-entry redaction and isolation; `eventDate` a field (its own field
     says so); the two reminder rows; observer stand-down; `handoff` never a memory, the
     "Last here" line, an empty `handoff` retiring, `retireHandoff`; the `writeUp` door;
     `how` settling and the unrelated-update hold; `drewOn`'s credit; `rated` recorded
     (2026-10-14, Mike's call), its scores counted as use, co-use linked and a twice-0
     memory habituated (an experiment since 2026-10-19; check ~10-22).
   - `recall`: the bookkeeping a call writes; what facts mode considers and how it ranks;
     the count header and paging; the bounded answer; every
     memory's provenance; observer stand-down; and since 2026-11-13 what a journal chapter
     is (a facts answer and an ids or handle read mark and gloss one themselves; meaning
     mode's own claim says its answer is chapters), moved when `recall` began loading up
     front (below).
   - `chapter`: the journal's gate; earlier states kept on revision; observer stand-down;
     `drewOn`'s credit.
   Most are also guarantees elsewhere in this section (1, 4–6, 12, 16, 6b–6f) or in the
   module that enforces them; the registry row is the claim's exact wording.
   **One host can serve fewer (2026-11-04, TT1).** claude.ai's list goes through
   `tools.ts#CLAUDE_AI_TRIM`: it renders a named subset of each trimmed tool's claims, and
   the rest are its engine rows there — the same row objects, so the audit above still
   holds every one; it also serves shorter field descriptions and leaves out two fields
   (`traits` on a write-up entry, the legacy `other_word`). Claude Code's and Desktop's
   lists are untouched. `test/claude-ai-surface.test.ts` holds served ⊆ base and served +
   engine = the base's rows.
   **And since DIR1 (2026-11-10) it serves none.** For the directory's "frugal with tokens"
   (policy §5B), every claude.ai claim is an engine row (`withClaimsAsEngine`), the field words are
   shorter still, and the night's fields are left to the run's own prompt: 67,293 → 40,257 bytes.
   claude.ai also has its own annotations (`CLAUDE_AI_ANNOTATIONS`: `status` and `recall`
   read-only, their writes being bookkeeping) and its own `delete_memory` (`CLAUDE_AI_DELETE`,
   destructive), which carries `remember`'s `remove` there, so `remember` only adds. The test now
   holds served = none and engine = the base's rows.
   **And since DIR3 (2026-12-15) it says facts, not orders.** The directory's review criteria
   ("describe what the tool does, and don't tell Claude how to behave"): claude.ai's negative
   examples carry no "Do NOT" (each said as a fact about the tool, the test holds it),
   remember's reading sentence there drops "word for word", and `self_page`, `scope` and
   `reflect` carry `destructiveHint` too. Every other host's words are unchanged.
   **And ChatGPT's results have words of their own (2026-12-26).** A result on its way to a ChatGPT connection loses
   other conversations' ids, search internals and sizes in one pass (`chatgpt-results.ts`, called from
   `callFromParams`). It drops known machinery by name, so a protective field always passes. Its wake is composed
   without handoffs, so "Still open" keeps what one names, and then says the newest one's own words whole, private
   requests included ("Where you left off", `chat-wake.ts#leftOffWords`). A nameless `dream` or
   `reflect` that would start one (`launch`, `begin`) goes with tonight's claim or is refused `session-ambiguous`,
   nothing started: under the most recent chat it would hold the day against its own. The tool list is every AI's, and no other
   AI's results change: `hosted/test/chatgpt-results.test.ts`.
   **A declared writer tier can serve more (P2, 2026-12-17).** An install that declares
   `"writer": {"tier": "small"}` (or a host's `--writer-tier small`) is served, on Claude Code
   and Codex only, today's words plus one appended block (`writer-tier.ts`: a checklist after
   `remember`'s and `session_end`'s Do NOT lines, notes on `how` and the chapter's `title` and
   `text`, a line after the settle hints). It adds words, never claims: no privilege or engine
   row changes. Without the key, and on Desktop's chat, claude.ai and hosted always, every
   list is byte for byte what it was (`test/writer-tier.test.ts`).
   **`recall` loads up front on Claude Code (2026-11-13).** Claude Code defers MCP tools behind
   its tool search unless a `tools/list` entry carries `"_meta": {"anthropic/alwaysLoad":
   true}`, and cuts an up-front tool's description at 4,096 characters (its docs, MCP page,
   "Scale with MCP tool search"; 4,096 from 2.1.296, read in the 2.1.323 binary, and 2,048
   before). `ToolSpec.alwaysLoad` marks `recall`; `toolDefinitions` emits the key for a
   Claude Code client only (`servesAlwaysLoad`, by host: not Desktop, not claude.ai), since
   the key is Claude Code's and Desktop's and claude.ai's copies spread the same spec. Its served claims were tightened
   to fit (4,606 → 3,846 characters), the journal claim moved to the engine rows, and
   `test/description-cut.test.ts` holds every flagged tool at 4,096 or under and the key on
   `recall` alone, over the server's own `tools/list`.
   **And every host serves no claim but `recall`'s (2026-11-13, trim PR 2, owner-approved).**
   Every other tool's claims — Claude Code's and Desktop's too, and Desktop's `wake` — are
   its `engine` rows, still mechanized and audited; what one said that changes a call is said
   on its field, in the result (`dropped`, `readAs`, `neighboursHint`, `reminder`), in the
   Stop ask, the wake or the night's prompts, or in the manual's "Fields" section (recall
   "manual fields"). The field words are a line each, and the write tools publish strings
   for `feelings`, `feelingsNow` and `traits` (traits on `remember` only), no
   `relevance`/`emotional`/`predictive` and no old feeling-object fields, and no
   `additionalProperties: false` — every old shape is still read (§6d″). The ten tools on
   Claude Code went from 90,686 to about 26,300 characters; Desktop's 93,867 to about 27,600;
   claude.ai's 40,203 to about 26,300, its `CLAUDE_AI_TRIM` retired down to what is false or
   missing there. `recall` keeps its served claims until trim PR 3. The remember claim the
   fail-open PR made false is reworded as engine rows: an unreadable `eventDate` is dropped
   and said, not refused; a dimension on a 0-10 or 0-100 scale is read, not stored as given.
3. **[M] Every tool carries an admission test and at least one named negative example** in
   its description, plus an engine-side check wherever the rule is safety-relevant
   (scar §2.16 — v1's `thread.open` shipped with no criteria and produced 33 opens and zero
   closes in 13 days).
4. **[M] `recall` and `status` write no memory and train nothing in the call**, asserted by
   a test that runs both against a populated store and checks every body, version and use
   count is unchanged. What `recall` writes is bookkeeping: its durable count row, the
   handle-resolution line, and (2026-10-03) the `asked` gate records that let a QUOTE of
   an answer's words be credited at the boundary — the credit itself is the boundary's.
5. **[M] Under observer, every write stands down over the wire and says so** (scars E7,
   §2.4), **and `recall` reads without a trace** (2026-12-31; observer-mode §3, "reads
   normally" beside "strengthens nothing, deposits nothing"). A question (facts or meaning),
   `ids`, a handle that is an id or an exact title, and the listing handles (`still open`,
   `coming up`, `handoffs`, `elsewhere`, `last dream`, `set down`, `deleted`, `manual`)
   answer as in any session, each with `observerRead` saying nothing was recorded. None of
   guarantee 4's bookkeeping is written: no count row, no handle-resolution line, no `asked`
   record or question cues, no seen set, no lookup mark, no dream marked recalled, no
   oversize row. The server skips each itself, on its own `observer`, because a launch
   directory's or Desktop's observer has a writable store. The only record is a ring event,
   `mcp.observer.read` (path and reason, never an id or a word). Lexical only: an observer
   opens no embedder. Still stood down there: `transcripts`, `log:` and `last exchange`
   (the folder's own session words, not the memory an observer reads), `status`, `wake`,
   and every tool that writes. Held by `test/observer-recall.test.ts`: the real stdio
   server and hooks, the whole data dir compared before and after.
6. **RETIRED 2026-10-21.** Confidential material was returned only in the owner's own
   session (§4 says why it was dropped). The reasons `handle-confidential-withheld` and
   `confidential-withheld` are no longer produced; old event rows keep them.
7. **[M] The census names what was removed** — counts, kinds, dates; never bodies, never
   hashes.
8. **[A] Wire-protocol framing is host trivia** and may change without touching a core
   contract.
9. **[M] The core imports nothing from this directory.**
10. **[M] A session is bound ONCE, and a lazy bind is corroborated by host state the
    model cannot write.** A server launched with `--session` is bound to it and consults
    nothing else — that path is unchanged and preferred. A server launched without one
    binds to the FIRST `session` argument that (a) names an id `adapters/sessions.ts`'s
    registry holds, (b) is live there — not ended, last boundary inside
    `SESSION_TTL_MS` — and (c) carries the same scope as this server. The bind lasts the
    process's lifetime; a second, different id is refused. A claim with no id, an
    unknown id, a dead id or a foreign scope is refused with WHICH of the four it was,
    because a model that cannot tell "unknown id" from "wrong project" cannot act on
    either. (Claude Desktop is the one exception, and binds per call: guarantee 19.)
11. **[M] The scope is the one the HOST names, never silently the store — and it is the
    same string the hooks file that session under.** In order: `--scope` /
    `COUNTERPARTS_SCOPE`, then `CLAUDE_PROJECT_DIR`, then `process.cwd()`. The middle one
    is what makes the two adapters agree without either telling the other: this host
    documents it as the project root where the session started, exports it to stdio MCP
    servers and to hook processes alike, and keeps it put when the agent enters a
    worktree — while the server's own working directory is documented nowhere and was
    only ever measured (`lsof` on four running servers, 2026-09-04). The store's dir
    survives as the answer when the host names no directory at all, and which default won
    is stated in a startup event (`mcp.scope`).

    The scope is CANONICAL (`sessions.ts#canonicalScope`), because it is not only
    compared — it is the KEY. Span streams, cursors and coverage files are named from a
    hash of this exact string (`remember/spans.ts#keyFor`), so a deposit whose scope says
    `/tmp/x` would claim coverage in a different directory from spans captured under
    `/private/tmp/x`. The bind already canonicalised; the filing does now too.
12. **[M] `updates` is a FIELD on `note` and on a `session_end` entry**, resolved through
    the same `remember/updates.ts` path every deposit uses, with the RESOLVED id written
    to `doc.meta["updates"]` by `mint.ts`. An unresolvable declaration lands unlinked; it
    is never a refusal.

13. **[M] `chapter` binds by exactly the same rules as `session_end`**, through the one
    `requireBoundSession` path, and every refusal names `chapter` rather than the tool the
    check was written for. **The chapter number it returns is the STORE's** — one past what
    was written, never one past what was asked — and a second call with no new ask in
    between continues the chapter it is part of rather than opening another, because
    appending in the moment is the doctrine's headline case (`self/` §13 G2). The journal
    is a gated entrance like every other: the gate's text, possibly redacted, is what
    lands. **`about`** (2026-10-01) is checked before anything is written (a mark outside
    the five is refused `about-malformed`), set on the episode's meta and on its live
    memory copy at once, and carried to every regrown copy (`self/index.ts#copyAbout`):
    only me, us and owner let the chapter reach a wake in another directory.

14. **[M] A store a newer build has migrated is never touched by this older one**
    (2026-09-23, roadmap E). `SCHEMA_AHEAD` is decided at open, and this process opens
    once per session while the hooks, on the installed build, may migrate the store under
    it (LAUNCH-STATUS I36). So EVERY tool call first re-reads both schema stamps on the
    handles it holds (`Store.schemaVersions()`), and either one ahead of the code this
    process loaded refuses every tool — `scope` and `status` included — with one sentence,
    naming the tool, before any tool body reads or writes. `recall`, `note` and
    `session_end` can WAIT between that check and their writes (an embedding: in line
    for `recall`, at write time and once per entry for the other two, whenever the
    counterpart has a live embedder), so the store re-reads the stamps before EVERY write
    it makes for this server (`Store.guardWrites`), and `recall` asks again after its
    await; a refused write makes the whole answer the same refusal. A stamp that cannot be
    read refuses under its own reason, and a store locked past the busy timeout under
    another, with a retry rather than a reconnect. Behind is not refused: an older store is
    the hooks' to migrate. The window left is between a write's check and its transaction
    — microseconds (NOTES, 2026-09-23). It protects the upgrade AFTER the one that
    installs it — the release constraint is in NOTES.
15. **[M] The server leaves its build where the hooks can compare it** — once, at launch,
    as `sessions/mcp-server@<pid>.json` in the live-session registry (package version,
    store and cache schema versions, its pid, its host's pid, its scope), kept believed by
    a heartbeat and removed at a clean exit. Not by an observer, and not while its
    directory is set `off` or `paused` — the heartbeat re-reads the setting each tick,
    takes the record away when it goes off and writes it back when it comes on. Not in the SESSION's record, which is
    where the ruling put it: at launch this process does not know its session (guarantee
    10); every session record a hook on this build CREATES carries this build instead
    (`opened`), refreshed when the session opens, so a record without one is a pre-E
    record and nothing else. The UserPromptSubmit hook
    compares it with the installed build and says "Counterparts was updated" once per
    session, as a `systemMessage` (`sessions.ts#decideUpdateNotice`, `claude-code/bin/hook.ts`).
16. **[M] `session_end` with `writeUp` is the next-session write-up's door** (roadmap C2,
    2026-09-23; `write-up.ts#writeUpDoor`). A FIELD, not a sibling tool, diverted only on
    a non-empty string (`null` and `""` are an ordinary answer, PR #192 review m1) after
    the bind and before anything else reads the call, so it never writes a handoff and
    never marks the writing session "nothing new". It shares with an ordinary
    `session_end` only the bind (the WRITING session is this one, guarantee 10) and the
    road each entry takes (`server-session-end.ts#depositEntries`, extracted rather than copied: gate
    battery, redaction, authored channel, per-entry isolation) — so the proposals ride
    under the writing session; each MEMORY, though, is the ended session's (2026-10-01):
    its origin names that session, its `happened_on` is the day the part was lived (its
    latest piece's date; the learned date stays the day it was written), and its meta
    marks it `secondHand` with the writer's id (`writtenUpBy`) — except WHOSE words they
    cover, which the door says through core's `SessionEndDepositContext.cover`: none on an earlier
    part, the ENDED session's on the last, and never the writer's own (MAJOR 4). Two calls:
    **FETCH** (`writeUp`, no `memories` — or `memories: []` with no fetch on record, m2;
    `memories` is not in the schema's `required`) returns the next unwritten part of the
    ended session's captured words IN THIS PROJECT — what was said to it and what it
    jotted, and (2026-10-01) its own replies, labelled `[its reply]` and each cut to
    `WRITE_UP_REPLY_BYTES` — up to `WRITE_UP_PART_BYTES` (~24 KB), and records it as
    handed to this session (`writeUpFor`, merged into the registry record's raw JSON);
    fetching again before answering hands back the same part, and a session that has
    answered its part is not handed the next (that is a later start's; a GRANTED runner,
    guarantee 17, goes on to the next). **CLAIM-FIRST** (2026-10-01): a fetch claims the
    stretch for the fetching session (`WriteUpProgress.claim`, young for
    `WRITE_UP_CLAIM_MS`); while another session's claim is young, a fetch or an answer
    from here is refused `claimed`, and the SessionStart pointer passes the subject over.
    An ordinary writer lets its claim go when its part comes back. **ANSWER**
    (`writeUp` with `memories`; one object, a JSON string of a list or text is read as
    `session_end` reads it, `server-args.ts#readMemoriesList`, and said in `readAs`)
    deposits for the part last fetched; an EMPTY batch is a
    real answer — nothing worth keeping — and closes the part without minting. The last
    part's answer marks the ended session's words here as kept (coverage), then marks it
    written up through B3's seam (`remember/write-up-seam.ts#recordWriteUp`, `by:
    "next-session"`, in this project's scope), which starts its seven-day retention clock
    — unless it still holds unwritten words in ANOTHER project, when this project's share
    waits (`written-up-here`) for that project's writer (MAJOR 6). How it was answered
    (`memories` / `nothing-new`) is recorded on the writing session's record and in the
    progress. It accepts an ended id only when `sessions.ts#writeUpStanding` — the same
    function the SessionStart pointer filters with — says it is no longer at work and
    owes in this project by `core/coverage/`'s rule (2026-09-30), and only for the
    session the hook POINTED this one at (`writeUpPointer`, evidence the model cannot
    write) — or, on the GRANTED path (guarantee 17), one the writing session's own record
    lists. **THE WRITE-UP CHECK** (W2, 2026-12-20, `core/write-up-check.ts`, lightly held):
    before an answer's entry that would be open (asked, planned, proposed, `unresolved`)
    or done is minted, it is read against the store. One a live memory already tells word
    for word, title and body, losing nothing by the skip (no feelings or traits; no date,
    trigger, reminder, repeat, happened day, `about` or `kind` the twin lacks or holds
    otherwise; an open twin in this folder's project; a done twin, itself done, from about
    the same time), is not minted (`write-up-saved`, `skippedFor`). A `done` memory that may settle
    an open entry is named beside it (`maySettle`); the entry keeps its status and flag.
    A settled arm that would mint it as history instead (`settledBy`) exists behind
    `WRITE_UP_CHECK_TUNABLES.SETTLE`, off until a store-copy dry run labels every would-be
    settle by hand. Never an entry with `updates`; never a memory the folder setting closes.
    Refused, each by name, writing nothing: `handoff-not-accepted`, `unknown-session`,
    `live-session` (this session's own id included), `other-project`,
    `already-written-up`, `owes-nothing` (with `why`: below-threshold, answered, no-text),
    `not-asked` (a fetch it was not pointed at, memories before a fetch), `wrong-part`,
    `part-already-written`, `memories-required` (present and not readable as a list),
    `nothing-landed` (every entry of a non-empty batch refused; a duplicate, or an entry the
    write-up check skipped as already saved, counts as landed), `part-not-landed` (a memory of this part threw and the same memories can come
    back: what landed stands and the part stays open; on a last part where one landed its
    claim took the words, so the part closes and says `notLanded`), `io-failed` (the fetch could not record the hand-over, so hands nothing),
    `claimed` (another writer holds it now), `allowance-spent` (a granted runner past
    the part its launcher allowed tonight) and `grant-expired` (a nightly runner whose
    record ended, or is older than `WRITE_UP_CLAIM_MS` because its process was killed).
    The claim and the save are one transaction (`sessions.ts#claimWriteUpProgress`, over
    `Store#updateMeta`, `BEGIN IMMEDIATE`), and every write to the progress map re-reads it
    inside its own write (`updateWriteUpProgress`), so two processes writing at once lose
    neither's claim nor `done` (review of #308).
    A mark that did not land is `marked: false`: the session still owes, and the next
    fetch of it — by any session — finishes the mark without depositing (MAJOR 2). This
    file is one of the seam's two importers outside `remember/` (`test/cli.test.ts` pins
    it; the other is the worker's API sweep, which marks `by: "api"`).
17. **[M] Who may write up whose session: `mayWriteUp` on the runner's OWN record**
    (2026-09-30, the binding shape agreed with build 3; desktop-chat design §2). A
    session launched to write up OTHER sessions — build 3's headless catch-up, or a later
    Desktop session writing up a chat that went quiet — carries on its registry record
    the ended sessions it may write up (`sessions.ts#SessionRecord.mayWriteUp`). Only a
    LAUNCHER writes it (`sessions.ts#grantWriteUps`); no tool does, so no model can list
    an id (a `mayWriteUp` argument is ignored). The door's rule, exactly (2026-10-01): the
    subject is listed in the WRITING session's own record, AND it is not at work — the
    ledger's word (#289's evidence: ended, or quiet since the calendar date changed), so
    a crash with no `endedAt` is served — AND `sessions.ts#writeUpStanding` says it is
    owed in a directory it was lived in (the first such, in its own order; no registry
    record needed, and no full-first gate: the launcher chose). Every refusal says why
    (`owes-nothing` with `why`, `live-session` with a detail). On that path `sameScope`
    against this server's scope is skipped, the grant stands in for the SessionStart
    pointer, the memories are filed under the subject's scope (the project where it was
    lived), and the runner is handed the next part once its last came back, up to the
    claim's `upTo` (the launcher's allowance). Everything else is guarantee 16's. Named
    `mayWriteUp` because `writeUpFor` was already the door's per-part mark. The first
    launcher is the nightly run's catch-up (`claude-code/night-catch-up.ts`), whose runner
    is a session id of its own (`writeup-<run>`). **A runner writes up and nothing else**
    (review of #308): a bound session whose record carries a grant, or whose id has the
    runner's prefix (a `session` argument is read the same way), is refused
    `write-up-runner` on every tool but `session_end` WITH `writeUp`, `recall` and
    `status` — no ordinary `session_end`, no handoff, no `note`, no `chapter` — so it can
    never mint first-hand memories in the launcher's directory. Nor is a runner ever served through Desktop's Code-tab path (guarantee 21's `claudeCodeSessionNamed`): an id with the prefix, or a record carrying a grant, is not a Code-tab session there. (A later Desktop session
    given a grant would meet the same gate; that is for the Desktop build to decide.)
18. **[M] Claude Desktop is decided by the CLIENT, and a Claude Code client sees nothing
    new** (2026-09-30). A client whose `clientInfo.name` at `initialize` is `claude-ai`
    or `local-agent-mode-*` (`hosts.ts#hostOfClient`) makes this Desktop's server: its
    place becomes `claude-desktop:` (unless the launch declared `--scope`), its launch
    record is re-filed there, `initialize` adds an `instructions` line and a `prompts`
    capability ("Start with Counterparts"), `tools/list` adds `wake`, and results speak
    Desktop's words (`hosts.ts`). A process whose environment carries Claude Code's
    markers (`CLAUDE_PROJECT_DIR`, `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT` —
    `hosts.ts#claudeCodeEnvMarker`) was started by Claude Code and stays Claude Code's
    whatever its client says (event `mcp.host.kept`): the Code tab's client name was never
    measured, and this makes that not matter. Any other client — Claude Code, Desktop's Code tab off
    the same config entry, an unnamed one — gets the handshake, tools and refusals it
    always got; `wake` is an unknown tool there, and `prompts/*` method-not-found.
    **Superseded in part (2026-12-26): a client with another name is a third chat host**,
    `local-app` (`hosts.ts#LOCAL_APP_HOST`): VS Code (`Visual Studio Code`, and
    `vscode-agent-host` for Copilot's runtime) and any other local app. It is served as
    Desktop's chat is, with its own words, which name no app, but it has NO place of its own:
    a chat files under the folder the server was started in, as that app's calls always did.
    What differs from Desktop's: only names that start `claude-code`, `cursor` or `codex`
    (their own hooks may wake them), no name, and a server launched `--host codex` keep the
    old behaviour; VS Code's two names win over an inherited Claude Code marker
    (`neverClaudeCode`), any other name does not; a call that names no session binds only to a
    chat THIS server woke; an app and Claude Code sharing a folder never take each other's
    session (`mayBeMine`), an app never one from another folder; no Code-tab path and no
    write-up pointer; and with no project open (started in the home folder or above it) the
    `scope` tool and the meeting's folder question change nothing (`noProjectOpen`), but for
    undoing that very folder's own `off` or pause (`noProjectBackOn`): never at `/`, nor under
    a folder that is itself off. "Coming up" leaves out another folder's work on either wake
    layout (`WakeHere.ownDatesOnly`). `recall`'s `transcripts` mode is offered, by the folder
    rule it has in Claude Code.
    Its wake offers the night only on "ask", and only with no attended Claude Code or Claude
    Desktop session on the store in 7 days (`claudeWasHereLately`); nothing is claimed. The
    morning share is carried there by the same 7 days, and otherwise left unclaimed.
    Asked for in words, the `dream` tool answers as on any host.
    And a store this stdio server made by itself (an app that found it in a registry, no
    `counterparts install`) is marked at its first open (`onboarding.ts#markServerMade`); the
    first chat to wake on it while it holds no memory begins it (`beginServerMade`): the first
    meeting is offered, on one day only, and the starter memories are planted, in words true
    where nothing was installed (`told.ts#SERVER_MADE_WORDS`). No mark, no
    change: a store a hook, `init`, the remote door or an earlier build made still reads the
    meeting `done`.
    And every dream begun or resumed, reflection begun and self page written through a memory
    server, on any host, leaves one row naming the app (its `clientInfo.name`, cleaned and cut),
    the host and the session (`wrote.ts`). A `wrote.` meta row, like the build log: nothing sweeps
    it and no feed or count reads it. Never any memory text; a row that fails costs nothing else.
    (Measured 2026-10-01: that holds for the Code tab's OWN server, but the counterparts
    tools its model calls are Desktop's server's — guarantee 21.)
19. **[M] Desktop binds PER CALL, and says when it guessed** (2026-09-30). Guarantee 10's
    once-for-the-process bind would file every Desktop chat under the first; one server
    serves them all and the wire carries no conversation id. So each Desktop call binds
    afresh: the `session` it names, when that is a live Desktop session in the registry
    (a live Claude Code session is served as itself instead — guarantee 21; anything else
    is refused by name — `session-unknown`, `session-not-live` — never substituted),
    or, when it names none, the most recent live Desktop session, and the result carries
    `boundTo` / `boundBy: "most-recent"` and a line saying so. With none live, a tool that
    needs a session refuses `session-required` and names `wake`. Every Desktop tool schema
    carries an optional `session` (`tools.ts#DESKTOP_TOOLS`; Claude Code's are untouched),
    so a chat can always name its own. Only a call that NAMED its session refreshes that
    session's record (its liveness — with no hooks, a call is the only sign of life) and
    moves its write-up pacer: after `DESKTOP_ASK_CALLS` such calls AND
    `DESKTOP_ASK_AFTER_MS` since the later of its wake, last `session_end`/`chapter` and
    last ask, the next NAMED result (never a write-up's own) carries `writeUpAsk`. A call
    bound by the fallback touches nothing and never carries an ask — it may be another
    chat's, and the ask would tell chat A to write up chat B (review of #294, finding 1).
    **Observer is read per call** from `claude-desktop:`'s entry, as `off`/`paused` are,
    so the `scope` tool's `observer` takes effect at once (and that tool can still set it
    back); Desktop never inherits the launch directory's `observer` — `bin/serve.ts` bakes
    a registry `observer` into the store only when Claude Code's markers show it started
    the process, and otherwise hands it to the server (`launchObserver`), which applies it
    to every client but Desktop's (review of #294, finding 2).
20. **[M] `wake` is Desktop's session start** (2026-09-30). It mints a fresh session id
    per call and writes that session's record through the shared lifecycle
    (`lifecycle.ts`, host `claude-desktop`), and returns the wake SessionStart composes,
    the clock, today's plain reminders (claimed), the day's dream line only when it is an
    ask (a headless `auto` offer is left unclaimed for Claude Code), a morning share
    another session left untold — carried once, right after the session line, when the
    reflecting session has let go of it (`sessions.ts#reflectorDone`: no record, ended,
    quiet past the TTL, or a hookless chat's, which never ends; 2026-10-26, OL1a) — the
    update and doctor notices as plain lines, and the write-up pointer measured against
    `TOOL_RESULT_CHARS`; it starts the worker. It never asks the first-launch question,
    never touches primacy, and never starts the headless nightly run. It sits under the
    schema gate like every tool. On claude.ai (HN1, 2026-11-04) it says no core dream
    line; instead the wake that claims the day's offer (`Dreams#claimOffer`, one per
    calendar day) tells that conversation to run the night, then answer, or to ask
    first on `ask`; no other wake is told while that claim holds (a later one only if the
    night was never run, after `ABANDONED_AFTER_MS`, at most `RELAUNCHES_PER_DAY` times).
    A client whose chat can't hold that chain (GW1, 2026-12-05: `hosts.ts#NO_NIGHT_CHAIN_CLIENTS`,
    Gemini) gets one plain line instead, on auto or ask (off says nothing), and claims nothing;
    A connection id the hosted door doesn't know (after a deploy) gets no night line and claims nothing,
    but only on a store that has had such a client (`adapter.hosts.noNightChainSeen`, set once at its
    `initialize`); any other store keeps the fallback to the last initialize's name.
    `nights: "host"` (JS1, 2026-11-13; absent: `first-chat`, unchanged) is for a host that
    runs nights itself: the chat wake carries no night line and claims nothing. Since
    2026-11-16 (journal finding 18) its wake also reads no handoff and names no other open
    session: no "No handoff here", "Handoff, …" or "Last handoff" line, no "Open here now"
    (`WakeHere.withoutHandoffs`). The rest of the wake, the `dream` tool and
    `session_end`'s handoff field are as before.
21. **[M] Desktop's server serves a Code-tab session that names itself** (2026-10-01).
    Measured: in Desktop's Code tab the `counterparts` tools the model calls are Desktop's
    server (same name, shadowing the session's own). So a Desktop call whose `session`
    names a registry record the HOOKS wrote — host `claude-code`, entrypoint
    `claude-desktop` (the Code tab's only: a terminal session has its own server, and is
    refused `session-not-code-tab`), live by the evidence `requireBoundSession` asks
    (known, not ended, not silent past the TTL; the prompt hook refreshes it) — is served as
    that Claude Code session, for that call only (`server.ts#claudeCodeSessionNamed`,
    `callAs`): its directory is the call's `scope` (its `off`/`paused`/`observer`, and
    the `scope` tool sets it), its id is the call's `session`, and `session_end` /
    `chapter` / `dream` / `reflect` / handoffs take it exactly as Claude Code's own server
    would — its `observer` included: the `scope` tool stands down there, as in Claude Code. It is not a Desktop call: no bind note, no pacer, no `writeUpAsk`, no
    `mcp.desktop.call` (event `mcp.session.served` instead), and words about the place are
    Claude Code's (the reconnect sentence stays Desktop's — the process is Desktop's).
    Only the hooks write such a record, so a model cannot invent one; an ended or stale
    one is `session-not-live`. Cleared in `call`'s `finally` — never sticky, so no other
    chat's call inherits it — and the heartbeat reads the server's own place, never the
    call's. The Code tab's wake states the id (`claude-code/hooks.ts#codeTabSessionLine`,
    entrypoint `claude-desktop`); an unnamed call still falls back to the most recent
    Desktop chat, and its `bindNote` names that chat and tells a Claude Code session to
    pass its own id. A NAMED id that did not bind, on a tool that runs unbound anyway
    (`note`, `recall`, `status`, …), says so on the result: `sessionRefused` (the reason)
    and `sessionNote` (review of #309).

### The residual risk of the lazy bind, named

**Two live sessions in the same directory are told apart only by the id the ask names.**
Scope narrows a claim to one project; it cannot narrow it to one session, because both
sessions' records carry the same scope and both are live. That is why the id is REQUIRED
rather than inferred: there is no "the obvious live session here" to fall back on, and a
server that guessed would let session B's model write into session A's day — the exact
privilege guarantee 10 exists to withhold. What the mechanism buys is that the id cannot
be *invented*: it must already be in host state the hooks wrote, live, and in this
project. The model can only name a session it was told about, and on this host it is
told about exactly one — its own, in its own Stop ask.

Two smaller residuals, recorded rather than fixed:

- **A session started from a linked checkout — CLOSED 2026-09-17.** If SessionStart
  fired from a linked working copy while the MCP server's cwd was the parent project, the
  two scopes differed and the bind was refused. Both sides now resolve the directory the
  host names for the session — `CLAUDE_PROJECT_DIR`, which the host exports to hooks and
  to stdio MCP servers alike and does not move when the agent enters a worktree
  (`server-options.ts#hostScope`, `claude-code/bin/hook.ts#sessionScope`) — so they agree by
  construction rather than by both happening to read the same working directory. What
  remains is the honest residual: a host that exports no such variable leaves the two
  sides back on their own working directories, where they agreed by measurement and not
  by rule.
- **The data dir has to agree.** The registry lives under it, and the two sides resolve
  it independently — the hooks from `claude-code.json`, the server from `--dir` /
  `COUNTERPARTS_DATA_DIR` / the default. A host that sets one and not the other gets
  `session-unknown` on every claim, which is at least a refusal that names itself.

## 6. Scars honored

**E7** (stand-down over the wire) · **§2.4** (a stood-down tool is distinguishable from a
broken one) · **§2.6** (mechanize invariants; instruct only preferences — guarantee 2 is
this scar's direct descendant) · **§2.7** (the note traverses the one write chokepoint) ·
**§2.16** (every model-facing operation carries an admission test and a negative example) ·
**§2.20** (the census is content-by-reference).

## 6b. Settling contradictions at the doors (2026-09-29)

**[M]** `note` and each `session_end` entry take `how` beside `updates` (`changed` by
default, `corrected`, `open`) and answer with what the settle did, or that the target's
own path ran instead. A stored memory comes back with its nearest few live memories
(`neighbours`) and one line inviting a settle — in the payload, so in
`structuredContent`. `note` with `settle` settles two memories that already exist without
writing one (a `text` sent beside it is stored as its own memory too); `reflect` phase `settle` is the reflection's door; the dream's `propose`
takes a `settle` action. Every settle is `core/reconsolidation.ts#settle`'s, recorded with
who, how, why and when; an observer writes nothing and says so.

**Whose words they were** (2026-12-22, lightly held; words, not a gate). A close memory, or a
proposed slot, marked as the person's carries `saidBy: "they said"`. A copied label counts: the
row can't tell it from a stated one. When an `updates` settles (`changed`, `corrected`) over such
a memory and the new one isn't said to be theirs, or only copied the label, `settled.theirs` says
so. A plain `changed` gets the way back (turn it round), if it was only a guess; where the turn
would be refused or lose a date or an open item, or after a `corrected`, it only says to check
with them. Not when a `done` memory settles over an ask, a plan or a
proposal, nor when the old one was already behind a newer one of theirs, nor on a granted write-up, which can't settle. Not on a settle sent by itself, nor where
the update took another path (a belief, a core memory's pressure, a current-state fact).

**[M] A held `updates` answers in the same field** (2026-10-09, the update guard,
`schemas/CONTRACT.md` §5 1b). A `changed` or `corrected` at a memory that looks unrelated
comes back as `settled: {ok: false, held: true, reason: "looks-unrelated", how, holds,
over, title, text, detail}` — the old memory's own title and text, the two ids to settle with, and
`HELD_HINT`, the neighbours' ask said for this case. The held memory is not listed again
among the neighbours. Nothing else about the reply changes: the memory is stored.

**[M] A neighbour a later memory settled over is marked** (2026-10-11): `standing:
"earlier (now mem_…)"`, before its title (`recall/standing.ts#earlierMarkOf`), or
"earlier (its replacement mem_… has faded)" when what replaced it was forgotten (2026-12-22) — or
left out when the memory that holds now is already in view.

**[M] Open items a write looks like it settles are listed** (SO1 step 1b, 2026-11-07,
lightly held; `core/close-hint.ts`). A stored `remember` or `session_end` entry comes back
with `mayClose: [{id, title, folder, settlesWhen?, note?}]` and `mayCloseHint` when open
items from ANY folder share its subject: the same version series at or past the item's
(`interference.ts#subjectKeys`/`sameSubject`), the same pull request with a done verb
beside it (`prKeys`; items in the writer's own project only), or a version or PR the item's
`settlesWhen` names. Read in each memory's headline. Open only (unresolved, not parked, not
settled over, not protected), never a check or follow-up, never one in a folder the folder
setting has off, paused or observer; at most three, nearest first; none for an entry about
owner/us/me or a plan. One asked of the owner
carries `note: "asked of <name>: close only if this is <name>'s answer"`. Nothing is
closed here: the writing model decides. Counted: `open.close-hint.shown` (ref the entry:
ids, ms) and, for a close of a listed id through `updates` within seven lived days,
`open.close-hint.closed` (ref the item).

**[M] A rule or fact that holds until something** (FL3, 2026-12-16, lightly held; switch
`remember.HOLDS_UNTIL`, off by default; `core/close-hint.ts#holdsHints`). No new field: a
`settlesWhen` sent without `unresolved: true` is kept as `meta.holdsUntil`, and the answer says
so (`holdsUntil`, `holdsUntilNote`). One that reads as a date not yet past is sent on as the
`eventDate` too, by the cleaning (`server-args.ts#readHoldsDate`, said in `readAs`), unless an
`eventDate` was sent, the write is `done`, or it revises an open item (`openThreadOf`); a past or
unused date is said in `readAs`. No `holdsUntil` is kept on a write that closes an open item or
is `done`. A later stored entry whose headline says done the version or
pull request it names (the `settles-when` rule's own matcher, `triggerMet`) comes back with
`mayNoLongerHold: [{id, title, folder?, holdsUntil}]` and `mayNoLongerHoldHint`, at most three,
with `mayClose`'s fences (never owner/us/me or a plan, the entry or what it revises, a settled-over
memory, a closed folder; a PR in the writer's own project only). Nothing lapses: the writer
revises it or not. Counted: `holds.hint.shown` (ref the entry) and `holds.hint.revised` (ref the
rule, a revision within seven lived days). Recall's fact line says `holds until …`, and "(the night
read that it may have happened, <date>)" once the reflection marked it. `tools/list` is unchanged.

**[M] A day ahead an undated write names is said** (P8 lane P0, 2026-12-06, lightly held;
`core/date-hint.ts`, `McpServer#dateHintOf`). A stored `remember` or `session_end` entry that
sent no `eventDate` (nor cleared one), carried none over by revision, and is not `done`, whose
title or text names a calendar day still ahead (`time.ts#daysAheadNamed`: a day's number beside
a month, or an ISO date; a yearless one within 120 days), comes back with `dateHint` (the day,
the words that named it, the `updates` to send, quiet unless the owner said it) and `dateHintDays`, at most two. It stands in for
`reminderHint` when both would be said; that one still answers for weekday words. Nothing is
dated here: the date stays a field the writer fills. Counted: `write.date-hint.shown` (ref the
entry, the days).

**[M] The asks say a dated obligation is its own memory** (P8 lane W, 2026-12-06, words;
`core/date-hint.ts`). The Stop ask, the chat write-up ask and Codex's carry `DATED_ASK_CLAUSE`
(no field names, last in the ask's list); `session_end`'s entry `eventDate` carries `DATED_RULE`
(its admission is unchanged); the write-up door's `next` carries `DATED_WRITE_UP_RULE`, which
treats who said it as uncertain. One that needs preparing is dated the day the prep should start
(a single day: a range is listed as due on every day inside it). That an obligation for the owner
which only the assistant stated goes in quiet until they confirm, while a check or follow-up the assistant set itself stays plain, and a bare "ok" to something read out is not the owner's words: all said in words only. A date set ahead for preparation keeps the real due day in the entry's words.

**[M] Who said it decides how it speaks, narrowly** (P8 lane W, 2026-12-06, lightly held;
`counterpart-deposit.ts#speakerQuiets`, at the core deposit after the carry, so every door and an
embedder are covered). A `remind: "plain"` SENT on a write that keeps a date is stored quiet when
the memory's speaker (sent, or carried by a revision that left `saidBy` out) is `inferred`, or when a
`saidBy` was sent that cannot be read as owner, self or inferred ("them", "the bank"). `self` stands
as sent (the counterpart's own scheduled checks are plain; 33 of 84 plain dated rows in the
owner's store were `self` or `inferred`). Never a demotion: revising a reminder that is already
plain keeps it plain, and a plain carried over (not sent) is untouched. The result carries
`remindQuieted`, and the `reminder` echo says quiet; no note when there is no date.

**[M] A new dated write is shown the dated copies near it** (P8 lane W, 2026-12-06;
`McpServer#sameDatedOf`, `SAME_DATED_TUNABLES`). A stored entry that sets a new `eventDate` (not a
revision) comes back with `sameDated: [{id, title, eventDate}]` and `sameDatedHint` when its write
neighbours (words or meaning, any folder it may see; not the same call's siblings) hold a date not
yet past and within 3 days of its own; at most three. Nothing is merged: the hint says to put what
is new into the existing one (moving its date if this one's is right), then end this one's date.
Off with `SAME_DATED_TUNABLES.ON`. Counted: `write.same-dated.shown` (ref the entry, the ids).

## 6b'. Feelings across a revision (2026-12-21; lightly held)

**[M]** A `remember` that revises a memory (`updates`) and sends no `feelings` key at all: a `changed` settle (the
default) or a replace copies the old memory's feelings onto the new one, each at its own moment (`created_at`,
`recorded_day`), source, strength, valence, carrier and `beneath` link, and answers `feelings.carried: {from, count}`;
the old memory keeps its rows, and the store-wide feeling reads (`feelingsLive`, `feelingsSince`, `emotionCensus`, so
the feeling weeks, the mood, recall's feeling lane and meaning mode) count that moment once, on the newest
(`Store#notCarriedOn`, the shape of a merge's `notMergedAway`; only while the holder itself still counts:
not archived, not superseded). A `corrected` settle copies nothing: the answer lists
the old feelings as strings that can be sent back (`feelings.notCarried: {from, how, feelings}`) and asks for the
ones that still hold. `open` carries nothing. `feelings` sent, even an empty list or one the cleaning drops whole, are
the new memory's own. Not on a reader host (CX2). `server.ts#carryFeelings`; test: `feelings-carry-revision.test.ts`.

## 6c. Re-feeling while awake (2026-10-02, lane B)

**[M]** `note` takes `feelingsNow`: how memories this session was shown feel now, recorded
beside the first feeling (which is never rewritten), with or without `text`. One not shown
here — not delivered by `recall`, not a write's neighbour, not surfaced (a footnote is not)
by ambient recall for the session; kept per session — is refused with the way in (recall it by id). At most once a calendar day per
memory, five a call; source `awake`, `recorded_later` today. The path and the rest of its
guarantees are the reflection's (`dream/reflect.ts#Reflections.feelAgain`).

## 6c′. Re-marking while awake (2026-10-11, the about-marks lane)

**[M]** `remember` takes `remark: {id, about, why}`: what an existing memory is about,
changed in the moment, alone or beside anything else the call does. Only on a memory this
session was shown (the `feelingsNow` rule); recorded `about_by = 'self'` with the why (a
missing why is recorded as missing), through `counterpart.ts#markAbout` — the owner's
`counterparts about` path. A dream's or a reflection's words move only toward work or
world.

## 6d. The writer's three fields (2026-10-03, schema v12)

**[M]** `note` and each `session_end` entry (write-ups included) take `occurredOn` (when
it happened: a day, month, range or year, read by `time.ts`), `saidBy` (owner, self,
inferred) and `status` (done, planned, proposed, asked), all optional. **[M]** None of them
refuses a memory: one that cannot be read is dropped and said in the answer's `facts`, with
what to send instead (`server-args.ts#readWriteFacts`). **[M]** A revision by `updates` carries
each over from the memory it revises unless one is sent (null: none); nothing moves off the
old memory (`counterpart-deposit.ts#carryFacts`). **[M]** `occurredOn` is carried only by a correction
(`how: "corrected"`) or by an update told the same day; an update told on a later day has its own day, so
the old date is not carried, and the reply names it (`facts.occurredOnNotCarried`) with how to send it (2026-12-26). The days compared
are the ones lived: a write-up's own. The same words land again when `updates` names the memory that holds them and the
date sent is another (`#redates`). A `done` carried without its date does not settle a reminder (`meta.doneCarried`), and
the `earlier:` line in recall says when the dated one happened (`meta.dateLeftOn`). **[M]** A plan status (planned, proposed,
asked) is not carried onto a revision of a dated memory, or of an open item dated or not (W1, 2026-12-20), that
sends `unresolved: false` and no date of its own (2026-11-19); the reply says `facts.statusNotCarried`. Such a close
with no status sent carries no title either, and the reply asks for one (`titleAsked`), as a
`status: "done"` does. **[M]** `unresolved` left out at an open item is
carried over (UR1, 2026-12-06, `carryThread`), whatever `how` is sent: the item stays open on the new memory
until a write closes it with `unresolved: false`, `status: "done"` or `eventDate: "none"`; the reply's `thread` says `carriedOn` with a note. **[A]** The descriptions ask the writer to
resolve "last week" to a date at write time and keep `occurredOn` (when it happened) apart
from `eventDate` (a future date to be reminded on). Facts mode reads them (§6f).
**[M]** A done one dated today or earlier (SO1 step 2, 2026-11-07, lightly held): `status:
done` with an `eventDate` whose last day is on or before today, no `recurring` and no
`updates`, keeps the date as `occurredOn` (one sent too and different is kept instead), and
the eventDate is dropped and said in `facts.dropped` (`server-args.ts#doneDateAsOccurred`).
A date ending after today, a repeat and a revision are left as they were; `prospective/`
keeps a done row dated today or earlier out of Coming up whichever way it was written.

## 6d″. The write tools fail open (2026-11-13, owner-approved that day)

`remember` and `session_end` are the only road from conversation to memory, so an optional
field never costs the memory. **[M]** Each `remember` call and each `session_end` entry
(write-ups included) is cleaned before any reader sees it (`server-args.ts#normalizeMemoryFields`):
- **Kept always:** the content. The content-level refusals stand: no text, the stub floor,
  a duplicate, a credential alone, a size limit.
- **Read and said** (`readAs: [{field, sent, readAs}]`): enum synonyms for kind, how, remind,
  recurring, about, saidBy and status — only words that mean the owner in this tool's
  vocabulary read as owner ("user", "the user", and "them" for `about`), never a third
  person ("her", "him", "they", a name: dropped); `text` and `content` as one field, a list
  of strings joined as lines; numbers sent as text; a 0-1 number sent out of 10 or 100,
  read on that scale (never clamped); `eventDate` and `occurredOn` written as words ("next
  Friday", "Oct 15", "late October", "in two weeks", "yesterday", "this morning", "friday
  at 3pm"), or as an instant, read by `core/time.ts#readLooseDate` against the server's day
  in the store's zone (an instant with a zone is its day in the store's zone; a datetime
  with none is the day it names, never read in the server's zone), the field's whole value only (never a date out of the memory's
  text), no further than 10 years ahead or 100 back; `remove` given as an id; trait pole
  words ("bold — what showed it", `{toward}`) to their axis; feelings as strings ("self:
  relieved — the test passed"; whose defaults to self; "happy, sad" is two) or one string
  where the list goes; a session_end entry sent as a string, and `memories` sent as one
  object, a JSON string of a list or of one object, or a string — on an ordinary
  `session_end` and a write-up's answer alike. Text that starts like JSON (`[` or `{`) and
  does not parse as a list or an object is not read: `memories-required`, nothing kept, a
  write-up's part left open, and a handoff sent beside it still lands.
- **Placed:** a feeling with no core whose word is off the wheel takes a core from, in
  order, the thesaurus (`core/feelings-wheel.ts#FEELINGS_THESAURUS`), an "-ing" form of a
  wheel participle or a core, a typo-shaped misspelling of a wheel or thesaurus word (two
  letters swapped, one doubled or undoubled, and from 9 letters one dropped or added inside
  the word; never a substitution; ordinary words found one slip away listed in
  `NOT_SLIPS`) (`server-args.ts#placeFeelingWord`), or the embedder when one is live and
  sure (cosine ≥ 0.60 to a core's centroid and 0.15 ahead of the runner-up). The writer's
  word is kept as theirs (`other` + `other_word`). Never a guessed core.
- **Dropped and said** (`dropped: [{field, reason, sent?, note?}]`): whatever still cannot
  be read — one feeling or one trait alone, never its siblings; a repeat beside a date that
  is not one day (the date kept); a malformed side operation (`core`, `remark`, `remove`,
  `settle`, `feelingsNow`) sent beside text (the text stored; alone, it is still refused by
  name, there being nothing to keep). On claude.ai, `remove` beside text deletes nothing and
  keeps the text.
  Every drop carries a `note` saying what to send instead. A done memory's passed
  `eventDate` kept as `occurredOn` is not a drop: only `facts.dropped` says it.
- **Counted:** a remember or session_end call in which something was refused or dropped
  leaves one durable `mcp.write` row: entries refused by reason code, fields dropped by field
  and code (read off each answer's own `dropped`, the same way for both tools), how many
  values were read as something else, and the feeling words nothing placed — each one plain
  lower-case word of at most 20 letters, else `(phrase)`. A call whose values were only read
  as something else leaves no row. The `mcp.session_end` log line carries one count per
  refusal code. Codes, counts and those words only.
`remember/intake` stays strict; the cleaning only ever hands it what it takes.

## 6d'. Tags (2026-10-21, schema v14, wave 2 lane B)

**[M]** `remember` and each `session_end` entry (write-ups included) take an optional
`tags` list — a few words for what the memory is about — written to `memory_tags` in the
row's own transaction (`store/index.ts#insertOne`, `via` `write`), so a write that does not
land leaves none. **[M]** Loose first, as the three fields: each is normalized
(`normalizeTag`), and one that is not text, is too long, carries a secret, or comes past
the per-memory limit is dropped and said in the answer's `tags`; the memory lands all the
same. The screen is the core's (`core/tag-screen.ts#screenTags`), run by the door
(`server-args.ts#readTags`) and again at the core's seam (`carryTags`), so an embedder
calling `submitJot` directly is screened the same. **[M]** A revision by `updates` carries
the tags of the memory it revises unless it sends its own (null or an empty list: none; a
list that keeps no tag — all blank or all dropped — is read as not sent), recorded `via`
`carried`; nothing moves off the old memory (`counterpart-deposit.ts#carryTags`). A
duplicate's answer says its tags were not added. **[M]** Since 2026-12-29 `remember` and
a `session_end` entry also take `people` (`core/counterpart-types.ts#PEOPLE_FIELD`): names
or handles the writer says the memory is about, each given a person's card at once and
linked (`schemas/` CONTRACT guarantee 3; lightly held). Loose first: a name that is refused
is said in the answer's `people` and the memory lands all the same
(`test/named-people.test.ts`). **[A]** Nothing reads tags
yet: no recall result and no wake line changes with them (`test/tags-write.test.ts`); the
night promotes the ones that matter into subjects (lane B's second PR), and recall reads
them in lane E. Not stemmed at the write: the stored word is the word as sent. **[M]** The
night's tagging child (lane B's second PR) answers through the dream tool's `tags` phase:
without `tagged`, `merges` or `kinds` it hands back what to tag, merge and sort
(`core/dream/tags.ts#tagsBundle`); with them, it writes them as the night's
(`applyTagsAnswer`), each item it cannot take refused by name in the answer.

## 6e. Meaning mode (2026-10-03, Release B of deliberate recall)

`recall` with `mode: "meaning"` arranges what memory holds about a subject over time;
the reader interprets (`meaning.ts`). Working defaults, held lightly; the revisit checks
them.

- **[M]** The subject is read from the question: the cards its names reach
  (`Schemas#subjectsIn` → `memory_subjects`), the one it is about the arc and the rest
  one-liners (`meaning.ts#subjectOf`, 2026-10-09). A name the words before it ask about
  ("what has X been", "how has X changed", "about X", "my arc with X") ranks over a plain
  mention, and that over an aside ("been to Y", "since Y", "after Y"); a name joined to the one
  before it ("X and Y") shares its place; a name typed in lower case that its card
  capitalises ("will" for Will) is a step under the same place typed as written; the
  owner's own card leaves a place it shares; then the first named wins, memory counts
  only break a tie, and the answer says when more than one were asked about alike. The
  owner's "I" ("you" in the counterpart's voice) asked about is his card, except in a
  question about feeling or about "us" — and under any card named outside an aside:
  "what have I done on Driftwood" is Driftwood's, "how have I been since Driftwood" his.
  "us" (the words *us*, *ourselves*, *together*) is the memories marked
  `about: us`; a ranked question about feeling (`feeling-ask.ts`) with no card is the
  stamps that match it by word, core and whose — narrowed, when it names a topic no card
  holds, to the stamped moments the topic's words reach (none reached: all of them, and
  the answer says no card names the topic); with none of those, the question's rarer
  words and its meaning, and the answer says no card named it. A word the asker
  capitalised mid-sentence is a topic word whatever it is ("Will"), matched as typed.
- **[M]** The arc is the chapters (`epi_…#N`) that hold the subject — its memories
  written in a chapter's span, and the chapter's own words naming it — ranked by how much
  they hold and shown in time order, 8 to a page (`page`); moments a session wrote with no
  chapter, or under none of its chapters (their moments unknown, from before v12, or a
  later write-up), are an entry per session, labelled which. A long arc keeps its start, its end and
  its turns (the feelings' valence changing sign) on page 1; what is not on the page folds
  to one line per stretch.
- **[M]** Feelings are shown per entry with whose they are, the asker's and the other's
  side by side, never merged.
- **[M]** Faded moments (kept a fifth of their strength or less, `deliberate.ts#hasFaded`)
  are a few labelled lines after the arc, not in its slots. Readings (dream gists,
  reflection entries) that name the subject or cite its memories are listed dated; the
  dream journal stays outside. Open threads and reminders dated today or later are listed.
  Recurring subjects and feelings are laid side by side, unnamed.
- **[M]** A search writes nothing. `shown` is exactly the ids printed, for the seen set
  and quote credit.
  The rendered answer stays inside the 12,000-character list room (`fit`).
- **[A]** "us" is not triggered by *we* or *our*, which a question uses for joint work.
  A chapter address names a chapter, and `ids` / `handle` open it (§6f).

## 6f. Facts mode, and the recall tool's two modes (2026-10-03, Release B)

Working defaults, held lightly; the revisit (a few days of daily use) checks them.

- **[M]** A `question` takes `mode`: `facts` or `meaning`. With none it is a facts search,
  and the answer says so and names the other mode (`modeDefaulted`; 2026-12-22, #847). Until
  then it was refused (`mode-required`), so the caller had to say which question it was
  asking; a host that loads tools late guesses `{query}`, and some models took the refusal
  for memory failing. An unknown mode is still refused, naming both (`mode-unknown`): the
  caller meant something, and facts might not be it. `ids` and `handle` take none: a `mode` beside
  one is ignored and the result says so (`modeIgnored`). Each mode is its own path with
  its own ranking; the answer is its rendering, shipped as `answer`, with the `ids` it
  showed. Those ids feed the seen set (`note.feelingsNow`) and the `asked` records, so
  quoting their words credits at the boundary (`counterpart.ts#creditReferences`).
  `query` is read as `question` (2026-10-14, lightly held: the model sent it about twice a
  day and was refused `no-argument`); `question` wins when both are sent.
- **[M]** Facts mode (`facts.ts`) pools every memory the question's content words reach
  (each word's every hit, weighted by rarity), every memory linked to a card it names
  (`memory_subjects`), and the 100 nearest by meaning above this embedder's inline floor;
  a question that is only a time pools its window. Score is the sum over the ways matched;
  recency breaks ties only; the order is stable and pages by 10 (`page`).
- **[M]** A time in the question (`recall/time-ask.ts`) filters, by `occurred_on` or, with
  none, the learned date (the line says which); weeks and months stretch two days each
  side, "N days ago" one, dates stay exact, and so does a year ("last year", "this year",
  "in 2026": 2026-12-31, `time-ask.ts`'s header; a stated year is the person's fence, as a
  stated month is, with the count outside it and the best few from before it; a year that names a thing, "last
  year's taxes", "the 2026 budget", opens none; a year written out, "in 1987", is a guess and is lifted when
  it holds almost nothing, as an event anchor's window is); matches outside are counted as distinct facts,
  after the same folds and without the weak tail. "Last Saturday" (any weekday; "this
  past Saturday" too) is the most recent one strictly before today — asked on a Saturday,
  a week back — and exact; "this Saturday" and "on Saturday" are not read, since either
  can be the coming one. A word in front of a date bounds it (2026-10-09): "before" /
  "prior to" is every day before it and "after" every day after it, open-ended (the
  header says "through 07-21", "07-23 onward"); "until", "till", "up to", "up until",
  "by", "as of" and "as at" every day through it ("as of" since 2026-12-02, TW1: it had
  been that day alone, which cut every value stored before it); "since" from it to
  today, as before (a yearless "as of" not yet come this year is last year's: review of
  #904). When the date names a
  thing on that day ("before the 7/22 flight", "after July 22's standup": a "the" in front
  and a word after it, or an 's), "before" and "after" keep that day (review of #338). A
  bound does not stretch ("since" keeps a month's two days). A date is `2026-07-22`, `2026-07`, `7/22`
  or `07-22` (month first), `7/22/2026`, "July 22", "22 July", "July 22, 2026"; a year
  written with it is the year meant; without one, this year's when its month has begun,
  else last year's ("before 1/5" asked on 01-03 is through this year's 01-04) — except
  that under "since" or "after" a day that has not come yet is last year's ("since 10/25"
  asked on 10-03 runs from last year's 10-25; 2026-10-09), and under "before", "until"
  or "by" it is the year, last, this or next, whose date is nearest today ("by 12/20"
  asked on 10-09 is through this year's 12-20, review of #345; "by 1/5" asked on 12-28 is
  through next year's 01-05, 2026-10-10; "until Dec 30" asked on 01-03 is still last
  year's). An amount is not a date: a
  `7-8` or `1/2` with a unit after it ("7-8 hours", "3/4 cup", "1/2 of it"), a price
  ("$5-10"), or a fraction after a word of quantity ("cut it by 1/2"; "finish by 1/2" is
  still January 2); one written with a leading zero ("09-28 minutes") is a date. A range
  of days or weeks ago ("3-4 days ago", "two or three weeks ago") covers both ends
  (review of #345). A RANGE of days (2026-11-13) is one window, exact: "between 12 and
  18 October", "from 12 October to 18 October", "Oct 12-18", "12-18 October", "the 12th
  to the 18th of October", "10/12 to 10/18" (a bare day takes the other end's month;
  yearless, the first end's year as a date alone and the second the next time it comes
  round, so a range across the new year ends in January; a year roll longer than 62 days
  is no range; a bare second day ends a range only before the text's end, punctuation
  or a year, so "Oct 5 - 12 attendees" is October 5; a bound word in front bounds the
  range, "by 10/12-10/18" through 10-18); before, one end alone was read ("between 12 and
  18 October" was 10-18, "from 12 October to 18 October" was 10-12, "Oct 12-18" was
  December 18). Forward words (2026-11-13):
  "tomorrow", "the day after tomorrow", "this weekend", "next week" (next Monday to
  Sunday), "next month", "the coming week" / "the week ahead" / "the next week" (today and
  the seven after), "the next N days", "the next month" (rolling); a window still to
  come does not stretch, and hides no topic (2026-12-26, below: until then a match with no
  date of its own stayed as a result, review of #815).
  "This week" and "this month" end today, as before.
  "Upcoming", "next Saturday" and "this Saturday" are not read. **A window whose days as
  asked run past today, or that is today alone, also takes a memory by its reminder
  date** (`event_date`;
  2026-11-13, lightly held) when that date falls in the window's days as asked
  (unstretched), from today on: a repeat by its occurrence there (`occurrenceBetween`,
  as the wake finds it), an occurrence closed as done skipped for the next; a one-off
  marked done whose date is today (`prospective/derive.ts` "done"), or due today and
  said done by a newer memory (the wake's `happenedAlready`, fenced to the asking
  folder), is not taken, nor the earlier version of a `changed` pair (a reminder moved
  out of the window is not in it). Asked as only time, such a window lists by date.
  Asked with topic words, the reminders due in it that no way reached follow the page
  under `also due in this window (N), not matches (open any by id):`, one line each
  (`- <title> · due Thu 10-15[, every Tuesday] · mem_…`), by date, at most 10 and `+K
  more`, from `Store.datedMemories` and the repeats through the same `dueIn` rules and
  visibility; never in `matched` or `ids`, never credited, never a match on any page, a
  near-duplicate left out, or a version folded under one (review of #817); a day-dated
  reminder first by date, then month and range ones (a month reads `due in October`);
  page 1 only; dropped first when the answer runs out of room (2026-11-13). The
  line says `due <date> (in the window by this date)`. A window wholly in the past or
  otherwise ending today ("this week"), an open end ("after 7/22"), an anchor, a clock time and a soft word read no
  reminder dates: past-only questions answer as before. "Around the X"
  resolves X to the date of its best word match, shown in the header; "the last session"
  is the session "Last here" names (else the newest here), whose rows lead.
- **[M]** **Where a time stops filtering** (P1, 2026-12-10, from the BEAM loss read;
  lightly held, revisit after the re-run). A clock time with no day named ("what did I
  decide after 9 PM?") is read as today's, its words kept in the question; when today
  holds nothing at that time and another day does, nothing is filtered by date
  (`TimeAsk.bareClock`). In a question about the time between two things ("how long after
  … by early June", "how many days passed between", `time-ask.ts#INTERVAL_ASK`) the time
  is a landmark: read soft, its matches first, nothing filtered ("what did I decide
  before early June?" is still a fence). A window that holds at most `FACTS_THIN_INSIDE`
  (1) match with at least `FACTS_THIN_OUTSIDE` (10) outside it filters nothing either:
  every match is ranked as with no window, those inside it first; only for a window the
  system guessed (an event anchor, a bare clock read as today), never a day, range, week
  or month the person stated, which keeps its fence and its best few from before it
  (review of #985 and its fix round: on the BEAM 100K replay it fired on 29 of 99
  windowed calls as first built, 21 of them stated days; on anchors and bare clocks only,
  6; on 69 live windowed questions, 0). Either way the header
  says so (`time: <cue> → <window> — only 1 match inside it and N outside, so nothing was
  filtered by date; inside it first`), and a line (`nothing [more] inside the time asked;
  outside it, ranked by match:`) stands where the window's own matches end; no
  before-block then. Not for a question that is only time, a window still to come, a
  cutoff with an open start ("as of", "until", "before": #904's state then) or the last
  session. The recall event logs `time: "thin"`.
- **[M]** **A window that filters shows its best matches from before it** (TW1,
  2026-12-02, from the OM-5 HaluMem read; lightly held, revisit after the re-run). After
  the results, under `outside the window, from before it (the best N of M; not in the
  time asked):`, at most `FACTS_FROM_BEFORE_SIZE` (3) matches wholly before the window
  (`beforeWindow`: event date, else learned date; never one with a reminder date on or
  after the window's first day, or a repeat), each shown as a result is but led by a
  dash: only those that would have ranked among the window's top 3 had it been lifted
  (all of them when it holds fewer than 3 results, none when its top 3 all score at least
  as high), above the outside count's weak bar, never a near-duplicate of a result or of
  each other. The block never takes a match from after the window ("as of", "until" and
  "before" ask for the state then, so a window with an open start shows none), and a
  window with an open start and a closed end ("as of", "until", "by", "before") never
  folds a version up to one dated after it (review of #904): asked "as of Sep 5", a job
  changed in November does not replace the one that held then, which stays the result
  with its `earlier — now <id>` line; the later one is counted outside. Every other
  window ("last week", "in September", "on <date>", an anchor, the last session) folds
  as before, the current version leading with the older one on its `earlier:` line:
  there a time is often only a cue, and the person wants the state now (coordinator's
  ruling, 2026-12-02). A time still to come has a block of its own (next). Never in `matched`, never a
  result or a rank; in the answer's `ids` only when the answer kept the block
  (`renderFactsShown`: shown with their words, seen and quotable; dropped for room, not).
  Page 1 only; not for a question that is only time. Dropped when room runs
  short right after "also due", before the title tail and before any excerpt is cut.
  With nothing inside the window, the answer says "Nothing matched inside the time
  asked." and shows them. M counts only the matches before the window above that bar
  (the header's "N more match outside it" counts both sides). On the result (and
  `counterparts ask --json`) they are `fromBefore: { items, of }`; `counterparts ask`'s
  short list and the dashboard's ask say how many match outside the time asked and how to see
  them, not the memories themselves (`ask --full` shows the block). In a
  window with an open start, of two matches that tie, the one that happened later leads
  (event date, before the learned time). A yearless "as of" a day not yet come this year
  is last year's (`time-ask.ts`), where "by" and "until" take the nearest.
- **[M]** **A past time filters; a time still to come orders** (2026-12-26, from a benchmark loss read; lightly held).
  - A window that starts today or later ("next week", "tomorrow", "January 20" ahead, "today" not asked about the past):
    what is dated or due in it is the result; then, under `told before it, not dated in the time asked (the best N of
    M):`, at most `FACTS_FROM_BEFORE_OPEN_SIZE` (5) matches wholly before it, whatever the window holds, each above the
    outside count's weak bar, never a near-duplicate of a result, a repeat, or one with a reminder date on or after the
    window's first day (`beforeWindow`). A memory with no date is dated by the day it was told, so it is there too, never
    an unlabelled result. Never in `matched`; in `ids` when shown; page 1 only; not for a question that is only time. A
    window that began before today and runs past it ("in December", asked in mid-December; "my goals this year") shows
    it when it holds no match, or when the question is not about the past (`PAST_ASK`; 2026-12-31), and then
    `FACTS_FROM_BEFORE_SIZE` (3): it may ask about the past. On
    the result `fromBefore: { items, of, ahead: true }`; the recall event logs `time: "told-before"`, `matched` beside it.
    A match inside it is weak by the best score anywhere, not the window's own, so something else dated then never
    leads for want of a better one; what that drops is under "also due" when it is due then, else counted as weak.
  - "By", "until", "through" or "before" a day or period today or later, with no topic and not asked about the past
    ("what do I have to do by Friday?", `dueBy`), lists what is due, or planned for a day, from today through it (for
    "before", through the day before it), soonest first. First comes what is overdue and still owed, as "Coming up"
    reads it (due in the last `GRACE_DAYS`, 7, any folder's), with `overdue: true` and `, overdue` on its `due` line;
    a repeat missed last time shows that day, with how many days late and its next one (2026-12-31). A memory with no status is planned for its day when that is today, or
    was still ahead when it was told. What was only told or done in that time is not in it; "by today" also takes what
    was told today with no day, planned or left open. "Before my trip on the 14th" takes the trip's day and ends by
    saying so (`time.beforeEvent`). `time.dueBy` marks the answer, and with nothing in it the answer says so. Page 1
    counts what is older and still owed under the `time:` line (`time.olderOpen`; no repeat, nothing said done since,
    a near-copy for the same day once): `older: 3 reminders more than a week late are still open; to read them, recall
    with ids: …`, the newest `FACTS_OLDER_IDS` (10) by id. With a topic nothing here applies. "As of" today, with no
    topic, is today's window. "Due", "plan", "plans", "planned" and "scheduled" are no topic for a time still to come
    (`LIST_WORDS`): "what's due next week?" and "what are my plans for next week?" list that week. After it, except for
    "due" alone, come plans with no date: `planned, with no date given (the newest N of M):`, at most five, page 1 only,
    status `planned` or, with none, a word of the question; never `proposed` or `asked`, nor one closed, done or
    replaced (`fromBefore.undated`). They are the results' own rows, so shown or not by the same rules.
  - The header counts what lies outside the window (`· N more match outside it`), whether or not the window holds
    anything; more than five adds `; ask again without the time to see them`. Nothing matched but something due then
    says that, not to try other words.
  - "Tonight", "this evening" and a clock time today, still ahead and not asked about the past, are today's plan: the
    clock filters nothing.
  - "Last time" with a topic ("what did we decide last time about the wall") leads with that session's rows and filters
    nothing (`time: last time → <date> (session <id>, its rows first), nothing filtered by date`). Alone it is that
    session. "The last time we discussed it" is our talk's too; "the last time I went to the dentist" is the visit's: no
    time is read.
- **[M]** **Nearer the edge, nearer the state asked about** (HR2, 2026-12-10, from the
  OM10 HaluMem loss read and its review; lightly held, revisit after the answer-only
  run). Ranking and the before-block only; no window, bar, count or fold changes.
  - **An open end** ("after D", "since D"; a stated window whose end is open or today,
    not an anchor): the before-block keeps the picks above, exactly as chosen, then adds
    matches wholly before the window ranked by `score + FACTS_BEFORE_EDGE_WEIGHT` (0.35)
    `× best match anywhere × edgeNearness(days before the window's first day)`
    (`edgeNearness`: 1 on the day before the window, ½ at `FACTS_EDGE_HALF_DAYS`, 30),
    each above `FACTS_BEFORE_OPEN_BAR` (½) of the block's bar and the weak bar, up to
    `FACTS_FROM_BEFORE_OPEN_SIZE` (5) in all; the block is
    shown in that blend's order. Those added (`FactItem.edge`) are shown at 300
    characters and are left out first when room runs short, before any result steps back
    from 700 (LC1): they never cost a result its room, nor `ids` a place.
    Every other window (a day, a range, a week, a month, a cutoff) keeps the block above.
  - **Inside "as of D" / "as at D"** (an open start, a closed end): each match gains
    `FACTS_EDGE_LEAD` (0.1) `× the best match × edgeNearness(days before D)` for the ORDER
    only (`Candidate.lead`, after the weak tail is cut): among matches within that margin
    the one nearest D leads; a match stronger by more still leads. "By", "before",
    "until" and "through" keep their order.
  - **A stated time before anything remembered**: a day, range, week or month the person
    stated (not an anchor, a soft word, a clock, a cutoff with an open start, a window
    still to come, or a question that is only time) that ends before the store's first
    dated day and holds no match shows, under `nothing is dated that early (the first
    dated is <date>); the best N of M outside the window:`, its best
    `FACTS_FROM_BEFORE_SIZE` matches outside it, by match,
    above the weak bar: on the result `fromBefore: { items, of, early }`, in the
    answer's `ids` as the block's are. The first day is the earliest day-precision date
    on the fields a past window reads (event, learned, a chapter's headings; not a
    reminder date); a year-only date or none never counts. The recall event logs `time: "early"`.
- **[M]** **Soft time words do not filter** (2026-10-20, from the benchmark loss read;
  helps real recall too; lightly held, revisit — an experiment, Mike's go via BENCHMARK).
  "lately", "recently", "these days", "nowadays" (`time-ask.ts#SOFT_WORDS`, read after
  every explicit window, so "recently, in September" is September) leave every match in;
  those inside the past week gain a quarter of the best match's score, for the order only
  (`FACTS_SOFT_RECENT_BONUS`, after the weak tail is cut). The header says `time: lately →
  09-27..10-03 first, nothing filtered by date`; the durable row's `time` is `soft`. A
  question that is only the soft word ("what happened lately?") keeps the past week as its
  filter. Explicit windows ("last week", "in September", "since 10-12") are unchanged.
- **[M]** Rebuilt here, not inherited from ambient: a chapter and its copy are one result
  (the chapter, labeled journal); near-duplicates (token overlap ≥ 0.85) are left out and
  counted; the self page and handoffs are never results.
- **[M]** Each result: title and id; `you said / I said / inferred · status · happened <date>
  | due <date> | no event date` (`due` is the reminder date, 2026-11-13: a repeat's
  occurrence with `, every Tuesday`; a repeat whose last occurrence went by and is still
  open, by the wake's own rule (`prospective/windows.ts#recurringWindowAt`, not closed as
  done), is that occurrence, `due Thu 2026-12-31, every December 31, 1 day overdue, next
  Fri 2027-12-31`, with `overdueDays` and `next` on the item, and after its grace the
  next one again (2026-12-31); a due date `FACTS_DUE_WHOLE_DAYS` (183) or more from today
  is written with its year though the year is this one; beside `happened` only when it is
  another day; "no
  event date" only when it has neither, since a memory with a reminder date read as
  having none); `learned <date> in <dir> · <who> · CURRENT`; earlier versions folded
  (in-place `versions`, and `changed` pairs — an earlier one that matched brings its
  current one in); corrected ones never results, but named under the one that corrected
  them — `corrected (was wrong): "…" (learned <date>), corrected <date> · mem_…`, the
  ones the question's words reach first, then the latest, three at most and the rest
  counted (2026-10-09: archived, a corrected memory is out of the word index, and a wrong
  correction made a true one unreachable); `open` and unsettled pairs named —
  never naming a removed memory.
  Unknown fields say so. A body whole up to 700 characters, a longer one a 700-character
  excerpt (`FACTS_WHOLE_CHARS`, LC1 2026-12-10; was 300), a journal chapter 300; a short
  body the head line already says (no title, or a title that is the words) is not said
  again under it (2026-11-27). The excerpt is the body's head unless the question's words
  reach a later part better (QX1, 2026-12-01; `deliberate.ts#focusExcerpt`). Each window
  scores the question's distinct stemmed terms it holds, each weighed by its rarity as
  the ranking weighs it. A window moves the excerpt only when it scores strictly more
  than the head AND holds a term the head lacks weighing at least half the question's
  heaviest term (`EXCERPT_MOVE_SHARE`; variant B — a gain of common words is not
  enough). Otherwise — a tie, no term, no match — the head. A moved
  excerpt KEEPS the head (variant B, from the OM-3 re-run, where windows that dropped a
  head's date or main fact broke answers): the body's first sentence, or its first 100
  characters at a word when it runs past 200, then " … ", then the window in the room left
  (700; 600, 500, then 300, for an answer stepped back; 300 for a chapter).
  **WHOLE SENTENCES** (2026-12-22, `core/excerpt.ts`): head and window finish the
  sentence their room runs out in, or, when that doesn't fit, close at the last sentence end
  before it that keeps the match; then the whole sentences in the next 80 characters come along, and a longer
  one within the same reach that limits sharing (`ASKS` and `HELD`, an English word list). The window
  opens on a sentence too, never on a clause after ";" or ":", and earlier for a short
  sentence or a limit on sharing before it. Past the room by half of it at most (200 at
  most), twice: `mostShown`. With no sentence end in reach it is cut at a word. Whatever
  is left out is said after the words, counted: `[812 more characters: open it]`, or `[cut
  mid-sentence, 812 more characters: open it]`; the id is on the head line (a turn's loud line,
  which shows none, names it).
  Why: a confidence was passed on every time an excerpt cut off its condition, and "…"
  was not read as a warning. In a facts answer the sentence left out that the word list
  knows, nearest the match, a request or a promise first, is shown after the note, at every step (`focusWithRequest`; past 240 characters, the part around the limit), and a memory with
  under 300 characters left is shown whole when the answer fits that way (`FACTS_FILL_CHARS`).
  A condition the list doesn't know, further off, is NOT shown, and nothing says that there
  is one: only how much is missing.
  When that sentence only repeats the title (the head line shows it), the window has the
  room alone, "…" in front. A memory with no title has its first 80 characters on the head line,
  and the kept head part may say them again: on purpose — the excerpt is read as one piece,
  and the head line is cut at 80 where the head part runs to its sentence's end. "Heaviest"
  is taken over all the question's terms, not only those the body holds. Among qualifying windows a tie goes to the
  earliest. Cut shorter for room it stays on the window's heaviest term: at 150 the head
  part is cut to 50 characters at a word, at 60 it is dropped (review of #900). A journal
  chapter's excerpt moves the same way, inside the chapter the question reached, its
  heading line in the head part. The match's place rides on the item as `focus`
  (offsets into its excerpt), so `counterparts ask --json` shows it too. From OM-3: 26 of
  190 misses had the answer in a shown memory past its head; the first version (moving
  without a margin, dropping the head) moved 1,423 of 1,540 questions' excerpts for net +11
  at about twice the noise. Lightly held: kept if the OM-3 re-run helps or is neutral and
  it reads well to a strong reader.
- **[M]** The header counts distinct facts; "may not be everything" only when the meaning
  cap cut or weak matches (below a fifth of the best score) were left out. Faded matches
  (below reach — `deliberate.ts#hasFaded`, the rule meaning mode shares) are ranked with
  the live ones by how strongly they matched, bodies shown, each labeled `faded: weak,
  below reach` (2026-10-14, lightly held: it was "not used for a long while", false for a
  memory two days old that simply started weak); the header counts them (`3 of them faded`). Revised by b2+f8,
  2026-10-10, from Mike's 2026-10-03 ruling (title lines after the results), lightly held:
  the benchmark lost 15 counting answers to the faded lines (bench R2-2). Being shown
  credits nothing; an open or a quote credits as for any result. The whole answer stays
  under 12,000 characters, but for the lines below.
- **[M]** **The folded memory that matched, under its summary** (2026-12-22, lightly held;
  `facts-part.ts`; switch `recall.FACTS_FOLD_PART`). Under each summary shown with its
  words, one line for the one folded memory in it that matched best, by the score it
  already had, with its speaker and status: `earlier part of this
  (you said · done · learned 10-26): "…"`. Whole up to 1,200
  characters, then cut at a sentence end; its id when cut, or when no `part:` line gives it.
  **Never an old state as the only word**: when a newer memory in the same summary also
  matched and passes every rule here, the best match of them (the newest on ties) is in the same line, `; later: "…"
  (you said · done · learned 10-29)`, by its title, or about 90 characters of its opening when
  the title says little; the two are shown together or not at all. When more passed, their
  number: `; +1 newer`. Newer is saved later and not about a time more
  than 30 days before the day the first one was learned; the first one's event date is not
  asked (a trip still to come is cancelled before it). For one that matched but was
  changed since, its last replacement is named, itself, even if folded since, at the match's
  score; nothing is added when that is the summary above. When it may not be named (not this
  asker's, a journal or night entry, held, outside the window, not later), or the one that matched is in an unsettled
  pair or disagrees with another: no line. A speaker or status nobody recorded is left out. One withheld from this
  asker (held, closed, another project, outside the window) is not hinted at.
  **The page is otherwise the same, byte for byte**: it chooses its step first, and the
  lines have their own room, in page order: the first always, then up to 18% of the page
  (`FACTS_PARTS_SHARE`); one that doesn't fit is left out whole. They are in no count and not in `ids`, so showing or
  quoting one credits nothing, and they go first if the whole result has no room. **When
  unsure, no line.** Never for a question that is only a time; a weak match; words the
  summary already says; a memory that anything but a fold was settled over (or over any
  summary it went into, the one on the page included), that is in an unsettled pair or
  disagrees with another, or was rewritten since; one outside the window asked; one removed or held for
  deletion, or made from one that was, however far back; one closed by the folder setting, or
  another project's work (`Counterpart#anotherProjects`, ambient recall's rule).
- **[M]** **The title tail** (2026-10-20, from the benchmark loss read; helps real recall
  too; lightly held, revisit ~10-27 — an experiment, Mike's go via BENCHMARK). After the
  page's results, up to `FACTS_TAIL_SIZE` (20) of the next matches in rank order, one line
  each: `next 20, titles only (open any by id):` then `11. <title, cut at 80> · <id> ·
  <event date, else learned> [· faded]` (a chapter `[journal]`; one settled over and shown
  on its own, its current version hidden from this asker, leads with `earlier (now …):` as
  its body would say `earlier — now …`; review of #544). They are the next pages'
  results, in the same order; the header and paging are unchanged ("N more → page 2"
  still counts from the page). A listed line is NOT a result: it is not in `ids`, the seen
  set or the `asked` records, so neither listing nor quoting its title credits anything;
  opening it by id credits as any open. The durable `mcp.recall` row carries it apart, as
  `tail` (count) and `tailIds` (bounded), so a later open can be joined to it. About
  2–2.3 KB with titles cut at 80 (`FACTS_TAIL_TITLE_CHARS`, LC1 2026-12-10; was 48). When
  the answer runs out of room, every excerpt steps back from 700 to 600, then 500 (2026-12-22), then to the 300 excerpt, first
  (LC1: the one QX1 would focus at 300, `FactItem.short`), then "also due", the matches
  from before the window and this tail go, before any excerpt is cut below 300
  (then excerpts 300 → 150 → 60 → 0; review of #544 — it went after the cut to 60 before). The room the
  step leaves shows results whole, the best first, one at a time (2026-12-23, `wholeInRoom`): those the 700 step shows
  whole or with little left. Whole or not at all, and nothing the page shows is shown less. Only deliberate facts answers change — ambient footnotes and meaning mode
  do not. Size and wording are for Mike's review.
- **[M]** `ids` / `handle` read a chapter address `epi_…#N` as that chapter
  (`self/chapter-address.ts#resolveChapter`): its words, `address`, and its `moments`.
- **[M]** `ids` / `handle` read a dream's id `drm_…` or a reflection's `rfl_…` as a
  read-only summary in `nights`, beside `memories` and never in it (`nights.ts#readNight`,
  2026-10-20). A dream: date, state, title, its journal (cut), the counts of what still
  stands (`dreams.counts`), the memory ids each kind of change touched (12 per kind, the
  rest counted), its gists' words when short (12 gists, the rest counted), and the
  reflections after it. A reflection:
  date, title, the entry, the share and whether it was told, what it cited, the closes
  proposed and done, and the page version it wrote. **Opening a night credits nothing** —
  no memory is delivered, so the credit pass, the seen set and the handle log have nothing
  to key on; the ids it names open as memories, credited as any open. (The confidentiality
  boundary that withheld a night from a non-owner was retired 2026-10-21, §5 G6.)
  Nights share the by-id answer's room (`RECALL_ID_RESULT_CHARS`, weighed as `boundById`
  weighs): one past it waits by id in `waiting`, as a memory does. An unknown night id is
  `handle-unknown`. Under observer a night opens as a memory does (§5 G5), and the dream is
  not marked recalled. Every dream in
  `nights` carries `label: "[dream]"` and `dreamed: "dreamed, not lived: …"` (D1,
  2026-10-27), and opening one notes it recalled (a `dream.recalled` event, so it keeps its
  reach — `dream/recalled.ts`); no memory is credited.
- **[M]** `ids` / `handle` open a HANDOFF (`sch_…`, or its exact title) only in the folder
  it was left in (2026-12-04, handoff INTERFACE-GAPS §2): the server passes its folder
  (`DeliberateOptions.scope`, empty included), and another folder's handoff is
  `handle-unknown`, the same answer as an id that does not exist, before the night's
  `closed-to-the-night`. A title match skips it before counting, so it is never named as
  ambiguous. Both folders are compared trimmed, so whatever `recall "handoffs"` lists opens; a
  retired or expired one still opens in its own folder. `remember`'s and `session_end`'s
  `updates`, and `settle`'s `over`/`holds`, never reach a handoff from any folder. They
  answer as for a missing id: unresolved, `target-unresolvable`, `unknown-memory`. The console passes no folder and
  reads every row. Other handle kinds are unchanged by this. Tests: `test/handoff-read-scope.test.ts`.
- **[M]** A QUESTION reaches dreams by what they were about (OL1b 2026-10-26, extended by
  D1 2026-10-27; `nights.ts#nightsForQuestion`, dream CONTRACT rule 2 and G6): beside the
  answer in `nights`, and in the answer's own words — `[dream] <title> · drm_… · dreamed
  <date> · <why>`; for a question that names dreaming, with an excerpt, after the answer's
  head and before its results, and the "[dream] = dreamed, not lived" gloss once at its
  end. A question naming dreaming: its content words or their
  meaning (`DREAM_RECALL_NAMED_FLOOR`), and the newest journaled dream — first when it asks
  when — among its recent dreams, faded or not. Any other question: meaning alone, at
  `DREAM_RECALL_MEANING_BAR`, at most one, only a dream still within its reach, shown as
  one line (no excerpt, no gloss) AFTER the results; none without an embedder. The folder
  rule goes by where the dream ran (`dreams.scope`), not what it is about: a dream run in a
  folder set off or paused is not read from another by a question or "last dream",
  filtered before the lookback limit; a `drm_` id opens anywhere. A session with a dream
  begun (the dream's own background agent) gets no dreams beside its answers. The durable
  `mcp.recall` row carries `dreams` (id, why, meaning score) and its `chars` is the answer
  as shipped. A dream that would carry the result past its ceiling stays out and the
  answer is not cut for it.
- **Deleted promises (Mike, 10-03):** "effort lowers the bar but never removes the hard
  gates: a memory the conversation did not reach stays dark"; "the lower-confidence tier is
  labeled"; "a question about time is answered with the session it means first, marked
  `recent: true`" (replaced by the time filter and the session anchor); "a question about
  feeling is answered from the feelings recorded on memories" (meaning mode's now);
  "considered is reported beside `consideredCap`" (the count header replaces it).

## 6g. The host's morning-share setting (2026-11-13, an experiment, lightly held)

`openServer`'s `shares` / `sharesPerWeek` go to `Counterpart.open`; the stdio entry point
(`bin/serve.ts`, where the night's reflection finishes) and `remote/bin/serve-http.ts` read
them from the configuration's `shares` / `sharesPerWeek` (`config.ts#shareOptions`, lenient
and quiet: anything but `"on"`/`"off"` and a number of zero or more is ignored). The reflect
tool answers a held night with `share: {offered: false, reason: "host-off" | "weekly-cap"}`,
and with shares off the wake carries no share offered earlier (`Reflections#carryLine`).
The rule is `core/dream`'s (its CONTRACT, the share). Absent: on, no cap.

## 6h. Past sessions' words: recall's `transcripts` mode (P8 lane S, 2026-12-06)

`transcripts.ts`. Offered only when the entry point hands the server a wiring
(`McpServerOptions.transcripts`, `bin/serve.ts`, never for Codex) and the client is Claude
Code's (never Desktop's, claude.ai's or hosted's: their lists are byte-identical to before).
`mode: "transcripts"` with a question searches; `handle: "transcripts"` lists; `handle:
"log:<session>#a-b"` reads a window. Guarantees: every hit is dated, labelled log text, and says
"a newer memory mentions this: <date> (<id>)" (lane S2: a word-overlap guess, labelled as one) when a live memory on its subject was written after it; a search
sees only the session's own project (lane S2, `transcripts.ts#folderRule`: a git repository's root, subfolders and
worktrees; a folder in no repository exactly; the home folder only itself, even as a dotfiles repository), unless the
owner set `"transcripts": {"everywhere": true}`; each turn's own working directory is checked against the folder rule at
every answer (a subfolder set to observer after it was indexed is refused);
the fence is read at every call; a short refresh (150 ms, 100 ms busy wait) runs first and what it
left is counted; caps: 20 hits a page, 50 in all, 12 KB; a window 40 turns, 24 KB. Reads only:
no memory, credit, seen set or row with the question's words (one ring event,
`mcp.recall.transcripts`, with the kind of ask and the outcome). A person's turn says how sure it
is theirs (`whoSaid`: from you, user turn (unverified), pasted or long enough to be, another session's or agent's
message (not the person)); `who: "owner"` returns only the first two. The fence is in
the search query (a temporary table of allowed sessions), so a busier folder can't crowd this one out. A night run's session is
refused. Where it is not offered (no wiring, another host) these calls answer exactly as before the
lane (`mode-unknown`; a memory titled "transcripts" opens by its handle); a search with no match
adds that a memory may still have it (`MEMORY_MAY_LINE`, 2026-12-22; weak matches are not told apart from good ones, so nothing is said of them); no FTS5 answers "search
unavailable". Answer room is counted in wire characters (`fit#wireChars` of the escaped text).
The `still open` handle carries the check-before-advising line when it is offered.

**The trigger stays pluggable** (the coordinator's ask, 12-06, from the n=51 replay: with memory in
hand the model rarely searches, so when a search fires may matter more than the index). The mode's
search goes through one entry point with no surface, `adapters/transcripts.ts#searchLogs` (fence,
folder rule, bounded refresh, dated hits), and `transcripts.ts#memoryNewer` (which hits a memory
overtook). The wake, `still open` or `coming up` may call them unasked later; nothing renders
differently today, and the design waits on Lab's count of searches per arm.

## 7. Open questions

1. **Does `note` still need to exist** once the experiencer writes at every session end?
   Its job is the in-the-moment mark, which the jot channel also serves. Two doors to the
   same room is how v1 ended up with a self-store nobody called.
2. **What does `status` show?** v1's answer grew into a dashboard. The useful minimum is
   probably the symmetry counters (created versus exited per kind, up-moves versus
   down-moves) — the numbers that made v1's pathologies visible — not a store census.
3. ~~**Should `recall` expose the confidence label as a tier name or a number?**~~
   **Moot 2026-10-03:** the tiers are retired; a facts result says how it matched (its
   ways) and the header says when the tail was weak (§6f).
4. **NAMED GAP: the stated-emotion gate cannot supply the `emotional` dimension.**
   The obvious brain-faithful move — affect at encoding stamping a memory vivid — is not
   available here, for two separate reasons, and neither was papered over. (a)
   `encode/emotion.ts#gateEmotion` returns a `DurableFeeling` of `{type, subject}`: a
   feeling that SURVIVED, with no magnitude anywhere on it, so there is no number to feed
   `emotional` without inventing one — and inventing one is retro-typing emotion, which
   §3 forbids. (b) These tool schemas expose no `feeling` field at all, so on the MCP
   door the gate has nothing to fire on in the first place. Closing this means deciding
   what a feeling's magnitude IS (a fired-cue count? a stated intensity the author
   supplies alongside the type?) — a design question, not a wiring one. Until then the
   author's own `emotional` score is the only route, which is why it is now exposed.
   **ANSWERED 2026-09-25/26:** a stated intensity. `note` and `session_end` take
   `feelings` (schema v7), each with its own `strength`; since emotion part A the
   strongest of those and `emotional` is the memory's intensity, which lifts its height
   and slows its decay (physics §5.10), and a recent one sets the mood recall matches
   (recall G18; off since 2026-10-10, both mood weights 0). A lone `emotional` score was already kept on the row by `mint.ts`; the
   battery now reads it the same way (`bridge.ts#dimensionsFrom` pads a missing
   dimension with 0 instead of dropping all three). The stated-emotion gate still
   supplies no number, and still must not.
   *Trait nudges (2026-09-27)* ride the same two doors and `reflect finish` as a
   separate field, `traits`, on a fixed seven-axis vocabulary. They are display only:
   nothing the doors write there changes salience, decay, recall or the core.
5. **Is four hours the right TTL?** CAL. Every Stop refreshes the clock and the ask is
   delivered AT a Stop, so the window only ever bounds the gap between an ask and its
   answer: four hours is far past any plausible think-time and comfortably inside a day,
   so last night's session cannot be claimed into today's memory. The number to watch is
   `session-not-live` refusals — more than a rare one means the window is wrong.
   **ANSWERED for the remote door, 2026-12-23** (claude.ai, ChatGPT; `CLAUDE_AI_HOST`): there it was
   wrong. The window guards against a server that outlives its session; a remote chat passes its own
   id, so an old id means the old chat is back. A NAMED id is taken, by every tool, for as long as its
   record is kept (`SESSION_PRUNE_MS`, a week since its last named call; `server.ts#mayComeBack`), and
   the call wakes the record. Past that, `session-not-live` says so and to call `wake`; an ended
   session stays refused; an id not in THIS store's registry, another account's included, is
   `session-unknown`, in the same words. A `chapter` naming NO chat is filed only when one live
   chat and no quiet one could have sent it, else refused `session-ambiguous`, nothing written, and
   asked for the id. A `session_end` naming none never loses its memories: they are kept as
   `remember` keeps one (under the most recent live chat, else under none), the result says so, and
   only its handoff, `drewOn` and `rated` ask for the id (`session-unnamed`); the same call sent
   again with the id stores no memory twice and is no error. A chapter on a later calendar day than
   the chat's last one opens a new chapter (self CONTRACT 14). Every other nameless call (the night's too) binds as before, on
   the four hours. Counted in the store's `adapter.chat.binds` meta row: `"<tool> <reason>": n`
   (each refused id, and each `most-recent` filing; not `status` or `recall`, read-only there), no id and no text. Claude Code, Codex and
   Claude Desktop keep the four hours; Desktop's chats pass their own id too, so the same case
   can be made there (open).
6. **Should `note` take a session claim too?** Today it deposits under the bound session
   when there is one and under the literal `"mcp"` when there is not. Letting it BIND
   would give an in-the-moment jot the power to claim a day, which is more privilege
   than the tool needs; leaving it means an unbound server's notes still carry no
   session. Neither is obviously right yet. (Their raw copies go line by line on their own
   age since 2026-11-01, `remember/owes.ts#planUnboundLines`.)
