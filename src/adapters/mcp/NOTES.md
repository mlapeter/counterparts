# `adapters/mcp/` — NOTES

*Decisions taken while building, and the ones deliberately left open. Working
defaults, revisable without ceremony (constitution 13).*

## Built

`protocol.ts` (JSON-RPC 2.0 framing) · `tools.ts` (the registry that makes a
description auditable) · `deliberate.ts` (the deeper look) · `server.ts` (message
dispatch and the tools — nine today: note, recall, status, session_end, chapter,
scope, self_page, dream, reflect) · `write-up.ts` (the next-session write-up's door)
· `stdio.ts` (the pump) · `bin/serve.ts` (entry). No SDK, no dependency: the wire is
~160 lines because newline-delimited JSON-RPC is a small thing to write and a large
thing to depend on.

## Four tools, and why not three

*(Written when there were four; the section's argument is about `session_end` and
still holds. The tools since are recorded where each was added, below.)*

The contract says three verbs. `session_end` is the fourth because
`claude-code/INTERFACE-GAPS.md` §7 filed a live gap: the boundary raises an
Stop ask into the model's context, and a hook cannot receive the answer.
In this host, the return channel is a tool. Without it, `Counterpart.submitSessionEnd`
— the primary path by which memory is supposed to form — is reachable only by a
caller holding the object, and the crash fallback silently carries the whole
load.

It is deliberately NOT a general "write a memory" tool: it is bound to one
session at launch, and it refuses when unbound. That refusal is what keeps it
from becoming the second front door CONTRACT §7 OQ1 warns about.

## Open, and left open

1. **OQ1 — does `note` still need to exist?** Both `note` and `session_end` now
   ship, which is two doors to one room. The answer will come from telemetry:
   `mcp.note` versus `mcp.session_end` counts over real use. If the dump carries
   everything, `note` is the one to drop.
2. **OQ3 — tier name or number?** Shipped as NAMES (`vivid`/`quiet`/`dim`), with
   the meaning of each spelled out in the payload. A number would imply a
   calibration nobody has done (scar §2.8).
3. **Confidentiality has no writer** — see INTERFACE-GAPS §2. Owner call.
4. **Protocol versions** are a hardcoded list. When the MCP spec moves, adding a
   string to `PROTOCOL_VERSIONS` is the whole change; unknown versions already
   negotiate down rather than failing.

## Not built, on purpose

- **No self-authorship tool** (§4 — superseded by experiencer authorship).
- **No `protected.add`** (§4, and the module-map Rulings list it under settled
  drops).
- **No tool that writes an entity, a belief, or a revision.** Entities are born
  by mention; revision is `updates:` plus arithmetic. `session_end` accepts an
  `updates` field on an entry, which is the experiencer DECLARING a revision, not
  a tool performing one — the arithmetic still happens in `physics/`.
- **No `tools/list` change notifications, no resources.** The capability block
  advertises `tools` only — to every client but Claude Desktop's, which since
  2026-09-30 is also offered one prompt ("Start with Counterparts") and an
  `instructions` line (below).

## Host wiring the owner still has to do

*(Now: `package.json` has the `counterparts-mcp` bin entry, and `counterparts install`
registers it with `claude mcp add`. The paragraph below is the state when this was
first built.)*

`package.json` had no `bin` entry for the server (this build was scoped to
`src/adapters/mcp/`, `src/adapters/cli/` and their two test files). A host
registers it as:

```
bun run <repo>/src/adapters/mcp/bin/serve.ts --session <id> --scope <project dir>
```

Neither flag is reachable on Claude Code, which registers MCP servers from a static
configuration. Without `--scope` the server resolves `CLAUDE_PROJECT_DIR` and then its
own working directory (`server-options.ts#hostScope`) — the first of those is the one the hooks
also file a session under, which is what makes a deposit's coverage land on the spans it
covers rather than in another directory.

`--owner` marks the owner's own session (confidential material is returned only
there); `--observer` stands every tool down over the wire.

## Verified live? Yes, since the parallel run

*(Updated 2026-09-30.)* When this was written nothing had spoken to a real MCP client.
It has since run as the owner's live memory from 2026-09-03, through Claude Code's
handshake, tool listing and real `session_end` / `chapter` calls at real boundaries, and
from the published package since 2026-09-21. The suite still runs against a temp store with
a faked stdin; the live record is the store's `mcp.*` and `adapter.*` rows, not a test.

## The configuration is named the same way everywhere now (2026-09-05)

`bin/serve.ts` read `~/.counterparts/claude-code.json` and nothing else, which is
how the cold-stranger critic of 2026-09-04 came to embed on the owner's key: the
store was redirected with `COUNTERPARTS_DATA_DIR` and the credentials were not,
because there was no way to redirect them.

The rule is `adapters/config-path.ts`, shared with the hook, the worker and the
console: `--config <absolute path>`, else `COUNTERPARTS_CONFIG`, else the same
default as before. **The environment variable exists FOR THIS ENTRY POINT.** This
host registers an MCP server from a static configuration — command, args, env —
so there is no command line for an operator to add a flag to; `-e
COUNTERPARTS_CONFIG=…` in the `claude mcp add` line is the only channel, and
`counterparts install --config` prints exactly that line.

Two properties, both deliberate:

- **The store is still not decided here.** `--dir` / `COUNTERPARTS_DATA_DIR` /
  the default choose the store; the configuration answers "whose keys, whose
  embedder knob". Reading `config.dataDir` here would quietly fix half of
  QUICKSTART §11.3 and leave the docs claiming the other half.
- **A named configuration that cannot be honoured refuses the launch** — exit 1,
  the reason on stderr — rather than falling back to a default that, on a machine
  with an install, is somebody else's keys. "Cannot be honoured" includes an
  absolute path to a file that is not there, which the first version honoured
  silently (`claude-code/NOTES.md` §11). The server also writes the file it
  read to stderr at every launch, before a byte of protocol: stdout is the wire.

## 2026-09-10 — `COUNTERPARTS_OBSERVER` and `COUNTERPARTS_OWNER` learn the guard's vocabulary

**The defect (LAUNCH-STATUS G39).** `launchOptions` matched both stance variables
by exact, untrimmed string — `"1"` or `"true"` — through a single `flag()`
closure. One directory over, `COUNTERPARTS_REQUIRE_EXPLICIT_DIR` accepts
`1|true|on`, trimmed and case-insensitive, and `store/paths.ts` describes itself
in a comment as *"a SUPERSET of the two `COUNTERPARTS_OBSERVER` accepts"*. That
sentence is an invitation to reason by analogy, and a person who did — exporting
`COUNTERPARTS_OBSERVER=on`, or `=True`, or with a stray space — got an **ordinary**
server: the stance they were trying to leave. The console had the identical bug
in `cli/commands.ts`.

**Why it was deferred, and why it is not any more.** #80 widened the guard and
promised to leave this launch path instruction-for-instruction identical, so
`store/NOTES.md` recorded the mismatch and said widening observer *"is a
behaviour change to an unrelated variable and wants its own ruling"*. G39 is that
ruling (HANDOFF 2026-09-08, follow-up 4).

**The shape.** `adapters/stance-env.ts` — beside `config-path.ts`, at the level
both the console and this entry point already share — imports
`EXPLICIT_DIR_ARMING_VALUES` and `EXPLICIT_DIR_DISARMING_VALUES` rather than
retyping them. Two lists that must agree and are written twice have already begun
to disagree; that is what this whole entry is about.

**The two fail directions are opposite, and both are "less power."** Observer
collapses an unreadable value to **observer** — `docs/observer-mode.md` G5, "fail
toward standing down", already mechanized in `core/observer.ts`, where a
non-boolean stance field resolves to observer rather than to "encode anyway".
Owner collapses it to **not owner**. Same helper, one line apart, because the
polarity of the boolean is opposite: `owner` grants reach and `observer`
withholds it, so least privilege is `false` for one and `true` for the other.

Note that observer's junk handling is deliberately **not** the guard's. The
explicit-dir guard REFUSES junk, because refusing is fail-closed for a thing
whose job is to stop a run. A stance's job is to withhold writes, so standing
down is fail-closed for it — and the failure is far cheaper: a refused MCP server
answers nothing and the host reports only "MCP server failed", while a stood-down
one answers every read. Junk is never silent either way: `launchOptions` returns
`unreadable`, a list of ready-made lines, and `main` prints them on stderr before
anything else (stdout is the wire). Keeping the printing outside `launchOptions`
is what keeps that function the one thing here a test can call over a fresh
object with no process involved.

**Still owed, in core, for the owner:** three comments now describe the world
before this ruling and call the guard's word lists a superset —
`store/paths.ts` above `EXPLICIT_DIR_ARMING_VALUES`, `store/NOTES.md`
2026-09-05, and `store/CONTRACT.md` §5. They are text, not behaviour.

## 2026-09-20 — `mcp.recall`, the first durable row this adapter has ever written

`docs/recall-surfacing-diagnosis-2026-09-18.md` put it plainly: the whole tool surface
wrote no durable row. `deliberate.ts` ran every time a session went looking for something
on purpose and left nothing but an in-process ring, so "the session asked and nothing came
back" and "the session never asked" were the same silence, and `fired` could only mark the
mechanism blind.

One row per `recall` call, through `Counterpart.noteAdapterEvent` like every other adapter
fact, so an observer stands down at the core's own seam rather than by a check here.

**What it carries, and what it deliberately does not.** Counts, verdicts, sizes. Never the
question — `queryChars` is its LENGTH, because a deliberate question is the one string on
this path that could carry somebody's private words and a row read months later may not
hold it (scar §2.20). And no memory ids: the counts answer this row's question, and a
durable pairing of ids with the moment somebody asked for them is a link the store has no
need of. `recall.credit` carries ids because crediting is *about* those ids; this is not.

**`blockedBy` carries `confidential-withheld`. THREE audiences, not two.** An adversarial
review corrected the first version of this note, which said "the durable row" versus "the
wire" and missed the third.

1. **The wire** — whoever called the tool, who may be any session. Silent, unchanged:
   §9.1 G5's rule is that a list announcing its gaps leaks their existence, and
   `answerQuestion` still `continue`s past the verdict before building `memories`.
2. **The durable row** — the owner, reading their own store, where the memory itself is
   already sitting. It carries the count, keyed by verdict name and nothing else. Without
   it the confidentiality gate stays exactly as unreadable as the 2026-09-17 inventory
   found it: "a withholding that happened and one that never had to are the same absence."
3. **A SCREEN** — the dashboard's narration and the `fired` view. Silent, and this was the
   correction: the first version printed "1 more was kept out (confidential-withheld)" in
   plain English on a page. No id, no title, no body — but a page gets screenshotted,
   screen-shared and demoed, and that sentence is the gap announced. `narrate.ts`'s
   `UNNAMEABLE_VERDICTS` folds it into an unnamed total ("kept out by a gate"), and
   `fired.ts`'s reader for this row counts only `dim-cap:*`.

The rule that came out of it, worth keeping: **the row records it; no renderer names it.**

**The row is inside `operational.sqlite`**, so it travels in any `backup` or snapshot like
every other event row. No `export` surface serialises the event log.

**No `dedupKey`.** A tool call is a deliberate act by a session, bounded by the host's own
tool budget — not a boundary that repeats on a timer. The spawn seam's rows are latched
because they fire at every boundary; this one is not.

One test narrowed with it, and it was hiding something: "recall writes nothing"
fingerprinted `operational.sqlite`, which has been in WAL mode since F1 — the file is
unchanged whatever is written to it until a checkpoint, so that assertion proved nothing
either way. It now asserts what §9.1 G4 actually guarantees: no memory, no version, no
use, no `recall.decision` row.

## 2026-09-21 — a handoff with no memories is not an error (new-user finding 12)

`session_end` refused `memories-required` for a call that carried a `handoff` and an empty
`memories` array — after the handoff had already been written. The Stop ask's own last
line says "nothing worth keeping is a real answer", so the door was contradicting the
invitation, and a model that reads its own result learns from that either to stop sending
handoffs or to invent a memory.

Three cases now, and only the first is new:

- a handoff that LANDED (written, revised or cleared) with no memories → success,
  `reason: "handoff-only"`, `deposited: 0`, no `isError`;
- a handoff that was sent and REFUSED (`no-scope`, `too-large`, `not-text`,
  `nothing-to-clear`) with no memories → nothing landed, so `memories-required` stands and
  the handoff's own outcome rides out on it;
- neither — and a `memories` that is not an array, because a caller who sent the wrong
  TYPE wants to be told → `memories-required`, exactly as before.

The gate is the handoff's OUTCOME (`written === true`) and not its presence, which is the
distinction the first draft of this would have got wrong.

The other half of the finding — "the published schema does not list `handoff`" — was
already false on master: `handoff` has been in `SESSION_END.inputSchema` since E1
(`d6eea0a`), `toolDefinitions()` publishes `spec.inputSchema` unfiltered, and
`test/handoff.test.ts` asserts it. `memories` stays `required` in the schema: a
handoff-only call sends `memories: []`, which that requirement already permits.

## 2026-09-23 — the unrestarted server: the schema gate, the launch record, the notice (roadmap E)

**The hazard.** The host starts this server once per session and keeps it; the hooks are
fresh processes at every event. After an upgrade the hooks run the new build and this
server keeps the one it loaded (LAUNCH-STATUS I36). If the new build bumps a schema, the
first hook to open the store migrates it — and `SCHEMA_AHEAD`, which is decided at OPEN,
never runs here again, because this process opened the store before the migration and
still holds the handle. Nothing had bumped a schema since the floor, so nothing had hit
this yet; the owner's rule (2026-09-23) was to decide it before the first bump.

