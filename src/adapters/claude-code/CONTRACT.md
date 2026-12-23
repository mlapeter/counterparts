# `adapters/claude-code/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here, RESOLVED items included, can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

## 1. Purpose

The launch adapter: wake injection at session start, the end-of-session write, and crash
detection — everything host-specific, so the core stays host-agnostic. Session start is
where this adapter delivers a wake; it is no longer the only place one is read, because
since 2026-09-17 the core composes a read-only one into the crash fallback's prompt — the
same composer, minus the prospective lane and minus anything protected —
and this adapter's interpret client put that prompt on the wire until 2026-09-24 (see
§1a: the sweep no longer interprets here).

**Where the parts live (2026-09-30, the host seam).** What a session is to this memory
whatever the host — the wake's composition and the registry's expectation of it, plain
reminders, recall for a turn and its row, the boundary (capture, the retroactive-capture
seal, credit, the orphan tail), the ask's *pacing*, the next-session write-up pointer,
every registry write, and the worker spawn with its counters — is the shared leaf
`adapters/lifecycle.ts`: the `HostLifecycle` interface and its one implementation,
`Lifecycle`. `ClaudeCodeAdapter` **extends** it, so each hook body calls those methods
where it called its own, in the same order, with the same rows. What stays here is this
host's: the five event names and their dispatch (`hooks.ts`), the payload translation, the
JSON envelope and the room it measures (`bin/hook.ts`, `envelope.ts`), the transcript
reader and the wake-arrival check against it (`transcript.ts`), the Stop ask's words
(`stopAsk`, `STOP_HUMAN_LINE`), the first-launch question, the
update and doctor notices, the dream line and the headless nightly run. The configuration
(`AdapterConfig`, `loadConfig`) and the worker spawn (`planSpawn`, `spawnDetached`) moved to
the shared leaves `adapters/config.ts` and `adapters/spawn.ts` the same day; `index.ts`
still re-exports them. Every registry record the lifecycle writes carries `host:
"claude-code"` (`sessions.ts#hostOf` reads an absent one the same way).

## 1a. Keyless (owner, 2026-09-24)

The package reads no API key and calls no model API of its own. Removed that day: the
Anthropic write-up of crashed sessions (`interpret-client.ts`, the `crashWriteUp: "api"`
opt-in, the worker's `sweepAware`), the Voyage embedder (the paid half of
`embed-client.ts`, `embedder.kind: "voyage"`, the `models` seats), the credentials file
(`credentials.ts`, `credentialsFile`) and the `credential` capability row. Why: the owner
wants to say "no keys; nothing leaves your machine except through Claude Code" without an
asterisk, and essentially no install had a key. The page writer's `pageWriter.command`
went at the same time — a configuration that could name the program the worker starts —
and the tests now inject it through code (`PageWriterPlanInput.command`).

A configuration that still names any of these is read, not refused: the setting is
ignored and listed in `AdapterConfig.retired`, which doctor prints as one green `Old
settings` note. `kind: "voyage"` reads as the local table. The paragraphs below that
describe the removed paths are kept as history and say so where it matters.

## 2. Brain analog

None. This is the body, not the brain: the sensory and motor surface through which a
particular host delivers experience and receives context. **Named deviation** (constitution
line 5, "a layer, not a portal"): every host limit that v1 baked into its memory design —
the 9 KB injection cliff, the socket lifetime, the shell that happened to export a
credential — belongs here, discovered at runtime, never assumed by the core.

## 3. Keeps

- **Hooks return in microseconds; heavy work runs detached under a watchdog.** [engram E4,
  v1] The foreground path never blocks on a model call. The worker says where its own time
  went: one `runner.steps` row per run in the process log (`adapters/log/`), wall ms per step,
  with CPU for the longer ones, its boot, its whole CPU and its largest resident size
  (2026-10-30, NOTES).
- **Every session-ending path is a boundary** — normal stop, session end, and
  pre-compaction. [v1] behavioral-spec §2 G5 — compaction destroying the transcript must
  not destroy the day. This is the compaction-amnesia backstop.
- **The wake never fails the session.** [v1] §1 G7 — missing bundle, unreadable config, or
  failed telemetry means the bootstrap line or nothing, and a clean exit.
- **The injected block is framed as context, not instruction.** [v1] §1.
- **The delivery preface is composed HERE, at injection.** The bundle was composed at the
  last boundary and is served unchanged to every session until the next one, so the line
  naming which system this is, the lived day, TODAY'S DATE (the adapter's own fact) and the
  store's current size can only be written at delivery. `self/` owns its wording and its
  byte accounting; this adapter owns asking for it and reporting the delivered bytes,
  sentinel included (2026-09-03: the memory system changed mid-day and the body went on
  speaking as the old one).
- **Delivery telemetry, distinct from render telemetry.** [v1] scar §2.3 — the adapter is
  the only thing that can report *arrival*, and v1 shipped eleven days of truncated wakes
  because only the render was instrumented. SessionStart writes the sentinel it printed
  into the session registry record, and the session's FIRST PROMPT reads the head of the
  host's transcript (or, when the host has not written the file yet, the next prompt or the
  first Stop — 2026-10-08) — **an opt-in diagnostic since 2026-10-12: only when the hooks'
  environment sets `COUNTERPARTS_WAKE_CHECK=1`; off, nothing is read and no row written,
  and doctor's Wake line names the opt-in when it has no rows** — for this package's SessionStart attachment — what the hook printed
  beside what the host recorded as injected — and leaves one `adapter.wake.delivered` row
  saying `delivered`, `truncated`, `mismatch`, `printed-unverified` (this host build
  records no injected copy to check against), `not-found` or `no-wake-expected`, in counts
  and flags. No text from the bundle rides on that row: the sentinel is compared where it
  is found and only the answer comes back. The expectation is persisted rather than held in memory because every
  hook is its own process: it was a `Map` on an adapter instance until 2026-09-17, tested
  against a field no caller set, and wrote 0 rows in two weeks of live running (mechanism
  inventory §3 S2).
- **Injected context is excluded from pacing but kept in capture.** [v1] §2 G11 —
  host-injected material that is user-role but is not the user speaking must not pace a
  ritual.
- **Conversational text only**; tool output, file contents, images, and injected context
  never enter capture. [v1] §2 G10.
- **The blocked moment carries ONE ask, committed before it blocks**, and any error in
  it is fail-open — collection never depends on the ritual. [v1] §13 G3–G5. *Violated
  2026-09-03/04 and restored: v2 grew a second ask (authorship) on a second pacer beside
  the episode's, and the two fired on different Stops — about a dozen asks in a 13-turn
  evening. "New features do not get to grow it back into two" is the guarantee, and the
  feature was the return channel, not a second moment.*
