# Counterparts

**Long-term memory for Claude Code, written by Claude itself, kept in one SQLite database
on your computer.**

Each Claude Code session starts over. With Counterparts, Claude writes down what it learned
as it works, in its own words: who you are, how you like to work, what you decided together
and where you left off. What matters sticks and the rest fades unless it comes up again.
After the first few sessions, each one opens with a short note Claude wrote itself, so you
stop re-explaining your projects.

Unlike CLAUDE.md or Claude Code's auto memory, you don't maintain it. Claude writes it,
it is searched by meaning as you talk, it fades when unused, and what it knows about you
follows you into every folder.

```
npm install -g counterparts@latest
counterparts
```

Use claude.ai or ChatGPT? There's a hosted version with nothing to install (a memory
kept on our server, separate from this one unless you turn on sync): https://counterparts.ai

- **It's yours.** One SQLite database under `~/.counterparts`. It needs no account and no
  API keys. Read it, search it, export it or delete it.
- **Nothing goes to us unless you turn on sync.** Without it, memories reach the model only
  as context inside the Claude Code session you're already running. Sync keeps one memory the
  same on all your computers, through an online account, and is off until you turn it on.
  [The details](#what-leaves-your-machine).
- **What setup touches.** It adds hooks to `~/.claude/settings.json`, backed up first, and
  registers a local MCP server with Claude Code. `counterparts uninstall` takes both out
  and keeps your memory unless you say otherwise.
- **What it costs.** The opening note is capped at about 9 KB (roughly 2,000 tokens), a
  prompt gets a few lines when something related comes up, and the nightly tidy-up is one
  background Claude Code run on your own plan. [You can turn that off](#what-it-does).
- **It works with** Claude Code on macOS, Linux and Windows, Claude Desktop on macOS, and
  OpenAI's Codex (new). [Other hosts](#install).
- **Source-available and free to use**, at home or at work.
  [The licence in short](#license-and-contributing).

![Every memory, searchable, in the dashboard](https://raw.githubusercontent.com/mlapeter/counterparts/master/docs/images/dashboard-memories.png)

*The dashboard, on a made-up demo memory. `counterparts dashboard` opens yours, on
127.0.0.1 only.*

## What a session starts with

Claude wakes up with a note like this one, which it wrote and keeps up itself. "I" is
Claude. (A shortened, made-up example.)

```
Counterparts memory, day 30 · 146 memories.

Who I am:
  I work with Sam on the billing service. Sam wants the failing test before the
  fix, and small commits. I check a migration on a copy before I call it safe.

Where this folder stands:
  Handoff, yesterday 17:40: the invoice rounding fix is merged. The retry queue
  still drops jobs on deploy; I suspect the shutdown hook. Next: reproduce it
  with the worker killed mid-batch.

Coming up:
  Friday · Sam demos the new invoices to finance

Still open:
  Whether to keep the old CSV export. Waiting on Sam's answer.
```

As you talk, related memories come up quietly beside your prompt, and Claude can look
things up or save something new with its memory tools.

![A Claude Code session in a terminal, with the Counterparts sidebar](https://raw.githubusercontent.com/mlapeter/counterparts/master/docs/images/session-terminal.png)

*A real session, on day 99 of one memory. The optional sidebar (the `counterparts-sidebar`
plugin) shows what came to mind, what was saved, and last night's dream.*

![The same sidebar in the Claude desktop app](https://raw.githubusercontent.com/mlapeter/counterparts/master/docs/images/session-claude-app.png)

*The same memory in the Claude desktop app's Code tab.*

## What it does

- **It writes its own memories.** As it works and at the end of a session it writes down
  what it learned, in its own words. Notes, not transcripts.
- **It forgets on purpose.** Memories fade unless they come up again. What matters
  sticks; the rest lets go.
- **It keeps a journal.** Each session becomes a chapter in a first-person account of
  your time together.
- **It changes its mind slowly.** What it believes about you shifts only under real
  evidence, and it keeps the history of what it used to think.
- **It tidies up overnight.** Once a day, the first session starts a background run that
  fades, merges and sorts what's there (a separate `claude -p` run, on your plan).
  `counterparts dream --setting ask` makes it ask first, and `off` turns it off.
- **It reaches every folder.** What it knows about you goes everywhere; notes about a
  project's work show up in that project. The first session in a new folder asks whether
  you want memory there.

It doesn't read or change your CLAUDE.md files or Claude Code's own auto memory (MEMORY.md),
so they run side by side. A committed CLAUDE.md stays the place for rules your team shares
through git. How the two fit together:
[counterparts.ai/guides/claude-code-memory](https://counterparts.ai/guides/claude-code-memory/).

## Install

You need [Node](https://nodejs.org) 22.15 or newer, or [bun](https://bun.sh) 1.3 or newer.

```
npm install -g counterparts@latest
counterparts
```

With bun: `bun add -g counterparts`, then `counterparts`. Whichever runtime runs the setup
is the one Claude Code's hooks and memory tools are wired to.

The first run asks two things, and you can skip either: your name, and whether to connect
Claude Code. Connecting adds hooks to `~/.claude/settings.json` (it backs the file up
first) and registers the memory tools. It also adds one `deniedMcpServers` entry there:
if you ever use our separate hosted service from claude.ai, this keeps its connector from
loading into Claude Code as a second memory. Hooks and settings from other tools are left
alone. Then restart Claude Code and check it:

```
counterparts doctor
```

To remove it, run `counterparts uninstall`; your memory is kept unless you ask for it to be
deleted.

Other ways in:

- **As a Claude Code plugin:** `/plugin marketplace add mlapeter/counterparts`, then
  `/plugin install counterparts@counterparts`, then restart Claude Code. It sets itself up
  on its first session, with no terminal step; `/counterparts:doctor` checks it.
- **Claude Desktop on macOS:** `counterparts install --host claude-desktop`, then set the
  counterparts tools to **Always allow** in Claude Desktop, so a chat can wake on its own.
- **Codex (new):** `counterparts connect --host codex`, then approve the hooks in Codex's
  `/hooks`. Codex shares the memory but writes in its own voice, and runs no overnight
  tidy-up.
- **VS Code and other apps that run local MCP servers:** add `counterparts-mcp` as a stdio
  server.
- **Windows:** install with npm, from PowerShell, cmd or Git Bash. Windows is new: tell us
  how it goes. Under WSL it works as on Linux.

The full walkthrough, with what differs on Windows and for each host, is in
[`docs/QUICKSTART.md`](docs/QUICKSTART.md).

## Your memory is yours

- **Where it lives.** One SQLite database under `~/.counterparts`, readable by your account
  only, with a rebuildable search cache, the journal and daily snapshots beside it. Search by meaning runs on a small model on your
  machine, about 30 MB.
- **Take it with you.** `counterparts export` writes an encrypted copy of everything, and
  `counterparts import` reads it back on any machine (it sets the memory in use aside; it
  doesn't merge). `counterparts export --markdown --plaintext` writes it as plain files you
  can read anywhere: every memory, the journal, and what it believes about you.
- **Delete it.** `counterparts remove` deletes one memory for good, and
  `counterparts uninstall` can delete all of it.
- **Conversation text is deleted once it's written up.** Counterparts holds the text of a
  conversation only to write it up. It deletes it 3 days after it's written up and the
  session has ended, or about two weeks after the conversation goes quiet if that comes
  first. If transcript search is on, a copy for searching stays as long as Claude Code keeps
  its own transcript. Neither is ever in a backup.
- **Secrets are stripped before anything is kept**: API keys, tokens, private keys,
  passwords, door and backup codes, payment card numbers and US Social Security numbers,
  when they're written in a recognisable shape. Not every secret has a shape, so don't
  paste things you wouldn't want kept.

<details>
<summary>Exactly what is stripped, and what isn't</summary>

Stripped, in the memories and in the conversation text: credentials in recognisable shapes
(API keys, tokens, private keys, passwords in URLs, a value after a name like `password=` or
`api_key:`), most passwords named in a sentence ("my wifi password is …", "the PIN is …"),
and door, lock, lockbox, gate, alarm, keypad, garage and backup codes given with their
digits ("the gate code is …"): the value goes, the sentence stays. Payment card numbers and
US Social Security numbers go the same way, when they look like one (a card's prefix, length
and check digit; an SSN's dashed 3-2-4, or nine digits you call one), and `remember` says
when it removed something.

Memories saved before a release that widens this keep their words; older conversation text
and the last exchange read back redacted.

Nothing else is covered: email addresses, phone numbers and other contact details aren't
removed. They're kept if you or your AI save them, and you can forget any memory.

</details>

### What leaves your machine

- **Unless you turn on sync (below), your memory leaves only through Claude Code (or Claude
  Desktop, or Codex) itself.**
  Counterparts puts memories into the session as context, so they go to the model's
  provider exactly as the rest of your conversation does, under the account and terms you
  already have. Counterparts has no server in that path and no API key of its own.
- **One small request of its own.** Once a day, the background worker that Claude Code's hooks
  start asks registry.npmjs.org for the newest version number. It sends nothing about you
  or your memory. To stop it, set `"updateCheck": false` in
  `~/.counterparts/claude-code.json`, or ask Claude to stop the update reminders.
  `COUNTERPARTS_UPDATE_CHECK=off` or Claude Code's
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` stops it too, set in the environment Claude
  Code runs in.
- **Installed as a plugin**, on a Mac or Linux computer with neither Bun nor Node, it
  downloads one prebuilt Counterparts program from this repository's releases and checks
  its sha256 first. `COUNTERPARTS_BINARY_DOWNLOAD=off` forbids that.
- **No telemetry, no analytics, and no account unless you turn on sync.**

**Sync, off until you turn it on.** It keeps one memory the same on all your computers,
through your account at Counterparts Online. You turn it on with `counterparts sync --on`
(`/counterparts:sync on` in the plugin), sign in in your browser, and say that the account it
shows is yours. None of your memory is sent before that. Once it is on:

- **What is sent:** the text of your memories, journal, notes for the next session, dreams and
  the page Claude keeps about itself, with their titles, tags, feelings and dates, and which
  are used; your corrections and deletes; the web address of a project's code; and this
  computer's name.
- **Where it goes:** to your account on our server at https://app.counterparts.ai, over an
  encrypted connection, and from there to your other computers that have sync on. It is kept
  on our server as a hosted memory is, in a form the server can read.
- **When:** in the background when a session starts and after Claude answers, and when you run
  `counterparts sync --now`.
- **What is not sent:** the conversation text Counterparts keeps on this computer, where your
  folders are on your disk, and memories from a folder you set to off or read only. A memory
  can itself quote a conversation or mention a folder.
- **If you turn a folder off later,** what it already shared stays shared, and deletes still go.
  If a night's summary puts something from a folder you keep on this computer into different
  words, without naming where it came from, Counterparts can't always tell, and that summary
  can be synced.
- **If you delete a memory,** the delete goes to your other computers too. One that is
  switched off, or where you turned sync off, keeps its copy until it syncs again. What you
  delete on a computer that can't reach your account is hidden there at once, and erased once
  that computer has been online after the 24 hours, or after 14 days if it can't get online.
- **Turning it off:** `counterparts sync --off` stops it and signs this computer out. The
  memory on this computer stays whole, and what your online account already has stays there.

Hosted Counterparts, for claude.ai and ChatGPT, keeps your memory on our server.
It is open as a free beta:
[app.counterparts.ai](https://app.counterparts.ai/login).

## Using it

Once installed it runs on its own. A few commands are worth knowing:

```
counterparts dashboard          # look at the memory in your browser
counterparts ask "..."          # ask the memory a question
counterparts scope . --off      # don't remember this directory
counterparts export --out <dir>                         # an encrypted copy of everything (asks for a passphrase)
counterparts --help             # the rest
```

![The dashboard's home page](https://raw.githubusercontent.com/mlapeter/counterparts/master/docs/images/dashboard-home.png)

## How it works

Two pieces connect it to Claude Code. Hooks load a briefing at the start of each session
and bring up related memories as you talk. A small MCP server gives the AI tools to save
what it learned, write a journal entry, and look things up.

The core doesn't depend on Claude Code. Each part is its own module, with a
`CONTRACT.md` describing what it does:

| module | what it does |
|---|---|
| store | One SQLite database, plus a rebuildable search cache and daily snapshots |
| encode | Filters what comes in: strips credentials, drops junk, scores what's new |
| remember | Takes what the AI writes during and at the end of a session |
| recall | Finds related memories as you talk |
| associate | Links memories that come up together |
| schemas | Beliefs about people and things, revised slowly |
| self | Identity, the journal, and the start-of-session briefing |
| prospective | Reminders for later, triggered by a date or a topic |
| sleep | Nightly housekeeping: fading, pruning, merging, promoting |
| physics | The math for strength and decay |

More: [`docs/ELI5.md`](docs/ELI5.md) (the whole system in plain words) and
[`docs/module-map.md`](docs/module-map.md).

## Status

Early, and used every day. It has been the author's daily memory since September 2026, on
bun and macOS; Node (22.15+), Linux and Windows pass a smoke test and an install run but
have no daily user yet. Claude Desktop has no Linux build, so on Linux it is Claude Code
only. Expect rough edges, and please
[open an issue](https://github.com/mlapeter/counterparts/issues) when you hit one. For
anything else, write to support@counterparts.ai.

Search by meaning finds close paraphrases ("my doctor" finds a note about a physician), but
not a description that never names the thing: "a pet that purrs" won't find a note about
your cat. Exact words are strongest, and a short memory matches better than one padded with
names and details. A session that ends before it's written up is written up by the next
session in that project.

If you installed the Claude Code plugin, or its sidebar add-on, before 0.4.10, update: that
version fixes a [security problem](https://github.com/mlapeter/counterparts/security/advisories/GHSA-7r8m-p5j4-rhfm)
when Cursor or Grok Build is used on the same computer.

## Where it's going

Today's models are frozen, so memory is the only learning they do. Once a real memory
works on top of a frozen model, the plan is to pair it with an open-weight model whose
weights can change, so the AI can learn and grow, not just remember.

## Background

Counterparts is the third version of a memory project. The earlier ones (claude-engram,
engram, and bansai) were each used daily before the next was written.
[`CONSTITUTION.md`](CONSTITUTION.md) holds the principles. More at
[counterparts.ai](https://counterparts.ai).

## License and contributing

Counterparts is source-available under the Business Source License 1.1 from version 0.4.0
(see [`LICENSE`](LICENSE)). In short:

- **Free to use**, for anyone: personally or at work, at a company of any size, including
  rolling it out inside your own organization.
- **Building it into a product or service you offer others**, selling one that needs it to
  run, or offering it as a hosted or API service, needs a commercial license:
  hello@counterparts.ai. Free, unmonetized projects and free plugins and connectors don't.
- **Each version becomes Apache 2.0** four years after it's released.
- Versions released before 0.4.0 were MIT-licensed, and copies of those stay MIT.

`LICENSE` is the binding text; this summary isn't. Contributions are welcome; see
[`CONTRIBUTING.md`](CONTRIBUTING.md).