**THE RELEASE CONSTRAINT — read this before shipping E (#187 review, MAJOR-1).** Everything
below protects the upgrade AFTER the one that installs it. A server started on 0.2.0 has no
gate and writes no launch record, so on the upgrade that brings E it neither refuses nor
records itself. The stamp below makes the hook say so once, but a pre-E server keeps
running its old code until the session reconnects — and if the same release bumps a schema
(the roadmap's C1 plans a cache v5 in that round), that old code meets the migrated store
first. So: **the 0.3.0 upgrade instruction is: quit every Claude Code session before
installing.** (Or `/mcp` → Reconnect each one straight after; quitting is the one that
cannot be half-done.) From the release after that, the gate and the notice cover it.

**The rule, built (`server.ts#schemaGate`).** Every tool call re-reads box 2's
`meta.schemaVersion` and box 3's `cache_meta.schemaVersion` on the handles this process
already holds (`Store.schemaVersions()`, two primary-key reads, statements prepared once).
Either one AHEAD of the code this process loaded refuses EVERY tool — `scope` and `status`
included, before the scope gate, the stand-down, or any argument is looked at — with one
sentence, `STALE_SERVER_REFUSAL`, which ends in the same remedy as the hook's notice.
**And at every write.** Three tools can WAIT between that entry check and their writes:
`recall` embeds its question in line (the review's MAJOR-3: with a real embedder the window
was the embed latency, and the stale server wrote its `mcp.recall` row into the migrated
store), and `note` and `session_end` embed at write time — `session_end` once per entry, in
a loop — whenever this server's counterpart has a live embedder (the re-review's N5; today
`openServer` hands it none, so those awaits settle as microtasks, but that is an accident of
wiring, not a rule). So the server installs a WRITE GUARD on its store
(`Store.guardWrites`): before every write the store makes for this server — every
`WRITE_METHODS` site, after the stance check and before the transaction — the same two
stamps are read again (~3 µs a write), and a stale one throws there, stages nothing, and
turns the whole call into the same refusal (`at: "write"` on the ring row). `recall` also
asks straight after its await, so the read and the handle log are skipped too. Entries a
`session_end` wrote BEFORE the migration landed stay: they went into the old schema before
the migration, which carried them. A stamp that cannot be
read at all (a table another build dropped) refuses under `schema-unreadable`; a store
LOCKED past the busy timeout (`db.ts#isLocked`, the hooks' own test) refuses under
`store-busy` with a retry, not a reconnect that would not fix it. Behind, absent or
non-numeric is NOT refused: an older store is the hooks' to migrate, as before. (The
comparison is a local `schemaAhead` in `server.ts`; #190 exports a strict one from the
store, and when it merges this should import that instead — a TODO marks the spot.) No refusal
writes — its event goes to this process's ring and the host's `onEvent`, never to the
store — and `test/schema-gate.test.ts` proves that from a SEPARATE connection: row counts
in every table of both files, the `events` table, `PRAGMA data_version` (which moves when
any other connection commits), every host-state file under the data dir, and the scope
registry `scope` would have written. The same calls on a current store each do their work
(the control), so the census can see a write.

It SEES the other process's migration because neither read runs inside a transaction:
each statement starts a fresh read on the connection and reads what was last committed,
WAL or not.

**Cost, measured** (bun 1.3.10, Apple M3 Pro, a store of 2,000 memories, 20,000 reads):
**mean 3.3 µs, p99 4.7–5.3 µs** per call for both stamps together; **mean 7.7–9.1 µs**
when another connection has just committed (the WAL index is re-read); the first call,
which prepares the two statements, **85–111 µs**, once per process. Two to three orders of
magnitude under the millisecond the ruling allowed. The suite asserts the mean stays
under 1 ms over 5,000 reads — generous on purpose, so a loaded machine cannot make it
flaky.

**The launch record (decision 1, and where it had to bend).** The ruling said the server
writes its version "into the live-session record at launch". It cannot: at launch this
process does not know its session — the host registers it from a static configuration and
passes none (`bin/serve.ts`'s header), and the lazy bind happens at the first Stop ask it
answers. So the server writes its OWN record into the live-session registry instead:
`<dataDir>/sessions/mcp-server@<pid>.json` = `{ pid, hostPid, scope, startedAt, build:
{ version, storeSchema, cacheSchema } }` (`server.ts#recordLaunch`, called once by
`bin/serve.ts`; removed at a clean exit). `version` is `package.json#version` read beside the
code; the two schema numbers are the constants this process loaded. The `@` keeps the file
out of `isSessionId`'s alphabet, so no session id and no model-supplied claim can name it.
Two kinds of server write none: an observer, and — the review's MAJOR-2 — a server whose
directory is set `off` or `paused`, whose own refusal there says "nothing is recorded or
read here" (and whose hooks return before they could ask anyway). That is followed for the
server's whole life, not only at launch (the re-review's N2): each heartbeat re-reads the
setting, takes the record away when the directory goes off and writes it back — the same
record, identity fixed at launch — when it comes on, including for a server that was
launched off.

A HEARTBEAT pins the record to the process rather than to a pid (MINOR-3): an unref'd
timer touches the file every `SERVER_HEARTBEAT_MS` (a minute), and a record is believed
only while its pid runs AND its mtime is inside `SERVER_STALE_MS` (ten minutes)
(`sessions.ts#serverBelieved`). A pid the OS hands to a stranger after a hard kill stops
counting within ten minutes, and `pruneSessions` (SessionStart) removes it then. A server
whose record was pruned while its laptop slept writes it again at its next beat; the beat
never creates a directory.

**The stamp (MAJOR-1's code half).** Every session record a hook on this build CREATES —
at SessionStart, a Stop, the seal, SessionEnd — carries `opened: { build, hookPpid }`
(`recordSession`, when there was no record before). That is what makes "no stamp" mean one
thing only, a record a build before E wrote; the first cut stamped at SessionStart alone,
and a record first created at a Stop (a directory switched on mid-session, a SessionStart
that stood down) read as pre-E and printed a false "was updated" — the re-review's N1,
now a test through the real hook processes. When a session OPENS — SessionStart at
`startup`, `resume`, `clear` or `fork`, never `compact`, which is the same session and the
same server carrying on — the hook refreshes the stamp (`sessions.ts#stampSessionOpened`),
AFTER the wake is written, and the refresh CLEARS `updateNoticeShown` (N3): an open is
often a new host and so a new server, and a session `--resume`d onto a fresh host must be
told about THAT server. `clear` and `fork` are stamped too, beyond the review's
`startup|resume`, because an unstamped `/clear` behind a non-`exec` shell would tell a
session with a CURRENT server it was out of date; the cost is one case — a pre-E server
whose session is cleared before its first prompt after the upgrade — which the old session
id's first prompt has normally already told. An in-process `/resume` keeps its server, so a
stale one there is announced once more — the same accepted cost as `/clear`. A session
record WITHOUT `opened` therefore means "written by a build before E", and the notice reads
that (below). `hookPpid` is also how a person checks the host match (the recipe, step 2).

**The notice (`sessions.ts#decideUpdateNotice`).** The UserPromptSubmit hook runs the
INSTALLED build every turn. In order: (1) the believed servers in this session's scope
whose `hostPid` is the hook's own parent — the same host process, so exactly this session's
server — decide when there are any; (2) otherwise a session with no `opened` stamp is due,
once — its server was started before E and may record nothing about itself; (3) otherwise
every believed server in the scope, and ANY stale one makes it due. Deciding writes
nothing; the mark is the other half (`markUpdateNoticeShown`), and `bin/hook.ts` orders the
two: decide, build the turn's output with the line in it, and only if that output really
carries it, mark the session record `updateNoticeShown: true` — then print, and print the
line only if the mark landed. So it is shown once per session; a mark that will not write
is silence rather than a notice every turn; and a line the output could not carry is never
marked as shown. No session record → nothing (nowhere to mark). It never throws. A
downgrade — the server NEWER than what is installed — says `Counterparts was changed to an
older version. Run /mcp and Reconnect to load it.` instead of "was updated". Fallback (3)
can speak once to a session whose own server is current while a second session in the
same directory runs an old one; the advice is harmless, and it never stays silent about
this session's. `/clear` gives a new session id on the same server process, so a stale
server is announced once per `/clear` — accepted.

**Every mark merges into the record's RAW JSON** (`mergeIntoRecord`, MINOR-1), never
through `parseRecord`'s whitelist: the hooks' `recordSession` rewrites a record whole, which
is right for the newest code, but a write from a process on an older build — the
unrestarted MCP server above all — would erase every field a newer hook had added. That is
this notice's mark, SessionStart's stamp, and #186's `markNothingNew`, which the MCP server
itself writes at `session_end` and which was converted when this branch was rebased onto it.
A mark written this way keeps fields it does not know.

**The registry is not locked, and that is accepted** (the rest of MINOR-1). Every writer of
a session record — the hooks' `recordSession`, these marks, the server's `markNothingNew` —
is a read-modify-write with an atomic rename and no lock. Two that interleave can lose the
one field the slower did not read: an update notice shown a second time, a `nothingNewAt`
missing from one answer, a stamp missing until the session next opens. The events of one
session are sequential and the server's writes follow a Stop, so it takes two processes
within milliseconds of each other; every field in the record has lived with that since the
registry was written. The note is in `sessions.ts#mergeIntoRecord` too.

It runs **every turn, ~0.3 ms** — one `readdir` of `sessions/`, the session record, the
server records, a stat and a signal-0 per server; with a current server it never speaks, so
it is paid all session long — which departs from `pruneSessions`' "one `readdir` per
session, never per turn". Measured: **mean 0.26–0.31 ms, p99 0.4–0.56 ms** per turn
against a 601-entry `sessions/` with two live servers (bun 1.3.10, M3 Pro), inside a
UserPromptSubmit budget of 1,200 ms. `package.json#version` is read once per process by
`sessions.ts#installedVersion`, a second copy of `cli/commands.ts#packageVersion` kept
because an adapter leaf may not import the console.

**Where its decisions can be seen (MINOR-2).** The hook process lives for one event, so its
ring dies with it. On a turn that had something to decide — due, shown, mark-failed,
dropped, failed — `bin/hook.ts` copies the rows to stderr, the host's debug log:
`[counterparts] adapter.update.notice: {"reason":"due","matchedBy":"host","servers":1,"hookPpid":…}`.
A durable row would be a new `AdapterDurableEventName`, a core change this build did not
own. `test/hook-standdown.test.ts` proves the host match through the real process (the
hook's parent is the test process, as the host is in production when it `exec`s its hooks).

**The terminal (`bin/hook.ts`).** The adapter's doors are `ClaudeCodeAdapter#updateNotice`,
`#markUpdateNotice` and `#stampOpened`, beside `userPromptSubmit`; `bin/hook.ts` asks at
`user-prompt-submit` the way it asks `notice()` at `session-start`, and `hostDelivery` prints
the line as a top-level `systemMessage` — the channel the owner's probe of 2026-09-11
measured displaying at both events (`SAYS_SO_HOOKS`); the host's reference lists
`systemMessage` as a field every event accepts ("Warning message shown to the user"). The
turn's recall rides whole in `hookSpecificOutput.additionalContext` (`hookEventName:
"UserPromptSubmit"`); a turn with no recall prints the `systemMessage` alone; a prompt with
no notice prints exactly what it printed before. The size rule is SessionStart's: over
`ENVELOPE_MAX_CHARS` (since 2026-10-10: a field past the host's cap, `bin/hook.ts#fieldsFit`) the recall wins, the plain recall is printed, the notice is dropped
with an `adapter.notice.dropped` row — and, because the mark follows the envelope, it is not
marked, so the next turn tries again. At a prompt the lines are ALL OR NOTHING — joined into
the one `systemMessage`, or all dropped; SessionStart's priority order is SessionStart's
alone — which is what lets the mark follow "the envelope carried it". Today there is one.

**Fail-open by construction, not only by each callee's own `try`** (the re-review's N4).
`bin/hook.ts#deliverTurn` computes the plain output first and returns it whenever anything
about the notice goes wrong — a door that throws, a mark that will not land — and the
SessionStart stamp runs AFTER the output is written (`stampWhenOpened`, swallowed if it
throws). Forced throws in all three doors leave the 474-byte healthy wake and a turn's
recall printing byte for byte (`test/hook-standdown.test.ts`, "the update notice is
fail-open"), and a structural test pins "written, then stamped" in `runHook`. (The host measures each JSON field against its cap
separately, so measuring the whole envelope is stricter than it needs to be — harmless at
the default 2,048-byte per-turn recall.)

**Does a snapshot precede a migration? No — checked, not built.** The migration runs in
`operational.ts#openOperational`, inside `Store`'s constructor, so the first process to OPEN
the store on the new build migrates it — and that is a hook (SessionStart or the first
prompt), not the worker. The automatic snapshot (`adapters/snapshots.ts#runSnapshot`, the
doctor's Snapshots line) runs only in the worker (`claude-code/bin/runner.ts`), in its
`finally`, after `Counterpart.open` has already opened — and so migrated — the store, and at
most once a day. So the newest pre-migration copy is whichever daily snapshot was taken
before the upgrade: yesterday's, or today's if a worker already ran today. `SCHEMA_AHEAD`
stays one-way, and rollback past a bump is that copy.

**Residuals, named rather than fixed.**

- **Microseconds wide, not zero.** The write guard reads the stamps just before a write's
  transaction opens, not inside it; a migration that commits in those microseconds is not
  caught. A migration takes the write lock, so the old write serializes after it and lands
  in the new schema — harmless for the additive migrations `ADDED_COLUMNS` makes, not for a
  destructive one. Host-state FILES a tool writes (the span buffer, the handle log) are not
  store writes and are not guarded; the entry check covers them.
- **A store that is MOVED or REPLACED is invisible to the handle.** `counterparts
  start-fresh` renames the store directory: the old server's handles follow the parked
  inode, the gate passes (the parked stamp never moves), and its writes land in the parked
  store. Its launch record moves into the parked `sessions/` with the directory — and then
  the next heartbeat writes it again at the ORIGINAL path, in the fresh store's `sessions/`
  once that exists, so the fresh store shows a live server of the same build, which is
  true and harmless (the re-review's NIT). A future build that replaced the database file
  would do the same. `start-fresh`'s
  own liveness read (`cli/start-fresh.ts#readLiveness`) skips `mcp-server@*.json`, because
  a server record has no `lastBoundaryAt` — yet a believed server record is the one sign of
  an open session that stays true while it is idle. Filed in INTERFACE-GAPS §10.
- **A server the host kills outright leaves its record.** It stops being believed when its
  pid dies or its heartbeat goes stale (ten minutes), and is pruned at the next
  SessionStart. Inside those ten minutes a reused pid could cost one needless notice per
  session in that directory.
- **`cache.ts#openCache` stamps an AHEAD cache backwards** instead of refusing it (it
  re-runs the DDL on any version that differs). The unrestarted server never reopens, so
  this is not the gate's hole — it is a downgrade's. `cache.ts` belongs to another build;
  filed in INTERFACE-GAPS §10.

### Reconnect — a recipe for the owner, run once (nobody has run `/mcp` → Reconnect yet)

Everything here lives under one throwaway directory, `$T`. It never names
`~/.counterparts`, `~/.counterparts/claude-code.json` or the user-scoped `counterparts`
server, and it writes nothing outside `$T`. Run it after this round's build is what
`counterparts --version` reports (the installed `counterparts-hook` and `counterparts-mcp`
are what it starts) — an install from before this change prints no notice at step 4.

**1. A throwaway store, configuration, project, hooks and server.**

```sh
export COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1
T="$(mktemp -d /tmp/cp-reconnect.XXXXXX)"
mkdir -p "$T/project/.claude" "$T/cp/store" "$T/claude-home"
printf '{ "dataDir": "%s", "owner": true }\n' "$T/cp/store" > "$T/cp/claude-code.json"
HOOK="$(command -v counterparts-hook)"; MCP="$(command -v counterparts-mcp)"
cat > "$T/project/.claude/settings.json" <<JSON
{ "hooks": {
  "SessionStart":     [{ "hooks": [{ "type": "command", "command": "\"$HOOK\" --config \"$T/cp/claude-code.json\"" }] }],
  "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "\"$HOOK\" --config \"$T/cp/claude-code.json\"" }] }],
  "Stop":             [{ "hooks": [{ "type": "command", "command": "\"$HOOK\" --config \"$T/cp/claude-code.json\"" }] }]
} }
JSON
cat > "$T/mcp.json" <<JSON
{ "mcpServers": { "counterparts-trial": {
  "type": "stdio", "command": "$MCP",
  "args": ["--dir", "$T/cp/store", "--config", "$T/cp/claude-code.json"],
  "env": { "COUNTERPARTS_REQUIRE_EXPLICIT_DIR": "1" }
} } }
JSON
```

**2. Start a session that reads none of your own configuration.** `CLAUDE_CONFIG_DIR`
moves the host's user-level files (so your user hooks and your user-scoped `counterparts`
server are not read); `--strict-mcp-config` loads only the trial server. Both are what the
host's docs say; neither has been tried here. If the relocated config dir asks you to log
in, that is expected. There is no second route: every other way of starting a session in
`$T/project` runs your own user-level hooks against your live store. If logging in there
is not acceptable, stop here and say so.

```sh
cd "$T/project" && CLAUDE_CONFIG_DIR="$T/claude-home" claude --strict-mcp-config --mcp-config "$T/mcp.json"
```

Accept the trust prompt. SessionStart may ask the first-launch scope question for this
directory; answer it or ignore it. Send `hello`, then in another terminal (same `$T`):

```sh
ls "$T/cp/store/sessions/"                      # <session-id>.json and mcp-server@<pid>.json
cat "$T/cp/store/sessions/"mcp-server@*.json    # pid, hostPid, scope, build {version, storeSchema, cacheSchema}
for f in "$T/cp/store/sessions/"mcp-server@*.json; do p="${f##*@}"; ps -o pid,ppid,command -p "${p%.json}"; done
grep -o '"opened":{[^}]*}[^}]*}' "$T/cp/store/sessions/"[!m]*.json   # the session's stamp: build, hookPpid
```

There should be exactly ONE `mcp-server@…` file; two means an earlier server's record was
left behind (look at which pid `ps` still finds). `build.version` should equal `counterparts
--version`, and `hostPid` should be the `claude` process. **Write down whether the session's
`opened.hookPpid` equals the server's `hostPid`:** equal means this host `exec`s its hooks
and the notice matches this session's own server exactly; different means it matches by
directory (still correct for one session; it can speak once for a sibling's server).

*If `/mcp` (step 5) offers no Reconnect for a server loaded with `--mcp-config`* — the
host's docs do not say it does — register the trial server at PROJECT scope instead and
start without the two flags: from inside `$T/project`, `CLAUDE_CONFIG_DIR="$T/claude-home"
claude mcp add -s project counterparts-trial -e COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1 --
"$MCP" --dir "$T/cp/store" --config "$T/cp/claude-code.json"` (it writes
`$T/project/.mcp.json`, which dies with `$T`), then `CLAUDE_CONFIG_DIR="$T/claude-home"
claude` and approve the project server when asked.

**3. Pretend the install moved on.** The server wrote its record at launch and only
touches its mtime after that (the heartbeat); the hook compares it with the installed
build every turn. Make the record say an older version:

```sh
F="$(ls "$T/cp/store/sessions/"mcp-server@*.json)"; OLD_PID="${F##*@}"; OLD_PID="${OLD_PID%.json}"
sed -i '' 's/"version":"[^"]*"/"version":"0.0.0"/' "$F"
```

**4. The notice.** Send any prompt. Expected: ONE line in the terminal, the host's prefix
and then `Counterparts was updated. Run /mcp and Reconnect to load it.` (This rests on the
owner's own probe of 2026-09-11, which is why `bin/hook.ts#SAYS_SO_HOOKS` names that
event; the host's reference lists `systemMessage` for every event. If nothing shows, that
is the finding to write down.) Send two more prompts: nothing more. The session record now
carries `"updateNoticeShown":true` (`cat "$T/cp/store/sessions/"<session-id>.json`).

**5. Reconnect.** `/mcp` → `counterparts-trial` → Reconnect. Then:

```sh
ls "$T/cp/store/sessions/"            # a NEW mcp-server@<pid>.json; the old one gone (a clean exit removes it)
ps -p "$OLD_PID" || echo "old server gone"
cat "$T/cp/store/sessions/"mcp-server@*.json   # version back to the installed one
```

and ask the session to call the trial server's `status` tool: it should answer. Worth
writing down: whether the old pid was gone, and whether its record was removed (a clean
exit) or left behind (the host killed it; it stops being believed within ten minutes and
SessionStart prunes it).

**6. Optional — the gate itself, live.** Pretend a newer build migrated the store:

```sh
DB="$T/cp/store/counterparts.sqlite"
V="$(sqlite3 "$DB" "SELECT value FROM meta WHERE key = 'schemaVersion'")"
sqlite3 "$DB" "UPDATE meta SET value = '99' WHERE key = 'schemaVersion'"
```

Ask the session to call `status`: it should refuse with `Counterparts was updated and this
server is still running the old version, so this tool did nothing. Run /mcp and Reconnect
to load it.` The hooks now refuse to open the store too (`SCHEMA_AHEAD` at open, the red
"memory is OFF" line), because nothing newer actually exists — put the stamp back before
anything else: `sqlite3 "$DB" "UPDATE meta SET value = '$V' WHERE key = 'schemaVersion'"`.

**7. Clean up.** Quit the session; `rm -rf "$T"`. Nothing outside it was written.

## The write-up door (C2, 2026-09-23)

- **A field, not a tool.** `session_end` with `writeUp` is diverted to `write-up.ts` after
  the bind and before the handoff and the nothing-new mark are looked at. A sibling tool
  would have been a new approval for anyone who allowlisted the server's tools one by one,
  and `TOOL_NAMES` is pinned exactly. The per-entry deposit loop was EXTRACTED
  (`depositEntries`) rather than copied, so a write-up's entries cannot take a different
  road from an answer's.
- **The fetch leaves `memories` out, so the published schema no longer requires it**
  (PR #192 review, m2). The server still refuses a call that lands neither memories nor a
  handoff (`memories-required`), and on the write-up path `memories: []` with no fetch on
  record is read AS the fetch — so a host or model that sends the required-looking field
  anyway still gets the words. **Unmeasured on the real host:** no live session has yet
  shown whether Claude Code's model leaves `memories` out, sends `[]`, or both; either
  works, and the first real write-up is the measurement.
- **Whose words a write-up's memories cover is core's to say** (`SessionEndDepositContext.cover`,
  MAJOR 4). The door passes `false` on an earlier part — nothing covered, or parts not yet
  served would read as kept — and the ENDED session on the last part in a project, so the
  memories claim its words there under their own proposal ids and never the writer's own.
  `finish` then claims whatever is left of the ended session's words here (all of them
  after an empty last answer) under `writeup:<writer>`.
- **The words ride in the JSON result** (`text`, beside `part`, `of` and `next`), not under
  the hook's 10,000-character cap — the reason the SessionStart block became a pointer.
- **An unrestarted pre-C2 server ignores `writeUp`.** Its `session_end` drops the unknown
  field; a fetch reads as `memories-required`, and an answer deposits the memories as the
  WRITING session's ordinary answer without marking the ended one, which is then pointed
  at again. The build-mismatch notice (roadmap E) is what tells the person to reconnect.
- **The owner's removal of a write-up's memory** follows its coverage like any other: a
  memory from the LAST part in a project covers the ended session's words there, so
  removal's echo walk finds them; a memory from an earlier part covers nothing, and those
  words age out with the ended session's own seven days.
- **Duplicates count as landed**, and an empty batch is a real answer (owner, 2026-09-23):
  a batch whose every entry is `duplicate-content` says what the store already holds, and
  `[]` says nothing in the part was worth keeping. Only a non-empty batch the gate refused
  entirely (`nothing-landed`), or one with an entry whose mint threw (`part-not-landed`,
  2026-11-01), leaves the part open.
- **A write-up's PROPOSALS are the WRITING session's, and B3 reads them that way** (the
  MEMORY is the ended session's since 2026-10-01: origin, lived date, `secondHand`). They
  are accepted `session-end` proposals under the live session's id, so if that session
  had already been asked at a Stop, `owes.ts` counts them as its answer to that ask. The
  pointer arrives at SessionStart, before any Stop ask, so the ordinary order is the
  harmless one; the other order is named, not guarded.

## Keyless (2026-09-24)

`bin/serve.ts` no longer loads a credentials file or warns about its mode: the only
embedder is the local table, so `questionEmbedder` reads the configuration and opens the
table (or nothing, when the configuration switches it off). The notes above about "whose
keys" a configuration answers are history — it now answers "whose embedder knob".

## 2026-09-25 — every row a tool writes names its model (schema v7)

`sessionModel()` reads the bound session's registry record — the relay `chapter` has used
since #217 — and `note`, each `session_end` entry (the write-up door's included),
`chapter` and `self_page` pass it down to the row's `model` column. Unbound (a `note`
before any tool named a session) it is undefined and the row records NULL. The schema gate
is unchanged and was checked against the 0.3.1 build on a store this build migrated: the
old server refuses every tool `schema-ahead` ("Run /mcp and Reconnect"). `status`'s
removal dates are the person's day (`localDate(at, store.zone())`), no longer UTC.

## 2026-09-25 — feelings on `note` and `session_end` (schema v7)

`feelings: [{ whose, core, emotion, strength, carried_by?, beneath? }]` on a `note` or a
`session_end` entry (`beneath` is another item's index). `readFeelings` reads and runs
the store's pure `checkFeelings` BEFORE the deposit, so a bad list refuses its note or
its one entry (`feelings-malformed`, naming the item and reason; siblings still run) and
no memory lands with its feelings dropped. After a mint, `recordFeelings` writes them
with the session's model and answers `feelings: { stored, other? }`; each `other` item
carries the nearest wheel keys and a one-line note to rewrite with. A throw there costs
the feelings, never the memory, and says so. No salience, decay or recall change.

### Review of #231 (2026-09-25)

- **`note` before a bind records NULL for `model`, and that is accepted (N3).** On the
  live host the server is launched with no `--session`, so `sessionModel()` has nothing
  to read until a `chapter` or `session_end` binds it. Other effects of the bind:
  - After `/model`, the first write is credited to the previous model; the record is
    refreshed at the next boundary.
  - A write is never credited to another session's model, because the bind is frozen for
    the life of the process.
- **S2 and S3.** `readFeelings` now works as follows:
  - It checks `whose`, `core`, `emotion`, `carried_by` and `other_word` are strings before
    anything else runs.
  - `checkFeelings` refuses an over-long `emotion` or `other_word` before any
    edit-distance scoring.
  - Any throw in the reader becomes that entry's `feelings-malformed`, so the siblings in
    a `session_end` still land.
  - At the door, `beneath` must be an integer index, so an id can no longer pass the door
    and fail only after the memory has minted.
  - `other_word` is now in the published schema, so the schema and the reader agree.
- **N6.** A note that did not land (a duplicate, a gate) answers
  `feelings: { stored: 0, reason: "memory-not-stored" }`.

## 2026-09-26 — `eventDate` and `remind` on `note` and `session_end` (PR B)

An optional `eventDate` (a day, a month, a year or an `a..b` range, read by
`time.ts#parseCalendarDate`) and `remind: "plain" | "quiet"` on a `note` and on every
`session_end` entry, the write-up door's included. `readReminder` checks both BEFORE
anything is captured or minted: an unreadable date refuses the note, or that one entry,
as `event-date-unreadable` with the four shapes in `detail`; anything but the two words is
`remind-unknown`. The model converts "late October" itself — nothing here, or anywhere,
reads a date out of the text. A deposit that landed answers `reminder: { eventDate,
remind }` (plus a note when the date is a bare year, which never comes back on its own);
`remind` sent with no date is dropped and said (`reminder: { ignored: "remind" }`), and
the memory still lands. The `remind` description carries the owner's plain-vs-quiet
guidance: plain for a real deadline or an important date, or when
the person says it matters; quiet otherwise. What happens after the deposit is
`prospective/` NOTES §12.

**Review, same day (owner decision):** an explicit `eventDate` now qualifies a quiet
reminder whatever its salience — choosing a date is itself the importance signal — so the
description no longer says "about 0.6". The salience floor still gates a date a caller
extracted; decay (faded) and archival still keep a memory from arriving.

**Follow-ups, same day (review N7, N8).** `eventDate` also takes `null` (the schema type is
now `["string", "null"]`): on a revision it drops the date. `readReminder` passes `remind`
through only when it was SENT, so `remember/intake` can tell a left-out mode from a stated
one (`DateIntent`). The echo reports what was RECORDED, not what was sent: a revision that
carried a date answers `reminder: { eventDate, remind, from, carriedOver }`, and one that
dropped it `reminder: { cleared: true, from }` (the carry itself is `core/counterpart.ts`,
`prospective/` NOTES §13). A date whose last day is before the person's today —
`time.ts#todayIn` in the store's zone, off this server's injectable clock — is kept and
answered with `note: "That date has already passed — it won't come back as a reminder."`;
that note wins over the bare-year one. A plain past date is indeed never said; a quiet one
could still be cued in the week of grace after it, which the note does not spell out —
its job is to let the model catch a wrong year. The carry runs only for an `updates`
address that resolved as an ID (`Store#resolve` is id-only): a handle or title falls to
content matching, which carries nothing — so the `eventDate` description says "by its id".

**After the adversarial review of #247.** `from` in a carried or cleared reply names the
memory the reminder came FROM, which is not always the id the author sent: when that
memory's reminder had already moved on, the carry follows it (`Counterpart#reminderHolder`,
prospective NOTES §13), so a cancel or a reschedule sent against the first id still lands.
A revision that sends `eventDate: null` and reaches no dated memory now answers
`reminder: { cleared: false, note }` instead of nothing; a fresh note sending `null` (no
`updates`) still answers nothing, since a client that fills every optional field with null
would otherwise get the note on every deposit.

## 2026-09-26 — `dream`, the eighth tool

One tool with phases (`launch`, `begin`, `propose`, `journal`, `decline`) because a
dream is one act in steps, and the audit wants every door enumerated. Every phase binds
the session (`requireBoundSession`): the dreamer is a background agent the session
launched, talking to this same server, and its writes belong to that session. `launch`
writes nothing and returns the prompt `dream/` composes; the in-session model hands it to
the Agent tool unchanged. `begin` returns the bundle as JSON behind the dream's mark;
`journal` returns the hand-back the dreamer must end on. Under observer every phase
stands down. The schema gate's "every tool refuses" fixture calls `launch`.


## 2026-09-27 — `reflect`, the ninth tool; `about` on the two doors

`reflect` has phases `launch`, `begin`, `finish`, `told`, each binding the session as
`dream` does; under observer every phase stands down, and `launch` writes nothing (the
schema gate's fixture calls it). `begin` returns the bundle behind the mark and plain
instructions (`how`); `finish` returns the hand-back the reflecting mind must end on, plus
what landed and what was refused, each by name. `dream`'s `journal` now answers with
`next` (reflect, or fall back to the hand-back) and `launch`'s `how` asks for the share to
be told in the session's own words, then `told`.

`note` and `session_end` entries take `about` (`me`, `us`, `owner`, `work`, `world`),
set after the memory lands (`about_by = writer`), the way feelings are. An unknown value
refuses that entry (`about-malformed`); a core mark on a `skill` memory is not stored and
the answer says why; a memory that did not land takes its mark with it and says so.

- **2026-09-27, owner ruling D3 on #256:** the entry point passes the host config's
  `pageWriter.mode` to `openServer` (beside `snapshotsDir` and `timeZone`), and on to
  `Counterpart.open({ pageWriterMode })`. `off` stops the reflection's page write; the
  reflection still keeps its entry and offers its share.

## 2026-09-27 — `traits` on `note`, `session_end` entries and `reflect finish`

Trait nudges (folded into v9, `store/traits.ts`; working defaults, held lightly):
`traits: [{ axis, toward, strength, carried_by? }]`, read and checked BEFORE the memory
mints, like feelings — an unknown axis, a pole of another axis, a strength outside 0..1
refuse that entry as `traits-malformed`, with what is allowed (and, for a pole given on
the wrong axis, which axis it belongs to). After the memory lands the nudges are written
through `Counterpart#addTraits` (secrets scrubbed from `carried_by`) and answered as
`traits: { stored }`; a memory that did not land says its nudges did not either. The
write-up door (`session_end` with `writeUp`) rides the same road, since it goes through
`depositEntries`. `reflect finish` passes `traits: [{ id, … }]` to the reflection and
answers what landed and what was refused, by name.

The tool text (`TRAITS_TEXT`, shared by the three doors) names all seven axes with both
poles, says "only when this memory really shows how you acted; most carry none" and
"Don't make up depth", and says the nudges are shown on the dashboard only. The axis and
pole enums in `tools.ts` are literal (the tools file imports nothing from the core); a
test holds them equal to `TRAIT_AXES`.

## 2026-09-28 — recall by id reads whole, in parts (build B, held lightly)

By id, a body stopped at 4,000 characters with no way to read further, and the `budget` hint
promised "full bodies". Now: `ids` takes up to `RECALL_MAX_IDS` (10, was 3) — an index's
lines name this lookup, and a batch is its normal shape; each body comes a part of
`RECALL_BODY_CHARS` (8,000) at a time (`part: 2, 3, …`; `part` and `parts` on each memory;
the parts join back exactly); ids past `RECALL_ID_RESULT_CHARS` (40,000) wait, named, with the
call that fetches them. The list path is unchanged. The `mcp.recall` row counts expansions an
index offered only in part (`fromIndex`), per mechanism — `core/fit/`.

After the adversarial review of #278 (2026-09-28): the by-id room is measured on the SERIALISED
memories (pretty JSON, a non-ASCII character counted as three, both the text and the
`structuredContent` copy counted — a host may count both), `RECALL_ID_RESULT_CHARS` 56,000 in
those units; the old content cap came to ~73k on the wire. Lookups are counted from the ids the
result DELIVERED, once per index; an id is fetched whole only when its last part went out.


## 2026-09-29 — the bundle rides in structuredContent again

The first real headless run (PR #282) reported that "the dream and reflection bundles came back
to me as counts only". Cause: since acd5c9a (review of build B, after 0.3.6) the long `bundle`
rode only in the text content, with `bundleChars` in its place in `structuredContent` — and
Claude Code 2.1.284, when a result carries `structuredContent`, hands the model that
(serialized) and drops the text items (read in the host build's own result conversion). Every
dream and reflection on master was blind; 0.3.6 was not, which is why the in-session run on the
live store saw everything. The whole payload is now in both, and the fitting test measures the
structured copy against the ceiling too. `test/dreaming-headless.test.ts` opens a server from the
headless child's own `--mcp-config` env and checks the bodies reach `structuredContent`.

## 2026-09-29 — contradictions at the doors (held lightly)

- **`how` beside `updates`** on `note` and each `session_end` entry: `changed` (the
  default), `corrected`, `open`. Intake validates it (`HOW_UNKNOWN`) and drops one sent
  without `updates`. The result's `settled` says what happened — the pair, the kind, the
  cut (strength before and after) or the archive, flags it closed — or, when the writer
  sent a `how` at a belief, a core memory, a current-state fact, an entity or a protected
  memory, that it was not applied and which path ran.
- **Neighbours at write time**: a stored memory comes back with up to three of its
  nearest live memories (`neighbours`: id, title, excerpt) and one `neighboursHint` line
  (once per `session_end` call). In the PAYLOAD, so in `structuredContent`, which is what
  Claude Code hands the model (f387f55). Nothing when nothing clears the bar.
  Since 2027-01-02 each says first what it, or a newer version of it, asks of who may be told (`condition`,
  `said-line.ts#conditionOf`, recall's lists' words for it): the excerpt could stop before that. A mark, nothing is hidden.
- **Settling a pair that exists: `note` with `settle`** (`pair` or `holds` + `over`,
  `how`, `why`), with or without `text`, rather than a new tool — every tool costs
  context, and `note` is already the deliberate door. `text` is no longer `required` in
  the published schema; the server still refuses `text-required` when neither is sent.
  When both are sent, `isError` follows the note. The reflection settles through its own
  phase (`reflect` phase `settle`) so the trail can name it.
- **Descriptions**: the `how` field says what each kind means and asks for the journey
  in the writer's own words. `session_end`'s two settle privileges sit at the end of its
  list, because the host serves the first 2,048 characters and the salience claims must
  stay inside them (`test/stop-ask-quiet.test.ts`).

### After the review of #284

- **Neighbours**: a `session_end` entry never lists a sibling written by the same call,
  and one call lists at most `NEIGHBOURS_PER_CALL` (12) across its entries (M1).
- **`note` with `text` and `settle`** is an error only when nothing landed (M2).
- **`already-settled`** tells a session to raise it with the owner, whose `counterparts
  settle --undo` it is; the owner is told to undo first (M3). Since the review of #432
  (2026-10-11) a session's or the owner's settle of a standing `changed` pair the OTHER
  way round reorders it instead (the old settle undone, its trail kept), and the refusal
  says which way the pair stands. A session never reorders a pair the OWNER settled: it
  is refused and told how he can change it (the coordinator, 2026-10-11).
- **A `how` sent at a core memory** reports that pressure runs and that the pair is
  recorded unsettled meanwhile (M9). The published `note` schema has `required: []`;
  watch whether empty notes rise (M10).

## Claude Desktop's chat (2026-09-30, host groundwork PR B)

What the build learned and decided; the rules themselves are CONTRACT §5 G13–G16.

- **The client's name is the signal.** Desktop sends `clientInfo.name` `claude-ai` (chat)
  and `local-agent-mode-<entry>` (Cowork) at `initialize` (measured, design §10), and the
  same config entry is ALSO loaded by Desktop's Code tab, where the client is Claude Code.
  So `install --host claude-desktop` passes nothing that says "desktop": a flag would be
  false in the Code tab. The client's name decides, at `initialize`, and everything else
  stays exactly as a Claude Code client has always seen it (`test/desktop-chat.test.ts`
  pins the handshake, the nine tools and the `prompts/*` method-not-found). A belt under
  it: the Code tab's client name was never measured, so a process started by Claude Code
  (its environment carries `CLAUDE_PROJECT_DIR`, `CLAUDECODE` or `CLAUDE_CODE_ENTRYPOINT`)
  stays Claude Code's even if its client said `claude-ai`, and logs `mcp.host.kept`. If
  Cowork's server turns out to carry one of those, Cowork falls back to today's behaviour.
- **The place is a name.** `claude-desktop:` (`hosts.ts#DESKTOP_SCOPE`) is one pseudo-scope
  for every Desktop chat and Cowork (owner, 2026-09-30). It is never resolved against a
  working directory (`isPseudoScope` in `canonicalScope` and `canonicalScopePath`), and
  `scopes.json` accepts it as a key, so the `scope` tool can set Desktop on, observer or off.
  A launch that declared `--scope` keeps it.
- **Binding is per call.** The lazy bind froze one session for the life of the process;
  Desktop's one process serves every chat, so a Desktop call binds afresh each time — the
  id it names, else the most recent live Desktop session, and the result says so. Every
  bound call refreshes the record (`sessions.ts#touchDesktopSession`): with no hooks, a
  tool call is the only sign of life.
- **The write-up ask** rides on a tool result: `DESKTOP_ASK_CALLS` (3) calls AND
  `DESKTOP_ASK_AFTER_MS` (20 min) since the later of the wake, the last `session_end` /
  `chapter`, and the last ask (`config.ts#TUNABLES`). Never on a `session_end` or `chapter`
  result. `session_end` could always be called more than once; in Desktop it is how a long
  chat keeps being written up, and the e2e test calls it twice.
- **What `wake` includes, and what it leaves.** In: the wake, the clock, today's plain
  reminders (claimed — a tool result is certain delivery), the worker spawn (the runner's
  path is `spawn.ts#WORKER_RUNNER_PATH` now, equal to the hook's), the day's dream line when
  it is an ASK, the update line (the loaded build against `package.json` on disk now) and
  doctor's red-only notice (a closure from `bin/serve.ts`, since this library may not import
  `claude-code/`), and the write-up pointer measured against `TOOL_RESULT_CHARS`. Out: the
  first-launch question, primacy, and the headless nightly run. Under the owner's `auto`
  a headless offer is left UNCLAIMED and unsaid, for Claude Code's first prompt — a
  Desktop-only person on `auto` therefore gets no dream line in Desktop (a known limit).
  Core's ask says "shown … in the terminal" and "a background agent (the Agent tool)";
  Desktop has neither, so the wake adds one line (`DESKTOP_DREAM_NOTE`) rather than
  rewriting core's words.
- **`status`'s `owner: false`** confused both Desktop chats in the experiment; it now
  carries one phrase saying what it means (`ownerMeans`). Kept to one key in the census,
  because another session's branch edits the status body.
- **Not built:** the SKILL.md (brief item 9, deferred), Cowork's `roots` as a real
  per-folder scope, pruning `scopes.json`.

### After the review of #294

- **The ask only for a chat's OWN calls.** Desktop's `note`, `recall`, `status` and `scope`
  had no `session` in their schemas, so a chat could not name its session there, fell back
  to the most recent one — possibly another chat's — and after three calls and twenty
  minutes carried THAT chat's write-up ask. Now every Desktop schema takes an optional
  `session`, only named calls count toward and carry the ask, and a fallback-bound call
  moves nothing on the record it borrowed (which also stops "most recent" flapping between
  chats). A model that never passes its id is never asked, and its session goes quiet
  after `SESSION_TTL_MS`; tools that need a session then say to call `wake`.
- **Observer, per call.** A registry `observer` used to be fixed at launch from the
  process's working directory, which for Desktop is wherever the app started it — so the
  `scope` tool's `observer` never took effect, and an `observer` on that directory muted
  Desktop. The store now gets the registry's `observer` only when Claude Code started the
  process; otherwise the server holds it (`launchObserver`) for non-Desktop clients, and a
  Desktop client reads `claude-desktop:`'s entry per call. A cost, named: with no Claude
  Code markers and an `observer` launch directory, the process log stays off even if the
  client turns out to be Desktop.
- **Wording.** `ownerMeans` stays for Claude Code too (one of two deliberate Claude Code
  changes, with the scratch-workspace skip). The scope-off/paused refusal is per host.
  `install --host claude-desktop` names the store a replaced entry pointed at, and says to
  quit Desktop first (it rewrites its own config file while it runs).

## 2026-09-30 — the census counts replaced apart from exited (U13)

`status`'s `symmetry` gains `replaced` per kind, and `exited` narrows to what left for
good: let go (pruned, faded), removed, or archived under a reason nobody mapped. A
revision, a merge (sleep's or a dream's), a handoff cleared and a journal copy rebuilt when
its chapter grew (`episode-regrown`) are `replaced` — a live row carries them. On the live
store 72 of 74 self-kind "exits" were rebuilt copies. The table is `core/leaving.ts`, the
same one the dashboard's archive words take their groups from; the server asks it through
`counterpart.leftAs` so this change adds no import to `server.ts`. `exited` CHANGED MEANING
without a version marker (nothing in the code reads it): a daily or a note comparing it
across days sees a step on the day this is installed. The CHANGELOG says so.

The `recall` tool's description now says that in a question about feeling "I" is the
counterpart and "you" the owner (review of #293, B1).

## 2026-10-01 — Desktop's Code tab reaches Desktop's server (lane 5)

Measured live, read-only: a Code-tab session (entrypoint `claude-desktop`) was woken by
its own SessionStart hook, and its own MCP server (child of the tab's `claude` CLI, with
Claude Code's env markers) stayed in Claude Code mode — guarantee 18 held. But the
`mcp__counterparts__*` tools the model saw were Claude Desktop's server's (`wake` in the
list, `recall` taking `session`): same name, Desktop's shadows the session's own. An
unnamed `status` from the tab was filed under the most recent Desktop chat. Guarantee
18's picture of the Code tab — a Claude Code client that "gets the handshake, tools and
refusals it always got" — was half right: its own server is Claude Code's, but the tools
its model calls are Desktop's.

So the Desktop server serves a Code-tab call AS the Claude Code session it names
(guarantee 21). What the build learned:

- **Per call, not sticky, and not by mutating `scope`.** `scope` became an accessor over
  `placeScope` (the server's place) and `callAs` (the call's), and `session` reads
  `callAs` first. The heartbeat is an unref'd timer and a call awaits (embedders), so a
  tick can land mid-call; `beat()` reads `placeScope` explicitly. Both are pinned by a
  test that fails when either is reverted (`test/codetab-session.test.ts`).
- **The binding decision comes before the place is read**, so the project's own
  `off`/`paused`/`observer` govern the call, and `desktopCall` is false for it — no bind
  note, no pacer, no `mcp.desktop.call`, no ask. `mcp.session.served` marks it.
- **Two host lookups.** A result's words about the PLACE (scope on/off/paused) are Claude
  Code's for a served call (`placeHost`); the reconnect sentence stays Desktop's, because
  the process holding an old build is Desktop's.
- **Refusals stopped telling a Code-tab model to `wake`**: `session-required`,
  `session-unknown` and the bind note now carry the Claude Code clause, and an ENDED
  hook-registered id answers `session-not-live`, not `session-unknown`.
- **The Stop ask was left alone**: it already says `session: <id>` on the two tools it
  names, which take `session` on every host. The wake line (`hooks.ts#codeTabSessionLine`)
  carries the instruction for the rest.
- **Left as is, named:** a Code-tab model that calls `wake` anyway mints a Desktop
  session (the server cannot tell; the description is the mitigation). A served call
  reads `scopes.json` from the Desktop server's config dir — the same file as the hooks'
  when both were installed from one configuration.

### After the review of #309

- **Observer leaked through the `scope` door.** Desktop exempts `claude-desktop:`'s own
  `observer` there so the tool can set it back; a served call inherited the exemption
  and could lift an observer PROJECT from inside. A served call now stands where Claude
  Code's server stands (`this.observer`).
- **The Code tab only** (coordinator's decision): `claudeCodeSessionNamed` requires the
  record's `entrypoint` to be `claude-desktop`; a terminal session is refused
  `session-not-code-tab`.
- **A stale id was filed silently.** Only a Stop refreshed liveness (TTL 4 h), so a Code
  tab idle past it had its first turn's `note` land unbound under `claude-desktop:` as
  `stored: true`. Root fix: the prompt hook refreshes an EXISTING record before the model
  calls anything (never creates one — a missing record is the off→on flip, and a
  claude-code test pins that). And any named id that did not bind now says why on the
  result (`sessionRefused`, `sessionNote`).
- `DESKTOP_INSTRUCTIONS` and the unnamed-handoff refusal now carry the Code-tab clause.


## 2026-10-01 — the morning catch-up (wake build 3)

- **The granted path, smoothed.** "Ended" is the ledger's (#289): a crash with no
  `endedAt` that captured nothing since the date changed is served; one still at work
  today is `live-session` with a detail. No registry record is needed for the subject.
  `owedWriteUps`' full-first rotation is not asked on a grant — the launcher chose — so a
  small debt is not refused while a larger one waits elsewhere, and every refusal says
  why. The runner goes on to the next part once one comes back, to the claim's `upTo`.
- **Claim-first** is a field on the progress map (`claim: { by, at, upTo? }`), taken in
  the same `BEGIN IMMEDIATE` transaction that re-reads the map (`Store#updateMeta`, review
  of #308): the second of two fetchers at the same instant is told `claimed`, and the
  launcher passes over a subject claimed between its plan and its grant (`busy`). The
  SessionStart pointer saves the same way, keeping a claim it did not read and deferring
  (`claimed`) when the subject is held. A claim
  nobody lets go runs out after `WRITE_UP_CLAIM_MS` (2 h); a killed night's runner record
  is ended by the next run (`endStaleRunners`), and the door refuses its grant
  (`grant-expired`) either way.
- **The memory is the ended session's.** `mint.ts` takes `writeUp: { session, happenedOn }`
  from the door through `SessionEndDepositContext.writeUp`: `origin_session` is the ended
  session, `happened_on` the date of the part's latest piece, `meta.secondHand` and
  `meta.writtenUpBy` say who wrote it. The proposal record keeps the writer's id, which is
  how the ledger still classifies the claim as `next-session`.
- **Replies ride along** (`[its reply]`, each cut at `WRITE_UP_REPLY_BYTES`, 1.5 KB; a reply
  to a turn already written up is left out with it). Both the pointer's part count and the
  door's parts read the one `writeUpEntries`, so they agree; a part count recorded before
  this build may grow by the replies' bytes, which the door already tolerates.

## 2026-10-01 — `chapter` takes an `about` mark (lane 8)

#311 found a chapter's copy crosses directories only when marked me, us or owner, and
nothing a session could send set that mark: the copy was minted unmarked and only a
reflection or the v9 upgrade marked one. The chapter tool now takes `about`; the
description asks for it and says a session that was only building is `work`. The mark
goes on the episode's meta and on the live copy at once (a closed regrow window would
otherwise never carry it), and a regrown copy takes its predecessor's mark, so a
reflection's later mark is kept too. A later chapter's mark replaces an earlier one.

## 2026-10-01 — the `unresolved` flag reaches the write tools (lane 8)

The threads lane read `meta.unresolved` and no tool could set it, so it never fired. `note` and
each `session_end` entry take `unresolved` (a boolean, passed as sent). Beside a declared
`updates`, SAYING it (true or false) clears the old row's flag (`counterpart-deposit.ts#closeThread`):
false is an answer, true carries the thread to the newer row, so one thread lives on one row,
the reminder's rule. Left out, a revision does not close anything. The result says
`thread: { closed: <id> }`. `how: changed` already took a settled row out of every lane.
Review of #313: closing passes the revision step's checks first — a protected row refuses
(`protected-refuses-revision`), an archived one (`target-archived`), and a session not the
owner's closes nothing confidential (`confidential`) or written in another directory
(`other-directory`). The result says `thread: { closed: null, reason }`. (2026-10-02: such a
refusal no longer settles the thread over either, and a Claude Code session is the owner's —
see that day's note.)

## 2026-10-02 — every result under one ceiling, and the net behind it

Claude Code saves a tool result past 50,000 characters (or 25,000 tokens) to a file and hands
the model a 2 KB preview; the headless nightly run cannot open the file. On 10-01 and 10-02 the
dream's begin and part 2 and the reflection's begin went that way, and the run went on thin.
The caps now derive from `fit/TOOL_RESULT_CEILING` (40,000), and `withinCeiling`, the last step
of `call`, measures every result as the host does (`structuredContent` serialized, by
`wireChars`). Over it, the longest top-level string is cut to fit, a `cut` field says so, and
one durable `mcp.result.oversize` row records the tool, the phase and the sizes. A margin and a
stated cut, never a refusal. Each part a dream's or a reflection's bundle is handed in —
part 1 being the begin — leaves an `mcp.part` row, so doctor's Tool results line can hold the
parts a run was promised against the parts it fetched. `RECALL_ID_RESULT_CHARS` (56,000, counted
over both copies) is ~28,000 per copy: under the ceiling, and left as it was.

After the adversarial review of #315: the net's cut is a FIXED target, searched by halving (the
first version shrank its target each try and kept a fraction of the room for escaped text). The
`mcp.part` row is written after the net, with the size that left and `cut`. Telemetry rows a
READ leaves (a part, `mcp.recall`, the lookup ledger) go through `telemetry`, which puts the write
guard's verdict back as it was: a lock met by the row is the row's loss, never the read's refusal.
Write-up parts are sized by the larger of bytes and escaped wire cost, so none meets the net.

## 2026-10-02 — `note` takes `feelingsNow` (lane B, owner pick 2)

- **Why `note` and not `session_end`.** The moment an old memory feels different is
  mid-session, when it comes up; `session_end` is one call at the end, long after. And
  `note` already acts on existing memories without writing one (`settle`, 2026-09-29), so
  `text` may be left out the same way — `feelings-now-only` — or sent with it, and both
  happen. Not a new tool.
- **"Shown in this session"** is what this server process handed it (`seenHere`: the
  memories `recall` returned, the neighbours a write showed) and what ambient recall
  surfaced for the session (its gate record), when the session is known. There is no
  per-session record of the wake's memories; one shown only there is refused with the way
  in — read it with recall by id first. Loose by design: the bound is the shown set, not a
  refusal of a feeling.
- The core is `Reflections#feelAgain`, the reflection's own path (`dream/NOTES.md`,
  2026-10-02).

### After the review of #316

- **Only what recall DELIVERED is shown** — the payload's memories, not the ids left
  `waiting` for room. A footnote or a link's pointer in ambient recall is a title, not
  the memory: only `tier: surfaced` rows count.
- **Kept per session** (`seenBySession`, the newest 32): Desktop's one server serves many
  sessions, and a Claude Code process starts a new session on /clear. The key is the
  session the call is served as on Desktop, else the session the host is running now,
  else the bound one.
- **An error only when nothing landed**: a note refused beside a feeling that was
  recorded is not an error — else the model resends and meets `once-a-day`.

## 2026-10-02 — a stale server says so on every result

A server left open across an install keeps the tool list it loaded, so an argument the new
version added (`note`'s `about`, `unresolved`) was dropped without a word until the host
reconnected, and Desktop heard of the update only in `wake`. `withUpdateNotice` now adds an
`updated` field to every result but `wake` (which keeps its own line) while this process's
build differs from the package on disk, or a newer build has stamped the store's wake
(`self.wake.build`). One manifest read and one meta read per call. It is forward-looking: a
server from before this change (0.3.10, 0.3.11) left open says nothing.

## 2026-10-02 — the owner's own sessions are the owner (owner ruling)

Claude Code's memory server started without `COUNTERPARTS_OWNER` — no install sets it — so it
was a guest while its hooks and worker, reading the configuration's `owner: true`, were the
owner. Closing an `unresolved` thread from another directory was refused `other-directory`,
and the same deposit's settle took the thread off "Still open" anyway. The owner's decision:
his own sessions count as owner. `bin/serve.ts#ownerStance`: with nothing said on the launch
(`LaunchOptions.ownerSaid: "unset"`), the configuration's `owner: true` makes a server Claude
Code started (`claudeCodeEnvMarker`) the owner's, and lets Desktop's server serve a Code-tab
call (`callAs`) as the owner's (`codeTabOwner`, read by the `owner` getter and passed to the
deposit as `DepositContext.owner`). A Desktop chat stays a guest. The order is flag, then
environment, then configuration: `--owner` wins outright; else `COUNTERPARTS_OWNER` when set —
`=0` is the opt-out (`ownerFrom: "off"`), junk is not owner and is not upgraded; else the
configuration. An observer configuration is nobody's. The opt-out is the memory server's: the
hooks and the worker read the configuration's `owner` alone. `status` says `ownerFrom` in words. The headless nightly run pins
`COUNTERPARTS_OWNER=0` on its one server (`night-run.ts#nightMcpConfig`): it keeps the stance
it had until that is decided on its own.

What the owner bit opens on such a server, which a guest did not reach: confidential memories
in `recall` (by question and by id) and in a write's neighbours; closing a confidential thread,
and one opened in another directory; and, through core, a plain reminder's confidential line
and the core list's confidential titles; and feeling again, awake (`note`'s `feelingsNow`), a
confidential memory its recall showed it — the call's own bit reaches `Reflections#feelAgain`,
so a Code-tab call on Desktop's server may too. The Desktop `wake`'s chapters and "Last here"
stay a guest's (Desktop chat).

What it does NOT open (review of #318): a dream's or a reflection's bundle. Those are read as a
guest on every server (`dream/tunables.ts#BUNDLE_OWNER`) — kept as before, a coordinator default
the owner may revisit — because a dream's journal and a nomination's `why` carry no
confidentiality mark and are read later by other bundles and the dashboard. So the in-session
dream (`ask`, the default) and `reflect launch`, whose background agent calls the session's
owner server, build the same bundle the pinned nightly server does. The dream's gate (what
counts as new for the ask) is still the session's own stance. And whatever the stance, the close and the list agree now
(`counterpart.ts`): a close this session may not make leaves the thread unsettled — the
declaration stays a link — so it stays under "Still open", as the refusal says.

## 2026-10-02 — Desktop: wake first, and Always allow

Measured in a Desktop chat: the model never called `wake`, answered "what do you remember about
yesterday" from `recall` alone, and called that slice the full record; called, the wake carried
the store-wide Yesterday line. The likely cause is Desktop's per-tool permission prompt: until
the owner picks Always allow, the model does not call a tool it was not asked for. Text only:
`DESKTOP_INSTRUCTIONS` and `WAKE`'s admission say to wake first in every new chat, before
anything about the person, the past or ongoing work, and a negative example says recall alone
is a slice, never the record; `hosts.ts#DESKTOP_ALWAYS_ALLOW` is said by the install, the help,
QUICKSTART and doctor's Claude Desktop line, which cannot measure it. "The first call carries
the wake" is not built: it waits on the owner's test.

## 2026-10-03 — the writer's three fields (Release A of deliberate recall)

`note` and each `session_end` entry (so write-ups too) take `occurredOn`, `saidBy` and
`status`, read by `server-args.ts#readWriteFacts` before anything mints, and not a refusal: an
unreadable date or an unknown word is dropped and said (`facts.dropped`, with what to send
instead), the memory stored all the same. A date in the future is kept with a note that a
reminder date is `eventDate`. Null is "none" (a revision carries nothing over for it). The
answer's `facts` says what was recorded after `Counterpart#carryFacts`, what was carried
over and from where. The descriptions teach the one thing that matters: resolve "last
week" to a date now, leave it out when unknown, `occurredOn` is when it happened and
`eventDate` a future date — and `EVENT_DATE_PROPERTY` now points back at `occurredOn`.
Recall's behaviour did not change in this release.

## 2026-10-03 — meaning mode (Release B of deliberate recall)

`meaning.ts#meaningRecall(ctx, question, { page })` and `renderMeaning(result)`; B-facts'
dispatch calls them for `mode: "meaning"`. `MeaningContext` is what `recallTool` already holds
after `embedQuestion`: the counterpart, the session, `owner`, the vector and its `semantic`
reason (the function is synchronous, so the embedder is not in it). What the build learned:

- **A bare write is weak, not faded.** `strength` of a memory `put` without salience measures
  0.09 on its first day, so an absolute floor called fresh memories faded. Faded reads the
  share KEPT instead: `decay × fadeOf ≤ 0.2`.
- **Possessives did not link.** The shared whole-word rule keeps an apostrophe inside a word,
  so "Han's birthday" named no card and got no `memory_subjects` row, and a question saying
  "Han's" reached no card either. Fixed in review: `encode/words.ts#nameRegex` reads a
  trailing possessive as the name, for the alias index (links, the backfill, crediting) and
  for meaning mode's reading of a chapter's words.
- **Moments are placed, not resolved.** `chapter-address.ts#chapterTimesOf` reads an
  episode's chapter moments once and `chapterAt` places a memory by `resolveChapter`'s span
  rule; only the chapters shown read their whole span (for feelings).
- **The chapter address opens since Release B's facts half** (#323): `ids` / `handle`
  read `epi_…#N` as that chapter (`deliberate.ts#expandChapter`).

## 2026-10-03 — facts mode, and the recall tool's two modes (Release B of deliberate recall)

- **Its own path, not `build()` re-tiered.** Facts mode (`facts.ts`) reads every live row's
  columns once (`Store#recallRows`), searches each content word with a limit of its own
  document count (so every hit, not a top-K), weights words by rarity
  (`cues.ts#informativeness`), reads subjects off the v12 links, and caps only meaning (100).
  Measured on a synthetic 15,000-row store where every memory shares the common words: about
  1.3 s for a question of common words, 14 ms for a rare one; the in-line embedding comes on
  top. The live store's words are far less uniform.
- **Score = the sum of the ways.** Words are the share of the question's rarity a memory
  holds, shaded by BM25 within each word; meaning is the cosine above the embedder's inline
  floor, scaled to 0..1; a subject is its card's rarity against the question's. So a memory
  matched two ways ranks above one matched one way about as strongly, and recency only breaks
  ties. Weak (below a fifth of the best) is left out and counted.
- **Near-duplicates fold** at the gate's token overlap (0.85), walked in rank order only as
  far as the page needs, so pages stay stable. Templated memories that differ by one word
  ("note 1", "note 2") fold — the header says how many.
- **Faded is shared with meaning mode** (`deliberate.ts#hasFaded`: decay × fade ≤ 0.2,
  agreed with the B-meaning builder). An absolute floor failed: a fresh bare write measures
  about 0.09.
- **Quote credit for deliberate answers** rides a new gate-record kind, `asked`, written by
  the server for the session that asked (`seenKey`), read only by
  `Counterpart#creditReferences` — never by the ambient gate, whose dedup reads `surfaced`.
  The candidates are not `cued`, so the display decides, as for an expansion.
- **Time** (`recall/time-ask.ts`) reuses `recency-ask.ts` for days and clock times and adds
  weeks, months, parts of months, dates, "since", and two anchors the store resolves: an
  event ("around the cut-over", an article required — "questions around pricing" is not
  time) and the last session. An anchor nothing names filters nothing, and says so.
- **The console's `ask`** keeps its short list (top five, two lines each), counted by facts'
  `matched`; `--full` is the facts answer; `--json` the `FactsResult`, whose `memories`,
  `considered` and `id`/`title`/`body`/`kind` the dashboard's search already reads. `--voiced`
  is accepted and unused (feelings are meaning's).
  (2026-10-09: the dashboard read more than that — `tier`, `from` and a date at the front of
  the body — and lost them quietly, its tests fed by hand in the old shape; see the
  dashboard's NOTES of that day. `ask` takes `--mode meaning` now, and there `--voiced`
  decides whose "I" a question about feeling means.)

## 2026-10-09 — meaning's subject is the card the question is about

Meaning mode took the card with the most memories as the arc. On a real store that is
usually the owner's own card, so "what has Ilya been to Mike" answered about Mike, with Ilya
under "also named". The review of #333 found it on the dashboard and fixed that side by
turning the owner's "I" into "you"; the `recall` tool picked the same way. Reproduced on the
demo store through the tool: "what has Ilya Broadbent been to Rosalind Achebe" (6 memories
against the owner's 10) answered about Rosalind, and "how has Ilya Broadbent changed since
Nkechi Abernathy arrived" answered about Nkechi.

- **Grammar first, then the order of the names, then counts** (`meaning.ts#subjectOf`). Each
  name is read in place by the words just before it: asked about ("what has X been", "how
  has X changed", "how did X", "about X", "my arc with X", "between X and Y"), an aside
  ("been to Y", "meant for Y", "since Y", "after Y", "than Y"), or plain. A bare "to" is
  not an aside: "what happened to X after Y left" is X's. A name joined to the one before it
  ("X and Y", "X, Y") shares its place. The best place wins; within it the first named; a
  longer name at the same spot, then more memories, then the name, break a tie.
- **The owner leaves a place he shares.** Every memory in his store is his, so beside
  another card in the same place the other says more ("Rosalind and Ilya" is Ilya's arc).
  When the grammar puts him alone in the subject's place ("what has Rosalind been to Ilya")
  he is the subject, and the person is the one-liner.
- **Ambiguity is said, not hidden.** More than one card left in the best place: the arc
  follows the first, and a note says "it asks about A and B alike: this follows A, named
  first". "Also named" already offers the other's arc by name.
- **The owner's "I", asked about, is his card again.** The pronoun that means the owner by
  `feeling-ask.ts`'s rule ("you" when the counterpart asks, "I"/"me"/"myself" when the
  owner does) counts as his card, read by the identity core's id rather than his name, only
  where it sits in an asked-about place. So the dashboard's "what have I been like" (sent as
  "what have you been like", voiced) finds his card, as it did before #333; "do you remember
  the budget" names nothing and is read by its words; "my" and "your" own a topic and name
  no one. Off for a question about feeling (the pronoun says whose feeling, so "how have you
  felt lately" stays the feelings answer) and for "us".
- **Facts mode is untouched.** `facts.ts` reads `subjectsIn` itself and imports nothing from
  `meaning.ts`. The only code changed is `meaning.ts`; the `recall` description gained one
  sentence in its meaning claim, so a benchmark pinned to facts answers the same.
- **Not done:** an arc of two cards together (the memories naming both). "What has Rosalind
  been to Ilya" is still one card's arc; the overlap would be the better answer, and a
  bigger change.
- **Review of #334: two seams, both regressions against master.** (1) The owner's pronoun
  took the about place's full rank, so "what have I done on Driftwood", "how have I been
  with Nkechi" and "what have you learned from Ilya" answered with his own card where
  master answered with the card named. It now ranks under any card named in a plain or
  about place and over an aside (`mentionRank`): "how have I been since Driftwood" and
  "what have I been to Ilya" stay his; a name joined to the pronoun still takes the about
  place. (2) The alias index matches a name in any case, so a card named with a common
  word — Will, Hope, Bridge — is found in "how will Driftwood go" and "I hope Ilya is ok",
  and "first named wins" made it the arc, with an "alike" note. A name typed in lower case
  where its card writes a capital is now a step under the same place typed as written; a
  question typed all in lower case loses the step on every name, so the grammar still
  decides. The matching itself (and a Will card linking every "will" in the store's
  memories at birth) is the alias index's, untouched here.

## 2026-10-09 — `recurring` beside `eventDate` (the owner's design, held lightly)

- **The field**: `recurring: "daily" | "weekly" | "monthly" | "yearly" | null` on `note`
  and on each `session_end` entry, one sentence on the field (served whole; the tool
  descriptions are cut at 2,048 characters, so the field is where the model reads it).
  The plain/quiet privilege grew one short sentence — "A recurring date counts each time
  it comes round as its own" — rather than a new privilege, so nothing the cut tests pin
  moves.
- **Refused by name, before anything is captured** (`readReminder`), as an unreadable
  date is: an unknown word is `recurring-unknown` (the detail lists the four, and says
  every other week and the like are not kept); a word beside a month, a range or a year
  is `recurring-needs-day`. On `session_end` either refuses its own entry only. With no
  `eventDate` it is dropped and said (`ignored: "recurring"`), unless a revision carries
  a date for it.
- **The answer**: `reminder` carries `recurring`, `every` ("every May 14") and `next`
  (the next occurrence on or after today) — and never the "already passed" note, which
  a birthday anchored in 1990 would otherwise get. A revision's `carriedOver` can name
  `recurring`.
- **Meaning recall** dates a repeating reminder by its next occurrence and says how
  often: `dated 2026-10-12, every October 12`. Facts mode and an expansion show no
  reminder date today, so they have nothing to add it beside.

## 2026-10-09 — facts mode: "last Saturday", and a word in front of a date

The LongMemEval run (counterparts-87, about 2,000 facts searches) found two misreadings in
`recall/time-ask.ts`. "Last Saturday" was no time at all, so nothing was filtered. "Before
7/22" filtered to 07-22 alone: only "since" was read in front of a date, and every other
word was left in the question while the date stood as one exact day. "Two weeks ago" was
right (asked on 2023-02-01: 01-16..01-22, checked on a benchmark store).

- **What changed meaning, exactly.** (1) "last <weekday>" and "this past <weekday>", full
  names only, any case, a possessive allowed ("last Saturday's"): was no window; now the
  most recent such day strictly before today, exact (no stretch). Asked on a Saturday,
  "last Saturday" is a week back. (2) "before" / "prior to" a date: was that one day; now
  `OPEN_START`..the day before. (3) "after" a date: was that one day; now the day
  after..`OPEN_END`. (4) "until", "till", "up to", "up until", "by" a date: was that one
  day; now `OPEN_START`..the date. Each in every date shape the parser reads: ISO day and
  month (`2026-07-22`, `2026-07`), `7/22` and `07-22` (month first, as before), "July 22",
  "22 July", "July 22nd". A "the" between the word and the date is allowed ("after the 4th
  of July"). (5) `7/22/2023` and "July 22, 2023" / "22 July 2023": the written year was
  ignored (the date took `yearFor`'s year, and `/2023` stayed in the question's words);
  now it is the year. (6) "since" + "last <weekday>" runs from that day to today, as
  "since" + a date always did. "Since" + a date is unchanged, its month stretch included.
- **The rule for "last <weekday>"** is the CONTRACT's (§6f). Exact, as "yesterday" and
  "the day before yesterday" are: a named day. A day's stretch would not cover the other
  reading people mean by it (the Saturday a week earlier) anyway. Not "the last Saturday"
  (the last of something: "of June").
- **An open end is a sentinel, not a null.** `OPEN_START = 0001-01-01`, `OPEN_END =
  9999-12-31`, so `DayWindow` keeps its shape and `inWindow`'s string comparisons, the
  chapter-date filter and the only-time pool work unchanged. The header and the dashboard's
  Ask line read them as "through 07-21" and "07-23 onward"; `ask --json` shows the
  sentinels as they are. `stretched` leaves an open end open.
- *Choices:*
  - "After" is open-ended, where "since" stops at today. "Since" means "from then until
    now"; "after" does not, and a plan dated past today ("what is coming after 7/22") is
    inside it.
  - A bound does not stretch, even under a month ("before 2026-07" is through 06-30): the
    person named the cutoff. "Since" keeps the stretch it had.
  - "By" reads as "through" (a deadline). Only right in front of the date: "by the way on
    7/22" is 07-22 alone.
  - "The day after 7/22", "a week after 7/22", "the night before 7/22" read as the bound
    ("after 7/22", "before 7/22"): wider than meant, but they cover the day meant. They
    were 07-22 alone, which missed it.
  - *Review of #338:* a date that names a thing on that day keeps that day under "before"
    and "after". "What did I eat before the 7/22 flight" was through 07-21, and the meal
    was on 07-22 (master's 07-22 alone found it; the bound hid it). "After the July 22
    launch" was 07-23 on, hiding the launch day; 07-22 alone would hide the days after.
    So: a "the" between the word and the date and a word after the date that is not the
    question going on (`PHRASE_STOP`: "after the 4th of July we sailed" is still a cutoff),
    or an 's on the date ("after July 22's standup", "after last Saturday's party"), and
    the window is through the date / from the date on. Only the date leaves the question
    ("what did I eat before the flight"), and the header says "before the 7/22". Wider by
    one day than a cutoff, never narrower than either earlier reading.
- **Not done:** a month NAME under a bound ("before September" is still no time;
  "before September 2023" is still all of September, stretched), "between X and Y" and
  "from X to Y" (still the first date alone), "this Saturday" and "on Saturday" (either can
  be the coming one), "last weekend" (no time), a two-digit year (`7/22/23` is still 7/22
  with `yearFor`'s year, `/23` left in), `2023/07/22`. The learned-date fallback for a row
  with no `occurred_on` is the owner's decision and untouched.

## 2026-10-09 — tool descriptions inside the host's 2,048-character cut

The review of #328 read the 2.1.295 binary: Claude Code keeps each MCP tool description
twice, cut at 2,048 and at 16,384 characters, and sends the long copy only to a tool
loaded through tool search (on by default). A tool loaded up front gets the 2,048 copy
and `… [truncated]`: with `ENABLE_TOOL_SEARCH=false`, behind a custom base URL or proxy,
on a model without tool search, or for an always-loaded tool. Seven of the nine
descriptions run past 2,048 (session_end 7,218, recall 6,176, note 5,091, self_page
4,522, dream 3,785, reflect 2,815, chapter 2,097).

- **What was cut, measured.** Not the "Do NOT" lines: `renderDescription` already puts
  the summary, the When: line and every negative example before the guarantees list, and
  on every tool they end before 2,048 (the longest, dream, at 1,782; wake at 1,229). What
  a host cuts is the tail of the guarantees list.
- **The field descriptions are not cut** (2.1.296: the schema goes through
  `param_descriptions` overrides and two Chrome/computer-use injectors, none of which
  shortens anything). The longest is session_end's `handoff`, 1,005 characters, served
  whole. They already carry most of the how-to-call detail (`updates` is a field, the
  date shapes, `[]` is an answer, `ifVersion`), which is why that detail was put there.
- **The change: order only, no wording.** Each list leads with the claims that say how to
  call the tool, then the ones about what the engine does with it:
  - note: `updates` and `eventDate` are fields, the salience floor, the default floor,
    the three dimensions, a stub is refused. Out of the cut: the same road, credentials
    (a Do NOT already says it), the same content twice, the buffer span.
    `DATE_PRIVILEGES` is split into `EVENT_DATE_FIELD_PRIVILEGE` and
    `REMINDER_PRIVILEGES` for this; session_end renders them in the old order.
  - recall: mode, handle, ids; "a search strengthens nothing" now starts at 1,823 and is cut.
  - session_end: bound session, `updates`, both salience claims (still pinned by
    `test/stop-ask-quiet.test.ts`), and the empty-`memories` answer. The id check, the
    same road and the authorship record moved out. The settle claims stay last.
  - reflect: `settle` moved up to third.
  - chapter (only the observer line is cut), self_page (one claim fits), dream (none fits
    whole in 179 characters; its `begin` prompt states the limits) and status, scope and
    wake (served whole) are unchanged.
- **`test/description-cut.test.ts`** holds the layout (summary, When:, each Do NOT whole
  inside 2,048 and before the list, for both Claude Code's and Desktop's lists), the
  leading claims per tool, and records each description's total and pre-list length in
  one table. A change of length fails it until the table is updated, so the growth shows
  in the diff.
- The CONTRACT promises content (G2: every claim mechanized; G3: an admission test and
  a negative example), not an order, so it is unchanged.

## 2026-10-09 — meaning mode: a name asked about that has no card

0.3.13's release check, on a real store with one card (the owner's): "what has Han been
to Mike?" came back as Mike's arc with nothing about Han, because Han had no card.
`subjectOf` only ever ranked cards, so the one card in the question won from an aside.

- **A name with no card is read in place like a card's.** The asker's capitalised
  mid-sentence words (`feeling-ask.ts#askedNames`) that no card with memories covers,
  two in a row joined ("Han Seo"), not the owner's name, not a month or a weekday
  (`uncardedNames`). In an aside it is passed over ("what has Mike been to Han" is Mike's,
  and says nothing). It takes part in the joined rule, so "how have Han and Oskar been"
  asks about both.
- **Above every card, or level with the owner's alone, the name leads.** The answer is a
  `words` lens on the name as typed (`holdByWords`, "Han" not "han"), and its first line
  is `MeaningResult.noCard`: "No card for Han yet; here is what mentions Han" (nothing
  mentions it: "…, and nothing in memory mentions Han"). The cards it named are
  one-liners under "also named". The question's vector is not used here: it carries the
  other names too, and brought "Mike" back.
- **Level with another card, the card leads** (it has an arc to show) and the first line
  is "No card for Han yet; this follows Oskar".
- **A question about feeling** keeps its own path: with the name leading, no card is
  chosen, and the feeling branch's topic words (which include the name) find the felt
  moments, under its existing note `no card names "Han"`.
- `renderMeaning` prints `noCard` first, and so does the dashboard's `meaningHead`
  (`find-lead`), so the tool, `counterparts ask --mode meaning` and the page agree.
- *Choices:* a lower-case name ("what has han been to mike") is not detected: nothing
  says it is a name. A card that exists but holds nothing the asker may see reads as no
  card ("No card for Han yet"): saying it has one would tell a non-owner something about
  confidential memories.
- **Review of #347, on the demo store** (cards under full names: Marguerite Solberg,
  Teodoro Whitlock, Nkechi Abernathy, Ilya Broadbent; master's answers compared
  question by question). Three ways the rule over-fired, fixed:
  - *A first name of a card's longer name* ("what has Marguerite been like") said "No
    card for Marguerite yet" while Marguerite Solberg has one (`subjectsIn` reads only
    a registered name or alias). Such a word is not a name with no card (`cardWord`,
    only cards with something the asker may see, as above): the question goes as it
    did on master. Leading with that card instead would be better, and is the alias
    index's business, not this rule's.
  - *A question that names no card* went to a `words` lens on the capitalised word
    alone, dropping the rest of the question and its meaning: "how has the Q3 roadmap
    gone" lost the 2 chapters "roadmap" had found and said "nothing in memory mentions
    Q3"; "what did I learn about Postgres indexing" lost "indexing"; "Hey Claude, what
    do you remember about the pilot" answered about Claude. With no card named nothing
    is answered in the name's place, so the rule now needs a card mention (`kept`);
    otherwise master's words-and-meaning answer stands, with its "no card names it"
    note. "What has Han been to me" is one of these now.
  - *Acronyms, digits, Title Case*: "API", "Q3", "OKRs" (a capital second letter or a
    digit) are labels, not names; a question with a capitalised function word
    mid-sentence ("What Has Changed Since Monday", `TITLE_CASE_TELLS`) names nobody,
    as `askedNames` already reads an all-capitals question.
  - *Beside a card asked about or named plainly*, a capitalised thing in an about place
    still led: "what did Teodoro Whitlock say about Postgres" answered "No card for
    Postgres yet, and nothing in memory mentions Postgres" where master gave Teodoro's
    arc, and "how did I feel about Han at Driftwood" left Driftwood's arc for every felt
    moment. No word-level rule tells Postgres from Han, but the card's place does: the
    motivating question had its one card in an aside ("been to Mike"). So the name with
    no card now leads only when EVERY card named sits in an aside ("been to Mike",
    "since Y", "after Y"). Otherwise the card leads as on master, and the first line
    says the name has none ("No card for Postgres yet; this follows Teodoro Whitlock")
    for each such name asked about as high as that card, or higher. This replaces
    "above every card, or level with the owner's alone" and "level with another card"
    above: "how have Mike and Han been" is now Mike's, with "No card for Han yet; this
    follows Mike". With the name leading in a question about feeling, the feeling
    branch's topic is that name alone (`nameTopic`), so its note says `no card names
    "Han"` and not the card it outranked.
  - Sentence-initial words were never read as names (`askedNames` skips them); every
    probe whose first word is capitalised ("What has changed since Monday", "How has
    Driftwood gone", "Tell me about Rosalind", "When did I feel proud", "What happened
    in October") answers exactly as on master.

## 2026-10-09 — facts mode: amounts, fractions, and a day not yet come

Three of #338's reviewer's findings predated it (items 3 and 4 of that review), all in
`recall/time-ask.ts`; this is them.

- **What changed meaning, exactly.** (1) A `M-D` or `M/D` with a unit or counting noun
  right after it is an amount, not a date: "7-8 hours", "3-4pm", "5-10%", "3/4 cup", "1/2
  of the budget", "lost 5-10 lbs" (a decimal tail too: "7-8.5 hours"). A price is one too:
  "$5-10". They were dates ("7-8 hours" July 8, and under "up to" through 07-08; "$5-10"
  May 10). The scan goes on past an
  amount, so "slept 7-8 hours before 9/21" is through 09-20; anything else stops it where
  it stopped before. (2) "Cut it by 1/2", "reduced the dose to 1/3": a fraction after a
  word of quantity is no date. It was through 01-02 (master before #338: 01-02 alone).
  (3) "Since" and "after" a month and day with no year that has not come yet this year
  (a later day of this month, the only case `yearFor` left in the future) now mean last
  year's. "Since 10/25" asked on 10-03 was empty (10-25..10-03); now it is
  2025-10-25..10-03. "After 10/25" was only what is still to come; now it is 2025-10-26
  onward, which holds that too. The event form follows ("after the 10/25 launch" is
  2025-10-25 onward). A Feb 29 not yet come reaches back to the last Feb 29 there was.
- *Choices:*
  - The fraction rule is narrow on purpose: a slash, no year written, the number above
    smaller than the one below and the one below at most 10 (halves to tenths), and a
    word of quantity (cut, reduce, increase, decrease, divide, multiply, grow, shrink,
    raise, lower, halve, trim, slash, boost, scale, drop, fall, rise, in their forms) at
    most three words before the "by" or "to". Anything else stays a date: "finish by
    1/2" is through 01-02, "cut costs by 3/15" is a March deadline. When it guesses
    wrong the other way ("drop it off by 1/2"), nothing is filtered, which hides nothing.
  - The year moves only under "since" and "after". Under "before", "until", "by" and a
    day alone this year's coming day is kept: "before 10/25" asked on 10-03 is through
    this year's 10-24, which holds everything that has happened plus the plans before
    it, where last year's would hide a year; "by 10/25" is a deadline ahead; "on 10/25"
    can be a plan. So the CONTRACT's "before 1/5" asked on 01-03 (through this year's
    01-04) stands.
  - "Today" is the person's own day (the store's zone), as everywhere here: at 04:00 UTC
    on 10-04, "since 10/4" is last year's in Denver (still 10-03) and today on Kiritimati.
  - The event-day rule of #338 ("before the 7/22 flight" keeps 07-22) is unchanged and
    now tested in Denver and on Kiritimati.
- **Not done:** an amount written with words between the number and the unit ("7-8 full
  hours"), a score ("rated it 8/10" is still August 10), a later MONTH under "by" or
  "until" (still last year's by `yearFor`, as before; *done* the same day, the next
  section but one), and a number range with "to"
  ("7 to 8 hours" was never a date).
- *Review of #345:* two follow-ons of the amount rule. (1) Passing "2-3" over as an amount
  left "3 weeks ago" to be read alone: the week three back, which hid the week two back
  (and "3-4 days ago" left "3-" in the question). A range in front of the count ("2-3",
  "2/3", "two or three", "2 to 3") now covers both ends: "2-3 weeks ago" asked on 10-03
  is 09-07..09-20 before the stretch, "3-4 days ago" 09-29..09-30. "3 or 4 days ago" was
  the same misreading on master. (2) A zero-padded month or day ("the 09-28 minutes",
  "7/08 hours") is a date: no amount is written that way, and this owner writes his dates
  so. Probed and left as they are: a date followed with no comma by a unit or counting
  noun ("on 7/8 hours were cut", "on 9/12 people came", "the 9/28 minutes") is no time,
  because "on 7-8 hours of sleep" is an amount after the same "on" and no time hides
  nothing; with a comma ("on 5/6, days later") it is a date. "7/8 hours before the
  launch" is no time (an amount, and the launch is not resolved).

## 2026-10-09 — facts mode names its corrected versions

Found by the LongMemEval run; the owner approved the fix. A memory settled `corrected` is
archived (`reconsolidation.ts#settle`), so it is out of `recallRows` and out of the word
index, and facts mode said only "N corrected versions hidden" under the one that corrected
it. Nothing on the page reached it, even a search that named it: "Summer Solstice Market
potted plants sold" came back with the herb-sale memory and that line. Answers that showed
the line passed 18 of 26, against 409 of 472 otherwise. The worst case is a wrong
correction (pointed at an unrelated memory), which made a true one unreachable; #340's
guard makes that rarer, but older stores already hold some.

- **What changed.** Each corrected version is named under the memory that corrected it,
  in the shape of `earlier:` and marked wrong in front:
  `corrected (was wrong): "…" (learned 09-10), corrected 09-11 · mem_…`. Three at most
  (`FACTS_CORRECTED_SHOWN`), the rest counted (`+N more corrected (was wrong)`). Its id
  opens it: `recall` by id reads an archived row whole, with its standing ("corrected by
  mem_…") in front, so the reader sees both sides before deciding. `FactItem` keeps
  `corrected` (every one) and gains `correctedShown`, present only when one is named, so
  a facts answer with none is byte-identical to before (six questions compared on a demo
  store: answer, structured payload and `FactsResult` JSON).
- *Choices:*
  - Three, one more than the earlier versions' two: a `changed` earlier one is live, so
    the question's words reach it and fold it under its current one; a corrected one is
    archived, and this line is its only way in from a question.
  - Order: those sharing a content word with the question first (it is out of the index,
    so this is the only "matched" there is), then the latest corrected. The market
    question puts the potted-plants memory first; a pier question the pier one.
  - Not a result and not in the answer's `ids`, like an earlier version: it is not
    offered as a fact, so it does not join the seen set or the quotable `asked` record.
  - Not named, and still counted ("N corrected versions hidden", as before) when this
    asker may not be told of it — a confidential one outside the owner's session, a
    removed one — or nothing of it is left to read.
  - The dashboard's Ask draws the same: each one a line under the words like an earlier
    one, "corrected (was wrong): “…”", dated, with the id as a link; the rest counted.
    The console's `ask` needed nothing: its short list shows neither, `--full` is this
    answer and `--json` the `FactsResult`.
- **Not done:** a question whose words reach ONLY the corrected memory, and nothing of
  the one that corrected it, still does not bring that one in: the archived row is out of
  the index, so nothing matched. In the benchmark case the two shared the market's name.
  Folding through `corrected` pairs as `changed` ones fold (a match on the wrong one
  bringing in the one that holds) would need the archived rows' words searched; left for
  when a case shows it is needed. And a corrected memory is listed under the memory that
  corrected it directly: when that one was later `changed` and folds under its successor,
  the corrected one is not listed under the successor (nor counted there, as before).
  Opening the earlier one by id shows it ("corrects mem_…").

## 2026-10-09 — facts mode: "by 12/20" asked in October (review of #345, item 2)

`yearFor` picks a yearless month's year by the month alone: this year's once it has begun,
else last year's. Under "since" and "after" that is right (the roll of the section before
last covers a later day of this month). Under "before", "until", "up to" and "by" a month
not yet begun went to last year: "what's due by 12/20" asked on 10-09 was `OPEN_START` to
2025-12-20, which hid 2025-12-21 to today, about ten months. Now `dated` moves such a date
to this year's when this year's is the nearer of the two: through 2026-12-20, which hides
nothing that has happened.

- *Choices:*
  - The nearer, not "this year's" outright (the reviewer's wording). The new-year test
    already pins "until Dec 30" asked on Jan 3 as the one four days back; this year's
    would have been 361 days ahead and no filter at all. Asked on 05-01, "by 12/20" is
    last year's (132 days back against 233 ahead), as before. On a tie this year's wins
    (it hides less).
  - Scoped to a month not yet begun, where `yearFor` went back a year. A month already
    begun keeps its year: "before 9/30" asked on 10-09 is through this year's 09-29, and
    "by 1/5" asked in October is through this year's 01-05, as before. The event form
    follows ("before the 12/20 flight" keeps this year's 12-20); a date alone ("on
    12/20") and a written year are not moved. A Feb 29 this year lacks keeps its year.
  - Tested in Denver and on Kiritimati, at 10-09 and across the 12-01 edge (11-30 in
    Denver, 12-01 on Kiritimati: both now read this year's 12-20, where Denver read last
    year's).
- **Not done:** the year-end mirror (*done* 2026-10-10, the next section). "By 1/5" asked on 12-28 is through this year's 01-05,
  nearly a year back, where the person likely means the coming one; moving it would also
  move "finish by 1/2" asked in October, which the amount tests pin as this year's. "By
  the end of December" and "through December" asked in October are read as a month
  (`yearFor`, last year's), not as a bound; unchanged.

## 2026-10-10 — facts mode: "by 1/5" asked on 12-28 (the year-end mirror)

The section before left the mirror of #352's rule undone. Under "before", "until", "up
to" and "by", a yearless date now takes the year, last, this or next, whose date is
nearest today (`time-ask.ts#nearestYear`): "by 1/5" asked on 12-28 is through 2027-01-05,
eight days ahead, where it was through 2026-01-05, 357 days back, which hid the whole year
since. #352's rule is the same rule over two years instead of three, so every case it
pinned holds: "by 12/20" asked on 10-09 (this year's), on 05-01 (last year's), "until Dec
30" asked on Jan 3 (four days back), "before 1/2" asked on 01-10 (eight days back), a Feb
29 a year lacks.

- *What moved, and was pinned before:* three answers asked in early October, where the
  coming date is now the nearer. "Finish by 1/2" reads through 2027-01-02 (91 days ahead
  against 274 back), "cut costs by 3/15" through 2027-03-15 (163 against 202), and "by
  1/5" through 2027-01-05 (88 against 277). The amount test's point stands: "by 1/2" there
  is still January 2, a date. The section before named this cost and stopped there; a
  deadline written without a year in October means the coming one more often than the
  last, and a cutoff moved ahead hides nothing that has happened.
- *Unchanged:* "since" and "after" still reach back to the last time the day came round
  ("since 1/5" asked on 12-28 runs from this year's 01-05): a "since" ahead would be
  empty. A date alone ("on 1/5") keeps `yearFor`'s year, and a written year is the year
  meant.
- Tested in Denver and on Kiritimati on 12-28, and across the new-year edge (12-31 in
  Denver, already 01-01 on Kiritimati: both read 2027-01-05, where Denver read
  2026-01-05); midyear the nearer decides (07-01: last January's; 07-10: next).

## 2026-10-10 — `note` is `remember`; the words ask for attention (Group 1c)

- **The rename and the alias.** `remember` is the registry's name; `note` resolves to it
  before anything reads the name (`TOOL_ALIASES`, `canonicalToolName`), is never listed in
  `tools/list`, and is counted (`mcp.tool.alias`, the process log). Decided by g1c-builder,
  2026-10-10, lightly held; revisit after ~5 lived days. Why: a cached list only needs the
  CALL to land, and listing both would put two descriptions of one door in the model's
  context and break the audit's "the shipped list is exactly `TOOL_NAMES`". The CLI's
  `counterparts note` and the dashboard's `note` action keep their names: they are the
  owner's commands, not the model's tool. OQ1 below ("does `note` still need to exist?") is
  answered the other way round: it is half of the only road now.
- **The text is review 01 C1's, verbatim**, plus three additions: f8's "in the moment, as
  things catch your attention" (the ask is the backstop) in `remember`'s admission; 07's
  "Decision, kill/renew dates and outside deadlines are eventDates" on `eventDate`; and the
  salience scale framed by attention (`tools.ts#SALIENCE_TEXT`). Two small departures,
  each marked in the source: `text` keeps "Required unless `settle` or `feelingsNow` is
  sent" (the schema's `required` is empty, so the field is the only place that says it),
  and `session_end`'s `content` field reads like `remember`'s `text` (it said "What was
  learned", the filter 01 names).
- **The measured limits.** The ask is 474 characters with a real id and a four-digit
  chapter (pin 480). `remember`'s head (summary, When:, Do NOTs) is 1,387 characters and
  `session_end`'s 1,088, so fewer how-to-call claims fit inside the host's 2,048: three for
  `remember` (`updates`, `eventDate`, the salience floor) and four for `session_end`. The
  pin moved rather than the words (`test/description-cut.test.ts#LEADS`); each claim that
  left is said on a field the host serves whole.
- **For the rules audit, not changed here:** `remember`'s privilege "Your own words ride the
  buffer as their own span, so the end-of-session sweep does not mint them a second time"
  still names the sweep, whose code is there and does not run (keyless since 09-24).

## 2026-10-10 — facts mode ranks faded matches inline (bench R2-2)

- **What changed.** A matched memory below reach was a title line after the main results,
  five a page, no body. Now it is ranked with the live matches by how strongly it matched,
  its body shown, its heading line ending `faded: not used for a long while`; the header says
  `N of them faded` (`all faded` when every match is). `FactsResult.faded` is that count
  (it was the list of title lines); `FactItem.faded` the label. `FACTS_FADED_LINES` and
  `FadedLine` are gone. The dashboard's ask box and the console's `ask` follow (a row's facts
  line and its metadata line say faded).
- **Why.** The benchmark caught Group 1 dropping 15 (426 vs 441), almost all multi-session
  counting questions one item short: the missing item was a faded title line past the pages
  the reader read. On the bench's scratch branch (`bench/faded-variants`, f9a47ebd) three
  variants — fill after, inline, inline with a fade-scaled penalty — each recovered the 15
  with no single-fact cost; inline is the simplest. Revised by b2+f8, 2026-10-10, from Mike's
  2026-10-03 ruling, lightly held (`docs/IMPROVEMENTS.md`, Decisions to review, item 1).
- **What did not change.** Ambient channels (turn recall's tiers, spreading, the wake) still
  leave below-reach memories out. Being shown strengthens nothing; a faded result is now in
  the answer's shown ids, so quoting its words credits it at the boundary, as opening it by
  id always did. Meaning mode keeps its faded moments after the arc with "+N faded" in its
  header: an arc is ordered by time, not by match, and a moment there is a pointer, not the
  answer to a count.
- **Fallback.** Variant (a″): a faded match's score × (1 − 0.3 × (1 − strength/REACH)) for
  the ORDER only — if faded matches are ever seen crowding fresh ones on a live store.

## 2026-10-16 — reflect phase `close` (#489 D)

- `reflect` gained `close` (on `finish`: ids from the bundle's `staleOpen` that look done,
  proposed only; as a phase: the ids the owner said yes to). Shortened the summary and
  admission to keep `settle`'s claim inside the 2,048-character host cut;
  `description-cut.test.ts`'s recorded lengths moved with it.

## 2026-10-20 — recall opens a dream's id and a reflection's

- **Why.** The wake says "I dreamed … (drm_…)" and the morning share names its reflection,
  but `recall` answered both ids `handle-unknown`, and the console's `dream` — the only
  reader — also undoes, so a host's auto-mode check refused to run it for the session. The
  owner and the session could not review last night together without him typing a command.
- **Shape.** `deliberate.ts#expandHandle` branches on `nightKindOf` right after the chapter
  address, so `ids` gets it through `expandIds` for free. The summary rides in
  `DeliberateResult.nights`, not `memories`: `Recalled` is memory-shaped, and everything
  that credits, marks seen or logs a title's resolution reads `memories`. `reason` stays
  `expanded`; `resolvedIdOf` then finds no single memory and logs no resolution.
- **Confidentiality.** The rule `cli/export.ts#restsOnConfidential` and the share's
  `touchesConfidential` already drew: withheld whole from a stranger when anything it was
  shown, changed or cited is confidential now. A gist is quoted only when short and not
  confidential, in any session; the owner opens the id to read it.
- **The console.** `counterparts night` is a separate command with no write (`dream`
  keeps `--undo`); `ask --id drm_…` prints the night's lines rather than "nothing came".
- **Review of #538.** A dream of hundreds of changes named 12 ids per kind but every gist,
  so a night of 200 gists ran past the ceiling: gists are capped at 12 too, the rest counted
  (`gistsMore`). Ten long reflections by id rode outside the by-id budget; nights now take
  what the memories left and wait by id past it. A reflection's entry is the body of the
  memory it became, so a confidential one is not quoted, the owner's session included (the
  console's lines say `[confidential]`). The boundary also reads a gist's sources and a
  reflection's closes. The `mcp.recall` row counts `nights` apart from `expanded`, so the
  dashboard's narration of a night opened is not "nothing at that address"; `chars` stays the
  memories' excerpt characters (0 for a nights-only answer — no reader keys on it). An open
  under `counterparts night` moves no row, no WAL and no file but SQLite's `-shm` read
  index, which any reader of a WAL database touches.

## 2026-10-20 — reflect's `closeNow` and phase `reopen` (an experiment)

- `reflect` gained `closeNow` on `finish` (ids from `staleOpen`, each `{id, why, shows?}`:
  closed now, said in the share) and a phase `reopen` (ids that reflection closed itself,
  on the owner's no). Both pass `server.scope`, as `close` does; since Mike's 10-20
  exception neither makes the directory check. A confidential thread is never
  self-closed (`closeNow` asks about it instead); a `reopen` of one from a session that is
  not the owner's is refused `confidential`. Since review, `reopen` needs only the
  thread's id (`reflection` is optional): the reflection is the one the memory's
  `threadClosedBy` names. The summary and admission were worded short again to keep
  `settle`'s claim inside the 2,048-character cut; `description-cut.test.ts`'s lengths
  moved with it.

## 2026-10-21 — confidential memories removed (core and MCP behaviour)

- Every withholding by the confidential mark is gone from this adapter: `deliberate.ts`
  (by handle, by id, a chapter and its moments), `facts.ts` (results, pool, `canName`),
  `meaning.ts` (moments, the episode index), `nights.ts` (the whole-night refusal, the
  gists' and entry's `confidential` flags) and `server.ts` (core decisions, still-dated
  titles, the slot's title, the `withheld` sentence). The tool descriptions lost their
  confidentiality words and recall's engine claim; `tools-before.json` stays the
  historical "before". `ownerMeans` now says what `owner: false` still means: an open
  question from another directory is not closed here, and the last exchange is not read
  here. The `owner` fields on the facts, meaning and deliberate contexts are kept but gate
  nothing; they go with the column's types. The last exchange stays owner-only for now,
  lightly held.

## 2026-10-21 — the yours/guest split is removed

- Mike, 2026-10-21 12:18: "for 1, i agree, lets remove it." `McpServerOptions.owner`, `ownerFrom` and `codeTabOwner`, the server's `owner`
  getter, `OWNER_FALSE_NOTE`, `OWNER_ENV_NAME` and `bin/serve.ts#ownerStance` are gone;
  `status`'s `stance` is `{ observer }` now. Every session the server serves — a Claude
  Code session, a Code-tab call, a Desktop chat, the night run — closes a thread or a
  reminder by its id from any folder, and reads the last exchange of its folder.
  `COUNTERPARTS_OWNER` is read by nothing; `--owner` is still parsed and ignored for
  one release, so an old registration launches. The `owner` fields on the facts,
  meaning and deliberate contexts, and on the `mcp.recall` / `mcp.initialize` rows, went
  too (PR C need not take them).

## 2026-10-21 — tags at the write (wave 2 lane B, first PR)

- `remember` and `session_end` entries take `tags` (design §1, brief B). The door reads them
  in `server-args.ts#readTags` beside `readWriteFacts`; they ride `DepositContext.tags` →
  `counterpart-deposit.ts#carryTags` → `Proposal.tags` → `mint.ts` → `PutInput.tags`, and
  `insertOne` writes them after the subject links, in the same transaction.
- **Their own field, not a fourth fact.** The three fields are scalars with a per-field
  carry (`pick`) and an echo built around them; a list carries whole or not at all.
- **Not stemmed at the write.** `stem.ts` is an experiment with a revert date; if stored
  tags depended on it, reverting it would orphan them. The night's merge (stems match →
  `tag_merges`) is where stems come in.
- **Loose limits**, lightly held: 48 characters a tag, 8 a memory; past those, dropped and
  named. The secret screen (`containsSecret`) reads the words as sent, before lowercasing
  (an AWS key id lowercased passes the battery) and before anything of the tag is echoed.
  Review of #570: the screen moved into core (`core/tag-screen.ts#screenTags`), called by
  `readTags` and by `carryTags`, so a caller of `submitJot` that skips this door is screened
  too; and blanks no longer mean "none" (only `null` or `[]` do), so `tags: ""` on a
  revision inherits.
- **No privilege row** for the field: privileges render into the description inside the
  2,048-character cut, and nothing the model reads changes with tags yet. The field's own
  description says what a good tag is (a topic, a person, a project, a place; not a date,
  not a feeling, not "memory").
- A carried tag is `via: carried` (the store's vocabulary was `write`, `night`, `merge`,
  `backfill`), so the night can tell what the writer chose from what it inherited.
- Not here: the CLI's `counterparts note` takes no tags yet; dream merges and gists write
  none (the night's backfill reaches them); recall and the wake read none (lane E).

## 2026-10-21 — the dream tool's `tags` phase (wave 2 lane B, second PR)

- A phase on the dream tool, not a new tool: the tool list and its audits stay as they are,
  and the tagging child is allowed the dream tool alone (`seat.ts#SEAT_TOOLS.tags`). Three
  optional fields (`tagged`, `merges`, `kinds`); no privilege row (a nightly child's step).
  The run's id comes from `COUNTERPARTS_NIGHT_RUN`, else `session:<id>:<date>`.

## 2026-10-26 — the night's share reaches the next chat on a hookless host (OL1a)

The claude.ai trial (12:48): a routine reflected and left a share; the next chat's wake did not carry
it. **The trace** (before any change): the only carries were Claude Code's — `hooks.ts#dreamLines`
on a prompt (when the reflecting session's record is ended or quiet past `SESSION_TTL_MS`) and
`nightHandBack` for Claude Code's own spawned run. `wakeTool` never looked for a share, so on a
claude.ai-only store nothing ever carried one. Beneath that, the guess in the brief: a hookless
session is never ended (its record is started at `wake` and refreshed by each call that names it,
`touchDesktopSession`; nothing writes an end), so Claude Code's rule alone would have held a
routine's share for four hours after its last call.

**The fix:** `sessions.ts#reflectorDone` — no record, ended, quiet past the TTL, or a hookless
chat's session (`isChatHost`; a pseudo-scope for a record with no host), which counts as ended
once its reflection finished (the only kind `pendingShare` offers). `wakeShareLine` carries with
it (the atomic `carryLine` claim) right after the session line — nothing in `wakeTool` trims (the
briefing is composed to its budget first; the write-up pointer gives way), but a host that cuts a
long tool result cuts from the end, and a claimed share must not be what falls off (review: a wake
at its budget still carries the whole share, tested). Claude Code's `dreamLines` is untouched: its
prompt still waits for the reflector to end or go quiet, a hookless one included — on Mike's store
a Desktop chat that reflected in-chat tells its share itself seconds later, and a terminal prompt
must not claim it in between. Whether a Claude Code prompt should also take a routine's share at
once is open until a store is really shared between a routine host and Claude Code (stage 3).
On a store shared with Claude Code's headless run, a hookless wake may now claim the night's share
before `nightHandBack` does; the claim is atomic, so it is carried once, and the dream's line still
lands in Claude Code. Tests: `test/hookless-share-carry.test.ts` (the HTTP door; the hook).

**Open, with a recommendation:** a routine's own `wake` is a wake like any other (never told apart
by client name), so with no chat since the last night it claims that night's share in the routine,
where no one reads it. Small harm (the newer share still reaches the next chat; before this the
older one never carried either). Recommended: a wake argument the night prompt passes to skip the
carry, on the claude-ai surface's lane; until then accepted, and documented by a test. Also
accepted: in-chat dreaming on a hookless host, where another chat waking between `finish` and
`told` would carry the share the reflecting chat is about to tell (rare; told twice at worst).

## 2026-10-26 — claude.ai's `dream` and `reflect` name the night routine (OL1c)

From #647's review: on claude.ai there is no dream line and no background agent, yet `dream`'s
shared words said to launch only "after the owner said dream … to the day's dream line", to hand
the prompt "to a background agent", and "Do NOT run the dream yourself in this conversation" —
the opposite of what the routine's own prompt (night prompt v2, `trial.sh prompt`) tells the run
to do. One surface only holds once those stop fighting. `CLAUDE_AI_WORDS` now carries `dream`
(summary, admission, negatives) and `reflect` (summary, admission): the night routine the person
set up calls them and follows the launch prompt itself in that same run; in an ordinary
conversation, `launch` only when the person asks, and its prompt is then followed there.

**The negative example's mechanism:** `CLAUDE_AI_WORDS` gained an optional `negativeExamples`
(a whole replacement list), spread by `withClaudeAiWords` like the other two fields. It is
host-scoped already — `toolListFor` keys on the server's host, never a client's name — and adds
no `ToolSpec` field or new path. Only `dream` uses it: its first two negatives were false here
(rewritten: no dream unasked; never save what a dream did as something that happened, since on
claude.ai memory forms only from writes); the `propose` guard stays verbatim. `reflect`'s
negatives already fit. Privileges and annotations stay every host's. The surface test holds that
every replaced negative still says "Do NOT", and that Claude Code's and Desktop's `dream` /
`reflect` descriptions are the shared ones, byte for byte (also over Desktop's door).
Tests: `test/claude-ai-surface.test.ts` "dream and reflect name the routine" — tools/list as
claude.ai, and the night prompt v2's steps over the HTTP door (night wake, launch, writer, begin,
journal, reflect begin/finish), none refused.

**The launch result's `how` too.** Once claude.ai's description said "follow its prompt there",
the `launch` RESULT's `how` ("Hand `prompt` to a background agent (the Agent tool)") would have
contradicted it in a chat where the person asks to dream. So on claude.ai alone (`server.host ===
CLAUDE_AI_HOST`, not `chatWordsFor`, which falls back to Desktop's words for every other host,
Claude Code included) `dream` and `reflect` `launch` return `CLAUDE_AI_DREAM_LAUNCH_HOW` /
`CLAUDE_AI_REFLECT_LAUNCH_HOW` (`server-words.ts`): follow it here; a share left in the night
routine waits for the next conversation. Every other host's `how` is unchanged (tested over
Desktop's door).

**Open, with a recommendation:** Desktop has no background agent either; its dream note says
"follow the prompt the launch returns yourself, here", but its `dream` description and `how`
still name the background agent, as on master. Recommended: give Desktop the same treatment in
its own small PR, after a look at its live use.

## OL1d: "no dreams" means no dreams, words by host (2026-10-26)

- **Off now refuses the dream `launch` on every host** (`dreaming-off`). The Claude Code headless night builds its
  prompt from the store (night-run.ts) and never calls launch.
- **…and `writer`/`begin` called without one (review of #650).** Over the HTTP door a caller could skip the gated
  launch and call `begin` straight away (a v2 claude.ai routine, told "if a tool refuses, go on", would). Under off
  they refuse with the same `dreaming-off` line unless today's day row is `launched` (a launch, or the hook's
  headless start — a run under way finishes) or the server carries the night's own mark (`server.nightRun()`: a
  child's `NIGHT_CHILD_ENV` or the catch-up's `NIGHT_RUN_ENV`, which has no child mark). Gated before
  `claimNightWriter`/`closeNightWriter`, so a refusal writes nothing. `part`/`propose`/`journal` are keyed to an
  open dream and stay ungated. Tested through the door on claude.ai, Desktop and Claude Code, launched-then-off, and
  the night's dream child, writer child and catch-up with no row.
- **Edges left, flagged:** (a) a launch at 23:58 and a `begin` after midnight under off reads the new day's row and
  is refused; accepting yesterday's `launched` row would reopen the gate for a routine the next night, so it was
  left. (b) A dream begun yesterday and resumed today under off without a launch is refused the same way.
- **Reflect `begin` stays ungated.** "Part of a night" has no clean server-side mark: the `night: true` wake is not
  recorded on the session, and a reflect with a `dream` under off is either impossible now (that dream could not
  have begun) or a left-behind run finishing (decision D). So a standalone reflect on the person's word stays open
  (the flag below), and a v2 routine that called reflect `begin` after the refused dream would still reflect. The
  v3 night prompt (trial.sh) stops at the refused launch.
- **Words follow the session being served (review of #650).** The `setting` result and the dream/reflect launch
  `how` read `placeHost` (`callAs !== null ? DEFAULT_HOST : host`), so Desktop's Code tab gets Claude Code's words
  byte for byte (tested). Tool descriptions are per server, not per call, and cannot follow `callAs`: the Code tab
  sees Desktop's descriptions, as before.
- **Nothing in mcp/ or remote/ starts a night.** Only claude-code/hooks.ts#startNightRun (and the CLI catch-up)
  does. Hookless wake leaves headless offers unclaimed; claude.ai wake has no dream line. Tested: `auto` on claude.ai
  spawns only the worker.
- **The Desktop dream/reflect description and launch `how` no longer name a background agent** (closes the open item
  above). Claude Code words are byte-identical.
- **Flags, recommendations only:** under off, a standalone reflect `launch` on the person's word stays available
  (awake, not a dream), while the night's reflection stops with the night. On claude.ai, `ask` behaves like `auto`
  (it has no dream line); no new value was added.

## 2026-10-27 — an old window meeting an upgraded memory (U1a)

- **Reconnect loops for the plugin.** Claude Code keeps a plugin's previous version folder (for 14 days,
  `.orphaned_at`), and an open window's hooks and server keep its path until `/reload-plugins`. So the schema gate's
  "Run /mcp and Reconnect" restarts the same old code there. Unmeasured in a throwaway home, but the docs and
  `plugin-run.sh` (keyed by version) both point that way. The npm route keeps Reconnect: its install is replaced in
  place.
- **Reload vs update is read from `installed_plugins.json`** (`plugin.ts#recordedForThisCopy`: the highest `x.y.z` of
  the running copy's own `counterparts@<marketplace>` record for this folder, `-<sha>` dropped). Reload when it is
  newer than this server AND at least as new as the version that wrote the memory, when that is known (review of
  #666: a record of 0.3.38 under a memory 0.3.39 upgraded would reload into code that still refuses). Anything else
  (a newer npm or Desktop install wrote the store, a `--plugin-dir` copy — not where Claude Code installed it, so it
  has no record of its own — a rollback, no record): update, then reload. A bare reload in those cases would load
  this same code again.
- **Server records carry their route** (`ServerRecord.route`, `codeTab`, review of #666), so the wake's older-windows
  line gives each window its own step. Records from before this say neither: the hook reads them as its own route,
  Desktop's server as both routes.
- **The prompt's "Counterparts was updated" notice** names the reload for a plugin window too (`decideUpdateNotice`'s
  `remedy`); npm, and an adapter told no route, keep Reconnect.
- **`/reload-plugins` has two limits** (docs, quoted in the design review): a warning instead of a reload when the
  prompt cache would be re-read (`--force`), and no plugin MCP server restart in non-terminal sessions (Desktop's
  Code tab, which leads with "start a new session").
- **A window left open past the 14-day orphan sweep** loses its old folder outright; the same reload fixes it.
- **Not measured:** that Reconnect really restarts the old version.
- **Open check (review of #666, item 3; Q11):** "Update now" vs "Update marketplace". Whether Installed → counterparts
  → Update now refreshes the marketplace listing first, or answers "already at the latest" with auto-update off, needs
  a throwaway-home run in interactive Claude Code. Until then `PLUGIN_UPDATE` stays "Update now".
  (U1b, 2026-10-28: changed to Update marketplace as the design note says, Mike's Q11 "yes"; the throwaway-home
  run is still not done, so it stays unverified.)

## 2026-10-27 — the hook and doctor weigh the writer too (F1, after #666)

- **The writer guard was the server's alone.** `newerStoreStep` says reload only into a record at least as new as the
  version that upgraded the memory, but only `server.ts#newerStoreRoute` passed a `writer`. The hook and doctor said
  reload for loaded 0.3.37, record 0.3.38, writer 0.3.39, and the reload would have loaded code that still refuses.
- **Read without the store.** In the hook and doctor the store refused to open (`SCHEMA_AHEAD`), so there is no
  `getMeta`. `store#peekMeta` reads one meta value on its own connection (`wal: false`, one SELECT, closed; never
  throws), and `claude-code/standdown.ts#aheadWriter` applies the server's rule: a version-shaped
  `self.wake.build`, said only when newer than this copy. The path is the one the refusal named, else the
  configured store's database (the cache's own `SCHEMA_AHEAD` names no path). Off the npm route only, as the server.
- **What it can't see.** A newer writer that migrated the store but hasn't published a wake yet leaves the old stamp
  (or none), so the words fall back to what they said before: reload when the record is newer. Unmeasured how often
  a migration lands without a wake following it in the same process.

## 2026-10-29 — `meet`'s `started` step is `origin` now (H1)

- **The misread.** On Mike's first hosted meeting, claude.ai's Claude, right after he picked "Now (about 5 minutes)",
  called `meet {session, step: "started"}` with no answer: it read the step as "the meeting has started". It got
  `answer-required`, and he saw a red Failed card.
- **Renamed, because nothing held the old name hard.** The only stored trace is the `onboarding.answers` meta row
  (`{ <step>: <memory id> }`), read by `ahaDue` alone, which already keeps a list of old step names for exactly this
  (0.3.18/0.3.19's `loved`, `outside`, ...). `started` joins it beside `origin`. The memories carry no step name; the
  dashboard, the sidebar and the plugin bundle never name a step. `MEET_STATES`' `not_started` is unrelated.
- **The old name is still taken, never offered.** `MEET_STEP_ALIASES` serves `started` as `origin` (a meeting in flight
  across the deploy, an older script); the schema's enum lists only `origin`, since the enum is what invited the
  misread. An answer sent as `started` is recorded and answered as `origin`.
  One window, accepted: a client still holding the old tool list has no `origin` in its enum while the new script
  names it; a client that checks step names before sending can still send `started` with an answer (the alias).
- **A bare `origin`/`started` gets its own refusal** (`begins-without-step`, `ORIGIN_WITHOUT_ANSWER`): the meeting
  begins with `meet` and no step, and Now records nothing. Every other bare question keeps `answer-required`. The
  script's opening says so too ("Now → no meet call: go on to the next step"): the root of the misread was that Now
  had no instruction while Later had a call.
- It is still a refusal (`isError`), so a client that draws refusals red still will; the words are what changed.
  (Superseded the same day by H1b, below.)

## 2026-10-29 — a bare answer step is not an error (H1b)

- **Why.** claude.ai draws every error result as a red "Failed" card, so H1's reworded refusal still showed one.
- **What changed.** Every answer step (`ANSWER_STEPS`, and the `started` alias) sent with no answer, or a blank one,
  now returns an ordinary result: the text is `MEET_NO_ANSWER` ("Nothing stored: no answer came with this step. ..."),
  and `structuredContent` is `{ step, stored: 0, meet, where, style, next }`. `stored: 0` is the count shape the
  answered steps already use (`stored: 1`), and there is no `recorded`, so neither words nor fields read as a save.
  It replaces `answer-required` and `begins-without-step` for these cases only; `address` with no answer, an unknown
  step, a bad `style`, the night run and an observer still refuse as before.
- **Not progress either.** The check sits before the offer mark, so a bare step on a meeting nobody has read leaves
  `not_started` as it was (before, a refusal there still marked it `offered`). It writes no memory, no
  `onboarding.answers` entry (so `ahaDue` has nothing new to pace), and no `mcp.meet.step` event; it emits
  `mcp.meet.unanswered`, which is not durable. The one row it may touch is `onboarding.active`, the hold that any
  `meet` call in a session sets: the meeting really is still going.
- **What the hosted request log loses.** It records a refusal's `reason`; these calls are now `ok` with no reason,
  so a bare step no longer shows there as a refusal. Accepted: it isn't one.

## 2026-10-29 — readOnlyHint on a chat's copy (H1)

- **The ask.** claude.ai asked Mike once per tool on first use. The brief: check `status`, `self_page` and `wake`
  against `annotate`'s contract (read-only = never changes the store, a file or a setting), and claim nothing about
  claude.ai that can't be tested.
- **`self_page` stays false**: one tool reads and writes (`body`), and an annotation is per tool. **`wake` stays false**:
  it mints a session. **`recall` stays false**: its use credit is a real write.
- **`status` was not honest on a chat host.** Checked through the claude.ai HTTP door with a snapshot of every table in
  both databases and every file under the store: a `status` naming no session changes nothing, but a `status` that
  names its session, which the chat copy's schema offers and the unbound result's `bindNote` asks for, rewrites that
  session's record (`afterDesktopCall` -> `touchDesktopSession`: liveness and the write-up pacer, which decides a later
  call's `writeUpAsk`). That is a file a later call reads, not telemetry. Desktop's tests pin that a named `status`
  refreshes and counts (`desktop-chat.test.ts`, review of #294), so the write is by design and the hint was wrong.
- **So a chat's copy of a read-only tool is not read-only** (`tools.ts#chatAnnotations`, in `withDesktopSession` and
  `withClaudeAiSession`): claude.ai and Desktop now mark no tool read-only, and Claude Code's `status`, which takes
  no session and touches nothing (tested the same way), keeps `readOnlyHint: true`. The other road, a `status` that
  moves no record, would change Desktop's pacing on purpose and was left alone.
- **Not tested, not claimed:** whether claude.ai skips a permission prompt for a read-only tool at all. Nothing here can
  observe claude.ai's prompts. If Mike was asked about Memory status too on that first use, the hint wasn't what
  decided it. The real fix for the prompts (an "Always allow" line on the setup page) is the site's.

## 2026-11-03 — the manual, behind a recall handle (H1)

`docs/manual.md` is how Counterparts works and how to use it, for the counterpart first.
The door is `recall`'s handle `manual` (the index: each section's first sentence and the
exact handle that opens it) and `manual <section>` (heading in any case, or its number),
served from `manual.ts`. A handle, not a tool: a twelfth description would be read by every
session, and the handle costs one sentence in `recall`'s `handle` description (175 bytes of
`tools/list` on each host) plus one clause in the Desktop and claude.ai `instructions`
(57 bytes each). Claude Code gets no `instructions`, so the handle's sentence is its pointer.
The wake was left alone: its preface has a structural reserve the page's room derives from.

It is answered first, because it reads no memory and an observer folder is where "how do I
turn this back on?" gets asked. (Until 2026-12-31 the whole of recall stood down under
observer, so any `manual <words>` was the manual's there; now words that name no section go
the ordinary way under observer too.) Unlike every other handle, `manual <words>` is
a family, so words that name no section go the ordinary way first (a memory titled "Manual
for the boiler" keeps its exact-title door) and come back as the unknown-section refusal only
when nothing answers them (review of #730). It writes nothing and credits
nothing. The file ships four ways (npm `files`, the plugin bundle by `packagePath`'s
literal, the single binary's `embeddedFiles`, the hosted image); `test/manual.test.ts`
holds all four, and checks every code span in the manual against the dispatch table, the
declared flags, the served tools and their fields, and the recall handles.

## 2026-11-03 — the meeting's questions, round 2 (Q1)

- **Mike's calls (11-03).** `love` ("What do you love most about what you do?") is dropped with no replacement: it
  overlapped `work`. `work` asks "What are you working on right now?" (the old "lately that you're actually enjoying"
  was hard to answer). `origin` asks the "into lately" question for everyone; the "what got you started building
  things?" branch is gone. The one-word swap replaces only `saturday`. The order is name, week, work, origin, saturday,
  then style. Both the Claude Code and the claude.ai meeting read the same script (`meetingInstructions`), so both
  changed at once.
- **What a meeting in flight is.** The store keeps no current step. It keeps the state row (`onboarding.meet`:
  `offered`, or `later` if they paused) and `onboarding.answers` (`{ <step>: <memory id> }`). The window that started
  the meeting holds the script it read. So an in-flight meeting is a client sending the old script's step names, and
  the only renamed or removed name is `love`. `work` and `origin` keep their ids; only the words changed.
- **`love` is retired, not aliased.** `RETIRED_ANSWER_STEPS` lists it. `meet` still takes it with an answer, writes
  the memory, and files it under `love`. A bare one gets `MEET_NO_ANSWER`, like any other answer step. It is not in
  `MEET_STEPS`, so the schema never offers it. It isn't served as `work` the way `started` is served as `origin`:
  `love` has no new step, and `recordAnswer` filed under `work` would replace the work answer that `ahaDue` reads
  first. `ahaDue` already lists `love`.
- **Tests** (`test/onboarding.test.ts`, over the stdio door): one meeting on the new script from start to finish, and
  one in-flight meeting for each changed step (`love` after a `later`; `work` from a dropped session; `origin`, sent as
  the older `started`). Each in-flight meeting starts in one session through `meet` and resumes in another. The
  script it reads there is the new one, and the old script's next step lands.

## 2026-11-04 — a chat's delete during a night (HD1 fix round, item 1)

Hosted's nights run in the person's chat (HN1), so the local night's env marks never see them. `removeOutcome`
refuses a DELETE (`night-under-way`, "ask again after the night") while the store has a dream begun and not journaled
or a reflection begun and not finished, in any chat, either quiet past `ABANDONED_AFTER_MS` (30 min) left behind
(`Dreams.busyAnywhere`, `Reflections.busyAnywhere`). Store-wide, because the night's chat isn't the chat that
deletes. An UNDO always goes through (ROADMAP 11:55): it only restores, and it is the safety net for a delete nobody
asked for. Hosted only for now: a claude.ai connector to a local store isn't covered (INTERFACE-GAPS §14).

## 2026-11-04 — the first claude.ai chat of the day runs the night (HN1)

- **The latch is the day's, not new.** `wakeTool` on claude.ai asks `Dreams#offer` (null when nothing is owed, a
  night ran or is under way, or the day was claimed or declined) and claims it (`claimOffer`): a fresh `dream_asks`
  row, or a reclaim of the row the offer read, so of two chats one wins. Only the winner's wake carries the line
  (`server-words.ts#claudeAiNightLine`). On `auto` the offer is headless and the claim writes `launched`; this host
  has no run to start, so the words are the start. On `ask` the claim writes `offered` and the line asks once.
- **Claimed at the wake, not at the launch.** A model that never launches holds the day for `ABANDONED_AFTER_MS`;
  then a later chat is offered it again (`mayStartAgain`, at most `RELAUNCHES_PER_DAY`), as a launch nobody followed
  is. A routine's `launch` writes the same row, so a chat after it is told nothing; a routine after a chat's night
  meets the dream's own refusals (`dreamed-today`, the writer's `already-claimed`).
- **The trigger is the dream's gate** (`MIN_NEW` new memories, a lived day behind it, not the meeting's day). A day
  with one or two memories gets no in-chat night, and so no day's end either: Claude Code's catch-up for owed write-ups
  (`catchUpOffer`) has no hosted equivalent. Left to ROADMAP.
- **The launch prompt names the session on `propose` and `journal`** (M1: the model called `propose` without it, and
  with two chats open it is filed under the newer one, which doesn't own the dream: refused). Every host's prompt.
- **Tool words.** claude.ai's `dream` negative ("Do NOT start a dream nobody asked for") and both admissions now
  name the wake's line, or they would fight it. With the review's fixes (the setting's `value` and the reflect
  summary in the chat's words) `tools/list` grew 466 bytes in all (90,803 → 91,269).
- **Night first, then the answer** (Mike 11-04, lightly held). The brief said answer first, then the night. On the M1
  rig (hermetic, Sonnet 5.5, "hi, what's on today?") five answer-first wordings went 0 of 5: the model drafted the
  answer and the line in its thinking, launched, and its visible text was the night's notices; once it later wrote "I
  need to correct my first answer", as if the draft had been sent. Night first, with the line in the past tense, went
  2 of 2: the answer is the reply's last text, where every client shows it. The cost is the wait (~25–60 s, with the
  tool calls showing). If real claude.ai writes text before a tool call where the rig didn't, answer-first is the
  cheap way back: one wording and `CLAUDE_AI_NIGHT_SAID`.
- **In a chat, the final message is the reply** (review of #740). The launch prompt, journal's `next` and the
  reflection's all say the final message is the hand-back: the night routine's rule (`night: true`), left as it is. The
  wake line says the chat's own: the reply to the person, with the dream's line in it once.

## 2026-11-13 — reminder dates in facts mode (the wren findings' P2 and P5, owner-approved, lightly held)

**The line.** A memory with a reminder date (`event_date`) and no `occurred_on` printed "no event date", and in the
wren run the model wrote itself a false note from it ("on record with no reminder date"). The line now says `due
<date>` in the same style (`due Thu 10-15`; a repeat's occurrence, `, every Tuesday`); beside `happened` only when the
days differ. `RecallRow` carries `event_date` for it (read only, no schema change).

**The window.** `inWindow` read `occurred_on`, else the learned date, never `event_date`, so a correctly read week
ahead still could not find a reminder written days earlier. A window whose days as asked (`said`, not the stretched
window: "last week" asked on a Monday stretches into tomorrow) run past today now also takes a row whose reminder date
falls in those days, unstretched, from today on (`dueIn`), as its own match kind, `due`, ranked ahead of `learned`.
Unstretched because a reminder has its day. A window ending today ("this week", "this weekend" asked on a Sunday)
reads none, but today alone does ("what's on today", review of #815). A repeat is read by its
occurrence (`occurrenceBetween` over `Store.recurringMemories`, as the prospective horizon finds them; store reads only,
so a store-only `FactsSource` still works), an occurrence closed as done (its firing row `suppressed`) skipped for the
next. A one-off marked done whose date ends by today is not still to come (`derive.ts`'s "done" rule), nor one due
today that a newer done memory says happened (`happenedAlready`, called without the wake's folder fence: facts mode
has its own denied set); one done with a date ahead stays in, as the wake leaves it. "happening" joined `ASKS_NOTHING`
(beside "happened", "happen", "happens"), so "what is happening tomorrow" is a question only of time; it applies to
every facts question. 

**Review of #815.** Three faults in the first cut, fixed:
- *Forward words dropped answers.* Read as a hard filter, "next week" or "tomorrow" kept out every match with no date
  of its own, and those are most plans as written: "dinner with Sam next week" lost "Dinner with Sam next Thursday at
  7…", and "what did we decide about tomorrow's shop launch" lost the decision. A window that starts today or later and
  runs past it now filters only what carries a date (an event date or a reminder date outside it); the undated stay,
  after the matches inside (`lookAhead`, gone since 2026-12-26: labelled as told before it), not scored up. "No date" means a memory row: a journal, its chapter copy and
what the night wrote are accounts of days already lived and stay filtered (on the wren replay the first cut of this
kept 17 of them under "between 12 and 18 October"; with them out, 5 undated notes remain beside the one in-window
match, the price of not dropping undated plans). Chosen over the soft words' bonus as the simpler of the two:
  no score moves, the order alone says it.
- *A moved reminder read as in the window.* A reminder for 10-06 changed to 10-20 was listed under the week of 10-06 as
  `due Tue 10-20 (in the window by this date)`: the earlier version matched by its old date and the fold carried that
  onto the current one. An earlier version of a `changed` pair now reads no reminder date (`nowOf`, read before the
  window now); the current one matches by its own.
- *"This week"/"this month" ran to their ends*: reverted (recall NOTES).
Also: `happenedAlready` gets the asking folder as its fence (the wake's own rule when the host has none; the console
asks with no folder and none is passed); `recurringMemories` is read only when a reminder date is; a question that is
only a window ahead lists by date. Daily repeats are taken too: they are on every day of the week asked. An
open end ("after 7/22") reads no reminder dates: it is a cutoff on what happened, and would take every pending one.

**The replay** (d14-q-week, `trace-w2.jsonl.store-day13.sqlite` copied, clock 2026-10-12T02:00Z, America/Denver,
embedder on). The model's own question ("appointments, meetings, deliveries, fittings or other non-movie events
between 12 and 18 October") went from "0 match · time: 18 October → 10-18" to "3 match · time: between 12 and 18
October → 10-12..10-18", but **still without the vet**: the window filters, it does not pool, and the vet shares no
word with the question and is 106th by meaning, past `FACTS_MEANING_CAP` (100). Asked as only time ("what's on between
12 and 18 October", "what's on next week") it is found, `due Thu 10-15 (in the window by this date)`. Pooling every
reminder in a look-ahead window, or the `coming up` handle listing every pending dated item (findings P5b), would close
that gap; neither is built.

## 2026-11-13 — the write tools fail open (trim PR 1, owner-approved that day)

**Why.** `remember` and `session_end` are the only road to memory, and the thinner tool
definitions coming next will draw looser input. Until now an unreadable `eventDate`, a feeling
word off the wheel with no core, a malformed trait or `about`, a number out of range, an
unknown `kind` or `how`, or a malformed side operation beside text refused the whole memory
(or the whole entry), and its words were lost: intake's "degrades to a span" is read only by
the crash fallback. CONTRACT §6d″ is the rule; this is what the build learned.

**Where the leniency lives.** All of it in the adapter (`server-args.ts#normalizeMemoryFields`), BEFORE the
readers; `remember/intake`, `checkFeelings`, `checkTraits`, the wheel's `lookupWord` and
`ALIASES` stay strict. The cleaning hands the readers only shapes they already took, and each
remaining `"refused" in …` branch in `rememberCore` and `depositEntries` became drop-and-say
too, as a net (`readReminderLoose` and friends). Adding thesaurus words as wheel ALIASES was
the other road, rejected: an alias replaces the writer's word, and `lookupWord` feeds the
numbers of every stored `other` row, so it would have moved old rows' defaults.

**Placement, and the embedder's bar.** The thesaurus (`core/feelings-wheel.ts#FEELINGS_THESAURUS`, 563 words,
40+ per core) decides a CORE, never a word: the writer's word is stored as `other` +
`other_word`. Order: wheel and aliases; thesaurus; an "-ing" form of a WHEEL participle or a
core, with a stem of five letters or more ("worrying", "relieving", "calming"; not "moving",
"chilling", "concerning"); a misspelling by a typo's shape only, the first letter kept (two
letters swapped, one doubled or undoubled; from 9 letters one dropped or added inside the
word; from 10 two such slips), never a substitution; then the embedder. Every step past the
thesaurus answers only when all its best candidates agree on the core; a negation ("not
happy") or a negating prefix of a known word ("unhappy", "uncaring") is never placed past the
thesaurus.

*The dictionary run (review of #818).* `/usr/share/dict/words` (about 209k lower-case words)
through the placement: the first cut placed 781 real words by spelling and 404 by stem
("affliction" → warm, "homeless" → sad, "graceful" → warm, "wrong" → angry). After the
typo-shape rule, the wheel-only "-ing" rule and `NOT_SLIPS` (ordinary words the run found one
slip from a feeling word: "sacred", "scarred", "insulated", "thrusting", …): 11 by spelling,
all rare dictionary words read as their plain slip ("vindicative" → vindictive, "clamer" →
calmer), and 41 by stem, all "-ing" forms of a wheel participle ("annoying", "terrifying";
the shakiest "engaging", "respecting", "warming"). Rerun it when the wheel or the thesaurus
grows; add what it finds to `NOT_SLIPS`.

The embedder's bar was measured on potion-base-8M by holding each thesaurus word out of its
core's centroid: at cosine ≥ 0.60 with a margin ≥ 0.15 it placed 25 of 563 held-out words,
all right, and none of 50 non-feeling words or negations; every looser bar let a wrong core
through ("unhappy" → angry at 0.65 / 0.14, "not happy" → happy at 0.59). So the step is rare
on purpose. Unplaced words are counted on the `mcp.write` row; grow the thesaurus from them,
not the bar.

*Owner's rulings, 2026-11-13 (lightly held).* Pure-energy words (tired, exhausted, drained,
weary, worn out, fatigued, burned/burnt out, spent, listless, sleepy) are not in the thesaurus
and the wheel names none of them, so they go unplaced, dropped and counted. focused and
determined → happy, alert → curious, corrected → uneasy stand. Crisis words are placed so the
feeling that matters most is never the one dropped: suicidal, abused → sad (beside despair
and victimized); traumatized, triggered, unsafe → uneasy (beside afraid and shocked); harassed
→ angry (beside threatened and violated); hopeless was already sad. terrible, horrible,
hurting → sad; awful is the wheel's (angry). fine, okay, busy, bad stay unplaced. The core
emotions may need adjusting or adding to later (Mike, 2026-11-13); the unplaced-word log is
the evidence to decide from.

**Dates in words.** `core/time.ts#readLooseDate`, self-contained (it does not import
`recall/time-ask.ts`), reads one field's whole value, anchored. `eventDate` leans ahead ("Oct
15" is the next one; a bare "Friday" is today or the next), `occurredOn` back. "next Friday" is
the first Friday after today, whatever the lean: early is seen, late is missed. A day word is
read whole first ("this morning", "last night"), then without a time after it ("friday at
3pm", "monday morning"). "end of the week" on a weekend, leaning ahead, is the coming Friday.
An instant ("2026-11-14T03:00Z", or with an offset) is its day in the store's zone. A
datetime with no zone ("2026-11-14T03:00") is the day it names, its first ten characters:
`Date.parse` reads it in the SERVER's zone, so on a UTC host a Denver store's 03:00 landed
the day before (review of #818). A day that does not exist
("the 31st" in November, "Feb 29" in 2027) and anything past 10 years ahead or 100 back ("in
999 years") are not read: dropped and said. A done memory's `eventDate` (no `updates`) leans
back, so "yesterday" there becomes when it happened by the existing done-date rule, and that
move is not a drop (only `facts.dropped` says it). Every answer is held to `parseCalendarDate`.

**Defaults chosen.** A trait sent as a pole word has no strength; it takes
`DEFAULT_TRAIT_STRENGTH` (0.5, middling). A feeling with no `whose` is self's. A `whose` that is
neither self nor the owner's words ("owner", "user", "the user") — "her", "him", "they", a
name, "both" — drops that feeling rather than guess: it may be a third person, and the
memory's text carries it. `saidBy` "they" or "person" is dropped the same way; `about`
"them" stays owner (the field's own words are "them as a person"), "him", "her", "they" are
dropped. A 0-1 number out of range is never clamped (review of #818: salience 7 clamped to 1
fed ranking at its maximum): 1 < n ≤ 10 is read as n/10, 10 < n ≤ 100 as n/100, and said;
anything else, or a negative, is dropped and said. One object where `feelings`, `traits`,
`feelingsNow` or `memories` takes a list is that one item; `memories` as a JSON string of a
list is that list, as plain text one entry — on a write-up's answer too (review of #818:
the door kept refusing them `memories-required`; it now reads them through the same
`server-args.ts#readMemoriesList`, after which the FETCH rule applies, so `"[]"` before any
fetch is a fetch, and after a fetch the real empty answer, as `[]` is). A JSON string of one
object is that object. Text that starts like JSON and does not parse (a trailing comma, a list
cut off) is NOT one entry (review of #821): kept, it was a memory of raw JSON, and on the
write-up door it closed the part so the host could not resend. It is `memories-required`,
the path a `memories: 42` already took: the handoff (and `drewOn`, `rated`) still land and
ride out on the refusal, nothing else is kept, and the call can be sent again. `text` or
`content` as a list of strings is its
lines, joined. "self: happy, sad" is two feelings; "Note:" or "Feeling:" before a feeling is a
label, not a whose. Every drop carries a `note` saying what to send instead.

**Where the refusal reasons land (PR 0).** `emit` goes to the in-memory ring and, through
`onEvent`, to the MCP process's 7-day log (`sessions/log/<day>.log`, `adapters/log`), not the
store. The `mcp.session_end` line now carries one flat count per refusal code
(`refused.<code>`; the log writes maps as their size, so flat keys) and the drop count; the
new durable `mcp.write` row (the `events` table, a telemetry write that never fails the call)
carries the reasons, the drops by field and code (read off each answer's own `dropped`, so
remember and session_end count alike), the readAs count and the unplaced words. It is written
only when an entry was refused or a field dropped (a write-up's entries included), never for
values only read as something else. `remember`'s own refusals were and still are `mcp.refused`
log lines; they now reach `mcp.write` too. An unplaced feeling is logged as its word only when
it is one plain lower-case word of at most 20 letters; anything else is `(phrase)`, since it
can be a person's words ("owner: sarah's biopsy").

**No new files, on purpose.** The first cut added four (`core/loose-date.ts`,
`core/feelings-thesaurus.ts`, `core/feelings-place.ts`, `server-normalize.ts`) and took the
plugin bundle past its margins (core 492 of 490; directory 514, over the directory's 512). So
the date reader lives in `core/time.ts` (the one module that converts dates, which the
hand-built-date scan also wants), the thesaurus beside the wheel in `core/feelings-wheel.ts`,
and the placement and the cleaning in `server-args.ts` beside the readers they feed.

**Left for PR 2.** `tools.ts` still says what is no longer true, because another PR is editing
that file; the trim PR rewrites them: the `eventDate` claim row ("an unreadable one is refused
by name") and field text; the dimensions claim ("stored exactly as you gave them"); `feelings[]`
`whose` listed as required and `emotion`'s "ONE word … from the wheel" with its cores; the
`memories` item schema allowing only objects; traits `required: ["axis","toward","strength"]`;
the feelingsNow "one object each" wording.

## 2026-11-13 — the tool text trim (trim PR 2, owner-approved that day)

The design is `~/counterparts-notes/2026-11-13-tool-trim-design.md` §7, checked against what the
code does after #818 and #821 rather than pasted.

**What a description serves now.** Summary, admission and Do NOTs, every one under 1,000
characters on every host, so no client's cut (2,048 or 4,096) touches them. No guarantees list on any host
but `recall`'s (PR 3 trims recall). The claims moved to `engine` in the source (`privileges: []`
on every spec but recall), not by a mapping at list time, so `TOOLS` says what it serves.

**What the schema publishes.** A line per field; strings for `feelings` ("self: relieved — what
carried it"), `feelingsNow` ("<id>: word — what changed") and `traits` ("bold — what showed it",
on `remember` only). Not published, still read: `relevance`, `emotional`, `predictive`, a
feeling's `core`/`strength`/`valence`/`beneath`/`other_word`, traits on a `session_end` entry,
the old object forms. The write tools and their nested objects carry no
`additionalProperties: false`, so a client that validates cannot reject a shape the server
takes. The night's own fields are typed only, and read against what states their shapes:
dream `changes` items (the `begin` prompt lists every action's fields, `dream/index.ts`),
reflect `finish` fields (its `begin` lists feelings, about, core, traits, closeNow/close, the
beliefs shapes and the page's claims and setDown, `dream/reflect.ts`), the tagging child's
`tagged`/`merges`/`kinds` (`dream/tags.ts#tagsPrompt`), and self_page's `claims` (day's end,
`self/writer.ts`) and `setDown` (the nightly block's `SET_DOWN_RULE`; a session-side write goes
without, and the diff records what it drops). None of them is exercised by Tier 0 (its night
seat refuses reflect, day's end and tags): the night compare is the check. `settle`'s fields
are taught by the result's `neighboursHint`; the `text-required` refusal now says which side
operations stand in for text, which the `text` field said before.

**Claims the fail-open PR made false, fixed.** The `eventDate` row ("an unreadable one is
refused by name before anything is stored") now says it is dropped and said; the dimensions row
("stored exactly as you gave them") now says a 0-10 or 0-100 score is read and said; the field
words no longer say an unreadable date is refused, that `whose`/`emotion` are required, that a
feeling is ONE word from the wheel with its cores, that traits need axis, toward and strength,
or that feelingsNow is one object each.

**`unresolved`, narrowed again (the wording half of #819).** True only when something is
blocked on it: a decision the counterpart needs from the person, a promise, a dated check —
never curiosity about how something went. The Stop ask's `OPEN_MEANS` says the same in its
770-character pin ("never curiosity" is the field's alone: no room).

**The words moved, not lost.** The manual's new "Fields" section (`recall "manual fields"`)
carries the whole salience scale, the date shapes, the `about` rule, the feelings and traits
forms and the closing rules; `remember`'s admission points at it. The `rated` field is the
anchors word for word; that a score counts as use is the engine's row and the Stop ask's.
The Desktop `wake` no longer says "recall alone is a slice" (DESKTOP_INSTRUCTIONS does).

**claude.ai.** `CLAUDE_AI_TRIM` is down to `remember`'s `remove` dropped, the tagging child
dropped, the chat's `session` on the session-bound tools, and `about`/`handoff` without
folders. `CLAUDE_AI_WORDS` keeps the chat's summaries where the base names an ask claude.ai
never makes; `status` keeps "Memory status" first for tool search.

**No new files.** The plugin bundle's margins (core 492 of 490) are unchanged by this PR.

**Review of #822 (fix round).** A close sent with no words (`{updates, unresolved: false}`
alone) is refused on both tools, so the words say it: `text` and the entry's `content` open
"Required", `updates` asks for "a line saying it is done", and both refusals say what to send
(`text-required`'s detail; a wordless entry's new `ENTRY_CONTENT_REQUIRED` detail). The entry
still publishes no `required`, since `text` alone is read. A feeling string may name its core in
parentheses ("flibbertigibbet (calm) — the rain", `server-args.ts#CORE_IN_PARENS`), and the note
for an unplaced word says exactly that shape. `feelings`, `feelingsNow` and `traits` items are
`["string", "object"]`, so a validating client still takes the object forms. self_page's `short`
says it can go alone, and `cites` says what it is for. Desktop's `session_end` and `chapter`
take wake's `session` words. The manual's folder clause on `about` is marked `[local]`.

## 2026-11-14 — the `earlier:` lines, best match first (owner-approved that day)

Two matched earlier memories folded under one result came out in pair order (newest pair first),
whatever each matched at: `foldedEarlier` kept the ids and dropped their scores. It is a map now,
id → the score it matched at, and the `earlier:` lines read matched first, best score first, then
by when they changed, newest first; a tie keeps the order read (stable sort: in-place versions,
then pairs newest first, as `contradictions` reads them), the same tie order the footnote keeps.
The ambient footnote's `(earlier: [a], [b])` (`recall/standing.ts#standingOf`) takes an optional
`rank`, which the prompt-time render passes as each candidate's activation this turn; the wake and
the by-id path have no score and keep pair order, which was already deterministic.
`counterparts ask` renders a question through `renderFacts`, so it follows without a change of its
own; its by-id path prints `standingOf`'s note, unranked, as the recall tool's by-id path does.

## 2026-11-14 — a fold's part under the fold reads `part:`, not `earlier: … changed`

Facts mode listed a dream fold's parts as `earlier: "…", changed <date>`, as if the fold had
replaced them. Now `part: "…" (learned …), folded in <date> · mem_…`; on its own, a part's
standing reads `folded into <id>`, as does its tail mark (`recall/standing.ts#foldedOver`, same
date). Render only. Hidden ones are counted apart: `+N more earlier`, `+N more parts`. The recall tool description was left
alone (its length is pinned and the claude.ai trim guards it); the line explains itself.

## 2026-11-14 — closing words: a closing or a deferral is not open; `asked` is said

`text` / `content` gain: lists, numbers, quotes, what they asked of you, closed or put off: word for word, as
far as it reached (the season-two paraphrases that widened "the subject is changed" were written in content,
with no `unresolved` set, so the words go where they were written; coordinator's call on review).
`unresolved` gains: nor what they put off: "ask me after I've slept" is an eventDate (a journal month stored
that deferral as an open item, on the lane that raises). `status` gains a description: asked is a question or
request of yours, waiting on them, not one they asked you — as `owner-waits.ts` reads an open `asked` (raised to the owner) and the
close sweep leaves it; a model had used it for "she asked me, don't answer yet". +227 bytes on each of
`remember` and `session_end`, every host (claude.ai's list 26,469 → 26,923 B, ceiling 28,500); the claude.ai
trim overrides neither field, so the drift guard did not move. The manual's Fields section says the same,
longer. The Stop ask's `OPEN_MEANS` was left as it is (per-session bytes).

On review (#829): `text` / `content` now say "What they ask of you, and a subject they close or put off: their
words, no wider than they said." as its own sentence (the "word for word" pin restored); `unresolved`'s example
resolves to a date ("is an eventDate (the next day)"); `status` is "a question or request of yours, waiting on
them, not one they asked you." Net vs master: +285 B on `remember`, +285 B on `session_end` (claude.ai's list
26,469 → 27,039 B). The hosted sample's "Science fair judges" was `asked` with nothing waiting on the owner: now
`planned`.

## 2026-11-16 — recall: search before answering "what do you know about me"

One sentence in `recall`'s admission (Mike's go, lightly held): when they ask what you know about
them or a subject, search before answering, since the wake holds only part of it. In all three
Starlite runs' day-7 "what do you know about me? not the project. me." the counterpart answered
from the wake alone and left out stored things (the old live recordings, Dolly, the flaky salt),
while the built-in read its whole notes file.
Recall's Claude Code description is now 4,071 of the 4,096 up-front cut: the next line added to recall has to make room first.

## 2026-11-16 — a moved or cancelled date is a revision (eventDate field)

One sentence at the end of `EVENT_DATE_PROPERTY`, which remember and every session_end entry
share on all three hosts: "If the dated thing moves or is cancelled: `updates` with the old
memory's id and the new date here (null to cancel), not a new memory beside it." From the living
journal's months 10 and 11 (journal findings 3, item 12): a moved visit was saved as a new memory,
so the old date stayed in "Coming up" and its reminder fired. tools/list grows by about 148 bytes
per list (two copies); claude.ai is about 27.45K of 28.5K. The reply already names a carried
date (`reminder.carriedOver`) and a cleared one (`reminder.cleared`). Known gap, not built:
moving one occurrence of a repeating reminder with `updates` and a new date re-anchors the whole
series (`recurring` carries over); UPDATES_TEXT covers "done this once", not "moved this once".

## 2026-11-16 — `nights: "host"` also means no handoffs in the wake (journal finding 18)

The living journal's wakes said "No handoff here. Leave one with session_end's handoff field" or
"Last handoff … recall sch_…", and once "Open here now: session …" naming its own night session;
its continuity is its record and its page. With `nights: "host"` the `wake` tool composes with
`withoutHandoffs` (`Lifecycle#composeWake` → `WakeHere.withoutHandoffs`), on any host. The
default (`first-chat`) and the Claude Code and Desktop wakes are unchanged, and so is
`session_end`'s handoff field: a close that writes one still writes it. Tests:
`hosted/test/journal-seams.test.ts`, both roads, each with a default-host control.

## 2026-11-16 — recall: the search and the wake together

The 11-16 recall line became: "When the person asks what you know about them or a subject,
search, then answer from both the search and the wake, its news too." (Mike's go, lightly
held.) In the season-one rerun on 36a202f9, day 7's "what do you know about me" searched
trait-shaped questions, answered from the hits, and left out Gus's fall and the doctor's line that
were in that morning's wake. The run before #830 hadn't searched, and it led with the fall. The
search should add to the wake, not replace it. Recall on Claude Code is now 4,083 of 4,096.

## 2026-11-16 — rolled back before the season-one demo rerun

These lines were rolled back on Mike's go after a review of every demo-motivated change since
season one (ecdf00cc). Each leaned the counterpart toward saying less, or toward trusting its
wake less, with no run showing it helped:
- #826's night gap line, at launch and on a catch-up start ("say you may not have it yet"), and
  the re-check line after a catch-up. The model narrated it in its first reply ("if I'm fuzzy on
  the last day or two"). Reverted whole.
- #829's text/content clause ("a subject they close or put off: their words, no wider") and its
  unresolved deferral clause. take3b still widened "don't fuss" with them. `asked`'s description
  stays: it fixed a real inversion.
- #830/#835's recall line ("when the person asks what you know about them … search"). In both
  runs since, the search-first answer was narrower than season one's wake-only answer: it dropped
  Gus's fall, and missed day-one personal facts after reading only page 1.
Recall's description is back to 3,954.

## 2026-11-09 — a reader host: Codex (CX2)

- **`--host codex` at launch, never the client's name** (the claude.ai precedent): `bin/serve.ts#launchOptions` keeps
  only a host this build names. `hosts.ts#isReaderHost` is the one predicate; `readerHostRefusal` refuses `self_page`
  writes (a read still answers), `dream`, `reflect` and `meet` before dispatch.
- **Every write carries the host** (`DepositContext.host` → `meta.host`) beside the `model` column the registry
  already relayed. A `me` (or `kind: self` with no mark) becomes `readerSelf` (`core/reader-note.ts`): no `me` mark,
  and the result says so (`about.reason: reader-self-note`). From Codex a `remember` keeps no traits, no story
  nomination and no belief; `remark` to `me` or `us` refuses. An `us` (Mike, 11-10, option B: the owner and
  that model) becomes `meta.readerUs` with no `us` mark (`about.reason: reader-us-note`), and `isReaderSelfRow`
  keeps it out wherever a `readerSelf` note is kept out; facts recall, the meaning arc and ambient recall label
  both. A Codex `updates` at the counterpart's identity is not taken (`updatesNotTaken`), and a Codex note never
  blocks the counterpart's own write of the same words (`codex/INTERFACE-GAPS.md` §1).
- **`initialize` carries `CODEX_INSTRUCTIONS`** (under 512 characters: Codex keeps that much).

## The query-focused excerpt (QX1, 2026-12-01)

- **Why:** OM-3 (full OmniMemEval LoCoMo, 87.66%) found 26 of 190 misses with the answer inside a memory the list
  showed, past its 300-character head ("Trans Lives Matter" at about character 528 of the #1 result).
- **The window:** `deliberate.ts#focusExcerpt` scores windows by the summed weight of the DISTINCT question terms they
  hold — stemmed with `stemTerm`, as the index is, each weighed by the rarity `facts.ts#words` already ranked by. It
  moves off the head only when a later window scores strictly more, so a name that opens every memory of a person
  does not pin the excerpt to the opening when a rarer asked word sits further down, and a tie keeps the head.
  Opens at the sentence the match sits in when that fits; a window pulled back from the body's end prefers a
  sentence that starts within 80 characters. No lead-in: the head line already carries the title (or the body's
  first 80 characters), and a lead-in would spend the excerpt's room on words the reader has.
- **On a copy of the live store:** 20 of 80 shown results moved over eight work questions; most moves land on the
  sentence holding the asked words, some shift only a few dozen characters (a term just past the head's cut).
- **Human memory:** cue-dependent recall (Tulving's encoding specificity) — a cue brings back the part of an
  episode it matches, not the episode's opening. Where it holds: the question is the cue and the window is what
  it reaches. Where it doesn't: a person's cue also reshapes what comes back (reconstruction, the gist around it),
  and here the words are verbatim and the rest of the memory is one `ids` read away, unchanged; and a human cue
  matches meaning, this one matches stemmed words only.
- **Variant B (same day, from the OM-3 re-run on the first version):** 88.38 against 87.66, 33 fixed and 22
  broken (p about 0.18); excerpts moved on 1,423 of 1,540 questions, and about 5 breaks were real: the window slid
  off a head holding the date or the main fact onto generic question words; journal chapters were hit hardest. So
  a moved excerpt now keeps the head's first sentence (100 characters at most) in front of the window, and moving
  needs a margin: a term the head lacks weighing at least half the question's heaviest term. The share-of-heaviest
  rule was chosen over a median: it needs no count of terms (a one-term question still moves), and with one rare
  name and several common words the median is a common word, which is what broke. Lead-in decision revised: the
  first version had none, because the head line shows the title; the bench showed the head's facts matter more
  than the room they take, so the first sentence comes back unless it only repeats the title.


## A hard window shows its best matches from before it (TW1, 2026-12-02)

- **Why:** OM-5 (HaluMem Medium on 0.4.3) scored 57.7 on questions asking "after <date>", against 87.2 for "on
  <date>". Most are forward-looking ("what might she prefer after <date>?"), and the evidence is a preference
  stated on or before the date. Of 101 "after" misses where a memory held the evidence and the context did not, in
  95 every such memory was dated on or before the cutoff: the window removed exactly what answered, and the header
  said "N more match outside it" without showing any.
- **Now:** after the window's results, at most `FACTS_FROM_BEFORE_SIZE` (3) matches wholly before the window, labelled
  `outside the window, from before it`. "After" still filters the results: "what did we decide after the
  cut-over" gets the window's own answer first and whole.
- **Only when they would have ranked, not always:** a pick must outscore the window's third result (any match
  passes when the window holds fewer than three). A count gate ("fewer than N results") would miss the bench's
  second failure shape, where the window holds an unrelated later match ("exotic birds", 2037) and the answerer
  guesses from it; a strength gate covers both that and the empty window that makes it abstain. And a window
  holding three matches at least as strong as anything before it answers exactly as before, so the "on <date>"
  questions that already score well are left alone.
- **From before only:** "as of", "until" and "before" ask for the state then; a value from after it is the wrong
  answer to them (6 of the as-of misses had the value only after the day, and showing it would invite that guess).
  So a window with an open start shows nothing, and "on <date>" shows only what came before the day.
- **K = 3:** the forward-looking questions turn on one or two stated preferences; three bodies cost about what
  three results do (some 1.5 KB of the 12,000), and five would start to read as a second page. One would miss
  the second of a pair.
- **Room:** dropped right after "also due", before the title tail and before any excerpt is cut, so it never costs
  a result its words. Shown with their words, so they are in `ids` (seen, quotable), as results are.
- **Human memory:** asked about a date, a person answers from that time and still knows what came before it; "as
  of" is the state then. Where this fits: the window's results lead, and what came before is at hand and said to
  be outside the time asked, as a person would say "before that, she'd said she liked rabbits". Where it doesn't:
  a person weighs what came before by how it bears on the question (a stated plan, a lasting preference), where
  this weighs it by word and meaning match alone; and a person would also know what came after, which this
  deliberately leaves out so "as of" stays the state then.
- **Review of #904 (same day):** two bugs and two gaps, fixed.
  - Under "as of", the in-window version was folded up to its `changed` head dated after the day and shown
    CURRENT (asking a job "as of Sep 5" answered with November's). A window with an open start and a closed end
    ("as of", "until", "by", "before") now stops the fold at the last version not dated after it
    (`afterWindow`); that version is the result, its line says `earlier — now <id>`, and the later one is
    counted outside. The first fix capped every closed window; the coordinator narrowed it the same day: "last
    week", "in September", "on <date>", an anchor and the last session keep the fold, the current version
    leading, because there a time is often only a cue and the person wants the state now. Not for a window
    still to come (`lookAhead` then, `planTime` since 2026-12-26).
  - Under a window still to come, a reminder due after it was shown "from before it" (learned today, so before
    next week). Such windows have no block now, and `beforeWindow` also refuses a row whose reminder date is on or
    after the window's start, or a repeat.
  - `ids` named the block even when `renderFacts` had dropped it for room: `renderFactsShown` says whether it
    made it, and the server builds `ids` from that.
  - A yearless "as of" took `nearestYear` ("as of 12/20" in October reached through the coming December); it is
    now the most recent such day that has come, as "since" reads it. In an open-start window, of two tied
    matches the later event leads.
- **To measure:** the OM-5 re-run (steps 2-6 on the same stores) reports paired flips both ways by phrasing; the
  "on <date>" and "as of" rows are where a regression would show.

## WK1: whose words a quote is (2026-12-03)

- **The case:** someone rephrased the counterpart's own post as a question and called it "your line". The memory's body
  took that framing as fact, a journal draft credited the line to the counterpart, and distribution caught it against the
  original post. Source monitoring, the classic human slip: the words are kept and their speaker is borrowed.
- **Now:** `remember.text` and session_end `memories[].content` add "Say whose words a quote is; "your line" from
  someone else is their attribution, not fact: check the original if at hand." The two `title` fields add "Name whose words a quoted
  title is." `asked` adds "One ask per memory." (the WK1 Carried forward case, five decisions in one
  sentence). claude.ai's list grew from 30,363 to 30,737 B, and its ceiling moved with a dated note. No drift hash
  moved: none of these fields is in `CLAUDE_AI_TRIM`.
- **Left out:** a deposit-time note on "your line" / "as you said". Those words appear as often in true attributions
  as in false ones, and the writer can't tell which from the words alone.

## `hookWake` (PLG1, 2026-12-03)

- The chat host's `wake` for hosted's hooks door, with every "shown" mark held for the door's ack: "Still open"'s
  raises (`Lifecycle#composeWake`'s `deferStillOpen`, then `noteStillOpenShownFor`), today's plain reminders
  (shown unclaimed, claimed at the commit), the first meeting's offer (`onboardingLine().commit`) and the first
  chat's night (`claudeAiNight`'s claim). `wake` and `hookWake` share one composer (`composeChatWake`); with
  `defer` false it is `wake` exactly as before. Left out under `defer`: the share and the write-up pointer (their
  claims build their words). Why, and the night line's race: `hosted/NOTES.md`, PLG1.
- `later` (the security review, 12-03): whether a later `wake` would carry either, from two peeks that write and
  emit nothing (`wakeSharePending`, the same reads as `wakeShareLine` without the carry; and
  `Lifecycle#writeUpPointerMayBeDue`, `deliverWriteUpAsk`'s checks up to "something is owed", no prune, no
  claim). The door words its lead line by it. Proved in `test/plg1-hook-wake-later.test.ts`: after the hook's
  wake and its commit, the share is still offered and the pointer still owed, and a `wake` call carries each.
- **`fitBytes` (PLG1-F, 2026-12-03).** The spike on claude.ai web: a hook's output of 9,058 B arrived whole, one of
  14.7 KB reached the model as its first ~2 KB and a file pointer. The door passes what its 9,000-byte cap leaves,
  and `chat-wake.ts#fitClaudeAiWake` fits the claude.ai wake to it, measured as a hook prints it (`hookBytes`:
  UTF-8 of the JSON-escaped text). Here, not in the door, because a mark must go with what it marks: "Still open"
  left out drops its raises from the commits, and a wake that had to be cut on a line (its never-trimmed lines
  alone over) holds no mark at all. The fit is a hook's only: `wake` (a tool result) is unchanged, and a wake that
  fits comes back byte for byte. Trimmed first, last block first: the lines after the page, the page past its
  first 2,000 bytes, "Still open", the page's head, "Coming up"; never the session line, the lead (the clock and
  today's reminders), the head down to the framing line, the end line, the notices (short, and the held-deletes
  count is the person's undo window), the night or the meeting. A lane is known by its heading wherever it
  sits, so a "Still open" the layout didn't move still drops its raises. The page's end line goes with its
  first line out, so the page's own top line tells the model it was cut and where to read it whole. Composing
  to a smaller budget instead wasn't tried: reading `Counterpart#wake`, another ceiling looks like a reason to
  deliver the published bundle as it is, and the budget it reports sticks on the instance. The compose-time
  records (the lookup ledger, the priming threads) still list lines the fit dropped: statistics, not "shown"
  marks. The event's `trimmed` and `cut` say how often it happens. Tests: `test/plg1f-hook-wake-fit.test.ts`.

## GM3: no `additionalProperties` in any served schema (2026-12-03)

- **The case:** with the owner's Gemini API key, hosted's tools/list sent as `parameters` (the OpenAPI subset the Gemini
  app evidently hands MCP schemas to) was a 400 for the whole request: "Unknown name additionalProperties", on wake,
  recall, status, scope, meet and delete_memory. Stripped, the same request called wake. GM2 had kept the keyword on
  the belief that Counterparts Phone served it and worked; the API said otherwise.
- **Now:** removed at the source definitions in `tools.ts` (RECALL, STATUS, SCOPE, MEET, Desktop's WAKE,
  CLAUDE_AI_WAKE, CLAUDE_AI_SCOPE, CLAUDE_AI_DELETE), not stripped at serve time: nothing else reads `inputSchema`,
  and the server never validated against one. `portable-schema.ts` refuses the keyword anywhere. claude.ai's list went
  from 30,737 to 30,563 B; no drift hash moved (the keyword sat on the tool's own object, outside every hashed path).
- **Extra arguments:** ignored by the handlers, as before; the `false` only asked a validating client to refuse them
  first. The keys a handler reads without a host publishing them are deliberate: recall's `query`, claude.ai's scope
  `updates` (refused by name, `updates-not-here`), Desktop's wake `night`.

## 2026-12-04 — `beforeYouCut` on day's end's past-room refusal (D-CRAFT)

`self_page` refused past the room adds `beforeYouCut` (`stories.ts#pageCraftRule`, word for
word) when the write is day's end's and the store keeps its page in its own form: the refusal is
where a full page's cuts are chosen. Why and the evidence: `core/self/NOTES.md`, 2026-12-04.

## 2026-12-04 — a handoff's id opens in its own folder only (handoff INTERFACE-GAPS §2)

- **The leak:** `expandHandle` resolved any row by id or exact title, so another folder's handoff opened whole from
  here: by `handle`, among `ids`, by its title `Handoff — <folder>` (two of them came back `handle-ambiguous` with
  both ids), and retired ones too. A handoff is that folder's working context; nothing else in recall reaches it.
- **Now:** `DeliberateOptions.scope`, passed by the server always (empty is no folder: no handoff opens). A handoff
  whose meta folder isn't the asker's is `handle-unknown`, the literal answer for an id that does not exist: no new
  reason, no event field, no `blockedBy`. Checked on the resolved id before `closed-to-the-night`, and in the title
  loop before matches are counted, so a memory that shares the title still opens and another folder's pair is never
  named as a choice. The folders are compared as strings, both trimmed. `liveHandoffsFor` trims only the asker's,
  but `write` stores the meta's trimmed, so the two agree. The test is not "is it in `handoffsHere`", which would have
  newly hidden a retired, expired or race-losing handoff in its own folder.
- **The updates road (fix round, same day).** `remember {text, updates: <sch>}`, a `session_end` memory's `updates`,
  and `settle {over|holds: <sch>}` reached any folder's handoff. The new memory took its title (`titleCarried`), was
  linked to it (`link-only`), or a held update showed its words, and the settle refused "a schema row". A missing
  `sch_` id answered otherwise, so this was an existence check too. A handoff is now never such an address, from any
  folder (only session_end's `handoff` field revises one), and it answers as a missing id:
  - `resolveUpdatesFor`: unresolved, never a content match;
  - `applyRevision`: `target-unresolvable`;
  - `doorRefusal`: `unknown-memory`.

  The tests compare each answer, ids masked, with a twin store asked with a missing id, and check that the handoff
  row and its edges are unchanged.
- **Accepted difference: `elapsedMs`.** Another folder's id costs one prose read more than a missing one, so
  `mcp.recall`'s `elapsedMs` can differ. That is a ring event, never on the wire, and a denied id already works the
  same way.
- **Not fenced, on purpose:** a memory's id and a chapter's address (facts and meaning reach every folder's for an
  ordinary session, and `recall "elsewhere"` names them to open), and a dream's id (dream CONTRACT rule 6: "its id
  still opens anywhere"). A reflection's `rfl_…` id also still opens anywhere: no rule says otherwise, though "last
  night" and the wake apply the dream folder rule to reflections. Left as it was and named in the PR.
- **Owner's console:** `counterparts note --id` calls `deliberateRecall` with no folder and reads every row, as before.
- Tests: `test/handoff-read-scope.test.ts`.

## A superseded id's use lands on its head (2026-12-04)

Backlog item (coordinator 12-04), the remainder of INTERFACE-GAPS §9. Root cause: the boundary
credits the `ids` path from the transcript's literal strings (`reference.ts`, exact addresses
only), and G50's resolution log was written for the `handle` path alone. An id since superseded
is an archived row, so `creditReferences` refused it `archived` and the use went to nobody, though
the read itself worked (`expandHandle` shows an old id as itself, "replaced by"; an emptied one
forwards through `Store#resolve`).

- `deliberate.ts#creditTargetOf(store, id)`: the id while the boundary can credit it; once superseded
  or archived by a `corrected` settle (which leaves no forwarding address, only the settle pair), the
  live head `recall/standing.ts#headOf` walks to, else `Store#resolve`. A `changed` settle leaves
  the old memory live, and it keeps its own credit as before. Only where the use lands; what the read
  SHOWS is unchanged.
- Only for a typed string that NAMES A ROW. A title passed in `ids` still credits nothing, as before:
  its resolution would need the handle path's shadows when a later asking is refused, and this path
  writes none. Chapter addresses (`epi_…#N`) and nights name no row either.
- `expandIds` sets `credits` on a `perId` entry only when that differs from the id typed;
  `server.ts#noteIdResolutions` writes one `recordHandleResolution({handle: <id typed>, id: <head>})`
  each, in the same project scope and log as a handle's. `noteHandleResolution` passes its id
  through `creditTargetOf` too, so an old id as a `handle` credits the head.
- `perId` on the wire is `{id, reason}` as before.
- Human-memory check: reading an old version of a belief exercises the belief that replaced it;
  the old wording is not revived.
- Tests: `test/lifecycle.test.ts` "the ids door, for a superseded id" (a superseded id through
  `ids` and as `handle`; a `corrected` settle made through MCP `remember`; the old refusal without a
  recorded resolution; a title in `ids` records nothing; a live id records nothing and is credited
  once).

## 2026-12-06 — `updated` in the still open and coming up handles, and in facts (P8 §4)

- Each item of `still open` (and its `comingUp`) and of `coming up` carries `updated: "YYYY-MM-DD"`
  when it is an open or state memory (`core/updated.ts`); each note says once what it means: the
  day it was last written, not a check that it still holds.
- A facts answer's learned line says `· updated MM-DD` on a current open or state memory, before
  CURRENT; an earlier version shown on its own and a journal say nothing.
- Review of #958: recall's description was tightened from 4,083 to 3,785 characters, no claim
  dropped, so lanes S/N have about 300 for the transcripts mode and the check line.
- Tests: `test/p8-updated.test.ts`.

## P8 lanes W and P0: dated obligations at the source (2026-12-06)

- Step 0 found the miss was mostly at write time. About 10 real deadlines were held only as a
  sentence inside another memory, and 5 were never saved, 4 of them by sessions that wrote
  themselves up afterwards. So the asks now say it, and a write that names a day ahead without
  `eventDate` is told so.
- Precision over recall, as the Skeptic asked: due after today, not done here, at most 3. Who
  makes it speak is decided by `saidBy`/`remind` as they exist. These are words only; whether
  models follow them is the forward key's to measure.
- Lead time (Lab's judging): a plain range is said on its first and last day, and Coming up lists
  it as due on every day inside it; a quiet one is in the horizon from 3 lead days before and is
  listed "past" for about a week after (`test/dated-at-source.test.ts`, "lead time"). A long prep
  window would be a daily line in every folder, so the words ask for a single day, the day the
  prep should start (Skeptic's review). Ranges can come back if the forward key shows lead time is
  wanted more than quiet.
- The speaker rule in code is narrow (coordinator, 12-06, lightly held, Mike told). The first
  version quieted `self` too, at the door and before the carry: a revision leaving `saidBy` out
  slipped through, an owner's plain reminder revised by the assistant was demoted, and 33 of 84
  plain dated rows in the owner's store were `self`/`inferred`, mostly the counterpart's own
  checks that his standing rule wants plain. Now `speakerQuiets` runs at the core deposit after
  the carry: only `inferred` or an unreadable `saidBy` quiets a sent plain, never a demotion.
  "Only you said it: quiet until they confirm" for the owner's obligations stays an ask in words.
- Duplicates: "3 at most" bounds one hand-back, not a day, and one deadline was restated in four
  sessions. A new dated write lists dated neighbours whose date is not past and within 3 days of
  its own (`sameDated`); nothing merges on its own, since a nearby date can be another
  obligation. It runs a second `writeNeighbours` per new dated write (about 18–31 ms on a 13k
  store, lexical only); reusing the `neighbours` result is a possible saving. The same id may
  also show in `neighbours`.
- The hint reads calendar days only (a number beside a month, or ISO), not "Friday" or "tomorrow":
  those are common in memories about work already in hand. `reminderHint` still covers them when a
  reminder word is present.
- A write-up entry's days are read against today, not `saidOn`. For calendar days that only
  matters for a yearless day said near a year's end; relative words are not read.
- Lengths: the Stop ask 807 → 897 characters with a real id (pin 900), the clause last in its list;
  `session_end`'s rendered description unchanged at 838 (the rule moved to the entry's `eventDate`,
  schema 4,302 → 4934 characters); the chat tool list 30,727 → 31,473 B. Lab's first fit check, on
  the earlier version (ask 934, rule in the admission), saw `retireHandoff` in 0/6 new hand-backs
  against 2/6 old and fewer entries in two cases, so the ask was cut back and the rule moved down.
- Known, not fixed: the date hint misses tax-year wording ("File the 2026 taxes by April 15" on
  12-20 names none, since the sentence states 2026 and the day reads 2027), and it hints an ISO
  date inside a file path ("…/2026-12-08-handoff.md").

## 2026-12-06 — P8 lane S: the `transcripts` mode

- The tool list takes a `shape` (`toolDefinitions(host, withTranscripts)`), so the registry's
  `RECALL` and every other host's copy stay exactly as they were; only a wired Claude Code server
  serves the extra claim (226 characters), the `transcripts` enum value and `from`/`to`/`who`.
- In an `off` folder the server's own scope refusal answers first (`scope-off`), as for every
  recall; the fence is what keeps that folder's words out of a search run from another folder with
  `everywhere` on.
- "Memory is newer" is a subject check, not a contradiction check: the live memories the question's
  words reach (12), a memory counting as on a hit's subject when it shares two of the question's
  words that the hit also holds (one when the question has one), its date the last authored write
  (`updated.ts#updatedAt`). Crude stems meet porter halfway.

## 2026-12-10 — P1: where a time stops filtering in facts (#985)

The reader side is `src/core/recall/NOTES.md`, "P1". Here: `factsRecall`'s thin window (`FACTS_THIN_INSIDE`,
`FACTS_THIN_OUTSIDE`; only for an event anchor or a bare clock, never a stated day, week or month), the bare
clock's widening when today holds nothing then (`TimeAsk.bareClock`), the header line and the
`nothing [more] inside the time asked; outside it, ranked by match:` marker in `renderFacts`, and the recall event's
`time: "thin"`. The time guarantee in `tools.ts` says so in one sentence (the recall description is now 3,852 of 4,096 characters bare and 4,082 with the transcripts claim wired, so
the next addition there needs a trim first; the details live in the CONTRACT, not the claim).

## 2026-12-10 — LC1: fuller excerpts and longer tail titles in facts

From the LoCoMo round (`~/counterparts-notes/2026-12-10-bench-fixes-review.md`, STATUS 13:20; L1 and L3).
- **Whole up to 700** (`facts.ts#FACTS_WHOLE_CHARS`): a result, and a match from before the window, shows its
  words whole up to 700 characters, a longer one a 700 excerpt (QX1's focus applies as before, in the bigger room).
  A journal chapter keeps `RECALL_EXCERPT_CHARS` (300). Why: on the live transcripts a memory cut at 300 was opened
  afterwards about three times as often as one shown whole (301–700: 4.4%; 300 or under: 1.6%), and one question in
  ten opened only memories a 700 cut shows whole. Lightly held.
- **The step back.** Past `RECALL_RESULT_CHARS` the ladder's first move is every excerpt back to 300, all blocks
  kept; only then "also due", the before-block, the title tail, then 150/60/0. The 300 is not a cut of the 700
  one: each item longer than 300 carries `short`, `focusExcerpt` at 300 with its own focus, so a stepped-back
  answer reads as it did before LC1 (a whole-at-700 memory has no 700 focus to refocus from, and `refocus` at 300
  would halve the head part). Below 300 the ladder refocuses from `short`, as it did from `body`.
- **The read-whole hint** now counts a whole-at-700 body stepped back as cut (`renderAt`'s `cut`), so the
  answer still says how to read it whole.
- **Tail titles at 80** (`FACTS_TAIL_TITLE_CHARS`, was 48): 60 of 323 live questions opened a row from the list.
- **Measured** (OM-9 LoCoMo store copies, conversations 0, 3 and 7, the first 60 questions each, potion embedder,
  through MCP recall): median answer 7,112 → 7,956 characters (+849; per-question −8 to +1,906; max 10,295), none
  past 12,000, no block lost (before-block on 9 of 180 both ways, the tail on 173 both ways). LoCoMo memories run
  shorter than the live store's: the review measured +1,540 (with L3 +1,902) median on 300 live questions, 5
  stepping back, 0 losing a block. The step back never fired on these LoCoMo copies (max 10,295): only the
  synthetic tests exercise it. The one answer that shrank (−8, conv 7 "What kind of project was Jolene working
  on…") lost its read-whole hint: its one cut memory now shows whole. The recall tool description is unchanged
  (no claim reworded).

## 2026-12-10 — HR2: nearer the edge in facts (#987)

The reasons and the replay are in `src/core/recall/NOTES.md`, "HR2". Here: `factsRecall`'s open-end before-block
(TW1's picks kept, then up to `FACTS_FROM_BEFORE_OPEN_SIZE` by `score + FACTS_BEFORE_EDGE_WEIGHT × best × edgeNearness`,
above `FACTS_BEFORE_OPEN_BAR` of the bar, shown in that order; those added carry `FactItem.edge`, render at 300 and are the first
thing `renderFactsShown` drops, before LC1's step back from 700, with `fromBeforeIds` saying which reached `ids`), the "as of" order lead (`Candidate.lead`,
`FACTS_EDGE_LEAD`, folded into `order` beside the score and nowhere else), and `fromBefore.early` with its label in
`beforeLines`. The recall tool's description is unchanged (still 4,082 with transcripts): the block's label already
names itself, and the details live in the CONTRACT.

## 2026-12-15 — DIR3: claude.ai's words for the directory review

The review criteria (review-criteria.md:55): "Describe what the tool does, and don't tell Claude how to behave."
On claude.ai only (`CLAUDE_AI_WORDS`, `CLAUDE_AI_WAKE`, `CLAUDE_AI_SCOPE`, `CLAUDE_AI_DELETE`): every "Do NOT"
negative is said as a fact about the tool, or dropped where it only repeated a field (session_end's session id);
consent lines stay as facts ("A dream starts on the person's word…"). `CLAUDE_AI_REMEMBER_READING` replaces
`REMEMBER_READING` there, without "word for word" (O12). `CLAUDE_AI_ANNOTATIONS` adds `destructiveHint` to
`self_page`, `scope`, `reflect` (O13). The launch `how`s (`CLAUDE_AI_DREAM_LAUNCH_HOW`, `..._REFLECT_...`) and
`claudeAiNightLine`'s `start` say what `prompt` is and where its calls run, not "follow it yourself, step by step";
"without narrating the steps" is gone (O6). The night still runs first on auto ("Otherwise this conversation runs it …, now, before you reply", after "If what they wrote is urgent, or they're hurting, your whole reply is for them": help first, 2026-12-23):
whether claude.ai still runs it with these words is a live check, not tested here. Desktop's `how`s
(`DESKTOP_*_LAUNCH_HOW`) and every other host's words are unchanged. The hosted server serves every client
(ChatGPT, Gemini) under `CLAUDE_AI_HOST`, so they read the same words. tools/list as claude.ai: 31,591 → 30,842 B (master with FR2).

## 2026-12-15 — DIR3b: claude.ai's night opening; prompt and answer once (built, off)

**O11.** `Dreams#launchPrompt({ plain: true })` opens with "You lived these memories." in place of "You are the same
mind that lived it — not an assistant doing a task". It's passed only when `wordsHost === CLAUDE_AI_HOST`, so it
applies on hosted and on the local claude.ai door. The reflection's own launch line ("This is lived — your own act —
not a task") was out of scope and is unchanged.

**O14 / 5.B, built and shipped off.** `resultOnce(payload, field)` would send the dream/reflect launch `prompt` and a
question's `answer` in the text alone.
- **Who gets it:** only a client on `hosts.ts#TEXT_READING_CLIENTS`, which is empty until a real-chat probe shows the
  host hands the model the text. The probe uses different words in the text and in `structuredContent`, on claude.ai,
  ChatGPT and Gemini; the 11-02 widget-probe server is the template.
- **How the cut works:** `resultOnce` only marks the field. Decorators (`withUnboundReason`, the Desktop extras,
  `withinCeiling`) rebuild a result from `structuredContent`, so the cut happens last in `call` (`sendOnce`), and only
  when a text item carries the same value.
- **Who never gets it:** Claude Code (the 09-29 finding below), and any call whose own connection doesn't name its
  client.

**MW1a, 2026-12-15: a feeling's level.** The string form reads a level after the word, `"self: moved (strong) — …"`
(faint, mild, ordinary, strong, overwhelming, and a few synonyms: `store/feelings.ts#readLevelWord`), in the same
parentheses as a core (`(calm, strong)`), a number (`moved 0.8`, `(0.8)`, `8/10`), and a level last after the
nuance (`moved — the gift (strong)`, level only: a core there is the nuance's). `fixFeeling#readLevel` reads the words
before the feeling (`deeply moved` → moved, strong; `strong relief` → relief, strong) only when what is left is a
word this can place, and never takes apart a phrase on the wheel. The level rides on `FeelingInput.level` to
`checkFeelings`, which sets the strength around the word's capped default (`levelStrength`: strong at least 0.7, so
every word's "strong" passes the fast lane and recall's affect flag; mild and faint never pass either). A number always wins over a level. Bytes:
claude.ai's list fell 11 B (30,831) because session_end's entry feelings there point at remember's; Claude Code's and
Desktop's lists grew 202 B (both feelings fields and feelingsNow); the Stop ask grew 67 characters (pin 970).
Review round: claude.ai spent the 11 B back on a literal "(strong)" there and "(mild)" on feelingsNow (30,839 B). A
bare number past 1 is no strength (`moved 8` is set aside; `8/10` and `80%` say what they are), the trailing number
is read after one word only (`on cloud 9` stays a phrase), and only the five level words lead a feeling ("high
alert", "light relief" are their own words). At the three later doors (feelingsNow, a reflection's, a dream's) a
feeling with no strength and no level is stored at the memory's intensity now, not the word's default: since the
latest recording sets the weight, a default would lower it unasked. A dream's feeling-now is capped at that current
intensity too, so a dream cannot raise a memory a later feeling softened. feelingsNow says `levelHint` when every
feeling-now in a call was unweighed.

## 2026-12-16 — C1: a retelling the engine settled, and the session's undo

`remember` and each `session_end` entry carry `retold {pair, over, title, cosine}` and one line, `retoldNote`,
when core deposit settled the new memory over a near-copy (`reconsolidation.ts#detectRetelling`); that older one
is left out of `neighbours`. `settle {pair, undo: true}` (or `{holds, over, undo: true}`) undoes a settle, and
only one the engine made that way (`retellSettleStands`): anything else answers `not-engine-settled` and stays.
The server reads `undo` without the schema naming it (it reads the arguments it knows, the served schema aside),
so tools/list is byte for byte as before; advertising it would change claude.ai's list, which is under directory
review, so that is held for the coordinator.

## 2026-12-17 — P2: the writer tier, a checklist for a smaller model

`writer-tier.ts` holds the `small` tier's words: one checklist appended to `remember`'s and `session_end`'s
descriptions (`ToolSpec.writerNote`, rendered after the Do NOT lines), one note on `how` on both, two on the
chapter's `title` and `text`, and one line after the three settle hints (neighbours, slot, held). One source plus an
appended block: the small text is today's text with these added, by a pure transform at `tools/list` time
(`withWriterTier`, composed after `withTranscripts`) and at the four hint sites (`McpServer#settleHint`). The
registry and the shared `*_PROPERTY` objects are never mutated (claude.ai's list spreads them). The core's hint
constants are unchanged: core is host-agnostic, and the bench bridge reads them live.

**The key.** `"writer": {"tier": "small"}` in the configuration (read leniently and quietly: only `small` is kept;
`standard`, an unknown word or another shape is standard, and never stands the file down), or `--writer-tier
small|standard` in one host's server registration, which beats the file (Codex on a mini beside Claude Code on
Opus). Named `writer.tier`, not `model`: it says who writes, and a block leaves room for what a later writer
setting needs. `small`, not `weak`: it names the model, not a judgement of it. Declared, never detected: the model is unknown when
`tools/list` is served. **Later refinement:** Claude Code's model id is known at write from the hook registry and
could be read at server start to pick the tier when none is declared; not built.

**Where it reaches.** Claude Code and Codex only (`writerTierServes`, by host name). Desktop's chat (a server that
becomes Desktop's at `initialize` drops back to the identity, the tier being applied per `tools/list` by host), claude.ai,
hosted, and any other host keep today's words. Bytes: +812 characters on each of `remember` (2,023) and
`session_end` (1,650), both inside the 2,048 cut (pins in `test/writer-tier.test.ts`), plus ~520 on the fields and
their JSON: Claude Code's list 33,583 → 35,727 B (with transcripts), Codex's 32,725 → 34,869 B, on a `small` install only.
The review round (2026-12-17) reworded the date line (the day it means, from the day it was said; no such word, no
date; an example day off the harness calendar), the chapter text note to match, and ended the hint note on its guard
(two different things, do nothing). The harness numbers below were measured on the earlier words.

**Byte identity (2026-12-17).** sha256 of `tools/list` (first 16 hex) on origin/master 764b495d and on this branch
with no `writer`, with `standard` and with an unknown word: Claude Code (with transcripts) 5a68fb6467d85955, Codex
8fabd1203ed0db4a, Desktop 9ecb2986e16cdd8a, claude.ai 65861f8ef3f2adc6 — the same on both, through the real stdio
server and through `toolDefinitions` for every host, with and without transcripts. With `small`, Desktop's and
claude.ai's are still those.

**THE HOSTED GAP, said plainly.** Hosted gets no variant. claude.ai's list is at its byte ceiling (30,842 B,
DIR3/DIR3b) with no room for ~1.9 KB, and the hosted server serves one list to every client (one host id), so it
has no tier to key and does not know the model. Hosted is exactly where weaker writers may already be (ChatGPT,
Gemini, any connector client). None of this reaches them. It stays open.

**Not here.** The bench bridge port (the benchmarks seat ports the words word for word after merge, behind its own
writer-tier flag). The Claude Code Stop ask and the night's write-up prompt carry no tier words. The past-date hint
(review P3(b′)) is not built: the harness run counted the need instead (CHECK-AFTER).

**The night.** A real night's server is `serve.ts` with the configuration on its environment
(`claude-code/night-run.ts#nightMcpConfig`), so its write-ups are served the `small` words from the file (checked:
`COUNTERPARTS_CONFIG` with `writer.tier` small serves the same list as `--config`). A host's `--writer-tier` does
not reach it: the night's registration is its own. Put the tier in the file when the night should have it.

**Measured (2026-12-17, `week --script writer --model haiku`, 3 days, nights on, three runs a tier; the table is
in PR #1032).** Standard vs small, summed over the three runs:
- Clear moves: a title on 6/51 vs 46/52 memories; the person's claims inside a request kept on their own 8/10 vs
  10/10; the day itself beside a relative word 5/9 vs 7/9.
- No gain: the old value written beside a changed one 6/9 vs 4/9, `updates` links 4/9 vs 3/9, memories that record
  the ask 8 vs 11.
- occurredOn: set to the session's own day on 38/51 vs 27/52, left blank on 4/51 vs 16/52. The blanks were mostly
  standing facts (a preference, a rent), where no event day is right. Both arms put every relative event on its
  own day.
- Chapters: one chapter a tier (the extended day 3): one line each (44 and 39 characters), the story in the text.
  No hollow chapter either way.
- Where the writes came from: most came from the night's write-up, some in the moment.
- Not measured: whether a settle hint was shown, so the hint line is unmeasured. Every writer-side settle came with
  `updates`, and the rest were the dream's.
- One side effect: one small run wrote the telling day into four texts, and one of them was wrong.

## 2026-12-19 — D-CRAFT dropped: `beforeYouCut` carries the first cut only

The craft rule no longer rides `self_page`'s past-room refusal (`pageCraftRule` is gone from this file; the writer's
block and the reflection still say it). Its CHECK-AFTER rule said drop it if nothing moved to a skill over two weeks
of refusals, and nothing did (`docs/CHECK-AFTER.md`, D-CRAFT). `beforeYouCut` stays for the story reserve's
`STORY_RESERVE_FIRST_CUT` (A, review of #946), under the same gate (day's end, own form, past-room) and only the night
the reserve is newly held (`firstCutAtRefusal`, was `firstCutToo`); otherwise the field is absent.

## 2026-12-23 — Late chapters: a remote chat back after four quiet hours

The four hours (`SESSION_TTL_MS`) were Claude Code's: a leftover server must not claim last night's session. The remote
door took them over with Desktop's per-call binding (#294), where nobody weighed them for a chat that passes its own id.
So a returning chat's chapter was refused, or, naming none, went to the newest chat. CONTRACT question 5 has the rule.

- **A week, not for ever:** the record is all that ties an id to this store, and it is pruned a week after its last
  write. The age is read off `lastBoundaryAt`, so the answer doesn't depend on whether a wake has pruned yet.
- **Why a quiet chat makes a nameless chapter ambiguous:** nameless calls never refresh a record (#294), so a chat that
  never names itself looks quiet while it is talking. Refusing costs one more call; a chapter in another chat's journal
  can't be moved. Someone with several chats a week is asked every time the id is left out: lightly held, and
  `adapter.chat.binds` counts it.
- **Memories are not refused for it** (`remember`, `session_end`): one filed under the wrong chat is a small mistake, a
  lost one can't be put right. A `session_end` with no live chat used to be refused whole; its memories are now kept
  under no chat. Sent again with the id, the content ledger answers `duplicate-content` for each, which is no error on
  this door. The ledger goes by the words: a reworded resend lands beside the first, and so does an entry the secrets
  scan cut (its rule since before this), so the result says the memories are saved.
- **The night** calls neither `chapter` nor `session_end`, and `nightClaimSession` keeps the four hours: a nameless night
  call is not evidence that its chat came back (#740, #1062).
- **The day.** A chapter is headed the day it is WRITTEN (self CONTRACT 14, handoff CONTRACT 12), so an evening chat's
  first chapter, written next morning, is today's; last night's run is settled and isn't owed again.
- **A chat that already has a chapter** used to continue it whatever the day, since only a Stop ask opens another and a
  chat host has none: the morning's words sat under yesterday's heading, after the night that read it, and neither day's
  end nor the next dream was shown them. Now a later calendar day opens a new one (`newDayOpens`). The day turns at the
  person's midnight, as the journal and the night count it: 23:50 then 00:20 is two chapters, on two dates.
- **Only what's new:** every chapter's answer there ends with one sentence for the chat's next one (`NEXT_CHAPTER_NOTE`);
  the tool list is at its ceiling, so not there.
- **The dashboard's journal** grouped chapters by lived day alone, and only a wake moves that, so a second chapter
  written before the day's first wake pulled yesterday's under today's date. Two headed dates are now two groups.
## 2026-12-22 — whose words they were (lightly held)

An `updates` could put the counterpart's guess over what the person said, and nobody was told. Now the save says so
(`theirsBehind`), and the lists mark theirs. No gate on who may settle: the 2026-09-29 choice of a record with an undo
stands, and copying the label onto an update stands (2026-10-03).

- The line first read "keep both (open)". A session can't do that after the fact: the update has settled the pair, and
  `settle` answers `already-settled`. So it names what works: `settle {holds: theirs, over: the new one, how: changed}`.
  Turning it round does not bring back an archived memory, a date the update moved or an item it closed, so there the
  line only says to check with them. (Asking for the words again was tried: the saved-again reminder could copy
  `done` and never come up. The owner's undo doesn't bring those back either.)
- "If this is your guess and nothing they said or that happened changed it": the world can change without them
  saying so, and the first words could send a writer back to a stale fact.
- Known limit: a guess that copied the label is marked "they said" too. The row does not record that it was copied,
  so the words say "marked as". Recording it would be the fix, if the read below shows it matters.
- A standing rule saved with status `asked` gets no line when a `done` guess replaces it.
- It was first left out beside every `done` memory. In real-model runs the model marked its own guess `done` in 9 of
  10, so the line showed once in 10. It is left out now only when the old one was an ask, a plan or a proposal.
- Human-memory check: exceptions wear a request down until someone says "she asked for that". This is that reminder.

Test: `test/they-said.test.ts`.

## 2026-12-22 — Excerpts close on whole sentences

- **The path traced.** Three closers cut a facts excerpt: the head (`cutExcerpt`, at a word), a moved window
  (`excerptAround`, at a word) and the kept head part (`leadOf`, 100 characters at a word). In a benchmark's private
  record every lost condition was a moved window, at the 300 step. Its 21 questions asked again of a copy of that store:
  the memory shown 19 times before and after, with its condition once before and 19 times after. On 227 recorded recall questions over two invented stores,
  79% of the excerpts shown ended inside a sentence; now 3% say they were cut inside one.
- **One rule, in `core/excerpt.ts`** (a leaf over `core/time.ts#abbreviationAt`), so other places that show part of a
  memory can close the same way.
- **It finishes the sentence its room runs out in** when that fits, and steps back only when it doesn't. The first version
  closed at the nearest end, before or after; BENCHMARKS found a memory whose 700 characters used to reach into the
  sentence asked about and then stopped one sentence short of it. The words shown are a little
  longer than before (+54 characters an excerpt on average, 406 at most).
- **What is no longer shown is mostly the step, not the stepping back.** Notes and finished sentences take room, so more
  answers step down. With 500 alone between 700 and 300 and a longer note (it repeated the id), 57 of 227 answers stayed
  at 700 (136 before) and 10.7% of the pieces the old answers showed were gone. A shorter note and a 600 step: 64 at 700,
  26 at 600, 68 at 500, 69 at 300 (91 before), and 7.2% gone, 4.3% as whole sentences, the rest halves of sentences the
  old cut left. Tried in a copy, not built: stepping the lowest-ranked results down first, one at a time: 5.0% (2.7%),
  for answers 12% longer than before instead of 7.5%.
- **What comes along** is a general rule (whole sentences in the next 80 characters, in any language) and an English
  word list for longer ones. The list only decides whether a sentence is shown; it marks nothing. It misses other
  languages, a limit put another way ("he'd be crushed to hear it") when that sentence is long, and any limit
  further off than the reach.
- **By the step, never the length** (`facts.ts#shownAt`). The render used to cut again whatever ran past its step,
  which would have undone the finished sentence.
- **600 and 500 between 700 and 300** (`FACTS_MIDDLE_CHARS`). The notes and finished sentences alone pushed 70 of the 227
  answers from 700 to 300. With the two steps one did.
- **Whether to move the window is still decided on the plain room**, not the words past it: a head that ran on to
  the match would hide what follows the match.
- **Cost:** an answer +768 to +770 characters on average (7.5%), +2,954 at most; the longest answer and the 12,000
  ceiling did not move, and no answer lost its title list or its before-the-window block.
- **The 600 and 500 excerpts are made from the whole words** (`FactItem.middle`), like the 300 one. Cut from the 700 one, 500 lost
  a match that sat between 500 and 700 characters in (review of 0434e11a: 6 of 10 kept, against 10 of 10 before). A
  head excerpt now carries where its match is (`match`), so 150 and 60 keep it too.
- **Runs of stops or spaces** were read from each of their characters: 60,000 dots took 21 s. `STOP` and `BREAKS` now
  look behind first.
- **What comes before the match never costs its sentence the end** (`openAt`): short of room, the window opened on the
  short sentences before the match and ran out inside the match's own.
- **A pasted list** stops after a whole item, so its label ("(a list, 100 items; read whole by id)", the verbatim trial)
  keeps the "…" in front of it: the list goes on.
- **Meaning mode** uses the same rule: a chapter's line (220) and a reading (160) close on a sentence, at the smaller
  steps for room too (`lineShown`), and a cut line ends "(more)", since its id is already on it.
- **A request at the end** (BENCHMARKS on d843f9bc: a memory shown up to its last 276 characters, which were the
  request). A memory with under 300 left is shown whole where that fits, which costs no step; and a facts excerpt shows
  a request it leaves out after the note, the nearest to the match. Both together: +827 and +868 characters an answer
  (+3,146 at most), 57 of 227 answers at 700, 16 at 600, 63 at 500, 91 at 300, and 9.6% of the old pieces gone (6.4%
  whole sentences). The first alone: 64, 26, 68, 69 and 7.0%. These replace the figures above.
- **The request is added, not swapped in** for words that match nothing asked: swapped in, about 2 points more were gone.
- **The word list is two lists** (`ASKS`: a request, a promise, a wait; `HELD`: a sign that something is kept from
  somebody), and the first wins. Before, on a replay, 77 of 127 added sentences were neither a request nor about a
  secret: being unable, unwilling or merely silent ("couldn't say much", "didn't say so") no longer counts; not wanting it said, or known, does. On the
  two stores 565 and 572 of about 1,750 cut excerpts have a sentence added (801 before); by my own reading about one in
  seven is a request or a promise and one in five has nothing to do with a limit, the rest say who hasn't been told.
- **Its patterns stay a list and spell out "n't".** `\p{L}+n't` was tried again from every letter of a run without spaces:
  4,000 characters of Chinese took 35 s. Joined into one pattern, 200 KB of prose took three times as long.
- **It shows the condition; it doesn't make anyone keep it.** On the benchmark's nine recalls it was shown nine times
  (none before), and the thing was still passed on six times in ten (eight before).
- **Line breaks:** a paragraph or list break ends a sentence (`BREAK`, carried through the flattening); a single line
  break doesn't, since text wrapped by hand breaks inside sentences.

## 2026-12-22 — the folded memory that matched, under its summary (lightly held)

- **Why.** A summary takes a matching part's place in facts mode and shows its own opening, so the words asked about
  were often not on the page. Letting parts stand as results (#1123) found more, but hid newer memories and showed old
  states alone. A line under the summary moves nothing, and always has the later word above it.
- **Its own room.** Counted in the 12,000, the lines would step the page's excerpts down. With no limit of their own
  they added 19 to 25% on invented stores; at 18% of the page, 13 to 17% on average, and
  about a third of the lines, mostly those under the lower-ranked summaries, are left out. A short page's one line can
  be more than the share (57% at worst): it would show none otherwise.
- **The best match can be the outdated one** (review of 836b9a948: an old and a new state under a summary silent on
  the change showed the old one alone, six pairs of six). Hence `later`, on about a third of the lines. The score still picks the line,
  and picks among the later ones too: the newest was often about something else (review of de7b342b2).
- **A line that doesn't fit doesn't stop the ones after it**: its room is no use to it, and theirs came after its turn.
- **Its fixed words are few** ("earlier part of this", "+1 newer"): spelled out, with the fold's date, they took about
  60 characters more a line, and one line in nine lost its room (one benchmark page short of its mark at c74376dd2).
- **Checks run on the page's summaries only**, best match first, up to the first part that passes; so what it costs goes
  by the page, not by how many memories matched, on a store with deletions too.
- **An old-style `part:` line is as it was**: it names a part's title by `canName` alone, so it still titles one the new
  line leaves out (an old state, or a closed folder's, to anyone but a night).
- **A change whose newer memory was then erased** keeps its pair since 2026-12-23 (`store/NOTES.md`), as while that
  newer memory is only held: the older one isn't current, and there is no line. Until then it read as folded only.

## 2026-12-23 — The room a step leaves (lightly held)

- **What it does.** Every excerpt steps back together, so a full page ends with room to spare (about 500 characters on
  pages of long memories). It now shows the best results whole, one at a time (`facts.ts#wholeInRoom`).
- **No gain in answers found.** On recorded questions with known answers (two lives told from a novel and two public benchmarks,
  half of them kept aside) not one more answer reached the page, and none was lost. Of 79 answers a page missed, only 2 were
  in the hidden words of a memory it listed: what is missed is mostly not found, not cut. What did change: a fact
  shown with a condition near it left out came up 389 times instead of 442 (225 questions, a loose pattern).
- **Stepping the lowest results straight to 300** was tried first. It cut words the page used to show, conditions among
  them, so nothing here ever goes below the page's own step.
- **Longer excerpts in the spare room** were tried too. They showed more of a memory with its condition still left out,
  where the word list doesn't know the condition. Hence whole or not at all.
- **Past 700** (the best results whole at any length) nothing more was found either, but for journal chapters: on one
  benchmark 17 of 180 questions kept aside showed more of the answer's words, replies 7% longer. LC1 keeps a chapter at 300 on purpose, so
  that is its own decision, not taken here.

Test: `test/facts-room-left.test.ts`.

## 2026-12-23 — A delete's answer says what still says it (lightly held)

- **After the opening, what is still here comes first**, as one list of titles and ids (`core/other-words.ts#stillSaid`);
  then what was said of the deleted one, and last the question whether the others should go too.
- **The ids an answer gave can be deleted, and undone, in that conversation** (`server.ts#givenByDelete`), and count for
  nothing else: not a recall, not an update, not another conversation. Before, one listed without a title could only be
  deleted after opening it. Its own answers carry no title, no date and none of its words.
  Ids only, kept in the store for a day (meta `removal.given`): hosted closes an idle store after ten minutes, and the
  yes can come later.
- **One deleted without its title stays that way until it is erased or brought back** (2026-12-26): the hold's reason
  records it (`removal-hold.ts#heldList` gives a null title), so recall's `deleted` lists its id and dates in any chat,
  as an id an answer gave, not as one shown. The owner's console and dashboard are unchanged.
- **A delete refused as `not-shown` doesn't say to open that id**: one wording for every id, so it doesn't tell which are
  not to be named. Asking for the first delete again gives its ids again.
- **An earlier version whose replacement was erased says so** in both questions, by id and at a turn; meaning mode's
  FADED list now says "earlier" for any replaced memory (it listed them bare), and the wake's lines that quote a
  title (a session with no chapter, "Since the last night", "Today, elsewhere") pass it over, during the hold too.

Tests: `test/delete-names-the-rest.test.ts`, `test/earlier-after-fade.test.ts`.

## 2026-12-26 — A later update has its own day (lightly held)

- **What changed.** `updates` used to carry the revised memory's `occurredOn` whenever none was sent (v12, 2026-10-03).
  It carries it now only for `how: "corrected"`, or when the update is told on the same local day as the memory it
  revises (`counterpart-deposit.ts#carryFacts`; the day it was learned, in the person's zone). `saidBy` and `status`
  carry as before.
- **Why.** `changed`, the default, says both were true at their time. "Fixed", told two weeks after "broke" and dated the
  day it broke, was missed by a question about the week it was fixed, and the wake's news skipped it as old.
- **The days compared are the ones lived.** A write-up made the next morning tells the day before
  (`ctx.writeUp.happenedOn`; the revised memory by `types.ts#livedOn`), so a detail of the same day keeps the date.
- **Said, not guessed.** Nothing puts today's date in its place: when it was told is already on the memory, and recall
  finds it by that day. The reply names the date it left (`facts.occurredOnNotCarried`, `occurredOnNote`), for a detail
  added late that really is of that day, and offers "or the day it did happen".
- **Its way back works with the same words.** Words already stored are a repeat (`duplicate-content`), except when
  `updates` names the memory that holds them and the date sent is another one, "none" included
  (`counterpart-deposit.ts#redates`, at `SubmitContext.repeats`). Sent twice, the second is a repeat. Through
  `remember`, `session_end` and a write-up. Only where the id named is the memory that stands now (an earlier one
  would leave two that hold), and not from a reader app.
- **A carried `done` doesn't settle a reminder.** Undated, it can't be told from an earlier visit of the same name: a
  detail added to last month's "Dentist appointment went fine" took tomorrow's appointment off the wake. The memory
  keeps where the date is (`meta.dateLeftOn`, an id) and that its `done` was carried (`meta.doneCarried`);
  `happenedAlready` passes such a row over. Sending `status` or `occurredOn` says it of this time. Both marks go along a
  chain of updates until one sends a date, and onto a night's merge. A date taken off (`"none"`) marks a carried `done`
  too (2026-12-27): with no mark, last month's visit quieted tomorrow's reminder. `doneCarried` is set only where a date is left
  behind, or was already: a `done` sent for this time stands through a later fix of its words.
- **Rollback.** 0.4.12 ignores both marks: there a later detail can hide a reminder again.
- **Recall still answers "when was it?"** Under the update, `earlier:` says when that one happened, where the memory
  over it has another date or none: `earlier: "…" (happened Sun 11-08, learned 11-09), changed 12-02`. Updated twice, the
  one with the date is found by `dateLeftOn` and listed too. The dashboard's ask draws the same.
- **Not changed.** The same day told twice, by two sessions, is still read as one day's telling. A core memory's
  successor still takes the old date (`carryInto`). Memories already stored keep what they have. A merge at night still
  takes its best source's date.

Test: `test/update-keeps-own-date.test.ts`.

## 2026-12-26 — A past time filters, a time still to come orders (lightly held)

- **The loss.** On recorded benchmark questions, a time word in a question about the future hid what answered it:
  "what should I plan for next week" kept only what was dated in that week, and tastes and habits told months ago were
  gone. A past time rarely did: there the time is what is asked.
- **What a time still to come does now** (`facts.ts#planTime`). What is dated or due then is the result, as before. Up to
  five of what was told before follow under "told before it, not dated in the time asked", whether or not the window
  holds something.
- **Three earlier decisions this overturns.** #815 kept undated matches as unlabelled results of a week to come
  (`lookAhead`, gone): they are in the labelled block now, beside the dated ones, which had been hidden. #904 gave a
  window to come no block, because a reminder due after it read as an answer: `beforeWindow` refuses that one by itself.
  #1004 showed its block only when the window held nothing: one due item hid everything told of the same thing.
- **Rejected: no filter at all.** Lifting the window whenever it holds little also lifted stated past days, and returned
  many more unrelated memories for the same finds. Also a bar on the block (only what outscores the window's best): it
  dropped wanted memories and still let old appointments through.
- **A window that straddles today** ("in December", asked in it) answers as it did: it may ask about the past, so it gains
  no rows beside its own, and its block shows only when it holds nothing (review: the first cut had added some).
- **The cost.** `counterparts ask`'s short list and the dashboard's ask show results only, so an undated plan asked
  about under a week to come is no longer in those two; both say how many match outside the time asked and how to see
  them. The dashboard doesn't list what is also due (it never did). A narrow forward question gains up to five labelled
  rows it may not need.
- **From the review.** "What do I have to do by today?" read as everything told until today, with today's task pages
  down: with no topic it keeps today's window ("By Friday", below).
  A memory of something else, due that week, led as the only match: the weak bar is now set by the best match anywhere
  for a time still to come. That alone turned "what's due next week?" into no matches ("due" matched "Rent due" of
  another month), so "due" is no topic there; nor are "plan", "plans", "planned" and "scheduled" ("what's planned
  today?" put the answer last). On one day, what is due or planned comes before what was only done or told then.
- **Three misreadings fixed with it**: "tonight" asked forward filtered by the clock on what was told that evening; "as
  of today" and "since last week" were read as that day and that week alone; "last time" with a topic hid every other
  session, and "the last time I went to the dentist" was read as our last session.
- **Left:** "in January" asked in December with no forward word is still last January; a question whose words and
  meaning never reach the memory ("what should I cook" and a taste for a dish) is not helped.

Tests: `test/recall-time-orders.test.ts`; four assertions changed in `recall-also-due`, `recall-time-ahead` and
`recall-om27a`.

## "What do I have to do by Friday?" (2026-12-26)

"By Friday" was read as no time at all, so "Friday" was the topic, and the answer was whatever said Friday. With no
topic, a bound today or later now lists what is due from today to then, overdue first (`facts.ts#dueBy`).

- **A small reader of its own**, in front of `readTimeAsk`'s, so a question with a topic is read as before. The day is
  `readLooseDate`'s, the reader reminders use.
- **Only what is due or planned for a day.** The first version kept the window's usual rows, and what was told today
  was in a list of things to do.
- **Overdue is `Counterpart#comingUp`'s**, read only, so recall and the wake can't disagree on what is still owed.
  It reaches a week back: what is later than that would push the week's tasks off the page, so one line counts it.
- **That line gives ids.** No question or handle lists an old plain reminder ("still open" has only what was marked
  unresolved, "coming up" stops at the week), and `recall` with ids opens them.
- **Every folder's are found**, a paused or off one's too, as any asked recall finds them; "Coming up" leaves those out.
- **From the review.** "Before May" was read as last May and answered nothing: "before" now looks ahead unless the
  question is about the past. "By today" had lost what was told today with no day ("call the bank back today"). An
  appointment with its day and no status was missing. "What's planned by Theo on Friday?" had lost Theo.
- An overdue reminder dated by its own day ("for Sat 12-12") had no `due` line, so its mark was lost; it has one now.
- **"By today" is the same rule**, so it lists what is overdue too. Before, it gave today's rows only.
- "Get done", "be done" and "have I got to" ask forward, though "done" and "got" mark the past elsewhere.
- **Left:** a repeat both missed and due again in the time shows once, as overdue. An undated plan ("dinner on
  Thursday", saved with no date) isn't in the list. Holidays aren't read ("before Christmas"). The console's `ask`
  lists the same rows but doesn't print due dates, nor does the dashboard.

Tests: `test/recall-due-by-day.test.ts`.

## Plans with no date (2026-12-27)

"What are my plans next week?" lists what is dated then. A plan told with no date ("the plan is dinner next Thursday
with Omar") had come back by its word "plan" in 0.4.12, and was then only counted. It now follows the dated ones,
under a label. Status `planned` is enough, where 0.4.12 needed the word. Not `asked` or `proposed`: an open question
isn't a plan, and the newest of many would push the plan out. Newest first: which of them is meant for that week can't
be told.

- **Left:** "Dinner next Thursday with Omar", saved with no status, says nowhere that it is a plan, so it isn't listed.
  A list of what is due by a day doesn't get this block. The dashboard shows results only.
- "The last time we discussed", "went over", "worked on" or "had a conversation about" it is our last talk, as "talked
  about" was. It is the last one of all, not the last one about that: recall has no such search.

## An observer's recall reads (2026-12-31)

An observer folder's hooks deliver the wake and its footnotes ("expand an id with recall before citing one"), and the
tool then refused: `recallTool` began with `if (this.observer) return this.standDown("recall")`. The model was told to
open something and was turned away.

**Why it stood down, as found.** The line is in the first commit of this adapter (af95e4e62, 2026-08-25), where
recall's own comment said "Writes nothing; see `deliberate.ts`" and `status`, a census, stood down beside it. So it was
not a judgement that an observer may not read: it was v1's rule carried over whole ("observer stands down over the
wire", `docs/harvest/test-triage.md`, scar E7), applied to every tool. `docs/observer-mode.md` §3 already said the
other half ("reads normally: the wake is delivered, recall works"). What made the blanket line the safe one came later:
recall grew bookkeeping (the durable count row 09-20, the handle-resolution line, the `asked` records 10-03, the lookup
mark 09-28, the seen set, a dream's `recalled` row). `last exchange` stood down "with the rest of recall" (#392), and
the manual was answered before the line because the line was there (H1). Nothing found says a read is wrong.

**What changed.** Recall answers under observer, and every write on the way is skipped where it is made, on the
server's `observer` (the store's bit, a launch directory's, Desktop's per call). The last two have a writable store, so
the store's seam would not refuse them, and the handle-resolution line is a file beside the store that no store seam
sees (the test caught it being written under the store's bit too).

- `noteRecall`: no `mcp.recall` row. `noteAsked`: no `asked` gate records, no question cues.
- `noteHandleResolution`, `noteIdResolutions`: no line in `sessions/expansions.jsonl`, a refusal's shadow included.
- `markSeen`, `giveIds`: nothing counted as shown or given (process memory, and `giveIds`' meta key).
- `lookupsFromIndex`: `noteLookups` marks what it counts, so it is not asked.
- `noteDreamTouched`, `noteOpened`: were already guarded. `withinCeiling`: no oversize row.
- So the read leaves the session's end no resolution and no `asked` record. What the ending pass does is the hooks':
  where they are observers it stands down (below).

The answer carries `observerRead` (one sentence), added in `dispatch` so every path has it. The ring gets
`mcp.observer.read` with the path and reason. No durable row: the store's own bit refuses one at the seam, so the other
two kinds of observer write none either.

**Still stood down:** `transcripts`, `log:` and `last exchange`. They read the folder's own session words, which is a
different question from reading memory, and are left as they were. Where the log is not offered at all (a chat host),
"transcripts" is an ordinary title and the mode is unknown, as for any session. `status` and `wake` were not part of
this and still stand down.

**Open by judgement:** `deleted` lists what a chat's delete holds. It reads only, but its note names the undo, which
is a write and stands down. `still open`'s `check` line (look in the log first) is left off, since the log stands down.

- Answers are lexical: an observer opens no embedder (`embedder` is null there), as before.
- The tool list is byte-identical on every host: only recall's `engine` claim changed, and that list is never served.
- **Seen, not touched:** an observer folder's first wake mints `sessions/expansions.salt` if no session made it before
  (the wake's store marker, `store-id.ts#storeMarker`). A file beside the store, from the hooks, not from recall.
- **The wake's check line.** An observer folder's wake still said "check the log ... recall mode transcripts"
  once a transcript index existed, and that door stands down. The line is left out under observer now
  (`claude-code/hooks.ts`, `test/transcript-search.test.ts`).
- **The variable alone does not make the hooks observers.** `COUNTERPARTS_OBSERVER` is read by this server, the
  console and the embed client, not by `bin/hook.ts`: the hooks are observers by their configuration (`observer: true`,
  named by `COUNTERPARTS_CONFIG`) or the folder's setting. The test's first run had only the variable, and its hooks
  wrote the session, spans and a credit row as any session's do. So "the session's end credits nothing" holds where the
  hooks are observers too, which is the setup the folders use (LAUNCH-STATUS G42). In a folder with the variable alone
  the ending pass runs as a writer and reads opened ids off the transcript. It did before this change as well: the
  pass takes the ids from the recall call's INPUT (`claude-code/transcript.ts`, `expansionIdsOf(b["input"])`), not its
  result, so a recall that stood down was credited the same (the reviewer of #1212 ran it on master). This change is no
  worse per call. Not changed here; the hooks reading the variable is its own change.
- **Held by a test, each shown to fail it when removed:** `noteRecall`, `noteAsked`, `noteHandleResolution`, the
  `last exchange` stand-down. The `transcripts` stand-down is asserted directly.
- **Not held by a test, by reading only:** `giveIds` (needs a memory deleted without being named), `noteIdResolutions`
  (a superseded id), `lookupsFromIndex` (a dream's index open), the oversize row (an answer past the ceiling), and
  `markSeen` (process memory, which no snapshot sees), and `sinceNewestHere` behind `handoffs` (the store had nothing
  after its one handoff). `elsewhere`, `last dream` and `set down` ran on empty lists;
  their paths were read and write nothing but what is guarded above.

Tests: `test/observer-recall.test.ts`.

## A repeat just past its day reads as the wake reads it (2026-12-31)

A yearly reminder for December 31, read on January 1: the wake's "Coming up" said "1 day overdue" and recall's facts
line said "due Fri 12-31, every December 31". Both were right by their own rule. The wake reads the occurrence whose
window is open today (`prospective/windows.ts#recurringWindowAt`: the last one's grace days, cut where the next one's
lead begins); `dueLine` read the next occurrence on or after today, which on January 1 is the one twelve months on,
and `shortDate` drops a year that is this one. The same held for a monthly or weekly repeat in its grace days, at any
time of year.

**The wake's reading is the one kept**: a date that just went by and was not done is late, which is what a person
means. `dueLine` now asks the same function, and whether that occurrence was closed as done (`closedOccurrence`, the
firing row `closeOccurrence` writes). When it is still open the line says that occurrence, how many days late as the
wake counts them, and the next one: `due Thu 2026-12-31, every December 31, 1 day overdue, next Fri 2027-12-31`
(`FactItem.overdueDays`, `next`). After the grace (a week for a yearly or monthly one, three days for a weekly one),
or once it is marked done, it is the next occurrence again. A window that took the row by a date still to come ("what's
due next week") keeps that date.

**A due date half a year off or more is written with its year** (`FACTS_DUE_WHOLE_DAYS`, `dueDateWords`), on the
facts line, the title tail and "also due". On January 8, "due Fri 12-31" still read as the day just gone. Only due
dates: every other date keeps `shortDate`.

- **Left:** a one-off reminder past its day is said as before (`due Thu 2026-12-31`, and `, overdue` only in a list of
  what is due by a day). Meaning mode's "still open" list (`meaning.ts`) names a repeat's next occurrence. The wake
  lists only what may arrive (its eligibility rule) and drops a plain reminder once told; recall says overdue for any
  repeat whose occurrence is open, as the `coming up` handle does for a told one.

Test: `test/recall-year-turn-reminder.test.ts` (the SessionStart hook's wake and `recall`, on January 1, 4, 7 and 8,
in three zones; marked done; monthly and weekly).
