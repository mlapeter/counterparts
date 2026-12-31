# `adapters/claude-code/` — NOTES

*Implementation choices the CONTRACT left open, and the reasoning behind them.
Gaps and obligations live in `INTERFACE-GAPS.md`; this file is the "why it looks
like this" record.*

## 1. One entry script, not five

`bin/hook.ts` dispatches on the host's `hook_event_name` rather than shipping a
script per hook. Host hook names, wiring and settings-file mechanics are
advisory (CONTRACT §5 G9), and one executable means one place where the payload
is parsed, one place that always exits 0, and one place that closes the store.
`HOOKS` and `SESSION_ENDING` are the enumerations a test walks; the dispatch is
`ClaudeCodeAdapter.hook()`, which is total over `HookName` by the compiler.

Suggested wiring (host trivia, not a contract):

```json
{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command",
  "command": "~/.bun/bin/bun run <repo>/src/adapters/claude-code/bin/hook.ts" }] }] } }
```

…and the same command for `UserPromptSubmit`, `Stop`, `SessionEnd`, `PreCompact`.

## 2. The pure/impure split in `spawn.ts`

`planSpawn` is pure and returns a checkable `SpawnPlan`; `spawnDetached` is the
six lines that start a process. Everything worth asserting — the watchdog
validated against `remember/`'s staleness window, the credential precondition,
the environment assembled with `COUNTERPARTS_DATA_DIR` written LAST, the observer
refusal, the escalation counter — is in the pure half, so the tests prove the
properties without ever forking. `Spawner` is injected for the same reason.

## 3. Why the adapter holds a `Counterpart` rather than the modules

Every hook needs two or three modules at once (recall needs schemas, prospective
and associate; the boundary needs spans and self). Assembling them here would be
a second composition root, and the one thing SEAMS exists to prevent is a caller
who forgets a channel and silently loses the safety half riding with it. The
adapter takes the assembled brain and adds nothing but host translation.

## 4. Delivery telemetry rides on the NEXT hook

`sessionStart` records the sentinel it rendered; the session's first
`userPromptSubmit` reports what the host actually placed in context. That
ordering is forced: nothing inside the session-start hook can know what the host
did with its return value. It is also exactly scar §2.3's shape — v1 shipped
eleven days of truncated wakes because only the render was instrumented — so the
two records are deliberately separate events (`adapter.wake.injected` vs
`adapter.wake.delivered`), not one event with a flag.

The "next hook" half of that was written and then left unwired for the whole
parallel run; what closed it, and what the wiring cost, is the 2026-09-17 section
near the end of this file.

## 5. The anti-loop guard is per (hook, session), in process