- **A detached worker that cannot run escalates rather than re-logging, DURABLY.** [engram
  E4's widening] v1's runner starved for two days for one project scope because it expected
  to inherit a credential from whatever shell launched the session; the backlog drained
  only when someone noticed. v2 repeated it for a WEEK (I32, 2026-09-11) because both
  halves of the guarantee were ring-deep: the refusal left no durable row, and the
  per-reason counter lived on an adapter instance that dies with its one-turn hook process,
  so `escalate` read false at every one of a hundred boundaries. Since 2026-09-11 the
  refusal writes `adapter.spawn.refused` / `adapter.spawn.failed` (one row per reason per
  calendar date) and the counter lives in box 2's meta.
- **A worker DEGRADES step by step; it does not refuse the run.** [I32] Exactly one of the
  worker's five jobs needs a model credential. Refusing the spawn without one stopped the
  other four — the lived-day clock, the Hebbian flush, the semantic cue, the embedding
  backfill and the whole sleep cycle — and froze the day's ask cap with them. Each step now
  asks its own question and records its own answer by name (`sweep.gate` with
  `reason: "no-credential"`; `no-credentials` / `embedder-off` on the vector steps).
- *(Removed 2026-09-24 with the keys — §1a.)* **The credential comes from the environment
  first and, where the host gives a process none, from the ONE file this package's own
  config names (`credentialsFile`).** [v1's
  `.env` fallback, ported as a scar rather than as code] Measured day 0 of the parallel
  run: this host's hook processes carry neither documented name even with both exported in
  the owner's shell rc. A file the config NAMES is "one configured source the package
  owns" (§2.18); a file found by CONVENTION is not, and stays forbidden. Only the two
  documented names are honored, the environment always wins, and only names and counts
  ever leave.
- **Anti-loop re-entrancy guard on the turn hook.** [v1] test-triage `hooks.test.ts`.
- **Observer stands down at the hook boundary and at the store seam.** [v1] §15, scar E7.

## 4. Drops / simplifies

- **The A/B day-alternating wake mute is gone** — the *day-alternation*, that is. Computing
  a parity off an anchor date is not a memory property (§1) and no schedule decides who
  speaks here. The parallel run beside v1 had a smaller, temporary successor — a primacy
  resolver (`primacy.ts`) behind a `parallel.enabled` config flag that read v1's assignment
  file from the home directory. **Removed 2026-10-12, the parallel run ended 2026-09-21.** A
  configuration that still carries `parallel` is ignored, never refused. The resolver lives
  on only in the maintainer instrument `tools/parallel/primacy.ts`, which is not shipped.
- **The 9,000-byte wake budget is not a constant here or anywhere.** The adapter
  **discovers or asserts** its host's injection ceiling and reports it as a capability;
  the core composes to whatever it is told (scar §2.18). v1's number was 90% of one host's
  cliff, encoded as though it were physiology.
  The core still has no default. The adapter's own is `config.ts#CLAUDE_CODE_BUDGET_BYTES`
  (9,000, this host's measured number): every Claude Code install writes it into a new
  configuration, and the hooks, the worker and the night run fill it in for a file with no
  key (`withBudgetDefault`, 2026-10-12), reported as defaulted, never as reported. Claude
  Desktop's server takes no default itself, but the worker it starts is this runner, so a
  keyless store it shares is rendered at 9,000 as well.
- **Multi-file API-key rotation and per-key cursor bookkeeping are dropped** — and since
  2026-09-24 there are no keys at all (§1a), so there is nothing to rotate and no credential
  source to configure. (Until then credentials came from one configured source the package
  owned, never an inherited shell environment — scar §2.18.)
- **Model-seat pins are dropped.** **Decided, for now** (owner, 2026-10-20; settled by module-map Rulings 3 of 2026-08-25). Constitution
  line 2 says which seat runs which job is a design choice, never doctrine, and the model
  lineup will have moved. What is **kept** is the bake-off *method* (earned-mechanism #20:
  real archived inputs through the real path, blind-judged, including the losing tier as a
  judge) and scar §2.15's requirements: pinned snapshots rather than aliases, one knob per
  seat rather than one shared across three call sites, and a placeholder that **expires**
  so "never decided" cannot masquerade as "decided."

## 5. Contract

**Inputs** — host hook events (session start, user turn, stop, session end, pre-compaction);
the host's transcript slice since the last boundary; host configuration.

Two of that transcript's shapes arrive **user-role and are not the owner speaking**, and
both are named here because a reader that misses either mints someone else's words as the
owner's (measured 2026-09-04, `fix/transcript-peer-speakers`):

- **`<cross-session-message from="…" from-name="…" from-mode="…">…</cross-session-message>`** —
  a message from another of the owner's Claude Code sessions
  ([docs](https://code.claude.com/docs/en/cross-session-messaging); the attribute set
  `from`, `from-name`, `from-session`, `from-mode`, `hop-chain` read off the v2.1.260
  bundle). The content is **real experience and is kept**; the wrapper is replaced **in
  place** with `[message from another Claude session, <name>]: …`, because a span is text
  and attribution has to survive in the words. The name is `from-name`, then
  `from-session`, then `unnamed`; **`from` is deliberately not a fallback** — it is a
  machine-local socket path, and a path has no business in prose that outlives the socket. A block that is nothing but a peer message
  is `injected` (kept in capture, out of pacing); a block that mixes the owner's own text
  with a wrapper stays `conversation`. The rewrite never splits a block into extra turns —
  the per-session read cursor indexes into that list. The sibling **idle notice** is plain
  text, not a wrapper (`[Cross-session idle notice] "x" is idle now` / `… has exited`), so
  it gets no rewrite; it and any other `<cross-session-*>` wrapper the host may add are
  classified `injected` as the conservative reading of a shape not yet measured.
- **`Stop hook feedback: …`** — the host returning a blocking Stop hook's stderr to the
  model. It carries **this adapter's own asks**, so it is `ritual` and enters nothing
  (G11). One carrying a v1 marker is still `foreign`: foreign is checked first. A
  user-role line whose metadata says the HOST wrote it (below) and that opens with the
  ask's own first words, bare or behind any `<Event> hook <word>:` frame
  (`transcript.ts#OWN_ASK`), is `ritual` too — the JSON shape's return frame is
  unmeasured, and this keeps it out of capture either way. Never a line with no metadata
  (it may be the person) and never the assistant's own text.

**And who wrote a user-role line is read from the entry's own metadata first** (B1,
2026-09-23; shapes measured on 2.1.28x, table in `NOTES.md`): `origin.kind: "human"` is the
person — typed, queued, or pasted; `isMeta`, `isCompactSummary`, and any other
`origin.kind` (`peer` for a subagent's hand-back, `task-notification`) are the host, and
are `injected` — kept in capture, out of pacing. **Except the host's own lines
(2026-10-12, `transcript.ts#hostRecord`, held lightly):** a compaction summary and every
`isMeta` line but a peer's message (hook feedback, `/context` output, image captions, skill
bodies, the idle notice) enter no turn at all — they are Claude Code's bookkeeping and its
conversation summaries, not the conversation, and a summary repeats turns already
captured. What they would have been refused as (`foreign`, `ritual`, `dream`) is still
read and counted. The new text markers (anchored at the
start of the block) decide only for a USER-role entry that carries no metadata; the
assistant's text is never reclassified by a marker, and `classifyBlock` — the rule both
roles share — is unchanged. The two refusals (`foreign`, `ritual`) come before the
metadata, so hook feedback on an `isMeta` entry is still refused, not merely unpaced. An
assistant line the host synthesised (`isApiErrorMessage`, `model: "<synthetic>"`) is
`injected` as well; the assistant's real replies pace, as they always have. A prompt the
person types while the model is working is written as an `attachment` (`queued_command`);
since 2026-09-24 (#213) this reader reads it as a typed turn where it stands
(`INTERFACE-GAPS.md` §14, which keeps one ask open: a capture cursor that survives
inserted turns).
**Only `user`, `assistant` and untyped lines are turns (2026-11-28,
`transcript.ts#isTurnEntry`, held lightly).** Any other line that carries a role —
`api-request-blob`, the host's copy of each message it sends the model (seen from 2.1.308) — is
read for nothing: no text, no tool call, no recall lookup, no model. It still HOLDS the
places the old reading gave it, as empty `plumbing` turns, because the capture cursor is an
index into this list and a session part-captured before the change must resume between the
same two real turns. The places go only with a cursor migration (a store change).
**Outputs** — an injected context block or the empty string; appended spans; the
end-of-session ask; a detached worker spawn; capability reports (injection ceiling,
execution ceiling, socket lifetime); delivery and stand-down telemetry. (A `credential`
row, saying which source answered, existed until the keys were removed — §1a.)

**Guarantees** — **[M]** mechanized, **[A]** advisory:

1. **[M] The core imports nothing from this directory**, and a test asserts the dependency
   direction (constitution line 5).
2. **[M] No hook ever fails the host.** Every failure is logged and swallowed; every hook
   returns within its stated budget.
3. **[M] Every session-ending path reaches the boundary**, and a test enumerates the host's
   session-ending events and asserts each is wired.
4. **[M] Host-dependent limits are discovered or asserted at runtime and surfaced as
   checkable values**, never assumed; exceeding one is an event, not silent degradation
   (scar §2.18).
5. **[M] The spawner pins the child's environment last**, so no caller can leak a run into
   the wrong store (scar §2.13). (`adapters/spawn.ts` since 2026-09-30, shared so another
   host's adapter can start the same worker.)
6. ~~**[M] A long call proves it survives this host's ceilings, once, in this host**~~ —
   **moot since 2026-09-24 (§1a).** The package makes no model call of its own, so there is
   no long call to prove; the headless nightly run is `claude -p` — the host's own call,
   under its own watchdog (`night-run.ts`), not one this adapter streams.
7. **[M] Under observer, the boundary appends no span, resolves no references, spawns no
   worker, and asks for no episode** — and logs that it stood down (scar E7, §2.4).
8. **[M] The read cursor is per-session and advances only after a successful append**, and
   a test covers the compaction case: a re-read of overlapping content must not re-encode
   (the v1 hypothesis that was never verified — carried as a test to write).
9. **[A] Hook names, wiring, and settings-file merge mechanics are host trivia** and may
   change with the host without touching a core contract.
10. **[M] Foreign injection never enters capture.** Text another memory system's hooks put
    into this host's transcript is tagged `foreign`, and `enters()` refuses it — unlike
    `injected`, which is kept and only excluded from pacing. The recognizers are ONE
    exported constant (`FOREIGN_MARKERS`), so the preflight canary and the reader cannot
    disagree about what foreign looks like. Without this, a parallel run makes each system
    encode the other's briefing as a memory of having thought it.
11. **[M] This system's OWN ritual text never enters capture, and the refusal is counted.**
    A host that returns hook output into the model's context (`Stop hook feedback:`) hands
    this adapter its own authorship and episode asks back as user-role prose. That text is
    tagged `ritual`, `enters()` refuses it, and — because it is refused rather than dropped
    quietly — it lands in the boundary record's `excluded` count, so a boundary that
    captured nothing because everything was ritual is distinguishable from a boundary where
    nothing happened. The ask's durable record is `adapter.ask`, not the transcript
    copy. This **supersedes** the earlier reading that excluding the wrapper
    would blind the reader to its own voice: what the transcript copy actually bought was
    the ask's wording becoming a memory of having thought it.
12. **[M] A peer session's words are kept, but never as the owner's.** A
    `<cross-session-message>` block is rewritten in place to name its speaker before it can
    reach a span, and a block that is only a peer message does not pace a ritual. Without
    this the fallback sweep mints another instance's findings as things the owner said in
    conversation — the failure this guarantee is named after.
13. **[M] The live session is recorded where this host's TOOLS can find it, and that
    record is also WHERE THE SESSION IS FILED.** SessionStart writes
    `<dataDir>/sessions/<id>.json` (id, scope, started, last boundary, and the marks a
    later hook process needs: which configuration was read, whether the first-launch
    question went out, the wake's sentinel and whether its arrival has been checked, the
    model that last answered — which the `chapter` tool records per chapter), Stop
    refreshes the clock — creating the record when it is missing — UserPromptSubmit
    refreshes it too but never creates one (2026-10-01: so a session idle past the TTL
    is live again before its model's first call; a missing record stays the off→on
    signal), and SessionEnd closes it. The writes
    are atomic (temp + rename), tiny, and silent on failure, because a hook may not fail
    the host (G2) and SessionEnd's hooks share 1.5 s between them. It exists because this
    host launches its MCP servers from a static configuration and cannot tell them which
    session they serve: without this note `session_end` refuses every dump — measured for
    the whole of the first run — and the authored front door is shut.

    **ONE SCOPE PER SESSION, FOR THE SESSION'S WHOLE LIFE.** Spans, boundaries, coverage,
    the ask's coverage read, the registry record and the worker's session state all use
    the directory the session STARTED in, whatever directory the agent's shell has since
    moved to. `bin/hook.ts#sessionScope` takes it from this record first — the recorded
    fact of where the session began, and the same string `mcp/server.ts` matches a deposit
    against — then from `CLAUDE_PROJECT_DIR`, which the host documents as the project root
    where the session started, exports to hooks and to stdio MCP servers alike, and keeps
    put when the agent enters a worktree. `recordSession` sets the scope only at a start,
    and only a SessionStart whose `source` says it is OPENING a session counts as one: a
    compaction fires SessionStart mid-session, and re-anchoring there would split a long
    session at every compaction.

    The measurement that set the rule (2026-09-17): the payload's `cwd` follows the agent
    into a git worktree, so one session's spans landed in FOUR scope directories and its
    boundaries in all four, while its authored deposits and their coverage marks landed in
    ONE — the server's scope is fixed at launch, and a deposit covers only spans in its own
    scope. Everything in the other three stayed uncovered and was rewritten twelve hours
    later by the crash fallback as though the session had died. Two worktree scopes on that
    store hold 298 fallback memories and zero authored ones. An observer records nothing.
14. **[M] The Stop ask names the session id and BOTH tools that take it**, says
    `updates` is a FIELD rather than prose, and says salience is the author's to set. The
    wording is advisory; every fact it carries is mechanized elsewhere — the id is what
    the MCP server binds itself with (`mcp/server.ts#requireBoundSession`), the field is
    what `remember/updates.ts` resolves, the unclaimed default is `physics/`'s. The old
    wording ("say `updates: <id>`") produced four notes whose declaration landed as the
    first words of their own prose, unlinked; and on the Stops where only the episode
    half fired, the model got neither an id nor a tool name. The ask's text is the same
    text G11 refuses when the host hands it back — delivered by the hook, recorded by
    `adapter.ask`, never by its transcript copy.
    **Amended 2026-09-23 (B1, owner's decision):** the ask still names the session id and
    both tools, now in TWO lines, with two clauses about whether to write (`handoff` only
    if work here is unfinished; nothing worth keeping is a real answer, `memories: []`).
    `updates`-is-a-field and salience-is-a-floor moved to the `session_end` tool
    description, where the model reads them while filling the fields
    (`test/stop-ask-quiet.test.ts` asserts they are there). The PERSON reads one line of
    their own, `hooks.ts#STOP_HUMAN_LINE`; both texts are pinned word for word.
15. **[M] The prompt path opens no socket, and the semantic cue is LAGGED.** The
    embedding a turn's recall consults is computed by the detached worker AFTER the
    previous turn and read out of per-session gate state on the next one — the same
    one-turn lag carried cues already run on (owner ruling, 2026-09-04). Measured on the
    live store: `RecallTurn.vector` existed from `recall/`'s first commit and neither
    live path ever set it, so 13,862 embeddings were consulted by nothing; and every
    hook process already spends 700-1000 ms cold against a 1200 ms budget, so an in-line
    embed would have bought a `latency-abort`, not a channel. A test spies
    `globalThis.fetch` AND injects a throwing `embedFetch`, so neither route can quietly
    reappear. **The RANKING travels with the cue, not the vector**: `Store.nearestTo`
    over a live-sized index measured 590-1040 ms, so carrying a vector would have moved
    the network call off the hot path and left the scan on it.
    **Amended 2026-10-19:** the prompt path still opens no socket, but a turn the lag never
    reached (a session's first prompt, or a stale row) embeds its own text with the store's
    local table and ranks it in line (`recall/session.ts#inLineSemantic`, recorded
    `in-line`): ~18 ms cold on the live store's 2,207 vectors, where the 590-1040 ms above
    was v1's JSON vectors.
    **It runs on EVERY boundary, outside the sweep gate and regardless of its verdict**,
    and `stop()`/`sessionEnd()` spawn the worker unconditionally. The crash gate (open
    question 3, answered) decides whether a *SWEEP* selects anything — its ordinary
    answer is "nothing crashed", recorded as a durable `sweep.gate` row — and
    the cue expires after one turn, so a step that fired only when the gate opened would
    leave the semantic channel dark on every ordinary turn. The two are separately
    ordered on purpose: the cue reads the LIVE span buffer and must precede the sweep's
    claim, which would move those spans out of it.
16. **[M] The worker gives vectors to memories that have none, at a bounded rate.** Up
    to `BACKFILL_LIMIT` (64) per run, first-person material first — what the experiencer
    authored and its own episodes, then everything else oldest-first — with
    `{embedded, remaining, failed}` written durably (`adapter.embed.backfill`) so the
    coverage watch reads a number out of the store rather than out of a dead process's
    stderr. The authored door still warms its own vector when a `vectors` socket is
    wired; this is the GUARANTEED path, because a memory that predates the embedder, or
    arrived by migration, has nothing and no future deposit comes back for it.
17. **[M] The deliberate ask MAY embed in line, and says which channel answered.** The
    MCP entry point reads the same configuration the hook entry point does and hands the
    server an opened embedder (the local table) or null. None degrades the ask to
    lexical-only and the result carries `semantic:
    "embedder-off" | "embed-failed"` rather than a quietly narrower answer.

18. **[M] ONE ask, on ONE pacer, capped per SESSION PER DAY, and the re-fire advances
    nothing.** The pacer is `self/`'s and nothing else: first ask on `FIRST_ASK_TURNS`
    turns the person typed OR `FIRST_ASK_TEXT_BYTES` of conversation text from both roles
    (so a one-prompt agentic session still journals), re-ask on `REASK_TURNS` OR
    `REASK_TEXT_BYTES` since the last ask. The assistant's text adds bytes and never
    turns (`hooks.ts#substanceOf`), so its own writing cannot pace the ask turn by turn.
    The cap is `MAX_ASKS_PER_SESSION` and each session spends only
    its own, and only for the day it is spending: this host opens a session per
    invocation, and a cap of four shared across every session a calendar day held refused
    196 of 264 Stops while the crash-fallback sweep wrote 888 memories to the author's 193
    (2026-09-17) — while spent over a session's whole life the same six starved a session
    that worked through a day and into the evening, whose handoff was never offered the
    pen (2026-09-18, the day the allowance started resetting with the store's calendar
    date). The pacer holds the cadence, so the count is a backstop, and a session that has
    done no real work is still refused, on substance.
    The coverage read stays, as a RECORD of the unaskable tail and never as a second
    condition. Exactly ONE durable row per Stop (`adapter.ask`) carries the outcome —
    `asked` | `paced` | `capped` — and its date, so "how often was it asked today" is a
    number in the store rather than a guess. The host's re-fire (`stop_hook_active`)
    reaches the adapter as `reFired` and is refused there as well as at delivery: it
    spends no pacing slot, no ask slot, and leaves no row.
    **THE ASK GAINED A THIRD LINE on 2026-09-20 (E1) and is still ONE ask.** `handoff` is a
    FIELD on the `session_end` call item 1 already names — no third tool, no second moment,
    no second pacer — and it is numbered apart from item 1 because item 1 asks for what will
    still be true next week and a handoff is the opposite claim: what is true only for the
    next fortnight, in this directory. Reading them as one sentence is what would produce
    handoffs filed as memories. The text's length bound moved 1,050 -> 1,300 with it; the
    properties the bound defends — one screen, at most four numbered items, the session id
    exactly twice — are asserted on their own.
    **B1 (2026-09-23) shortened it without adding a pacer:** two numbered lines, bound 450,
    the handoff a clause on line 1. **Emission is ONE shape since 2026-09-24**
    (`bin/hook.ts#hostDelivery`): exit 0 and
    `{"systemMessage":<the person's line>,"hookSpecificOutput":{"hookEventName":"Stop","additionalContext":<ask>}}`
    — the host's documented non-error route, which continues the turn under the same loop
    protections as a block; the re-fire is refused as before. B1's
    two shapes (`decision: "block"` JSON, and stderr + exit 2) both showed the person
    `Stop hook error:`; the `stopAskShape` switch that chose between them is read and
    ignored (`config.ts`, doctor's "Old settings"). Record in `NOTES.md`. Pacing is unchanged — thresholds, cap, the one pacer — except that what it
    counts is now what the person typed and the assistant's replies, and no longer what
    the host wrote on the user side (§5 Inputs, above). A `session_end` with
    `memories: []` is an answer whatever happened to a handoff sent with it: accepted,
    minting nothing, recorded as `nothingNewAt` on the session's registry record, the
    handoff's own outcome beside it; it cannot cause a re-ask, because the pacer advanced
    when the ask went out.

    **AND THE WAKE GAINED A THIRD DELIVERY-TIME FACT.** `sessionStart` passes the session's
    directory and id to `counterpart.wake(budget, delivery, here)`, beside the date it
    already passed, because the published bundle is one per store and read in every
    directory. With no live handoff nothing is passed through and nothing is spliced.

    **AND THE HOST'S SESSIONS (2026-10-10).** `composeWake` also hands the core the
    registry's sessions (`WakeHere.sessions`: directory, start, last boundary, live or
    ended — host state, no content) for the wake's "Today, elsewhere" line, which names
    the other directories worked in today that the scope setting lets this one name
    (`chapterExports`): times, counts of memories, and a chapter's title only on the
    "About me, from another directory" line's gate. Never this directory, this session,
    or the nightly run's (the store's own directory). The wake itself is ASSEMBLED at
    delivery from reads (self CONTRACT §5 G1): no model, no network, no state written.

    **AND, AT A PROMPT, WHAT CHANGED SINCE (2026-10-11).** A session already open
    never reads a wake again, so `userPromptSubmit` may add one "Since you started"
    line for the model (`Lifecycle#sinceLine` → `Counterpart#sinceElsewhere`): another
    directory's session started or ended, a chapter, new memories (since 2026-10-20 up
    to two by title, only ones written since the line last told; and another session
    open in this same folder that started or wrote something), since this session
    last heard. The same gate as "Today, elsewhere" (`elsewhereGate`, one code path)
    and the same registry hand-over (`elsewhereHere`). At most once an hour, never at
    the first prompt after a wake; the state is the session record's `sinceSeen`
    (host state, no store change). It takes only what recall left of its budget and,
    with no room, waits a prompt. Reads only; nothing under observer or for the
    nightly run.

    **AND A RESUME TODAY IS HANDED ONE LINE, NOT A SECOND WAKE (2026-10-11, the
    context-trims lane, lightly held).** The host replays a resumed session's
    transcript, the first wake in it, so SessionStart with `source: "resume"` — for a
    session whose record holds a printed wake's sentinel and started on today's date —
    hands the clock, `RESUME_WAKE_LINE` ("the wake it was handed when it started (above)
    still holds"), and the "Since you started" line with its once-an-hour gate waived,
    plus the reminders and asks that ride beside any wake (`ClaudeCodeAdapter#resumesToday`,
    `#resumeWake`). ~140–440 bytes where the wake is up to ~9 KB. No wake is composed, so
    the delivery check still tests the expectation the first wake left, and the
    `adapter.wake.injected` row says `resumed`. A resume on a later day, a compaction
    (which summarizes the first wake away), `clear`, `fork`, and a session with no record
    are handed the full wake.

19. **[M] A directory set `off` gets NO OUTPUT AND NO WRITE — because nothing is
    constructed.** The scope registry (`adapters/scopes.ts`,
    `<config dir>/scopes.json`, longest-prefix, added 2026-09-10 for owner asks
    G41–G43) is read at the ENTRY POINT, from the file `config-path.ts` resolved,
    before a store is opened: an `off` or `paused` directory returns from
    `bin/hook.ts#main` with byte-for-byte empty stdout, empty stderr, no session
    record, no capture, no spawn and no store — except that a `paused` one's
    SessionStart prints ONE notice (below). `guard()` carries the same predicate
    at the seam so a caller who builds an adapter directly inherits it, but the
    guarantee itself is the absence of construction, and the install loop proves it
    on a real process against a real clean-room install.

    **TWO DIRECTORIES ARE CONSULTED, AND THE MOST RESTRICTIVE WINS**
    (`scopes.ts#mostRestrictiveVerdict`) — because filing follows the session and
    privacy has to follow the shell as well. The EVENT's own directory, the payload's
    `cwd`, is looked up first and alone, before the configuration is read, so an
    opted-out directory's silence stays exactly what it was. The SESSION's directory
    (G13) is folded in after, because its first source is a record under the store the
    configuration names; a session whose own directory is `off` stands down wherever
    its shell has got to, and a session that walks INTO an `off` or `observer`
    directory goes at least as quiet as that directory for as long as it is standing
    there. Nothing is written before either verdict; the extra reading is a
    configuration file and one small session record. The session's verdict wins a tie,
    so the `unset` that raises the first-launch question (G41) is asked about the
    directory the session is filed under.

    It is SILENT on purpose, and that is a deliberate exception to "every stand-down
    is observable" (`docs/observer-mode.md` G6): there is no ring to log to without
    opening a store, and `UserPromptSubmit` fires every turn, so one line per event
    would be a permanent noise floor in the host's log for a directory that asked to
    be left alone. The record is the registry itself, and `counterparts scope <path>`
    prints it. An `off` is not an instrument standing down; it is the owner saying
    this directory is not part of the memory.

    **A `paused` directory says so once, at SessionStart (rulings brief #19,
    2026-10-10 — a working default).** A pause is meant to end, and a silent one was
    missed: on 2026-10-09 three sessions ran without memory for ten minutes before
    anyone noticed. So SessionStart, on every source (startup, resume, clear,
    compact), prints one envelope from the registry already read: a `systemMessage`
    for the person — the folder is paused and the command that resumes it — and an
    `additionalContext` line for the model, so it does not act as if it remembers
    (`bin/hook.ts#pausedNotice`). The folder whose entry paused it is NAMED, and the
    command names it — never `.`, which is wherever the person types it — because
    `--resume` refuses a directory that only inherits a pause. It
    writes nothing anywhere — not the store, not a session record, not the per-event
    claim, which comes after this return — so beside the npm install it is the
    plugin's gate, not the claim, that keeps it to one line. Every other event, `off`
    on every event, a session whose own folder is `off` (resuming the paused one
    would turn nothing back on), and the headless nightly run stay silent.

    **The guarantee is the HOOKS', and only the hooks'.** The MCP server still opens
    a store when the host launches it in an `off` directory (`mcp/bin/serve.ts`): it
    refuses every tool but `scope` with `scope-off`, per call, before any session bind
    — but the file handle exists and the store is created if it was absent. A server
    that refused to launch is reported by this host as "MCP server failed", and the
    `scope` tool is the door that turns the directory back on, so it has to answer.
    "No store is opened" is therefore true of a hook process and not of a server
    process; the owner's ruling on whether that gap should close is open (#92 review).

    A REGISTRY THAT COULD NOT BE READ is a different exception, and not a silent one
    (G23).

20. **[M] Effective stance is the MOST RESTRICTIVE of the configuration's and the
    registry's, and the registry only ever adds restriction.** `on < observer < off`
    (`scopes.ts#effectiveStance`). A registry entry of `observer` folds into the
    configuration the adapter opens on, so it IS the existing observer stance rather
    than a second implementation of it; a configuration that already stood a session
    down is never relaxed by a registry. The three private directories running on an
    observer configuration and `COUNTERPARTS_OBSERVER` have no entry at all, and
    behave exactly as they did before any of this existed.

21. **[A] An UNSET directory raises the first-launch question once per session, and
    never inside the wake.** `SCOPE_ASK` travels on `HookResult.ask`, which the host
    delivery appends AFTER the injection — never inside it, because the wake's
    sentinel states its own byte count and must remain its last line (G2, scar §2.3).
    It is delivered only when it FITS the ceiling the host reported, wake bytes
    included; with no room it is deferred with an event and the session record is left
    unmarked, so the next session asks rather than the question being truncated or
    smuggled past the limit. `SessionRecord.askedScope` is what makes "once" true
    across a resume or a compaction. The WORDING is advisory; that an unset directory
    raises the question exactly once and that any recorded mode ends it are the
    mechanized parts. Not asked at all in a Claude Desktop Code-tab "No folder"
    scratch workspace (`hosts.ts#isDesktopScratchWorkspace`, 2026-09-30): Desktop
    deletes that directory with the session, and an answer recorded for it would
    outlive the folder it names (event `adapter.scope.ask.skipped`, `scratch-workspace`).

22. **[M] TURNING A DIRECTORY BACK ON NEVER REACHES BACK.** A session that lived
    under `off` or `paused` left no session record and no span cursor, because the
    hook process returned before anything was constructed (G19). Flip the registry
    to `on` mid-session — `counterparts scope <folder> --resume`, or the `scope` tool, which
    is deliberately the one tool that answers in an off directory — and the next
    boundary would otherwise slice the transcript from cursor 0 and deposit the whole
    off conversation. It does not: a boundary that finds NO session record and a
    cursor still at 0 (`hooks.ts#sealJoinedLate`) moves the cursor to the end of what
    it can see, captures nothing at all, writes the session record so the tools can
    bind, and leaves `adapter.scope.joined-late` in the ring with `joinedLate: true`
    on its durable boundary row. What is said after the switch is captured normally.

    The cost is stated rather than hidden: a session whose SessionStart never ran
    inside this memory — hooks installed mid-session, a store moved or restored
    without its `sessions/` directory, a SessionStart that failed — loses the
    conversation so far at its first boundary. The privacy direction is the one the
    owner asked for; the completeness direction is the one it costs.

22a. **[M] A PAUSE HOLDS IN CAPTURE (PC1, 2026-12-07).** G22 covers a session with no
    record; this aims to cover every other one, and rare cases may remain. The rule: a turn is
    captured only if memory was on when the person TYPED it. UserPromptSubmit, which reaches the adapter only in an on folder
    (G19), writes an on-marker (`Lifecycle#notePrompt` → `spans/<key>/prompts.jsonl`:
    session, `promptKey` of the prompt, the turn index it can vouch from, time — never the
    text). The reader tags each typed prompt's first turn (`transcript.ts`,
    `promptStartKey`), and at every boundary (Stop, SessionEnd, PreCompact) a stretch —
    a typed prompt to the next — is kept only if a marker vouches for it
    (`lifecycle.ts#vouchedStarts`): the first typed-or-absorbed prompt at or after the
    marker's index with the marker's key, passing over a prompt with other words only
    when that prompt has a send time (`sentAtMs`, or a typed prompt's stamp; a slash
    echo or Codex prompt has none and ends the search), and sent no later than
    `PROMPT_MARK_WINDOW_MS` (5 s) after the marker (after passing any prompt over, a
    match with no send time vouches nothing) (so a paused "yes" cannot borrow an
    on "yes"'s marker, nor a marker whose own prompt never reached the file; PC2). A start with no
    send time has no window here: its stamp may come any time later (a slash command's own shell, a long
    queue). Codex's is held to its stamp, `PROMPT_MARK_STAMP_MS` (2 minutes) after the marker. **A marker
    is never for a prompt sent inside the folder's latest pause (2026-12-22)**: it carries that pause
    (`pause`, from and to, as its hook read it from the folder setting: `scopes.ts#lastPause`; of the
    session's folder and the event's, the one that ended last) and passes over a prompt whose own send
    time lies inside. With no pause recorded, or no send time, nothing changes. **The
    same words sent twice with no reply between (2026-12-22)**: the marker goes to the earlier
    copy only if that one was sent in the last 5 s and not inside that pause
    (its send time, else its stamp); otherwise to the copy still to land, marked `repeat`, which
    vouches only for a prompt whose own time is known and inside the window. An earlier copy with
    no time at all gets no marker. A
    window refusal is counted apart (`refusedLate`). Everything else is replaced by empty
    placeholders, so the cursor passes it and it is never captured later; the straddle
    (typed paused, ended on) is refused. Recall credit reads the same gated slice. The
    boundary row says `refusedPrompts: n`. Off and observer folders write no marker, so
    a prompt typed after `cd`-ing into one is refused too. **A turn the host starts on
    its own while idle is a start too (PC2, 2026-12-07)**: `promptSource: "system"` with
    a `turnOrigin` other than `human` and a turn-start mark (`origin.kind`,
    `wakeupSource` or `scheduledTaskId`; never a `turnCompanion` or a line with
    `sourceToolUseID`) (a hand-back or another session's message, keyed
    by the `<…-message>` element the hook is handed; a task notification; a cron fire).
    UserPromptSubmit fires for each (measured, NOTES 2026-12-07 PC2), so one arriving
    while paused is refused with its reply, and one arriving while on is kept. Prompts
    and host messages absorbed mid-turn (`queued_command`) and a notification written to
    the file only (no `turnOrigin`) are not starts: they ride with the stretch they land
    in; a marker written for an absorbed prompt binds to it and vouches for nothing
    later. **An absorbed prompt typed inside a pause (2026-12-22)** is refused even in a kept
    stretch, with all that follows it up to the next prompt typed outside one
    (`lifecycle.ts#pausedRides`: by its line's stamp, against the pauses of the session's folder
    and of the one it was absorbed in, and those the markers carry), unless a marker of its own
    was written before that pause ended. With no stamp it rides. **The pause is enforced in capture and asked of the model (PC2b):** a
    boundary that refuses prompts sent before the folder's current on-setting began
    (the registry's `since`), with no marker of their own beside them, leaves the session
    one note (`adapter.pause-note.<session>` meta row, widened by a second pause before
    any ask, deleted at SessionEnd); the next Stop ask carries one line saying memory was
    paused, with the times (and the date when it crosses midnight), and asks the model
    to leave out the turns from the pause until the resume. Never a refused prompt's
    words. Once, deleted when said; never for a `!` line, a window refusal or a key
    mismatch typed while on. A bare command echo (`/compact`) opens nothing. A `!`
    shell line (`<bash-input>`) opens a stretch no marker vouches for: refused, paused
    or not. A stretch with no typed prompt (legacy lines with no
    metadata) and one typed before the store's first marker
    (`spans/prompt-marks-since.json`, written once by the hook entry on any on event) keep the old Stop-only rule. A
    gate that cannot read its markers captures nothing and leaves the cursor, like a
    failed seal. Codex runs the same rule (`codex/transcript.ts` tags provenance
    `user`). Held lightly: NOTES 2026-12-07.

23. **[M] A REGISTRY IN TROUBLE IS NEVER SILENT, and that is a different exception
    from G19's.** `off` is silent because the owner said leave this alone. A
    registry file that could not be read has said nothing at all, and its fail
    direction is `unset` — which is ON: the review measured one typo'd mode turning
    every correctly typed `off` in the file back on, with no evidence anywhere but
    a ring event in a process that lives for one turn. So a bad ENTRY is refused by
    name and the rest of the file stands (`scopes.ts#parseRegistry`); a file that is
    not a registry at all is still a whole-file failure; and either way
    `describeScopeTrouble` puts one line on the hook's stderr at **SessionStart
    only** — after the `off` return, so an off directory's silence stays
    byte-for-byte — with `scopeRegistry: "unreadable" | "partial" | null` on the
    session-start row for the day after. **Since I40 (2026-09-23) the same line also rides
    the SessionStart `systemMessage`**, because stderr at exit 0 reaches only the host's
    debug log — AFTER the doctor notice and only if it still fits the envelope, since the
    doctor notice has no other route and this line keeps its stderr copy. Both writers refuse rather than dropping
    an entry they could not read: the console unless `--force`, the MCP tool always.
24. **[M] A stand-down that is a FAULT reaches the owner's terminal; one that is
    DELIBERATE stays as quiet as it was.** G2 is why every failure is swallowed;
    it is not a reason for the owner never to learn of one. Until now a hook that
    could not open its store wrote one line to stderr — which on this host goes
    nowhere anybody looks — so a store with one missing prose file meant no wake,
    no recall and no capture in every session, silently, while every visible
    surface read green. *(That was the FILE floor. The same shape survives the
    move to rows as a row whose words went missing — `MEMORY_BODY_MISSING` — and
    since 2026-09-20 doctor, `verify` and `status` all name the row.)* So `bin/hook.ts` classifies its stand-downs
    (`standdown.ts`): a directory scoped `off`, an observer with no store to read
    (`STORE_UNINITIALIZED`), and the explicit-dir guard's two refusals are
    DELIBERATE and unchanged; anything else is a FAULT and prints one
    `systemMessage` — the channel I32's close measured and `bin/hook.ts#hostDelivery`
    already uses for the red notice — on **SessionStart and
    UserPromptSubmit**, the two events this host displays one on. Exit 0 as
    always, nothing else in the object, no wake and no `additionalContext`, and
    the stderr line is kept. What is said, and whether, is marked in a file under
    `<dataDir>/sessions/` — because the thing that failed is the store, the mark
    cannot live in it — and a mark that cannot be written means it is said again
    rather than not at all.

    **A FAULT IS PERSISTENT OR TRANSIENT, and they are not said the same way.**
    A store that will not open is exactly as broken next turn: "memory is OFF for
    this session", once, with a code and one clause of plain words capped at
    `STANDDOWN_REASON_MAX_CHARS` — SessionStart always, UserPromptSubmit while the
    session has not been told. A database that was merely BUSY (`db.ts#isLocked`,
    one predicate for this and for F1's WAL conversion) is not that, and saying
    it were would be both untrue and, at the rate a rollback-mode store produced,
    a line people learn to scroll past. So: at a prompt it is recorded and stays
    on stderr the FIRST time and is said from the second, at most once a session
    ("skipped this turn"); at SessionStart it is said the first time, in its own
    words, because a lock there means no wake was injected at all and that event
    does not come round again; and at `TRANSIENT_ESCALATE_AFTER` skipped turns it
    is said ONCE more, in the only transient wording allowed to use the word OFF,
    because no test on an error can tell a contended database from a wedged one
    and the soft line's promise that it will clear has by then become a lie. The
    two counters are kept apart, so a session that met a busy database still
    hears about a store that will not open.

    **AND A FAILURE AFTER THE TURN'S WORK IS NOT A FAILURE OF THE TURN.** Once
    `adapter.hook` has returned, this event's job is done — recall composed, the
    turn captured, the session record written — and anything that throws after
    that is the tidying-up, not the work. It stays on stderr, exactly as on
    master. Without that gate a throw from the `close()` in the `finally` (I38's
    own shape) told the owner "skipped this turn" about a turn that had just
    succeeded, and a warning that is sometimes false is the one outcome this
    guarantee cannot afford. The mark is never written into a directory the store
    layer refuses to open, and never through a symlink: `writeMark` asks
    `assertSafeDataDir` and writes tmp-then-rename, `sessions.ts`'s own rule for
    the same directory.
    `counterparts doctor` reads the same open with the same predicates
    (`doctor-open.ts#readCounterpartOpen`) — RED for a store that will not open, AMBER
    for one that was busy or that only an owner may initialize — so the terminal
    and the console cannot disagree about what happened.

25. **[M] THE WORKER TAKES ONE COPY OF THE STORE A DAY, AND THE COPY IS THE ONLY
    THING HERE THAT DELETES.** A fourth step in `bin/runner.ts`, after the sleep
    cycle and inside the `finally` so a failed boundary still gets its copy —
    deliberately NOT a `core/sleep/` phase, because sleep must not learn that the
    floor is changing. What it copies is `cli/snapshot.ts#snapshot` unchanged
    (`Store.backupSet()`, so it is right on both floors); WHERE is a `snapshots/`
    directory beside the store, never inside it; HOW MANY is `keep`, default 14,
    one copy per calendar day UTC. It never throws, so a snapshot problem cannot
    cost a consolidation cycle, and it writes `snapshot.taken` / `snapshot.failed`
    / `snapshot.rotated` where tomorrow can read them.

    The two consequential rules live in `adapters/snapshots.ts` and are tested one
    by one: **rotation deletes only what it can prove is a snapshot** (a directory
    directly inside the resolved directory, matching the one name pattern this
    package writes, never through a symlink, never the copy just taken, never
    after a copy that FAILED, and a broken `keep` reads as the default rather than
    as "delete them all"); and **a half-copy is never a snapshot** — the copy is
    written under a `.partial-…` name and renamed into place, so a worker killed
    mid-copy leaves something that is not counted toward `keep`, does not satisfy
    "today's exists", and is swept once it is too old to be a live run's. **One copy
    a day when two runs start together** (2026-10-20): a run claims the day first
    (`.taking-<date>`, a file created exclusively), looks again under the claim, and
    lets it go once its copy is in place or has failed; the run that finds the claim
    held writes nothing (`already-today`). A killed run's claim is stale, and taken
    over or swept, by the partials' bound.

    *For now:* the default directory applies only inside the layout this package
    creates (the store is the `store/` subdirectory of a base directory). A store
    somebody pointed elsewhere takes no copy until `snapshots.dir` names one, and
    doctor's Snapshot line says so in words rather than leaving a row per boundary.

    **HOW TO RESTORE ONE, because a backup nobody knows how to open is not a
    backup.** A snapshot is a whole store directory, so restoring is a copy:

    1. Stop every session using the memory (the MCP server and any hooks).
    2. Move the damaged store aside — never delete it — and copy the snapshot
       directory into its place: `cp -R ~/.counterparts/snapshots/<iso>
       ~/.counterparts/store`.
    3. `counterparts verify --dir ~/.counterparts/store --rebuild`, with the
       embed key exported if the embedder is on.

    What comes back with the copy: every memory, its archived versions, the
    journal, the spans, the event log — the canonical halves. Since the floor
    (schema v6, 2026-09-20) the memories' words are COLUMNS, so all of that is
    inside `counterparts.sqlite` and there is no prose to come back separately. What does NOT, and why step 3
    exists: `cache/` is classified out of the backup set on purpose (it is
    rebuildable and unbounded), and it holds the lexical search index and every
    vector. **Until the rebuild, `search()` returns nothing** — the memories are
    all there and none of them can be found, which is exactly the shape that makes
    somebody conclude the backup is empty. A rebuild without an embedder drops
    every vector rather than keeping them, so semantic recall is thin until the
    worker's backfill refills it over the following days; the lexical channel is
    back immediately. Doctor prints these steps as the remedy on any Snapshot
    finding that is not green.

26. **[M] ONE DELIVERY PER EVENT, HOWEVER MANY WIRINGS FIRE IT (2026-10-09).**
    Claude Code runs every hook registered for an event — settings and plugins
    alike — at once, with the same input. Two wirings of Counterparts in one host
    (the npm install's hooks and the plugin's; two settings files naming two
    builds) would otherwise give every session two wakes, two recall blocks per
    prompt, two Stop asks, two boundaries and two background workers. Seen live on
    2026-10-09. Two layers:

    - **The plugin stands down** (`adapters/plugin.ts#hookGate`): a plugin hook
      that finds a LIVE hook of ours in user, project or local settings exits at
      once and says so at SessionStart. "Ours" is read by the SCRIPT
      (`host-wiring.ts#readOurHook`): a runtime given `adapters/claude-code/bin/hook.ts`
      or its `.mjs` shim, `counterparts-hook`, or `<binary> hook`, whatever one-token
      flags come before or after `run`, and nothing with a shell operator in it.
      So a plugin reads what a newer `connect` writes. (The plugin's server stands
      down the same way, by the registration's NAME.) The plugin directory's
      flavor reads none of Claude Code's files, so it stands down by the npm
      install's marker instead (`adapters/npm-live.ts`, since 2026-10-15): a
      reading of the user-level wiring that the npm side writes beside the
      configuration (`connect` at once, the npm server at its start, the npm
      hook at each session start and otherwise at most daily, past the
      configuration refusals and an off or paused folder), believed for a week
      (the hooks half: two days) and only while the program it names is on disk. `connect`'s own rewrite keeps
      the strict reading (`isOurHookCommand`): it rewrites only what it can fully
      parse. A writer that adds a flag writes it as ONE token, or older readers
      take its value for the script.
    - **The claim is the backstop** (`claim.ts`), for whatever the stand-down
      misses: after the store opens and before anything else, each hook process
      claims its event in one `BEGIN IMMEDIATE` read-and-write of the one row
      of its own small database, `sessions/claims/hook-claims.sqlite` (host
      state, not memory; never backed up), keyed by the session id, the event, the
      host's `prompt_id` and the event's own fields (the prompt text's hash,
      `source`, `stop_hook_active` and the last assistant message's hash, `reason`,
      `trigger`). A process is the holder's TWIN when its key matches and it
      STARTED (`performance.timeOrigin`) before the holder finished — the winner
      stamps its claim when it exits, and a holder that never stamps holds for
      `CLAIM_WINDOW_MS` (15 s) at most. The twin exits 0 with nothing on stdout —
      no wake, recall, ask, boundary or worker — writes one
      `adapter.hook.claim.lost` row, and leaves one stderr line. All five events
      are claimed. A matching key from a process that started after the holder
      finished is a separate event (a host with no `prompt_id` sending the same
      words twice) and delivers — EXCEPT for an event the host sends once per key
      (`firesOnce`: a SessionStart whose `source` opens a session id — `startup`,
      `clear`, `fork` — and a prompt with its `prompt_id`), where any same-key
      process inside the window is the twin however late its runtime came up
      (2026-10-10: the 0.3.15 release check measured a twin starting 45 ms after
      the winner finished, under load, and two wakes). For the events that can
      legitimately repeat, a twin that starts that late still delivers: the
      stand-down above is the main guard, and the claim a backstop that stops
      the twins it sees. **Fail-open:** no session id, an observer, or a
      claims file that will not take the write, and the process delivers, so one
      wiring behaves exactly as before (two small writes: about 0.3 ms measured in
      process, within noise end to end). A claims file that is not a database
      is set aside with its `-wal`/`-shm` as `hook-claims.unreadable-<ms>.sqlite`
      (one copy kept) and made again, once, and the event is claimed on the new
      file; doctor's `Hook claims` line (amber, a week) reads the copy. The
      directory is 0700 and the file 0600. The claims are in their own file, not
      the store's `meta`, so a claim waits only on another claim: the store's
      writers (the worker the last Stop started, the MCP server, the CLI) never
      hold it up, and a store somebody holds costs it nothing. Each of the two
      writes waits at most `CLAIM_WAIT_MS` (500 ms). A claim that could not be
      written is in the hook's `process.end` log line, as its error's code; it is
      said on stderr too only when it is a fault (the file cannot be made or
      written), not when another claim held the file. Doctor's `Installed twice`
      line (amber) reads the week's `claim.lost` rows, and says only what they
      show. The transcript's size is not in the key: the host may write between
      the twins starting.

### The nightly run, and the page writer inside it (2026-09-28 — working defaults, held lightly)

**[M] Once per local calendar day, the first session's line starts the nightly run.** On the
first prompt of a calendar day (`hooks.ts#dreamLines`, UserPromptSubmit), when at least three
memories are new since the last dream, the run starts — since 2026-09-29 either on the
person's "dream" (the model calls the dream tool's `launch` and hands the prompt to ONE
background agent) or, with `auto`, headless, started by the hook itself (next section). The
run is, in order (`DREAM_TUNABLES.NIGHT_ORDER`, the owner's call): the page writer, the dream,
the reflection — the writer first so it reads yesterday before any merge archives an
original, survives a session cut off mid-run, and the dream and the reflection see the fresh
page.
Fewer than three new: nothing runs, and they carry over (new = since the last dream). The
owner's setting decides the line — `ask` (the default since 2026-09-29) shows the PERSON
the question in the terminal and waits for "dream", `auto` starts the run HEADLESS (below),
`off` says nothing — kept in the store's meta, set by the dream
tool's `setting` phase ("no dreams") or `counterparts dream --setting`, shown by doctor. The
line is claimed once a day across sessions (`dream_asks`), and again only for a run left
behind (a dream begun and quiet for 30 minutes, or — `auto` — a launch no dream followed),
at most twice a day.

**[M] Only a session someone can see claims the day's told lines (2026-10-01, lane 8, a
working default).** `hooks.ts#isInteractive`: the host's own `CLAUDE_CODE_SESSION_ATTENDED`
(`1` / `0`) decides when it is set; otherwise a session whose `entrypoint` is one of
`sessions.ts#NON_INTERACTIVE_ENTRYPOINTS` (`sdk-cli` is `claude -p`; the SDKs; `mcp`; the
GitHub action) claims none of them — the dream line, a night run's hand-back, a carried
share, a raised contradiction, plain reminders (at SessionStart and at a prompt), the update
notice. An unknown or absent value is a person's. Since 2026-11-01 (NT1) a name on that list,
unless the host says `ATTENDED=1`, leaves the day's headless run too (`passesOnNight`,
`passOnNight`): it reads the offer, claims nothing, and the next session a person starts takes the
night, with one `adapter.dream.unwatched` log line (`passed: "headless"`) when a night was due.
That is narrower than `isInteractive` on purpose, so a wrong reading costs a held line rather than
the night: `ATTENDED=0` off the list (a person's `claude --bg`, a teammate, a host name the host's
own list lacks) and a turn no person started in a person's session (`startedByHost`) may still
START it (`startUnwatched`); the line it would have been told is held (`Dreams#holdTold`) and the
next prompt a person starts says it while the run is still going, claimed at delivery (`claimHeld`,
an event latch per run) — once the run has ended its hand-back tells what it did instead. An
`ask` is left unclaimed for the next interactive session. Every day's line now tells the
model to say it ONCE, in its first reply, as one plain sentence (`dream/#sayOnce`); the
terminal line is the extra. Measured that morning: the day's first prompt came from an SDK
session with no terminal, which started the run (fine) and claimed the line nobody saw.

**[M] The writer moved out of the wake and into the run (2026-09-28).** The SessionStart ask
that handed the first session of a day the day just gone (S2's session mode, 2026-09-20) is
RETIRED, and with it its deferral (`no-room`), its contest with the first-launch question
for the ask field, and the registry mark it wrote. The dream tool's `writer` phase — the
run's first call — writes the night's claim (the ordinary `asked` row, `about` = yesterday's
local date, carrying the SESSION and the run) and hands the writer its day through a tool
result, the page whole: no injection ceiling, so nothing is deferred for room.
The MCP server labels a `self_page` write `by: "writer"` when the write NAMES a session
that holds that open claim (`self/writer.ts#nightClaimFor`) — not the session the server is
bound to, so the owner's own page edit in the run's session stays an ordinary amendment;
and when the run moves past the writer without a write, its next phase answers the night
`nothing-to-say`. The retired ask's registry mark is still read. The wake's `injection`, `bytes` and `sentinel` are untouched by any of it.

**Host mode is removed (2026-09-29).** The windowless `claude -p` the boundary's worker
started for the writer alone (`pageWriter.mode: host`, off by default since the nightly run)
is gone, with its `COUNTERPARTS_PAGE_WRITER` environment pin, `HookInput.pageWriter` and the
worker's fifth step. A configuration that still names it loads: `pageWriter.mode: "host"`,
`pageWriter.timeoutMs` and `pageWriter.command` are ignored and named on doctor's "Old
settings" line, and the mode reads as `session`. A stored row written with `mode: "host"`
stays as written and reads as `session`. What the headless nightly run shared with it —
the pure plan / starter shape, the prompt on STDIN, the SIGTERM → SIGKILL → stop-waiting
watchdog — is `child.ts` now, unchanged.

(Retired with the SessionStart ask, 2026-09-28: the measured-not-predicted sizing against the
host's ceiling, the durable `skipped` deferral rows, and the first-launch question's
once-per-night patience. `skipped` rows written before still read as they always did.)

**[M] Doctor's line.** The `Page writer` line is GREEN when it has never run on a store with no yesterday,
GREEN on a night that had nothing to say, GREEN when it is off (a deliberate choice; this
page used to say amber while a page stands, which the code has not done since the S2 review
— the words follow the code as of 2026-09-28), AMBER on a failure, a refusal, an unreadable
`pageWriter` block, or — in session mode — a night owed for days while nightly runs went on
without it, and never RED. A night owed because no run started (fewer than three new
memories, dreaming off or declined) is green: the writer runs inside the nightly run now.

### The headless nightly run (2026-09-29 — working defaults, held lightly)

**[M] With the setting `auto` the hook starts the nightly run itself; nothing in the working
session launches anything.** On the first prompt of a calendar day that is due
(`hooks.ts#dreamLines` → `startNightRun`), the hook claims the day, starts
`bin/nightly.ts` DETACHED (`night-run.ts#planNightRunner`, `spawn.ts#spawnDetached`) and
records the run `started`, with its watchdog. That process composes the launch prompt from
the store, starts `claude -p` with it on STDIN (`planNightChild`), waits under the run's own
watchdog (`dreaming.timeoutMs`, default `NIGHT_RUN_MS` 20 minutes) and records the end.
**A whole night is two children (2026-10-11):** the page writer and the dream first
(`reflect` denied it; its MCP server told `COUNTERPARTS_NIGHT_CHILD=dream`, so the journal
hands back), then the reflection with a fresh context, on tonight's dream by id — or, when
no dream was journaled, on the last few days. Each has the watchdog and the turn ceiling;
the row carries both and lists the children (`NightRun.children`: exit, time, or why the
reflection's was not started — `quick-exit`, `reflected-today`, `unread`). The reflection
alone is one child. The outcome is read from the exits and the store, never from the
children's output (the host's cut, below, is read from the host's own transcript of each):

- `done`: the dream and the reflection ran (the reflection, for a reflection-alone run);
- `partial`: some of the run's parts ran and not all, whatever the exit, with the parts on
  the row (`writer` when its phase was reached and recorded, `dream` journaled, `reflection`
  finished) and the exit as its reason;
- `failed` or `timed-out`: nothing finished;
- `could-not-start`: `no-claude`, `spawn-failed`, `quick-exit` (non-zero inside
  `NIGHT_QUICK_EXIT_MS` of the failing child's own start, with nothing begun), `signed-out`
  (2026-10-27: a failed child said the host had lost its sign-in — a 401, "not logged in",
  an invalid key, an expired OAuth token), `nothing-ran` (a clean exit that began no dream
  and no reflection), `refused`, or `runner` (the detached process could not be started).

**[M] A failed child says why (2026-10-27, R4; `child-error.ts`).** For a child that exits
non-zero, one line of what the host said goes on the row's `detail` (`exit`, `quick-exit`,
`signed-out`, and `partial` by `exit`), on that child's line (`NightChildRun.detail`), on the
`dream.night` event (`detail`, `childDetails`), and on the write-up row (`detail`; the night
row's is `catch-up: <line>`). Where it comes from, when the child's output is kept: a result
that is the host's API error (`terminal_reason: "api_error"`, an `api_error_status`, or
`subtype: "success"` with `is_error`) gives its reason, status and text; any other error result
gives only its subtype and status, with the STDERR line beside them — its text may be the
model's. Else the STDERR line: the last that reads as an error (`error|denied|invalid|failed|
not logged`), else the last (every child pipes STDERR now; its last `STDERR_TAIL_BYTES` kept).
At most 300 characters, one line, ANSI and OSC sequences out, home paths as `~`, and scrubbed
by shape before it is stored or logged (`child-error.ts#scrubSecrets`): `Authorization` with
its scheme and value, all of a `Cookie:`, the word after `Bearer`, the value after a credential
label (`…token`, `…key`, `api key`, `secret`, `password`, `pw`, …) bare, JSON or quoted with `:`
or `=` — and with only a space when the value has a digit or is 16+ long — the prefixes `sk-`,
`ghp_`/`github_pat_`, `xox?-`, `AKIA`, and any run of 20+ key-ish characters with a digit in it
become `[redacted]`. `signed-out` is read only from the host's own words (an API-error result,
a 401 status, or the STDERR line), never a bare "401" or "OAuth", and only when the run began
nothing. No flag is added to the child, and nothing is retried.

**[M] The child is locked down (owner decision B).** `--permission-mode default`;
`--allowedTools` exactly `mcp__counterparts__dream`, `…reflect`, `…self_page`, `…recall`;
`--disallowedTools` the built-ins that run commands or code, read, search or write files,
reach the network, start agents or workflows, or schedule work (`NIGHT_DENIED_TOOLS` — a
deny beats the user's own allow rules; `ToolSearch` stays, for hosts that defer MCP tools);
`--strict-mcp-config` with an `--mcp-config` naming only the counterparts server, as the
install registers it (`nightMcpConfig`); `--max-turns` (`NIGHT_MAX_TURNS` 60,
`dreaming.maxTurns`); `--model` only when `dreaming.model` is set; `--session-id` a fresh
UUID the waiting process chose (2026-10-09), which keeps the children apart; and
`--output-format stream-json --verbose` (2026-10-12; `-p` refuses `stream-json` without
`--verbose`, measured on 2.1.296), its STDOUT kept in memory to 64 MiB
(`child.ts#OUTPUT_MAX_BYTES`) and read once for the host's cut. The catch-up child runs
with `--output-format json` (2026-12-18, board card #215): its one `result` object is kept
and read only for why it failed, never for the model's words. Every child, the plain retry included, also passes
`--no-session-persistence` (2026-10-21; checked on 2.1.306 with `--session-id` and
`stream-json`), so the host keeps no transcript of it under `~/.claude/projects`: its
words — memories it read, the conversation it wrote up — do not outlive this package's own
retention there. On a host too old to know the flag the night does not run. Every child,
the plain retry and the catch-up included, is also SLIM (2026-10-23): `--tools ""` (no
built-in tool at all, `ToolSearch` included, so the host offers our tools up front instead
of deferring them — measured on 2.1.309 and so documented), `--system-prompt` our own
fixed words (`NIGHT_SYSTEM_PROMPT`) in place of the host's coding-assistant prompt, and
every counterparts tool the child is not granted denied (`NIGHT_SERVED_TOOLS`), so it is not
offered either; `NIGHT_DENIED_TOOLS` stays as the second fence. It
starts in a NEUTRAL directory — the store's own — so no project's CLAUDE.md, hooks or MCP
servers load. The parent's stance, `CLAUDE_PROJECT_DIR` and `CLAUDECODE` variables are
removed; this package's values are written last.

**[M] The run reads its child's own output for the host's cut (2026-10-09, U14 item 3; from
the output since 2026-10-12 — held lightly).** Once the child exits, the waiting process
reads the `assistant` and `user` lines of its `stream-json` output
(`night-run.ts#readNightSpills`) for results of ours — `mcp__counterparts__*` — that the
host replaced with its marker (`transcript.ts#parseToolSpills`). Nothing under the host's
directory is listed or read: until 2026-10-12 the run found the child's transcript under
`~/.claude/projects` by its session id, and that lookup is gone. The markers: `<persisted-output>` "Output too large (…)" or
"Output exceeded the … persist limit", `<truncated-output>`, "Error: result (…) exceeds
maximum allowed tokens", or the "[OUTPUT TRUNCATED - exceeded … token limit]" trailer — as
read from Claude Code 2.1.295. Matched where the host puts each one, at the start or the very
end of a `tool_result`, never as a substring: a memory quoting the marker sits inside our
JSON. The host's budget for all the results of one turn swaps a result at request time and
writes the swap as a `content-replacement` line of its own, the result's line left whole —
those lines are read too, shaped `turn-budget` (review of #330). Each cut result is one durable `mcp.result.spilled` row (run, tool, phase, shape, the
size the host said; never the saved file's path); the run's row carries `transcript` (`read`
| `absent` | `unreadable`) and, when read, `spills`. Doctor's Tool results line goes amber on
any row in its window and says in green whether the last night's output was read (the row's
field keeps its name, `transcript`); the
morning hand-back adds a plain line (`Dreams.nightSpillLine`), even for a run that journaled
nothing. The catch-up child is not read. A host that refuses the flag
(a quick non-zero exit, no transcript under the name, nothing begun in the store) costs the
night nothing: the child is started once more without it, and the row says `absent`.

**[M] Session binding: the run is attributed to the session that started it.** The launch
prompt names that session's id, and the id and its directory are PINNED
(`COUNTERPARTS_SESSION`, `COUNTERPARTS_SCOPE`) on the child's environment and on its MCP
server's, so the server is launched bound to it — never lazy-bound through the registry,
whose liveness check refuses a session left open overnight (review of #282, finding 1). The
child's own session (`--session-id`, host-minted before 2026-10-09) is QUIET (`HookInput.nightRun`, from
`COUNTERPARTS_NIGHT_RUN`): its hooks capture nothing (so it owes no write-up) and give no dream
lines, plain reminders, Stop ask, write-up pointer or first-launch question. It still wakes
with the ordinary wake. *Experiment started 2026-10-19 (feedback-loop build, part F; check on
~10-22):* trying its prompt with **no ambient recall** either — no "came to mind", no footnotes, no quiet
pointers, no `recall.decision` row (`hooks.ts#userPromptSubmit`, reason `night-run`); only
the clock line — to see that night sessions stop showing up with footnotes in the day's
numbers. Before, only its temporal cues stood down (#453) and each child's launch prompt was
handed footnotes that landed in its gate state as shown. The run still reads memories on
purpose through its tools. Revert by deleting the `nightRun` early return.

**[M] The catch-up runs first, and takes everything owed (2026-10-01, wake build 3; unbounded 2026-10-11 — held lightly).** A `night`
run (never a reflection-alone one) writes up owed stretches, in ANY directory, before it
composes its launch prompt (`night-catch-up.ts#runCatchUp`): every session that owes a
write-up a person's conversation left (`sessions.ts#pointable`), oldest stretch first, in
BATCHES — each a fresh child, so no context grows with the morning — of at most
`NIGHT_WRITE_UP_BYTES` (192 KB, whole parts; the first part always) and
`NIGHT_WRITE_UP_BATCH_PARTS` (16). There is no session bound. The run stops when nothing is
owed, when a child ends short, at the sanity ceiling — `NIGHT_WRITE_UP_PARTS` for the night
(100 parts, about 3× the measured nightly baseline in new-work tokens, so a heavy day owed in
full, about 200 parts, takes two nights), `CATCH_UP_COMMAND_PARTS` for the command (400, about
11×; Mike, 2026-10-11, lightly held) — or before a child could outlast `NIGHT_WRITE_UP_TOTAL_MS` (an hour). Each batch's
runner is a session id of its own, `writeup-<run>` then `writeup-<run>-2`, …: the
launcher writes the grant on the runner's record (`grantWriteUps`) and claims every subject
(`WriteUpProgress.claim`, with `upTo` the last part allowed that batch) before a SECOND
`claude -p` starts, pinned to that runner, locked down like the first but with
`--allowedTools` exactly `mcp__counterparts__session_end`, `NIGHT_WRITE_UP_MAX_TURNS` (48)
and its own watchdog `NIGHT_WRITE_UP_MS` (10 minutes). When it ends, whatever became of it,
the claims are let go, the grant withdrawn and the runner's record ended; one durable row
for the whole run (`adapter.night.writeup`: granted, written, parts, left owed AND the parts
they still owe, over the ceiling, busy elsewhere, batches, what stopped it, state) and a
process-log line record it, and doctor's Nightly run and Catch-up lines read it through one
renderer (`catchUpWords`). Nothing owed: no child, no row. The hook's `started` row carries
the catch-up's whole watchdog from the start (`nightRowTimeoutMs`), so a long catch-up is
not read as lost. **Every one of these watchdogs counts time awake (2026-11-01, NT1;
`awake.ts`):** a child's (`child.ts`), the run's hour (`NIGHT_WRITE_UP_TOTAL_MS`), and the row's,
where the waiting process adds each sleep it notices to `NightRun.sleptMs` so a run asleep isn't
read as lost and a dead one stops adding. A sleep also renews the batch's claims and its runner's
record (`renewCatchUp`, `WRITE_UP_CLAIM_MS`), so the waking child still holds what it was writing.
A child truly stuck awake is killed on schedule, a tick late at worst. A clean exit that stopped short of
its allowance — some granted session neither written up nor brought to its `upTo` part —
is recorded `partial`, not `done` (a usage limit exits 0 too; its output is not read), and
starts no further batch. A runner record a killed process left open is ended at the
next run's start (`endStaleRunners`). A part whose every word is already written up (the
session's own chapters or notes claimed them) is passed over by the door and costs a batch
nothing — never the last part (`sessions.ts#firstUnwrittenPart`, 2026-10-11) — and the row
counts those (`passed`). A catch-up's `[]` for a part with unwritten words needs a one-line
`nothing` reason or is refused, and the part stays owed; the row counts parts a child was
handed and did not bring back (`unread`). `counterparts catch-up --reowe <run>`
(`reowe.ts`) owes again what a run closed empty while its words were unwritten, moving only
the progress counter, and refuses by name what that cannot do. `counterparts catch-up` runs the same launcher in the
foreground (`cli/catch-up.ts`, run ids `cup_…`), its runners filed under the store's own
directory. Under dreaming `auto` the SessionStart write-up pointer is retired
(`lifecycle.ts#writeUpPointerRetired`); under `ask` or `off` no night runs and the pointer
stays.

**[M] Only from a folder that is on now (2026-10-30, a fix; coordinator's brief, marked for
Mike's review).** "Everything owed" stops at the folder setting. A session any of whose
directories, or the one it is filed under, is now `off`, `observer` or `paused`
(`sessions.ts#folderSetAside`, the hook's most restrictive rule; a subfolder inherits, longest
prefix first) is not planned, not granted, not counted in the run's `left` or `partsLeft`, starts
no night, is not named by the pointer, holds no small debt back from it, and is not in doctor's
`Catch-up` count. The setting is read afresh for each batch, beside the configuration the
process read (`scopes.ts#foldersOn`): a folder turned off while a child runs is left out from the
next batch, and a child already granted it finishes. A file that will not read takes nothing,
and says so: doctor and `coverage` go on counting the debts, doctor's `Catch-up` goes amber naming
the file, `counterparts catch-up` exits 3 naming it, and the session-start line says write-ups have
stopped. A store named with `--dir`, with no configuration, reads no setting. **What is left out is not
touched.** No mark, no progress, and `coverage/`'s ledger and `remember/owes.ts` are unchanged, so
its text goes on the ordinary clocks (at most 14 days from its last activity) and a paused folder
resumed before then is owed again.

**[M] The night also starts when write-ups are owed (2026-10-11).** Under `auto`, a prompt
whose dream is not due for `too-little-new` or `first-day` — the day unclaimed, no run under
way (`Dreams#catchUpOffer`) — starts the night anyway when sessions from an earlier calendar
day owe a write-up (`night-catch-up.ts#owedBefore`: the catch-up's own `catchUpOwing`, whose
last activity was before today; a real zero is remembered for the rest of the day,
`NOTHING_OWED_BEFORE_KEY`, so the read is once a day, not per prompt). It claims the day through the same `dream_asks` latch, so
racing sessions start one run; it says nothing to the model or the terminal and hands
nothing back. `NIGHT_KIND_ENV` carries `catch-up:<reason>`; the run does its catch-up, then
records `done` with the dream's and the reflection's children `skipped: <reason>` and
refreshes the wake — or the catch-up's own `could-not-start` / `timed-out` / `failed`, with
`detail: catch-up`. A watched or unwatched session may start it (no line is held); a night
child's prompt and an observer never do; `ask` and `off` never do.

**[M] A store that will not open once the child ended is said (2026-10-11).** The run is
recorded `failed`, reason `unread`, with the store's code (`SCHEMA_AHEAD` when an install
migrated the store mid-run) — never `nothing-ran` from the exit alone.

**[M] The person sees it, and a run that cannot do its job falls back to asking.** The prompt
hook's `systemMessage` carries "dreaming in the background (a few minutes). Say "no dreams"
to turn it off." when the envelope has room (the model's line never claims it was shown).
A run that could not start, or timed out / failed / never reported (a `started` row past its
watchdog plus `NIGHT_LOST_GRACE_MS`) having begun nothing, makes the next offer — the same
prompt, or the next — an ASK with the reason ("I couldn't start dreaming on my own: …"),
recorded `offered` after `could-not-start` and not counted as a relaunch. A run still inside
its watchdog is `dreaming-now`: no second run starts beside it. "No dreams" does not stop a
run in flight; it takes effect from the next run and says so (owner decision D). A run that
ended hands back its dream's line (a partial says so; a reflection-alone run hands back its
share only) at the next prompt anywhere, once (owner decision C). Doctor's Nightly run line
reads the record; amber only while `auto` and the latest run did not finish. Observer:
nothing starts. Proved against a stub executable only.

**[M] `auto` from before this version is set back to `ask` once (owner decision A).** Its
meaning changed, so a store with `auto` written explicitly is reset on the first prompt on
this version, recorded (`dream.ask`, `by: upgrade`), and the owner is told once in the
terminal; "dream on your own" sets it again. Any setting chosen on this version is kept.

### One size budget per hook envelope (2026-09-29 — a working default)

**[M] Everything one SessionStart or one UserPromptSubmit prints is measured against one
budget**, the host's cap (`TUNABLES.HOST_OUTPUT_CHARS`, 10,000, counted in bytes; in the JSON
form each field is held to it on its own, as the host measures it — 2026-10-10, it was 9,500
characters of whole envelope before), and a crowded envelope gives way in a stated order, first to
last. Each part that gives way is DEFERRED, never cut, and never spent on a line the session
did not get.
- **SessionStart:** the owner's notices (dropped when a field of the JSON form would pass the cap) →
  the write-up pointer → the first-launch question (measured against this budget, no
  longer the reported injection budget) → plain reminders due today (they wait for the
  first prompt, unclaimed) → the wake, which is never cut at delivery: it was composed to
  its own budget at the boundary, trimming hints → craft → threads → horizon → identity.
  The clock line rides with the wake — and, in Desktop's Code tab only (entrypoint
  `claude-desktop`, 2026-10-01), one line under it naming the session id to pass as
  `session`, because there the counterparts tools are Desktop's server
  (`hooks.ts#codeTabSessionLine`; mcp CONTRACT G21). A terminal session's wake is unchanged.
  A reminder reaches the person only in the JSON form, so when one is due and it fits
  beside the wake in that form, the two asks are measured against THAT form (escaped,
  under 9,500) and it is they that give way (review of #285, S2). A wake too full for the
  reminder even alone sends the reminder to the first prompt and the asks use the plain
  room. What gave way is recorded where it happened: each ask's deferral, and the
  delivery for reminders, the dream offer and the update notice
  (`adapter.envelope.gave-way`).
- **UserPromptSubmit:** the update notice → the turn's recall, sized to what the lines
  below leave (`hooks.ts#recallRoom`, measured in the envelope's own form — every part
  but recall's own escaping, which is a named reserve), trimming itself to that → the dream's lines (a
  hand-back, a carried share, a raise line, the day's offer), reserved because they are
  claimed when composed → plain reminders and the clock line, last.
- **The plain-stdout fallback is checked:** past the cap, `bin/hook.ts#hostDelivery` says
  so (`overCap`) and the hook records `adapter.envelope.overcap` and prints it on stderr.
  It is a tripwire, not a cut — by then the asks are marked; the budget above is what
  keeps it from firing. On a normal day nothing here changes what is printed.

### The next-session write-up (C2, 2026-09-23 — true for now)

**[M] A session that ended owing a write-up is written up by the next session that starts
in its project.** "Owes" is `core/coverage/`'s rule since 2026-09-30 (read through `remember/owes.ts#planRetention`; before it, B3's predicate `owesWriteUp`, read across
every scope through `adapters/sessions.ts#writeUpPlan`, the retention pass's own sources),
narrowed by one shared eligibility (`sessions.ts#waitingForWriteUp`, `pointable`) that the
pointer, the door and doctor all read:
- **not at work** replaced "ended" on 2026-09-30: a session owes once it has ended (a
  registry end or a `session-end` boundary) OR has captured nothing since the date changed.
  There is no silence window any more (the 12-hour `WRITE_UP_SILENCE_MS` and the
  open-and-answered exception of PR #192's MAJOR 3 are gone with the asked / answered
  predicate they guarded): a session open overnight owes the next date, and one at work
  today is `live-session` to the door;
- with the API sweep on, a crashed session whose words the sweep will still read is the
  sweep's (`sweepOwns`); one whose only words left are in quarantine is not (MAJOR 5);
- **in its project** means the session holds words filed under this project's scope. A
  session that left words under two projects is written up in each by a session there,
  and neither is served the other's (MAJOR 6).

Sessions never pointed at go first, then the least recently pointed at or fetched, oldest
first among equals, so one session nobody writes up cannot stand in front of the rest.

**[M] A short session owes a SHORT write-up (2026-09-29, a working default).** A session
under the first-ask threshold — never asked — that left text, was not written up and gave
no answer owed a one-line write-up (#285's `owesShortWriteUp`; since 2026-09-30 a small owed stretch, `coverage/`'s `small`). Same pointer,
same door, one plain sentence more (`WRITE_UP_SHORT_LINE`: one line is enough, or
`memories: []`). Full write-ups first, STORE-WIDE (review of #285, S1): a short one is
offered only when no full debt anywhere in the store is waiting and not yet pointed at
today, because the day's allowance is one count for the store. It is offered only for a
session the host's registry knows (one our hooks saw start), so the unbound MCP server's
shared `mcp` id is passed by, and only for a person's interactive conversation: a session
whose host entrypoint (`CLAUDE_CODE_ENTRYPOINT`, kept on the registry record) says
`claude -p`, the Agent SDK, `mcp` or a GitHub action owes no short write-up (N2). It is
not a retention debt (text ages out on the retention clock; a written-up one keeps it up to 3
days after the write-up, like a full debt, and never past the 14-day ceiling) and not in doctor's awaiting count. The headless
nightly run's child and an observer capture nothing, so they owe nothing. When a pointer
defers for room, its record names what else rode beside the wake, and doctor's advice
names that rather than the wake's budget (M3).

**[M] SessionStart carries a POINTER, not the words** (owner's choice of 2026-09-23,
INTERFACE-GAPS §15 option (b)). In `HookResult.ask`, after whichever other ask took the
field, it says how many sessions here are waiting, the oldest one's date, size and "part k
of N", and the call that fetches it, naming the ended session once and this session once:
**411–428 bytes with the host's 36-character ids** (measured). The words come back from the
MCP door (`mcp/CONTRACT` guarantee 16), at most `WRITE_UP_PART_BYTES` (~24 KB) per
session, because an MCP result is not under the host's 10,000-character cap on a hook's
output and the wake is. The pointer is measured against that cap as PLAIN stdout
(`HOST_OUTPUT_CHARS` = 10,000; bytes ≥ characters): with no owner notice
`bin/hook.ts#hostDelivery` prints plain text, and with one it drops the notice before it
lets either field of the JSON form pass the cap (`fieldsFit`). It is NOT held to the reported budget,
which is what the wake is composed to; a 9,038-byte wake leaves room (tested with host
ids). Past the cap it DEFERS, claims nothing, and records the deferral DURABLY
(`sessions.ts#WRITE_UP_POINTER_KEY`, one meta row: outcome, need, room), which doctor
reads.

**[M] Once per session, and the day's allowance.** A compaction re-firing SessionStart
points at nothing (`writeUpPointer` on the session's registry record, which is also the
door's evidence that this session may fetch that session's words at all). At most
`WRITE_UP_ASKS_PER_DAY` (2, the page writer's number) pointers per calendar day in local
time. Before the pointer is handed over, the part size, count and hand-over time go into
one meta key (`adapter.writeup.progress`, per ended session and project, removed when the
session is marked), then the registry mark, then the day's count and the outcome row; a
mark that will not land hands nothing over. Never under observer; never in a directory set
`off` (the entry point returns before anything opens). The whole body is fail-open: a
throw costs the pointer and never the wake or the other ask (asserted byte for byte).

**[M] No sweep interprets (2026-09-24).** The opt-in API sweep (`crashWriteUp: "api"` and
the key) was removed with its key (§1a), and with it the pointer's deference to it
(`sessions.ts#sweepOwns`) and the worker's `sweepAware` mark `by: "api"`. The worker hands
the sweep no interpreter; its gate row says `not-opted-in` and `runner.done` says `sweep:
next-session`. A crashed session is pointed at like any other. An old `crashWriteUp` value
is ignored and named in `retired`.

**[M] Doctor: `Catch-up` (was `Write-ups`, and before that `Crash write-up`; same key), and the `Sweep` line.** Since 2026-09-30 the line reads the coverage ledger — yesterday's state, amber on an OVERDUE stretch (since S2c, 2026-10-26: a catch-up ran on a later date and left it owed, or two days of use with no catch-up since; until then any stretch from yesterday or earlier), the week's lapses (`core/coverage/NOTES.md` §8). Before it, `Crash write-up`: `next session`
green; amber when a session is finished in one project and waiting on words it left in
another, naming that project (re-review m-C); amber when the newest pointer outcome is a
DEFERRAL and sessions are waiting — saying the wake was too full, by how many bytes, and to lower
`injectionBudgetBytes` by that much (never "open a session", which would defer again);
and (until 2026-09-30, when the `Write-ups` rule above replaced it) amber when a session had
waited past a 3-day `WRITE_UP_WAIT_DAYS`. Counted with the pointer's own eligibility: a
debt the pointer never offers (short, and headless or with no session record — counted by reason since S2c) is named apart, as left to lapse. Never red; not in the session-start reading. `Sweep`: `not-opted-in` —
and an older build's `no-credential` — is green `next session`.

### Noticing at a Stop (2026-11-26 — an experiment, held lightly)

`noticing.ts`. At an attended Stop (not the night's child, not observer, not off, `"noticing": {"enabled": false}`
not set), when perception tool calls (letters, pages, documents read; letters or posts sent) came after this
session's watermark and no `remember` followed them, the Stop adds ONE line: counts and kind words only, opening with
`NOTICE_OPENER` so the host's copy of it is `ritual`. Guarantees: nothing from a tool's input or output reaches the
line (it is built from a record of numbers); the ask's pacer is never consulted or moved; beside a due ask it is
appended to the ask's block, one output; the re-fire scans, moves the watermark and records `taken`, and never
speaks; a failure is a silent Stop. State is one meta row per session (`adapter.noticing.<session>`). Calibration and
what the build learned: NOTES, 2026-11-26.

### Claude Code's own transcripts, read for search (P8 lane S, 2026-12-06 — Mike's decision that day)

`host-transcripts.ts`, `transcripts-wiring.ts`, `doctor-transcripts.ts`; the shared half is
`adapters/transcripts.ts` and `transcripts-switch.ts`. This reverses the 10-12 rule that nothing
opens `~/.claude/projects`, for the npm install only. Guarantees:

- **Read-only.** Files under the projects directory are opened for reading and nothing else; the
  directory is the caller's (entry points resolve `$CLAUDE_CONFIG_DIR/projects`, else
  `~/.claude/projects`; a test hands a temp one).
- **Only folders this store captured.** A folder directory is opened only when its name is the slug
  of a folder the span buffer's legend holds; then each file's own `cwd` passes the fence (captured,
  scope on or unset, a registry read whole), and the session must have left a boundary in this store
  (a session run under observer stance or another configuration, or from before the install, left
  none). Each line is fenced again by its own `cwd` (a turn typed after moving into an off or
  observer folder is not indexed), and the `cwd` is kept so the same check runs at every answer (a
  subfolder set to observer later is refused). Off, paused, observer, never captured, no folder:
  never indexed or answered (a file in a captured folder's directory has its first lines read to
  learn its folder, remembered in the index; that is the only reading of such a file).
- **Per prompt, by PC1's on-markers** (lane S3, 2026-12-07; ROADMAP 12-07). The file is cut into
  prompt stretches exactly as capture cuts it (`transcript.ts#parseTranscript` tags each typed
  prompt's start, G22a; `promptLines` places it in the file), and a stretch is indexed only when an
  on-marker vouches for its prompt, by capture's own matcher (`lifecycle.ts#vouchedStarts`).
  UserPromptSubmit writes a marker only while the folder is on, so by 22a's rule a prompt typed while paused, off
  or observer is refused whenever its Stop lands (the straddle, Mike 12-07); a `!` line is a start
  no marker vouches for (`NEVER_VOUCHED`), refused with what rides with it; a prompt absorbed
  mid-turn rides with its turn, unless it was typed inside a pause (22a). A turn the host starts on its own while idle is a start that needs
  its own marker, as in capture (PC2). What no typed prompt governs, and every session from before the store's first marker
  (`spans/prompt-marks-since.json`), has no marker and is refused: search of Claude Code's files
  covers sessions from the release that writes markers on, which the notice and doctor say. A
  session with no marker at all is answered from its spans instead (ROADMAP Q2b: Stop-only, as
  capture kept it before the cut; they age out in three days), and its file is not read. No Stop is needed: a marked turn
  is answered while it runs. A refused last stretch is held (the host may write a prompt's line
  before its hook writes the marker) and read again when the session's markers change. A session's
  markers are read from every scope (a marker in any on folder says "on when typed"); markers that
  will not read index nothing and move no cursor. A marked session Claude Code's file holds is
  never answered from its spans. The asking session's own turns after its last Stop (its running
  stretch, its question included) are not hits of its own search. Spans keep their own rule (a span exists only where capture's gate
  passed it, PC1; text captured before the cut ages out with the buffer).
- **Whose words** (lane S2; census of 12-07). "From you" only where the host says a person sent it
  (`origin.kind: "human"`, and a mid-turn `queued_command` prompt), never "you typed this": pastes
  are mostly plain text inside the person's own turn and nothing marks them. A long or many-line
  turn, or one inside a host paste tag (`<pasted_content id=…>`, unclosed; the census found it twice
  in 504,669 lines, so this rarely fires), reads "pasted, or long enough to be". Anything with no
  origin (a `promptSource` alone, `sdk`, scheduled) is "user turn (unverified)". Another session's or
  agent's message (`origin.kind` `peer` or `coordinator`) is kept and labelled "another session's or
  agent's message (not the person)"; one inside the person's own turn is its own part with that
  label (index `part`). Task notifications, command output, hook output and the host's other own
  lines are dropped. `who: "owner"` returns only "from you" and unverified parts. A typed line keeps
  its words when it names a hook or one of our markers: only the injected text is cut.
- **The owner's deletes hold here too.** A span the owner strikes names its stretch of time
  (`owner-strike-seam.ts`, `windows`), and `counterparts delete conversation-text` records its
  moment: the index excludes those turns from this source as well, and never reads them again.
  Retention's strikes don't: a session stays searchable exactly as long as Claude Code keeps its
  file (Mike, 12-07). When the file is gone its rows go at the next refresh. None of Claude Code's
  settings are read, and there is no day count of ours. Subagent files and `isSidechain` entries are not read.
- **What is kept** is what `build_corpus.py` kept: typed user text and assistant prose; tool calls
  and results, thinking, attachments, hook context, `isMeta`, machine-written user text, reminders
  and any turn with our markers are dropped (`entryTurn`).
- **The switch.** On by default on the npm install; off in every plugin build behind
  `transcripts-switch.ts#PLUGIN_READS_HOST_TRANSCRIPTS` (rule 1F is open with Mike). Off by
  `counterparts transcripts --off`, `"transcripts": {"claudeCode": false}` or
  `COUNTERPARTS_TRANSCRIPTS=off`.
- **Told first.** Nothing reads these files until the one-time notice has been shown to the person:
  the `systemMessage` of the first prompt they type in a folder Claude Code keeps transcripts for
  (its directory under the projects dir exists), claimed once per store
  (`hooks.ts#transcriptsNotice`, `envelope.ts#deliverTurn`).
- **The worker** refreshes the index after retention (`bin/runner.ts`, step 3f, 3 s a run); the
  wake's check line appears above it only once an index exists.

## 6. Scars honored

**E3** (streaming, with the host's socket ceiling proven here rather than assumed by the
core) · **E4** (detached execution, watchdogs, and a worker that alarms when it cannot
start) · **E7** (stand-down at the hook boundary) · **§2.3** (delivery telemetry) ·
**§2.13** (the spawner pins the data directory; no environment default) · **§2.15** (pinned
model snapshots, one knob per seat, placeholders that expire) · **§2.18** (a guarantee
carried by something you don't own is not a guarantee — this scar is this adapter's
charter).

## 7. Open questions

1. ~~**Does the host offer an in-the-moment jot channel at all?**~~ **ANSWERED.** Not
   through a hook: the jot channel is the MCP adapter's `note` tool (`mcp/CONTRACT.md`),
   which the model calls mid-session; no hook calls `submitJot`.
2. **What is the honest bound on the orphanable tail** — the stretch after the last
   session-ending event nobody can ask about — in this host specifically? v1 bounded it by
   its re-ask threshold and logged it, which is the right shape; the number is host-local.
3. ~~**Which host event, if any, means "crashed"?**~~ **ANSWERED 2026-09-04 (owner
   ruling).** *No host event does* — and that is the answer, not a gap. This host has no
   crash signal: an abrupt exit, a killed terminal and an ordinary close all leave the
   same trace. So "crashed" is defined on the boundary record instead, and the definition
   is host-agnostic enough to live in the core (`remember/spans.ts#crashedSessions`):

   > A session is CRASHED when it holds uncovered spans, has recorded **no `session-end`
   > boundary**, and has had **no boundary activity for `CRASH_STALE_MS`** (12 hours,
   > CAL).

   Two consequences this adapter owns. First, `session-end` is now load-bearing beyond
   its ask: it is the host's own statement that the author got the pen, and a session
   carrying one is never swept, however much trailing material it left. **That this host
   actually delivers it is measured, not assumed** (2026-09-04, live store): durable
   `adapter.boundary` rows carry `hook: "session-end"` for 5 of the 9 sessions that ever
   reached a boundary, and the other 4 are sessions still open. The hook is wired in the
   host settings and lands inside its shared budget. It stays a **standing watch** rather
   than a settled fact — session-end boundaries per ended session, on the daily — because
   the whole "a normally-ended session is never swept" clause rests on it: were the hook
   to go silent, the live behaviour would degrade to "everything is swept once it goes
   quiet", which still fixes the Stop-time twin race but moves the twin risk to idle
   sessions. Second,
   `pre-compact` is **not** a crash. It was the closest thing to a named catastrophe and
   it is still wired — but what answers compaction is the unconditional *capture* at that
   boundary, not a model call; the sweep follows only if that session then goes silent.

   The hook path is unchanged by this: boundaries still capture at all three paths and
   the worker still spawns at Stop and SessionEnd for the Hebbian flush and the sleep
   cycle. Only the worker's sweep step is gated, and its skip is a durable `sweep.gate`
   row so a quiet sweep is distinguishable from a dead one.
