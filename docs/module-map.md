# Module map

*The skeleton's spine. One brain function per self-contained module (constitution line
10); each module's `CONTRACT.md` states purpose, brain analog, what it keeps (with
lineage: v0 / engram / v1 / the store's design memory), what it drops or simplifies,
its guarantees, and the scars it honors. Contracts are spec, and they were written
first; the skeleton they describe has since been built, so read each contract beside the
code and the `NOTES.md` / `INTERFACE-GAPS.md` next to it.*

## Core (`src/core/`) — knows no host

| module | brain function | one line |
|---|---|---|
| `physics/` | synaptic plasticity | ALL the arithmetic on one page: strength, decay, reinforcement, strength-weighted revision. No opinions, no model calls. |
| `encode/` | attention + amygdala tagging | What gets in: gates (secrets, precision), salience tagged at write time, novelty as prediction error. |
| `remember/` | hippocampal encoding | The authorship contract: the experiencer's end-of-session dump (content, salience tags, `updates:` marks), in-the-moment jots, crash-fallback ingestion. |
| `store/` | the substrate | Two boxes since the floor (schema v6, 2026-09-20): one small canonical transactional SQLite (`counterparts.sqlite` — the memories' words, their archived versions, and every structured field), one rebuildable cache (embeddings/FTS, never backed up). The third box — one markdown file per memory — is gone. Markdown is an export (`render.ts`), plus a derived, write-only file copy of the journal under `journal/` — classified in the layout, deliberately NOT in the backup set, regenerated from its rows if deleted. |
| `recall/` | retrieval + priming | Cues → activation → surfacing gate → bounded injection; footnote tier; reinforcement on real use. Since 2026-09-29 a memory's standing in a contradiction is a label in front of it (earlier, unsettled, corrected) or after it (disagrees with). |
| `embed/` | — (a gist, not a reading) | Text in, vector out, on this machine, for nothing: the static embedding table (`static.ts`, potion-base-8M) that gives recall's semantic channel a source with no key. Zero code dependencies; its weights ship as the data-only package `counterparts-model-potion`, the one runtime dependency. The only embedder since 2026-09-24, when the paid Voyage seat was removed. **Added 2026-09-23 (roadmap C1).** |
| `associate/` | Hebbian linking | Co-activation strengthens links; spreading activation at recall. **RESOLVED (owner, 2026-08-25): stays a module** — edge-level arithmetic keeps `physics/` one page; Hebbian plasticity/contiguity is its own mechanism in the field guide. |
| `schemas/` | semantic memory | Entities and beliefs; birth by mention, death by decay; strength-weighted revision with row history. |
| `self/` | autobiographical self | Identity documents, episodes, the wake briefing (v0's briefing, grown up). Governed: for now, the freeze guards only the crash-fallback sweep; the night is guarded by spacing, citations and visibility (self/CONTRACT §2(d)). |
| `prospective/` | prospective memory | Future intentions, cued by time or context; fire / suppress / reference telemetry. |
| `handoff/` | working context for a place | The per-directory handoff: where the work here stands, written as a field on the end-of-session ask, shown as a two-line pointer at the next wake in that directory, expiring in lived days. **Never a memory** — out of recall, out of credit, out of consolidation, out of identity. **Added 2026-09-20 (E1, spec §6.4 / §15 item 6).** |
| `coverage/` | rehearsal debt | What is not written up yet, read in one place: per session, the unwritten stretch since its last claim in `coverage.jsonl`. The pacer's third ask (pieces and time), the one rule for what a session owes (retention, the next-session write-up), lapse after fourteen days of use (two until 2026-10-10), the handoff pointer's "how current", and one row per stretch per state. Changes nothing about how pieces are claimed. **Added 2026-09-30.** |
| `sleep/` | systems consolidation | Pure math on a cycle: decay tick (active-day clock), floor-pruning (real forgetting), the core's two lanes (at most three a night), re-render of the wake briefing. Zero standing model calls. |
| `dream/` | sleep replay + REM | Dreaming: once a day, if the owner says yes, a background agent (the same model) replays what was lived since the last dream beside what it resembles — merges, links, replays, a pattern, a flagged contradiction, a softened feeling, a core nomination — each recorded for undo, with a dream journal kept apart from lived memory — never a memory row, but since 2026-10-27 (D1) recalled by what it was about, labelled `[dream]`; an ordinary question stops reaching it unless it is recalled or retold (`recalled.ts`). The module holds the bookkeeping and the rules; the dreamer is the model. **Added 2026-09-26.** Since 2026-09-27 it also holds REFLECTION (`reflect.ts`), the waking self: usually right after a dream, lived, with its own record — an entry, the self page rewritten from the core, a morning share, feelings recorded later, and what a memory is about. |
| `fit/` | working memory's pointers | Fitting what a mechanism has into the room it has: a line for everything, the whole text for the most important, ids and a named lookup for the rest, a count of what waits. Plus `lineOf`, `derivedFrom`, parts, and the lookup ledger that measures whether receivers use the lookup. First users: the dream and the reflection. **Added 2026-09-28 (build B).** |
| *(`reconsolidation.ts`)* | reconsolidation + interference | Two memories that disagree: flagged (a dream, today), noticed at write time (the nearest few live memories come back with a stored one), and SETTLED — `changed` (both true at their time: one strength cut, labelled earlier), `corrected` (archived, readable by id), or `open` (both kept, shown together) — by a new memory's `updates` + `how`, a `remember` settle, a dream or reflection with a plain reason, or the owner's `counterparts settle`. Every settle is on a trail (who, how, why, when) and can be undone. A file beside `revision.ts`, whose ordinary-memory arm it is; its tables are the store's (schema v10), its labels recall's (`recall/standing.ts`). **Added 2026-09-29** as `contradictions.ts`; **renamed 2026-10-11** (Group 2: noticing and updating are one process; the tables keep their names). A near-copy is settled `changed` by the engine at the write (`detectRetelling`, actor `detector`, source `retell`), and a session may undo only that kind of settle (`remember` settle `{pair, undo: true}`): **added 2026-12-16** (C1). |
| *(`interference.ts`)* | interference (retroactive, for routine work) | A newer routine work event fades the older one on the same subject: each night (the cycle's `interfere` phase) an unsalient, never-used `about: work` status note naming a version in its headline is settled `changed` (×0.5) under the nearest later state in the same folder, through `reconsolidation.ts#supersede` (source `interference`, reason `superseded-by-newer`). Nothing the owner said, nothing felt, nothing open. Counted beside the prune on the `sleep.cycle` row. **Added 2026-11-07** (FD1 step 3). |
| *(`close-hint.ts`)* | — (a write's hint, not a mechanism) | When a stored `remember` or `session_end` entry says something was done, the open items from any folder whose subject it matches (the same version series, the same PR, or what their `settlesWhen` names) are listed in its result, at most three, for the writing model to close or leave. Nothing closes here. Counted as `open.close-hint.shown` / `open.close-hint.closed`. **Added 2026-11-07** (SO1 step 1b). |
| *(`bring-back.ts`)* | forgetting | A memory the night let go (`FORGOTTEN_REASONS`) comes back into recall when it is used again: today, when the same words are said again in an awake write (`counterpart-deposit.ts#deposit`). The old row, as strong as a new one, its history kept, one `memory.brought-back` event. Not a general unarchive: a deleted, corrected, replaced or merged memory never comes back through it. **Added 2027-01-02.** |
| *(`date-hint.ts`)* | — (a write's hint, not a mechanism) | When a stored `remember` or `session_end` entry has no `eventDate` but names a calendar day still ahead, its result says which (`dateHint`), for the writer to date it or leave it. Nothing is dated here. Also the words the asks share for dated obligations, and the `sameDated` listing of dated copies beside a new dated write (P8 lane W). Counted as `write.date-hint.shown` / `write.same-dated.shown`. **Added 2026-12-06** (P8 lanes W and P0). |
| *(`owner-waits.ts`)* | — (the wake's backoff for what waits on the owner) | An open memory marked `asked`, or a handoff WK3 sank, is said at most once per wake as "Waiting on <owner>, ask when it fits", the most relevant to the folder's week first, in an attended session, and after the recall block on a person's turn that touches it; each raise is latched once per item per lived day, then it waits 3/7/14 lived days (at session start at least a week) and parks, still listed under `recall "still open"`. Meta `wake.owner.raised`, event `open.owner.raised`. **Added 2026-11-09** (SO1 step 4). |
| *(`open-close.ts`)* | — (closing what is done) | The night closes an open item a later release shows done: each night (the cycle's `close` phase) an open release step ("0.3.46 ready") in a folder closes when a later memory there says a higher patch of the series was released — `closeThread`'s write with `threadClosedBy` and a `thread.night.closed` row. Never a question to the owner, a check, or one the owner reopened. What might be done is listed `mayBeDone` under `recall "still open"`; the reflect tool's `reopen` puts one back. **Added 2026-11-07** (SO1 step 1). |
| `transcripts/` | — (the raw trace, read on purpose) | P8 lane A (2026-12-06): the `TranscriptSource` interface a host's raw conversation is read through, turn by turn, by the planned sweep, the index and the `log:` window; an empty source, an in-memory one for tests, and `fenced`, the folder boundary every source is read through. Lane S (the same day): the search index (`search.ts`, SQLite FTS5 in `<dataDir>/cache/transcripts.sqlite`, never outliving its source), source (a) over the span buffer (`spans-source.ts`) and what never enters a log (`strip.ts`). Source (b), Claude Code's `.jsonl`, is `adapters/claude-code/host-transcripts.ts`. |
| *(`updated.ts`)* | — (when it was last written) | P8 §4 (2026-12-06): the day an open or state memory was last written, its head row's creation (a night-written head: the newest authored row under it), said "updated" in the wake's Still open and Coming up, the two handles and facts answers. Not "last confirmed". |
| *(`excerpt.ts`)* | — (how a part of a memory is shown) | Where an excerpt may open and close: on whole sentences, a bounded way past its room, with a limit on sharing beside it brought along, and what is left out said. Used by recall (both modes), a turn's loud lines and the memories beside a save. **Added 2026-12-22.** |
| *(`time.ts`)* | — (a clock, not a memory) | The one module that converts: a moment (UTC ms from `store.now()`) to a person's local date or clock line, "today" in a zone, and calendar dates as said (day, month, year, range). A file, not a module; a test keeps hand-built dates out of `src/`. **Added 2026-09-25 (`docs/time.md`).** |
| *(`feelings-wheel.ts`)* | — (a vocabulary) | The feelings wheel as a typed list: seven cores (happy, warm, calm, curious, sad, uneasy, angry), the groups and their words, default valence and intensity on every entry, blends, aliases, and the rule that re-filed the first wheel's feelings (v11). Read by `store/` to validate the `feelings` table. **Added 2026-09-25; v2 2026-09-30.** |
| *(`leaving.ts`)* | — (a table) | What counts as having left: every `archived_reason` the code writes, filed `replaced` (a live row carries it — a revision, a merge, a rebuilt journal copy), `let-go` or `removed`. The `status` census and the dashboard's archive words both read it, so they agree. **Added 2026-09-30.** |
| *(`onboarding.ts`)* | — (getting to know someone) | The first meeting, for every install path: its state in `meta` (`not_started` only on a store `install` made, or one the stdio server made, at its first chat; absent reads `done`), the script the `meet` tool returns, the fixed style bundles (preferences about the owner, each keeping honest pushback), the wake's offer line and marker, and the second session's one memory. A new install's dreaming `auto` is written here too. **Added 2026-10-11.** |
| *(`told.ts`)* | — (what a newborn is told) | The starter memories (S1): eleven ordinary memories a NEW store begins with (`install`, `start-fresh`, hosted signup; never an upgrade), source `told`, in each surface's words, the set's version in `meta`. Weak at birth, lived-first in recall (`recall/gate.ts`, `mcp/facts.ts`), and kept out of the night, the wake, the core, beliefs and cards. **Added 2026-11-03.** |
| *(`reader-note.ts`)* | — (another model's notes) | A memory written by a READER HOST — one whose model reads this memory without being its counterpart (Codex) — carries `meta.host`; one it wrote `about: me` (or `kind: self`) carries `meta.readerSelf = {host, model}` and no `me` mark: kept and recallable, never identity material (`Store#setAbout`, `schemas#fileSupport`, the dream's and the reflection's cites, the core lane all refuse it). `us` from a reader host is unchanged and open. **Added 2026-11-09 (CX2).** |
| *(observer)* | — (instrument stance) | **RESOLVED (owner, 2026-08-25): a MODE, not a module** — one predicate threaded through the core API, checked at the store seam. Spec moved to `docs/observer-mode.md`. |

**Third open question (check-in): the `remember`/`encode` boundary.** With the
experiencer's dump as the primary path, span-capture survives mainly as crash-fallback
input — does `encode` shrink to gates-and-tagging inside `remember`'s pipeline?

## Adapters (`src/adapters/`) — one host each

| adapter | job |
|---|---|
| `claude-code/` | Hooks: Claude Code's five events driving the host lifecycle (`lifecycle.ts`, below) — its payload translation, JSON envelope and the room it measures, transcript reader and wake-arrival check, the Stop ask's words, the first-launch question, the update and doctor notices, the dream line, and the headless nightly run (`night-run.ts`, `claude -p`, **2026-09-29**), which reads its child's transcript for the host's cut (**2026-10-09**). The launch adapter. |
| `mcp/` | Deliberate tools, ten: remember, recall, status — plus the Stop ask's two return channels, `session_end` (memories, and the next-session write-up's door) and `chapter` (the episode's own journal, **added 2026-09-04**, because the ask named a door no adapter had built) — `scope` (this directory's setting, **2026-09-15**), `self_page` (the page the wake opens with, **2026-09-18**), `dream`, the dreamer's phases (**added 2026-09-26**), and `reflect`, the waking self's (**added 2026-09-27**), and `meet`, the first meeting (**2026-10-11**, `core/onboarding.ts`). A result's words about the host come from `hosts.ts`. For a Claude Desktop client (by its name at `initialize`, **2026-09-30**) an eleventh, `wake` — Desktop's session start, since it has no hooks — plus per-call binding to the most recent live Desktop session, the write-up ask on a tool result, and a "Start with Counterparts" prompt; a Claude Code client sees none of it. `recall` (**2026-10-03**) answers a question in the mode it names — facts (`facts.ts`, with `recall/time-ask.ts`) or meaning (`meaning.ts`) — and an address (`ids`, `handle`, `epi_…#N`) in `deliberate.ts`. The handle `manual` (**2026-11-03**, H1, `manual.ts`) opens `docs/manual.md`, the installed version's manual: its section index, or one section. |
| `cli/` | `counterparts` command — the full list is `COMMANDS` in `cli/commands.ts`: status, install, connect / disconnect (the host's two files), `install --host claude-desktop` (Desktop's config entry, **2026-09-30**), uninstall, start-fresh, init, owner operations (note, ask, export, backup, remove, verify, repairs, rebrief), the readings (doctor, mechanisms, log, coverage, version, help), scope, self-page, dream, core, settle, and dashboard. |
| `dashboard/` | The owner's window (constitution line 16): brain-view, revision stories, band/protected lists. Observer-mode by construction; minimal version ships DURING the parallel run. **Added 2026-08-25 (owner elevation).** |
| `remote/` | The memory server as a web connector (**2026-10-26**, the claude.ai trial): `http.ts` serves the same `McpServer` as MCP over HTTP (plain JSON, no SSE), bound to 127.0.0.1 and answering only under a per-run 192-bit secret path, one message at a time; `call-log.ts` keeps one id-only line per call; `bin/serve-http.ts` refuses a store or configuration nobody named and the owner's live stores. Its host is claude.ai's (`claude-ai:`), set at launch. No sign-in yet (its CONTRACT). |
| `codex/` | OpenAI's Codex as a hooked host of the same memory (**2026-11-09**, CX2): four of its hook events (SessionStart, UserPromptSubmit, Stop, SessionEnd) drive the lifecycle as Claude Code's do — the wake opens with a reader frame (its model reads the counterpart's memory, not as itself), recall per prompt, Stop captures every turn through the cursor and asks in the model's own voice, SessionEnd is a final boundary. A rollout reader (`transcript.ts`), Codex's envelope, `hooks.json`/`config.toml` editing for `connect --host codex` (`wire.ts`, via `cli/codex.ts`), doctor's Codex lines, and a stand-down for a Codex that Claude Code started. No night. The MCP server serves it launched `--host codex`. |
| `sessions.ts` | Not an adapter — a leaf both may import: the live-session registry a host's hooks write (`<dataDir>/sessions/`) and its tools read, so a tool launched without a session can bind to one that is real, live and in its project. Adapters stay leaves; this is the sibling they share instead of importing each other. **Added 2026-09-04**, because this host's MCP servers are launched from a static config and cannot be told which session they serve. Since **2026-09-30** Claude Desktop's MCP server writes its own records here (its `wake`), refreshed per call, and a runner's record can list the ended sessions a launcher granted it to write up (`mayWriteUp`). |
| `expansions.ts` | The same shape, for the other direction: the handle-resolution log the MCP `recall` tool writes (`<dataDir>/sessions/expansions.jsonl` — a per-store SALTED hash of the handle (G58), the id it reached or `null` for a refusal, a timestamp, the project) and the boundary's credit pass reads, so an expansion by TITLE credits the memory it actually reached, and a refusal shadows it. **Added 2026-09-15** (LAUNCH-STATUS G50): `recall/reference.ts` credits literal `mem_…` addresses and resolves nothing, so until this the most deliberate act a session had — naming a memory and reading it — earned no credit at all. |
| `scopes.ts` | The third shared leaf: the per-directory scope registry (`scopes.json` BESIDE the config, never inside the store, because the hook decides `off` before anything opens) — `on` / `observer` / `off` / `paused`, longest prefix wins, absent-or-unreadable meaning `unset` meaning on. Written by the `counterparts scope` console and the MCP `scope` tool, read by every hook. **Added 2026-09-15** (PR #92, G19): the hooks are registered globally, so until this the only way to say *not here* was a second config file and two environment variables. |
| `lifecycle.ts` | The host seam (**2026-09-30**): `HostLifecycle`, the interface a host adapter drives, and `Lifecycle`, its one implementation — what a session is to this memory whatever the host: the wake's composition and the registry's expectation of it, plain reminders, recall for a turn, the boundary (capture, the retroactive-capture seal, credit, the orphan tail), the ask's pacing (not its words), the next-session write-up pointer, every registry write, and the worker spawn with its counters. `claude-code/`'s `ClaudeCodeAdapter` extends it. Imports no adapter. |
| `hosts.ts` | Which host a session lives in (`claude-code` is the default, and what a registry record with no `host` reads as) and the few sentences that depend on it — how to reconnect after an update, what switching the scope does — plus Claude Desktop's: the host name, its pseudo-scope `claude-desktop:` (a name, never resolved as a path), which MCP clients are Desktop, and the Code tab's scratch workspaces. **Added 2026-09-30.** Since **2026-10-26** a second hookless chat host, claude.ai over the web (`claude-ai`, place `claude-ai:`), chosen by the launch and never by the client's name. Since **2026-12-26** a third, any other local app (`local-app`, which keeps the folder it was started in), by a client name this build has no host for. |
| `update-words.ts` | How to get a newer Counterparts into a window, by install route: the plugin's update and the npm command (moved from `claude-code/doctor-meaning.ts`, which re-exports them), `/reload-plugins` and its limits, and what an older copy says when it meets a memory a newer one upgraded — reload when Claude Code records a newer plugin, update otherwise, Reconnect for an npm server. Shared by the MCP server's refusal, the hook's stand-down and doctor, which may not import each other. **Added 2026-10-27 (U1a).** |
| `config.ts` | The host configuration's shape and reader (`AdapterConfig`, `loadConfig`, `TUNABLES`, capabilities) — read by the hooks, the worker, the console and the MCP server. Moved out of `claude-code/` on **2026-09-30**. |
| `config-path.ts` | Where every entry point looks for that configuration: `--config`, else `COUNTERPARTS_CONFIG`, else `~/.counterparts/claude-code.json`; a named configuration that cannot be honoured refuses rather than falling back. |
| `spawn.ts` | The detached worker's plan and start (`planSpawn`, `spawnDetached`): watchdog checked against the staleness window, environment pinned last. Moved out of `claude-code/` on **2026-09-30** so any host's adapter can start the same worker. |
| `fired.ts` | Which mechanisms have fired and which have gone quiet, read only from the store's rows — `counterparts mechanisms`, the dashboard's panel. Each entry names the module that does the work. |
| `snapshots.ts` | The daily rotating snapshot and its rotation — the one place this package deletes a copy of the memory, and only what it can prove is a snapshot. |
| `sidebar-status.ts` | The Claude Code sidebar's status file (`sidebar.json` beside the configuration): what the sidebar shows, built by the dashboard's view functions over an observer handle and written whole, by the worker after each boundary and by the memory server off its tool calls' path, so the sidebar makes no network request. |
| `stance-env.ts` | `COUNTERPARTS_OBSERVER`, read the way the explicit-dir guard is, failing toward observer. (`COUNTERPARTS_OWNER` and the yours/guest split were removed 2026-10-21.) |
| `transcripts.ts`, `transcripts-switch.ts` | Shared leaves (P8 lane S, **2026-12-06**): the boundary every transcript source is read through (captured folders only, scope on, a registry read whole; `transcriptFence`), the this-folder rule (`folderRule`, `everywhere` off by default), the sources and the refresh the MCP server and the worker share; and, in the light leaf the hook, doctor and the console import, the switch for Claude Code's own transcripts (on for the npm install, off in every plugin build behind `PLUGIN_READS_HOST_TRANSCRIPTS`), its keys, the one-time notice and the wake's check line. |
| `log/` | A shared leaf with its own CONTRACT: the process log — one line per allowlisted event (failures, stand-downs, turn ends, write-ups, the night, the wake) from the hook, the worker, the nightly run and the MCP server, to `<dataDir>/sessions/log/<date>.log`, ids and codes only, kept 7 days. Read by `counterparts log` and one doctor line. **Added 2026-09-30**: none of the four processes wired its `onEvent`, so ~270 event names died with their process. |

**The five largest files, split by concern (2026-10-11)** — moves only, for the plugin
directory's check on files over 256 KiB. Each file still exports everything it did, so no
import changed. `core/counterpart.ts` keeps the class; its event names and record builders
are in `counterpart-events.ts`, its shapes in `counterpart-types.ts`, and the bodies of the
boundary, the sweep fallback and the deposit in `counterpart-boundary.ts`,
`counterpart-sweep.ts` and `counterpart-deposit.ts`. `core/store/index.ts` keeps the class
and every write; `marks.ts`, `shapes.ts` and `index-text.ts` hold its marks, shapes and
index text, and `reads-memories.ts`, `reads-marks.ts` and `reads-history.ts` the bodies of
its public reads; `wave2.ts` holds the bodies of the v14 tables' reads and writes (each write
entered through the class's `mutate`). `mcp/server.ts` keeps the class; `server-words.ts`, `server-options.ts`
and `server-args.ts` hold its words, options and argument readers (`portable-schema.ts` says what a
published tool schema may use, GM2), and
`server-session-end.ts` and `server-self-tools.ts` the bodies of five of its tools. `wrote.ts` keeps which app wrote a dream, a reflection or the self page.
`cli/commands.ts` keeps the dispatcher, the help, and the repair that reads through the
walk seam (its importers are pinned); each other command family is a `commands-*.ts` file. `claude-code/doctor.ts` keeps `doctorFindings` and about half the checks
(every one that reads the zone it sets); the finding's shape and the checkout, open, upgrade,
self-page, host, write-up and report groups are `doctor-*.ts` files. A moved class body is a free function taking the
instance, behind a one-line delegate on the class (`docs/decisions.d/refactor-file-split.md`).
`self/briefing.ts` (split 2026-10-12, moves only, past ~100 KB) keeps the lanes, the
composition and `render`; `briefing-room.ts` holds the room machinery `render` calls
(`takeRoom`, the rescues, `tellLost`), `briefing-page.ts` the page's block and ladder and
the room it is sized to, and `briefing-delivery.ts` the sentinel reader, the preface and
the splices. `briefing.ts` re-exports every public name, so no import changed; the parts'
importers are pinned (`split-parts.test.ts`).

## Tools (`tools/`)

| tool | job |
|---|---|
| `replay/` | Validation harness: feed v1's recorded month of real inputs through Counterparts, compare against the distributional baselines (`docs/harvest/replay-baselines.md`, behavioral-spec §17). |

## Rulings — 2026-08-25 (check-in + adversarial review, all owner-ratified)

Contracts are read subject to these; where a contract still says PROPOSED on a listed
item, this section is newer than the contracts, and like them open to discussion
(constitution line 13).

1. `associate/` stays a module; observer is a mode (`docs/observer-mode.md`); `encode/`
   stays separate; `dashboard/` added as an adapter (constitution line 16, ratified).
2. Physics: pressure-accumulator revision (§5.6 rewritten — field on target, one credited
   challenge/day, force = strength × sal, novelty at encoding only); nothing born into
   identity, promotion through the core lanes (physics/CONTRACT.md §5.3, rewritten
   2026-09-26); bands 4→3 and one strength
   number both settled; decay is a three-way (flat/exponential/power-law) decided by
   replay; H = 90 is a TUNABLE default, not an owner ruling.
3. Settled drops: identity-promotion surface, `protected.add` queue, model-seat pins,
   zero-deps vow. Per-session gate state is persisted (`recall/`). Replay gates use
   ranges, not point targets. Wake briefing renders WITHOUT a model at launch (the sleep/
   OQ3 correction: v0's briefing was in fact model-compressed — the precedent cuts the
   other way, and Amendment 15 decides instead).
4. The adversarial review's five findings are all conceded and resolved in the contracts
   as of this date; the §4-vs-§5.3 band contradiction is closed.

## Authority note

Owner-decided (2026-08-25, bansai `docs/DECISIONS.md`): experiencer authorship with
crash fallback; librarian-as-physics with zero standing model calls; strength-weighted
revision (no ledger subsystem); only physics forgets (no model deletes; for now, a model
may archive, with a record and an undo); the three storage boxes;
birth-by-mention entities; Amendment 15. Anything a CONTRACT drops beyond that list is
marked **PROPOSED** and waits for the owner's check-in.

*The three storage boxes became two on 2026-09-20 (the floor, schema v6): the canonical
prose box is gone and the memory IS the row. That is the same owner, revising his own
default — "going forward by 'readable' we mean if someone can view them" (2026-09-16),
and `docs/storage-spec-2026-09-16.md` §15 item 9, "everything lives in the database for
now; markdown is an export". The other seven entries above were untouched by that change.*

*Everything here guides the work; it doesn't limit it. Anything here, RESOLVED items
included, can be raised for discussion at any time and revised when there's a better way
(constitution line 13).*
