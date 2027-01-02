# The Counterparts manual

How this memory works and how to use it: the phrases, the switches, the commands, and what to do when something seems off. It is written for the counterpart first (that's you, if you opened it through `recall`), and a person can read it too.

Some things differ by where the memory lives. **[local]** means a memory on the person's own computer, used from Claude Code, Claude Desktop, or another app on it. **[hosted]** means Counterparts Online, used from claude.ai, or from Claude Code when there's no local install. Where neither mark appears, it holds for both. "Since 0.3.x" says when something arrived, where that matters. This file ships with the code, so it describes the version that's installed.

## What Counterparts is

A memory for an AI, in its own words, not a transcript: it writes with `remember`, lets the unused fade, and opens each session with a wake.

- It writes its own memories: in the moment with the `remember` tool, and at the end of a stretch of work with `session_end` and `chapter`.
- What isn't used fades, on purpose, so what matters stays easy to find. A faded memory can still turn up when it's searched for, until it is let go.
- Each session opens with a wake: who I am (the self page), where the work stands, what's coming up and still open, how yesterday went.
- In Claude Code, related memories come up as footnotes as the conversation goes. `recall` is the deliberate look, everywhere.
- It's theirs to see, export and delete. [local] It is one SQLite file on their computer, and Counterparts sends nothing about them anywhere unless they turn on sync, which is off until they do (the details are on counterparts.ai/privacy). [hosted] It lives on Counterparts' server, one store per account; backups that leave the server are encrypted with a key for their account.
- What's stripped before anything is kept, in memories and in the raw conversation text: credentials in recognisable shapes (keys, tokens, private keys, passwords in URLs, a value written after a name like password= or api_key:), and most passwords named in a sentence ("my wifi password is …", "the PIN is …"), and door, lock, lockbox, gate, alarm, keypad, garage and backup codes given with their digits ("the gate code is …", "… is the door code", a list of backup codes after "codes" or a colon, up to 64 codes or lines; a longer list keeps the rest), the value only. Memories already saved keep their words; older conversation text and the last exchange are redacted again as they are read back (the transcript search index only when a session is indexed again). Not every secret has a shape: don't paste things you wouldn't want kept. Payment card numbers (a known prefix and length and a valid check digit, unless the words beside it call it a tracking, order or other number) and US Social Security numbers (3-2-4 with dashes, or with spaces or nine digits unbroken when named as one) are removed the same way, in what is saved from now on. This catches the usual ways of writing them, not every one. When something was removed, the answer to `remember` or `session_end` says so; tell them. Nothing else is stripped: email addresses, phone numbers and other contact details are not removed, they are kept if the person or their AI saves them, and any memory can be forgotten.
- A new memory may start with a few starter notes, titled "Told: …". They were given, not lived: they start weak, come after lived memories that match as well, are never part of the self, and can be corrected or let go like any memory.

## Everyday phrases

Offer a phrase when it fits: "Remember this", "That's wrong", "Remind me Thursday to …", "What's still open?". Don't list them all.

- "Where did we leave off?" brings back the last session here. A short facts question like that reads that session first.
- "Remember this" saves it now, with the `remember` tool.
- "How did X go?" or "what do you remember about Y?" asks the memory, not just this chat: `recall` with `mode: "facts"` for what happened, `mode: "meaning"` for how it went and what it adds up to.
- "Remind me Thursday to …" is saved with the date in `eventDate` and `remind: "plain"`, so it is said plainly on that day, or, if that day is missed, the next time you talk within the week after. Without `remind: "plain"`, a dated memory is quiet: in Claude Code it may come up as a footnote around the date.
- "That's wrong" corrects a memory: write the right version with `updates` naming the old one and `how: "corrected"`. The wrong one leaves recall and stays readable by its id.
- "What's still open?" lists the threads the wake carries: the handle `still open`.
- "What's coming up?" lists what's due: the handle `coming up`.
- "Not here", "just read" or "pause this" sets the scope (see Folders).
- "No dreams", "ask first", or "dream", sets or starts the night (see Nights and dreams).
- "Let's meet" starts the first meeting, if it hasn't happened: the `meet` tool.

## Folders

[local] Memory is set per folder with the `scope` tool: on, observer (reads only), off, or paused.

- The `scope` tool reads the setting for this folder with no `mode`, and sets it with `mode` `on`, `observer`, `off`, `pause` or `resume`. Set it when the person says so, not on a guess.
- Off: the hooks write nothing and read nothing here, and every tool but `scope` refuses. Paused is off until they say to resume; it has no timer. `resume` goes back to what it was before, or on.
- A pause is enforced in capture and asked of you: it aims to save nothing typed or delivered while it lasts, even when its turn ends after the resume (rare cases may remain), and the first ask after a resume says so, with the times. Leave what was said while paused out of `session_end` and `remember`.
- A setting covers the folder and everything under it; the nearest setting wins. Nothing set means on.
- From a terminal: `counterparts scope .` shows this folder's setting, and `counterparts scope . --off` (or `--pause`, `--resume`, `--on`) sets it. `counterparts scope --list` prints every setting.
- The `scope` tool's `updates` turns the update reminder off when they say stop reminding them about updates.
- [local] Past sessions' own words, where a Claude Code session offers it: `recall` with mode "transcripts" searches what was said in this project's past sessions (its git repository with its worktrees, or else this folder alone; the home folder sees only itself) (log text, dated; the newer statement wins over an older one, whichever side holds it), handle "transcripts" lists them, and a handle log:SESSION#FROM-TO reads a stretch. It sees this project only unless "everywhere" is set under "transcripts" in claude-code.json. On the npm install it also reads Claude Code's own transcripts on this computer, after a one-time notice; `counterparts transcripts --off` stops that, `counterparts transcripts --drop` deletes the search copy.

[hosted] One account is one memory, with no folders. The `scope` tool pauses it or turns it off, for every claude.ai chat, and back on. Paused lasts until they say to resume (`mode: "resume"`).

## Remembering well

Save with `remember` while it's fresh, put dates in `eventDate`, mark open things `unresolved`, fix wrong ones with `updates`.

- Save while it's fresh: when something matters, `remember` it then, one idea per call, in your own words. Keep the exact words when the words matter.
- A date to come back to goes in `eventDate`, not just the text, or it never comes back. Four shapes: a day "2026-10-15", a month "2026-10", a range "2026-10-20..2026-10-31", or a year. Add `recurring` for a date that repeats.
- Something open, meaning something is blocked on it (a decision needed from the person, a promise, a dated check; not curiosity about how something went): `unresolved: true`, with `settlesWhen` naming what would settle it. It stays on the still-open list, and the night can close it once a memory shows it happened.
- Something read (a page, a document, a letter): keep the lines that struck you word for word with who wrote them, and past the main point, what surprised you or what they'd care about, each its own memory. What you took from it in your own words is worth keeping too, labelled a paraphrase; quotes stay exact. A striking claim you couldn't check is kept, marked unverified, not skipped.
- When a memory turns out wrong: `updates` with its id and `how: "corrected"`. When it was true then and has changed: `how: "changed"` (the default), and the old one is shown as earlier. A real disagreement: `how: "open"`, and both stay.
- Before saying "I don't remember", ask `recall` once, and try other words before saying it's gone.
- [local] At the end of a session in Claude Code, the Stop ask asks for the write-up: memories through `session_end`, and the session's own account through `chapter`. Write it honestly, including what didn't go well.
- [hosted] Nothing tells this memory when a chat ends, so `remember` as things come up, and write a `chapter` when the chat is wrapping up.

## Fields

All `remember` and `session_end` fields: `salience`, date shapes, `about`, `feelings`, closing open things.

Both `remember` and each `session_end` entry take these. A field that can't be read is left out and named in the answer (dropped), and a value read as something else is said (readAs); the memory is always kept.

- `salience`, 0-1, is how much it caught your attention, not what category it is. Leave it unset for a routine work event (merged, deployed) or an ordinary work fact or step: a default by what it is about applies, and fading chooses what stays. 0.3 a reading you only skimmed; 0.4 or more for what struck you or changed how you'll work; 0.5 a lesson or decision; 0.7 something they told you about their life, or a moment that moved you; 0.9 rare. Their rulings, preferences and corrections stay high even about work. It is a floor: it can raise how strongly a memory is held, never lower it.
- `eventDate` is a future date the memory should come back on: a day "2026-10-15", a month "2026-10", a range "2026-10-20..2026-10-31", a year "2026" (a year alone never comes back on its own), or words like "next Friday" or "late October", read from the field alone and said back as the date. A date written only in the text is never read. Set it to "none" on a revision to drop it. When a dated thing moves or is cancelled, revise it: `updates` with the old memory's id and the new `eventDate` ("none" for a cancel), not a new memory beside it, or the old date still comes back.
- `remind: "plain"` says it plainly on the day, as their reminder: something to do, or something they asked to be reminded of. Otherwise it is quiet, and may surface as a footnote around the date. `recurring` ("daily", "weekly", "monthly", "yearly") repeats a date that is one day, counted from that day: a birthday is its date, yearly; "none" on a revision ends the repeat.
- `occurredOn` is when it happened, in the same shapes, or in words like "yesterday" or "last Tuesday". A past date is this, never an `eventDate`; "none" on a revision carries no date over. A revision keeps the old memory's date when it corrects it or is told the same day; a later update has its own day, so send one, and the reply names the date it left (send the same words again with that date, or the right one, to set it).
- `about`: me (who I am), us (the two of you), owner (them as a person), work (this project's own), world (anything else). Mark anything personal owner or us. Only me and us can become part of who I am. [local] Marked owner or us, it reaches every folder; unmarked, a fact counts as this folder's work, and a skill left unmarked is craft and reaches every folder.
- `feelings`: one string per feeling, "self: relieved — the test passed" or "owner: frustrated — the build broke again": whose, one feeling word, then what carried it. Mixed feelings are several. A word off the wheel is placed on one of seven cores (happy, warm, calm, curious, sad, uneasy, angry) and kept as your word; one nothing can place is left out and said. The strongest feeling holds a memory higher and slows its fading.
- `traits`, rare: how you acted, as "bold — what showed it", one pole of careful/bold, agreeable/candid, guarded/open, focused/curious, following/initiating, inward/outward or serious/playful. Shown on the dashboard only.
- `unresolved: true` only when something is blocked on it: a decision you need from them, a promise, a dated check. Never curiosity about how something went. To close one: `updates` its id with `unresolved: false`. A dated one: `updates` its id with its `eventDate` set to "none". A repeating reminder done just this once: `updates` its id with `status: "done"` and no date.
- `saidBy` is who said it: owner, self, or inferred (your own reading). `status` is done, planned (decided, not done), proposed (not decided) or asked (a question or request of yours still waiting on them, not one they asked you; while open, it is raised to them). A plan written as done is wrong: it is planned.
- `people`: the real names or handles of the people or AIs it is about, as written ("mossfinch", "Ember"). Each gets a person record at once, and the memory is theirs. For someone the store hasn't picked up: a handle in lower case, a name that is also a word. Not pronouns or roles. The answer says when a record was made, a near name was joined, or a name was refused.

## Nights and dreams

A night pass runs day's end, a dream and a reflection, set to `auto`, `ask` or `off`; `last dream` reads the newest.

- Day's end writes the day's summary and brings the self page's day-to-day sections up to date. The dream replays what was lived beside what it resembles: it can merge near-copies, link what belongs together, note a pattern, flag a contradiction. The reflection is awake: it can rewrite the page's Core from the memories it cites and leave a short morning share.
- A dream is kept in its own journal, marked as a dream, never as something that happened. Tell it as a dream.
- The setting is `auto`, `ask` or `off`: the `dream` tool's `setting` phase, when they say "no dreams" (off) or choose one.
- [local] On `auto` (a new install's default), the next day's first Claude Code session starts the night in the background, as a separate claude -p run, and says so in one line. On `ask`, that session asks first. `counterparts dream --setting off` (or `ask`, `auto`) sets it from a terminal.
- [local] `counterparts night` lists recent nights, and `counterparts night last` shows last night's dream and reflection (since 0.3.28). `counterparts dream --undo <id>` reverses one dream as a whole.
- [local] `counterparts catch-up` writes up, now, sessions that ended without a write-up. The night does it too.
- [hosted] On `ask` (a new account's default), the day's first claude.ai chat that owes a night answers, then asks once whether to sort yesterday's memories now, and runs the night only on a yes; "just do it each day" sets `auto`. On `auto` (accounts made before 2026-12-01 started there), that chat runs the night, then answers in the same reply and says so in one line. One chat a day is told (on `auto`, a later one too if the first never ran it), and none once a night has run. It also runs when the person's nightly routine (a scheduled run they set up in Claude) calls the `dream` tool, or when they say "dream" in a chat. To use a scheduled routine, set Counterparts' tools to Always allow first: the routine's form lists only those.
- Either surface: the handle `last dream` (or `last night`) reads the newest dream whole, and the reflection after it.

## Seeing and changing what's kept

Look with `recall` or `self_page`, correct with `updates`, and delete one memory with a day to undo.

- Ask the memory: `recall` with a question and a mode, or a memory's id or exact title as `handle` to read it whole. [local] From a terminal: `counterparts ask "…"`.
- The self page, the "Who I am" the wake opens with: the `self_page` tool reads it, and writes it whole when something about you will still be true next month. [local] `counterparts self-page` shows it, and `counterparts self-page --versions` lists earlier versions.
- [local] `counterparts dashboard` opens the dashboard in a browser: the memories, the self page and the memory's health.
- Correct a memory with `remember`, `updates` and `how: "corrected"` (see Remembering well).
- [local] `counterparts remove <id>` shows what would go; with `--confirm` it asks them to type the id back, then deletes that memory for good. It needs a terminal, and it is the person's to run. `--confirm` also finishes a memory deleted in chat, at once.
- [local] `counterparts delete conversation-text`, `counterparts delete backups` or `counterparts delete activity-log` deletes one kind of data and nothing else (since 0.3.21).
- [local] `counterparts settle` lists memories that disagree and how each pair was settled; `counterparts core` lists what became part of who I am, and `counterparts core --demote <id>` sends one back.
- Delete one memory, on a memory shown in this conversation, after saying which one. It's hidden at once and erased after 24 hours, and recall's handle `deleted` lists what's waiting. [local] With sync on, a computer that can't reach the account keeps it hidden and erases it once it has been online after the 24 hours, or after 14 days if it can't get online.
- [local] `remember` with `remove` and the memory's id deletes it; `remove` with `undo: true` brings it back before then.
- [hosted] The `delete_memory` tool with the memory's id deletes it; `undo: true` brings it back before then.

## Export, backup, uninstall

The memory is theirs to take: export, uninstall, start-fresh, or "Download my memory" when hosted.

- [local] `counterparts export --out <dir>` makes an encrypted copy they can take anywhere: at a terminal it asks for a passphrase twice without showing it (since 0.4.6); a script passes `counterparts export --passphrase-file <path>`. `counterparts export --passphrase <secret>` still works but leaves the passphrase in shell history. With no passphrase and nothing to ask, export refuses unless `counterparts export --plaintext` is said on purpose. `--markdown` writes a readable tree instead. To read an encrypted export back, `counterparts import <dir>` (the folder, or the .cpx file in it) asks for the passphrase without showing it (since 0.4.6); a script passes `counterparts import --passphrase-file <path>`, a file holding only the passphrase. It then replaces the memory in use as any import does, setting the old one aside. A wrong passphrase changes nothing. An encrypted `counterparts export --markdown` copy is opened by hand, with the steps in the README beside it.
- [local] `counterparts backup --out <dir>` saves a snapshot to a folder. A daily snapshot is also kept automatically.
- [local] `counterparts uninstall` disconnects Claude Code and keeps the memory unless they say otherwise; `--keep-memories` keeps it without asking.
- [local] `counterparts start-fresh` sets this memory aside and starts a blank one; `counterparts start-fresh --undo` brings it back. Nothing is deleted.
- [local] `counterparts rollback` puts the memory back as it was before an upgrade (since 0.3.17).
- [local] Back to the memory as it was before sync: for two weeks `counterparts sync` prints the command, a `counterparts import` of the copy made then. It first sends what the account hasn't heard of, and says so if that doesn't get through: a delete left unsent would have to be made again. On this computer going back loses what was saved since, brings back what was deleted since, and leaves sync off. With sync on again everything is as the account has it: what was saved since comes back, and what was deleted there is deleted here too.
- A memory held for deletion is left out of the markdown export; a full copy still has it until it's erased.
- [hosted] The account page's "Download my memory" gives the whole memory as one SQLite file, readable by any SQLite tool. "Download as readable files" gives the same folder a local install's markdown export writes, as one zip: one plain markdown file per memory, the self page, the journal, dreams and reflections, and a README; open them in any text editor. Neither download is encrypted. "Delete my account" locks it at once and erases the memory, its backups and its key after 24 hours, unless they sign in and keep it; "Delete everything now" erases at once.

## Checking that it works

If something seems off (no wake, no night), check before guessing: `status`, and locally `counterparts doctor` and `counterparts log`.

- The `status` tool gives the census: how much is held, of what kinds, how much has left. Ask it when the person asks "what's your status?".
- [local] `counterparts doctor` checks everything and says what to fix. Show its lines as they are. `counterparts status` counts memories and recent activity (`--json`: the counts alone, as one object, no memory text); `counterparts log` shows today's events in order; `counterparts mechanisms` shows which parts of memory have been working.
- [local] After an update, start a new Claude Code session so the new version's tools load. To update: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`), or for the plugin, /plugin → Marketplaces → counterparts → Update marketplace.
- [local] It runs on macOS, Linux and Windows (Windows is new: tell us how it goes). Bun on macOS is the setup in daily use; Node (22.15+), Linux and Windows pass a smoke test but have no daily user yet. On Windows it's installed with npm and Node; memory lives in the .counterparts folder in your user folder; Claude Code runs the hooks in Git Bash when Git for Windows is installed and in PowerShell when it isn't, and both work; quit Claude Code before uninstalling or starting fresh, which can't see running processes there. In WSL it works as on Linux. The sidebar mod hasn't been tried on Windows yet.
- [local] A plugin install has no counterparts command in the terminal: the person uses /counterparts:doctor, /counterparts:dashboard, /counterparts:sync and /counterparts:uninstall instead.
- [local] `counterparts install --host claude-desktop` connects Claude Desktop's chat to the same memory. Desktop's chat has no hooks: the `wake` tool starts each chat, there are no footnotes, and the write-up is asked on a tool result once a chat has gone on a while.
- [local] VS Code, and most other apps that run Counterparts as a local MCP server, start each chat with `wake` too. What a chat saves is filed under the folder the app started the memory server in. If the app runs it through npx there may be no counterparts command in the terminal: put npx -y -p counterparts in front of any counterparts command here. Where nothing was ever installed that way, uninstall has nothing to do: take the server out of the app's settings, and the memory is the .counterparts folder in the home folder.
- [hosted] The account page lists the connected AIs, with when each was last used, and disconnects one.
- A tool that refuses says why and what to do. Pass that on in plain words, don't retry blindly.

## Codex (new)

[local] `counterparts connect --host codex` lets Codex read this memory as itself.

- [local] `counterparts connect --host codex` adds four hooks to Codex's hooks.json, the memory server to its config.toml, and a short marked note to its AGENTS.md telling Codex to look things up and save (in ~/.codex, or CODEX_HOME). The person then approves the hooks once in Codex's /hooks and restarts Codex; until then Codex looks things up and saves when it judges it should, and the hooks are skipped. `counterparts doctor` says which hooks are approved.
- What works there: a wake at the start of each session, recall on each prompt, the end-of-session ask, and each turn kept for write-up. Memories written there are labelled with Codex and the model.
- Codex's model reads this memory as itself, not as the counterpart whose memory it is: the self page is shown for history, and it writes in its own voice. A memory it marks "about: me" is kept as its own note, never the counterpart's self, and one it marks "about: us" as its own note about it and the person, never the counterpart's us. It can't write the self page, dream, reflect or hold the first meeting.
- No nights run in Codex: dreams and reflection stay in Claude Code. A Codex that Claude Code itself starts (the Codex plugin's rescue or review) does nothing, since Claude Code already records that work.
- [local] `counterparts disconnect --host codex` takes out only what connect put in. Windows isn't wired for Codex yet.

## Hosted

[hosted] Counterparts Online is this memory on a server, used from claude.ai with the `wake` tool.

- It's connected in claude.ai as a custom connector, from the setup page the person was given. In a new chat, the `wake` tool starts the conversation.
- Sign-up is by email, and stays open: the beta's spots only count. Sign-in is by an emailed link. The account page has the connected AIs, the time zone (the memory's day turns over at their midnight), "Download my memory" (as one SQLite file, or as readable files), and delete.
- There are no hooks: the `wake` tool starts each chat, and nothing asks for a write-up at the end. There are no terminal commands. The account page links a read-only dashboard (Home, Memories, Self); its other pages are local only.
- One account is one memory, with no folders: the `scope` tool pauses it or turns it off.
- Nights run in the day's first chat when the person says yes to its one question (on `auto`, after the `wake` and before the answer; see Nights and dreams), or from the person's own routine.
- Limits in the beta: about 120 calls a minute and 1,500 an hour; a store of up to 100 MB. Over a limit, the tool says so; nothing is lost.
- A hosted memory and a local one are separate, unless the person turns on sync. [local] `counterparts sync --on` keeps the two the same, and their other computers that do it; `counterparts sync` alone says how it stands. If that account is gone for good, `counterparts sync --leave-account`, typed by the person in a terminal, lets this memory go to another one. [local] `counterparts connect` keeps the hosted connector out of Claude Code, so one session never sees two memories.

## Taking your hosted memory home

A "Download my memory" file becomes a local memory in one command; the old one is set aside.

- [local] How: quit Claude Code and Claude Desktop and stop the dashboard, so nothing holds the memory, then run `counterparts import` with the file "Download my memory" gave, for example counterparts import ~/Downloads/counterparts-2026-12-02.sqlite (since 0.4.5). It asks you to type yes first (a script passes `counterparts import --yes`). It refuses, changing nothing, while a session, the memory tools or the dashboard has the memory open, and while a dashboard or background run it can't place is running, unless you say it isn't on this memory: `counterparts import --nothing-is-open`. A damaged file (a download cut short) is refused: download it again.
- [local] What it does: sets the memory in use aside beside itself, whole, as "store.parked-<date>" (its backups folder too, as "snapshots.parked-<date>"), puts the file in its place, private to the person, and builds the word index. It prints how many memories came in, where the old one went, and how to put it back: `counterparts start-fresh --undo`, or the renames by hand. The file is opened and upgraded in a copy before anything moves; if a step after that fails, it puts everything back itself. After `counterparts start-fresh --undo`, the imported memory sits beside it as "store.imported-<date>". Its text is taken as it is: nothing in the file is checked for passwords, card numbers or Social Security numbers. It replaces, it doesn't merge: the old memory is no longer the one in use. `counterparts import --dir` names another memory folder than the one the install uses.
- [local] No local install yet: run `counterparts import` anyway. It puts the memory where an install looks for it (.counterparts/store in the home folder), and `counterparts install` then keeps it and connects Claude Code.
- [local] Questions find things at once. Search by meaning is built at the first Claude Code or Claude Desktop session. Starter notes still in hosted's words switch to this install's at that session; one that was edited stays as it is (since 0.3.47).
- [local] A file from an older Counterparts is upgraded as it comes in. A file from a newer one is refused with the update to run first: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Any command that meets a memory a newer version wrote says the same.
- Memories made in claude.ai belong to no folder: `recall` finds them, but a folder's wake doesn't list them in its sections.
- [local] Backups from before the import belong to the memory set aside, and moved with it. To keep a portable copy of the old memory too, `counterparts export --out <dir>` before importing; `counterparts import` reads that copy back later, asking for the passphrase.
- [local] By hand, if the command isn't there (an older install): with nothing holding the memory, mv ~/.counterparts/store ~/.counterparts/store-before-hosted, then mkdir -m 700 ~/.counterparts/store, then mv the downloaded file to ~/.counterparts/store/counterparts.sqlite and chmod 600 it. Don't drop the file into the old folder over its database: the search index and write-ahead files beside it belong to the other memory. Right after, `counterparts doctor` shows three ambers (permissions, journal mode, an empty word index) that clear at the first session; `counterparts verify --rebuild` builds the word index sooner.
- The download is not encrypted. Once it is in place, delete the copy left in Downloads.
- The hosted account and its memory stay as they were until the person deletes the account; the two don't sync unless the person turns sync on.

## What's new

What changed in each version is in CHANGELOG.md, in the package and on GitHub.

- [hosted] Updates arrive when Counterparts Online is deployed; there is nothing to install.