A hook's own injection lands in the transcript, and a host that re-fires on
injected text would recall on its own render forever. The guard is a set of
`hook:sessionId` keys held for the duration of the call — in-process on purpose,
because the failure it prevents is re-entrancy within one hook invocation, not a
race between two processes. Recall has its own, stronger protection at the cue
layer (`STRIPPERS`' `counterparts-injection` entry), so this is the second of two
independent defences rather than the only one.

## 6. `substanceOf` is one function on purpose

Spec §2 G10 (conversational text only) and §2 G11 (injected context is kept in
capture, excluded from pacing) are two halves of one decision about the same turn
list. They are computed a few lines apart, from the same input, so they cannot
drift: `captureSpans` receives every turn and lets `remember/`'s `enters()` drop
the blind spot; `substanceOf` counts only `source === "conversation"`.

## 7. The interpreter prompt asks for `remember/`'s vocabulary and trusts none of it

`SYSTEM_PROMPT` names exactly the fields `ProposalDraft` accepts. That is a
convenience for the model, not a security boundary: `intake()` re-validates every
field, unknown keys are dropped and counted, and a privileged operation has
nowhere to live because `Proposal` has no field for one (§4.1 G7). The prompt
could be wrong or ignored and nothing downstream would weaken.

## 8. Why the response is parsed rather than schema-pinned

Structured outputs (`output_config.format`) would pin the shape server-side and
is the better answer. It is not used here because this build cannot exercise the
live endpoint — every test fakes `fetch` — and shipping an unverified request
shape into the one network call in the package would be exactly the kind of
"verified merged, not verified live" claim the constitution's line 11 rejects.
What ships instead is a string/escape-aware scanner (`extractJson`) that never
slices between the first brace and the last (scar §2.14), with `intake()` as the
validator. Pinning the shape is a follow-up for the first session with a real
credential; `InterpretClientOptions` is where the knob would go.

## 9. The model seat: one knob, pinned, and a placeholder that expires

`DEFAULT_INTERPRET_MODEL` is a pinned identifier held in configuration, and there
is exactly one seat because there is exactly one model call in the package. The
`placeholder` / `expires` machinery exists anyway, unused by the default, because
scar §2.15's third clause is about the shape of the config rather than about
today's value: an undecided default must be able to expire, or "never decided"
becomes "decided" by silence. `seatStatus` refuses a placeholder with no expiry
outright, which is the case v1 actually shipped.

## 10. `readTranscript` tags the blind spot rather than dropping it

Tool results, images and documents come back as zero-length turns tagged `tool` /
`image` / `file`, and `remember/`'s `enters()` is what drops them. One rule, one
place. The alternative — filtering here — would put a second copy of the
conversational-text-only rule in a file that changes with the host.

## 11. One config rule, and what the hook does instead of printing (2026-09-05)

`bin/hook.ts` and `bin/runner.ts` each hard-coded
`join(homedir(), ".counterparts", "claude-code.json")` and took no flag, as did
`mcp/bin/serve.ts`. That was filed as LAUNCH-STATUS G1, and its cost was not
theoretical: the clean-room install loop could redirect every entry point but the
hook, so "the hook honours the configuration it was given" was a step nobody
could write, and a reviewer on a machine with an existing install could not run
the hook at all without moving a whole `HOME`.

The rule is now one sentence, in `adapters/config-path.ts` and nowhere else:
`--config <absolute path>`, else `COUNTERPARTS_CONFIG`, else the default. The
default did not move — the live host passes neither, and a test asserts that the
no-flag no-env case resolves exactly the old constant, at the module level and in
a real hook process.

Three decisions worth keeping:

**A named configuration that cannot be honoured refuses; it never falls back.**
A `--config` that is relative, or absolute and not there, or not a JSON object,
is a stand-down: one line on stderr, exit 0, nothing injected. Falling back to
the default would mean a scratch run writing into the live store, which is the
accident the whole rule is a reaction to. The refusal direction costs nothing on
the live host, which never names a configuration.

The MISSING-FILE arm was not in the first version, and the review of PR #72
(2026-09-05) reproduced what that cost: `--config /definitely/not/here.json`
exited 0, printed a wake and minted a store. The read error is swallowed into
`loadConfig(undefined)` — the observer default, which is the right fail direction
for a config nobody named — and the data dir then falls through to `dataDir()`.
So a typo in the one flag that says WHICH MEMORY landed on the live store, which
is the same shape as the `--dirr` finding the console already refuses. The check
is `namedConfigRefusal`, a separate function rather than a line inside
`configRefusal`, because `install --config <path>` resolves through the same rule
and its file does not exist yet: writing it is the command. An absent DEFAULT
stays ordinary — a fresh machine has none and the hook must still stand up.

Two arms followed from that one. **The pin and the refusal collided**: `spawn.ts`
pins the parent's resolved path onto EVERY worker, the default included, so on a
machine with no config the worker would have seen a "named" file that is not
there and stood down — nothing would ever sweep or sleep there. `isNamed` is the
fix, and it is the same test `install` uses to decide whether to print a flag:
the PATH, not how it arrived. **And `unreadable` is not `absent`**: `loadConfig`
reports it for a file that parses but whose fields do not typecheck, and resolves
it to `{ observer: true }`, whose store then falls through to `dataDir()`. For a
file somebody NAMED that is a stand-down nobody asked for at a store nobody
named, so the three entry points carry the loader's verdict out
(`namedUnreadableRefusal`). An unreadable DEFAULT is unchanged: observer, as
observer-mode G5 requires.

**The hook RECORDS rather than prints, and the record is the session file.** A
hook's stdout is the model's context and its stderr is a host log nobody reads,
so `<dataDir>/sessions/<id>.json` gains a `config` field — host state, no
content, beside the id and the scope it already carried. A new *durable event*
name would have been the other option and was rejected: `AdapterDurableEventName`
lives in `core/counterpart.ts`, and this is not worth a core change. The ring
event (`adapter.config.file`) is there too, mirroring `adapter.credentials.file`,
for anything reading the ring in-process.

**The worker is PINNED, not re-resolved.** `spawn.ts` writes
`COUNTERPARTS_CONFIG` onto the child last, beside `COUNTERPARTS_DATA_DIR` and for
the same reason (scar §2.13): a hook driven by `--config` that spawned a worker
which then resolved the default file would sweep and sleep against a store nobody
named.

---

## 12. Per-directory scope, and the four things that decided its shape (2026-09-10)

*Owner asks G41–G43, closing host gaps 6, 7 and 8 in `INTERFACE-GAPS.md`.*

**The registry sits beside the CONFIGURATION, not inside the store.** A store is
memory; this is host state about which directories memory is *for*, and — the
load-bearing half — the hook has to decide `off` **before** anything opens. A
registry inside the store could not answer that question without opening the
thing it was about to refuse to touch. Beside `claude-code.json` also means
`--config` and `COUNTERPARTS_CONFIG` move the two together for free, so a scratch
install's scopes are that install's own, which is the property the whole
config-path rule exists for.

**`unset` means ON, and that is the choice to argue with.** Every directory the
parallel run touches is unset, so a registry that defaulted to `observer` would
have muted the live run on the day it shipped — a feature about consent that
takes memory away without being asked is the same mistake in the other
direction. The honest cost is that the first session in a genuinely new
directory still records that session before anyone is asked; the ask goes out in
that same session's wake, and the answer governs from the next one. The
alternative — observer-until-answered — is one line (`stanceOfMode`'s default
arm) and is named in the PR for the owner to take.

**`off` is silent, and it is the one place this package chooses silence.**
Everything else here is built on "a stand-down that says nothing is
indistinguishable from a broken tool" (scar §2.4, observer-mode G6). Two facts
overrode it: there is no ring to write to without opening a store, which is the
thing `off` promises not to do; and `UserPromptSubmit` fires every turn, so one
stderr line per event is a permanent noise floor in the host's log — in the one
directory whose owner said *leave this alone*. The distinguishing record is the
registry, which is a file a person wrote on purpose and which `counterparts
scope <path>` reads back. The MCP server, which has an operator-facing stderr at
LAUNCH and not per call, still prints its one line there.

**The first-launch ask rides `HookResult.ask`, not the injection.** The obvious
implementation — append the question to the wake text — was written first and
broke three things at once: `bytes` no longer described the injection, the
sentinel's stated byte count became a lie, and the sentinel stopped being the
last line, which is exactly the truncation detector scar §2.3 paid for. `ask` is
the field the host delivery already appends after the injection, so the question
lands where it was asked to land and the bundle's own accounting is untouched.
It is delivered only if it FITS the reported ceiling; when it does not, the
session record is left unmarked and the next session asks. On this host today
the wake is 8,859 bytes of a 9,000-byte ceiling and the block is 402, so the
question DEFERS on every unset directory the owner has until the bundle has room.
That is the honest answer to a ceiling and the event says so, but it means the
headline behaviour is dormant here: the two other levers are a bounded overbudget
(the ceiling is already an event rather than a truncation, `adapter.injection.
overbudget`) and a shorter block, and even a terse one is ~170 bytes against 141
of headroom. Named in the PR for the owner rather than left in a comment.

**`counterparts scope --observer` is a MODE, not this console's stance.** The
owner asked for those four words by name, and `--observer` was already a common
flag meaning "stand this console down" — the two cannot share one flag on one
command line. On `scope` alone the flag names the mode, the stance comes from
`COUNTERPARTS_OBSERVER`, and the write half refuses under it in the same sentence
an owner op refuses in. The help page prints a different sentence for that flag
(`SCOPE_FLAG_HELP`) rather than the shared one, because a page that printed the
shared sentence there would be printing something false. `scope` is deliberately
NOT on `OWNER_OPS`: that list refuses a command whole, and an instrument must
still be able to read the registry — "why did this session record nothing" has
to be answerable from a stood-down console.

**Paths are canonicalised deeper than `sessions.ts` needs.** `canonicalScope`
realpaths a path that exists and resolves one that does not, which is right for
comparing two live session directories. A PREFIX rule needs more: a key written
from `/tmp/x` becomes `/private/tmp/x` on this host, while a query for a
subdirectory that does not exist yet stays under `/tmp` — an ancestor that
governs the parent and not the child. `canonicalScopePath` realpaths the deepest
existing ancestor and appends the rest, and `setScope` replaces every key that
canonicalises to the same directory, so a hand-edited spelling cannot leave two
entries for one directory with `lookupScope` honouring whichever sorted first.

---

## The week the worker never started (I32, 2026-09-11)

A forced `install --force` on 2026-09-04 replaced `credentials.env` with the
template — a file with zero non-comment lines. `planSpawn` refused
`NO_CREDENTIAL` at every boundary for the seven days that followed, and nothing
that happened next was visible from any surface a person looks at.

**What the refusal actually cost.** The worker carries five jobs. Exactly one of
them — the crash-fallback sweep — needs a model call. The other four are the
lagged semantic cue, the embedding backfill, the Hebbian flush, and the sleep
cycle (decay, prune, dedup, consolidate, briefing). The sleep cycle is also the
only thing that advances the lived-day clock. So a missing key stopped the clock
at 185; `self.episode.day.185 = 4` was the day's ask cap, spent on 09-04 and
never reset, so all 39 Stops between the restore and the finding read
`capped: day-chapter-cap` and the model was never asked for a chapter again;
live memories without a vector rose from 219 to 229; and every turn's recall
read `semantic: none`.

Meanwhile the wake delivered, recall rendered, spans captured, `verify` was
clean and the daily graded the day ACTIVE. **The foreground was healthy and the
background had been dead for a week.**

**Three repairs, and the third is the general one.**

1. *Degrade, do not refuse.* The credential is no longer a spawn precondition.
   `runner.ts` asks its own question at the one step that needs an answer and
   passes `sweep: { skipped: "no-credential" }`, which still writes the gate row.
   A guard that protects one job by stopping five is a single point of failure
   with a name on it.
2. *Durable refusals.* `spawn.refused` / `spawn.escalated` were ring-only, and a
   hook process's ring lives for one turn. Scar §2.4 says the door that failed
   must not look like the door nobody opened; at this seam it did. The refusal
   now writes `adapter.spawn.refused`, latched one row per reason per calendar
   date.
3. *Persisted escalation.* `spawnFailures` was a `Map` on an adapter instance.
   Every hook is a fresh process, so "consecutive refusals" was always 1 and
   scar E4's widening — a repeated refusal reaches a human — was inert from the
   day it shipped. The counter is in box 2's meta now
   (`adapter.spawn.refusals.<reason>`), cleared when a spawn starts.

**What is deliberately NOT here.** The refusal row's `count` is the counter at
the moment the row was written, which for the first refusal of a date is 1. The
row is evidence that it happened; `spawnRefusals()` and the meta counter are the
evidence of how deep it got. A row per boundary would be three hundred rows a day
saying the same thing, which is a different way of being unreadable.

## Head-of-line, and why isolation units matter (I33, 2026-09-11)

Two migrated memories carried a lone UTF-16 surrogate in their title. Voyage
answers HTTP 400 for the whole chunk; `BACKFILL_LIMIT` (64) is smaller than the
client's batch size, so the chunk WAS the batch; `missingVectors` returns a
stable order, so the same head-64 was re-asked at every boundary for a week while
165 blind memories queued behind it. Thirty-two consecutive `adapter.embed.backfill`
rows read `0 embedded / 64 failed / reason: ran` — a row with no code on it, so
it read as a flaky provider rather than as two bad bytes.

Three changes, each needed on its own:

- **Sanitize the request body.** `toWellFormed()`, in `callOnce`, and nowhere
  else. The cache key and everything `store.embedOne` compares stay on the
  ORIGINAL string: sanitizing before the cache write would file the vector under
  a key the store never asks for, and the backfill would become a paid-for no-op
  that reports success — the failure the file's own header warns about.
- **Bisect a 400.** Only a 400: the provider read the body and refused it, so the
  poison is in there. A 429 or a 500 says nothing about which input is bad, and
  splitting a 429 multiplies the rate that caused it.
- **Give up after three, but only on the item's own failures.** Sanitizing fixes
  THIS poison; the skip list is what keeps the NEXT one from holding the queue.
  `embed.failed.<id>` in meta, excluded from `missingVectors`, named by
  `skippedVectorIds()` and printed by `verify` — a give-up nobody can read is
  indistinguishable from a coverage number that has stopped meaning anything.
  The counter climbs ONLY when the fill blamed one input (a 400 the bisector
  narrowed to a single item). The first cut counted every failure, and that made
  the watchdog's own abort — which fails the whole window, every time — retire
  sixty-four healthy rows after three bad boundaries while `unembeddedCount`
  read COMPLETE: I33 inverted, and the coverage watch failing upward, which is
  the one direction it may never fail in.
- **A skip needs a way out that a skip cannot close.** The counter is cleared by
  a run that lands, and a skipped id is never offered to a run — so
  `verify --retry-skipped` is the door: it clears every counter, names the ids,
  and writes nothing else. `rebuildCache` is not that door; it has no embedder
  and never touches meta.

## The warning reaches the terminal, and one command repairs it (I32's close, 2026-09-14)

The owner's ruling on 2026-09-11 was one sentence: **the warning must reach the
USER's terminal.** #95 made the spawn refusals durable and persisted the
escalation counter; the evidence existed, and nothing said it out loud. This is
the half that does.

**The channel, measured and then documented.** The owner ran a probe on
2026-09-11: a SessionStart hook that exits 0 and prints JSON with a top-level
`systemMessage` gets that text DISPLAYED in the terminal (`SessionStart:startup
says: …`), non-blocking, while `additionalContext` and stderr do not show. The
current hooks reference — https://code.claude.com/docs/en/hooks (the old
docs.claude.com path 301s there) — says the same thing and adds the rule that
decides the shape: **when a hook's stdout parses as JSON, the raw stdout is NOT
also added to context; only the JSON's fields are.** The exact names, verbatim
from that page: `systemMessage` ("A message shown to Claude in the UI. For most
events, this is added as a system message in the conversation."), and for
SessionStart `hookSpecificOutput: { hookEventName: "SessionStart",
additionalContext: "string to add to Claude's context" }`, with plain-text stdout
added as context for `UserPromptSubmit`, `UserPromptExpansion`, `SessionStart`
and `PostModelSwitch` and only those.

So: the wake rides ENTIRELY in `additionalContext`, byte for byte what plain
stdout would have carried, and **a day with nothing red prints the plain form it
has printed since day 0**. The JSON wrapper is a transport that has been measured
once, on one host, by one probe; a healthy session does not get to be the place
it is tried again. `hostDelivery` stays pure, takes the notice as an argument,
and a test holds the two forms to each other.

**Red only, and only at SessionStart.** Amber is `doctor`'s to print; a notice
that fired on one un-embedded memory is a notice people learn to scroll past, and
the owner asked for a warning, not a nag. Nothing at all on
`user-prompt-submit` — that hook fires every turn.

**The reading is bounded and cannot fail the wake.** `doctor.ts` is one library,
called by the console and by `ClaudeCodeAdapter#notice`, so the two cannot
disagree about what red means. At session start it runs under a 150 ms budget
(the credit seam's number, for the same reason), checked BETWEEN finding groups —
config, credentials and the checkout first, because those carry I32's own
signature — and what the budget cut off is a finding rather than an omission.
Every failure returns null and leaves one `adapter.doctor.failed` ring row; an
observer returns null before any read.

**The one thing the console does differently from the hook, and it is the whole
point.** The console loads the credentials file against a SCRATCH environment, so
what it reports is what the FILE holds. Counting its own shell would have read
green all week on the owner's machine — his `~/.zshrc` exports both names, and
hook processes inherit neither (measured day 0). What the shell has and the file
lacks is reported as its own clause instead. The hook hands in its own load,
whose `skippedPresent` names what ITS environment answered, because there the
environment is the environment the worker will be spawned with.

**`credentials set` writes the value nowhere it can be read back.** Not argv
(argv is shell history, and a key in shell history is a key on disk in plaintext
forever), not stdout, not an error. stdin, or one named environment variable, and
the console says `set <NAME> in <path>`. The mode is set twice — `writeFileSync`'s
`mode` applies only on create, so `chmodSync` is what actually holds the 0600
promise on a file that was already there.

## Which checkout is live (2026-09-14)

The hooks are invoked BY ABSOLUTE PATH out of `~/.claude/settings.json`, so the
install tree's working state is the memory layer the owner is using. Twice in one
day that mattered: a peer session developed a branch in that tree and it was live
for seven minutes, and after a merge the tree sat DETACHED at an older sha for
thirty minutes while "it's merged" was true of the remote and false of the
machine.

So `doctor` grades the checkout, and the grade is against the local
`refs/remotes/origin/master` as last fetched — never the local `master` branch,
and never by fetching (a network call on a foreground hook is the one thing the
wake's contract forbids). HEAD IS origin/master, branch or detached, is GREEN:
detached at origin/master is the deploy state, not a fault. An ancestor of it is
AMBER (`behind`, with the count) — old code, but merged code. Anything else is
RED, and tracked modifications are RED wherever HEAD sits. `--untracked-files=no`
on purpose: the shared tree carries untracked files by design, and they change
nothing about what runs.

The root comes from the RUNNING CODE's own path (`import.meta.url` up to the
package root) and from no configuration value — that is what makes the hook grade
the install tree and a console run from a worktree grade the worktree, each
correctly. Every git call is `spawnSync` and never throws; a git that will not
answer, and a repository with no `origin/master`, are neutral and leave no row.

**The reading has its OWN budget, and that is the correction the review forced.**
`readCheckout` runs before `doctorFindings`, whose deadline starts when it is
entered — so seven `spawnSync` calls at `CHECKOUT_TIMEOUT_MS` (2 s) each sat
outside every budget this adapter had. Measured against a git shim that sleeps
1.2 s: **7.81 s of foreground session start.** `CHECKOUT_BUDGET_MS` (1,000 ms) now
bounds the whole reading, each call gets what is left of it, and past it the
reading is `unreadable` with `timedOut` — a `timeout` ring row, and no durable
row, because "we ran out of time" is not a state of the checkout. It is its own
budget rather than a slice of the notice's 150 ms because five process spawns on
a cold machine can exceed 150 ms on their own, and a grade that timed out every
morning would be missing on exactly the mornings the tree HAS wandered.

One durable `adapter.checkout` row per session start — reason, branch, short sha,
tracked-modification count, `behindBy`, `originMaster`, date — latched per
date+head+dirty+**reason**, so a day on master leaves one row and a day that
wandered leaves one per state it wandered into. The reason belongs in the latch
because the other three do not move when the grade does: a `git fetch` in the
shared tree moves origin/master under the same clean head, so the morning's
`master` becomes the afternoon's `behind` — and without it the day's record still
said master. The daily's split is `adapter.checkout:off-master` (every reason but
`master`), so "what code produced this day's numbers" is answerable from the
record instead of from memory.

## The notice is capped, and the wake outranks it (2026-09-14)

The host caps every hook output string at 10,000 characters and replaces anything
longer with a preview and a file path (code.claude.com/docs/en/hooks: "Hook output
strings, including `additionalContext`, `systemMessage`, and plain stdout, are
capped at 10,000 characters"). For PLAIN stdout that is survivable. For the JSON
envelope it is fatal: replace the printed object with a preview and the stdout no
longer parses, `additionalContext` is never read, and the whole wake is gone.

The envelope is bigger than what it carries — JSON escaping costs a character per
newline — and the measured case is close: a 9,038-byte wake plus a 352-character
notice is **9,618 characters** of stdout. So two limits, both named:

- `NOTICE_MAX_CHARS` (400) caps the notice itself, truncating with `…` and always
  keeping the trailing `run: counterparts doctor` — what is cut is the
  explanation, never the way to read all of it.
- `ENVELOPE_MAX_CHARS` (9,500, in `bin/hook.ts`) decides the FORM. Over it, the
  hook prints the plain wake and drops the notice, leaving an
  `adapter.notice.dropped` ring row with both lengths.

**The trade, stated plainly:** on a red day with a full wake the terminal may see
nothing, and the warning lives only in `counterparts doctor` — which the notice's
own last line is telling the owner to run anyway. The alternative is a session
that starts with no memory at all, and memory is the thing the session cannot be
had without.

**2026-10-10: measured, and the cap is per field.** On Claude Code 2.1.296, with 19
`claude -p` probes in an isolated project, each checked against its session transcript
(`~/counterparts-notes/2026-10-10-session-start-limits.md`): the 10,000-character cap
applies to each STRING FIELD (`additionalContext`, `systemMessage`) and to plain stdout,
not to the JSON stdout as a whole; it counts characters (9,800 accented characters, 23,483
bytes, arrived whole); exactly 10,000 passes. An over-long envelope parses: a 12,637-
character escape-heavy one carrying a 9,900-character field, and a 10,488-character one in
this hook's own shape (`systemMessage` 376 + `additionalContext` 9,910), both arrived with
every field whole. A field past 10,000 is replaced by a ~2,000-character preview and a file
path, and the JSON still parses. The current docs say the same ("For JSON output, each field
is measured separately"). Whether the 09-14 host behaved the 09-14 way was never measured.
So `ENVELOPE_MAX_CHARS` (9,500 of whole envelope) is gone: `bin/hook.ts#fieldsFit` holds
the model's text and the person's line each to `TUNABLES.HOST_OUTPUT_CHARS`, the one place
the host's number lives, and the notice is kept whenever both fit — on the measured 9,038-
byte red morning it now shows. The adapter sizes the same way (`hooks.ts#sessionStart`'s
room and `recallRoom`): the model's field in bytes against the cap in either form, the
person's lines costing it nothing, and no escape reserve (`ENVELOPE_ESCAPE_RESERVE` and
`envelope.ts#escapedBytes` went too). What follows in practice: a plain reminder, the dream
offer and the update notice ride beside a full wake or a full recall instead of waiting for a
roomier turn; they wait only when the model's own field would pass the cap. The
`adapter.notice.dropped` row keeps its shape: `envelopeChars` is still the whole object's
length, a fact for the record, and `limitChars` is now the per-field cap.

## "Newest row" can be unknown, and says so (2026-09-14)

`Store.eventLog` is `ORDER BY seq ASC LIMIT` (the missing DESC read is filed in
`cli/INTERFACE-GAPS` §10), so `doctor` finds the newest row of a name by widening
a day-window ladder and trusting only a window that came back SHORTER than the
limit. The unbounded window at the end of the ladder was exempt from that rule —
so a name holding more than `NEWEST_LIMIT` (4,000) rows, all older than the widest
window, was read off the 4,000th-OLDEST row and graded on it. A store that swept
4,000 sleep cycles could be reported RED about a night long past. A full unbounded
window is now UNKNOWN: a neutral finding that names what was not read and claims
nothing about the store, because a confident wrong answer is the one thing a
diagnostic may not produce.

## The scope followed the shell, and everything but the deposits went with it (2026-09-17)

`hookScope` preferred the hook payload's `cwd` on a measurement from 2026-09-04 that
read it as "the project directory". It is not: the host documents it as "current
working directory (follows Claude into worktrees)", and every piece of work in this
repository happens in a worktree. So a session's spans, boundaries and coverage reads
moved with the shell while the MCP server's scope stayed fixed at launch — and a
deposit only covers spans in its own scope. One session on 2026-09-17 filed spans in
four directories and deposits in one; two worktree scopes on the owner's store hold 298
fallback memories and zero authored ones, because everything the session wrote
elsewhere stayed uncovered until the crash fallback rewrote it twelve hours later.

Three things the repair turned on, none of them obvious from the outside:

**The session registry was already the right answer, and nobody was reading it.**
`recordSession` has refused to rewrite a scope after a start since the day it shipped
("`start` owns the scope, so a hook firing from a git worktree cannot rewrite the scope
the server matched against"). The record held the correct directory the whole time; the
hooks simply never read it back. `sessionScope` does, and the one string it returns is
the same one `requireBoundSession` matches a deposit against.

**A compaction fires SessionStart.** `source` is `startup`, `resume`, `clear`, `fork`
or `compact`, and only the first four open a session. Treating all five as a start would
have re-anchored a long session's scope at every compaction — the same bug through a
different door — so an unrecognised or absent `source` deliberately does NOT re-anchor a
session that already has a record.

**`CLAUDE_PROJECT_DIR` reaches the MCP server too**, which is what makes the two
adapters agree by construction rather than by both happening to have the same working
directory. What the server's spawn cwd actually is, the host documents nowhere; it was
measured once with `lsof`. The variable is documented, stable across `cd`, `/add-dir`
and worktrees, and exported to hooks and stdio servers alike.

And the scope had to become CANONICAL on both sides: span streams, cursors and coverage
files are named from a hash of the exact string, so `/tmp/x` and `/private/tmp/x` are
two memories of one directory. `sameScope` had been canonicalising for the BIND since
the beginning; the filing had not.

## One week of who did the writing, in the doctor (2026-09-17)

Finding 12 measured the crash fallback out-writing the session itself 4.5 : 1 over the
run, and every visible surface read healthy while it happened. The two facts that would
have shown it were already in the store and were simply never read out: how often the
session was OFFERED the pen (`adapter.ask` by `outcome`), and how much of the week's
memory it wrote (`memories.source`). The `Authorship` section reads seven CALENDAR days
of both — calendar, because the lived-day clock is advanced by the worker and has run
seven lived days across fifteen calendar ones on this very store, so a lived-day window
would have hidden exactly the weeks the worker was stuck.

It counts `outcome` and not `reason` on purpose: `outcome` is a three-word closed
vocabulary and `reason` is a finer one that is being renamed elsewhere. A diagnostic
keyed on a string in motion is a diagnostic that reads zero one morning and nobody
notices.

Amber on two comparisons — the day's cap refusing more asks than it raises, the fallback
out-writing the author — and never red: this is a balance, not a fault.

**Since 2026-09-24, green with counts.** The two ratios became plain counts in the detail —
a refused ask is not a lost session — and the "too new to grade" clamp went with them. The
one loss the line could name, a session owed a write-up past `WRITE_UP_WAIT_DAYS`, is the
`Crash write-up` line's amber; Authorship carries the same count as detail (or "unknown"
when it could not be read), so one loss shows as one amber line. The owed reading walks
every scope's words, so it is read once per doctor run, shared by both lines, and skipped
by the budgeted session-start reading.

## A bad scopes entry fails open; a bad file fails closed (2026-10-30, restating #92's ruling)

`parseRegistry` refuses an entry it can't read, by name, and that folder reads `unset`, which is on.
A file that won't read at all closes every folder for a background writer (`scopes.ts#foldersOn`:
the catch-up, the night's fence), while a hook still fails towards on. So a typo in one entry of an
off folder opens that folder to the night until the file is fixed. That is the #92 ruling, kept on
purpose: the file's own trouble is reported at every door. Noted so it isn't lost.
The night holds on a file that won't read, not on a bad entry (2026-10-30, review of #688): `runNight` ends
`could-not-start`, reason `folder-setting`, no child asked, and doctor's `night-held` is red until it's fixed.

What won't read is `parseRegistry`'s whole-file list, and it's wider than junk: a file with no `version`, a
`version` this copy doesn't read (a rollback past a future bump), and a BOM all hold the night, as they already
stopped the catch-up. A wrong permission or a directory in its place does too. Absent doesn't, and neither does
`{}` (2026-10-30): an empty object names nothing, so it's the empty registry, for the hook and the catch-up too.

## What an adversarial read of the scope registry found (2026-09-15, PR #92 review)

Five findings, and four of them are one mistake wearing different clothes: the
fail direction of every unknown in this feature is `unset`, and `unset` is **on**.
Anything the registry cannot answer therefore resolves toward recording, which is
the direction that cannot be taken back.

**The retroactive capture (F1).** A session under `off` writes nothing at all —
that is G19, and it is the point. But "nothing" includes the span cursor, so when
the directory came back on mid-session the next boundary sliced the transcript
from 0 and deposited the entire off conversation. Measured: six marker hits. The
seal (`hooks.ts#sealJoinedLate`) moves the cursor without depositing, and the
only adapter-reachable way to do that today is `captureSpans` with placeholder
turns whose source `enters()` refuses — the ALL_EXCLUDED arm advances the cursor
and appends nothing. **The core ask this leaves open:** a `SpanBuffer.sealCursor
(scope, session, turns)` would say what this means instead of arranging for it.
The order — cursor first, session record only if it moved — is what stops a
half-done seal from making the NEXT boundary treat the session as ordinary.

**Two silences that are not the same silence (F2).** `off` is silent because the
owner said leave this alone. A registry that could not be READ has said nothing,
and its `unset` fail direction turns every `off` in it back on. Whole-file-fail
made that worse rather than better: one typo'd mode turned every correctly typed
`off` beside it on, to protect the bad one — which the hook could not honour
anyway. Per-entry now, refused by name, with one stderr line — the same sentence
in the hook and in the server at launch, where the inline version covered only a
whole-file failure — at SessionStart
(after the `off` return, so an off directory stays byte-silent) and
`scopeRegistry` on the wake's durable row. Both writers refuse to drop an entry
they could not read, because every write rewrites the whole file.

**Two writers, no compare-and-swap (F3), and a tie-break that could resolve
toward `on` (F4).** The console and the MCP tool both read-modify-rename; the
second rename deleted the first's entry. `writeScopes` now re-reads the bytes
immediately before the rename and re-applies the caller's change once against
what is actually there. A call WITHOUT that argument is still a plain overwrite —
it is what `--force` needs — so a new caller that read the file first owes it.
The duplicate-key tie (one directory, two spellings, only possible by hand) now
goes to the more restrictive mode.

**And one that is only about trust (F5):** `--note ""` cleared on the console and
carried on the tool. Two doors to one setting have to mean the same thing by the
same words, or the setting is not one thing.

## The credit seam translates a handle before it judges it (2026-09-15, G50)

`creditAtBoundary` takes its expansions from the transcript, raw: whatever the
model put in the recall call's `ids` / `handle`. `recall/reference.ts` credits
literal `mem_…` addresses out of that list and resolves nothing — deliberately —
so a session that expanded a memory by its exact TITLE, read the whole body, and
answered from it left a row saying `expanded: 0, unresolvedHandles: 1`.

The resolution belongs to whoever performed it, which is the MCP tool, so the
tool records it (`adapters/expansions.ts`) and this hook translates the
transcript's own handle with it on the way in. **What the transcript decides is
untouched**: which handles the session used, and in which slice. The row gained
`resolvedHandles` beside `unresolvedHandles`: the pair is what proves the seam
live in a daily — and `expansionsRead` beside them, because a zero that cannot
say whether the table was idle, absent, unreadable or corrupt is exactly the
shape I32 hid in. Its values are `ok`, `absent`, `unreadable`, `corrupt`, and
`not-read` for a slice that carried nothing to translate (the file is not opened
then).

**"The fix cannot widen credit" was the claim, and it was wrong** — it is written
down here because the correction is the whole lesson. The transcript says which
handle and when; what it cannot say is whose ANSWER resolved that handle, and the
log is one table shared by every session on the machine. Three askings get no
answer at all and therefore leave no shadow behind them (a call that never
reached `expandHandle`; a `{ handle, question }` refused as `both-arguments`
before the handle path exists; a refusal whose write failed), and each of the
three still leaves the title in the transcript for a boundary to translate —
through the only line in the log, which may be the owner's resolution of a
confidential memory.

**The refusals are still recorded, and the SCOPE is what makes them a boundary.**
Every handle-path outcome leaves a line, a refusal leaving `null` — a shadow that
translates nothing and, being the newest answer, overrides the earlier resolution
of the same handle. On top of that, every line carries the project the resolving
server was serving, and this hook asks for only the lines matching `input.scope`.
A resolution from another project cannot answer this project's handle, which
covers all three shadowless routes at once; it also retires the opposite race the
first draft accepted, because a stranger's shadow now carries the stranger's
scope and never reaches the owner's boundary.

The comparison is `sessions.ts#canonicalScope`, the same one the MCP server
trusts to bind a session, and a disagreement between the two sides costs a
translation — under-credit, the direction this seam may err in. A line with no
scope is dropped for the same reason.

**And a floor, because a project is a place and not a conversation.** One
directory's table holds Monday's session and Tuesday's, so the scope alone still
lets last week's resolution answer a title this session merely typed. This hook
reads the asking session's own `startedAt` out of the registry it writes itself
and translates only records stamped at or after it. A session whose first hook
event is this Stop has no record yet — `claim()` runs before
`noteSession("boundary")` — and so gets no floor; two sessions running at once in
one directory still share the table inside the overlap. Both are recorded in
`mcp/INTERFACE-GAPS` §9 rather than papered over.

Two limits, recorded rather than hidden. The log is read only when the slice
carries an expansion at all, so an ordinary Stop still opens no extra file. And
compaction racing an append can still lose a line, though the window is now two
syscalls wide rather than a whole file write: `compactExpansions` keeps the byte
length it read and splices whatever arrived back onto the temp file immediately
before the rename. That matters more than it first looked — a lost line is only
"under-credit" when it is a RESOLUTION. A lost SHADOW puts the resolution it was
overriding back, which is the leak, not a cost. Closing the window entirely
would take a lock two long-lived processes share, in the hot path of a tool that
may not fail, which is why it is narrowed rather than closed.

## The wake's arrival was checked against nothing (2026-09-17, S2)

`adapter.wake.delivered` has 0 rows on the live store since 2026-09-03. Two
faults, and the second is the interesting one.

**The field nobody set.** The check sat behind `input.sentinelSeen !== undefined`
and `sentinelSeen` was declared on `HookInput` and populated by no caller;
`toHookInput` — the only live constructor of a hook input — never mentioned it,
and neither did anything else in the repository. It was an interface waiting for
a host that was never asked for it.

**The map that could not survive its own process.** The expectation it would have
compared against lived in `this.expected`, a `Map` on the adapter instance. Every
hook is a fresh process. Even a populated field would have met `expected = null`
at every turn of every session — the same shape as I32's refusal counter, which
also counted "consecutive" inside a process that lives for one turn. This
repository has now shipped that mistake twice, which is worth writing down: **a
value read in a later hook than the one that wrote it has to be on disk.** The
adapter has exactly one place for that, the session registry record, and it now
carries the wake's sentinel beside the configuration path and the scope-ask mark.

**What it reads.** The host records a SessionStart hook's output in the
transcript as its own entry: `type: "attachment"`, with `attachment.type:
"hook_success"`, the hook's command line, what it printed (`stdout`) and what the
host says it injected (`content`). Measured 2026-09-17 on Claude Code 2.1.274,
that entry is line 3 of a fresh session's file, before the first user message,
and both sentinels stand inside it. `parseTranscript` skips attachments on
purpose — injected context is not conversation — so the check has its own small
reader (`transcript.ts#readWakeArrival`) that skips everything else.

**Bounded, because the file is not.** 256 KiB and 40 lines from the front, one
`read` at offset 0. The answer is always in the first handful of entries and a
long session's file reaches megabytes. Measured on a 5.4 MB transcript: 0.06 ms
median, 0.62 ms worst of 300 runs, against a wake of 8,908 bytes found four lines
in. It runs ONCE per session — the flag that says so is in the same record — so
the ongoing per-turn cost is the registry read alone, ~0.008 ms. And it opens
REGULAR FILES ONLY (stat, `O_NONBLOCK`, fstat): the path comes from the host's
payload, and opening a FIFO blocks until somebody opens the other end, which
would hang the prompt until the host's own hook timeout.

**The verdict comes from the tail sentinel alone**, which is what the sentinel is
for: "verify arrival from the last line". The head sentinel, the printed copies
and the measured lengths ride on the row as evidence. Six answers: `delivered`,
`truncated` (the tail is not in what the host injected), `mismatch` (a wake
arrived and it is not this session's — what a resumed session whose record was
pruned produces, because the head of its file holds the original run's
attachment), `printed-unverified`, `not-found`, and `no-wake-expected` (a cold
start's bootstrap line states no sentinel, so nothing checkable was handed over;
the file is not even opened).

`printed-unverified` is the sixth, added by the review of this work
(2026-09-17). `content` is a field of the host's private format, measured once;
the first draft read its absence as an empty injection and therefore answered
`truncated` — the one word in the vocabulary that means v1's eleven-day
silent-loss bug is back — for every session on any build that stops recording
it. When the field is absent the printed copy answers instead, and the row
carries `contentRecorded: false` so the two cases stay apart.

**The search is linear and the matched text never leaves the reader.** The
sentinel patterns used to run against the whole attachment with a leading
`[^>]*`, which backtracks: 680 ms at 200 KB on a body holding thousands of
unterminated sentinel prefixes, four times per attachment, on the prompt path.
The prefix is now located with `indexOf` and the anchored pattern runs on one
bounded slice. And the sighting carries numbers and flags only — the expectation
is compared inside the reader, because a sentinel is found INSIDE a bundle of
memories and the characters around it are the owner's.

**Two things it deliberately does not do.** It never creates a session record: a
boundary that finds none is how the retroactive-capture guard recognises the
`off → on` flip (#92 review, F1), and a record written from the prompt path would
take that evidence away. And it writes the durable row BEFORE the flag, so a
failure duplicates a row rather than closing the question with nothing recorded.

## The daily copy is beside the store, and it is the only thing that deletes (2026-09-18, F2)

The owner's memory had no automatic protection at all against a corrupt or wiped
database: `counterparts backup` existed, nothing ran it, and — the part that
matters for a project whose whole absence discipline is about telling "never
happened" from "gone" — **nothing said so**. A store copied every night and a
store never copied once were the same silence.

Four choices this took, and why:

**The step is in the worker, not in the cycle.** `bin/runner.ts` runs it fourth,
after `sessionEnd` returns and inside the `finally`, so the copy happens on the
failed path too — the day the worker breaks is the day a backup is worth most —
and so the store is still open when it is taken. It is not a `core/sleep/` phase
on purpose: sleep must not learn that the floor is changing.

**Rotation lives in an adapter because rotation deletes.** The store exports no
delete of any kind (store §5 G2), and every rule about what may go is in one file
a person can read start to finish. The refusals are the design: a directory
inside the store, a directory containing the store, a filesystem root, the home
directory, v1's live stores, a symlink whose TARGET is any of those. Both sides
are `realpath`ed before they are compared — `resolve` does not follow links, and
on macOS `$TMPDIR` is itself one, so a check comparing a realpathed side against a
merely resolved one says "no" to the same directory. A path that does not exist
yet is normal on a fresh install, so the deepest existing ancestor is realpathed
and the rest put back on.

**The partial name is the real protection against the watchdog.**
`cli/snapshot.ts#snapshot` is fully synchronous — `copyFileSync` per file — so the
`AbortController` this process arms cannot interrupt it — and, corrected by the F2
review (N-1), **nothing kills the worker either**: `spawn.ts` spawns it
`detached: true` and never calls `.kill()`, and the worker's own watchdog only
`abort()`s a signal on an unref'd timer. An overrunning copy runs to completion.
The partial name is still the right protection, but for the reasons that actually
apply — machine sleep, a shutdown, a `kill -9` by hand (the reviewer proved that
last one on a 12,000-file store: signal 9 mid-copy left exactly one entry,
`.partial-…`, which a later run swept while taking a real copy in the same pass).
So the copy goes to `.partial-<instant>-<pid>` and is RENAMED
into place: a process killed at any instant leaves either a complete snapshot or
something that is not a snapshot by name, and there is no state in between. A
partial is swept by a later run only once it is older than `PARTIAL_STALE_MS`,
comfortably past the watchdog, because deleting a fresh one would be this module
destroying a concurrent run's copy.

Measured on a synthetic store larger than the owner's — 18,800 files, 78 MB —
**one copy takes about 2.3 seconds** against a 300,000 ms watchdog
(`TUNABLES.WATCHDOG_MS`). It collapses to a handful of files on the rows-only
floor. The cost is not a concern; the retry cost was, which is why a failing copy
is tried at most three times a calendar day rather than at every boundary.

**Which skips leave a row.** `already-today` and `attempts-exhausted` write
nothing — today's `snapshot.taken` row and the failures they counted already are
the record, and a row per boundary is a flood rather than a fact. `no-default-dir`
writes nothing either: it is a configuration fact that will not change on its own,
so doctor's Snapshot line says it in words. Everything that stopped a copy that
should have happened is a `snapshot.failed` row with its `reason` and `step`, and
the directory refusals are deduped per calendar date.

**No lock between two workers, on purpose.** Two runs that overlap on the same
UTC day both see no snapshot for today, both copy into their own pid-stamped
partial, and both rename — so a day can end with two copies and two
`snapshot.taken` rows. Both rotations may also report deleting the same
directory, because `rmSync(..., { force: true })` swallows the second. Every part
of that is the safe direction (an extra copy, a duplicated record), and a lock
file would be a new thing that can go stale and refuse a backup on the day it
matters. If the duplicates ever become noise, the gate is the place to tighten,
not the copy.

**What the adversarial review changed (2026-09-18).** Four things, and the first
is the one worth remembering.

*The live-store refusal ran on the name, not on the path.* `assertRotatableDir`
called `assertSafeDataDir` and *then* realpathed — and `assertSafeDataDir` is pure
string math that follows no links. So a `snapshots.dir` that was a symlink into
`~/.bansai` cleared the one guard this repository's first safety rule is about,
and the directory came back as rotatable. The copy was refused further down, but
`cleanPartials` runs before that. It is checked on both spellings now, and the
check is injectable for one reason: `os.homedir()` cannot be moved under bun, so
the forbidden roots cannot be relocated into a temp tree, and a stand-in is the
only honest way to prove the ORDER without pointing a test at the owner's real
v1 memory.

*A typo in an optional backup setting stopped memory.* `"keep": 0` — or `"14"`
with quotes — made `loadConfig` return the observer config with `dataDir` gone, so
from the next hook on nothing was captured and nothing recalled, with one stderr
line that goes nowhere. This one block is read leniently now: each bad field falls
back to its default, the parse records which and why, and doctor says it. It is
the only lenient block in the file, and it should stay that way — the strict rule
is right for a knob whose wrong answer makes the adapter ACT (an egress switch, a
path this package opens). A backup preference is not worth memory.

*Doctor counted the row, not the directory.* Deleting every copy from disk left
the line reading green, "1 kept", for a full day. It counts the directory now and
says so when a row claims a copy that is not there.

*Nobody was told how to restore.* A snapshot opens and reads perfectly and
`search()` returns nothing until `verify --rebuild`, because `cache/` is
classified out of the backup set on purpose. The steps are in CONTRACT §5 G25 and
are printed as doctor's remedy on every Snapshot finding that is not green.

Smaller, same pass: a watchdog abort no longer spends one of the day's three copy
attempts (`step: "aborted"`, not `"copy"`); a failure window too full to read now
leaves one row rather than stopping backups in silence; the finished copy is
opened and `PRAGMA quick_check`ed before the rename makes it a snapshot; a
rotation candidate must hold something the store's LAYOUT classifies, so the
delete rule is "a directory this package wrote" rather than "a directory whose
name looks like one"; the sweep matches the whole partial shape rather than the
prefix; `snapshots.dir` and `mirror` must be absolute and non-blank; and the
snapshot's name now takes its DATE from the run's date, so a boundary straddling
UTC midnight cannot file today's copy under tomorrow.

**One thing deliberately not fixed:** a future-dated directory (a laptop waking
with a bad RTC) sorts newest and holds a `keep` slot forever, so the owner keeps
thirteen days of history instead of fourteen. Deleting it would mean destroying
bytes on the strength of a guess that a name is wrong. It is counted instead — on
the `snapshot.rotated` row and on the doctor line — so the "silently" is gone.

**Land F1 (WAL + busy timeout) before or with this.** `vacuumInto` opens a second
connection on the canonical database at every boundary, which under today's
`journal_mode=DELETE` is a new `SQLITE_BUSY` surface at exactly the moment I38
("database is locked after a Stop") is about — and three busy boundaries would
spend the day's whole copy budget. The existing `cli.test.ts` case holds an open
write transaction across the copy and passes, so the common case is fine; this is
an ordering preference, not a defect. Re-measure after F1 lands.

**What the SECOND adversarial read changed (2026-09-18).** One finding, and it is
the same shape as the first review's: new code in the one decision that deletes
had gained a way to stop deleting without saying so. The LAYOUT rule added for
MINOR-7 — a rotation candidate must hold something the store's layout classifies
— dropped a rejected candidate from the directory read entirely, so it was
invisible to rotation, to "today's exists", to `kept`, to `oldest`, to doctor and
to every row. `LAYOUT` is read at runtime, so the rule can change underneath
copies that already exist. The rule is unchanged; rejections are now counted and
named, on the rows and on the doctor line.

Also from that read: the mirrored copy is verified before its rename, exactly as
the primary is (a `cpSync` that returns having written a truncated tree would
otherwise be renamed into place and rotate a good copy out of the mirror); a
mirror equal to, inside, or containing the primary directory is refused in words
rather than dying on a raw `ENOTEMPTY` — a second location inside the first dies
with the same disk and doubles local storage while nothing says there are two
trees; `verifyCopy`'s `finally` swallows a close failure, so "it never throws" is
structural rather than true only because the runner catches; a run `date` that is
not a calendar date falls back to the clock and says so, because it would
otherwise build a name matching neither pattern — a full copy at every boundary,
never rotated, never swept; the `ignored` phrases are stripped of control
characters and bounded before they reach a terminal; "future" is compared as
calendar dates so doctor and rotation cannot disagree by a day; and a partial
whose mtime is in the future is swept rather than kept forever by a negative age.

**Two facts about the copy are now pinned by a test, and they are a cross-PR
coupling.** `VACUUM INTO` writes a ROLLBACK-mode database even from a WAL source,
and `verifyCopy` does not convert it — F1 makes WAL conversion opt-in and
`verifyCopy` calls `openDb` with no options. Both were measured by the reviewer
rather than asserted anywhere, and a WAL-mode database cannot be opened on
read-only media, which is exactly where archived backups end up. Adding
`{ wal: true }` to that one call would convert every snapshot at verification
time. The test reads the header bytes and checks for sidecars, and it holds on
either floor.
## The quiet hook now says when it is a fault (H1, 2026-09-18)

"A failed hook is a quiet hook, never a failed session" (§5 G2) has been right
since day 0, and the quiet was the part that hurt. The stand-down line goes to
stderr, and on this host a hook's stderr goes nowhere the owner looks. Three
reviews in one day hit the same wall from three directions: fully removing a
belief left a row that made `Counterpart.open` throw at every session start; a
missing prose file on ANY schema row does the same thing today; and a `--config`
typo stood the adapter down just as invisibly. Each of them costs no wake, no
recall and no capture in EVERY session, for as long as it lasts, with every
visible surface green — which is I32's shape again, and the constitution's own
sentence about silence not masquerading as health.

**What is new is a classification, not a channel.** The channel is the one I32's
close already measured and the red notice already rides: a top-level `systemMessage`, which
this host DISPLAYS, non-blocking, on SessionStart and UserPromptSubmit. What
`bin/hook.ts` could not do before was tell its two kinds of stand-down apart, so
`standdown.ts` is where that judgement lives and where its vocabulary is kept:

- **Deliberate, and unchanged.** A directory scoped `off` (G19, silent on both
  channels, and the `off` return still comes first so its silence stays
  byte-for-byte); an observer with no store to read (`STORE_UNINITIALIZED`); the
  explicit-dir guard's two refusals. The guard is the interesting one: in a real
  session it is a fault from the owner's point of view, and it is also the normal
  state of every agent and test shell in this project, all of which export
  `COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1`. `describeGuardRefusal` already gives it
  a sentence with the entry point's own remedy; a red line in every hermetic
  shell is how a warning becomes wallpaper, so its treatment is kept.
- **A fault, and said once.** Everything else, including the two refusals of a
  configuration somebody NAMED. One `systemMessage`, exit 0, and nothing else in
  the object: no wake, no `additionalContext`. The stderr line stays.

**Once per session, and the marker cannot live in the store.** The store is what
failed, and UserPromptSubmit fires every turn, so the mark is a file beside the
session records — `<dataDir>/sessions/<id>.standdown.json`, the directory
`sessions.ts` and `expansions.ts` already use, which needs no database. Host
state, never memory: an id, a time, an event name and a code. SessionStart always
says it (a compaction re-fires it, and the owner has just had his terminal
rewritten); UserPromptSubmit says it only while the session has not been told.
Two stand-downs leave NO mark and therefore say it every turn: a named
configuration that could not be read (nothing has named a store yet, so there is
nowhere to keep one) and one that did not typecheck (`hostConfig` has by then
resolved `dataDir` to the DEFAULT store, and not touching that store's host state
is the whole reason that stand-down exists). A mark that cannot be written is
swallowed and the message is shown anyway: repeating is noise, and silence is the
incident.

**One ordering rule that is not obvious.** Nothing may be printed after the wake.
The host reads stdout as JSON only when the WHOLE of it parses, so an object
printed after a plain-text wake would turn the wake into ordinary text and inject
the warning into the model's context instead of showing it to the owner. The
`Said` record carries `wroteStdout` for exactly that, and a fault thrown after
the wake went out stays on stderr alone.

**And `doctor` reads the open.** Its `Store` finding reads the DIRECTORY, so it
could print GREEN Store while `Counterpart.open` threw at every session start —
which is what happened. `readCounterpartOpen` does an OBSERVER open of the
counterpart the way a hook's read path does it, including the `Schemas` index
scan that reads every schema row's prose, closes immediately, and reports in the
hook's own words. `STORE_UNINITIALIZED` there is AMBER rather than red: an
instrument may not write at open, and the next hook running as owner initializes
or migrates the same store — red would make the console lie for the window
between a deploy and the first hook after it.

**A fault is PERSISTENT or TRANSIENT, and the difference is what keeps this from
becoming wallpaper.** The first draft said "memory is OFF for this session" about
everything, and then measured what that would mean. I38 — `database is locked`
when a hook meets a store another process holds — is a stand-down like any other
and it reaches UserPromptSubmit: over 15 scripted sessions on a fresh store,
2026-09-18, **5 of 45 prompt events on `origin/master` (039cd5d) and 3 of 45 on
the first draft of this branch** wrote the stderr line. Roughly one prompt in ten
on a HEALTHY store. Saying "OFF for this session" about it is untrue — the turn
was skipped, the next one is fine — and at that rate it is a line people learn to
scroll past, which is the failure mode this whole entry is about arriving by the
other door.

So `describeFault` asks `db.ts#isLocked` — the same predicate F1's WAL conversion
swallows its own contention with, imported rather than mirrored — and a busy
database gets its own wording and its own rule:

- **At a prompt**, the first one is counted in the mark and stays on stderr; from
  the second it says `Counterparts skipped this turn: the memory database was
  busy (database is locked). If this keeps happening, run: counterparts doctor`,
  once per session. One blip is noise; a repeat inside one session is a signal.
- **At SessionStart** it says it the first time, in its own words —
  `Counterparts could not load memory at session start: the memory database was
  busy. This session has no wake; recall will work once the database is free.` —
  because a lock there costs the whole session's wake and that event does not
  come round again.
- **The two counters are apart**, so a session that met a busy database still
  hears about a store that will not open.

**And after F1 the noise is gone.** Re-measured on the merged branch with the same
harness, 2026-09-18: **0 of 90 prompt events over 30 sessions**, and 0 on
`origin/master` (03297c6) over 15 — down from 5 of 45. WAL is what did it; the
second-occurrence rule costs nothing now and is the floor under the next time a
store is contended for some other reason.

**What could not be tested with a process.** The transient DISPLAY path. A
contended database is a race, and under WAL a reader is not blocked by a writer
at all, so there is no way to schedule one from a test. The rule is proved
exhaustively over `decideSay`, which is pure; the wiring either side of it — the
hook reading this session's mark and writing back what the rule decided, whole,
transient counters included — is proved by a real process.

## Three things the adversarial review found, and what they taught (2026-09-18)

**A flag doing two jobs came apart on the event that fires every turn.**
`wroteStdout` was an ORDERING guard — nothing may follow the wake — and the first
draft also leaned on it as a DID-THE-WORK-HAPPEN guard. On SessionStart the two
coincide, because SessionStart always writes stdout. On UserPromptSubmit they do
not: an ordinary prompt with nothing to inject writes nothing. So a throw from
the `close()` in the `finally` — which is I38's own shape, the one close-time
failure this project has on record — told the owner *Counterparts skipped this
turn* about a turn where recall, capture and the session record had all just
succeeded. The fix is a second flag, `didWork`, set the moment `adapter.hook`
returns; the general lesson is that two guards that agree on one code path are
still two guards. A close-time throw cannot be induced hermetically, so the rule
is pinned as an exported predicate (`reachesTheOwner`) rather than left to a
process test that cannot reach it.

**A new writer met an old wall from the wrong side.** `said.dataDir` is whatever
the configuration named, and it is set BEFORE `Store.open` has had the chance to
refuse it — so a config naming `~/.bansai/anything` got a `mkdir -p` and a marker
file through the guard that exists so nothing here can touch v1's live memory.
It never fires on the owner's deployment; it fires for agents, reviewers and
replay tooling, which is exactly the population the guard was built for. Both
doors of the mark now ask `assertSafeDataDir` inside their own `try`, so a
forbidden root reads as "no mark" like any other unwritable one — and the message
is still shown, because the message never depended on the mark landing.

**A new escape hatch has to keep the old file's promises.** `sessions.ts` states
its writes are atomic and do not follow symlinks; the marker, a new file in the
same directory, was a bare `writeFileSync` and a planted symlink sent it through
to a file outside the store. It is now `lstat`-then-tmp-then-rename: anything but
a regular file at the path is refused, and a rename replaces a symlink rather
than writing through it.

**And one deliberate non-change.** Catching the fault inside `main` let a Stop's
`exitCode = 2` survive a later throw, where master's top-level handler always
exited 0 — so the ask would have been delivered instead of dropped. That is
plausibly an improvement and it is not this change's to make: the one thing that
moves on this branch is that two displayed events gain a `systemMessage`. The
catch sets `process.exitCode = 0` and a test pins it.

## 2026-09-20 — `adapter.spawn.started`, and a red that was crying wolf

**The other half of I32.** Every spawn REFUSAL has been durable since 2026-09-11, and a
healthy start still wrote nothing — so a worker dead all week and a week with nothing to
do left the same nothing, and `fired` could only call the mechanism blind (inventory §2
row 23). Scar §2.4 is symmetrical: a door that opened and a door nobody opened must not be
the same absence either.

One row per calendar date, latched at the store exactly like the refusals beside it. A
boundary is a hot path and a healthy machine reaches many of them; three hundred identical
rows a day would drown the log the view reads. The day's running count lives in two fixed
meta keys — two, not one per date, because nothing mows meta and the only question the row
asks of it is "how many today".

**The keyless red (new-user finding 1).** README says no API keys are required and
QUICKSTART §6 says the worker still runs the day without one. `doctor` printed RED and
exited 1 on a brand-new keyless store, and the same sentence arrived in the terminal at
every session start. All three could not be true; a careful reader concluded their fresh
install was broken and a trusting one went and bought a key.

The red is kept for the case it was written for — a key that was HERE and has gone — and
the discriminator is the STORE'S OWN EVIDENCE rather than a marker file, because the thing
that would write a marker is the thing that is missing. One `gate.chunk` row ever proves
the interpreter worked here: the crash sweep is the only interpreted write path. Two
bounded reads, one of them a single indexed row, so it stays inside the session-start
budget.

The `SessionStart` notice goes quiet with it, because a notice needs a red. That closes
finding 8 (the truncated fix sentence) sideways rather than by shortening it — the sentence
would still truncate on a store that HAS lost its key, which is worth fixing on its own.

## 2026-09-23 — the Stop ask: shorter, quieter, rarer (B1; findings #28 and #13)

The owner's four decisions, built as stated: the person reads one line and the model two;
two emission shapes behind a switch; on the user side pacing counts only what the person
typed (the assistant's replies pace as before); "nothing new" is an answer. Thresholds, the day cap and the one pacer are untouched (§13 G3: one ask,
one pacer — nothing here adds a second).

### What the host writes user-role

Measured 2026-09-23 on Claude Code 2.1.28x, reading **shapes only** (keys, flags, the
first few characters of host frames) across every transcript under `~/.claude/projects/`;
no content was copied. `parseTranscript` reads only entries with a `message.role` (and, since
2026-09-24, the person's queued prompts).

| what | the entry's own metadata | text opens with | now |
|---|---|---|---|
| the person, typed or pasted | `origin.kind: "human"`, `promptSource` `typed` / `queued` / `suggestion_accepted` | anything | `conversation` |
| a headless prompt | `promptSource: "sdk"`, no origin | anything | `conversation` (no metadata → text rule) |
| a subagent's hand-back (254 seen) | `isMeta: true`, `origin.kind: "peer"` (`from`, `senderTaskId`, `body`, `handback`) | `Another Claude session sent a message:\n<agent-message from="…">\n[Subagent hand-back] …` | `injected` (was `conversation`) |
| a task notification (266 seen) | `origin.kind: "task-notification"`, **no** `isMeta` | `<task-notification>` | `injected` (was `conversation`) |
| a coordinator's message (review: 104 user entries, plus 42 queued) | `isMeta: true`, `origin.kind: "coordinator"` | various | `injected` (caught by `isMeta` and by the non-human kind) |
| Stop hook feedback (179 seen) | `isMeta: true`, no origin | `Stop hook feedback:\n["<command>"]: …` | `ritual`, unchanged — refusals are checked before metadata |
| `/context` output, local-command caveat, skill bodies, image captions, idle notice, scheduled prompts | `isMeta: true` (some with `turnCompanion`, `sourceToolUseID`, `promptSource: "system"`) | various | `injected` |
| the compaction summary | `isCompactSummary: true`, `isVisibleInTranscriptOnly` | `This session is being continued…` | `injected` (was `conversation`) |
| slash-command echo, `!`-command | no metadata | `<command-name>`, `<local-command-stdout>`, `<bash-input>`, `<bash-stdout>` | unchanged text rule; `<bash-stdout>`/`<bash-stderr>` now `injected` |
| an interrupt | `interruptedMessageId`, no origin | `[Request interrupted by user]` | `injected` |
| a declined permission prompt (measured 2026-11-03: after the rejected `tool_result`, its own entry) | no metadata | exactly `[Request interrupted by user for tool use]` | `plumbing` since 2026-11-03 (WP1; was `injected`, and reached the night's write-up) |
| hook output (`UserPromptSubmit hook success`, `hook_additional_context`, `hook_system_message`) | `type: "attachment"`, **no role** | — | never a turn (unchanged); should a build write it as user text, bare or in a system reminder, `plumbing` since 2026-11-03 (was `injected`) |
| **a prompt typed while the model works** (review M3: 76 seen) | `type: "attachment"`, `attachment.type: "queued_command"`, `commandMode: "prompt"`, `origin.kind: "human"` | — | `conversation` since 2026-09-24 — see "Prompts typed mid-turn" below (was never a turn) |
| an API error written as the assistant | `isApiErrorMessage: true`, `model: "<synthetic>"` | `API Error: …` | `injected` (was `conversation`) |

So "UserPromptSubmit hook success" was never counted by this reader: it is how the host
*renders* an attachment to the model, and attachments carry no role. The misreadings
that paced the ask were the hand-back and the task notification. The rule
(`transcript.ts#pieceOf`): foreign → ritual (master's `classifyBlock`, both roles,
unchanged) → metadata → the new text markers → conversation.

- A block the person typed is `conversation` even if it contains a marker (a pasted
  `<system-reminder>` is still something they pasted).
- The new markers (`<task-notification>`, `<agent-message>`, `<bash-stdout>`,
  `<bash-stderr>`, `<local-command-caveat>`, the hand-back and interrupt openers,
  `… hook success:` frames) are **anchored at the start of the block and apply only to a
  user-role entry with no metadata** — a person who mentions `<agent-message>` or their
  own `PreToolUse hook error` mid-sentence is still speaking (review m1). `hook error`
  frames are deliberately not markers, for that reason.
- **The assistant's text is never reclassified by a marker** (review m2): a reply that
  explains `<task-notification>` or quotes the ask's opener stays `conversation` and earns
  recall credit exactly as on master. Only an entry the metadata says the host synthesised
  changes.
- The own-ask rule (`OWN_ASK`) applies only when the metadata says the HOST wrote the
  line, never to an entry with none.
- A line that is JSON but not an object (`null`, a number, an array) is counted as
  `corrupt` and skipped; before this it threw, which lost the boundary's capture (review
  m5, pre-existing on master).

**Changed the next day (2026-09-24):** the assistant's replies no longer count as turns —
see "Pacing counts typed turns" below.

**A gap left open:** an `<agent-message>` hand-back gets no `attributePeers` rewrite, so
capture keeps its wrapper verbatim, labelled only by `injected`. It is out of pacing
either way; whether capture should label it the way a `<cross-session-message>` is
labelled is a capture-quality question for another round.

### Prompts typed mid-turn (2026-09-24)

A prompt the person types while the model is still working reaches the model inside
the running turn, and the host writes it only as an attachment line:
`type: "attachment"`, `attachment: { type: "queued_command", commandMode: "prompt",
origin: { kind: "human" }, prompt, source_uuid, timestamp }`, sometimes `humanTurn: true`
or `imagePasteIds`, with `rendered` on the entry. `prompt` is a string, or content blocks
when an image was pasted. The same attachment type also carries host work —
`commandMode: "task-notification"`, and `commandMode: "prompt"` with `origin.kind: "peer"`
and `isMeta: true` (hand-backs) — which stays skipped.

`parseTranscript` now reads the human ones as a typed user turn at the position the line
stands in, with its own entry ordinal, through the same `blocksOf`/`pieceOf` as a typed
entry. A mode other than `prompt` (`bash`, say) is skipped; none was seen. A prompt
that opens with `/` is kept, as the same typed words would be ("/tmp is full"); the
host was never seen writing a slash command as a `prompt` attachment.

Measured on this project's 27 transcripts (shapes only): 33 such prompts, against 376
typed turns before — 409 after, about 8% of what the person typed. The queue itself is
logged as `queue-operation` lines (`enqueue`, `dequeue`, `remove` with
`reason: "absorbed_mid_turn"`); a prompt still queued when the turn ends is instead
written as an ordinary user entry with `promptSource: "queued"` (7 seen), which was
always read.

**No twin was found.** None of the 33 was written again as a user entry. The only later
copies are inside a compaction summary (7, all in one session; `injected`, never
paced) and in the assistant's own tool calls. `source_uuid` matches no `uuid` or
`promptId` in any file, and the attachment's `timestamp` is the line's own. So the
dedupe is defensive: a user entry with `origin.kind: "human"`, `promptSource: "queued"`
and the same text (whitespace collapsed) as a queued prompt already read is skipped,
once per queued prompt. The first appearance is kept because the capture cursor is an
index into the turn list, and the list may only grow.

The window is the person's next sent entry. Any other human entry closes it, so the
same short words queued again much later ("yes") still count; a person who types them
the ordinary way always counts. Assistant lines do not close it, because the turn goes
on after the attachment, and a prompt still queued at a turn's end is written after
`turn_duration`, as the next turn's first entry — where a twin would most likely sit.
Review M3 counted 18 of 76 "written again" across all projects; if those are real
user-entry twins with some other `promptSource`, they would count twice — check before
widening the rule.

**Deploy note.** The capture cursor is an index. A session open across this deploy has
a cursor from the old list; queued prompts before it now occupy slots, so the next
boundary starts k turns early and re-captures the last k already-captured turns once
(k = queued prompts before the cursor). Nothing is lost, but queued prompts from before
the deploy are mostly not captured after the fact. A cursor that survives inserted turns
is `INTERFACE-GAPS.md` §14's first ask.

Pacing moves once too. Turns only rise, so `rebasedWatermark` does not fire, but
`sinceTurns` (`self/episodes.ts#askDue`, typed turns minus the watermark) jumps by the
queued prompts from before the last ask, which the watermark never counted. A session
open across the deploy may be re-asked at its next Stop. One time only: the next ask
sets the watermark on the new count.

### The Stop ask's shapes

**2026-09-24: ONE shape — `hookSpecificOutput.additionalContext` on Stop.**

The owner looked at B1's two shapes (below) on 0.3.0 in a real terminal. Default JSON:
his one line showed (`Stop says: Counterparts: asking the assistant to write up this
session's memories.`) AND the whole two-line ask showed as `Stop hook error: Counterparts,
before this session closes: 1) …`. stderr: no friendly line, and `Stop hook error:
["/…/bun" run "/…/hook.ts"]: Counterparts, before this session closes: 1) …`. Both read as
an error. So the ask moved to the third route, and the switch and both earlier shapes went.

What the host's reference says (https://code.claude.com/docs/en/hooks, fetched 2026-09-24),
verbatim:

- Stop decision control table: "`hookSpecificOutput.additionalContext` | Non-error feedback
  for Claude. The conversation continues so Claude can act on it, but unlike `decision:
  "block"` it is shown in the transcript as hook feedback rather than a hook error".
- Below it: "Use `additionalContext` when the hook is working as designed and giving Claude
  guidance, such as "run the test suite before finishing". It keeps the conversation going
  through the same loop protections as `decision: "block"`, namely the `stop_hook_active`
  input and the 8-consecutive-continuation cap, but the transcript labels it `Stop hook
  feedback` and no hook error notification is shown", with the example
  `{"hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "Please run the
  test suite before finishing"}}` — no `decision` beside it. It stands alone.
- "Add context for Claude", where the reminder lands per event: "Stop and SubagentStop: at
  the end of the turn. The conversation continues so Claude can act on the feedback."
- The decision-control summary row: "Stop and SubagentStop also accept
  `hookSpecificOutput.additionalContext` for non-error feedback that continues the
  conversation".
- `systemMessage` is a universal field ("Warning message shown to the user"); the Stop
  section names no discard of it, and "Each field the event supports is honored, including
  `permissionDecision`, `additionalContext`, `updatedInput`, and `systemMessage`". So the
  person's one line stays, beside the ask.

Read off the installed host bundle (Claude Code 2.1.281, strings only — not measured live,
because a real Stop here would fire the owner's own hooks):

- The Stop runner files each hook's `additionalContexts` as an attachment
  `{type: "hook_additional_context", content: [...], hookName: "Stop", hookEvent: "Stop"}`
  and pushes it into the same list as blocking errors; a non-empty list returns
  `{blockingErrors: <that list>, preventContinuation: false}`, which is the loop's
  `stop_hook_blocking` continuation. So the model does get a turn.
- The model reads it as an `isMeta` user message `Stop hook additional context: <ask>`,
  wrapped as a system reminder.
- The terminal's stop-hook summary prints `Ran 1 stop hook` with sub-lines
  `Stop hook error: …` (red) for errors and `Stop hook feedback: …` (gold) for
  additionalContext. **So the person still sees the two-line ask** — as feedback, in the
  notice colour, not as an error — plus their own `systemMessage` line. Quieter, not
  hidden. Nothing in the docs hides the model's text from the person entirely.

**The transcript filter.** The attachment entry carries no role, so `parseTranscript`
never reads it: the ask is not ingested, and it will not appear in the Stop boundary row's
`excluded` count either (there is nothing to exclude). Should a build ever write the
model-facing text as user text, `transcript.ts#OWN_ASK` accepts the ask's opener behind a
`<system-reminder>`, behind any `<Event> hook <words>:` frame, or both, and calls it
`ritual`; with no metadata at all, a FRAMED opener is ritual too (`OWN_ASK_FRAMED` — nobody
types a reminder tag in front of their own words), while a bare opener stays the person's.
`STOP_HOOK_FEEDBACK` stays: older transcripts carry the stderr shape.

**An old `stopAskShape`** (the owner's live configuration says `"stderr"`) is read, ignored,
and named among the old settings: `loadConfig` puts it in `retired`, doctor prints it on
the green "Old settings" line, and `install --force` drops it from the file it rewrites.
It never makes a configuration unreadable.

Loop protection is exactly as before: the re-fire (`stop_hook_active: true`) and an empty
ask print nothing; the pacer is unchanged.

**History — B1 (2026-09-23), the two shapes and the owner's one-turn look.**

What the host's reference says (https://code.claude.com/docs/en/hooks, read 2026-09-23):

- Stop `decision: "block"` + `reason`: `"block"` "prevents Claude from stopping";
  `reason` "Tells Claude why it should continue". And, for blocking decisions generally:
  "You see it as a warning in the transcript, and it stays in the conversation".
- `systemMessage`: "Warning message shown to the user."
- Exit 2: "A hook that blocks by exiting 2 routes the same way as `reason`: Claude receives
  the stderr message as the explanation for why it should continue."
- A THIRD route exists and is **not built** (the decision was two shapes):
  `hookSpecificOutput.additionalContext` on Stop is "Non-error feedback for Claude … unlike
  `decision: "block"` it is shown in the transcript as hook feedback rather than a hook
  error", with the same loop protections. If both built shapes turn out loud, that is the
  one the docs call quiet.

So the JSON shape may show the person their one line AND the model's two lines as a
warning. Nobody can tell from here — `claude -p` draws no banner — which is why the owner
looks.

**How the JSON `reason` comes back into the transcript is unmeasured too.** The stderr
shape's return is measured (`Stop hook feedback:\n["<command>"]: <ask>` on an `isMeta`
entry, `ritual`). The docs say the two route "the same way", but if the JSON one were
framed `Stop hook error: …` it would match a `HOST_FRAMES` opener and be `injected` —
kept in capture, our own wording encoded as experience (G11). So any line the person did
not type that opens with the ask's first words, bare or behind any `<Event> hook <word>:`
frame, is `ritual` (`transcript.ts#OWN_ASK`). After the owner's look, a session can
confirm it: the Stop boundary row's `excluded` count should include the returned ask.

**The default is the shape the docs predict is the louder one** (they name
`additionalContext` as the route with "no hook error notification", implying `decision:
"block"` has one). That is right for the look; if a release is cut before the owner has
looked, npm users get it. Say so in the release notes, or cut after the look.

**The recipe (one turn each; after this round's restart):**

1. The switch is a top-level key in the `claude-code.json` the hooks read (the one
   `counterparts doctor` reports). **JSON is the default: add nothing.** Each hook
   re-reads the file, so a change applies at the next Stop with no restart.
2. Start a fresh Claude Code session in any directory and send one prompt that earns
   the first ask in a single turn, e.g. *"Write a 5,000-word short story about a
   lighthouse keeper."* (The first ask fires at 6 typed turns or 24,000 bytes of text;
   a 5,000-word reply is about 28,000.)
3. When the reply ends, look at the terminal under it. (The host does not promise the
   final reply is in the transcript file at Stop time on every version; if nothing
   shows after the story, send `thanks` and look under that reply instead.)
   **One line or two?** You should see
   `Counterparts: asking the assistant to write up this session's memories.` The question
   is whether a `Stop hook` warning/error line carrying the two-line ask
   (`Counterparts, before this session closes: 1) …`) shows as well.
4. Then set `"stopAskShape": "stderr"` in the same file, open ANOTHER fresh session
   (the first ask fires once per session), same prompt. Expect `Stop hook error:` and the
   two-line ask — the person reads the model's text in this shape; it has one channel.
5. Pick. Delete the key for JSON, or leave `"stderr"`. The other shape is removed next
   round. Answer each ask however you like — `memories: []` mints nothing.

`"stderr"` is recognised in any case and with surrounding spaces (`"STDERR"`,
`"stderr "`) on purpose, because a person types it by hand. Anything else is the default,
and no value makes the config unreadable: a typo in a display preference must not stand
the adapter down. `counterparts doctor` does not yet say which shape is live (doctor.ts
is another builder's this round) — the look at one Stop is the confirmation.

One behaviour differs between the shapes and is accepted: if closing the store throws
AFTER the delivery is printed, the stderr shape exits 0 (master's rule, which drops the
ask) while the JSON shape's printed decision still blocks. The pacer committed the ask
before either, so the JSON behaviour is the more consistent one.

### "Nothing new" is an answer

`session_end` with `memories: []` returns `reason: "nothing-new"`, mints nothing, and
writes `nothingNewAt` (epoch ms) on the session's registry record via
`sessions.ts#markNothingNew` — the MCP server's first write to that registry, deliberately
narrow: no phase, no clock moved, no record created. The result carries `recorded`, so a
mark that could not be written is visible to the caller rather than only to the ring.

**Whatever happened to a handoff sent with it** (review M2): the handoff's own outcome
rides beside the answer. `nothing-to-clear` (`handoff: ""` where no pointer stands — which
the field's description invites exactly when the work is finished) is a no-op, not an
error. Any other refusal (`too-large`, `not-text`, `no-scope`) sets `isError`, because
something sent did not land and resending can fix it — but the reason stays
`nothing-new` and the answer is recorded. Before the review, all three came back
`memories-required`, naming a field the caller HAD sent: new-user finding #12's
mechanism, reopened. A landed handoff with no memories is still `handoff-only`, and it is
marked too — so `nothingNewAt` means "answered with no memories", handoff or not. A call
that leaves `memories` out and lands no handoff is still `memories-required`. Not a
durable event row: a new durable event name is a core change (`AdapterDurableEventName`).

It cannot cause an immediate re-ask, and nothing had to change for that:
`self/index.ts#openChapter` commits `askedAtTurns`/`askedAtBytes` when the ask goes OUT,
so the next Stop sees only the answer's own small reply against the 8 typed turns or
24,000 bytes a re-ask needs. `test/stop-ask-quiet.test.ts` walks it: ask, `memories: []`, next
Stop `paced`, and the hook's rewrite of the record at that Stop carries the mark forward.

For the owed-a-write-up predicate (roadmap B3/C2): a session has answered when it wrote
memories or a chapter, or its registry record carries `nothingNewAt` later than its last
`adapter.ask` row with `asked: true`.

### Where the moved field detail is actually read (review m3)

Claude Code serves each MCP tool description cut at 2,048 characters
(code.claude.com/docs/en/mcp, "For MCP server authors"; raisable from 2.1.280 with
`CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH`). `session_end`'s rendered description is about
3,050, so part of it is never read. Of what the ask dropped: "`updates` is a FIELD"
(starts at ~1,240) and "A salience you claim is a floor" (~1,690) are inside the cut; the
handoff-is-not-a-memory claim (~2,080) and the empty-array claim (~2,730) are past it and
**survive only in the input schema's per-field descriptions**, which are served whole:
`memories` ("Send `[]` when nothing here is worth keeping"), `handoff` ("not a memory"),
`salience` ("your claim is the only way what you lived outranks what a sweep noticed"),
`updates` ("A field — never written into `content`"). That is acceptable — the model
reads a field's description while filling that field — and the test asserts against what
is served (the rendered text sliced at 2,048, and the schema), not the source.

### Deploy note: sessions resumed across this deploy (review m4)

*Built 2026-09-24 in the shape proposed below (`self/episodes.ts#rebasedWatermark`), when
the counting rule changed again — see "Pacing counts typed turns".*

The pacer keeps a watermark (`askedAtTurns`/`askedAtBytes`) at the substance it saw when it
last asked, and a re-ask needed `substance − watermark` ≥ 8 turns AND ≥ 8,000 bytes
(`self/episodes.ts#askDue`, `max(0, …)`). A session whose last ask was committed under
master's counting — hand-backs, notifications and compaction summaries included, often
several KB each — and that is RESUMED on this build carries a watermark above anything the
new counting reaches for a while, so it will not be re-asked until the person's text and
the assistant's replies alone pass the old total. Worst for coordinator sessions with heavy
hand-back traffic. New sessions are unaffected; the day cap and first ask are unaffected.

**Proposal for `self/episodes.ts`'s owner (not this builder's file):** in `openChapter`,
when `substance.turns < state.askedAtTurns` or `substance.bytes < state.askedAtBytes` —
which only a change in the counting rule or a rewritten transcript can produce — persist
`askedAtTurns = min(askedAtTurns, substance.turns)` and
`askedAtBytes = min(askedAtBytes, substance.bytes)` once, so the re-ask pair measures from
now instead of waiting to overtake the old total.

### Pacing counts typed turns (2026-09-24)

`substanceOf` counts a **turn** only for a user-role `conversation` piece — what the person
typed — and one per transcript entry (`TranscriptTurn.entry`), because a typed message with
an image or several text blocks yields several pieces and the cursor needs them apart. The
assistant's text counts toward **bytes** only, as does the person's. Host frames, hand-backs,
notifications, hook feedback, cross-session messages and our own ask were already
`injected`/`ritual` and stay out of both.

Why: the ask fired after the owner's second message in a session where the assistant had
written 8 separate text blocks between tool calls. The thresholds moved with it (self NOTES
§23): typed turns OR text, 12 asks a session a day.

What else reads the new meaning: `noteOrphanTail` (the same `askDue`, the same re-based
watermark), the `adapter.ask` row's `turns` field — stamped `counting: "typed"` from now
on — and `remember/owes.ts`'s "asked" test, which uses the same OR. It reads an unstamped
row's turns as 0 (`sessions.ts#hostSessionEvidence`), because those counted both roles.
When no evaluation covers the last capture it decides on bytes alone: the cursor counts
every piece of both roles and is no measure of what the person typed.

**A transcript that will not read** (`bin/hook.ts#toHookInput` sets `turnsUnread`) is
not an empty conversation: the Stop ask and the tail pass `rebase: false`, and the re-base
itself fires only on the migration pattern (bytes caught up, turns below the watermark), so
a failed read cannot zero a session's watermark and make the next Stop due.

### I40

The scope registry's SessionStart warning went to stderr, which at exit 0 reaches only
the host's debug log. It now also rides the SessionStart `systemMessage`, fitted in
PRIORITY order (`bin/hook.ts#hostDelivery` takes a list): the doctor notice first, because
it has no other route to the owner; the registry line after it and only if the envelope
still fits `ENVELOPE_MAX_CHARS`. The first cut joined them the other way round into one
string, and the review measured the cost: at the 9,038-character wake the envelope's own
comment records, a 173-character doctor notice fits alone and so does the registry line,
but the two joined made a 9,616-character envelope, the whole notice was dropped, and the
one line with nowhere else to go was lost (review M1). A line left out is reported as
`dropped` (the `adapter.notice.dropped` ring event), and the registry line keeps its
stderr copy for the log.

### Left for others

`tools/parallel/bin/daily.ts` feeds `stopAsk("<session>", 1)` to the parallel-run meter
as v2's ritual probe, one line per probe. Both lines now carry the session id, so the
meter would find no session-free line to recognise. The parallel run is retired; noted,
not changed.

## The next-session write-up (C2, 2026-09-23)

What the build settled, beyond the CONTRACT section:

- **A pointer, because of the host cap** (owner's choice between INTERFACE-GAPS §15's two
  options). The first build carried the words beside the wake, sized to the room; on a
  mature store there was none. Now the hook points and the MCP door serves.
- **The pointer is held to the host's plain-stdout cap, not the reported budget** — and
  names the ended id once (PR #192 review, MAJOR 1: the first pointer named it three times
  and, at 537 bytes with host ids, deferred beside the owner's own wake). With no notice
  the hook prints plain text, so the JSON escaping margin does not apply; with one,
  `hostDelivery` drops the notice before the envelope overflows.
- **The part size is a constant** (`WRITE_UP_PART_BYTES`, 24 KB, in `sessions.ts` because
  both the hook and the door cut parts), kept per session and project in
  `adapter.writeup.progress` so a change to the constant cannot renumber a write-up in
  flight.
- **Least recently pointed at first.** Oldest-first alone let one session nobody wrote up
  stand in front of every other session in the project for ever.
- **The door requires the hook's pointer to fetch, and the fetch's mark to answer**
  (`writeUpPointer`, then `writeUpFor`), the `pageWriterFor` pattern twice over: a model
  cannot read an owed session it was not pointed at, nor close one it never read.
- **"Ended" is the sweep's 12 hours, not the bind's 4** (MAJOR 3), and a registry-open
  session that answered its last ask is never pointed at: the review's repro was a
  terminal left open over a long lunch, written up by another session, then re-served in
  full when it resumed.
- **A write-up claims no coverage of the writer's own words** (MAJOR 4; core's
  `SessionEndDepositContext.cover` seam, built for it) and marks the ENDED session's words here as
  kept when its last part here comes back — so a later reader of either session sees the
  truth.
- **One project's words at a time** (MAJOR 6). The progress key is the ended session AND
  the project; a session with words in two projects is marked written up only when both
  shares have come back, because B3 reads a write-up mark for the whole session.
- **A failed final mark is finished by the next fetch** (MAJOR 2), whoever makes it,
  depositing nothing — the first build let only the session that answered retry, so the
  session owed for ever. The retry keys on the progress record's `answer` (set only when
  the last part came back), never on a part count, and the pointer freezes the count once
  `answer` is set: the words by then read as kept, and their marks can lengthen the text
  past a part boundary (re-review m-B).
- **Progress is pruned at the pointer** (re-review NIT): entries whose session the plan no
  longer holds as owing — marked by the API sweep, answered after a resume, a share left
  waiting when another project's mark landed — go before the next session is pointed.
- **The kept mark reads `[already written up]`**, because since the `cover` seam it also
  lands on words an earlier NEXT-SESSION write-up covered, not only on the session's own
  answers.
- **The host evidence moved** from `bin/runner.ts` to `adapters/sessions.ts`
  (`hostSessionEvidence`, `writeUpSources`), so the retention pass, the pointer, the door
  and the sweep's marks read one set of facts; the runner keeps `retentionHost` as an
  alias.
- **The sweep's marks** (`bin/runner.ts#sweepAware`): the worker wraps the interpreter it
  hands the sweep. A written-up session's spans in a chunk of their own are retired with
  no call — which removes their words from the buffer when the sweep claims them rather
  than seven days after the mark, the same thing the sweep does to spans that were all
  authored. In a mixed chunk only the transcript tail of the prompt is re-rendered (core
  prefixes the wake and cards to it); if the tail is not where it should be the chunk goes
  through unchanged — a possible duplicate, never a loss. "Finished" is read off the
  buffer after the sweep: none of the session's words left live, claimed, or
  quarantined, in ANY project — a quarantined session is NOT marked (MAJOR 5), and nor is
  one with words still unread in another project (re-review MAJOR-A).
- **Cost on the wake's path:** one `planRetention` pass per start whose allowance is not
  spent; measured and filed as a residual with its cheap fix (INTERFACE-GAPS §15).

## 2026-09-23 — doctor's keyless lines (roadmap C3)

- **An absent `embedder` block is the local table, ON** (coordinator's ruling,
  2026-09-23) — unless the credentials FILE holds a Voyage key, which keeps a 0.2.0 setup
  as it was. `config.ts#resolveEmbedder` / `withEmbedderDefault`, applied after the
  credentials load by `bin/hook.ts#hostConfig`, `bin/runner.ts#runnerConfig`,
  `mcp/bin/serve.ts#questionEmbedder` and the console; doctor re-resolves from its own
  `config` + `credentials`. `loadConfig` stays pure — it never sees the credentials file.
- **Only the credentials file the configuration NAMES counts** (review of #195, MINOR 3).
  The console's `hostConfigFor` and `doctor` used to fall back to a sibling
  `credentials.env` for a hand-written config with no `credentialsFile`; the hooks, the
  worker and the server never read one (`config.ts`: "a file found by convention
  never"), so the two disagreed about "a Voyage key is saved". Doctor now grades what
  the hooks have. (`credentials set` still WRITES the sibling for such a config — a file
  no hook reads; pre-existing, noted, not changed.)
- **`tools/parallel/preflight.ts:215` reads the raw `embedder` block** and so does not
  know the default (review of #195, NIT 10). The parallel-run meter is retired; left.
- **The Claude Code line's fix with no `claude` on the PATH** (go-public Phase C walk):
  `connect` registers the memory tools by running `claude mcp add`, so "Run: counterparts
  connect" named the command that had just failed. The console now passes
  `HostReading.claudeOnPath` (a PATH walk, never a spawn) and the exact `claude mcp add …`
  line `connect` prints; with `claudeOnPath === false` the fix is that line. Null (no PATH
  to search) keeps `connect`.
- **`Recall by meaning` speaks of the local table only.** `OFF` is now only for an
  explicit `{ "enabled": false }` (*switched off in the configuration…*) or a block-less
  configuration beside a saved Voyage key (*not switched on: a Voyage key is saved here
  and this configuration names no embedder…*); both say `Turn on: counterparts install
  --force --embedder` (`doctor.ts#EMBEDDER_ON_COMMAND`). No line for a knob that is off
  advises a Voyage key any more; a configuration that names
  Voyage keeps its old amber for a missing key (frozen, not extended). The static green
  line names where the weights came from in words (`the counterparts-model-potion
  package`, `COUNTERPARTS_STATIC_WEIGHTS_DIR`), and with no worker row yet it checks for
  the table FILE in what `resolveStaticWeights` found — a variable naming an empty folder
  was green until the first worker row said `NO_WEIGHTS`.
- **`Raw transcripts`** (`retentionFindings`, remember INTERFACE-GAPS §11): the policy
  from `remember/`'s `RETENTION_MS` plus the configuration's `snapshots.keep`, then the
  newest `remember.prune` row in sessions. Amber for `failed > 0`, or a
  `STARTED`/`LATCH_HELD` row dated before today; green otherwise, including "not run yet".
  Folds into `Background` while green (not a headline key).
- **The Config line names the unreadable key** (`DoctorInput.configUnreadableKeys`, from
  `LoadedConfig.unreadableKeys`; review of #190, MINOR 5): the console passes it; the hook
  passes nothing (it refuses a bad configuration before it gets here).
- **`Sweep` and `Crash write-up` were not touched.** On a keyless store that has lived,
  the amber `Sweep … no-credential` and the `Crash write-up` line name the same command
  (#188's report); C2 (#192) owns both lines and folds them with its `not-opted-in`
  reason.

## Keyless (2026-09-24, owner's word)

- **Removed:** `interpret-client.ts` (the Anthropic write-up of crashed sessions),
  `credentials.ts` (the credentials file), the paid half of `embed-client.ts` (Voyage),
  the `crashWriteUp` / `models` / `credentialsFile` keys, `apiSweepOn`, the seat helpers,
  the `credential` capability row, `runner.ts#sweepAware`, and `sessions.ts#sweepOwns`
  with the `sweep` option it fed. Why: "no keys; nothing leaves your machine except
  through Claude Code", said without an asterisk. No migration: essentially no install
  had a key.
- **Old configurations are read, not refused.** Each removed key lands in
  `AdapterConfig.retired` (a phrase for a person), and doctor prints them on one green
  `Old settings` line — the owner's live file carries `credentialsFile`, and a key he no
  longer needs must not cost a grade, let alone his memory. `embedder.kind: "voyage"` reads
  as the table; `crashWriteUp: "next-session"` is not worth a note.
- **The page writer's command is not configurable** (a supply-chain scanner's "runs a
  command named by config"). The spawn is always `claude`; `pageWriter.command` is retired
  like the keys, and the tests reach the stub through `PageWriterPlanInput.command` /
  `runPageWriter({ command })`, which only code can pass. The child's inherited
  environment is unchanged (filtering it could break `claude`'s own auth).
- **A store holding Voyage vectors** is HELD under the table, as before (cache v5 never
  drops paid rows at open); the one exit `heldExits` names now is the drop
  (`verify --rebuild --drop-vectors`), since the model that wrote them cannot be
  configured again. Nobody is known to have such a store.
- **The backfill tells the table from an injected embedder by `kind`**, not by the
  removed `needsCredential`: the table's limit is `STATIC_BACKFILL_LIMIT` and its misses
  are the item's; anything else keeps the paid-shaped rules (limit 64, blame only an
  item the embedder named). Core's `no-credential` / `no-credentials` reasons are left in
  its vocabulary, because rows already written carry them.

## 2026-09-25 — the person's clock (docs/time.md)

- **`timeZone` in the config** (optional, an IANA name) is read leniently: a name this
  machine does not know is ignored, kept as `timeZoneUnknown`, and named on doctor's Clock
  line — a misspelt zone must not stand memory down the way an unreadable setting does.
  It reaches the store through `Counterpart.open({ timeZone })` in `openAdapter`, the
  runner, and the MCP entry point.
- **The hook's `at` is the person's day** (`bin/hook.ts#toHookInput`, `todayIn(zone)`),
  so the rows it dates, the wake preface's date, prospective's "today" and the date the
  boundary hands the lived clock are local. The evening-of-the-upgrade case (a local date
  one day behind the last UTC one) is store NOTES 2026-09-25: refused, named, the day
  holds.
- **The wake's first line is `Now: Fri 25 Sep 2026, 1:40 pm MDT`**, and a turn that
  recalls something carries the same line above its note. Both sit OUTSIDE the block they
  precede, so the wake's byte count, its two sentinels and the preface reserve are
  untouched, and the delivery check (which finds sentinels by prefix) reads as before.
  The line's bytes are counted wherever the host's ceiling is: `sent`, not `woke.bytes`,
  decides the over-budget event and the room an ask may take. `bytes` in the result is
  still the wake's own count. **Every turn** prints the line — alone when recall surfaced
  nothing, and on an empty prompt (owner, 2026-09-25: ~40 bytes a turn is fine). A
  primacy stand-down still prints nothing: a muted session is muted.
- **Doctor**: the header lost its "(UTC)"; the Clock line names the zone in use
  (`today 2026-09-25 (America/Denver)`). `rowDate`'s fallback, the oldest-event and
  database-birth days, and the page's staleness read that zone.
- **Install** says the zone in one line after the name question and asks nothing:
  "Times read in America/Denver, this computer's zone — "timeZone" in the config pins
  another."

- **Review of #231, S1 (2026-09-25):** the evening of the upgrade no longer turns doctor
  RED. The store holds a one-day-back date as the same lived day, and the migration
  clamps `lastActiveDate`; details are in store NOTES.

## 2026-09-26 — plain reminders are claimed only once the envelope carries them (PR #243 review)

Plain reminder lines ("Today: pay your taxes") now go FIRST among the terminal notices,
ahead of the doctor's red line, and are claimed only after `bin/hook.ts#deliverTurn` has
probed the envelope and found room for them — the update notice's "mark only what is
certainly leaving". The priority order above still holds for the notices that follow them.
The reason for going first: the doctor's line returns at the next start, while a plain
beat is spent once. A full wake (the ~9 KB case above) therefore defers the plain lines —
unclaimed, and stripped from the model's copy too (`hooks.ts#withoutPlain`) — to the first
prompt, whose envelope is small. When a plain line and the update notice do not fit
together at a prompt, the update notice waits. Details: `docs/adversarial-review-pr243-2026-09-26.md`.

## 2026-09-26 — the dream ask, and dream words tagged `dream`

- **The ask** rides `user-prompt-submit`'s context (the model's channel, like the quiet
  Stop ask), after the plain reminders: one line, at most once per calendar day across
  sessions (the store's `dream_asks` latch), never in the page writer's headless child,
  never under observer, never without a date. It asks the model to ask the owner at a
  natural moment. A contradiction a dream flagged is raised on the same channel, once.
  The line is claimed when composed; if the envelope ever dropped it, that day's ask is
  spent (dream INTERFACE-GAPS §2).
- **The reader tags a block carrying `DREAM_MARK` as `dream`**, in either role and
  whoever wrote the entry — after the foreign and ritual refusals, before everything
  else. The case it exists for: a background agent's hand-back arrives in the PARENT's
  transcript as `isMeta`, origin `peer`, "Another Claude session sent a message:", which
  the reader otherwise keeps as `injected`. `test/dream.test.ts` drives that exact shape
  through parse, capture and the sweep: zero rows minted from the dream's words.


## 2026-09-27 — an untold morning share is carried on the prompt

`dreamLines` (UserPromptSubmit) now also carries a reflection's share that was never
told, once, into a later session's context — only when the session that reflected has
ended (its registry record ended, or quiet past `SESSION_TTL_MS`), so both do not tell
it. Here and not in the SessionStart wake, whose byte ceiling is what stranded the page
writer (self NOTES §27). The SessionStart page writer is left as it was: on a night the
reflection rewrote the page it finds the night claimed and stands down.

- **2026-09-27, owner ruling D3 on #256:** `openAdapter` passes `pageWriter.mode` to
  `Counterpart.open`, so `off` stops the reflection's page write in the hooks' process too.

## 2026-09-28 — the nightly run starts on its own; the writer's ask leaves the wake

Working defaults, held lightly. The dream line (`dreamLines`, UserPromptSubmit) follows
the owner's dreaming setting: `auto` (the default) tells the model to call the dream
tool's `launch` now, hand the prompt to one background agent — the page writer, the
dream, the reflection — and tell the owner in one line how to say "no dreams"; `ask`
keeps the 09-26 ask; `off` says nothing. The line claims the day once across sessions
and again only for a run left behind (dream CONTRACT §5.1).

The SessionStart page-writer ask is RETIRED (`deliverPageWriterAsk`,
`writerStarvedByScope`, `noteWriterDeferred`, `SCOPE_PATIENCE_DEFERRALS`,
`ASK_SEPARATOR_BYTES`): the writer gets its day through the dream tool's `writer`
phase, where no injection ceiling applies, so `no-room` cannot happen and the
first-launch scope question has the ask field to itself. The registry mark
(`pageWriterFor`) is still read by the MCP door, and nothing writes it now. Host mode
is left in place, not the default.

Doctor's Page writer line: a night owed because no run started (fewer than three new
memories, dreaming off or declined) is GREEN — the ordinary state of a quiet week; it is
amber only when nightly runs went on for days without the writer, or on a failure, a
refusal or an unreadable block. The fix text no longer names `injectionBudgetBytes` or
host mode. The CONTRACT's old "amber while off and a page stands" was drift — the code
had said green since the S2 review — and the CONTRACT now says what the code does.
Doctor's Dreaming line leads with the setting.

## 2026-09-29 — the ask the person sees; the headless nightly run

Working defaults, held lightly (dream NOTES has the why).

- **A — the ask.** `dreamLines` no longer claims an ask: it returns the offer as
  `HookResult.dream`, and `bin/hook.ts#deliverTurn` claims it (`claimDream`) only when the
  envelope carries the person's line, after the plain reminders and before the update
  notice. Without room, or on a lost race, the model's line is stripped (`withoutDream`)
  and the next prompt offers it again.
- **B — where the spawn lives.** In the hook process, beside the worker's spawn, through
  the same `spawnDetached` and the same injected `spawner` — so the tests see the plan and
  nothing starts. The detached process is `bin/nightly.ts`, not the session-end worker
  (whose watchdog is five minutes; a run is about five). Its own planner, not `planSpawn`:
  `validateWatchdog` guards span claims this process never makes, and would refuse a
  20-minute watchdog. Its outer `timeout` is set past the child's watchdog plus both kill
  graces, though in practice it is moot — `spawn`'s timeout lives in the hook process,
  which exits at once; the watchdog that matters is `runNight`'s, inside `bin/nightly.ts`.
- **The watchdog** is `page-writer.ts#startChild`, now exported and shared (plus `cwd` and
  the OS spawn code): SIGTERM to the group, SIGKILL after `KILL_GRACE_MS`, stop waiting
  after `REAP_GRACE_MS`.
- **Two opens, not one held open.** `runNight` opens the store to compose and record
  `started`, closes it for the run (the child's own MCP server writes meanwhile), and opens
  it again to record the end.
- **`nightArgs` is required to start a run.** An adapter built without it (every test, any
  other host) records `could-not-start` / `runner` and asks instead — so no test can start
  a real `claude` by accident. `bin/hook.ts` passes `["run", NIGHTLY_PATH]`.
- **The page writer's child is unchanged** apart from sharing `startChild`: its `pageWriter`
  flag still means only "no dream lines, no plain reminders". The quiet set is the night
  run's.
- **Unproven until a real run** (the coordinator's, against a temp store): that a detached
  `claude -p` reaches the subscription login; that removing `CLAUDECODE` is enough for a
  nested start; whether `claude -p` fires UserPromptSubmit/Stop inside the child (the quiet
  flag covers both either way); and how long a real run takes against `NIGHT_RUN_MS`.

## 2026-09-29, later — the fix round after the review of #282

(`docs/adversarial-review-pr282-2026-09-29.md`; owner decisions A–D the same day.)

- **Binding is pinned, not lazy (finding 1).** A session left open overnight is stale in the
  registry at the morning's first prompt — a prompt is not a boundary — and the child's
  fresh MCP server refused the lazy bind, which then read as "the MCP server is not
  registered". The launching session and its directory now ride on the child's
  environment and in its MCP server's own `--mcp-config` env, so `serve.ts` launches bound.
- **Locked down (finding 3, owner decision B).** `--disallowedTools` (names read from the
  2.1.284 build's own strings, since `--help` lists the flag but not the tool names;
  `MultiEdit` is not one there; `ToolSearch` deliberately left), `--strict-mcp-config` with
  a generated `--mcp-config` for counterparts only — derived from `mcp/bin/serve.ts` beside
  this file and `process.execPath`, i.e. THIS install's server, which is also the version
  the hooks run; it is not read from the user's `claude mcp` registration — a neutral
  working directory (the store's), and `--max-turns` (not in `--help`, but defined in that
  build: "Maximum number of agentic turns in non-interactive mode … only works with
  --print"). `--permission-mode default` is valid there: `manual` is its display name and
  maps to `default`.
- **Fall back on everything that did not work (finding 4).** Timed out, failed, or never
  reported (a `started` row past its watchdog plus a grace — the row now carries the
  watchdog), having begun nothing: the next offer asks. `bin/nightly.ts` records its own
  stand-downs where the store opens, and `runNight` no longer reopens a store that would not
  open just to say so.
- **Partial (finding 5, owner).** Parts on the row; `partial` in the record, doctor, and
  `counterparts dream` (the latest run under the setting; `--show` on its dream).
- **The same-prompt fallback is an ask (finding 7)**, not a relaunch.
- **Under way means under way (finding 10).** A `started` row inside its watchdog is
  `dreaming-now`, so a long `dreaming.timeoutMs` cannot let a second run start.
- **`askLine` starts nothing, so it claims no headless offer (finding 9).**
- **Owner decisions:** A — an explicit `auto` from before is reset to `ask` once, recorded
  and told; C — the hand-back stays "next prompt anywhere"; D — "no dreams" takes effect
  from the next run and says so.
- **Still open:** the dashboard's vocabulary does not name `dream.night` or the two latch
  events yet (every reader guards unknown names). The host-mode page writer's child has the
  same exposure finding 3 describes and is not locked down here.

## 2026-09-29 — doctor's Contradictions and Upgrade to v10 lines

`contradictionFindings`: green, always printed — over the last 7 lived days, how many
pairs a dream flagged, how many settled and how (changed, corrected, open) and by whom
(sessions, dreams, reflections, the page writer, the owner), how many undone; standing
now, how many open and how many unsettled with both memories live (pointing at
`counterparts settle`). `upgradeV10Findings`: what the v10 carry found (flags, pairs,
already raised, still standing); silent on a store born at v10. Both are read-only table
and meta reads. The awake raise line (`dreams.raiseLines`) now names the pair's id and
the `note` settle.

After the review of #284: the Contradictions line counts a pair recorded while pressure
builds on a core memory (`source` pressure) as flagged, beside a dream's flags.

## 2026-09-29 — cleanup batch: host mode out, one envelope budget, short write-ups

Working defaults, held lightly.

- **Host mode removed.** `page-writer.ts` is gone; what the headless nightly run shared
  with it (the plan / starter shape, `startChild`, the kill and reap graces, the host
  command, the permission mode) moved unchanged to `child.ts`, with its own test
  (`test/child.test.ts`, the SIGTERM-ignoring stub included). Also gone: the worker's step
  5 and its `configPath` / `startPageWriter` inputs, `COUNTERPARTS_PAGE_WRITER` (the
  MCP door no longer reads it, the night child no longer scrubs it), `HookInput.pageWriter`,
  `PAGE_WRITER_MS`, and doctor's host-mode fix text. Old configurations load:
  `pageWriter.mode: "host"`, `pageWriter.timeoutMs` and `pageWriter.command` go to the
  old-settings line (`retired`), never also to the block's `ignored`, and the mode reads
  `session`. The dashboard's why-map still carries the `host-mode` / `not-host-mode`
  labels; nothing produces them now (a dashboard follow-up).
- **One size budget per envelope.** The order, first to go → last: SessionStart —
  notices → write-up pointer → first-launch question → plain reminders (to the first
  prompt, unclaimed) → the wake (never cut here). UserPromptSubmit — update notice → the
  turn's recall (`recallRoom`: the configured budget, or less when the clock, plain lines,
  dream lines and person lines leave less; the JSON envelope's 9,500 when a person-facing
  line rides the prompt) → the dream's lines → plain reminders and the clock. The audit's
  "`nowLine` and plain reminders aren't reserved" was already untrue at SessionStart (`sent`
  counted them since #271); what changed there is that the first-launch question is now
  measured against the host's cap, like the pointer, instead of the reported injection
  budget — a second ceiling. The dream's lines are reserved, not shed, because they are
  claimed when composed (a hand-back, a carried share, a raise line); shedding them after
  the claim would lose them. `adapter.envelope.gave-way` names what gave way.
- **The fallback is a tripwire.** `hostDelivery`'s plain form is now measured against
  `HOST_OUTPUT_CHARS`; past it the delivery carries `overCap`, the hook records
  `adapter.envelope.overcap` and prints it on stderr. It does not cut: by then the asks are
  marked, and the pure function cannot tell a wake from an ask. What can still reach it
  is a wake composed past the cap by a misconfigured budget.
- **Short write-ups.** The pointer offers a session under the first-ask threshold a
  one-line write-up (`WRITE_UP_SHORT_LINE`). Order: a full debt not yet pointed at today,
  then short ones, then a full one already pointed at today — a plain "full before short"
  would let one unwritten full session hold every short one back for ever. A short debt is
  offered only for a session the registry knows, so the unbound MCP server's shared `mcp`
  id is passed by; it is not in doctor's awaiting count (it ages out in a week, and
  `WRITE_UP_WAIT_DAYS` is 3, so counting it would turn doctor amber for a debt that clears
  itself).
- **Unproven:** how often short pointers fire on the owner's machine (every quick session,
  including any `claude` sessions other tools start in a project with hooks on, now owes
  one line); whether one-line answers are worth the pointer's room.

## 2026-09-29, later — the fix round after the review of #285

(`docs/adversarial-review-pr285-2026-09-29.md`; the probes are regression tests now.)

- **S1, the short write-up waits for the whole store.** The allowance is one count for the
  store, so a short debt is offered only when no full debt in ANY project is waiting and
  not yet pointed at today (`owedWriteUps`' `fullFirst`). Named cost: a full debt in a
  project nobody reopens holds every short one back; doctor turns amber on it after
  `WRITE_UP_WAIT_DAYS`, and the short ones age out with their week, as before.
- **S2, the SessionStart order is real now.** A reminder reaches the person only in the
  JSON form, so when one is due and fits beside the wake in that form, the question and the
  pointer are measured against it (`EnvelopeRoom`, `envelope.ts` — the one envelope shape
  both `hooks.ts` and `bin/hook.ts` use). Measured: on a 9,000-byte wake of ordinary
  lines the JSON form of the wake and one reminder is already past 9,500, so on the
  owner's near-full wake a reminder cannot be shown at SessionStart whatever the asks do;
  it moves to the first prompt, which was already the behaviour, and the asks use the plain
  room. The ordering shows on a smaller wake (tested by walking wake sizes through the real
  `deliverTurn`). `adapter.envelope.gave-way` is now recorded where the giving way
  happens: each ask's deferral (`question`, `pointer`) and the delivery (`plain`, `dream`,
  `update-notice`, through the `noteGaveWay` door). The adapter no longer guesses it.
- **M2, recall's room is measured.** In the JSON form, `recallRoom` measures the escaped
  envelope of the clock, the context and the person's lines, keys included. The one
  estimate left is recall's own escaping (`ENVELOPE_ESCAPE_RESERVE`, 200): its text does
  not exist when its budget is set, and composing twice would spend its fires twice. Plain
  stdout reserves nothing.
- **M3, doctor names the cause.** A deferred pointer's record carries `beside` (the
  question, the reminders) and `limit`; doctor says "the wake and the first-launch question
  left …" and advises lowering `injectionBudgetBytes` only if it keeps happening.
- **N2, entrypoints.** Read from the 2.1.285 host binary (strings, not docs): the host sets
  `CLAUDE_CODE_ENTRYPOINT` at startup — `cli` for a terminal session, `sdk-cli` when the
  start is non-interactive (`-p`/`--print`, `--init-only`, `--sdk-url`, or stdout not a
  TTY), `sdk-ts` / `sdk-py` from the Agent SDK, `mcp` for `claude mcp serve`,
  `claude-code-github-action` under `CLAUDE_CODE_ACTION`; an inherited `cli` becomes
  `sdk-cli` for a non-interactive start. This session's own Bash environment carries
  `CLAUDE_CODE_ENTRYPOINT=cli`, so the host exports it to children. What is NOT verified:
  a hook process's environment on a real `claude -p` run (running one here would fire the
  owner's live hooks). The hook records the value on the session's registry record; a
  short debt whose entrypoint is one of the five non-interactive names is not offered.
  Unknown or absent reads as a person's. A long `claude -p` session still owes a full
  write-up; only the short offer is skipped.
- **N1** (the first-launch question can now fit beside a full wake): kept as built, on
  Mike's word — once per session in each unscoped directory until he answers there, the
  original G41 design.

## 2026-09-30 — the wake keeps up (self NOTES §30)

- **The worker** calls `Counterpart.refreshWake({ at: today })` after its cycle (step 3a in
  `bin/runner.ts`), in its own try: nothing marked, nothing rendered; a failure is a
  `runner.failed` row with `step: "wake"` and the mark stays. The re-fired Stop after a
  session answers the ask still spawns a worker (`stop()`: `askAtStop` is skipped, the
  spawn is not), which is what catches a write-up; tested.
- **The nightly process** refreshes with `trigger: "run-end"` after the child returns,
  whatever the run's state, in the `finally` of the store read in `runNight`, before the
  run's row is written. `openNightCounterpart` already carried the host's budget; a config
  without one refuses the render, as `rebrief` does. The child is quiet, so no turn-end of
  its own follows the page it wrote — the run's end is the trigger that matters under
  `auto`, where the day's first worker renders before the writer writes (tested with a
  `start` that runs the worker first).
- **Delivery.** The delivery check compares each session's wake with the sentinel recorded
  at ITS start, so a session that woke before a rebuild still reads `delivered` (tested).

## 2026-09-30 — the host seam (PR A of the host groundwork)

- **What moved.** The host-neutral half of `ClaudeCodeAdapter` is `adapters/lifecycle.ts`:
  the `HostLifecycle` interface and its implementation `Lifecycle` — `composeWake` (the
  wake plus the registry's sentinel), `plainFor` / `claimPlain` / `nowLine`, `recallTurn`
  (recall plus the `recall.delivered` row), `captureBoundary` (capture, the seal, credit,
  the `adapter.boundary` row), `noteTail`, `paceAsk` (the pacer and the `adapter.ask` row;
  the words stay here in `stopAsk`), `deliverWriteUpAsk`, `noteSession`, `spawnWorker` and
  its counters. `config.ts` and `spawn.ts` became the shared leaves `adapters/config.ts`
  and `adapters/spawn.ts`. The bodies moved verbatim; only their `this.` receiver changed.
- **Extends, not holds.** `ClaudeCodeAdapter extends Lifecycle`. Two tests reach into the
  adapter by name (`envelope-budget.test.ts` stubs `a.dreamLines`, `write-up.test.ts`
  binds `a.deliverWriteUpAsk`); a held lifecycle would have made both stubs inert, and a
  refactor that has to change a test to pass is not a proof of no change.
- **What stayed.** The re-fired Stop is refused in `askAtStop` before the pacer is asked
  (it was the first line of the old `askAtStop`'s try; same effect). The first-launch
  question, the wake-arrival check, the dream line and the headless nightly run, the
  update and doctor notices, primacy and every envelope measurement are still here —
  they are Claude Code's, or not yet needed by a second host.
- **On disk.** Every registry record the lifecycle writes now carries `host:
  "claude-code"`; a record without one reads the same (`sessions.ts#hostOf`). That is the
  only on-disk change. A neutral config name (`counterparts.json`, read first when present)
  was built and taken back out before merge: the default path's identity checks
  (`throwawayDefaultRefusal`, `isNamed`, the console's `=== defaultConfigPath` tests)
  assume one fixed default, and a default that depends on which files exist let a named
  config slip past them. Nothing needs the new name yet; the config stays `claude-code.json`.
- **Left for the Desktop work (PR B).** The worker script (`bin/runner.ts`) and the
  nightly run's planner still live here; a host that starts either from the MCP server
  needs their paths, not an import. `deliverWriteUpAsk`'s default limit is still this
  host's `HOST_OUTPUT_CHARS`; a tool result has no such cap and should pass its own.

## 2026-10-01 — the day's lines reach a session someone can see (lane 8, build 4)

An SDK session (`claude -p`, `entrypoint: sdk-cli`, ~/general) sent the day's first prompt at
09:00: it started the nightly run and claimed the once-a-day line, which nobody saw. Now
`isInteractive` gates every told line (dream line, hand-back, carried share, raised
contradiction, plain reminders, update notice). A headless session still starts the run
(`startUnwatched`) and holds its line (`Dreams#holdTold`); the next interactive prompt says it
if the run is still going, claimed at delivery (`claimHeld`, `deliverTurn`'s `held` branch,
stripped from the model's context when the claim is lost). The model is told to say the line
once in its first reply, one plain sentence. Not gated: the doctor notice (it returns at the
next start) and the write-up pointer (a headless session can do a write-up).

Review of #313: Claude Code exports `CLAUDE_CODE_SESSION_ATTENDED` to the processes it
starts. Measured in a terminal session's child: `1`, beside `CLAUDE_CODE_ENTRYPOINT=cli`. Not
measured under `claude -p`. When the variable says `1` or `0` it decides `isInteractive`; the
entrypoint list is the fallback when it is absent or unreadable (`bin/hook.ts#attendedOf`).

## 2026-10-02 — what reached the model, not what ran

The night of 10-02 the dream read a third of its bundle (Claude Code saved the rest to a file the
run cannot open) and every doctor line stayed green: Lookups counts look-ups, Nightly run a run
that finished. New lines: **Tool results** (`resultFindings`: amber on any `mcp.result.oversize`
row in 14 lived days, or a run that finished without a part its begin promised, from `mcp.part`
rows) and **Wake** (`wakeArrivalFindings`: the `adapter.wake.delivered` outcomes nobody read —
amber on `truncated` or `mismatch`). The same review: Spawn goes amber on a worker that started
and failed today or yesterday (`adapter.runner.failed`, which the counters never graded); Self
page says when the wake shows only the page's start; Dreaming reads past a run of undone dreams;
Reflection says its mark count is a floor when its read comes back full.

After the review of #315: Wake goes amber on `truncated` only — `mismatch` is what a session
resumed after its record was pruned reads, so it is counted, not graded. Spawn's failure is
standing only when the same step failed today and yesterday, or the failure is newer than the
newest `adapter.spawn.started` (both latched once a date, so one transient failure clears at the
next day's first start). The nightly child pins `MAX_MCP_OUTPUT_TOKENS=25000`.

## 2026-10-02 — what a delivery could not carry is durable, and doctor reads it

#315 listed four warnings that reached only the in-process ring: `adapter.envelope.overcap`
(even the plain form past the host's 10,000-character cap), `adapter.notice.dropped`,
`adapter.envelope.gave-way` and `adapter.injection.overbudget`. They are durable now
(`Lifecycle#noteDeliveryWarning`, names in `counterpart.ts`, registered beside the other
durable names and covered by the `wake-injected` mechanism), one row per name, hook, part and
session per lived day, so a long session that gives way at every prompt writes one row. The
Wake line reads them as clauses, with `handoff.refused` no-room, `handoff.lasthere.noroom` and
the "Work here" overflow: amber only for a start over its reported ceiling or a hook past the
cap (the host cut or previewed it), counted otherwise, and a line even when no wake was
checked on arrival. Also from the list: the Reflection line says how many days ago a share
stuck at `carried` was carried, from `share_at`; and the v9 upgrade line's mark read says
"at least" when it comes back full.

Spawn's "same step failed today and yesterday" never fired on a real store: the failures were read
with `newestRows`, which stops at the first window holding rows (today's), so yesterday's row was
never read; the test passed only because every row sat on one lived day. The failures are now read
as one window of the last three lived days, newest first under `RUNNER_FAILED_ROWS`, and the test
puts yesterday's row on the previous lived day. One transient failure keeps Spawn amber from the
failure until the next `adapter.spawn.started` row — latched once per calendar date, so the first
worker start of the next date: at most the rest of that day and the next day's first turn-end.

## 2026-10-03 — doctor's `Write fields` line (schema v12)

Informational and green: of the memories written since the v12 upgrade (or all, on
a store born at v12) by a door that takes the writer's three fields — `note`,
`session_end`, a dream's gist; not a merge, a chapter copy, the sweep or a reflection's
entry — the share that carries each field and all three, and how many subject links there
are. Two aggregates, so it runs in the session-start reading too. Silent on a v11 file
(the observer floor did not move). It is what the revisit a few days after the upgrade
reads before recall starts reading the fields.

## 2026-10-08 — the wake check waits for the transcript

Since about 09-25 Claude Code creates a session's transcript only after the first prompt
is handled, so the arrival check at that prompt found no file: on the owner's store 42 of
43 sessions in a week read `not-found` / `transcript: "absent"`, and their files existed a
moment later. The one `delivered` was a session where a local `/model` command had written
the file first. Nothing acted on the verdict; doctor's Wake line said "42 not found".

When a wake was expected and the file is absent, the prompt now writes no row and does not
mark the session; the next prompt or the first Stop reads again. The Stop is final: by the
end of a turn the host has written the file, so an absent one there writes the row once,
`checkedAt: "stop"`, rather than asking every turn. The check still never makes a record;
at a Stop the boundary already has (`sealJoinedLate` for a session with none), so such a
session says `no-wake-expected` there, as its second prompt used to. Doctor's Wake line
counts a `not-found` with no transcript read as "not checked" and leaves it out of "N of M
arrived whole" — which is also how the week of rows already in stores now reads.

After the review of #325: only an `absent` transcript at the first prompt is "not checked".
`absent` at the Stop (no transcript by the end of a turn) and `unreadable` (a file that
would not open) each have their own clause and stay in the "N of M" — counted, not graded,
like `not-found`; amber would hold forever on a host build that never writes the file, with
nothing to do by hand. The dashboard's narrator says the same split: the first calm, the
other two amber. The prompt's wait is a ring event, `adapter.wake.check.deferred`.

## 2026-10-09 — the night run reads its own transcript for the host's cut (U14 item 3)

0.3.12 keeps every result under 40,000 characters, 20% under Claude Code's 50,000-character
line, but the host can lower that line by a remote flag and nothing pins it. A result past
it reaches the model as a 2 KB preview, and nothing in the store can tell: the server
answered whole, the parts were fetched, every line was green. So the night now asks the
host's own record. The child gets `--session-id` with a UUID the waiting process chose;
when it exits the transcript is found by that name and read for the host's marker on
results of ours. One `mcp.result.spilled` row per cut result; `transcript` and `spills` on
the run's row; doctor's Tool results line amber; a plain line in the morning hand-back.

- **The markers were read from the host's code, 2.1.295** (strings in the binary, not a
  transcript): `<persisted-output>` + "Output too large (51.5KB). Full output saved to: …"
  + "Preview (first 2KB):" + `</persisted-output>` is the one the nights of 10-01 to 10-07
  met. Three more: the same with "Output exceeded the … persist limit" (a result past the
  file cap), `<truncated-output>` + "It could not be saved" (the save failed), "Error:
  result (N characters) exceeds maximum allowed tokens. Output has been saved to …" (the MCP
  token line), and, with no file kept, the result cut and "[OUTPUT TRUNCATED - exceeded N
  token limit]" + "The tool output was truncated." appended. A host that rewords them
  makes the check go quiet, not wrong.
- **Anchored, never a substring.** The morning's manual check (grep "Output too large" in
  the night's transcript) found two hits that were memories quoting the check, inside a
  recall answer. The first three markers are matched at the START of a `tool_result`, the
  token trailer at its very END with the real line breaks the host writes — a quoted line
  break inside our JSON is the two characters `\n`. Only `tool_result` blocks answering a
  `tool_use` named `mcp__counterparts__…`; the model's own text, the person's, and other
  tools' results are never read. The test carries exactly that recall answer.
- **Found by name, not by guessing the host's spelling.** The host turns the directory into
  a name (every character but a letter or digit to "-"), shortens a long one with a hash of
  its own, and may start from a git worktree's root. The spelling is tried first, then
  every project directory is asked for `<id>.jsonl` — a fresh UUID, so only one file can
  answer. `absent` and `unreadable` go on the row and are said in doctor's green line ("not
  checked"), never read as clean.
- **Amber, not red.** A spill is the same kind of fact as the two ambers already on the
  line (a result cut by our net, a part never fetched): the night has happened, and nothing
  can be done by hand. Red would be defensible — the run read through a keyhole — but the
  standing preference is loose first.
- **Not covered:** the morning catch-up's child (its write-up parts are sized by
  `WRITE_UP_PART_BYTES`, far under any line), and ordinary sessions. A result cut in a
  session the owner watches is in front of him.
- **Unmeasured on a real machine:** that `claude -p` honours `--session-id` (its help lists
  the flag with no print-mode caveat), and that the transcript lands where it is looked
  for. If either fails, the row says `absent` and doctor says the night was not checked.
- The same change tightened the reflection's instructions when its bundle comes in parts
  (`dream/NOTES.md`, 2026-10-09).

## 2026-10-09 — the write-up plan at session start: measured, the skip not built

The plan behind the write-up pointer (`writeUpPlan`) runs at every start until the day's
allowance is spent, and when nothing is owed that never happens. Re-measured on a synthetic
400-session store with one plan per process: ~31 ms (it was ~43 ms in #192's review, when it
still read the ask rows). The brief was a stamp that skips the scan when nothing has
changed. It was not built. The stamp that is safe never fires, because every start writes
its own registry record first and every Stop appends to the buffer. The stamp that fires
has to restate `coverage/`'s rule (only an end or a new date makes a debt) and be bumped by
every end. Even then, the usual flow (end one session, open the next) rescans anyway, and a
missed bump hides a debt until the next date. The numbers, the design and the cheaper
alternative (the ledger's date formatting and its second read of the span files) are in
INTERFACE-GAPS §15.

## 2026-10-09 — the Fired line: one-time and occasion-driven rows; the Reflection week is local

- **The false amber.** On the owner's store (2026-10-09) the Fired line was amber on "2
  have gone quiet": `prospective.plain` (last 09-28, total 2) and
  `physics.upgrade.census` (total 1). The first fires only when a plain reminder falls
  due, and none did that week; the second runs once by design. Neither is a wiring
  fault, and the fix text said one was likely. The registry learned two kinds
  (`fired.ts#Cadence`): a one-time job that ran is `done`, and an occasion-driven row
  whose occasion has not come is `waiting`. Neither can be `quiet`, so neither reaches
  `wentQuiet`. The roll-call now counts both. The never-fired count never fed the
  colour, only the words; the owner-action and failure rows have moved from it to
  `waiting`. The classification is listed in `cli/NOTES.md` (same date).
- **The one occasion the store can see stays a finding.** For a plain reminder,
  `fired.ts#plainDueReading` asks whether one fell due this week on a day a session ran
  (a briefing handed over or a turn decided, after the memory existed; today left out
  because its sessions may still say it) and was not said. If so, the row keeps
  `quiet`/`never`, is named in `FiredReport.missedOccasion`, and doctor grades amber on
  that list as on `wentQuiet` and `wentBlocked`, with a fix that says the occasion came.
  The beat rule is `Prospective#plainDue`'s restated as a read, because that method
  refuses an observer: if `prospective/` changes its beats, this copy has to follow.
  It reads memories, so `firedReport(…, { probes: false })` skips it with the probes and
  the row reads `waiting` (no caller in `src/` turns the probes off today).
- **"A session ran" means one a person could be told something in** (review of #337).
  The headless nightly run, `claude -p` and Agent SDK sessions write a briefing row and
  turns too, but are never handed a plain reminder (`isInteractive`, `nightRun`), so
  counting them read every day the night run came as a day a reminder went unsaid. The
  briefing row (`adapter.wake.injected`) now carries `interactive`, the same test that
  decides plain delivery; a row from before the field is asked of the session registry's
  `entrypoint`, and a session nothing is known about reads as a person's. Desktop's
  `wake` tool writes no briefing row, so a Desktop-only day is never counted (it can
  hide a miss there, never invent one).
- **What the owner's line says now (by reasoning, not run against his store).** Census
  `done`, plain `waiting` (nothing plain was due 10-03..10-08), so `wentQuiet` is empty
  and the line is green. "13 have never fired" drops by however many of those thirteen
  are now occasion rows (export, removal record, unmerge, snapshot failure, worker
  trouble, core demotion, declared replacement, dedup, and any of protection, revision,
  contradictions, result cut, quiet reminder fire); they read as waiting instead.
- **The Reflection line's week started at UTC midnight** (`Date.parse(today +
  "T00:00:00Z") - 6 days`). It now starts at local midnight six days back in the
  reading's zone (`time.ts#startOfLocalDay`, new). In Denver the old window counted a
  return from the evening before the week; in Kiritimati it missed the week's first
  fourteen hours. Both are tested through the config's `timeZone`, so they fail on the
  old line on any machine. Two other `T00:00:00Z` parses in this file were left: the
  page writer's `calendarDaysSince` subtracts two such instants, which is date arithmetic
  and zone-free, and `futureNamesIn` compares snapshot folder names, which are UTC by
  design (`snapshots.ts`).

## 2026-10-09 — two wirings, one delivery: the stand-down reads the script, and a claim backs it

- **What happened.** On the owner's machine 0.3.14's `connect` rewrote the npm hooks to
  `"<bun>" --no-env-file "--config=<…>" run "<…/hook.ts>"`. The plugin beside it was built
  before those flags, its `parseScriptInvocation` returned null, and its hooks did not stand
  down. Every session got two wakes and two recall blocks per prompt. A read-only look at
  the store that night (the coordinator's) found most writes already idempotent (the capture
  cursor gave the second Stop nothing new; session records are a file per id; `gate_session`
  has a primary key; `wakeChecked` stopped a second delivered row). What still doubled:
  `adapter.wake.injected`, `adapter.boundary` (two `boundaries.jsonl` lines per boundary),
  `recall.decision`, `adapter.recall`, `adapter.ask`, `recall.credit`,
  `adapter.semantic.lag`, and the worker: `sleep.cycle`, `sweep.gate` and
  `adapter.embed.backfill` ran about twice, and the two builds' workers rewrote the wake
  bundle back and forth six times.
- **Layer 1: read the script, not the flags** (`host-wiring.ts#readOurHook`). Used by the
  plugin's stand-down (`npmWiring`, `hookCommandLive`) and by doctor's Runtime row.
  `isOurHookCommand` stays strict, for `connect`'s rewrite only.
- **Layer 2: the claim** (`claim.ts`, CONTRACT §5 G26). It sits before `adapter.hook`, so a
  twin writes none of the rows above and spawns no worker. No worker lock was added:
  this file's "No lock between two workers, on purpose" still stands, and with one hook
  process per event there is one worker per boundary again. Two builds' workers can still
  meet across DIFFERENT events (one wins a Stop, the other the next one) while two builds
  are wired; doctor's `Installed twice` line is what says to keep one.
- **Twins, not a clock.** The first cut called an identical key inside 15 s a duplicate.
  Seven tests failed at once, all of them firing the same payload twice in a row (no
  `prompt_id`): a host without `prompt_id` sending the same words twice would have lost the
  second. The rule became "same key AND started before the holder finished". The winner
  stamps its claim as it exits; `performance.timeOrigin` is the process's start (Bun: 3–4
  ms after the spawn, measured). The suite then passed unchanged.
- **Cost, measured on an M3 Pro beside a running benchmark.** Claim plus finish in process:
  median 0.24 ms, p95 0.29 ms over 300 events, with the row at its 64-entry bound. The
  UserPromptSubmit hook end to end, this branch against master alternating, 30 each:
  median 100.9 ms against 99.4 ms, minimum 95.1 against 95.3. Within noise.
- **Not measured here:** that a Stop twin exiting 0 beside a winner exiting with the ask
  leaves Claude Code's merge blocking the stop (it should, since any blocking hook blocks),
  and that `prompt_id` is present at UserPromptSubmit itself (the schema says "absent until
  the first user input of the process lifetime"; the key also carries the prompt's hash, so
  either way works).

## 2026-10-09 — review of #355: what was checked, and three changes

- **False suppression, through the real hook entry** (`test/hook-claim.test.ts`, "separate
  events are never taken for twins"). Fired AT ONCE, none lost a claim: the same prompt and
  even the same `prompt_id` in two sessions (the key is per session); the same words typed
  twice in one session under two `prompt_id`s; SessionStart `startup`, `clear` and `resume`
  for one session id; a Stop and its re-fire (`stop_hook_active` false and true, same last
  words). One AFTER another with an identical key, all delivered: two auto-compactions under
  one `prompt_id`, a session resumed twice, two Stops with the same last words and no
  `prompt_id`. That second group passes only because the winner stamps its finish (checked:
  with `finishClaim` taken out, it fails). What remains: a holder KILLED before its stamp
  (the host's timeout, a hard kill) holds its key for up to 15 s, so in that window a
  same-key event with no `prompt_id` (a session resumed twice in a row after a killed
  SessionStart) would be silenced once. Not a path a host produces in practice; left as is.
- **The race.** The claim is one `BEGIN IMMEDIATE` read-modify-write (`Store#updateMeta`),
  so two writers serialise and the second reads the first's claim. Proved two ways: two
  processes released at the same instant for 50 rounds, every round exactly one winner (in
  the suite; run 5 times, 250 races, no double win); and 50 pairs of real hook processes
  (SessionStart, UserPromptSubmit and Stop in turn) fired together over one store: 50 of 50
  had exactly one twin stand down, no twin printed anything, every SessionStart winner
  printed its wake, nothing delivered unclaimed. One thing the 50 rounds showed about the
  rule rather than the lock: a winner that finishes in the very millisecond its twin
  started reads as "finished before the twin started" (`started < ended` against a
  millisecond clock). A real hook runs for tens of milliseconds, so this is not a case a
  host produces; the race test starts each round's process a millisecond before it claims.
- **CHANGED: the claim waits 500 ms on a lock, not 5 s** (`CLAIM_WAIT_MS`,
  `Store#updateMeta`'s new `waitMs`, put back afterwards as `db.ts#foldWal` does). With a
  write lock held on the store for 30 s, a UserPromptSubmit took 11 s on master and 16 s on
  the branch: the claim waited the full `BUSY_TIMEOUT_MS`, failed, and delivered (fail-open
  held; "never cost the turn" didn't). With the bound, 12 s. A twin outwaits its holder's
  sub-millisecond claim many times over in 500 ms; a store held longer than that makes both
  twins deliver, the nuisance direction. `finishClaim` has the same bound.
- **CHANGED: `readOurHook` anchors our entry at `adapters/claude-code/bin/hook.(ts|mjs)`.**
  It accepts any runtime before the script (`tsx`, `deno run -A`, `node`), so a bare
  `claude-code/bin/hook.ts` suffix matched another tool's Claude Code hook at a lookalike
  path, and a match is what stands the plugin down (no memory at all, if that tool's line
  is the only one). Our entry has lived under `adapters/` since it was written (2026-08-25).
  The strict `isOurHookCommand` (connect's rewrite) is unchanged.
- **The Stop ask beside a silent twin.** Our ask is not a block: it is exit 0 with
  `hookSpecificOutput.additionalContext` on Stop, which the reference calls "Non-error
  feedback for Claude. The conversation continues so Claude can act on it" and says "keeps
  the conversation going through the same loop protections as `decision: "block"`"
  (https://code.claude.com/docs/en/hooks, Stop decision control). How several hooks
  combine, from the guide (https://code.claude.com/docs/en/hooks-guide, "Combine results
  from multiple hooks", read 2026-10-09): "When multiple hooks match the same event, every
  hook's command runs to completion before Claude Code merges the results", and "Text from
  `additionalContext` is kept from every hook and passed to Claude together"; its worked
  example's logging hook "exits 0, which reports no decision". So a twin that exits 0 with
  nothing on stdout adds nothing and takes nothing away: the winner's ask stands. The docs
  state precedence explicitly only for PreToolUse and PreModelSwitch; for Stop this is read
  from the general merge rule, not quoted, and still not watched on a real host. The same
  page explains why the twins exist at all: "If you define the same handler in more than one
  settings file, it runs once. A plugin's or skill's copy of the same handler stays
  separate."
- **`prompt_id` at UserPromptSubmit.** The reference's common-fields table: "UUID identifying
  the user prompt currently being processed … Absent until the first user input". At
  UserPromptSubmit that prompt is the one being processed, so it should be present; not
  watched on a real host. The key carries the prompt's hash either way.

## 2026-10-10 — the claim moves to its own file: the worker held the store past its wait

- **What CI hit.** The first full-suite run on master (a78e1dae, ubuntu, Pacific/Kiritimati)
  failed two tests that had passed on the PR: one wiring's UserPromptSubmit, and the npm
  hook's SessionEnd in `plugin.test.ts`, each printed `delivered unclaimed: database is
  locked`. Fail-open held (both delivered), but the claim was lost and a line printed, on a
  path every event of every user runs.
- **Who held the lock.** The detached worker the previous Stop (or SessionEnd) started. A
  watcher polling `BEGIN IMMEDIATE` on the store while the test's sequence ran showed the
  long holds start only after the first Stop and go on after the last hook exits. The
  worker reaches the store one bun start-up after its hook exits, which is just when the
  next hook, started at that exit, reaches it too. Unloaded the holds are a few ms; in a
  2-CPU Linux container with busy loops beside it they were 300 to 600 ms each, past the
  claim's 500 ms. The hook's other writes wait the store's 5 s and went through; the claim
  was the one write that gave up.
- **Root cause, and the change.** The claim shared the store's one write lock with every
  writer the store has, and only it waited 500 ms. A twin needs to wait only on its
  holder's claim, well under a millisecond of work. So the row moved to its own small
  database, `sessions/claims/hook-claims.sqlite` (LAYOUT's `sessions` entry is where host
  state of this kind goes; not backed up), which only claims write. In a directory of its
  own because `pruneSessions` removes any file directly in `sessions/` untouched for 7
  days, and in WAL a commit touches the log, not the database file, so the file itself
  could look a week old in use; the prune skips directories, as it does `log/`. The claim logic is unchanged;
  `Store#updateMeta`'s `waitMs` (added for the claim in the review of #355) is gone again,
  with no caller left. WAL with `synchronous = NORMAL`: nothing in the file outlives the
  15 s window, so a commit a power cut takes back costs nothing, and WAL never corrupts
  under NORMAL. The two writes of an event, median, in a 2-CPU Linux container: 3-4 ms with
  the rollback journal and FULL, about 1 ms with WAL and FULL, 0.13-0.23 ms with WAL and
  NORMAL. Claim plus finish through `claimDelivery`: 0.32 ms, against 0.8-1.2 ms for the
  old row in `meta`.
- **Proved.** A stand-in worker holding the store's write lock 700 ms at a time (300 ms
  gaps) beside the one-wiring sequence (6 hooks, twice each): master delivered unclaimed 4
  times of 12, this branch 0, with the same hook times (the hook waits for the lock either
  way, at its first store write). The two failing tests, 4 copies each in parallel with 6
  busy loops in a 2-CPU container: master failed 3 runs of 48, this branch 0 of 64. In
  the suite: "a store somebody holds does not hold the claim" (the claim is made inside a
  second connection's write transaction on the store) and the old held-lock test, now
  holding the claims file itself.
- **stderr.** A claim that could not be written goes into the hook's `process.end` line
  (`unclaimed`, `busy`). It is said on stderr only when it is a fault (the claims file
  cannot be made, opened or written), where someone chasing two wakes would look; not when
  another claim held the file past 500 ms, which passes and, with one wiring, lost nothing.
- **Why one wiring still claims.** It cannot know it has no twin: the claim is the backstop
  for the reading of the host's wiring being wrong, so it cannot be skipped on that
  reading. What one wiring pays is two writes of about 0.15 ms each on a file nothing else
  writes.
- **Left as is.** A twin's `adapter.hook.claim.lost` row still goes to the store, with the
  store's 5 s wait. It is written only when two wirings are live, after the twin has
  decided to stand down, and it is the record doctor reads.

## 2026-10-10 — a paused folder says so at session start (rulings brief #19)

- **Why.** A pause was as silent as `off` (§12, CONTRACT §5 G19): every hook returned
  before anything was opened, so a paused folder gave no wake, no recall and no hint. On
  10-09 three `~/random` sessions ran without memory for ten minutes before anyone noticed.
  Ruled: one SessionStart line for `paused`; `off` stays silent, because it is a deliberate
  opt-out and a line every session would nag.
- **The words.** Own entry: `Counterparts memory is paused in ~/random; \`counterparts
  scope ~/random --resume\` turns it back on.` A parent's: `… is paused for ~/random, which
  includes this folder; \`counterparts scope ~/random --resume\` …` — the command has to
  name the entry that paused it, since `--resume` refuses a directory that only inherits a
  pause. The folder is always named, never `.` (review of #362): `.` is wherever the person
  types it — another terminal, or a shell that moved after a compaction — and from a
  subfolder of the entry `--resume` refuses it. The session's own folder paused while the shell stands elsewhere (a compaction, or
  a start whose `CLAUDE_PROJECT_DIR` is not the payload's `cwd`): `… paused for ~/proj,
  which covers this session; …`. Under the plugin the command is `sh <plugin root>/src/
  adapters/plugin-run.sh cli scope … --resume`, because a plugin install puts no
  `counterparts` on PATH (`commands/doctor.md`). A path that would need quoting is quoted
  whole and never `~`-shortened (a quoted `~` does not expand). A hook that read a
  registry other than the console's default (wired with `--config`, or
  `COUNTERPARTS_CONFIG`, somewhere else) adds `--config <that file>` to the command, as two
  words so a `~/…` expands (review of #362): without it the command resumed an entry in
  the default registry, or refused, and the folder stayed paused. A test types the
  printed command verbatim through `/bin/sh` from another directory and watches the next
  start wake.
- **Two channels, the SessionStart envelope every notice already rides.** The person's line
  is the `systemMessage`; the model gets one `additionalContext` line (paused, nothing is
  loaded or remembered, the resume command, "don't act as if you remember"). H1's fault
  stand-downs print the `systemMessage` alone; a pause adds the model's line because it is
  a known, lasting state of the folder, and a model that is not told answers as if it had
  its memory. It goes out through `hostDelivery`, so it is the measured JSON shape (the one
  the doctor notice rides beside the wake) and not a new one.
- **Every SessionStart source**, compaction included: a compaction rewrites the terminal and
  the model's context, and H1 already says its line again there. Never at a prompt (every
  turn), a Stop, SessionEnd or PreCompact. Not in the headless nightly run, which nobody
  watches and whose hooks are kept quiet like every other ask there.
- **Not when the session's own folder is `off`** (review of #362). A session that started
  in an `off` folder and whose shell stands in a paused one (a compaction after a `cd`, or
  a start whose `CLAUDE_PROJECT_DIR` is not the `cwd`) is off whatever the paused folder
  says; "resume turns it back on" would be false, so it stays silent like any `off`. The
  session's folder is taken from `startDirectory` (environment and payload), so the first
  return still reads nothing but the registry. Not handled: both folders paused by
  different entries — the line names the shell's, and the next start names the other.
- **Writes nothing.** It prints from the registry the scope check already read, at the two
  `off` returns in `bin/hook.ts#runHook` — before the configuration (first return) or
  before the store (second) — so no store, session record, process log or claim. The
  per-event claim (`../claim.ts`, now `sessions/claims/hook-claims.sqlite` since #359) is
  made only after the adapter opens, which a paused folder never reaches; the tests check
  that file is not created and that nothing under an existing store changes.
- **Two wirings.** Beside the npm install the plugin's gate stands the plugin down in
  `main`, before the scope check, so only the npm hook says it: one line (plus the plugin's
  own stand-down line, as in any folder). If the gate misses the npm wiring (the 10-09
  shape the claim backs up), both hooks reach the scope check and each says it once: two
  lines, because the claim that would dedupe them is a write a paused folder may not make.
  A second claim outside the store was not built (guards loose-first); doctor's "Installed
  twice" line is what names that shape.

## 2026-10-10 — every printed `counterparts scope` line names its folder (follow-up to #362)

- **What was left.** #362 named the folder in the paused notice. Two other texts a model
  reads still said `.`: the MCP refusal in an off or paused folder (`hosts.ts`, "run
  `counterparts scope . --resume`") and the first-launch question (`hooks.ts`, "`counterparts
  scope . --on`"). `.` is wherever the line is run: the model's shell after a `cd`, or
  another terminal. From a subfolder of a paused entry, `--resume` is refused outright.
- **One helper.** `scopes.ts#scopeCommand(folder, flag, ctx)` builds the line all three
  print, with #362's `shortPath`/`shellWord` moved beside it. `ScopeCommandContext` carries
  `home`, the plugin's root (its launcher, since a plugin install puts no `counterparts` on
  PATH) and the configuration to name with `--config` when the registry read is not the
  default's (`scopeCommandContext`). The hook builds it once (`bin/hook.ts#hookScopeContext`)
  for the paused notice and the adapter (`AdapterOptions.scopeCommand`); `mcp/bin/serve.ts`
  builds it for the server (`McpServerOptions.scopeCommand`). Absent (tests, embedders): the
  npm install's `counterparts`, with `--config` only for a non-default `configPath`.
- **The refusal names the entry that set it.** `HostWording.offRefusal`/`pausedRefusal` are
  functions of a `RefusalPlace` now (`hosts.ts` cannot import `scopes.ts`, which imports it,
  so the lines arrive built). Own entry: "paused for this directory (~/p) … call `scope`
  with mode `resume`, or run `counterparts scope ~/p --resume`". A parent's pause: "paused
  for ~/p, which includes this directory (~/p/sub) … run `counterparts scope ~/p --resume`",
  and it says the `scope` tool sets only this directory (its `resume` refuses there, its
  `on` turns this one on alone). A parent's `off` offers both lines: this folder alone, or
  the whole parent. Desktop's `claude-desktop:` is never inherited and keeps its own words.
- **The first-launch question** names the session's folder. An `unset` folder has no entry
  above it, so there is nothing inherited to name instead. Its bytes are measured from the
  text it prints (`SCOPE_ASK_BYTES` is gone with the constant).
- **Proved.** A refusal's printed line, run through the console from another directory,
  resumes the parent and the next call is served (`scopes.test.ts`); the healthy
  SessionStart stdout in `hook-standdown.test.ts` now carries the run's folder and
  `--config`.

## 2026-10-10 — the claims file, after #359's review

- **A file that is not a database is set aside and made again, once.** Before, a corrupt or
  foreign `hook-claims.sqlite` failed every claim: a "delivered unclaimed" line on stderr at
  every event, and the backstop off until somebody deleted the file. Now the write that meets
  `SQLITE_NOTADB`, `SQLITE_CORRUPT` or `SQLITE_IOERR_SHORT_READ` (`db.ts#isUnreadableDatabase`)
  checks the path still holds the file it met (a twin may have rebuilt it already), moves it
  with its `-wal` and `-shm` to `hook-claims.unreadable-<epoch ms>.sqlite` beside it, then removes any
  older copy, and runs the transaction once more on a fresh file. Fail-open still: a
  set-aside that cannot be made, or a second failure, delivers unclaimed as before.
  **Review of #366: two twins meeting one bad file.** Both passed the still-unreadable
  check; the one that lost the move threw ENOENT (on macOS, `SQLITE_IOERR_VNODE` when its
  open file was moved) and delivered unclaimed beside the winner, in 30 of 30 rounds, and
  because older copies were removed before the move it once removed the winner's copy. Now
  a move that finds the file gone returns no copy, `SQLITE_IOERR_VNODE` also retries once,
  and older copies go after the move: 40 of 40 rounds one delivery, every copy kept
  (`hook-claim.test.ts`, "two twins meet one bad file"). CI's macOS runner then met
  `SQLITE_IOERR_FSTAT` in that test, and under load (12 busy loops) about 1 round in 70 still
  delivered twice: both twins checked the file and then moved it, so the later one moved the
  first one's NEW file, or its `-wal`. Now: (a) each write notes which file (device and inode)
  it met, and when a write fails and the path holds another file or none, a twin moved it,
  whatever the driver called that, and the write runs once more on the twin's file; (b) only
  the twin that makes `hook-claims.setting-aside/` beside the file moves it, sidecars first
  while the bad file still holds the path, then the file; a twin that finds the lock waits up
  to `CLAIM_WAIT_MS` for the file to go, then tries the new one; a lock older than 5 s is a dead
  holder's and is taken over. The still-unreadable probe went, and with it the 0644 file it
  could create. Measured after: macOS under 12 busy loops 0 doubles in 2,400 rounds (1 in 800
  in a run where a wait likely passed its 500 ms), quiet 0 in 200; Linux, 2 CPUs and 2 busy
  loops (`cp-ci-linux` container), 0 in 450.
  **Second reading of that: a dead holder's lock.** Taking it over was a stat, a remove and a
  make, so two twins that both judged it stale both took it (the second's remove took the
  first's NEW lock), and a twin that looked between the other's remove and make found no
  lock and did not wait: with a stale lock beside a bad file, 40 and 49 rounds in 300
  delivered twice on macOS (`ENOENT`, `EFAULT` from the `finally`'s remove, `SQLITE_NOTADB`).
  And nothing removed a stale lock while the file was healthy, so from then on every busy
  write waited for it as well — about 1.6 s per write where 0.55 s is the bound. Now: (a) the
  takeover renames the old lock to `.stale-<pid>` (of twins that judged one lock stale, one
  rename finds it), removes it only if it IS the lock judged stale, and puts a twin's fresh
  one back (removing it itself once the file has gone, since that twin may have looked to let
  go of it in the instant it was off); (b) a twin that finds no lock tries once more to take
  it; (c) the holder lets go with `rmdir`, only of the lock it made, and never throws doing so;
  (d) a lock older than 5 s is no twin at work, so nothing waits on it; (e) a write that met
  another error with no lock in sight looks at the file once more, because a twin moves the
  file before it lets go of the lock (under load about 1 round in 1,500 delivered twice,
  `SQLITE_IOERR_VNODE`, before this). Measured after, the stale-lock variant of the twins
  test ("… AND a dead holder's set-aside lock", 300 rounds): macOS quiet 0 in 1,500, under 12
  busy loops 0 in 4,800 (and the fresh twins at 300 rounds 0 in 1,500); Linux, 2 CPUs and 2
  busy loops, 0 in 1,500.
  **Third reading: a journal a twin removed (Linux).** Master in `cp-ci-linux` (2 CPUs, 2
  busy loops) failed the stale-lock twins test in 2 runs of 8 with
  `SQLITE_IOERR_DELETE_NOENT`, and once on CI (16 rounds). Reproduced: 2 runs of 30, two
  copies at a time beside 2 busy loops. Pinned down by hand (`bun:sqlite`, Linux): a twin
  whose connection is still on the bad file a set-aside moved looks for a hot journal by
  NAME, finds the NEW file's `-journal` (a new file's first write, the header `PRAGMA
  journal_mode = WAL` sets, goes through a rollback journal), sees no lock on its own file,
  plays that journal back into the old one and deletes it. The commit that made the journal
  then fails with `SQLITE_IOERR_DELETE_NOENT`, its pages written: the rows were all there
  after. On macOS the stale connection says `SQLITE_IOERR_VNODE` and plays nothing back.
  Now (`claim.ts#sidecarGone`) a write that meets it before its own commit runs once more,
  once per write, and one whose commit met it has landed and counts as made; a try again
  would read its own claim as a twin's and deliver the event nowhere. (A WAL commit deletes
  nothing, so that can only be a connection a contended conversion left in the rollback
  journal.) Measured after, same container and load: 0 failures from it in 144 runs (43,200
  rounds; a traced run caught one met and retried, in a round that passed), and 0 in 10
  runs one at a time beside 2 busy loops. Three rounds still delivered twice: twice
  `SQLITE_BUSY` (one round index in two copies at once — a stall past `CLAIM_WAIT_MS`,
  the contention the claim gives up on by design) and once `SQLITE_IOERR_FSTAT`, not
  looked into.
  **A known limit, not fixed:** the holder checks the path still holds the file it met and
  then renames it, sidecars first, without looking again. A holder suspended between the two
  for more than `SET_ASIDE_STALE_MS` (a machine put to sleep at that instant) can have its
  lock taken over, the file set aside and made again by the next one, and then, waking, move
  that NEW file and its `-wal` aside: one more delivery, and that set of claims lost. It
  needs a sleep inside a window of a few system calls, while a twin meets a bad file.
  `SQLITE_IOERR_SHORT_READ` is in the list because that is what a garbage file reads as when
  a WAL from the healthy one is still beside it, which on macOS it is: Apple's SQLite keeps
  `-wal` and `-shm` after the last connection closes (measured while writing the test). So
  the sidecars move with the file; a stale log replayed into the new file would be the same
  fault again.
- **The trace.** The copy itself, named by when. Doctor reads it (`claim.ts#claimsSetAside`)
  and says `Hook claims` (amber) for a week after, naming the copy and that every event was
  still delivered. A new durable event name was not added for it (a core change for one
  rare fact); the hook says it once on stderr.
- **The `process.end` line keeps the reason.** `unclaimed` was the error's message, which the
  log writes as its length (`[text:9]`). It is the error's code now (`Claim.code`:
  `SQLITE_BUSY`, `SQLITE_NOTADB`, `EEXIST`, …; `node:sqlite`'s number as `SQLITE_<n>`), and
  a rebuild adds `claimsSetAside: true`.
- **The week-old prune skips directories by rule** (`sessions.ts#pruneSessions`): `log/`,
  `association/` and `claims/` were kept only because `rmSync` without `recursive` throws on
  a directory.
- **Private like `log/`.** The directory is made 0700 and the file is created 0600 before
  SQLite opens it, so its `-wal` and `-shm` take 0600 too (SQLite gives them the database
  file's mode; the test holds a reader open so they exist to check). Only at creation, as
  `log/` does: a directory an earlier build made stays as it is.

## 2026-10-10 — a late twin got through at SessionStart (the 0.3.15 release check)

- **What was measured.** The release check wired two settings hooks for one build in a
  throwaway HOME, so the plugin's gate could not stop either, and fired every event on both
  at once. On a quiet machine 5 of 5 sessions delivered once at every event. With the suite
  loading the machine, the first session delivered two wakes at SessionStart; its other
  three events claimed correctly. The second hook's `performance.timeOrigin` was 45 ms after
  the first had finished, so the twin rule (started before the holder finished) read a new
  event. Not a gap in claim/finish ordering, and not a SessionStart path that skips the
  claim: only `off`/`paused` and the plugin gate return before it.
- **The fix, contained.** Some events the host sends once per key: a SessionStart whose
  `source` opens a session id (`startup`, `clear`, `fork` — each a new id) and a prompt with
  its `prompt_id`. For those (`claim.ts#firesOnce`, `ClaimInput.once`) a same-key process
  inside the 15 s window is a twin whenever it started. The events that can repeat with
  the same key — `resume`, `compact`, Stop, SessionEnd, PreCompact, a prompt with no id —
  keep the start-time rule, because #355's review made "a repeat is never swallowed" the
  rule and its tests run those back to back. A general grace period was looked at and not
  taken: it would swallow exactly those repeats.
- **What stays true.** For the repeatable events a twin whose runtime starts after the
  holder finished still delivers. The plugin's stand-down (`plugin.ts#hookGate`) is the
  main guard; the claim is a backstop. Doctor's `Installed twice` line said "so nothing was
  delivered twice", which it cannot see; it now says the claim is a backstop that counts
  the twins it stopped. Its fix text names `~/.claude/settings.json` too, where the release
  check had both wirings.

## 2026-10-10 — doctor's Wake line: a dated item the wake did not list is amber

The wake now ranks its lanes in one list (`self/briefing.ts#ROOM_ORDER`): "Work here", the
Yesterday line's titles, "Last here" and the handoffs give their room before an "Arriving:"
item goes unlisted. When one still does, the render's durable `self.briefing` row says so
in its new per-lane count (`trimmedLanes.horizon`; a row from before it is read by its
`trimmed` list), and the Wake line adds "a dated item under "Arriving:" was not listed for
want of room in N wakes (newest <date>)" and turns amber: the wake is over-full, so the fix
names the self page (a short version, or under its room) and `injectionBudgetBytes`. Its
`--json` data gains `datedUnlisted`.

Plain reminders were checked and nothing changed here: the line is said beside the wake
(above its opening comment, and as the person's notice), claimed only once the envelope
carries it, and waits for the first prompt when there is no room — never dropped. What rode
inside the wake was the same memory's Arriving line, which now leads the lane and outranks
the self page's borrowing.

## 2026-10-11 — the catch-up takes everything owed; two weak spots read off the live log

**"Wrote up 0 of 1 session" was the bound and the words, not a lost write-up.** The night of
10-11 granted one session (e92c5180, 17 parts). `planCatchUp` fit whole ~17–22 KB parts under
the 96 KB bound (`upTo` 5), the child wrote parts 1–5, and the door refused part 6
`allowance-spent`, as designed. `measure()` counts a session `written` only once its last part
is, so the row said `written: 0, parts: 5`, and doctor's Write-ups line printed "wrote up 0 of 1"
without the parts. The next run did 6–9 the same way. Now: batches until nothing is owed, the
row carries `partsLeft`, and one renderer (`catchUpWords`) is used everywhere.

**The stray `;exit` could not have killed the night run, and did not.** The hook starts
`bin/nightly.ts` with `spawnDetached` (`detached: true`, `stdio: "ignore"`, `unref`), which is
`setsid()`: measured under bun on macOS, the child is a session leader (`ps -j`: own PGID, STAT
`Ss`, no terminal), so a closing terminal's SIGHUP and a kill of the launching session's group
do not reach it, and once the hook exits it belongs to launchd. The `claude -p` children are
`detached` too. The log agrees: `nrn_88bd91bd0ac9` wrote its own `process.end` 150 s in, code 0
— a killed process writes nothing. Its `nothing-ran` is what `runNight` says for a child that
exited 0 having begun no dream, reflection or page-writer row. That fits Mike's 0.3.17-dev
install at 13:25:54: its migration put the store at a version this build is behind, after which
the child's MCP server (`schemaGate`, read on every call) refuses everything `schema-ahead`, and
this process's own reads after the child throw `SCHEMA_AHEAD` — so `began` stayed false whatever
the child did before 13:25:54. Two lines of the log say that is what happened: the run ended
with no `dream.night` row from the nightly process (08:16's run has one just before its
`process.end`), so its record could not be written; and at 14:16 the next prompt started a
headless run instead of asking, which the gate does for a lost `started` row only when a dream
or reflection began after it started (`Dreams#fellBack`). So the first child had begun its
dream before the migration, and `nothing-ran` was wrong. Read from the log and the code; the
store's dream rows for 10-11 would confirm it. Fixed here: a store that will not open after the child is recorded `failed`,
reason `unread`, with its code, not `nothing-ran` (`night-run.ts`).

**The hidden constraint of an unbounded catch-up.** The hook's `started` row said 20 minutes;
`nightRunLost` reads a row past that plus 10 minutes' grace as lost, and the next prompt would
have asked to dream while a long catch-up ran. The row now carries the catch-up's hour from the
start (`nightRowTimeoutMs`).

## 2026-10-11 — the first live `counterparts catch-up`: sixteen empty parts, read back

**It looked like skimming and was not.** Run `cup_463025455d83` closed 16 of its 24 parts with
`[]`, about 2–3 s from fetch to answer (e92c5180 parts 10–15, 0464c1d3 parts 2–11). The parts
the three children were actually served (their transcripts) show every entry of those 16 marked
`[already written up]`: 14 were claimed by the sessions' own half-hourly chapters, 2 by one
mid-session note. The prompt says not to write marked words again; the reader didn't. Fetch to
answer measures output, not reading: the parts with unwritten words took 16–25 s each and kept
5–10 memories. So the cause was the door serving parts with nothing to write, and the batch
allowance counting them (one batch's whole allowance, and most of another's, went on them).

**Fixed.** `writeUpPartsDated` counts each part's `unwritten` bytes; the door passes such parts
over on a fetch, never the last (`firstUnwrittenPart`), and `planCatchUp` starts each batch at
the first part the door will serve, charging passed-over parts nothing. The row carries
`passed` and `unread`. Replayed on a copy of the preserved spans with 0464c1d3 alone and a real
child: one batch, parts 1–11 passed over in one fetch, parts 12–16 read in 108 s, 37 memories
(the live run: three children, 0 for parts 2–11, 35 for 12–16).

**The guard.** On the granted path a `[]` for a part with unwritten words needs a one-line
`nothing` reason, or it is refused `reason-required` and the part stays owed. No timer, no
run-of-empties rule: both would have re-owed the sixteen right answers forever.

**`--reowe <run>`** reads the run's `mcp.write_up` rows from the log (a week) and the coverage
ledger as it stood when the run began. On a copy of the post-run spans with the run's log lines
it says, for both sessions, "nothing to re-owe". It moves only the progress counter; a session
the run went on to mark is refused `needs-retraction` (see the decisions fragment).

**Not changed, flagged.** A jot claims every unwritten word its session said before it
(`submitJot` → the default `cover`): one short note covered e92c5180's evening, about
2.5 hours and 48 KB, whose other substance no chapter or memory of that session holds.

## 2026-10-12 — three reads of Claude Code's files trimmed (directory review, 1D/1F)

**The nightly run reads its child's output, not its transcript.** `claude -p --output-format
stream-json` is refused without `--verbose` on 2.1.296 ("requires --verbose"), so both go on the
run's children; the catch-up child's output stays ignored. Its `assistant` and `user` lines carry
the transcript's block shapes, so `parseToolSpills` reads them unchanged. Not seen: a real spill in
the stream, and whether the per-turn budget's `content-replacement` swap is written there at all
(INTERFACE-GAPS §18). With STDOUT piped, `close` waits for every holder of the pipe, so the
starter ends on `exit` plus `REAP_GRACE_MS` when it captures. The output also carries other hooks'
`hook_response` lines; only the counts leave `readNightSpills`.

**Claude Code's own lines are not kept** (`hostRecord`): the compaction summary and `isMeta` lines
other than a peer's message. One expectation moved with it: a slice holding a compaction summary
and then typed words used to "say less" in the last exchange; with the summary gone, the typed
words are said.

**The wake-arrival check is opt-in** (`COUNTERPARTS_WAKE_CHECK=1`). Off, `checkWakeArrival` returns
before the registry read; doctor's Wake line, with no arrival rows, names the opt-in.

## 2026-10-12 — who was told at 00:19: the night run's children were not

The 0.3.19 release check reported a fresh SessionStart at 00:19 telling a plain reminder, and the night
run's own `claude -p` children were the suspects. Read from the host's transcripts (no store opened):

- The sessions that started at 00:19:49 and 00:22:17 local on 10-12 were under
  `~/.claude/projects/<the store directory's slug>/`, cwd the store, entrypoint `sdk-cli`. These were the
  dream child and the reflection child. Neither holds a plain-reminder line or a `systemMessage`.
- A `claude -p` probe on 2.1.296 (user hooks off, empty strict MCP config, the parent's `ATTENDED=1`) printed
  `CLAUDE_CODE_ENTRYPOINT=sdk-cli`, `CLAUDE_CODE_SESSION_ATTENDED=0`, `COUNTERPARTS_NIGHT_RUN=<run>`. The host
  resets both of its own flags for a child, and the run's marker passes through.
- The one reminder injected at 00:19 was a `UserPromptSubmit` (00:19:49.18) in the coordinator's open `cli`
  session, on an "Another Claude session sent a message: … [Subagent hand-back]" turn. Its system message also
  carried the dream and share lines, and it started the night run (first child +0.6 s). That was on 0.3.18,
  before #445's `startedByHost`.
- What was still open: a `SessionStart:compact` inside an Agent-tool subagent (10-10, `cli`) was handed a full
  wake, and the night child's prompt recall handed the day's reminders as "Quietly available" lines and spent their
  fires. Both are closed by `watchedAtStart` and `noCues` (docs/decisions.d/fix-start-told-unwatched-1012.md).

## 2026-10-12 — the primacy read removed

Removed 2026-10-12, the parallel run ended 2026-09-21. `primacy.ts` read v1's A/B assignment file in the home directory
behind `parallel.enabled`, which install never set; a plugin-directory pre-flight flagged it as a read
outside the disclosed files. The hooks no longer ask who delivers, `loadConfig` no longer reads
`parallel` (an old key, in any shape, is ignored rather than taking the config to observer), and the
resolver moved to `tools/parallel/primacy.ts` for the instrument that still reads old run directories.
The `adapter.primacy.*` event names stay in core and the dashboard so a store's old rows still read.
Earlier entries above that mention primacy describe the code as it was then.

## 2026-10-15 — the directory flavor stands down by a marker

The directory flavor reads none of Claude Code's files (2026-10-14), so beside a live npm install it stood
nothing down: the claim kept one wake per event, but every memory tool was offered twice, which the owner,
running both, found confusing. The npm install now leaves `npm-live.json` beside the configuration
(`adapters/npm-live.ts`); the directory flavor's gates read it and nothing else. What the build settled:

- **A reading, not a heartbeat.** The first sketch had the npm hook and the npm server each stamp "I ran".
  Two holes: the nightly run's server is a non-plugin server under the plugin too (the run strips
  `CLAUDE_PLUGIN_ROOT`), and an npm install whose `claude mcp add` never happened would have stood the
  plugin's server down with no server left at all. So the marker records what the npm side READS of the
  user-level wiring — the live hook's command and file, the live `-s user` server — written by `connect`, by
  the npm server at its start, and by the npm hook at each session start (other events: once a day, or when
  missing or another build's). Any npm-side writer is then truthful, the nightly server included; a race
  between two only leaves one of two true readings. One file per Claude Code directory (`CLAUDE_CONFIG_DIR`
  hashed into the name), so two configurations sharing a memory never rewrite each other's (review).
- **User level only.** A hook in one project's settings must not stand the plugin down in every other.
- **Program-exists, and a week (hooks: two days).** Liveness is re-checked by stat. An age bound is kept as
  well, for npm wiring removed by hand while the package stays: nobody refreshes the marker then, and without
  the bound the plugin would stay down, memoryless, with its once-only line long said. The hooks half's bound
  is shorter because a plugin hook not standing down costs nothing (the claim) and an npm hook beside it
  would have refreshed the file at its session start. The bounds' cost is one session of doubled tools after
  a week away.
- **Not in a paused folder.** The write sits after the folder checks in `runHook`, so an off or paused folder
  still writes nothing under the install (`a paused folder with two wirings` holds it).
- **The line.** "Nothing needs to change" became "keeping one install is simpler", with both ways out
  (`plugin.ts#keepOne`), the plugin's id read off its install path, phrased for the person and asking nothing
  of the model. The folder-origin wording is unchanged.

## 2026-10-21 — no owner in the configuration

- Mike, 2026-10-21 12:18: "for 1, i agree, lets remove it." `install` no longer writes `owner: true`; a configuration that carries it (every
  earlier install) reads it, ignores it, and names it under doctor's "Old settings" for
  one release. Doctor's Mode line says "remembering" or the observer line, nothing
  about an owner. The night run's MCP configuration no longer sets
  `COUNTERPARTS_OWNER=0`.

## 2026-10-21 — night children keep no Claude Code transcript

- `planNightChild` passes `--no-session-persistence` to every child (dream, reflection,
  catch-up, and the plain retry). Without it Claude Code saved each child's transcript under
  `~/.claude/projects/<the store's folder slug>/` — the memories it read and the
  conversation it wrote up — outside the 3-day/14-day span retention, reached only by the
  host's own `cleanupPeriodDays` (30 by default).
- Nothing read those transcripts: the host cut comes from the child's `stream-json`
  (`readNightSpills`, since 10-12); `--session-id` only keeps the children apart; the
  child's hooks are QUIET (`nightRun`: `captureBoundary` takes no turns, no ask, no recall
  — `toHookInput` still tries `transcript_path`, finds nothing, and marks the turns
  unread, which only stands the echo skip and the pacer's rebase down, both moot for the
  night); the model a night's rows record comes from the launching session's record, not
  the child's.
- Checked on the installed `claude` 2.1.306: `-p --no-session-persistence --session-id
  <uuid> --output-format stream-json --verbose` runs, echoes the session id and leaves no
  folder under `~/.claude/projects` for its directory.
- `tools/harness/week.ts` drops the flag for its scripted person's turns, which
  `--resume` the session and whose hooks read its transcript.

## 2026-10-22 — the night's row names each child's session; the turn's delivery is public (lane L)

- **Each child's `--session-id` is on the row** (`NightChildRun.hostSession`, set by
  `runNightChild` and carried by `NightAnswer.hostSession`), and on the `dream.night` event
  as `childSessions` (`dream:<id>,reflection:<id>`). No store change: the row is JSON in
  meta and in the event's payload. Recorded only when the child that ran is the one named:
  a plain retry (a host that refused the flag) ran under an id its host chose, and a child
  that never started has none. `children`, the words the log and the dashboard show, is
  unchanged.
- **The harness matches by name first**: `tools/harness/night.ts#nightRowFor` finds the
  row naming a transcript's `sessionId` and takes the night's reflection by id; a row from
  before (or a transcript from elsewhere) falls back to the time window, and the record
  says which (`matchedBy`).
- **`deliverTurn` and its envelope moved to `envelope.ts`**, unchanged, so `index.ts`
  exports them without loading the hook's entry script (INTERFACE-GAPS §19).
- Fixed on the way: `core/dream#childRunOf` read back only `dream` and `reflection`
  children, so a `tags` child (10-21) was dropped from a row read back from meta (the
  run's own return and the event's `children` words kept it). It now keeps `tags`, with
  its `hostSession`.

## 2026-10-23 — the slim night child (lane N1, step 1)

- **Every child is slim**: `--tools ""` and `--system-prompt NIGHT_SYSTEM_PROMPT`, on the
  dream, the reflection, the tagging child, the catch-up child and the plain retry
  (`planNightChild`, the one place they are all planned). Owner, 10-23: "worth testing and
  replacing system prompt, and removing unused tools as long as we're sure we don't need
  them." Across every night transcript (Sept–10-21) the only built-in tool a child called
  was `ToolSearch`, to load our deferred tools.
- **Checked first, on 2.1.309, against a temp store** (one trivial `claude -p` each way,
  `--setting-sources project` in a temp directory so no user setting or hook loaded):
  master's child offered nine built-ins (`ToolSearch`, `CronDelete`, `CronList`,
  `ScheduleWakeup`, `PushNotification`, `ListAgents`, `ExitWorktree`, `DesignSync`,
  `ReportFindings` — none in `NIGHT_DENIED_TOOLS`) and our ten tools deferred; it called
  `ToolSearch` to load `recall`, then `recall`. Its first call was 6,903 tokens, 9,253 after
  the load. The slim child's `init` listed our ten tools and nothing else, and it called
  `recall` on its first turn. Claude Code's docs say the same: with `ToolSearch` denied or
  left out of `--tools`, MCP tools load up front.
- **Up front means all of them**: the slim child offered all ten began at 29,842 tokens —
  the ten definitions are ~84k characters (`remember` and `session_end` ~18k each). So a
  child is now denied every tool of ours it is not granted (`NIGHT_SERVED_TOOLS`, pinned to
  the server's `TOOL_NAMES` by a test rather than imported, so the hook does not load the
  tool registry), and a denied tool is not offered. Per act, what is offered up front:
  dream ~24k characters (dream, self_page, recall), reflection ~37k (+ reflect), tags ~10k
  (dream), catch-up ~18k (session_end). The fat child paid for the same definitions once
  `ToolSearch` loaded them, plus ~6.5k of host prompt and built-ins and a turn per load.
- **The system prompt** says only where the child is and what holds whatever the act; the
  act itself comes on stdin as before. Fixed words, so argv is fine. Nothing the host does
  with an oversized result depends on the prompt: the cut is reported in the `stream-json`
  output either way (`readNightSpills`), and the file a cut points to was never readable
  (`Read` denied).
- **The plain retry keeps both flags.** `--system-prompt` is in print mode since 1.0 and
  `--tools` since before 2.1.0; no night has run on a host older than 2.1.284. A host that
  refused them would end the night as `--no-session-persistence` would (a quick exit on the
  row). Dropping them on the retry instead is one line, if a host ever does.
- **`NIGHT_DENIED_TOOLS` stays, as the second fence**, with the eight unlisted built-ins
  above added for a host that ignored `--tools`.
- Not measured: the real night's base (user settings, plugins and the user's CLAUDE.md load
  in a night child; the check above left them out), and whether `--system-prompt` changes
  what of the user's CLAUDE.md reaches the child. A model night after release, or the
  coordinator's `childUsage` per child, says.

## 2026-10-27 — a failed night child says why (R4)

Night run nrn_8f332b7d176d (10-27, 2.1.311) ended "claude exited with an error (exit 1)":
the catch-up did one batch in 55 s and exited 1; writer, dream and tags each exited 1 in
~3 s with 0 tokens. Nothing of what the host said was kept, so the cause was unrecoverable.
It was a lost sign-in: the owner switched Claude Code accounts mid-run.

- **Measured on 2.1.311 with no sign-in** (an empty `CLAUDE_CONFIG_DIR`, so no hooks and no
  login): `claude -p` exits 1 and writes `Not logged in · Please run /login` to STDOUT — under
  `stream-json` an `init` line, a synthetic assistant message, and a `result` line with
  `is_error: true`, `subtype: "success"`, `terminal_reason: "api_error"`,
  `api_error_status: null` and all-zero usage (so the row reads 0 tokens rather than none).
  STDERR is empty. An unknown flag goes to STDERR (`error: unknown option '--x'`), STDOUT
  empty. So `subtype` is not the test of an error; `is_error` is.
- **The catch-up child reads only its STDERR**: its output is text, not kept (it is prose),
  and the brief adds no flag. A sign-in lost during a write-up therefore leaves the write-up
  row's `detail` empty; the night's own row gets the line from the dream's child, which keeps
  its `stream-json`. If a write-up's reason is ever needed alone, keeping its text STDOUT's
  last line on a non-zero exit is the smallest step (open).
- **Quick by the child's own time.** The run's quick-exit test counted from the run's start,
  catch-up included: a 55-second catch-up made three 3-second exits read `exit`, not
  `quick-exit` (the reflection, judged on the dream child's own time, was skipped as quick).
  It now uses the failing child's own `ms`.
- **STDERR is piped for every child**, so the exit-then-grace end (once only for children
  whose STDOUT was kept) now holds for all: a helper holding the pipe cannot hold the run.
- **Review of #656 narrowed both readings.** A result's text is read only when it is the
  host's API error. `max_turns` and `error_during_execution` results can carry the model's
  words (memory text), so for those only the subtype and status are kept. `signed-out` is
  read only from the host's own words: no bare "401" ("retry after 401 seconds") and no
  bare "OAuth" ("the OAuth flow"). It is also gated on nothing having begun, because
  `fellBack` asks on any `could-not-start`, and a dream that began is resumed instead. The
  scrub gained JSON, quoted and space-separated labels, Basic auth, whole cookies, `pw=`
  and the digitless prefixed keys (`ghp_`, `xox?-`, `AKIA`). STDERR prefers its last
  error-shaped line. OSC sequences are stripped, and home paths become `~`.

## 2026-10-27 — the wake says so when search by meaning can't run (W1)

A plugin install ran for days with no meaning weights (`NO_WEIGHTS`): the plugin's dependency
step had not run, nothing self-heals (Bun auto-install is off on purpose), and only doctor's
amber line said so. Now `doctor-meaning.ts#wakeMeaningLine` gives the session-start wake one
line for the model to tell its person, under the clock beside the Code tab's line (outside the
wake block, so the sentinel's byte count is untouched). Desktop's `wake` carries the same line
in its notice slot (`mcp/bin/serve.ts#desktopWakeNotice`).

- **Configured on and can't run, nothing else, and only to a person.** Off by choice, an
  observer, a resume's short wake, and any start `watchedAtStart` refuses (the headless night,
  `claude -p`/SDK, a compaction) say nothing; Desktop's `wake` with `night: true` neither.
- **`missing`**: this process finds no whole table (both files). The hook's environment is the
  worker's, so this is the look the worker makes, and it fires before any boundary too (a fresh
  plugin install's first wake). A worker row that still says `NO_WEIGHTS`/`MISSING_FILE` while
  the table is whole now reads as restored: silent until the next row.
- **`unloadable`**: the newest row's refusal is any other code; it stands until the next row.
- **`stopped`**: `adapter.runner.failed` with `step: "vectors"` on two separate dates, with no
  backfill row since the earlier one. One failure is not enough (review of #664): the runner
  latches one row per step per date, and its `vectors` step covers the lagged cue as well as
  the backfill, so a single throw is one bad boundary. Said at most once a day
  (`adapter.meaning.stopped.told`, the date; an unattended start does not spend it).
  `missing`/`unloadable` are said every wake until fixed: the person is the fix.
- **A backfill "stuck at 0" was dropped** (review of #664). The static table blames every miss on
  the memory (`vectors.ts`, `isStatic`) and sets it aside on its third (`EMBED_SKIP_AFTER`), so
  `remaining` falls — `test/wake-meaning-off.test.ts` runs three real backfills to show it. What
  can stay flat is the store refusing vectors (`refused:` codes; doctor's held / cache-ahead
  lines) or counter writes lost to a lock: neither is a person's fix, and both are doctor's.
- **One route rule.** `byRoute`, `PLUGIN_UPDATE`, `PLUGIN_TABLE_UPDATE`, `npmTableCommand` and
  `tableOnDisk` moved here from `doctor.ts`; doctor's fix lines and `install`'s hint use them
  too. The npm route reinstalls Counterparts with the runtime it runs on (`npm install -g
  counterparts` under Node, `bun add -g counterparts` under Bun): the table is its own
  dependency, and a separate global `counterparts-model-potion` is not where
  `resolveStaticWeights` looks. The table is "found" only with both files, as the loader needs.
  `stopped` points at doctor (`/counterparts:doctor`, or `counterparts doctor` in a terminal).
- **Not covered**: `held` and `cache-ahead` (the store withdrawing the channel) stay doctor's.

## 2026-10-28 — the daily update check and its lines (U1b)

The design is `~/counterparts-notes/2026-10-27-briefs/U1-design-note.md` rev 2; the code is
`../update-check.ts` (a leaf: the worker, this hook, Desktop's server and the MCP `scope` tool
all use it).
- **The request lives in the worker**, as step 6 after `counterpart.close()`, beside the
  sidebar's file. "Stop" is read from the store before the close. No hook ever makes it.
- **A timer of its own, not `AbortSignal.timeout`.** Under Node that timer is unref'd, so a
  request holding nothing else open let the loop drain before the limit fired (the node smoke
  test caught it). `setTimeout` + `AbortController`, cleared in `finally`.
- **"Stop reminding me" is the whole switch, not a mute** (builder's call on Mike's Q4). The
  /privacy draft says "tell your Claude to stop checking for updates", so it stops the request
  too. It is `scope`'s `updates: "off"`, one store meta key (`adapter.update.check`), so the
  worker, every wake and doctor see it wherever they run; no process rewrites
  `claude-code.json` (a bad write there is observer, memory off).
- **Differs from the note:** a person who said no (config key, telling their Claude, the env
  switch) gets no age line either. The note kept it for the off switch; Mike's Q4 ("stop
  reminding me") wins. Only Claude Code's no-traffic switch, the directory flavor and a check
  failing for 14 days get it.
- **"Not on the meeting day"** is the day the meeting was last offered
  (`lastOffer(store)?.on === today`). Not "while the meeting is pending" (review of #672):
  `offered`/`later` outlive the offer days, so a person who put the meeting off never heard of
  an update, urgent included. A wake that makes the offer (or a re-offer) counts too
  (`offerDue`, re-check of #672): the offer is recorded only after the wake is built, so a fresh
  install's first wake otherwise carried "Enable auto-update" beside the meeting.
- **An urgent day is the urgent line's alone**: a second window that day gets no tell/behind.
- **Review of #672, the rest.** At most one request a day, failures included (a failed day tries
  again the next; doctor's amber counts failed days in a row, from the third). A U1 line is
  composed only where it fits: the wake, the lines above it and itself `UPDATE_ROOM_MARGIN`
  (600 bytes) under the host's ceiling; otherwise it is not claimed and the next wake says it.
  The urgent line's days spent, the release is told once more as an ordinary line. Desktop's
  long-running server says no update line while the package on disk differs from what it
  loaded. The worker reads "stop" fail-closed. The age line is said once per copy, softly.
- **`counterparts start-fresh` does not carry the "stop"** (`adapter.update.check` is store meta,
  and start-fresh carries no store meta across). After start-fresh,
  a person who had said stop says it again, or sets `"updateCheck": false`.
- **Once-ness** is one meta key (`adapter.update.told`) claimed with `updateMeta`, as the
  older-windows line is; the worker's try latches are files under `updates/` beside the
  configuration (it has no store open by then).
- **Unverified:** Update marketplace vs Update now (no throwaway-home run yet); whether
  `known_marketplaces.json` carries `autoUpdate` at the default; which marketplace the
  directory listing lands in (`claude-community` and `@synced` are both handled off the copy's
  own path).

## 2026-10-30 — what a worker did after `runner.done` (W1)

The process log said 75% of a per-turn worker's wall time came after its last row (10-29: 209
workers, median 1.5 s of work, then 4.8 s with no row). `runner.coverage`, `runner.snapshot` and
`runner.sidebar` are emitted and never reach the file because `LOGGED` leaves them out, so nothing
said where it went. Measured through the Stop hook on a copy of the 10-30 corpus, plus a same-shape
scrubbed copy of the live `spans/` and `sessions/` (the corpus carries neither, and the sweep gate
and the coverage ledger read them), six turns, first discarded, `nice -n 15`:

| Step | Before, ms wall (CPU) | After, ms wall (CPU) |
|---|---|---|
| boot, embedder, open, lag, backfill | 139 | 140 |
| cycle (before `runner.done`) | 785 (840) | 270 (317) |
| wake, not re-rendered (73% of turns) | 0 | 0 |
| coverage | 58 (78) | 55 (74) |
| retention, carries, snapshot, close | 15 | 15 |
| sidebar | 2,455 (2,515) | 536 (587) |
| `process.end` | 3,385 | 957 |
| after `runner.done` | 2,530 | 606 |
| the whole process, as the OS saw it | 3.5 s, 550 MB | 1.0 s, 418 MB |
| with the wake re-rendered (27% of turns): wake step, whole `process.end` | 1,465, 4,885 | 999, 1,995 |

Exit is at most about 60 ms; bun's boot about 65 ms. The real log's worker figures start at
`openLog`, so they leave both out.

**Where the sidebar's time went.** `buildSidebarStatus` called `memoryDetail` for each of its 60
memories and kept five fields. Each card also read up to `LOG_CEILING` `recall.credit` rows
(`useDaysOf`) and walked every archived row (`timelineOf`): 31 ms a card, 1.85 s a turn.
`memoryWords` reads the head, the words, the kind and the day and nothing else. On the same copy
the `memories` and `panels` of the file come out identical before and after. The guarantee is
unchanged: the file is still written after every boundary.

**Where the cycle's time went** (before the done row, found by the same profile, and it was the
next-largest thing left). `workReserveBytes` asks for each folder's work lines, and each asked
`settledOver`, a store-wide walk of every settled pair: 35 folders × 766 pairs, 540 ms. It now asks
once and passes the answer down. The set can't change during that loop.

**Left, on purpose:**
- The rest of the sidebar's 536 ms: the first `census` (240; every later one reads warm, so
  dropping this one only moves it to the first panel that needs it), `mechanismsView` (170), panels
  (100). All view functions shared with the dashboard, doing what the panels need.
- The reserve is still computed at every boundary although the briefing phase uses it once a lived
  day. About 200 ms now; making it lazy reaches into `sleep/cycle.ts`, not worth it for that.
- The wake re-render, about 1 s on 27% of turns: `pageCovers` (390) and `scanActive` (200) inside a
  real render. This is the largest cost left on those turns, and the highest resident peak (540 to
  720 MB).
- Resident size. 400 MB, of which the JS heap is 46 and the embedding table 30: the rest is native
  and a full GC doesn't return it. `--smol` changes nothing. Not chased further here.

**Overlap: no guard.** 10-29: 20 of 209 workers started during another, 7 of those in the same
session; two or more at once for 120 s of the day, at most three. The steps that must not run twice
already say so (the cycle's lease, the snapshot's day claim, retention's latch). A later worker
that left its work to an earlier one would lose what is its alone: its session's lagged cue, which
expires after one turn, and a sidebar file that includes the earlier worker's own rows. At a third
of the duration, the same starts give about 26 s of overlap. 10-29's numbers don't ask for one.
10-30's might, and it was a partial day when this was written (to about 15:00 UTC): 108 workers,
two or more at once for 809 s, at most four, 655 s of it in one stretch, 12:50 to 13:10 UTC. The
week's read in `docs/CHECK-AFTER.md` decides.

**The watchdog doesn't bound this.** That same stretch had 10 workers over 100 s and two past the
5-minute `COUNTERPARTS_WATCHDOG_MS`: `process.end` at 380 s (`runner.done` at 8.5 s) and 367 s
(`runner.done` at 37 s). The watchdog only aborts a signal, its timer can't fire during a synchronous
step, and the sidebar's write is synchronous. Nothing recorded which step those runs were in. The
sidebar is the likely one for the time after done, on its share of every other run, but it isn't the
whole story: in the same stretch four workers reached `runner.done` only after 80 to 110 s, so the
cycle went long as well. That looks like the machine, not one step. Left as is: the sidebar's step
is now a fifth of the size, and a thrashing machine is a thing this file can't fix. If the rows show
long gaps again, `runner.steps` will say which step.

## 2026-10-30 — the catch-up and a folder that is off (NC1)

**What was found.** On the live store, three memories were written three days after their folder had
been set `off`, each a write-up of that folder's earlier sessions, with an `adapter.night.writeup` row
two minutes later. Confirmed on a throwaway store through `runNight` and the real door: a session
captured in an on folder, the folder then set `off`, `observer` or `paused`, a subfolder of it too, and
the night planned, granted and wrote all of them. `night-catch-up.ts` read no folder setting at all. G19's
"no output, no write" was true of a session in the folder and had never been asked of a later process
reading what the folder's sessions left behind.

**The pointer was nearly safe already.** It asks only for the asking session's own directory, and an off
folder's hook returns before an adapter exists, so a pointer never ran there. Two gaps: a session with
words in two folders could be named from the on one, and a full debt in an off folder stood in the
store-wide `fullFirst` test, holding small debts in on folders back for up to 14 days of use.

**The filter is `pointable`'s, not the plan's.** `catchUpOwing`, `owedBefore`, `owedParts`, the row's `left`,
doctor's reading and `coverage` all read it, and filtering in `planCatchUp` alone would have left the
session counted as owed on every other surface, for ever. `folders` is an optional argument so a caller
with no configuration (a store named with `--dir`) keeps what it had.

**A folder resumed the same day** waits for the next day's `owedBefore`, if `NOTHING_OWED_BEFORE_KEY` was
already set that day, unless a night was due anyway. Loose on purpose.

**A setting that won't read went round in a circle (review of #689).** Take-nothing is the direction, and the
text is on a clock, so silence there loses memories. As first built, doctor said overdue and "run counterparts
catch-up", the command said "every ended session is written up", and `coverage` filed an on folder's session under
"folder off". Now all three, and the session-start line, name the file. Not touched: the dream's and the
reflection's bundles read every folder's memories and chapters (`Dreams#begin` has no `folderOn`), so a dream can
still merge an off folder's memories into a new row filed where the night ran. Older than this, and a change in `core/`.

**Beside it: `verify --rebuild --keep-vectors` read every archived row as a mismatch.** Its arm of
`verifyRebuild` left `skippedArchived` out of what it counted; the plain arm has counted it since I13. On
a copy of the live store the difference was exactly the archived rows (621; superseded rows are all archived
too). A miscount in the check, and no row was unaccounted for.

## 2026-11-01 — the night's two holes (NT1)

**What the clocks do, and how we know.** Nothing in JavaScript exposes a clock that stops for sleep everywhere, and
the two platforms go opposite ways. So `awake.ts` depends on neither: it looks for a late tick on the wall clock.

- macOS, RUN on this laptop, 2026-11-01: `CLOCK_MONOTONIC` was 197,008 s and `CLOCK_UPTIME_RAW` 151,537 s, so the
  first runs through sleep and the second doesn't. Node 20.19, 22.23 and 24.22's `process.hrtime` read about 197,014 to
  197,057 s, on the sleep-counting side (they follow `CLOCK_MONOTONIC_RAW`). READ: libuv's `darwin.c` takes `uv__hrtime`
  from `mach_continuous_time`, and the event loop's time, which `setTimeout` runs on, comes from `uv__hrtime`.
- bun on macOS: its `process.hrtime` starts at 0 for each process, so running it says nothing about sleep. The evidence is
  the live log of 11-01 (the MCP server runs under bun here): started 16:02:33Z, `adapter.night.writeup` `state: timed-out`
  at 16:17:02Z, `ms: 868484`, on a 600,000 ms timer. So its timer counted the sleep and fired on wake. Bun's source wasn't read.
- Linux, READ ONLY (no Linux machine, no Docker): libuv's `linux.c` uses `CLOCK_MONOTONIC` (or `_COARSE`), which
  `clock_gettime(2)` says doesn't count suspended time, and `CLOCK_BOOTTIME` only for `uv_uptime`. So under Node on Linux a
  plain `setTimeout` already waits out a suspend. Bun on Linux was neither run across a suspend nor read. The fix doesn't
  care: a tick a suspend delays shows the same gap on the wall clock whichever way the timer behaves.
- RUN, SIGSTOP, bun 1.3.10 and Node 22.23, macOS: an 800 ms plain timer in a process stopped from 150 to 2,150 ms fires at
  2,154 ms under both. The clocks ran on through the stop, as they do through a Mac's sleep. CI runs the awake-time version
  of that under bun and Node on Linux and macOS (`night-holes.test.ts`, `node-smoke.ts`). A stop isn't a sleep: the child
  keeps running through it, and on Linux the clocks wouldn't run on through a suspend. It proves the gap is told from the
  watchdog in a real process. Real sleep gets read live (`docs/CHECK-AFTER.md`).

**The tick looks at the wall clock, not the runtime's monotonic clock,** because a monotonic clock that stops for a suspend
would show no gap at all. A stepped wall clock costs one misread: forward reads as sleep (the watchdog is that much longer),
back reads as no time (a tick shorter).

**Separate meters.** The child's watchdog, the catch-up's hour and the run's row each keep their own, each a timer a second
in a process that's otherwise waiting. Sharing one would thread it through the seat, and a seat that isn't Claude Code's
would lose the row and the hour.

**A small window on wake.** The renewals and the row wait for the first tick after waking: right away on a Mac, up to a
second on Linux. A person's prompt or the child's own tool call inside that second can still read a claim or a row as
expired, as it would have before.

**A run asleep past midnight (review of #712).** `Dreams#status` held a second run off only for a row of the same date. That
looked older than NT1, but on a Mac the plain timer used to kill such a run on wake, ahead of the morning's first prompt. Now it
wakes and goes on, and after hours of quiet its dream reads as abandoned, so the prompt would start a second run that resumes
the same dream. The gate now holds for any date up to today (`night.date <= at`), until the run ends or is lost. Nothing ends up
waiting long: only a living process adds to `sleptMs`, and its watchdogs count time awake.

**What the host's `ATTENDED` means (review of #712, READ from the 2.1.316 binary, not run).** `XU()`: false for a session of kind
`bg`, `daemon` or `daemon-worker` and for a teammate, even with a terminal; true with a terminal; otherwise true only for a
non-child process whose entrypoint is on the host's own list (`claude-vscode`, `claude-desktop`, `claude-desktop-3p`,
`local-agent`, `remote`, `remote_desktop`, `remote_mobile`, `remote_projects`, `remote_cowork`, `ssh-remote`, Slack, Teams,
`claude-coworker`, and so on). Hooks always get it, so the entrypoint fallback in `isInteractive` doesn't run on a current host.
A person's `claude --bg` is `cli` with `ATTENDED=0`, and a new host with no terminal is `ATTENDED=0` under a name nobody knows.
So the night reads the list (`passesOnNight`), and only the told lines read `ATTENDED`. Not measured in a real `--bg` session.

**A headless-only store.** A night waits for a session a person starts, so a store only `claude -p` or the Agent SDK uses gets
none under `auto`, as it already got none under `ask`. An app a person really talks to through the Agent SDK reads as
headless too, unless the host says `ATTENDED=1`. Doctor's `night-headless` line says so after two days without a night; nothing
more was built.

## 2026-11-09 — Windows: how Claude Code runs our hooks and server there (Windows W1)

Step 0 of the Windows port, from Claude Code's own docs (code.claude.com/docs/en/hooks, /settings, /mcp-quickstart,
/setup, /env-vars, /troubleshoot-install, read 2026-11-09). This is what decides what `connect` writes on win32.

- **Hooks (shell form, `command` with no `args`)**: "passed to a shell: `sh -c` on macOS and Linux, Git Bash on
  Windows, or PowerShell when Git Bash isn't installed." Git Bash is found at `C:\Program Files\Git` (or `(x86)`), then
  `git` on PATH, or named by `CLAUDE_CODE_GIT_BASH_PATH`. A hook may pin `"shell": "bash" | "powershell"`. Exec form
  (`command` + `args`) spawns with no shell and needs a real `.exe` (npm's `.cmd` shims can't be spawned that way).
  Git for Windows is OPTIONAL for Claude Code now; without it the Bash tool is PowerShell and so is every hook.
- **MCP stdio servers**: started from `command` + `args` in `~/.claude.json`; the docs don't say whether through a shell
  (they no longer carry the old `cmd /c npx` advice). A real executable with arguments works either way.
- **Where the files are**: `~/.claude` is `%USERPROFILE%\.claude`, `~/.claude.json` is `%USERPROFILE%\.claude.json`;
  `CLAUDE_CONFIG_DIR` moves both, as on macOS.
- **`npm install -g`** puts three launchers per bin in `%APPDATA%\npm`: `x.cmd`, `x.ps1` and an extensionless sh script
  for Git Bash. npm writes them from the bin's FIRST LINE (`cmd-shim`), which for ours is `#!/bin/sh`, so the `.cmd` and
  `.ps1` ran `/bin/sh`, which cmd and PowerShell can't find (`src/adapters/windows-shims.mjs` now rewrites them to
  `node`; see `cli/NOTES.md`). The sh script works in Git Bash.

So the hook line has to run in BOTH Git Bash and PowerShell, and must not depend on our npm shims. What `connect` writes
on win32 (`runtime.ts#hostInvocation`): `node --import "file:///C:/…/node-hooks.mjs" "C:/…/claude-code/bin/hook.ts"`.

- `node` BY NAME, when `node` on PATH resolves (links followed) to the very node running `connect`. The default Node
  is in `C:\Program Files\nodejs`, which needs quotes, and PowerShell needs `&` before a quoted first word, which bash
  refuses. Scar §2.18 (the host's PATH isn't the login shell's) is a macOS hazard; on Windows the host inherits the
  account's PATH. When `node` is another file (Volta's or nvm-windows' shim, another Node; W1 review), the path is
  written for the shell present (`runtime.ts#windowsHookWord`): unquoted when it has no space (both shells run it),
  quoted with Git Bash present, `& "…"` without it (`shellTokens` reads the `&` away). The last two run in that one
  shell only, so `connect` warns and doctor's Runtime line is amber: installing or removing Git for Windows later
  stops every hook until `connect` runs again.
- `--import` as a `file:` URL: Node reads `C:\…\node-hooks.mjs` as a URL whose scheme is `c:`.
- `/` in every path: no backslash for either shell to read as an escape, and Windows takes them.
- The MCP registration is the same words as `command` + `args`: `node`, `--import`, the URL, `C:/…/serve.ts`.
- POSIX lines are byte-for-byte what they were (`test/windows-port.test.ts` holds both).

Also on Windows: a detached child gets its own console window unless `windowsHide` (the worker, the night, its `claude
-p`, the dashboard's opener, the plugin's first run); there are no process groups, so the night's watchdog ends its
child with `taskkill /T /F`; and the night's `claude` may be npm's `claude.cmd`, which `runtime.ts#windowsLaunch` reads
for its target (an `.exe`, or a `.js` given to `node`) rather than running it through cmd with the night's JSON and
prompt as arguments. Proven in CI by `.github/workflows/windows.yml` (`tools/door/npm-door.mjs`), which installs Claude
Code from npm so `claude` is the `.cmd`; a full night needs a Claude login a runner doesn't have, so the door checks the
night starts and reaches `claude -p`.

## 2026-11-16 — the worker on a host's store clock

`runner.ts#storeClockOf` reads `COUNTERPARTS_STORE_CLOCK_OFFSET_MS` (`spawn.ts#STORE_CLOCK_OFFSET_ENV`) and opens the
run's counterpart on the system clock plus that offset. Only hosted sets it, under `storeClock` (a simulated month):
without it, a page revised the day before read "more than 14 days" old in every bundle the worker published.
`planSpawn` drops an inherited one, so the hooks' workers never see a value a shell exported.

## 2026-11-09 — a second hooked host borrows this entry's readers (CX2)

- `codex/bin/hook.ts` imports `hookConfigChoice`, `hostConfig`, `eventDirectory`, `sessionScope` and
  `hookScopeVerdict` from `bin/hook.ts`, and `openEmbedder`: an entry point borrowing, as `mcp/bin/serve.ts` does.
  `sessionScope`'s `opensASession` keys on `SessionStart`, which is Codex's spelling too. Nothing here changed; the
  Codex hook's command (`adapters/codex/bin/hook.ts`) does not match `HOOK_COMMAND_MARK`, so neither host's
  `connect` reads the other's line as its own.

## 2026-11-26 — noticing v1: a counts-only nudge toward `remember` after reading or sending

What the build learned (`noticing.ts`; design: the noticing note's v2, part A, plus the coordinator's addition the
same day: count what a session SENT as well as what it read).

- **The side list.** `parseTranscript` now keeps every tool call the assistant made (`toolCalls`: id, name, one input
  field: Bash's command, Read's path, Agent's subagent type), beside `expansions`, because tool blocks never enter the
  turn list. A sidechain's calls and a host-synthesised line's are left out. It rides `HookInput.toolCalls`, not
  `SessionInput`: codex and core never see it.
- **The watermark is a tool_use id**, kept in one meta row per session (`adapter.noticing.<session>`) with the last
  nudge's time, a `pending` flag and the four counters. The turn cursor could not serve (`claim()` moves it before the
  ask). A stored id the file no longer holds moves to the end quietly. The row is written only when a Stop scanned
  calls; a session's first row deletes rows untouched for `NOTICING_ROW_DAYS` (30).
- **Counting.** `would` counts every scanned Stop with unwritten perception, the re-fire included (it scans and never
  speaks); `nudged` counts lines sent. No cap was built: the design's "before any cap" had no cap to name, and the
  calibration below gave no reason for one. `taken` is a `remember` among the calls the next Stop scans after a nudge,
  which is the re-fire when the host sends one. `quiet` is perception a `remember` already followed. `session_end`
  does not count as the answer (it answers the full ask); `remember`'s old name `note` does, on a counterparts server.
- **Beyond the design's list, deliberately:** `Read` of a `.pdf`/`.epub` is a document (the same act as `pdftotext`),
  and the host's `web-fetch` subagent is a page (it stands in for `WebFetch` where that tool is absent). Sends: MCP
  `…send_message` (case-sensitive, so the host's own `SendMessage` agent tool is not a letter) and the owner's
  `noticing.bashOutgoing` patterns (counted as posts). `noticing.bashPatterns` reads count as pages.
- **Two openers now.** `NOTICE_OPENER` ("Counterparts, since you last wrote:") joins `STOP_ASK_OPENER` in `OWN_ASK`, so
  the line is `ritual` wherever the host writes it back. Alone, its person's line is `NOTICE_HUMAN_LINE`; beside the
  full ask it is appended to the ask's block and the ask's person's line stands.
- **Mechanisms** prints one line under the settled-things line, summing rows changed in the console's seven days
  (`noticingTotals`); `--json` carries the totals as `noticing`.

**Calibration** (`tools/noticing-replay.ts`, 2026-11-26; counts only, read-only over the host's project files; a
Stop is each `stop_hook_summary` line the host wrote; active hours cap each gap at 10 minutes; every session counted,
attended or not, so this is an upper bound):

| Session | Stops | would | quiet | unwritten at the nudges |
|---|---|---|---|---|
| c830b02c (a book read through `pdftotext`) | 7 | 2 | 0 | 5 documents |
| 11fe0128 (letters read through a phone's MCP tools) | 6 | 1 | 2 | 2 letters |
| c4d85e36 (a social feed), no patterns | 20 | 1 | 2 | 1 letter |
| c4d85e36, with the post script's read and post/reply subcommands as `bashPatterns`/`bashOutgoing` | 20 | 2 | 2 | 4 posts, 1 page, 1 letter |

Coding sessions over the last 7 days, three folders (this repo, the site, one other app): 13 sessions, 48.1 active
hours, 5 `would`, **0.10 per active hour** (0.06, 0.40 and 0.11 by folder), all pages and documents. Under the ~1/hour
bar, so it ships on (`TUNABLES.NOTICING_ON`). For scale: those folders' agent worktrees, 44 sessions, 83.3 hours,
0.23/hour; two personal folders, 0.20 and 1.31/hour, which is where it is meant to fire.

Two effects the replay does not measure. A session with no row yet (one running across the upgrade, a resume or a
fork under a new id) scans its whole file at its first Stop and may nudge once for an old reading. And a nudge beside
the full ask is answered with `session_end`, which `taken` does not count, so `taken` reads low on those Stops. A
nudge answered in words alone (the continuation calls nothing) clears `pending` at the re-fire, so a later turn's
`remember` is not read as taking it.

Named gaps, for later and only when earned by a real miss: a killed session (no Stop), auto-compact mid-read, a
subagent's reads (sidechains), pages read as images, long autonomous runs. The social feed's reads were plain
`python3` in the miss itself; only a configured pattern catches those.

## 2026-11-28 — the host's `api-request-blob` lines are not turns

**What they are.** Seen from Claude Code 2.1.308 (first on the measuring machine 2026-10-27; absent from files last
written by 2.1.299 or earlier, and no file covers 2.1.300–2.1.307; every version since
writes them) a transcript holds, beside the ordinary entries, `{type:"api-request-blob", sessionId, hash,
message:{role, content}}` — no uuid, timestamp, `isMeta` or `origin`. A run of them sits just before an
`api-request` line whose `tail` lists their hashes (with `keep`, a count, and the request's `params`); an
`api-request-shape` line holds the system prompt and tools by `shapeHash`. Read from the shape, not the host's
source: each blob is one NEW message of a request (the earlier ones carried by `keep`), stored once — a copy of what
the model was sent, after the host rendered attachments into text.

**What they hold, measured** (read-only, counts only, every top-level session file on one machine: 1,199 files,
1,183 with blobs, 32,452 blobs, median 7 a file, max 553). Roles: assistant 11,742, system 10,788, user 9,922.
Every assistant blob duplicates ordinary entries (text, thinking, tool_use by id); user blobs repeat every
tool_result and 2,937 text blocks, and add 7,356 text blocks found nowhere else — the host's renderings. Nothing a
person or the model said was found only in a blob. Only `user`, `assistant` and `api-request-blob` lines carry a
role; the other 27 types (`attachment`, `api-request`, `last-prompt`, `atis-latch`, `mode`, `session-owner`, …)
carry none.

**What the reader did with them.** It read every line with a role, so through master's parser the corpus gave 39,672
turns against 27,133 for the same files without the blobs (+46%). Of the extra turns that enter capture, 4,393 repeat
a real turn's text and 7,132 are host text: system-reminder blocks 4,624, `Tool loaded.` 1,327 (as conversation),
local-command and image stand-ins. They entered spans (so "Last said", promise detection in `owes.ts`, coverage and the night's write-ups; ambient
recall's cues come from the hook's prompt, not this list), paced the ask
(`substanceOf`), doubled assistant text for recall credit, and doubled tool calls (66,559 vs 46,039) and recall
expansions (785 vs 616), so noticing re-scanned calls it had seen.

**The fix, and why it holds places.** `isTurnEntry`: `user`, `assistant` and untyped lines are turns; any other line
with a role is HELD. The capture cursor is an integer index into the turn list (`spans.ts#capture` slices at it),
and blobs interleave with real turns in every file that has them, so dropping their turns would shrink the list under
every cursor written by the old reading and skip the next turns. A held line runs the unchanged path up to the push
and leaves one empty `plumbing` turn for each turn it used to give: same length, same index for every real turn,
nothing said. Over the whole corpus, master's parser against this one: equal length in 1,199 of 1,199 files, every
index either a place or the identical turn, and the real turns, tool calls, recall expansions and model equal to
the blob-stripped parse in every file. `test/api-request-blob.test.ts` captures half a transcript under the old
reading and the rest under the new, through the Stop hook.

**Pacing.** The copies counted as typed turns and bytes (`substanceOf`): over the corpus 7,212 typed turns read
against 4,225 real ones, and 17.2 MB of text against 14.6 MB, so the ask came early; it now paces on what was said.
A session live across the upgrade reads less substance than its stored watermark; `rebasedWatermark` does not apply
(bytes fell too), so its re-ask waits until real substance passes the old mark — per file a median 1 turn and 334
bytes, at the 90th percentile 6 turns and 5 KB. Once, and small; left alone.

**What is held is counted (2026-11-28, review of #874).** The read counts held lines by their `type`
(`TranscriptRead.held`), and the boundary row carries them beside `excluded` as `held`, `type=n` pairs sorted
(`lifecycle.ts#heldField`; a payload field, no store change). `api-request-blob` is the one type known safe to hold
(`KNOWN_HELD_TYPES`); any other logs `adapter.transcript.held-unknown` with its type and line count at each capture,
and doctor's "Transcript lines" goes amber when a boundary row of the last week names one. Types and counts only: a
host that began filing the person's prompts under a new type would otherwise capture nothing and say so nowhere.

**Costs, held lightly.** A capture's `excluded` count (on the boundary row, beside `held`) includes the places. Span `from/to` stay in the old index
space. The places stay until a cursor migration retires them, which is a store change. Spans already captured from
blobs are left as they are.

## 2026-12-06 — P8 lane S: Claude Code's transcripts, read for search

- The folder test is two steps: the directory name (Claude Code's slug, every character but a
  letter or digit made `-`) must be a captured folder's slug, before anything in it is opened; then
  the file's own `cwd` passes the fence on its canonical path. The legend is matched in both its
  spellings (`/tmp/x` and `/private/tmp/x`), since a host names a folder by the path it saw.
- seq is the line number in the file, so a resumed read keeps every number; the cursor is a byte
  offset, a line number and the inode, and a file that shrank or was replaced starts over.
- A tool result line over 256 KB is known for what it is without parsing it.
- (b) is cold until the notice: a store whose person never typed a prompt in Claude Code (a
  `claude -p` only machine) never reads the files.

## 2026-12-07 — a pause holds in capture (PC1)

**The bug.** Turns typed in a paused folder, or after `cd` into an off subfolder, were
captured at the first on boundary after: the paused hook returned before the adapter and
moved no cursor, and `sealJoinedLate` only seals a session with no record and a cursor at
0. True since the pause itself (2677c6e9, 09-10) and the seal (85e5e832, 09-15), so in
every published release from 0.1.0. Hosted is not affected: it captures no transcript.

**The rule (ROADMAP 12-07).** A stretch is kept only if an on-marker vouches for its
typed prompt (CONTRACT G22a). Decisions, each held lightly:

- **The key is a hash of the words, bounded by position.** Not the entry's timestamp: a
  queued prompt's user entry is stamped when it starts its turn, not when it was typed
  (12-07 census), and when the host stamps an entry against when the prompt hook runs was
  never measured. Not the turn index alone: the transcript does not exist at a session's
  first prompt (10-08), and an entry the hook never saw (a local command's echo) would
  shift every later index. So the marker carries `promptKey(prompt)` and `from`, the
  turn count at the hook (or the prompt's own index if the host had already written it);
  it vouches only for the first typed prompt at or after `from`, and only if the keys
  agree. A paused prompt can borrow nothing. A prompt whose words the hook and the file
  give differently is refused, and counted (`refusedPrompts` on the boundary row) so a
  systematic mismatch shows. Slash commands are keyed `/name args` from the echo.
- **What starts a stretch:** a user entry with `origin.kind: "human"`; or one with no
  origin that carries `promptSource` or `turnOrigin` (a headless prompt, a typed slash
  command's echo). A command echo counts only when the text OPENS with
  `<command-message>`/`<command-name>`: a typed prompt that mentions the tag mid-sentence
  is typed words. A BARE echo (`/compact`, local commands: no `promptSource`, no
  `turnOrigin`) opens nothing, because the prompt hook never fires for it and as a start
  it refused every host-started turn after a compaction in an on folder (review of #969).
  Not a start, so it rides with its stretch: a prompt absorbed mid-turn, tool results,
  interrupts, host entries (peers, task notifications, `isMeta`), legacy lines.
- **A `!` shell line is refused, paused or not (DECIDED 12-07, held lightly).**
  UserPromptSubmit does not fire for `!`, and `<bash-input>`/`<bash-stdout>` carry no
  metadata (measured on 2.1.337), so as a rider a paused `!` line was captured with the
  on stretch before it. `<bash-input>` is now a start no marker can vouch for
  (`NEVER_VOUCHED`): the line, its output and any reply riding with it are refused. The
  cost: `!` output in on folders is no longer captured either — it is shell output, and
  people run `! <login command>` that way. What mattered usually gets said in the next
  turn, which is captured. Reversible: drop the `<bash-input>` arm in `promptStartKey`.
- **Headless prompts** key on every non-tool, non-picture block, whatever the text
  markers called it, so a prompt holding a literal host tag keys like its hook's
  `prompt`.
- **Absorbed prompts ride with their turn, and their markers bind to them.** Measured in
  the review of #969 (2.1.337): UserPromptSubmit DOES fire for a prompt absorbed
  mid-turn. Its marker has no start to vouch for, and left free it vouched for the next
  typed prompt with the same words ("yes", typed later while paused). So the reader tags
  absorbed turns (`absorbed`), and a marker binds to the FIRST typed-or-absorbed prompt at
  or after `from`; if that is an absorbed one it vouches for nothing. The prompt itself
  still rides with its turn: kept when the turn was typed on, refused when typed paused.
  **Corrected 2026-12-22:** one typed inside a pause is refused in a turn typed on too, with the
  reply after it, wherever the resume falls (below, "a prompt absorbed into a turn that was on").
- **Queued prompts that start their own turn** (`promptSource: "queued"`) are starts:
  assumed to fire the hook when they are sent. Queued while on and sent after a pause:
  no marker, refused. Queued while paused and sent after a resume: that needs the resume
  to land inside the turn the prompt waited on (otherwise it is sent while still
  paused). If the hook does not fire for them at all,
  they are refused (counted), and this is the place to look. **Corrected by PC2
  (measured 12-07):** the hook fires when the prompt is TYPED, mid-turn, not when it is
  sent, so one queued while on and sent after a pause is kept (memory was on when it was
  typed), and one queued while paused is refused wherever it is sent.
- **Pre-marker text (Q2b).** `spans/prompt-marks-since.json` is written once by the
  real hook entry (both hosts) on any event in an on folder, and with any marker; a
  prompt stamped before it keeps the old rule. While it is absent everything does, which
  is what keeps in-process callers that never run a hook entry (most of the fixture
  suites) unchanged — the one departure from the brief's "when this build first runs":
  the build's first run IN AN ON FOLDER, because a paused or off folder's hook may write
  nothing at all. The cost: a pause that spans the upgrade itself, with no on event of
  this build before it, is captured the old way once. It ages out with the buffer.
- **No marker without a timestamp is still refused** once the cut exists: the host always
  stamps its entries (census: 8,783 of 8,783), so a missing time is no reason to keep.
- **A gate that cannot read its markers captures nothing** and leaves the cursor; the
  next boundary decides again. `promptMarks` THROWS on a read error other than ENOENT
  (it went through `readLines`, which swallowed EACCES as "no markers" and refused
  every on turn for good; review of #969).
- **The prompts file rotates, never rewrites.** Past 1 MB it is renamed to
  `prompts.old.jsonl` (replacing the one before) and a fresh file starts; both are read.
  The first cut rewrote the file through tmp+rename on the append path, which could drop
  another session's concurrent append. A rename cannot.
- **`refusedPrompts` counts each refused prompt once**, at the boundary whose slice holds
  the prompt itself; a later boundary refusing more of the same stretch adds nothing.

**Left open.** (1) A folder set to observer AFTER its turns were captured, and a marked
turn whose work wandered into an off subfolder, need a cwd on each span: a store-format
change, not built (batched). Prompts typed in an off or observer subfolder are covered,
because the hook there writes no marker. (2) After a resume, the Stop ask can still have
the model write memories about paused text it can see, through `session_end`/`remember`:
authorship, not capture (PC2: the first ask after a resume now asks it not to). (3) Pacing still counts paused turns toward the next ask.
(4) `tools/pc1-upper-bound.ts` gives an upper bound for what already leaked, on a copy.
(5) **Host-started turns ride the stretch before them**: a hand-back or task
notification, an `auto-continuation`, a loop wakeup (`wakeupSource`, scheduled).
None is a start, so one that starts a model turn while paused rides the on stretch
before it and is captured (the reverse is held: no continuation makes a refused stretch
kept). Making them starts needs to know whether UserPromptSubmit fires for each; if it
does not, every hand-back turn in an on session would be lost. To measure, then decide. (PC2, below: measured, and they are starts now.)
(6) The marker does not use `sentAtMs`: hash and position match without it. An absorbed
`queued_command` attachment carries its own top-level `timestamp` (NOTES 2026-09-24) but
is never matched to a marker; it rides with its turn.
(7) Two wirings: the plugin's directory build stands down beside a live npm install
(`npm-live.ts`). If an older build still won a prompt's claim, that prompt would get no
marker and its turn would be refused (the safe direction); an older build winning a
Stop captures the old way for that boundary.

## 2026-12-07 — the pause gaps PC1 left (PC2)

**Measured first, on a real host** (Claude Code 2.1.339, a sealed temp project and temp
store, `--setting-sources project,local --strict-mcp-config --mcp-config <empty>`, every
hook wired through a wrapper that logged the payload and then ran this branch's
`bin/hook.ts --config <temp>`; only that session's own file was read, and its folder under
the projects directory was deleted after). What fires UserPromptSubmit, and what the entry
looks like:

| Kind | Hook fires? | Entry |
|---|---|---|
| Typed prompt | yes | `origin.kind: human`, `promptSource: typed`, `turnOrigin: human` |
| Task notification, session idle | **yes** (prompt = the entry's text) | `origin.kind: task-notification`, `promptSource: system`, `turnOrigin: task_notification`, `sentAtMs` |
| Subagent hand-back, idle | **yes** (prompt = the `<agent-message …>` element only) | `isMeta`, `origin.kind: peer`, `handback: true`, `promptSource: system`, `turnOrigin: peer`, `sentAtMs`; text adds a first line "Another Claude session sent a message:" and a paragraph of guidance after the element |
| Another session's message (SendMessage), idle | **yes** (prompt = the `<cross-session-message …>` element) | same shape as the hand-back, no `handback` |
| Cron fire (`/loop 1m …`) | **yes** (prompt = the entry's text) | `isMeta`, `promptSource: system`, `turnOrigin: scheduled`, `wakeupSource: schedule_wakeup`, `scheduledTaskId`, `sentAtMs` |
| Dynamic `/loop` wakeup | yes (prompt = `/loop …`) | slash-command echo, no origin, no `promptSource`, `turnOrigin: scheduled`, `wakeupSource: loop_wakeup`: already a start under PC1's echo rule |
| Notification or hand-back arriving mid-turn | yes, once, at absorption, carrying the RUNNING turn's `prompt_id` | `attachment` `queued_command` (`commandMode` `task-notification`, or `prompt` with `origin.kind: peer`); a hand-back and its notification absorbed together fired one hook |
| Task notification written to the file only | no | `promptSource: system`, `queueTranscriptOnly`, no `turnOrigin`, no turn started |
| Prompt typed while the model writes (no tool call to absorb it) | yes, **when typed**, with the running turn's `prompt_id` | sent later as its own turn: `promptSource: queued`, stamped when sent (8.6 s after its hook), `sentAtMs` = when typed |
| `!` line, `/compact` | no (PC1 review) | |
| `auto-continuation` | not produced in a sealed session | census: 3 entries, `isMeta` |

Timing, a start's send time (`sentAtMs`, else its stamp) against its marker's `at`, over 13
starts: −246 ms to +22 ms (the entry is stamped before the hook runs; a slash command's echo
22 ms after). The payload's `prompt_id` equals the entry's `promptId` for a fresh turn, but a
queued or absorbed prompt's hook carries the running turn's id, so it is not used to bind.
The Notification hook fired only for `idle_prompt`; SubagentStop fired after every Stop.

**The rules (PC2), each held lightly** (CONTRACT G22a; decisions in
`docs/decisions.d/fix-pc2-pause-gaps.md`):

- **A turn the host starts on its own while idle is a start**: `promptSource: "system"`
  with a `turnOrigin` other than `human` (`transcript.ts#hostStartKey`), decided before the
  `isMeta` return because peers and cron fires carry `isMeta`. The hook fires for every
  measured kind, so it needs its own marker, like a typed prompt: a hand-back arriving while
  paused is refused with its reply, one arriving while on is kept (no on-folder hand-back is
  lost). A peer's key is the element the hook is handed (`<agent-message …>…</agent-message>`
  or `<cross-session-message …>…`): the entry adds a first line and a guidance paragraph,
  cut. Unmeasured kinds (an `auto-continuation`; anything new with these two fields) are
  starts too: refused unless a marker vouches, counted in `refusedPrompts`. Absorbed host
  messages and transcript-only notifications are not starts (they ride, as before): the
  first fires the hook with the running turn's prompt and is part of that turn; the second
  starts no turn and fires nothing, and as a start would refuse what follows it in an on
  folder. Its own text (a task notification's summary) still rides into an on stretch; a
  transcript-only notification landing while paused after an on turn is the one host line
  still captured, words of the host, not the person's.
- **The marker binds by key, within a window.** First typed-or-absorbed prompt at or after
  `from` WITH THE MARKER'S KEY, sent no later than `PROMPT_MARK_WINDOW_MS` (5 s) after the
  marker. "Sent" is `sentAtMs`, else the entry's stamp, and nothing for a queued prompt
  without `sentAtMs` (no window). Why by key: a queued prompt's hook fires mid-turn, so a
  host start can land between its `from` and its entry and, under "first prompt of any
  words", took the marker and refused an on-typed prompt. Why the window: a marker whose own
  prompt never reached the file stayed free and vouched for the next prompt with the same
  words, any time later. The window is 5 s against a measured −246 ms..+22 ms. The test
  fixture now stamps entries at the time they are written, as the host does (it ran a
  second ahead per entry before, which the window refused).
- **`prompt_id` is not a binding.** The payload's `prompt_id` equals the entry's `promptId`
  for a fresh turn, but a queued prompt's and an absorbed message's hook carry the RUNNING
  turn's id, so binding on it would refuse queued prompts and let an absorbed one vouch for
  the running turn.
- **The pause note (PC2b).** `Lifecycle#notePausedStretch`: a boundary that refuses prompts
  sent before the folder's current on-setting began (the registry entry's `since` for the
  verdict this hook ran under: the resume) writes `adapter.pause-note.<session>` = first
  refused send time, resume time. `ClaudeCodeAdapter#askAtStop` takes it (deleting the row)
  only when an ask goes out, after the pacer, so it never moves the pacer, the re-fire never
  sees it, and it waits for the next ask when none is due; one line appended to the ask
  (`pauseNoteLine`), its opener left first so the ask is still recognised as ours. A `!` line
  (`NEVER_VOUCHED`, now in `core/remember/spans.ts`) or a key mismatch typed while on is no
  pause: sent after `since`. A later pause and resume in the same session writes a new note.
  Codex's Stop ask takes it the same way (`codex/adapter.ts#askAtStop`). The brief's
  "session_end ask" is read as the Stop ask: it is the ask that names `session_end`; there
  is no other ask to the model before it writes.

**Fix round of #974 (12-07).**

- **B1, the matcher.** Passing over a prompt with other words reopened PC1's stale-marker
  leak wherever a start has no send time (Codex always, a slash echo, a queued prompt with no
  `sentAtMs`): a "yes" marker whose prompt never landed reached past a paused "other" to a
  paused "yes" a minute later. Now a prompt with other words is passed over only when it has
  a send time (however late: round 2 of the review found that ending the search at one sent
  past the window refused a queued prompt whose queue waited longer than 5 s, a loss master
  did not have); one without ends the search, as in PC1. Having passed anything over, the
  match must have a send time inside the window. A refusal both late and sent before the
  resume counts as paused (it raises the note), not as `refusedLate`.
- **S1, census of the owner's transcripts** (shapes only, Claude Code's per-folder `*.jsonl` files,
  1,588 files, user entries with `promptSource: "system"`):

  | `turnOrigin` | `origin.kind` | `isMeta` | other marks | count |
  |---|---|---|---|---|
  | peer | peer | yes | | 3,519 |
  | task_notification | task-notification | no | | 885 |
  | (none) | task-notification | no | `queueTranscriptOnly` | 434 |
  | scheduled | (none) | yes | `wakeupSource`, `scheduledTaskId` | 35 |
  | system | (none) | yes | (none) | 11 |
  | scheduled | task-notification | no | | 1 |
  | scheduled | (none) | yes | `wakeupSource` | 1 |

  No entry carried `turnCompanion` or `sourceToolUseID`. The 11 `turnOrigin: system` entries
  open turns (after a `turn_duration` or `informational` line, an assistant reply next) with
  no origin and no wakeup: unmeasured, so under the narrowed rule (an origin kind,
  `wakeupSource` or `scheduledTaskId` required) they ride, as before PC2.
- **S2, the window against a slow sibling hook** (sealed host, a second UserPromptSubmit hook
  sleeping 6 s): a typed prompt's entry is still stamped before the hooks (−237 ms against our
  marker), but a slash command's echo is stamped after EVERY prompt hook finishes (+5,998 ms
  and +5,850 ms against our marker). So a slash echo's stamp is not a send time: only
  `sentAtMs` and a typed prompt's stamp are, and an echo gets no window (simpler than timing
  the window from our hook's end, and the a-minute-later retype is still refused by the
  first-prompt rule). Window refusals are counted apart on the boundary row (`refusedLate`).
- **S3.** A note not yet said is widened by a second pause, never replaced.
- **The note** keeps its times, adds the date when the range crosses midnight, and points at
  the turns "from when memory was paused until it resumed"; it never quotes a refused prompt
  (it lands in the on stretch and is captured). A refused prompt with a send time and a marker
  of its own beside it (`from` at or before it, within 1 s) was typed while on, so it raises
  no note, even after an explicit `--on` writes a fresh `since`. SessionEnd drops the row.

**Left open (PC2).** (1) `auto-continuation` was not produced in a sealed session (census:
3 entries, `isMeta`); it carries an origin kind, so it is a start, and if the hook does not
fire for it, it is refused in an on folder. (2) `turnOrigin` `host_synthetic`, `sdk` and
`system` were not measured either; with no origin kind or wakeup they ride, as before PC2.
To measure (1) and (2) after release: `refusedPrompts` on boundary rows of sessions with no
pause. (3) Hosts older than 2.1.339 were not measured: a host start there with no hook is
refused and counted. (4) A row for a session whose note was never said stays in `meta` only
when the session ended without a SessionEnd. (5) A session whose folder is on through a
parent's setting older than the pause (an off subfolder `cd`-ed into and out of) gets no
note: the note needs a `since` later than the refused prompts. (6) An explicit `--on` over an
on folder can still raise a false note for a refused prompt with no send time (a slash echo
whose words and the hook's differed). (7) A transcript-only notification (no turn, no hook)
that lands while paused after an on turn is still captured into that turn's stretch
(measured: its text enters capture as `injected`); host words, a task's summary, never the
person's. (8) Closed 2026-12-22, below.

## 2026-12-18 — an unknown deny rule is a warning; the catch-up's real reason was on STDOUT (board card #215)

A user on 0.4.9 with Claude Code 2.1.322 saw a night's catch-up fail with
`Permission deny rule "REPL" matches no known tool — check for typos`, and their AI read it
as the host refusing an unknown name in `NIGHT_DENIED_TOOLS`. Measured here against the
2.1.322 npm build, with the planner's own args and a temp store:

- **The unknown name is not fatal** (on 2.1.322 and 2.1.352, the two measured). 2.1.322 has no `REPL` and warns on STDERR (text mode
  only; under `--output-format json` it prints nothing), then runs and exits 0. 2.1.352 knows
  `REPL` and warns of none of the list. `REPL` has been in the list since the first lockdown
  (`1aee7ffd`, owner decision B); it stays, as does every name: the list is the second fence
  for a host that ignores `--tools ""`, and names come and go by build. No version is parsed, and the list needed no change.
- **The reason was lost, not the run refused.** In text mode a failing `claude -p` writes its
  reason to STDOUT (`Not logged in · Please run /login`, `Invalid API key · …`) and STDERR
  holds only warnings. The catch-up child kept no STDOUT, and `stderrLine` fell back to the
  last STDERR line — the warning. So the user's real failure is still unknown: a lost sign-in,
  max turns or an execution error all made the same row. Its exit code and time would tell them apart.
- **The fix.** The catch-up child now runs with `--output-format json` (`readResult`): one
  `result` object, kept and read by `childFailure` like the night children's — its text only
  when it is the host's API error, never the model's prose. Measured on 2.1.322 and 2.1.352:
  `{type:"result", subtype:"success", is_error:true, terminal_reason:"api_error",
  api_error_status:401, result:"Invalid API key · …"}`, exit 1. And `stderrLine` no longer
  takes a "matches no known tool" line or a `⚠` / `Warning:` notice as the reason; with
  nothing else said it reads "no reason given (only a warning: …)".
- **Left open.** The night children's plain retry (a host that refused `--session-id` or
  `stream-json`) still keeps no STDOUT, so its failure is read from STDERR alone. The
  json flag was not given a plain retry of its own: a host that refused it would end the
  catch-up as a quick failure, said on its row (STDERR's `unknown option`). Both measured
  builds take it; how old it is was not checked.

## 2026-12-22 — the same words again, with no reply between

**The problem.** `Lifecycle#notePrompt` took a typed prompt with this prompt's words at the end of the
list to BE this prompt, already written by the host. "continue", cut off, "continue" again: the marker
went to the first and the second turn was refused.

**Why there was no time limit.** PC1 (12-07) bound by words and place because when the host stamps an
entry against when the hook runs had never been measured. PC2 measured it the same day (−246 ms to
+22 ms) and put the 5 s window in the matcher, which looks only for prompts sent too long AFTER a
marker; nobody went back to this step.

**Now** the earlier copy takes the marker only if it was sent in the last 5 s and not inside the
folder's latest pause. Decisions, each held lightly:

- **A stamp is enough to say "older".** A slash echo and a Codex prompt have no send time, only a
  stamp, written when or after it was sent (measured for the echo, assumed for Codex), so one stamped
  over 5 s ago was sent at least that long ago.
- **`repeat` on the marker.** It holds a start with no send time to the 5 s window by its stamp, so a
  repeat's marker is for that repeat only. An older build ignores the field.
- **A limit for Codex only** (`PROMPT_MARK_STAMP_MS`, 2 minutes, by the entry's stamp). Claude Code's
  starts with no send time have none, because their stamp may come long after the sending: a slash
  echo is written after every prompt hook AND the command's own inline shell (measured on 2.1.356:
  125.4 s), a queued prompt when it leaves the queue (2.1.331 and older write no `sentAtMs`).
- **The queue's `enqueue` line is not used as a send time.** Over 16 queued prompts that have both, it
  came 0.8 to 13.8 s after `sentAtMs`, past the 5 s window, and many such lines carry no words to match.
- **The pause itself, from and to.** `setScope` keeps it on the folder's entry (`ScopeEntry.pause`): leaving
  `on` (paused, off or observer) starts one, coming back ends it, any other write carries it. It goes by the
  setting that governs, a parent's included. The marker carries the finished pair its hook read, and passes
  over a prompt sent inside it. A folder never paused has none, so without a pause nothing is refused; a
  prompt sent before the pause is kept. The first cut used "when memory was last turned on" instead, which
  moves whenever an on folder is set on again. Where there is no send time, the old rule.
- **A pair that makes no sense counts as none**: ending before it starts, or later than the hook's clock
  (a clock set back). An entry paused before pairs were kept uses its own `since` as the start; an older
  build reads the file as before and drops the pairs when it writes the file.
- **Only the latest pause is kept.** What that misses: a prompt sent inside an earlier pause whose hook ran
  only after a later one had ended too. With two folders, the pause that ended last is read, so one sent
  inside the other folder's is missed the same way. A list was left out until it is seen to matter.
- **The pause note still reads `onSince`**, when the folders were last set on, the later of the two.
- **No time at all: no marker.** Which copy it is can't be told, so both rest on markers of their own.
- **An absorbed prompt keeps the old rule here** (its time is not asked): it takes the marker and vouches
  for nothing, so the same words typed right after it with nothing between are still refused.

**Left open.** (1) Twice inside 5 s while on: the second is still refused, as before. (2) A prompt the
host wrote before its hook, with the hook more than 5 s late, is now refused; entries are stamped before
the hook, but when they reach the file was not measured. (3) A slash command repeated while another
prompt hook, or its own shell, takes over 5 s is refused (its echo is stamped after both). (4) A pause
lives on the entry that decided; one removed by hand takes its pause with it. (5) When the session's folder
and the event's are two, either's pause counts, so an `sdk` prompt queued from an on folder while another
subfolder is paused, and delivered after the shell moved there, is refused.
Tests: `test/pause-gaps-pc2.test.ts`, `test/codex.test.ts`.

## 2026-12-22 — a prompt absorbed into a turn that was on

**The rule** (`lifecycle.ts#pausedRides`, in capture and in transcript search). A turn is kept or refused by when
its own prompt was typed. Inside a kept turn, a prompt absorbed mid-turn that was typed inside a pause is refused,
and so is everything after it, up to the next prompt typed outside a pause (absorbed or a new turn). What the turn
said before it stays.

**Its line says when it was typed.** Measured on 92 such lines in this project's transcripts (2.1.319 to 2.1.355,
shapes only): every one has a `timestamp` and a `cwd`. The stamp is earlier than the message written just before the
line in all 82 where that could be compared (1 s to 516 s, half over 7 s), and an `enqueue` line stands within 0.1
to 4.1 s of it. So it is the time of typing, not of absorption. No stamp: the prompt rides with what stands before it.

**The line's `cwd` is where the message was absorbed,** which is not always where it was typed (2 of 2 real lines
where the folder changed between).

**Which pauses are asked:** the session's folder's and that of the folder on the line, finished or still running,
from the folder settings as they are read then; and those the session's markers carry, so an earlier pause is still
known once a prompt was sent after it.

**Its own marker comes first.** A marker is written only while memory is on, so a message that has one (its key, from
1 s before to 5 s after its time) is not refused by a pause that ended after the marker was written. One marker
counts for one message, the nearest in time, so the same words typed twice need two.

**What doesn't end the part that isn't kept:** a host message, or a line with no time. Only a prompt with a time
outside a pause, or with its own marker, or a new turn.

**What it costs.** The rest of that turn's reply goes too, on-topic or not: which part answers what can't be told.
It is counted in `refusedPrompts`, and the pause note covers it.

**Its limits.** (1) The setting keeps only its latest pause; an earlier one is known only through a marker. (2) After
the next prompt sent while on, replies are kept whatever they say. (3) Host messages absorbed mid-turn (a hand-back,
a notification) still ride with their turn. (4) A marker's pause names no folder, so one from another folder the
session moved to is held against this one's absorbed prompts of that time, unless they have their own marker.
Tests: `test/pause-gaps-pc2.test.ts`, `test/transcript-s3.test.ts`.

## 2026-12-31 — the hooks read `COUNTERPARTS_OBSERVER`

`bin/hook.ts` never read the variable. The MCP server and the console did (`stance-env.ts`, G39), and the hooks were
observers only by their configuration (`observer: true`) or the folder's setting. So a folder that set only the
variable had a server that wrote nothing beside hooks that captured spans, recorded the session, wrote the credit row
(the ending pass reads ids off a recall call's input, so a stood-down recall was credited too) and started the worker.

**Why it was so, as found.** No reason is written down. The variable was first read by the console and the server
(`stance-env.ts`'s header names those two); the folders that used it also named an observer configuration through
`COUNTERPARTS_CONFIG` (INTERFACE-GAPS §7, LAUNCH-STATUS G42), and that configuration is what stood the hooks down.
CONTRACT G20 already speaks of "an observer configuration and `COUNTERPARTS_OBSERVER`" as one stance.

**Now** the entry point folds `observerFromEnv(process.env)` into the configuration it opens on, beside the registry's
`observer`: on, or a value nobody can read (said once on stderr), is observer. It only adds restriction. Codex's hook
entry (`codex/bin/hook.ts`) had the same line and takes the same fold. The night's children are unaffected: `night-run.ts`
already takes the variable out of their environment. The worker (`bin/runner.ts`) reads only its configuration; an
observer hook does not start it.

Someone who exports the variable in their shell for every folder now gets observer hooks everywhere, which is what the
variable says.

Codex's entry reads the environment it was handed (`env`, not `process.env`: the review of #1214 ran it and the
injected variable was ignored) and says an unreadable value on its `out.stderr`.

`counterparts scope <dir>` says so: with the variable set in the console's shell, a folder that is on or unset reads
"Stance: observer, from COUNTERPARTS_OBSERVER in this shell", by the same reading (`run`'s `observerFromEnv`). It can
only speak for the shell it runs in: a variable set in a project's `.claude/settings.json` `env` block is not visible
to it. `doctor` does not say it yet (a finding of its own, more than a few lines; left).

Tests: `test/hooks-observer-env.test.ts` (the real hook and server processes, the whole data dir compared),
`test/codex.test.ts` (the injected environment), `test/scopes.test.ts` (the console's line).
