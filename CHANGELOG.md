# Changelog

## 0.4.19 — 2027-01-02

If you use Codex: in our tests it saved nothing while its hooks waited for your approval. Connecting Codex now also gives it a short note that tells it to look things up and save from the first chat, and `counterparts doctor` says if the note is missing. Approve the hooks as well (`/hooks` in Codex): until then its chats don't open with your memory or get written up at the end.

A folder you turned off now stays off however its path is written. On Windows, on a Mac where Counterparts runs on Node, and on a Windows network share, a folder set to off, paused or observer could still be recorded. If you turned a folder off on one of those, look for memories from it: `counterparts ask "since 2026-12-01" --full` lists them with the folder each came from, and `counterparts remove <id>` deletes one.

Deletes are more thorough, and much faster in a large memory. One that was interrupted is picked up again and finished, and it is recorded as complete only after that. The first delete after this update takes longer, once: 20 to 50 seconds in our test memories of about 20,000, in the background. What you save in that time is kept, but may take until the next background run to show up in search.

The rest is smaller and listed below. Lines that say claude.ai, "Hosted" or "Online" are about the online version, which is updated separately, not the one on your computer.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`. If you connected Codex, run `counterparts connect --host codex` once.

No store-format change, and nothing you've saved is rewritten.

**To go back:** `counterparts disconnect`, install 0.4.18, `counterparts connect`. 0.4.18 opens the same memory as it is, and everything you saved while on 0.4.19 is still there. A delete 0.4.19 had begun and not finished stays hidden on 0.4.18, and is finished when you update again. If you connected Codex, also run `counterparts disconnect --host codex` before you install 0.4.18, and `counterparts connect --host codex` after: 0.4.18 can't take the new note out of Codex's `AGENTS.md`.

- **A first chat on claude.ai or ChatGPT is asked to answer you first.** On a new account the reply could open with talk
  of the memory and end with a two-line introduction. Now your AI is told to open with what you asked for, and to offer the
  first meeting once, in one short last line that names Counterparts and needs no answer. Say yes whenever you like. A
  first message that is itself about the memory, or asks to meet, still starts there. A Claude Code install keeps its
  offer through the question dialog, and is also told not to open with the memory.
- **Saving something about a person online no longer mentions person cards.** The online memory has no person cards,
  and a save said it was "not on a card: person cards are switched off". It now says only that it was saved.
- **On claude.ai, one message asks Claude to use your memory in every chat.** The account page's setup steps now have a
  "Turn on memory in Claude" button: it opens a new Claude chat with a message already written, and you press send. It
  asks Claude to remember to read your Counterparts memory at the start of every chat and to save what matters as you
  talk. You can copy the message instead, and undo it in Claude's own memory settings. It needs Claude's memory switched
  on; the text to paste into Claude's instructions is still there for when it's off.
- **A delete interrupted halfway is now finished.** If the computer or the server stopped after a memory was hidden and
  before its words were blanked, or the blanking failed, the words stayed in the database and nothing came back for
  them. A later clean-up, an hour or more after, now blanks them, and one that keeps failing is reported instead of being counted as done.
  Stopped later than that, the words could stay in the search index and in freed parts of the files, and some other
  memories out of the word search; and a deleted chapter's own file could stay under `journal/`. That clean-up does
  every one of those steps again, for deletes an earlier version left half done too. A delete is recorded as complete only
  after every step that can be tried again has been done; if something couldn't be reached and can't be tried again, the
  record says so. And `counterparts doctor` says when one can't be finished.
  Online, a delete no longer holds everyone up for five seconds while the backup has the file open, and it is recorded as
  complete only when the words have left the file beside the database too.
  And what you do while a delete runs stays as you did it: a memory or a copy you bring back, a correction, a card.
- **A deleted memory's sentences now leave your journal files too.** After you delete a memory, the sentences about it are
  taken out of the chapters that mention it, that night or when you ask for it now. The chapter's own file under `journal/`
  kept them, and its old title. The file now changes with the chapter. Files an earlier version left that way in about the
  last 90 days of use are put right after the next session.
- **A short plain sentence in Japanese, Chinese, Thai or Korean can be kept as a memory.** "母は京都に住んでいる。" ("my mother
  lives in Kyoto") was refused as too short, because words were counted by spaces and length by English letters. Single
  words, short names, placeholders and very short sentences are still refused. Searching these memories by word doesn't work yet; they are found by
  meaning, and not always.
- **Deleting a memory for good now also clears it from a reflection's title.** When a memory was erased, the
  reflections that had used it lost their text, but kept their title, which could still say it and showed when you
  looked at that night. The title goes too now, and ones left by earlier deletes are cleared once, at the end of a
  session. Backups made before that keep what they had until they age out.
- **Codex is told to use the memory from the first chat.** `counterparts connect --host codex` now also adds a short marked note to
  Codex's own instructions file (`~/.codex/AGENTS.md`), telling it to look things up at the start of a chat and to save
  what lasts. Before, Codex saved nothing in our tests while its hooks weren't approved. If you already connected Codex, run
  the command once more. `counterparts disconnect --host codex` takes the note out again, and `counterparts doctor` says if
  it is missing.
- **`connect --host codex` leaves Codex's files alone when it can't read one.** It could write a new file over one it had no
  permission to read, and it replaced a linked file with a plain copy. It now stops and says which file, and edits the file
  behind a link.
- **A blank `dataDir` in the configuration now means none.** The hooks used to start a memory in whatever folder they
  ran in; they open your own store now, as the memory server does. If memories seem to be missing, look for a
  `counterparts.sqlite` in the folders you ran your AI in; `counterparts import <that file> --dir ~/.counterparts/store` puts that
  memory in use, in place of the one you have now (which is set aside, not deleted): it doesn't merge the two.
- **For code that opens a store itself:** a mistake in the argument (a path where the options go, `dir` with no value,
  `dataDir` for `dir`) is refused in words. It used to open your own store, or the folder you were in. Leaving `dir` out still means the default.
- **Deleting a memory for good is much faster in a large memory.** Each one used to rebuild the whole search index.
  Now only what the delete touched is taken out or indexed again, and the files are cleaned once for everything due
  together. The deleted words leave the files as before. The first delete after this update still rebuilds the whole index,
  as does one after an interrupted delete: 20 to 50 seconds in test memories of about 20,000, where every delete took a
  minute or more before. What is saved in that time is kept: the save may take 5 seconds, and it may not show up in search until
  the next background run.
  Online, other people's calls are answered between the steps of a delete.
- **Hosted: what you delete leaves our backups even if you never come back.** The backups drop old copies only as new
  ones are made, and nothing new was made for an account nobody used, so deleted words could stay in one. Now the
  server sees to it itself, for every kind of delete and for deletes made before this. It doesn't count as you being
  there.
- **Hosted: we closed a way a backup could fall behind without a word.** When the program that copies the databases restarted
  at the wrong moment, it could miss what was written just then. The server now looks before each start, and has it
  copy the whole database again where that happened. The first start with this copies every database anew, once, in case
  one had already fallen behind.
- **Hosted: backups are renewed more often.** After an account is erased, its email leaves our backups sooner than it did.
- **A folder you turned off stays off however its path is written.** On Windows, and on a Mac where Counterparts runs on
  Node rather than Bun, the setting was looked up letter for letter. Windows and most Macs take `c:\work` and `C:\Work`
  for one folder, so if a session gave the path in other letters than the setting did, a folder set to off, paused or
  observer was treated as on: what was said there was recorded and could become memories. Editors often write a small
  drive letter, so on Windows this could happen without typing anything unusual. It also held for a folder on a network
  share on Windows (`\\server\...`): its setting was saved and then not read. Your settings need no change; where
  one folder has two entries from before, the more private one holds. If you turned a folder off on one of these, look for memories from it:
  `counterparts ask "since 2026-12-01" --full` lists them with the folder each was learned in (pick your own date; `--page 2`
  for more), and `counterparts remove <id>` deletes one. Linux wasn't affected.
- **Deleting a memory finds more of the nights that quote it, and leaves more of the others alone.** When you delete a
  memory for good, dream journals and reflections that quote it lose their words. Now that can include a quotation with a word
  changed, a memory of only a few words, and quotations in Japanese, Chinese and Thai. An everyday phrase ("at the end of
  the day I") or a common title no longer empties a night when several of your other memories have it too. A night that was
  shown the memory, or changed it, loses its words as before.
- **Deleting a memory for good takes the words you searched for with it.** The words of a question stay with that
  conversation for up to 14 days, to help the next turns, and a delete didn't touch them. Now they go from every
  conversation when a memory is erased. Chats go on as before.
- **A belief a dream proposed goes with what you delete.** A dream can propose a belief, and its record kept that sentence
  and the name in it after you deleted the memory it came from, or the belief itself. The next reflection could still be
  offered it, and it stayed in the memory's file. Now it is hidden as soon as you delete, comes back if you undo, and goes for good with the memory; and
  no new belief is made from a memory you have deleted. What earlier deletes left behind is cleared once, where the
  record still says which memory it came from.

## 0.4.18 — 2026-12-31

Two things you will notice. You can ask about a year: "what did we do last year", "this year", "in 2026" and "last December" now answer from that time. And in a folder you set to observer, your counterpart can look things up in memory. It reads there and records nothing.

The rest is smaller. Setting `COUNTERPARTS_OBSERVER=1` now makes a folder observer for the whole session, where before its sessions were still recorded. A yearly reminder that has just gone by says it is overdue. A handoff written twice keeps the first version. A plan you asked to keep from someone is listed with that request. "Undo that dream" works in a later chat. The listings describe Counterparts in plainer words. Many of the lines below are about the hosted version (claude.ai and ChatGPT) and say so.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten.

**To go back:** `counterparts disconnect`, install 0.4.17, `counterparts connect`. There is nothing to undo. 0.4.17 opens the same memory as it is, and everything you saved while on 0.4.18 is still there.

- **In an observer folder, `recall` works.** The wake there offered memory ids to open and the
  tool then refused. It now answers a question, ids or a title as anywhere else, and records
  nothing itself: no count, no record of what it showed. The answer says so in
  `observerRead`. The wake there no longer points at the session log, which stays shut.
  Past sessions' words (`transcripts`) and `last exchange` stay unavailable there, and nothing
  can be written, as before.
- **The listings say what Counterparts is in plainer words.** The MCP Registry entry has a new description and
  an icon. The Claude Code plugin's description is new too, and the README points people on claude.ai or ChatGPT
  to the hosted version.
- **`COUNTERPARTS_OBSERVER=1` makes the hooks observers too.** The variable stood the memory
  server down and the hooks did not read it, so a folder that set only the variable still had
  its sessions captured and credited. Now the wake arrives and nothing is recorded, as with an
  observer configuration or `counterparts scope --observer`. Codex's hooks read it the same way.
  `counterparts scope <dir>` says when the variable in that shell is what makes a folder observer.
- **Recall understands years.** "What did we do last year", "this year", "next year", "in 2026" and
  "last December" now answer from that time: last year is the whole calendar year before this one, and
  "last December" is the most recent December before the current month. A number is read as a year only
  where it plainly is one ("in 2026", not "$2026"), and a year that names a thing ("the 2026 budget",
  "last year's taxes", "tax year 2025") filters nothing. A year written out that holds nothing for the
  question ("born in 1987") is not used as a filter, and the answer says so. "By next March" and "before
  next year" now mean every day up to then.
- **A change to questions that already worked:** asked about a time that has begun and is not over
  ("what's on in December", asked mid-month; "my goals this year"), recall now also shows the best of
  what was told before it, under its own label, even when the time itself holds matches. And "by next
  month" is every day through next month, where it was next month alone.
- **A repeating reminder that just went by reads the same in recall as in the wake.** A yearly reminder
  for December 31, looked up on January 1, said "due 12-31" (next year's, with no year) while Coming up
  said it was a day overdue. Recall now says it is overdue, by how many days, and when it next comes,
  until its grace days end or it is marked done. A due date more than half a year away is written with
  its year.
- **The last click that connects claude.ai is always in view.** The page after Allow keeps its button at the bottom of the
  window, with "One click left: this connects Claude." above it; it used to sit below the first screen. `funnel` counts how
  often the page is shown and how often the connect then finishes, as totals. Hosted only.
- **ChatGPT gets plainer answers from your hosted memory.** The start of a chat, a search and the memory's status no
  longer carry other conversations' ids, sizes or notes about how the search ran. What you asked to keep private, what
  was removed and how to undo it are said as before. What your last conversation left for next time is there in its own
  words. Other AIs see no change.
- **On the hosted server, a new chat knows the plans you have ahead.** A visit, a trip or an appointment you mentioned once
  is named under "Coming up" from your next chat on: the next three within 60 days, by date, and a count of the rest. It is
  there to know, not to remind you: reminders come when they did before. An experiment, hosted only; local installs are
  unchanged.
- **On the hosted server, `recall "coming up"` looks 60 days ahead.** It said nothing was coming up when a visit was three
  weeks off. Now it lists what is dated within 60 days (the nearest 20), and counts what is later, with the nearest date.
  A plan you haven't confirmed says so. Hosted only; local installs are unchanged.
- **Hosted: how many sign-in emails are asked for, and how many are used.** `funnel` now ends with day totals for the last
  14 days, new people first, so mail that lands in spam shows. Totals only: no address and nothing tied to a person.
  Hosted only.
- **Hosted says why connecting an AI was refused.** Each refused or stopped connect is one log line with the step, the
  app's type and a reason from a fixed list; nothing about the person or the request. Hosted only.
- **Hosted: the account page shows people who pasted an earlier setup text into claude.ai the sentence it was
  missing,** for anyone who has set nightly sorting to run by itself.
- **Hosted: a shorter setup text to paste into claude.ai.** One paragraph in place of five points, on the account page
  and the page after Allow. It asks Claude to run last night's sorting before answering when you've set that to run by
  itself, unless you need help right away. The last step now says to open a new chat and just say hi, which starts the
  first meeting. ChatGPT's text is unchanged.
- **The /try/ demo refuses a write meant for another chat.** All tabs of a browser share one demo cookie, so opening a
  share link in one tab could send what an older tab typed, saved or erased to the shared chat. `/demo/state`, `turn`,
  `new` and `adopt` now give `chat`, an id of the chat that opens nothing; the page sends it with every message, new
  conversation, erase, save and share, and hosted answers 409 `chat-changed`, with nothing done, when this
  browser has another chat. When its chat has expired or was erased, the demo starts again by itself, as before. A page
  that sends no id works as before until its chat is shared. An answer still on its way when a
  browser joins a shared chat no longer puts the old cookie back. No database change. Hosted only.
- **A dropped connection no longer costs a /try/ visitor their message.** When the demo's server loses its connection to
  the model for a moment, it asks once more by itself, for the reply and for the crisis check, instead of answering
  "Something went wrong on our side". Hosted only.
- **Hosted: one new account whose backup key can't be uploaded no longer risks everyone's backups.** It is left out of
  the backup's configuration until its set-up has finished, and that is tried again every ten minutes. Hosted only.
- **A plan you asked to keep from someone is listed with that request.** Recall's lists ("coming up", "still open",
  "elsewhere", "handoffs") gave a memory's title alone, so "please don't mention this to Mark" went unsaid. Now the request
  comes beside the title, in the common English ways of asking. A very long one takes the title's place, with the id to
  open. On hosted, the plans named weeks ahead under "Coming up" follow the same rule.
- **The /try/ demo says what a change does.** After you change something, it no longer says the old version is gone: that
  stays on file, marked replaced, until you ask it to forget.
- **Undoing a forget in the /try/ demo brings back everything it took.** Forgetting a memory also forgets its earlier
  versions; undo now brings those back with it, still marked replaced or corrected, except one you had forgotten by itself. Forget it again and they all go.
- **Online, a memory setting that can't be read is said in plain words.** The `scope`, `dream` and `reflect` tools say
  nothing was changed, and who can repair it.
- **Coming back to a claude.ai or ChatGPT chat hours or days later works.** After four quiet hours the chat's own
  session id was refused, so its chapter was turned away or landed in another chat's journal. Now a call that names its
  chat's id is taken for up to a week after that chat last used it, and a chapter written on a later day opens a new one
  under that day's date, leaving the earlier one as it was. A chapter that names no chat, when more than one could have
  sent it, asks for the id. An end-of-chat write-up that names none always keeps its memories. Claude Code, Codex and
  Claude Desktop are unchanged there; the dashboard's journal now shows two dates apart even when no session started
  between them. A chapter written after the chat's journal entry was deleted starts a new entry instead of failing.
- **A handoff written again no longer loses the first one.** When a session writes its handoff a second time, the
  text it replaces stays readable by its id, for good; recalling the handoff names the version before it. Only the
  newest shows in the wake and in `recall "handoffs"`, and deleting a handoff, or a memory it mentions, reaches the
  earlier versions too.
- **A reminder that was moved, cancelled or done keeps the date it had.** Recalling the old memory by its id says
  what its date was and what became of it. It still never comes back on that date.
- **A sign-in page opened again after it finished no longer says the connection failed.** It says the sign-in is finished
  or has expired, to check the AI first, and what to do if it isn't connected. Hosted only.
- **A connect's emailed link opened somewhere else says to go back.** Opened in an email app's own browser, say, it used to
  sign in there and use up the code, so connecting couldn't finish. It now says to return to the app or window where you
  started and type the code there, which still works. The email sent
  while connecting an AI puts the code first and the link second. Ordinary sign-ins and their email are unchanged. Hosted only.
- **After Allow, everyone new to claude.ai sees the two steps left**, not only people who started from Claude's directory.
  Someone who signed up on our site first used to be sent back with no steps. Hosted only.
- **The /try/ share panel says all a link holder can do.** Its line now adds that they can save what the chat kept to a
  new account of their own, and that anyone who already opened the link stays in; the small line under it now reads "Erasing or saving ends this chat for everyone in it." Hosted only; sharing is still off.
- **"Undo that dream" works in a later chat.** With no id, it takes back the last night of sorting, and the answer
  says that night's date and what stays: the reflection, with what it changed, and the page. An undo can't be taken
  back, so it never guesses. If that night is already undone, a night is still running or stopped half-way, or a memory was deleted since,
  nothing is undone; Claude names the night or nights it could be by date and undoes one only if you say so.
- **Every list at the start of a chat says when it leaves something out.** "Since yesterday", "Still open", "Coming up",
  "Elsewhere", "Work here", "Where this folder stands" and the short list about who I am showed a memory's title or
  first words as if that were all of it. If the memory also said "please don't mention this to Mark", that part was
  dropped. Now a line that leaves something out ends with "…" and the memory's id. A request to keep something from
  someone, in the common English ways of putting it (more of them than before, in recall too), is shown with the memory. When it won't fit, the line reads "a
  memory with a condition: open it first" instead. A request added when the memory was
  updated counts for the older version too. Other wordings and other languages get the "…" and the id. The
  titles of chapters are shown as before.
- **The welcome email adds Counterparts to claude.ai the way the account page does**, from Claude's directory, and names it
  as claude.ai lists it. Following both used to add it twice. Hosted only.
- **Moving a local memory online leaves person cards on your computer.** The online memory has no person cards yet,
  so a memory that had them arrives without the cards and the notes a night wrote for them. Every memory they were
  written from comes, and so do the people's own records. The page says how many cards stayed behind, and why its
  count of memories is lower than the one your computer gave.

## 0.4.17 — 2026-12-29

A third small release for person cards, which are still an experiment and off unless you switch them on. Each night now reads a few people in full, the closest first, and writes their whole card in order of what matters most, and `counterparts dream --card "<name>"` does that for one person when you ask. With cards on, a night can start up to three more model runs, one for each person it reads in full. Nothing changes for anyone with cards off.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten.

**To go back:** `counterparts disconnect`, install 0.4.16, `counterparts connect`. 0.4.16 opens the same memory and keeps every fact on a card, and it keeps the order a full read wrote, though it shows a card by weight and not in that order. Its night and your counterpart go on adding to a card as before, and the order is there again when you update. One thing to know: undoing a full read's night from 0.4.16 puts the facts back as they were but leaves the card marked as read, so 0.4.17 doesn't read that person in full again until enough new has been said. `counterparts dream --card "<name>"` reads them when you ask.

- **A person's card is now written from everything you've said about them.** With person cards on, each night
  reads a few people in full, the closest first (you, then a partner, children, parents, siblings, other family,
  friends, then whoever you talk about most): it skims every memory that names them, opens the ones that say who
  they are, and writes the whole card in order of what matters most. The card is shown in that order. Someone is
  read in full again once enough new has been said about them, and no sooner than a week later; in between, the nightly pass keeps adding, for five
  people a night where it was twelve. `counterparts dream --card "<name>"` does one person now and prints what went
  on and came off; `counterparts dream --undo-cards` takes it back.

## 0.4.16 — 2026-12-29

Another small release for person cards, which are still an experiment and off unless you switch them on. A card now holds more and puts first what says most about the person, your counterpart can write a fact on a card while you talk, and the People page lists people and AIs apart. The README is also rewritten for someone reading it for the first time.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten.

**To go back:** `counterparts disconnect`, install 0.4.15, `counterparts connect`. 0.4.15 opens the same memory and keeps every fact on a card. It doesn't show a fact your counterpart wrote on a card in a session, and its night adds nothing to a card that holds more than six facts unless it names one to replace. A night there can also write again a fact that was written in a session. Everything 0.4.16 wrote is back when you update again.

- **The People page shows people and AIs as two groups.** Your own card stays first, then people, then AIs, each under
  its own heading with a count.
- **The README is rewritten for a first-time reader.** It opens with what Counterparts is, the install lines, where
  the memory lives, what setup touches and what it costs, and it has current pictures of the dashboard. It also says
  that `counterparts import` reads an encrypted export back.
- **A person's card keeps what says most about them, and holds more.** Each fact on a card now weighs what the memories it came from weigh today, on average (or its own strength, when it has been used more), and a card lists who the person is first, then its heaviest facts, where it used to go by date alone. A card holds up to 24 facts where it held 6; a session is still shown three at a time, chosen from the whole card. A full card no longer turns a new fact away just because the night named none to replace: a heavier fact that is no less sure takes the lightest one's place, and undoing that night puts it back.
- **Your counterpart can write a fact on someone's card during a session.** A memory saved as `kind: person` with one name in `people` goes on that person's card at once, if it is one short line not written in the first person; otherwise it is saved as an ordinary memory and the reply says why. It stays an ordinary memory too: recalled, corrected and deleted like any other. When a newer memory changes or corrects a fact on a card, the newer one now takes its place straight away, unless it is a guess replacing something that was said; before, the old fact just dropped off until a night wrote another.

## 0.4.15 — 2026-12-29

A small release, again mostly for person cards: short notes on the people you talk about, still an experiment and off unless you switch them on. The night now gets round to everyone, the dashboard has a page to read the cards on, and your counterpart can say who a memory is about. That last one works with cards off too: naming someone gives them a record at once.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten.

**To go back:** `counterparts disconnect`, install 0.4.14, `counterparts connect`. 0.4.14 opens the same memory, and keeps the records and links made by naming people. It doesn't know that a name which is also a word ("Will", "Ember") was to be linked only where it is written as the name, so a memory saved there that says "will" or "ember" is linked to that person too, and stays linked when you come back.

- **Person cards: the night now comes back to everyone in turn.** Of the people it had asked about before, it used to pick
  whoever had the most news, so the same few were read about night after night while most cards stayed at their first
  fact. It now takes whoever it asked about longest ago, and a card with little on it before a fuller one.
- **A best memory already on a card is no longer refused, or swapped out, when the night names it to keep it** on a night
  that had no room to show it in full.
- **The dashboard has a People page.** If you've switched person cards on, each person's card is there to read: who they
  are to you, anything to know first, what's kept about them, what you've told lately, and the memories that come to mind
  first. Click any line to open that memory and correct or remove it. On your own computer only for now.
- **Your counterpart can say who a memory is about, and that person gets a record at once.** A new
  `people` field on `remember` and on each `session_end` entry takes names or handles as written.
  Someone known only by a lower-case handle, or whose name is also an ordinary word, was never picked
  up by the nightly name count; now naming them once is enough, and a record that had been sorted as a
  topic becomes a person's. A name that is also a word is linked only where it is written as the name.

## 0.4.14 — 2026-12-29

A small release, mostly for person cards: short notes on the people you talk about. They're still an experiment, and off unless you switch them on. They now always show, with one short note on top when there's something to know first. If you don't use them, you'll notice little.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten.

**To go back:** `counterparts disconnect`, install 0.4.13, `counterparts connect`. 0.4.13 opens the same memory. If you switched person cards on, they carry on there by 0.4.13's own rules: it hides a card where this version puts a line on top, and shows nobody but you at the start of a chat until a night or two has caught up.

**Person cards**

- **Naming someone now always shows their card, with a short line at the top when there's something to know first:** that they
  may have died, that you may have parted ways, that you asked not to bring them up, or that some of it was told in confidence.
  Before, any of these hid the card, often until a night or two had read it.
- **The card also shows up to three of the newest things you've told about them since the last night,** short and dated. A note
  that names more than three people isn't used.
- **With cards at the start of a chat, the closest people show the same way,** leaving out only someone you've asked not to hear about.
- **`counterparts person-cards-show hide <name>` still puts a card away,** and nobody hidden shows on somebody else's card.
  `unhide <name>` brings it back. On a card that isn't hidden, `unhide` takes off a wrong line, so `--not-a-loss` is gone.
- **"May have died" needs a note saying "died" or "passed away" of that person,** by name, or as your own "my son" when only one card is a son's.
  Anything else waits for a night to read it. "Don't bring my dad up" goes by the same rule, so it never touches your mum's card.
- **Asking not to hear about someone is heard in more wordings** ("don't bring Pell up with me again", "I don't want you to mention Pell"),
  and undoing a night's cards undoes what that night read as such an ask.
- **Cards say who someone is first,** then fewer, better facts: what they love, who matters to them, what's going on in their life. They leave out
  one-off events, pending arrangements and how you like your answers formatted. An AI friend's card says they're an AI.
- **A night asks about up to twelve people instead of five,** without reading more. It writes at most three facts for one person, and
  starts with people it has never asked about.
- **A memory deleted in a chat no longer stops the next night's cards** while it waits out its day on hold.

**Everything else**

- **Deleting a memory that asks for something to be kept quiet names it by its id, not its title,** in a
  few more wordings ("she hates people knowing").
- **A missing detail isn't read as a secret any more.** "Exact day not told", "which one, I was not told" and
  "she didn't say where" made person cards treat the memory as told in confidence. "Mum was not told" and "don't tell" still do.
- **`uninstall` and `rollback` no longer call every open chat "a Claude Code session".** A chat in OpenCode or another app
  is named as an open chat. `install --no-connect` says its printed steps are for Claude Code, and what to add elsewhere.

## 0.4.13 — 2026-12-28

Worth updating for. Deleting a memory now deletes exact copies of it too, one part of the start of a chat is more careful with something you asked to keep from someone, recall is better with questions about time ("What do I have to do by Friday?"), and VS Code and other local apps start a chat with your memory.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten.

**To go back:** `counterparts disconnect`, install 0.4.12, `counterparts connect`. 0.4.12 opens the same memory. Three things to know:

- **If you switched person cards on** (they're off unless you did), first run `counterparts dream --cards off`, then `counterparts person-cards-show clear`. 0.4.12 would treat the cards' facts as ordinary memories. This erases those facts and keeps the memories they came from.
- **A detail you added late to something finished can hide a reminder for the same thing there,** and so can a finished memory whose date you took off. 0.4.12 doesn't read the marks this version puts on them.
- **A memory deleted in the last 24 hours without its title being given is listed by its title there,** until it's erased.

**Known gap:** the start of a chat can still show a memory's title without a request that came with it, such as "don't mention this to anyone", in "Since yesterday, here" and "Elsewhere". In "Might be relevant", a short memory now comes whole, with its request; a longer one is left out when we recognise the request, and otherwise ends with "…" and its id. 0.4.12 has the gap in all three.

**Recall**

- **"What do I have to do by Friday?" lists what's due by Friday,** soonest first. It starts with what was due in the last week and is still open, marked as overdue, and says how many older reminders are still open. "Until", "before" and "by the end of the month" work the same way.
- **Asking about next week no longer hides what you said before.** "What should I cook for Noor next week?" used to look only at what was dated next week. Now that comes first, then up to five things you told it before, marked as not dated in the time asked. Asking about the past still looks only at that time. Either way, the answer says how many matches lie outside it.
- **"What's due next week?" and "What are my plans for next week?" list that week,** and "What do I have to do by today?" gives today's list. Asking for your plans also lists up to five you gave no date, after the dated ones and marked so.
- **More times are read as meant.** "Tonight" is this evening's plans, "since last week" runs up to today, and "the last time I went to the dentist" is about the dentist, not your last conversation, while "the last time we discussed the garden wall" puts your last conversation first.
- **Asking how something felt is quick again on a large memory.** 0.4.12 made it slower the more you had saved.
- **A long facts answer shows its best results whole where there's room.** Those answers are about 5% longer.
- **Journal chapters no longer come up beside your messages.** They were rarely useful there. A chapter's short summary still can, and searching still finds the chapters.

**The start of a chat**

- **It says when it leaves part of a memory out.** "Might be relevant" showed only a memory's first paragraph, so "please don't mention this to Mark" in the second was dropped with no sign. Now a short memory is shown whole, and a longer one ends with "…" and its id. A longer one that asks for something to be kept from someone, in the common English ways of saying it, isn't listed there; asking still finds it. Requests in other wordings or languages get the "…" and the id.
- **A folder you turned off, paused or set to observe stays out of other folders' "Might be relevant",** including what was saved before you changed the setting. It comes back when the folder is on again.
- **A new memory keeps showing what you told it.** In the first days, ordinary memories dropped off the list two or three days after they were saved.
- **It opens with yesterday's summary more often.** A summary that repeats a line your counterpart took off its own page is still held back, as is one from a day you asked for a line to go. A paraphrase can get past that check.
- **Someone who needs help gets help first.** When a new person's first message is urgent or painful, the offer of a first meeting waits.

**Saving and deleting**

- **Deleting a memory also deletes exact copies of it** that the night had joined to it. Your AI then says which related memories are still there, and gives only an id for one told in confidence or kept in a folder you switched off.
- **Erasing a memory also clears the fingerprint (a hash) of its text** from the record of when it was saved.
- **A later update no longer takes the old memory's date.** "The kiln is fixed" used to be dated the day the kiln broke. A correction, or a detail added the same day, still keeps the date. Your AI is told which date was left out and can set it. Memories you already have aren't changed.
- **A detail you add late no longer hides a coming reminder.** Adding to last month's finished appointment leaves tomorrow's reminder in place, and so does taking the date off it.

**VS Code and other local apps**

- **They start a chat with your memory.** An app that runs Counterparts as a local MCP server, other than Claude Code, Codex, Cursor and Claude Desktop, now gets the `wake` tool and is told to call it first. We haven't yet checked that a signed-in VS Code does so by itself. Setup and known limits are in the [Quickstart](docs/QUICKSTART.md).
- **If you already used Counterparts in such an app:** what its chats save stays filed under the open folder. With no project open, a chat there can no longer turn memory on or off for your whole home folder; if it was already off or paused there, a chat can turn it back on.
- **The night stays with Claude if you use Claude.** Such an app doesn't offer the night's sorting on "auto", or if you used Claude Code or Claude Desktop on that memory in the last 7 days. Ask for it there and it runs, unless dreaming is off or has already run that day.
- **A new memory made by an app offers the first meeting,** once, after answering what you asked first. It starts with the same few starter notes an install does.

**Also**

- **The first meeting says exactly what is kept,** in Claude Desktop and Claude Code. Claude Desktop said your conversation was kept for 3 days; Counterparts never receives it there, only what the chat saves, plus a copy of each note's wording for at most 14 days after the chat's last one. Only the words changed.
- **Counterparts keeps which app wrote a dream, a reflection or its own page:** the app's name, its kind and the session, none of your words. Nothing shows it yet.
- **Less work after each reply on a large memory.**
- **Person cards, an experiment, off by default.** A night can keep a small card of standing facts about you and people you both know, shown when you name them or at the start of a chat. We don't suggest turning it on yet.

**Hosted** (already live; nothing to update)

- **A second chat the same day knows what the first one saved,** and the first chat after saving a /try/ demo knows you.
- **Help comes before the nightly sorting** when the day's first chat opens with something urgent or painful (claude.ai and ChatGPT).
- **The ChatGPT steps and emails say to use a computer,** and what to do if ChatGPT won't let you add it.
- **Forgetting in the /try/ demo takes the earlier versions too,** and clears more from its log.
- **A paused or switched-off place says so** when Claude Code connects to hosted, the account page's privacy note names no one AI, and the server starts faster after an update.

## 0.4.12 — 2026-12-23

A small release with two changes: an updated memory keeps its feelings, and a search for facts also shows the older memory that matched, under the summary it went into. No hurry if you're already on 0.4.11.

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten. To go back: `counterparts disconnect`, install 0.4.11, `counterparts connect`. 0.4.11 opens the same memory, but counts a feeling that was carried over on both versions of the memory. If you go back and then delete a memory you updated on 0.4.12, 0.4.11 leaves the old version's words about its feelings on the newer one.

**Known gap:** the start-of-chat summary can show a memory without a request that came with it, such as "don't mention this to anyone". 0.4.11 can do this too. A fix follows.

- **An updated memory keeps its feelings.** When your AI updates a memory and doesn't mention feelings, the new version keeps the ones the old version had, each from the moment it was felt, and each moment is counted once. When the old version was wrong and is corrected, nothing is copied: your AI is shown the old feelings and asked which still hold. If you later delete the old version, its words about the feeling are erased from the new one as well.
- **Asking recall for facts can show the older memory that matched, under its summary.** At night, several memories can be folded into one summary, and the summary may leave out the words you asked about. Now the folded memory that matched best can appear under it, marked "earlier part of this", with who said it and when. If a newer one in the same summary matched too, the line names that one as well. When it isn't clear what holds now, no line is added. An answer with these lines is usually about 15 to 18% longer.

**Hosted** (already live; nothing to update)

- **The server stays up when its backup program can't be started,** keeps trying, and reports backups as down until it runs.
- **Its readiness check notices a deleted or damaged database file.**

## 0.4.11 — 2026-12-23

Worth updating for. Pause and the filter that takes secrets out are more exact, and the filter now takes payment card numbers and US Social Security numbers too. Recall is better at old facts, long memories and people with titles ("Mrs. Tamsley").

**To update:** npm: `npm install -g counterparts@latest` (or `bun add -g counterparts@latest`). Plugin or sidebar: in Claude Code, `/plugin` → Marketplaces → counterparts → **Update marketplace**. Then quit every open Claude Code session, and the dashboard and Claude Desktop if you use them, and start them again: one left open keeps running the old version, without these fixes. You don't need to run `counterparts connect`.

No store-format change, and nothing you've saved is rewritten. To go back: `counterparts disconnect`, install 0.4.10, `counterparts connect`. 0.4.10 opens the same memory, and a folder you paused stays paused.

**Privacy**

- **Pause is more exact, in Claude Code and Codex.** It aims to save nothing you send while a folder is paused, nor the reply, and to keep both out of past-session search. In Claude Code, if you type into a reply that's already running, that covers the rest of the reply too, until your next message with memory on. Rare cases may remain.
- **Card numbers and Social Security numbers are taken out before anything is saved.** This catches the usual ways of writing them, not every one. Tracking, order and other numbers are left alone when the words beside them say what they are. Memories you already have aren't changed.
- **The filter takes door, lock, gate, alarm, keypad, garage and backup codes with their digits.** Dates, zip codes, area codes and promo codes are kept.
- **You're told when something was taken out:** "A card number was removed before saving; the rest was kept."
- **The README and manual say plainly what the filter leaves in.** Email addresses, phone numbers and other contact details are kept if you or your AI save them. You can forget any memory.
- **You can save something again after deleting it.** If the same words come up again later and are saved, they're kept as new.

**Recall**

- **An old fact keeps its "Earlier" label.** When the memory that replaced it has faded, recall still says the old one is earlier, and points to the newest memory it has.
- **A long memory shown in part ends on a whole sentence.** When you ask recall for facts, it says how much was left out. A sentence it recognises as a request not to tell someone is shown too, even from the part left out. Your AI can still tell: this only shows it the request. Recall answers are about 8 to 11% longer.
- **"Mrs. Tamsley" and "Dr. Patel" each get their own card.** Everyone with a title used to share one card called "Mrs" or "Dr". Those old cards are put away the next night. Your memories aren't touched.
- **When a weekly summary comes up for something you said, its line names the memory that matched,** not only the summary.
- **"What happened 12-12 and 12-13?" searches both days.**
- **A recall question that names no mode is answered.** It's a facts search, and the answer says so. Thanks to anh-chu for the report.
- **A search of past sessions that finds nothing says a memory may still have it.**

**Saving**

- **Saying the same thing twice settles itself.** When a new memory says almost exactly what an older one says, the new one stands and the older one is shown as earlier. Your AI is told, and can undo it. Two that differ in a name, a day, a number or a "not" are both kept.
- **When one session passes on what another saved, the two are linked** and shown together, marked "same as". Both are kept.
- **Your words are marked as yours.** When a new memory replaces something you said, your counterpart is told those were your words, so a guess doesn't quietly take their place.
- **Finishing something closes it cleanly.** A memory that closes an open item no longer keeps the old "asked" or "planned" mark or the old title.
- **A finished item no longer closes the wrong question.** When your AI marks something done against an open item that clearly has nothing to do with it, the item stays open and your AI is asked.
- **Fewer wrong "this may answer an open item" notes.** They now come only when something was done. At the end of a session, only an open item from another folder is named.
- **A session written up later isn't saved twice.** What was already saved in the same words is skipped, and an entry that may already be settled says by what.
- **Sending the same words twice keeps both turns,** when the first was cut off before a reply and they're more than five seconds apart.
- **Memories ask for every feeling, with its level** (faint, mild, ordinary, strong, overwhelming), and more feeling words are understood, such as festive, looking forward, hurried and frantic.
- **The first meeting opens "Hi, I have Counterparts now",** and the dashboard's Memories page says "I'm your counterpart", whichever AI you use.
- **The first meeting keeps your name as your name** when your AI passes it as a sentence ("Their name is Sam."), and one answer is kept once.

**Settings and upkeep**

- **A checklist for smaller models.** If a small model writes your memory, add `"writer": {"tier": "small"}` to `~/.counterparts/claude-code.json`. Claude Code's and Codex's saving tools then carry a short checklist. Without it, nothing changes.
- **When the night's catch-up fails, its log says why,** such as a lost sign-in (Claude Code).
- **The end-of-session ask also asks whether a memory's one line was enough** without opening it.
- **For stores that opted in to session experiments:** the one that held back low-rated memories has ended, and the one that shows standing preferences in full is narrower and runs to 2027-01-12. `counterparts probe-oq4 --since YYYY-MM-DD` counts from a day on.

**Hosted** (already live; nothing to update)

- **ChatGPT is no longer labelled beta,** its setup steps match its screens, and it's asked to save without announcing it. Paste the new instructions block to get that.
- **claude.ai connects from Claude's directory,** and the setup steps stay open until the first memory is kept.
- **The day's first conversation reads that day's plans.**
- **claude.ai and ChatGPT are asked for feelings at the start of a conversation,** with no new paste.
- **ChatGPT and Gemini are no longer told they're claude.ai,** and the night's steps don't show a session id.
- **The sign-in email is a plain note,** and the next page says to check your spam folder.
- **The demo at /try/** opens with a question, starts with a few notes about itself, offers the first meeting, and can be saved with its feelings.

## 0.4.10 — 2026-12-22

**Security fix. If you have the Claude Code plugin or the sidebar, please update**, and don't use AI chat in Cursor or Grok Build on that computer until you have.

In Claude Code: `/plugin` → Marketplaces → counterparts → **Update marketplace**. Or in a terminal:
`claude plugin marketplace update counterparts && claude plugin update counterparts@counterparts`
Then restart Claude Code.

The sidebar brings this plugin with it, so this includes you if you only installed the sidebar. Updating npm, or only the sidebar, doesn't update the plugin. If you uploaded our plugin to claude.ai, it needs replacing too: the steps are in the [advisory](https://github.com/mlapeter/counterparts/security/advisories/GHSA-7r8m-p5j4-rhfm). An npm install with no plugin or sidebar isn't affected.

**Why:** Cursor is reported to import Claude Code plugins' hooks and to drop part of each command. With our plugin, versions 0.3.13 to 0.4.9, that could run a chat message as shell commands without asking you. We confirmed our half in a test. We have not tried it inside those apps, and we don't know of it happening to anyone. If you have used both, see the [advisory](https://github.com/mlapeter/counterparts/security/advisories/GHSA-7r8m-p5j4-rhfm).

Also in this release: Counterparts' hooks ignore input in the format Cursor documents.

No store-format change.

- **The Claude Code plugin's hook commands are written as one string.** Claude Code runs them
  through the shell, on macOS, Linux and Windows, and a plugin folder with a space in its path
  works as before. To get it, update the plugin: `/plugin` → Marketplaces → counterparts →
  Update marketplace, then restart Claude Code. That moves the sidebar plugin too. In a
  terminal: `claude plugin marketplace update counterparts && claude plugin update
  counterparts@counterparts`.
- **An npm install says when its Claude Code plugin is behind.** Updating npm doesn't move the
  plugin, and updating only the sidebar leaves the core plugin where it was. A plugin older than
  0.4.10 is now named at session start, on at most three days, and in `counterparts doctor`,
  with the step that updates it.
- **Counterparts' hooks ignore input in the format Cursor documents.** Those chats aren't saved
  to your memory. We haven't tested this inside Cursor or Grok Build.

## 0.4.9 — 2026-12-15

Feelings carry a strength again (faint, mild, strong, overwhelming), and the latest feeling recorded on a memory sets its weight, so an apology or new information can soften an old memory; a later feeling given no strength no longer lowers anything. Nothing is rewritten on upgrading, but a memory that already has a later feeling is read by it from now on, so a few memories carry less weight or stop counting as strongly felt. Fixed: transcript search, new in 0.4.8, could index nothing on the npm install: on a store with many captured turns, listing them ran past the background worker's time budget on every run (the author's indexed none). After upgrading, the worker catches up over its next several runs and uses more memory than usual while it does. Also: every old version of your counterpart's page is kept now, your rulings are no longer shown less after "no help" ratings, deleting a memory also takes its title off a chapter named after it, and recall reads a coming date as the coming one ("starting January 20", asked in December, is next month). Hosted: the online demo, clearer welcome and setup steps, and on claude.ai the factual starter notes only, plainer tool descriptions and a first meeting offered once. No store-format change (store v15, cache v7), nothing migrated, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.8 is a reinstall with no store restore: `counterparts disconnect`, 0.4.8's install, then `counterparts connect`. 0.4.8 reads feelings its old way again, and its nightly cleanup deletes page versions older than 90 days.

- **Hosted: the welcome email says how big connecting is, and the claude.ai plugin is an optional step on the account page.** The welcome no longer says "the one thing left"; it says connecting takes a few short steps and that the account page walks through each one, for claude.ai, ChatGPT or Gemini (beta). On the account page the plugin's download moves out of the closed "Your account" fold to an optional step after those four, in plain words that it is web only and doesn't replace the connector or the instructions; it shows only the Download button. The keys, "Make a key" and revoke stay in the fold, under "Plugin keys", and say you can have up to 5 keys. After a download the page reloads a moment later so the key it made is in the list.
- **A disagreement no longer takes the date of the memory it disputes.** Saving a memory that
  disagrees with another (both kept) used to move that memory's date onto the new one. Now the
  disputed memory keeps its date and still comes up on its day. Saying it is done, or dropping the
  date, still closes it.
- **"It moved to the 10th" no longer keeps the old day.** A revision that names a different day
  in its words, without setting a date, used to inherit the old date and come up on the wrong day.
  Now it is saved undated, the old date is retired, and the reply points at the day it names so
  it can be set (as a plain reminder again, if it was one). A revision that names no other day, or
  restates the old one, keeps the date as before.
- **A date stated late in a long "during the ..." question is read.** "What happened during the
  long quarterly budget review meeting on April 30?" searched for a meeting and dropped April 30;
  it now asks about April 30.
- **Hosted: after you click Allow, the pages say to come back to your account page for the next steps.** On a first connect from claude.ai, ChatGPT or Gemini, the Allow page has a line just above the Allow button saying to go back to the Counterparts page you came from for the next steps. On the account page, the connect steps for claude.ai, ChatGPT and Gemini say to keep the page open and come back after Allow, and their links out to the AI (and the Reconnect link) open in a new tab, so your place in the steps stays open.
  A claude.ai step 1 also says what to do on a phone (add the connector from a computer, in a browser) and that on a Team or Enterprise plan an owner adds it first, then you click Connect (that sentence moved out of the Details fold).
  The claude.ai steps now match what claude.ai shows today: paste the address, click Continue and Add (claude.ai fills in the name), then Allow; on the Permissions tab set both group dropdowns to Always allow and put Delete a memory back to Needs approval; and after pasting the instructions, click Save changes.
- **Hosted: the setup steps stay until your AI makes its first call.** Once you click Allow, the account page used to switch to the connected view, and anyone who had lost the original tab could no longer find the last steps. Now, while an AI is connected but has not yet called Counterparts, the account page opens on that AI's steps (claude.ai, ChatGPT or Gemini; the first one if you connected more than one) past the Allow step, with "Connected to claude.ai ✓" above them and the other AIs under "Connect another AI". The dashboard shows one line at the top, "A few steps left to finish setup →", linking to it. The first call from any AI, a wake or not, brings the usual pages back. Sign-in now lands on the account page while those steps are unfinished. Nothing changes for anyone already using it, anyone who signed up before 24 November, or for Claude Code or other apps.
- **Hosted: the home reads right after you move a memory in from your computer.** If you never connected an AI here, it asks you to connect it, not to "connect it again". The Day card now says the same day as your AI's wake and its page, in days of use (one less than before, for everyone, and hidden on day 1). The number `counterparts export --move-up` and the account page say moved in is now the number the home shows next (starter notes apart, people and project cards included).
- **"New today" means written today on the calendar**, on the hosted home and locally (Home's headline, the Memories page): a store with no session today shows nothing new, not its last day's count, and a memory just moved in is never new.
- **A footnote rating can say whether the line alone was enough.** Rating what a session was shown
  (`session_end`'s `rated`) takes an optional yes/no beside each score: the footnote's line did its
  work without opening it. It is recorded and changes nothing; `counterparts probe-oq4` counts it by
  lane and score, and ratings from before it read unknown.
- **Hosted (claude.ai): the tool descriptions say what each tool does, as facts, without "Do NOT" lines.** The
  limits are still there, said about the tool (a duplicate is refused at the write; a delete is only what the person
  asked for; `body` replaces the whole self page). A dream or reflection launch says what its `prompt` is and what
  the hand-back carries, and the first chat's night line no longer says "without narrating the steps". The self page,
  memory on/off and reflect tools carry the destructive hint, as tools that
  can overwrite something. The list is about 800 bytes shorter. Claude Code's and Desktop's words are unchanged.
- **Hosted: someone who signs up from Claude's connector directory, not through counterparts.ai, is told where the
  setup steps are.** Their Allow page and welcome email point to the setup page's instructions for Claude, and to the
  claude.ai plugin on the account page when it's offered to them. Sign-ups through the site see no change.
- **Hosted: the server's error page points to support@counterparts.ai** instead of GitHub issues.
- **Hosted: a new account starts with the factual starter notes only.** Seven notes on how the memory works and how
  to check, change, delete or take it with you. The four that suggested how to behave ("tips to offer once", "show
  memory, don't announce it", "notice, offer once", "I may have a life of my own") are no longer planted. Accounts
  that already exist keep theirs, and local installs still start with all eleven.
- **claude.ai: the night's launch opens with "You lived these memories."** It used to say "You are the same mind that
  lived it — not an assistant doing a task". This applies on every claude.ai surface (hosted and the local claude.ai
  door). Claude Code's and Desktop's nights are unchanged.
- **claude.ai: the first meeting is offered once.** If you say "later" or let it pass, Claude doesn't ask again
  unless you ask to meet. This applies on every claude.ai surface. Claude Code and Desktop still ask once more,
  briefly, on a later day.
- A way to send a night's launch steps and a recall answer once instead of twice is built in, but it ships off.
  Every client still gets them twice, until a real-chat probe shows which copy each host reads.
- **Deleting a memory takes its title off the chapter named after it.** A chat that saved
  "Prefers morning flights" and wrote a chapter with the same title still listed that chat by the
  title after the memory was deleted, so it looked as if the delete hadn't worked. Now the title
  comes off the chapter and its summary at once, the chat is listed as an untitled chapter, and
  "undo that" puts it back. A chapter's own
  sentences about the deleted memory are now handled like the page's: the answer names the
  chapter, the wake and recall leave those sentences out, and they're cut that night or at once on
  "remove it now". A new memory store also finds sentences that quote the memory's title, where
  before it only found ones that cited its id. And the answer to a delete now says that what the
  conversation was shown before it (the wake's lines, a recall) is from before the delete.
- **Hosted: the server can run the "talk to a counterpart" demo for counterparts.ai/try/.** It is off until its
  own Anthropic key is set. A visitor gets a throwaway memory that is never backed up, never counted as an account,
  and erased 14 days after their last message or at once on request. Their chat is kept apart from every account.
  Spend is capped at $5 a day, moving to a cheaper model at 80% of the cap.
- **Every old version of the self page is kept now.** The night's cleanup used to delete
  versions of the page older than 90 days, the same as for any memory. The page's history is
  now kept at any age, locally and on hosted stores; other memories' old versions still go
  after 90 days. Versions already deleted aren't brought back by this.
- **A ruling of yours is no longer shown less because it was rated "no help" before.** Memories that quiet down after being rated no use in two sessions no longer do so for what you said about yourself or about us. A note the assistant wrote or guessed about you still quiets down as before. The Feedback loop line in `counterparts doctor` says how many rulings this keeps in play.
- **"Keep this one" in the online demo.** A visitor who likes their demo counterpart can sign up from it, through the
  usual sign-up page and emailed link. The memories it kept come into the new account's own memory, backed up like
  any account's; the demo conversation itself is deleted, and nothing of it reaches the account. An email that
  already has an account signs in to it, and the demo's memories stay behind in the demo, as the account page says.
- **Feelings say how strongly again, and the latest feeling sets the weight.** Since 0.3.10 a feeling's
  strength could be left out, and since 0.4.0 the published form had no way to say it, so nearly every
  feeling sat at its ordinary strength: "felt" and "very felt" weighed the same, and almost nothing new
  reached the core on feeling. A feeling now takes a level, `"self: moved (strong) — …"` (faint, mild, strong,
  overwhelming), or a number (`moved 0.8`, which used to drop the feeling); "deeply moved" is read as moved,
  strong, instead of an unplaced word. The tools, the end-of-session ask and the chat write-up ask say to name a
  level when a feeling was more or less than ordinary, and a write whose feelings were all left ordinary says
  so. When a feeling is recorded later on a memory (how it feels now, a reflection's, a dream's), that latest
  recording alone sets its weight and "strongly felt", so an apology or new information can bring an old
  memory's weight down. A later feeling with no strength and no level no longer lowers anything: it keeps
  the memory as strongly held as it was, and a dream can no longer raise a memory a later feeling softened.
  A settle over a felt memory asks how it sits now whenever it carries any weight. Nothing is rewritten and
  the store format is unchanged, but a memory that already has a feeling recorded later is read by that
  feeling from now on: on the author's store that lowers the weight of 16 memories (5 of them already core,
  which stays) and takes "strongly felt" from 10 others.
- **Transcript search indexes again.** On the npm install, 0.4.8's background worker listed every captured
  turn, with its secrets redacted, before reading any session, and that listing alone outlasted the run's
  three-second budget on a store with many of them (about 10,000 on the author's), so the search copy stayed empty. The listing now reads what is stored and makes a
  session's turns only when it is indexed. The backlog drains over the worker's next several runs, then a run
  with nothing new costs about 50 ms.
- **Recall reads coming dates and month anchors better.** A question about something planned or upcoming
  reads a day or month with no year as the coming one when that is nearer. A past window with nothing in it
  and nothing before it shows its best few from just after it, saying so. An event dated to a month or a
  range anchors the whole of it. A chapter title that runs to a paragraph keeps its first clause as the
  title, and the rest moves to the chapter's text.
- **No more "See also:" lines brought along by a named id.** Since 0.3.41 a memory shown in a turn
  whose text named another memory's id brought that one along as a "See also:" footnote, as an
  experiment. Rated over two weeks, those lines helped less than the ordinary footnotes, so the
  experiment is off; the memory naming the id still shows, and opening it reaches the other one.

## 0.4.8 — 2026-12-10

Fixed: pause did not fully hold in Claude Code and Codex. Since 0.1.0, text typed while Counterparts was paused could be saved at the next write-up after you resumed. Paused text is now kept out when it's typed, turns the host starts during a pause are refused too, and after a resume the model is asked to leave the paused turns out. Hosted accounts were never affected. `!` commands are no longer captured at all. Still open: a host notice written during a pause, and a pause and resume inside one running turn.

Deleting a memory now reaches everywhere it could still show: the wake is rebuilt at once, its title leaves the "waiting on you" line, Elsewhere and the sidebar, and what your counterpart wrote about it (its page, chapter summaries, handoffs) is left out of every wake from then on and rewritten that night (`counterparts remove <id> --now` cuts it at once). Recall reads time more like a person does ("between March and early May", "after Sep 10", a clock time with no day), leads with what was true nearest the time you ask about, and shows each memory whole up to about 700 characters instead of 300. New: your Claude can search this project's past Claude Code sessions word for word (recall's `transcripts` mode). On the npm install it reads this computer's Claude Code transcripts for folders Counterparts already remembers, from this version's sessions on, keeping out what a pause or an off folder kept out; a one-time notice says so, and `counterparts transcripts --off` stops it. Also: open items show the day they were last written, reminders nobody confirmed say "unconfirmed", a new answer is shown the open ask it answers, the dashboard uses far less CPU and its Home no longer shows another folder's words, and /counterparts:dashboard starts the npm install beside it. Hosted: the claude.ai plugin is open to everyone, and Gemini no longer hangs on "hi". No store-format change (store v15, cache v7), nothing migrated, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.7 is a reinstall with no store restore: `counterparts disconnect`, 0.4.7's install, then `counterparts connect`. One thing 0.4.7 doesn't know: a sentence 0.4.8 is keeping out of the wake for a memory you deleted (on your counterpart's page, in a chapter summary or a handoff) shows again on 0.4.7 until the night has rewritten it, so before going back, say "remove it now" for a memory deleted in the last day.

- **Hosted: Gemini no longer hangs on "hi".** Gemini's chat was told to sort last night's memories before
  answering, and it couldn't hold that chain of calls. Its wake now says, in one line, that the sorting will run
  the next time you use Counterparts in claude.ai or ChatGPT, and leaves the night for that chat.
- **Export no longer teaches the passphrase on the command line.** `counterparts help` says export makes an
  encrypted copy that asks for a passphrase, and the starter note on taking your memory with you says the same,
  naming `--passphrase-file` for scripts, so the passphrase stays out of shell history. An existing store gets
  the new note once on its next open, unless you changed that note yourself; the old words stay readable as a
  version.
- **Hosted: the claude.ai instructions block is the site's newer one.** When you say "my memory" or ask what
  Claude remembers, it checks Counterparts as well as its built-in memory and says which one an answer came from.
- **Hosted: Gemini's steps say where to allow the tools.** A new step sends you to Gemini's connectors page to set
  each Counterparts tool to Always allow (except Delete a memory), and "Say hi" mentions @Counterparts, since
  Gemini doesn't reach for it on its own yet.
- **Hosted: the Allow page names Gemini plainly.** Connecting from Gemini asks "Connect Gemini (Google) to your
  memory?" instead of showing Google's relay address as the app; Gemini is recognised only by where it returns
  (Google's relay), never by the name an app gives itself. Each app is named once, in the heading and beside your
  email, and the full address you'll be sent back to stays in one smaller line.
- **Updating an open item keeps it open.** A memory written with `updates` at an open item, without
  saying `unresolved`, used to drop the item from Still open with nothing to close it. Now it stays
  open on the new memory, with what would settle it, whatever `how` is sent; it closes on
  `unresolved: false`, `status: "done"` or `eventDate: "none"`. A later write that names the first
  id still reaches it.
- **A done close-out is not a plain reminder.** A "done" write that updates a dated plain reminder
  and restates its date is now dated quietly, so it is not said on that day, and `counterparts
  mechanisms` no longer counts done ones as plain reminders due and not said.
- **Open items say when they were last written.** The wake's Still open and Coming up, the `still open` and
  `coming up` lookups and a facts answer now show `updated 12-02` beside an open item or a current state: the
  day anyone last wrote it, so an old item no longer reads as fresh. It is not a check that the item still holds.
- **Reminders nobody confirmed say so.** A dated item the assistant inferred, or a reminder whose source
  wasn't the owner, shows "unconfirmed" in Coming up and Still open until the owner confirms it; the
  assistant editing or restating it doesn't clear it.
- **Smaller fixes.** A facts answer says "updated" only when it differs from "learned", and an overdue line in
  Coming up keeps its "updated" day under a due-today line with the same day.
- **One item, one date.** When the assistant added a guessed date to an open item, a later edit
  that named the item's first id didn't find that date: the owner's confirm left the old dated
  copy behind, still saying "unconfirmed"; a new date made a second dated copy; and "done" left
  the date in place. Now the date travels with the item, so a confirm clears "unconfirmed", a new
  date replaces the old one, and "done" drops it.
- **A side note doesn't close the item.** A memory written beside an open item (`how: open`) that
  took its date no longer drops the item from Still open.
- **A pause now holds for what you typed while it lasted.** Until now, anything you typed
  in a paused folder — or after stepping into a folder set to off — was saved anyway at
  the first turn-end after memory came back on, and the night's write-up could read it.
  Now a turn is kept only if memory was on when you typed it: each prompt typed while
  memory is on leaves a small marker (a hash of the words, never the words), and a
  turn-end keeps only the turns those markers vouch for. Everything else is passed over
  for good, including a prompt typed while paused whose turn ended after you resumed.
  Text from before this version keeps the old rule. In Claude Code and Codex.
- **Shell lines you run with `!` in Claude Code are no longer saved to memory, paused or
  not.** What matters usually gets said in the next turn, which is. (Their output often
  holds things that shouldn't be kept, a login command's among them.)
- **Your Claude can search past sessions word for word.** `recall` gains a `transcripts` mode: search what was said
  in this project's past sessions, list them, or read a stretch of one. A project is a git repository, with its
  subfolders and worktrees; a folder outside one is searched alone, and a session started in your home folder sees
  only home (`"transcripts": {"everywhere": true}` in claude-code.json searches every folder). Every hit is dated,
  labelled as log text, and says "a newer memory mentions this" when one seems to.
- **What it reads.** On the npm install it reads this computer's Claude Code transcripts, for folders Counterparts
  already remembers, covering sessions from this version on (`counterparts doctor` names the day). A one-time notice
  says so, and `counterparts transcripts --off` stops it. It also reads Counterparts' own recent conversation buffer.
  The plugin build does not read Claude Code's transcripts. Nothing is sent anywhere by Counterparts itself, but what
  a search finds goes into your Claude's context, which goes to the model provider like the rest of the conversation.
- **It keeps to what you let memory have.** From this version on, a prompt you typed while memory was paused, or in a
  folder that is off or observer, is not found, even when its turn ends after you resume. (Counterparts' own buffer
  from before this version, about three days of it, is still searched the old way until it ages out.) A `!` shell line and what follows it are left
  out, as memory leaves them out, and so is a message Claude Code starts on its own (another session's hand-back, a
  task notification) that arrives while memory is paused. Gaps remain: a background task's notice Claude Code only
  writes to the transcript (it starts no turn) is found with the turn before it; a pause and resume both inside one
  running turn don't hold for what was typed in between; and a folder set to observer after the fact can still be
  answered from Counterparts' own buffer until that ages out (about three days).
- **Who said it, more honestly.** Hits say "from you" only when Claude Code marks a prompt as a person's. Messages
  from other sessions or agents are labelled as such, never as your words; long turns are marked as possibly pasted;
  and a question of yours that names a hook is kept.
- **Deleting holds for searches too.** Words you delete (a memory removed, or `counterparts delete
  conversation-text`) are not found again by a search, even where Claude Code's own transcripts still hold them.
  The delete command now says that Claude Code's transcripts keep the words until its own cleanup removes them.
- **Kept as long as Claude Code keeps it.** The search copy of a Claude Code session goes when Claude Code deletes the
  transcript file. The copy is capped at 200 MB, oldest sessions dropped first.
- **More secrets kept out.** A key or token named in a sentence ("the api key is …", "here's the key …", "use … as the
  API key", "the secret for stripe is …", `key=…`) is redacted wherever text is kept, while ordinary ids after the
  word "key" are left alone. Card numbers and US Social Security numbers are also redacted in the search copy.
- **A pause now also holds for what Claude Code starts on its own.** A subagent's hand-back, a
  message from another session, a background task's notice or a scheduled `/loop` run that
  arrived while memory was paused, after an on turn, was saved with that turn and could be found
  by search. Now it is passed over with Claude's reply to it, as a prompt you type while paused
  is. The same ones arriving while memory is on are kept as before. In Claude Code.
- **After you resume, Claude is asked to leave the paused part out.** The first time Counterparts
  asks Claude to write up the session after a resume, it says memory was paused for part of it,
  with the times, and to leave out what was said then. Claude can still see those turns on
  screen, so this is a request, not a guarantee; what is saved automatically already leaves
  them out. In Claude Code and Codex.
- **What a pause still lets through.** A background task's notice that Claude Code only writes
  to the transcript (it starts no turn) is still saved with the turn before it, and a pause and
  resume both inside one running turn don't hold for what was typed in between.
- **A repeated "yes" typed while paused can no longer slip through.** A prompt's marker now
  vouches only for a prompt sent within a few seconds of it, so one whose own prompt never
  reached the transcript can't vouch for the same words typed again later. In Claude Code, for typed prompts.
- **The dashboard's Home no longer shows another folder's words.** "Today" listed the words of
  every memory written that day, from every folder, so a screenshot of Home could carry
  another project's details (names and all). Now a memory written in a folder is one line per
  folder: "3 written in hiring", linking to the memories list, never its words or its title,
  whatever it's marked. One that became part of who Claude is reads "1 from hiring became part
  of who I am", one let go reads "Let go of a memory that had faded", and the day's dream reads
  "Dreamed" (its title is on the Self tab). A memory a dream made from a folder's memories
  counts as that folder's, and so does a reflection that cites one. Home's map says "Written
  in hiring" for such a memory, and the newest few on the hosted home pass over them. Memories
  with no folder, and notes you add from the dashboard, show as before; so do the memories
  list and the memory card.
- **An answer is shown the open ask it answers.** When a memory that says something was done, or
  that the owner said it, is saved, the nearby memories listed with it now put first the one on the
  same subject that still carries an open ask (asked or planned, flagged open, or a sentence starting
  "Ask …" that is itself on the subject), with a plain line saying how to close it. One at most;
  nothing is closed on its own. A progress note, a new ask, an already-closed item and a standing
  rule are not told they answer anything.
- **The dashboard no longer keeps a core busy while a tab is open.** On a 13,000-memory store with a
  session writing every 5 seconds, the dashboard server used about 89% of a core; now it uses about 10%.
  When the store moves, only the tab on screen is re-read, and other tabs catch up when you open them.
  Each view's reads and its answer are kept until the store changes, so a quiet poll does no work.
  `/api/health` is about a quarter of its old size.
- **Hosted: the claude.ai plugin, for everyone.** The account page's plugin section is no longer a test: with
  the plugin, a new claude.ai chat starts already knowing you, without asking it to check your memory. Three
  steps (download it, upload it from Plugins in claude.ai's sidebar, and check app.counterparts.ai is under
  Settings > Capabilities > Allowed websites), what happens where the plugin isn't (the connector's wake, as before), and
  what's tested so far (claude.ai on the web; not the phone apps or Project chats yet).
- **Hosted: the plugin's door logs one line per wake, and one per download**, for the operator: the outcome, the
  account's tag and the time, never a key or any text.
- **/counterparts:dashboard starts the live install, not the plugin's own copy.** Beside a live npm
  install the plugin stands down, but its dashboard command still started the plugin's bundled build,
  so the page could be an older version and Health said "0.4.7 is out (this is 0.3.54)" while the
  real install was 0.4.7. The command now says the plugin is standing down and starts the npm
  install's own `counterparts dashboard`, as /counterparts:doctor already did. With no npm install,
  nothing changes.
- **A dashboard already running on another version says so.** When the port is held by this
  memory's dashboard started by another Counterparts build (the plugin's copy, or one that outlived
  an update), the command says which version is running and which is installed, and how to restart
  it, instead of quietly reopening the older one.
- **Health names both builds.** Where the plugin's own copy reads beside a live npm install of
  another version, the Updates line says which copy is reading and which install is live, instead of
  "0.4.7 is out (this is 0.3.54)". A dashboard still running from before an npm update says the same
  way which version it is running and which is installed, and to restart it.
- **A deleted memory leaves the wake at once.** Deleting a memory in chat, or removing it with
  `counterparts remove`, hid it from recall and everything else, but the last published wake was a
  copy made before the delete. The dashboard, the night's dream, and a session start that couldn't
  rebuild its wake (a chat with no wake budget set, which includes hosted by default, or a second
  host with a different budget) could still show the memory's words until something else rebuilt
  the wake. Now the wake is rebuilt as soon as a memory is deleted. Any reader that still finds the
  older copy builds a fresh wake without the deleted memory, or, failing that, a short wake with the
  self page and no memories. It is never the old text and never a blank. Undoing a delete puts the
  memory back at the next turn-end.
- **A deleted memory's title leaves the rest of the wake too.** After a delete in chat, a few places
  beside the wake itself could still name the memory: the "waiting on you, ask when it fits" line
  on a Claude Code turn (and the list it keeps for the day), "Elsewhere" and "Today, elsewhere",
  "Last night" when the night's reflection was the memory deleted, and the sidebar until its next
  update. Now none of them does: each leaves a deleted memory out, the day's list is dropped at the
  delete, and the delete clears the sidebar's file as `counterparts remove` already did. A wake
  written by an older Counterparts process after a delete is no longer taken as current.
- **Deleting a memory reaches what I wrote about it.** When you delete a memory, the answer now
  says where else it's mentioned (my page, which chapter summaries, which handoffs), naming the
  places but never the deleted words. From then on those sentences are left out of every wake,
  and that night they're rewritten without it. Say "remove it now" (or run
  `counterparts remove <id> --now`) to cut them at once. Undoing the delete brings the memory
  back, but not text that was already cut, and the answer says so.
- **A night close no longer repeats a deleted memory.** When the memory that showed an item
  done is deleted, "Closed by the night" names the item without that memory's words.
- **Time in a recall question is read more like a person reads it.** "During our chats" and "the recent period"
  no longer set a time window (they named no event); "our chats about the move" still looks for the move. A clock
  time with no day ("what did I decide after 9 PM?") is still today first, but when today holds nothing then,
  recall looks at every day and says so. Ranges keep both ends ("between March and early May", "between 12-02 and
  12-08"), "through March 2027" means up to and including it, and a list of dates ("April 6-7 and April 8") is one
  window across them. In "how long after … by early June", the date helps rank instead of hiding the other event.
  And a window recall guessed (an event it looked up, a clock time read as today) that holds at most one match
  while ten or more lie outside it stops filtering: the answer says so and marks where the window's own matches
  end. A day, week or month you name stays a fence.
- **Recall's facts answers show more of each memory.** A memory in the answer is now shown
  whole up to about 700 characters (it was cut at 300), so Claude opens fewer memories just
  to read the rest. Journal chapters still show 300. When an answer would grow too long, the
  excerpts go back to 300 before anything else is left out. The list of further matches
  ("titles only") shows titles up to 80 characters instead of 48, so similar titles are
  easier to tell apart.
- **Recall leads with the state nearest the time you ask about.** Asked what someone might want "after Sep 10",
  the memories from before that date now include what was said on and just before the 10th, not only the
  strongest old matches (those stay too, up to five in all). Asked "as of" a date, of two matches about equally
  strong the one nearest that date comes first. A date said inside an event ("during the review on 11-08") is now
  that date rather than a search for the event, and "from Nov 3, 2026, to Nov 9, 2026" is the whole range. A date
  from before anything remembered ("is my birth date 1982-10-08?") says nothing is dated that early and shows what is
  remembered, instead of an empty answer.

## 0.4.7 — 2026-12-05

Moving one occurrence of a repeating reminder now moves only that one: the old day stays quiet, the new day comes up once, and the series stays on schedule (send `recurring` beside the new date to move them all, as before). Reading a memory by an old id credits the memory that replaced it. The wake no longer says a moment twice when yesterday's summary repeats the page, and a shortened Coming up keeps other folders' overdue count. The Claude Code plugin ships its dashboard as a few bundled files, which gives it room to grow again; the dashboard looks and works the same. On the hosted side, the account page's ChatGPT steps give a block to paste into ChatGPT's custom instructions; that change is live there already. No store-format change (store v15, cache v7), nothing migrated, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.6 is a reinstall with no store restore: `counterparts disconnect`, 0.4.6's install, then `counterparts connect`.

- **Reading an old id credits the memory standing for it now.** `recall {ids: [...]}` with an id
  that has since been superseded showed the old memory, but the session's boundary credited nobody:
  it saw only the archived id. Each id's use now lands on the memory that replaced it, as a title
  passed as `handle` already did; an old id passed as `handle` does the same.
- **Moving one occurrence of a repeating reminder moves only that one.** `remember {updates: <id>,
  eventDate: <new day>}` at a weekly (or daily, monthly, yearly) reminder re-anchored the whole
  series, so every later occurrence shifted. Now it moves the occurrence it is about (the one open,
  or the next, whichever is nearer the new day): the old day stays silent, the new day comes up
  once, and the next occurrence stays on schedule. The occurrence moved is the one nearest the new
  day ("the Nov 3 one moves to Nov 4" moves Nov 3). A day the reminder already comes round on is an
  ordinary edit, not a move. Later writes at the reminder's id reach the moved time: moving it again
  replaces it, marking it done closes it, moving or ending the series takes it along, and sending
  its usual day back puts it on that day again. To move
  every occurrence, send `recurring` beside the new date, as before. The reply says which it did,
  and the dashboard's waiting list skips a moved-away occurrence.
- **The wake says a moment once, and keeps other folders' overdue count when it's short of room.** When
  yesterday's day's-end summary told something your counterpart's page already says, the wake told it twice;
  now that sentence is left out of the summary (the page stays as it is). And when the "Coming up" section
  had to shorten itself, it used to drop how many items in other folders are overdue; it now keeps the count
  ("3 in other folders (3 overdue)"), leaving out only the dates.
- **The plugin has room to grow again.** The Claude Code plugin was at 508 of the 512 files
  a plugin may hold. Its dashboard page now ships as a handful of bundled files and one
  stylesheet instead of about 125 separate ones, which takes the plugin to 387 files. The
  dashboard looks and works the same.
- **Hosted: ChatGPT uses your memory without being asked.** The account page's ChatGPT steps now give a short block
  to paste into ChatGPT's custom instructions, with a Copy button, as the claude.ai steps do. With it, ChatGPT wakes
  Counterparts at the start of a chat, saves what's worth keeping, and says whether an answer came from Counterparts
  or its own memory; without it, it still uses Counterparts only when you name it. The day-two reminder email names
  Gemini (beta) beside claude.ai and ChatGPT.
- **The manual's line on plain reminders matches how they're labelled now.** A reminder marked
  `remind: "plain"` is said plainly on the day, as their reminder: something to do, or something they asked
  to be reminded of.

## 0.4.6 — 2026-12-04

A folder's handoff now stays in that folder: from another folder, recalling its id or exact title answers as if there were no such handoff. Exports and imports go further: `counterparts import` reads an encrypted export back, `counterparts export` asks for its passphrase at a terminal, a readable export never writes outside its folder, and `counterparts export --move-up <file>` writes your memory as one file for Counterparts Online (whose upload is not switched on yet). "Between" questions read the whole range, the wake's Coming up reads closer to what's ahead, the tool schemas are plain enough for Gemini, and a first meeting put off gets one more brief offer before the folder question takes its turn. Two things are off by default: the night's look back (`"lookBack": true`) and, on the hosted side, the Claude cloud plugin and its keys. The hosted changes in this entry are live there already. No store-format change (store v15, cache v7), nothing migrated, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.5 is a reinstall with no store restore: `counterparts disconnect`, 0.4.5's install, then `counterparts connect`.

- **The tool schemas are plain enough for Gemini.** Every field now has one type: a date, a
  repeat or "when it happened" is dropped on a revision with `"none"` instead of `null`, feelings,
  feelings-now and traits are lists of strings, and every list names what it holds. Gemini's
  function declarations refuse the old shapes, and one refused tool fails them all. `null` and the
  object form of a feeling or trait are still read from clients that send them.
- **Hosted: a warmer, shorter app.** Every hosted page and email takes counterparts.ai's look, with the pixel fox.
  Each page says one thing and what to do next, with reasons tucked behind "Why?" and "Details". Connecting is a
  short step-by-step setup for claude.ai or ChatGPT, with Copy buttons. An emailed sign-in link opened in the
  browser that asked for it goes on by itself. Once an AI is connected, signing in lands on the dashboard, and the
  account page becomes its settings. Connection errors are said in plain words, with the error to copy. Sign-up
  no longer closes when the beta's spots run out.
- **Said "Later" to the first meeting? Claude asks once more, briefly, then lets it be.** On a
  later day it asks a short question in its own words ("Still up for getting to know each
  other?" Now · Later · No thanks) instead of repeating the whole introduction and offer, and
  after that it doesn't offer again unless you ask (the sidebar's Meet row and
  `/counterparts:meet` still work). It used to offer on three days, introducing itself each
  time.
- **Hosted: the dashboard's home says what matters first.** It opens on "Claude remembers N things about you" (or
  ChatGPT, Gemini: whichever AI is connected), the newest few things it remembers, and one button: Open Claude, with
  a question to try, or Connect your AI while nothing is connected. Starter notes aren't counted. Empty panels stay
  hidden until they have something in them. The tabs are Home, Memories and Settings, with the rest under More. The
  dashboard wears the warm look of the other app pages, light or dark, and fits a phone. The local dashboard is
  unchanged.
- **Hosted: the operator hears about errors.** Sign-in errors and server errors are counted by kind only (what
  failed and where, never who or what was sent), with no third-party service. With `HOSTED_ALERT_EMAIL` set, one
  digest email goes each day that had errors, and an email goes at once when one kind of error happens 20 times
  within an hour (`HOSTED_ERROR_ALERT_PER_HOUR` changes that).
- **The wake's Coming up reads closer to what's ahead.** A dated window that is still open (a
  range like 11-15 to 12-31) reads "Due by 12-31 (window open)", or "Through 12-06" for something
  nobody owes, like a trip, and sits with the later dates; it says "Due today" only on its last
  day. A past item nobody owes ("Was 11-26 · …") now comes after the later dates, one line at
  most, with the rest counted, so a recorded result no longer leads the list. Overdue open items
  show as before.
- **Carried forward no longer carries an ask waiting on you.** Those are raised once, on their
  own schedule, as before; the night's closing line carries one of the counterpart's own open
  threads instead.
- **Whose words a quote is.** The memory-writing words now ask that a quote say whose words it
  is, and that someone calling words "your line" is kept as their attribution, not as fact. One
  ask per memory, too.
- **Hosted: the operator can see how far sign-ups got.** `main.ts funnel` counts, per sign-up week, how many people
  only signed up, opened their memory, connected an AI, or used it (and used it in the last week), and which AI they
  connected. Counts only: no address, name or id is printed, and our own and test accounts are left out as one number.
  It reads the control files read-only and opens no one's memory.
- **No tool schema says `additionalProperties` any more.** Gemini reads a tool's arguments in an
  OpenAPI subset that has no such keyword, and six of our tools (wake, recall, status, scope, meet,
  delete_memory) carried it, so every Gemini request with our tools in it was refused before a
  tool was called. An argument a tool does not name is still ignored, as it always was, and a
  test now refuses the keyword anywhere in a served list.
- **Hosted: the dashboard's home, a few fixes.** A memory that a newer one updated is no longer listed beside it
  among the newest: each is listed once, as it stands now. The "try asking" line shows only with its Open button.
  Waiting for the first chat, the page checks again when you come back to it and moves to the home once there's
  something remembered. Until an AI is connected, the tabs are just Home and Settings. More lists every other page.
  The home loads more than twice as fast on a large memory, and no longer reloads its numbers when nothing changed.
- **Never got round to the first meeting? Claude now asks which folders to remember.** The
  question about where memory is on waits while the first meeting is still being offered,
  since the meeting asks it too. It used to wait for ever, so someone who said "Later" or
  never answered was never asked at all. Now, once the offer has stopped (after its second
  day), the folder question gets its turn.
- **Ending a repeat on a rescheduled reminder now says so.** When a repeating reminder had
  been moved to a new date, and a later change sent `recurring: "none"` to the id from before
  the move, the repeat ended but the reply didn't mention it. Now the reply says which repeat
  ended and how to keep it, the same as when the change uses the newest id.
- **Hosted (a test, off by default): keys for the Claude plugin.** With `HOSTED_HOOKS_DOOR=1`, the account
  page can make, list and revoke up to five keys a Claude plugin's hook uses to bring the memory into a cloud
  session. A key is shown once and kept only as a fingerprint; it opens nothing but the plugin's door, not the
  connector, the dashboard or the account page, and it stops when the account is set to be deleted.
- **Hosted (a test, off by default): the Claude plugin's door brings the memory into a new cloud conversation.**
  With `HOSTED_HOOKS_DOOR=1`, a plugin's hook can ask for the wake with its key on the first prompt. Nothing the
  wake shows (reminders, the first-meeting offer, the night's turn, still-open lines) is marked as shown until the
  plugin says it reached the conversation, so a wake that arrived too late, or never, is shown again next time. It
  has its own rate limits, apart from the connector's, and takes no conversation text.
- **A Counterparts plugin for Claude's cloud sessions (a test, not released).** In a claude.ai conversation it
  asks hosted for the memory on the first message and puts it in front of Claude, then tells hosted it arrived.
  When hosted can't be reached it adds one line asking Claude to use the Counterparts connector instead (not on
  a plain "ok" or "thanks"). It does nothing outside cloud sessions and sends no conversation text.
- **An encrypted export can be read back.** `counterparts import` now takes a
  `counterparts export --passphrase` copy (the folder, or the .cpx file in it, known by its
  first bytes rather than its name), asks for the passphrase without showing it, and puts the
  memory in place as any import does. A script passes `--passphrase-file <path>`; the
  passphrase is never taken on the command line. A wrong passphrase is refused in one sentence
  (exit 1) with nothing changed, and nothing decrypted is left on disk.
- **Export asks for its passphrase too.** At a terminal, `counterparts export --out <dir>` asks
  for a passphrase twice without showing it; a script passes `--passphrase-file <path>`.
  `--passphrase <value>` still works but is discouraged, since it stays in shell history.
- **"Between" reads the whole range.** "Between Dec 01, 2025, and Mar 15, 2026" was read as
  December 1 alone: a comma before "and" broke the range. Months or years as ends were read as
  the first month alone ("between August 2025 and February 2026") or not as a time at all
  ("between March and May", "between 2024 and 2025"). Each now runs from the first day of the
  first end to the last day of the second, across a year end too, inside "between … and" or
  "from … to". A month with no year takes the year a month alone would ("between March and May"
  asked in February is last year's), and a past-tense question across the year end means the one
  just gone ("what happened between November and February" asked in December is last winter).
  Plans keep the coming one, and amounts are not years ("rent between 1900 and 2000").
- **A reminder's label no longer reads as a duty.** The line the AI gets for each reminder you
  marked to be said on the day opened "Plain reminder (they asked to be told)", and claude.ai
  said that back in its own voice ("I'm required to tell you about all of them"). It now opens
  "Their reminder", and every reminder due is still listed.
- **Hosted: the account page says plainly when no AI is connected, and tells connections apart (ACC1).** While no
  connection works (none made, or every one signed out), /account opens with "No AI is connected right now" and the
  connect steps, and a sign-in lands there, not on the dashboard. Each connection shows its AI, when it was
  connected and when it was last used ("never" if not); one that signed out reads "Not working: connect again",
  linked to its AI's steps. Working ones come first, and two of the same AI are told apart with "(older)".
  Disconnect stops only that one connection; the memory stays.
- **Hosted: Gemini (beta) on the account page.** A third tab beside claude.ai and ChatGPT, with Gemini's five steps
  and the same copy button for the connector address.
- **Hosted: smaller fixes from the 12-03 walk.** The header's "Settings" reads "Set up" until an AI is connected, and
  the account page and the dashboard share one header style. The welcome and reminder emails have a "Connect your
  AI" button, and their unsubscribe line is a short "Stop them" link. Opening a done setup step again to re-copy the
  address keeps the later steps ticked. A wrong code's page names the address it was sent to, worded the same
  whether or not that address has an account.
- **The cloud plugin's wake fits claude.ai's limit (a test, not released).** A hook's output over about 10,000
  characters reaches Claude only as a short preview, so hosted now fits the wake to 9,000 bytes: it trims the
  least important parts first and never refuses. The clock, today's reminders, the start of the self page and
  what's coming up stay longest. Anything it leaves out isn't marked as shown, and the plugin refuses an
  oversized answer itself. Tests show the plugin never sends the prompt, Claude's reply or the transcript.
- **`counterparts export --move-up <file>` writes your memory as one file for Counterparts
  Online.** It is the database, gzipped, for the account page's "Bring your local memory" (not
  switched on yet). It isn't encrypted (the service has to read it), and it says so. It leaves
  out each conversation's recall state, keeps your folders, and trims old telemetry only when the
  memory is over the online limit, saying what that costs. It also says how many sessions still
  wait to be written up, since their words don't travel. The memory on your computer is only read.
- **A readable export never writes outside its folder.** A memory's id or kind that isn't one plain name (only a
  hand-made or moved-in file could hold one) is listed as not rendered instead of written, and every path is
  checked inside the export folder before anything is written. The journal copy does the same.
- **Day's end hears the craft rule again when its page is too long.** On a page kept in its own
  form, when day's end's first draft is past the room, the answer that asks for a cut repeats
  that a practice only about the work may move to a skill memory instead of being dropped.
  Honesty and owner lines still stay on the page.
- **Hosted (a test, off by default): download the cloud plugin from your account page.** With the hooks door on,
  an operator can offer "Download the plugin" to every account or only to the accounts it names. The download is
  the claude.ai cloud plugin with a new key of your own inside, counted against your five keys. That key opens
  only the wake for Claude's cloud sessions, never your memory's connector. An account the operator didn't name
  sees no button.
- **Hosted: moving a local memory online works with backups on.** If your online memory had already been
  opened, for example by a chat that connected first, the upload failed with "Something went wrong taking this in".
  The backup process keeps that memory's file open, and the move now waits until backups have let go of it.
  Every failure of the move also leaves one line in the server's log saying at which step it failed.
- **Hosted: "Use a different email" on the Allow page keeps the connect going (ACC2).** The Allow page now says
  whose memory an app will connect to, in bold beside the buttons. "Not you? Use a different email" signs that
  person out and shows the sign-in form for the same connect; after the emailed link, the new person is back on the
  same Allow page and the app gets their memory. Before, it went to the account page, still signed in, and the
  connect was lost. A connect that expired or already finished says "Start again from your AI".
- **Hosted: a second person can connect in a browser where someone else connected before.** After one person's Allow
  in a browser, another person signing in there and pressing Allow ended on a sign-out page and the app got nothing.
- **Hosted: Gemini is named "Gemini" on the account page** for every Google relay address Gemini uses.
- **Hosted: reconnect steps.** A connection that stopped working shows how to reconnect it where it lives: claude.ai's
  Plugins page (Customize > Connectors on older menus), or ChatGPT's Settings > Integrations > Plugins, then
  Counterparts > Reconnect.
- **A folder's handoff stays in that folder.** From another folder, recalling a handoff's id, or its exact title,
  answers as if there were no such handoff, the same as a mistyped id. In its own folder it opens as before, retired
  ones included. A new memory that names a handoff in `updates`, or a settle that names one, from any folder, is
  treated as if it named an id that doesn't exist. It no longer takes the handoff's title, links to it or shows its
  words. A handoff changes only through the end of a session.
- **An experiment, off by default: the night looks back.** With `"lookBack": true` in the configuration,
  every few nights the reflection is shown a few older moments that never made it onto the page (ones you
  nominated as a story, or about you two) and asked, without pressure, whether one belongs there now. It
  can also say how one feels to it now. And about 350 bytes of the page's room are kept free at day's end
  for a story the reflection may write into Core. Those bytes come once out of day's end's own sections, and
  the first night it is told to cut Lately and work-only practices first and keep your corrections and the
  lines about you, honesty and the two of you. With the setting absent, nights are exactly as before.

## 0.4.5 — 2026-12-02

Take a hosted memory home in one command, `counterparts import <file>`, and read your memory's counts as JSON with `counterparts status --json`. `import` takes the file the hosted account page's "Download my memory" saves and makes it this install's memory: the memory in use is set aside under a dated name, never deleted, and `counterparts start-fresh --undo` brings it back. A memory written by a newer version now says so in words with the update to run, and a markdown export quotes each title. On the hosted service, Gemini can connect, a new account gets a welcome email and at most one reminder (each with a link that stops them), and the account page offers your memory as readable files; those are live there already, and the account page's pointer to `counterparts import` arrives when hosted moves to this release. No store-format change (store v15, cache v7), nothing migrated, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.4 is a reinstall with no store restore: `counterparts disconnect`, 0.4.4's install, then `counterparts connect`.

- **Take your hosted memory home in one command: `counterparts import <file>`.** Give it the file
  Counterparts Online's "Download my memory" saves, and it becomes this install's memory: the memory in
  use (and its backups folder) is set aside beside itself under a dated name, never deleted, the file goes
  in its place private to you, and the word index is built so questions find things at once. It prints
  how many memories came in, where the old one went and how to go back (`counterparts start-fresh --undo`),
  and a step that fails after the first rename puts everything back by itself. It asks you
  to type yes (`--yes` from a script), refuses a damaged download, and refuses while a session, the memory
  tools or a dashboard serving the memory has it open, or while a dashboard or background run that may be on
  it is running, unless you pass `--nothing-is-open`. The file is opened and upgraded in a copy before
  anything moves, and a run that stops part way leaves a note beside the memory that the next run and
  `start-fresh --undo` read; a file from an older version is
  upgraded, and one from a newer version is refused with the update to run. With no install yet it puts
  the memory where `counterparts install` finds and keeps it. The account page's download now names the
  command and links the manual's steps, and the manual's "Taking your hosted memory home" is rewritten
  around it, with the by-hand way kept.
- **A memory written by a newer Counterparts is said in words.** `counterparts doctor`, `ask`, `status`
  and the rest printed `SCHEMA_AHEAD` and a line of JSON; they now say a newer version wrote this memory
  and give the update command.
- **`counterparts status --json`: your memory's counts, for a script.** One JSON object: live memories,
  starter, beliefs and entities, journal, archived, superseded, added today, counts by kind and by band,
  dreams, reflections, the first day and the day number, and `faulted` only when it isn't zero. It holds
  numbers only: no memory's words, title or id, and no path. A memory that is missing or won't open prints
  `schema`, `error` and `message` with the same exit codes as plain `counterparts status`.
- **Where to write.** `counterparts help` and the README now give support@counterparts.ai for anything
  that isn't a bug (bugs still go to GitHub issues).
- **Markdown export: a memory's title is quoted.** The `title:` line in each file's front matter is now a quoted
  string on one line (`title: "…"`), so a title with a colon, a quote or a line break no longer breaks the YAML.
  The same goes for the journal copy.
- **Hosted: Gemini can connect.** Adding `https://app.counterparts.ai/mcp` as a custom app in Gemini
  (or in Gemini's Developer Mode, or gemini-cli) should now get through sign-in: after you press Allow, the
  page hands you back to the app in a way Chrome doesn't block when Google's sign-in relay passes you on,
  an app that asks only for sign-in details (`openid profile email`) or for nothing is offered your memory
  on the Allow page, and an app that registers asking for a client secret is registered without one, as every
  app here is. Not yet tried with Gemini itself; ChatGPT, claude.ai and Claude Code sign in as before.
- **Hosted: a welcome email, and one reminder if nothing connects.** A new hosted account gets a short email
  right after signing up, with the four steps to connect Claude (and where ChatGPT's steps are). If no AI has
  connected two days later, it gets one reminder, and only one. Replies reach a person. Accounts made before this
  change get neither.
- **Hosted: the welcome and reminder emails have a "stop these emails" link.** One click on the page it opens
  stops them, and mail apps' own Unsubscribe button works too. Opening the link alone changes nothing. Sign-in and
  account-deletion emails are unaffected.
- **Hosted: download your memory as readable files.** Beside "Download my memory" (one SQLite file), the
  account page now has "Download as readable files": one zip, `counterparts-YYYY-MM-DD.zip`, holding the same
  folder a local `counterparts export --markdown --plaintext` writes: a README, your self page, the journal, one
  markdown file per memory, and dreams and reflections. Open them in any text editor. It is made from a copy of
  your memory, never the live one, and the copy is removed once it is sent. Not encrypted, like the SQLite download.
  One is made at a time; if another is being prepared, the page says to try again in a minute.
- **Hosted: a download cut off part way leaves nothing behind.** If the browser goes away while "Download my
  memory" is being prepared or sent, the unencrypted copy on the server is removed straight away.

## 0.4.4 — 2026-12-02

Facts questions read dates and long memories better, a handoff written and retired in one call is kept, the fox has more to show, and the hosted service's sign-in is fixed for ChatGPT and no longer drops after a day. "As of <date>" in a facts question now means everything through that date, and a value changed since is not taken for the one that held then; a time window also lists its best matches from just before it. A long memory's excerpt in a facts answer now shows the part your question reached, not only its opening. A `session_end` that sent a new handoff and retired its own old one no longer loses the new one. The sidebar's fox shows contradictions, merges and new core memories, reacts to web searches, failed tool calls and long turns, and has quieter moments of his own. On the hosted service, ChatGPT's sign-in finishes and connections last until you disconnect them (both already live there); once hosted moves to this release, a new account also asks before running its nights, the sign-in email is styled and the account page tells your connections apart. No store-format change (store v15, cache v7), nothing migrated, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.3 is a reinstall with no store restore: `counterparts disconnect`, 0.4.3's install, then `counterparts connect`.

- **"As of <date>" in a facts question now means up to and including that day.** `recall` with `mode: "facts"`
  read "as of" (and "as at") a date as that one day, so a value written down before it was cut out. It now reads
  like "until" and "by": everything through the date ("as of 12/20" asked in October is last December's). "On
  <date>" is still that day, and "as of today" or "as of last week" still mean that period. A value changed
  after an "as of", "until", "by" or "before" date no longer replaces the one that held then: the earlier value is
  the answer, marked as changed since. Other times ("last week", "on <date>") still lead with the current value,
  the older one shown beneath it.
- **A time window in a facts question now shows its best matches from before it.** After the window's own
  results, up to three memories from before the window follow under "outside the window, from before it", when
  they match the question better than what the window holds (any of them when the window holds fewer than three).
  So "what might she enjoy after the move?" shows what she said she liked before it, instead of nothing. The
  window's results come first; this list never takes anything from after the window, and a window still to come
  ("next week", "tomorrow") has none. When room runs short, these go before the "next 20" titles.
  `counterparts ask --full` and `--json` show them; the short `counterparts ask` list and the dashboard don't yet.
- **A long memory's excerpt in a facts answer now also shows the part your question reached.** `recall`
  with `mode: "facts"` showed the first 300 characters of each long memory, so an answer that sat
  further down was on the page in name only (the OmniMemEval LoCoMo run found 26 of its 190 misses
  this way). When the question's less common words match a later part of the memory better than its
  opening, the excerpt keeps the opening sentence (up to 100 characters), then " … ", then the part
  that matched, usually from the start of its sentence. It is the same 300 characters. When the words
  match in the opening, or the later part adds only common words, or nothing matches, the excerpt is
  exactly what it was. A journal chapter's excerpt in a facts answer works the same way.
  `counterparts ask --json` shows where the match sits as a new `focus` field on such a result.
  Ambient recall and meaning mode are unchanged.
- **A new handoff is no longer cleared by the same call.** A session that sent `session_end` a new
  `handoff` plus `retireHandoff` naming its own current handoff ("the old note is done, here's the
  new one") lost the new note: the write revises the session's handoff in place, keeping its id, and
  the retire then cleared that id. The folder was left with no handoff. That id now comes back
  `kept` ("This call's handoff replaced it already; nothing retired."); any other ids in the list
  still retire, and a retire with no `handoff` in the call works as before. The Stop ask and the
  `retireHandoff` field now say a new `handoff` replaces your own, and that `retireHandoff` is for
  others' finished handoffs, or yours when you send no new one.
- **More of memory at work, on the fox.** A contradiction noticed or a revision weighed shows
  as thought dots while he glances between two points; one settled, a small green check
  (both in one look: the dots, then the check). Memories merged: he pats two paper notes into
  one. A memory becoming core: a gold star on his chest. Each is paced so a busy night of
  rows shows one at a time, and only a reminder or a new core memory wakes him from a nap.
- **What happens in a session.** On a long turn (two minutes and more) he settles into a
  focused face, calmer than the busy one. A web search or fetch: he sniffs the air. A tool
  call that fails (not one you refused): a quick shake. Back after twenty quiet minutes: a
  stretch and a hello. The session's write-up (`session_end`), or a /clear: he wraps his
  tail round his feet and stays settled until you are back.
- **The fox's quiet moments.** Sitting, he now noses the ground, follows a butterfly over
  his ears, sneezes now and then, flicks either ear, and once in a while crouches and
  pounces on a beetle. A prompt lets a pounce land before he looks up. Before lying down
  he sometimes gets comfortable first (up tall, a look back, the tail sweeping). Lying
  down, a small sleepy yawn. Asleep or dreaming, a paw or an ear twitches now and then.
  The weights were rebalanced so these replace some of the blinks and ear twitches
  rather than adding to them. Sitting he moves about as much as before, and lying down
  a little more.
- **Hosted: ChatGPT's sign-in finishes.** Pressing Allow for ChatGPT sent you to a fresh Allow page,
  over and over: it asks for `openid` as well as `memory`, and the server waited for an answer about
  `openid` that the page never gave. Allow now grants `memory` and declines anything else asked for,
  so ChatGPT gets its code and connects, with `memory` access and nothing more. A later token refresh
  that asks for `openid` again gets `memory` rather than an error, so the connection doesn't drop an
  hour in. If an app ever asks for something Allow still can't settle, the sign-in ends and the app is told
  so, instead of a loop.
- **Hosted: sign-in leftovers and dead ends.** An app that asks for anything but `memory` (or for
  nothing) is told no at Allow, and no longer leaves a "connected" entry on your account page each
  time it tries. If Allow ever can't finish a sign-in, the app is sent back an error, so it can say
  so, rather than leaving you on a "can't connect" page, and the half-made connection is removed.
- **Hosted: connections no longer drop after a day.** An app connected to your hosted memory
  could stop working, and fail to refresh, about 24 hours after you signed in, because its tokens
  were tied to a short sign-in session in the browser. Connecting the same app twice from one
  browser also cut off the first connection. Connections now last until you disconnect them,
  they expire on their own schedule, or the account is deleted or suspended.
- **Hosted: a new account asks before its nights.** A new claude.ai account now starts with
  dreaming set to ask first. On a day that owes a night, the first chat answers you, then asks once
  whether to sort yesterday's memories now. Say yes and the night runs just as before; say "just do
  it each day" and it runs without asking from then on. Accounts that already exist keep their own
  setting. The `dream` and `reflect` tools now describe their launch as returning the night's
  procedure as text, and a new account's starter notes describe the nights either way.
- **Hosted: the sign-in email is styled.** It now looks like Counterparts' other emails: a
  button to sign in, the link again below it to copy, and the code set apart. The link, the code
  and the 15 minutes are unchanged, and a plain-text version still comes with it.
- **Hosted: you can tell your connections apart.** The account page names each connected AI as
  you know it (claude.ai, Claude Code, ChatGPT), shows the date and time it was connected and last
  used in your time zone, and says when one is signed out and can't reach your memory until it's
  connected again.
- **Hosted: the manual's store size is right.** The manual said a hosted memory holds up to
  1 GiB; it has been 100 MB since 2026-11-17.

## 0.4.3 — 2026-12-01

Quicker prompts, a fox with more to say, and two recall trials. Each prompt's memory step does less work: measured one at a time on a 14,000-memory store, the three changes took from 15 to 240 ms off the prompt hook, most of it on the first prompt after a pause. To get there the background worker adds two small indexes to the store and, about once a day after enough new memories, compacts the search cache; the store's format is the same (store v15, cache v7), nothing is migrated, and 0.4.2 opens a store 0.4.3 has used. Memories of something read keep what surprised the assistant, labelled paraphrases and unverified claims. With `"sessionArms": true` (0.4.2's setting), two trials split your sessions: one holds back for up to a week a quiet memory that keeps being rated unhelpful (from 2026-12-01), and one shows your standing preferences in full (from 2026-12-15); both are off without the setting. The sidebar's fox stays at work while agents run, with kits beside him, and shows memory moments and feelings. On the hosted service, ChatGPT can now sign in. No `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.2 is a reinstall with no store restore: `counterparts disconnect`, 0.4.2's install, then `counterparts connect`.

- **Each prompt's memory step is quicker.** Reminder dates, recurring dates, "already done" checks and
  beliefs are now read through indexes the store already had instead of walking every memory, and the
  embedding table's identity check is remembered between prompts rather than re-hashed each time. On a
  14,000-memory store the prompt hook took about 75 ms less. Nothing it says changes, and the store's
  format is the same.
- **Prompts after a pause are quicker.** Once a day, after enough new memories, the background worker compacts the
  search cache so the first prompt after an idle minute reads it in a few large pieces instead of thousands of small
  ones, and two small indexes let each prompt skip its last two reads of every memory. On a 14,000-memory store the
  prompt hook took about 240 ms less with its files cold and about 15 ms less warm. Nothing it says changes, and the
  store's format is the same: an older version opens it as before.
- **With `"sessionArms": true`, a trial that holds back what keeps not helping.** In about half your sessions, a
  memory that came up quietly in two or more earlier sessions and was rated "noise" or "on topic but not needed"
  every time, never useful, is left out of the quiet list for up to a week, then comes back; a later useful rating
  clears it at once. Memories you said, or about you or the two of you, are never held. Asking with `recall` still
  finds everything. `counterparts probe-oq4` and `counterparts mechanisms` show what it held and how the sessions
  that showed those memories rated them. Off unless the setting is on.
- **The fox stays at work while agents run.** A background agent still working after
  Claude's turn ended used to leave him lying down and napping; now he keeps the alert
  face until the last agent finishes, then relaxes.
- **Four new fox moments.** He tilts his head when you send a prompt, settles with a
  slow, pleased blink and a flick of the tail tip when a long stretch of work ends, and
  now and then licks a paw or scratches an ear with a hind foot while he sits.
- **Memories of something read keep more than the headline.** The words the assistant sees for `remember` and the
  end-of-session write-up now ask it to keep, past a reading's main point, what surprised it or what you would care
  about as its own memory; to keep a paraphrase, labelled as one, rather than dropping it for not being word for
  word; and to keep a striking claim it couldn't check, marked unverified. Quotes stay exact. On claude.ai,
  `remember` now carries the same reading guidance.
- **The fox's kits.** While agents work, he sits watching one small fox per agent at his
  feet (up to three): each hops out as its agent starts and back to him as it finishes,
  and he perks up when one returns.
- **Three memory moments on the fox.** Both ears go up with a small blue "!" when a
  reminder comes due; he noses the ground along a lighting trail when memories are
  linked; and he watches a leaf fall, unbothered, when something is let go. Bursts play
  one moment, and the linking and letting go play at most once every ten minutes.
- **With `"sessionArms": true`, a trial that shows your standing preferences in full.** In about half your sessions,
  when a memory about you or the two of you, like something you said about how you like to work, comes up quietly,
  it is shown whole, with its id, instead of as a short title: once a session, at most three at a time. It gives
  way to its title before any other quiet memory is dropped for room. `counterparts probe-oq4` and
  `counterparts mechanisms` compare the two halves. Off unless the setting is on.
- **The fox shows feelings.** When a memory is saved or comes to mind with a feeling, the
  fox shows its family: joy (the tail up and over, happy eyes), proud (sitting tall), warm
  (a slow blink and a small heart), calm (a long settling blink), curious (a head tilt and
  a "?"), sad (ears down), uneasy (ears back, eyes darting) or angry (a mild huff). At most
  one every three minutes, never while he lies down or naps, and never cutting another
  moment short.
- **Variety in writing and remembering.** A save now plays one of three notepads (writing,
  pausing to think, underlining it pleased), and something coming to mind one of three
  sparks (with a tail wag, or a glance and an ear flick), never the same one twice running.
- **Opening the memory is quicker after a pause.** Each prompt starts by opening the store, and two of its first reads
  used to pull most of the memories into the disk cache to answer questions about the cards, beliefs and other
  self-written rows (about a tenth of the store). They now read only those rows. On a 14,000-memory store, once the background worker has built its read indexes, the
  prompt hook took about 70 ms less with its files cold and about 15 ms less warm. Nothing it says changes, and the
  store's format is the same.
- **Hosted: ChatGPT can sign in.** Adding `https://app.counterparts.ai/mcp` as a custom MCP server in ChatGPT now
  reaches the Allow page, naming chatgpt.com, and connects (it was refused with "jwks_uri is not accepted by this
  server"). ChatGPT signs in like claude.ai and Claude Code do, as an app with no key of its own; for now it sees the
  same tools and wake as claude.ai.

## 0.4.2 — 2026-11-30

A small release. The night's page writer is shown the shape of what it sends again: since 0.4.0 most night writes stopped naming what they took off the self page and why, so those lines were kept as "set down, unnamed", rewordings weren't credited and a practice meant for a skill wasn't kept as one. Each night list's fields are named again, every night list is counted, and one the tool can't read is said back to the writer instead of dropped. What was kept unnamed before stays as it is. The memories that come up quietly are introduced as "Quietly available" instead of "ignorable" (a two-week trial). A new setting, `"sessionArms": true` in the configuration file, lets some recall changes run the old way in about half your sessions so `counterparts probe-oq4` can compare them; it is off unless you set it. No store-format change (store v15, cache v7), no migration, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.1 is a reinstall with no store restore: `counterparts disconnect`, 0.4.1's install, then `counterparts connect`.

- **Memories that come up quietly are no longer called "ignorable".** The line above them now reads
  "Quietly available (may be relevant; expand an id with recall before citing one):". Those quiet
  memories are where most of the useful recall turns up, so the old word undersold them; the ask to
  open one before relying on it is unchanged. This is a two-week trial and may be reversed.
- **The night's page writer is shown the shape of what it sends again.** Since 0.4.0 the self page
  tool listed `setDown` and `claims` as bare lists, and the reflection's `page` as a bare object,
  with no word on what goes in each entry. Most night writes then stopped naming what they took off
  the page and why, so those lines were kept as "set down, unnamed", rewordings were not credited
  to the writer, and a practice the writer meant to move to a skill was not kept as one. Each entry's
  fields are listed again (a line and a why; a sentence and the memories it rests on), and so are the
  other night lists whose fields no prompt names. Every night list is now counted (what was sent
  beside what was taken), and one the tool can't read is said back to the writer instead of being
  dropped without a word.
- **A setting for measuring recall changes: `"sessionArms": true`.** In the configuration file, it lets
  some recall changes run the old way in about half your sessions and the new way in the rest, and
  `counterparts probe-oq4` compares the two. Off unless you set it; nothing changes without it.

## 0.4.1 — 2026-11-30

A fixes release. The main one: recent Claude Code versions (from about 2.1.308) also write a copy of every message they send the model into the transcript, and Counterparts read those copies as conversation, so your words and replies were captured twice, the host's own lines ("Tool loaded.", system reminders) could reach memory and the start of a session's "Last said" line, and the end-of-session ask came early. Capture now skips them; a session already under way keeps its place, and what was captured before stays as it is. If Claude Code ever writes a kind of transcript line Counterparts doesn't know, doctor shows an amber "Transcript lines" with its name and count. Recall also stops reading the host's framing around another session's message or a subagent's report as your words, facts answers stop repeating a short memory's words under its own title, and settling two memories says to send the settle alone. No store-format change (store v15, cache v7), no migration, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.4.0 is a reinstall with no store restore: `counterparts disconnect`, 0.4.0's install, then `counterparts connect`.

- **Settling two memories says to send the settle alone.** The `settle` field and the hint
  that comes back with a write's neighbours now say: send settle by itself, the reason in
  `why`; a `text` sent beside it is stored as a separate new memory. A writer had been
  sending the new value as text too, and it was kept as a duplicate.
- **A facts answer no longer says a short memory twice.** When a memory with no title (or
  a title that is its words) fits whole on its numbered head line, its words aren't
  repeated beneath it. A longer memory, or one whose title is only the start of its words,
  still ends with its words.
- Asking for facts no longer repeats a short memory's words under a title that says the same, apart from a leading "the", the case of its first letter, or a closing period.
- `counterparts dream --help` no longer calls `ask` the default: a new install starts on `auto`; a memory started with `start-fresh`, or one with no setting, reads `ask`.
- Recall no longer reads the host's framing around another session's message or a subagent's report as the person's words: the lead-in line, the sender's tag, the hand-back note and the fixed footer are dropped, and the message itself is kept. A message another session sends in the middle of a turn no longer shows up in the wake's "Last said" line as yours.
- **Capture no longer reads the host's copies of what it sent the model as conversation.**
  Recent Claude Code versions (seen from 2.1.308) also write into the transcript a copy of
  every request message. These were taken for turns, so the person's words and replies were
  captured twice, the host's own lines ("Tool loaded.", system reminders) reached memory and
  the wake's "Last said" line, tool calls and recall lookups were counted twice, and the
  end-of-session ask counted the copies as typed turns and came early. A session already
  part-way through keeps its place: nothing is captured again and nothing new is skipped.
  What was captured that way before stays as it is.
- **Doctor says so if a transcript line of an unrecognised kind was passed over.** Capture now
  reads turns only from the transcript's ordinary user and assistant lines; any other line
  that names a speaker is counted by its kind on each session-end record, and a kind not known
  to be safe shows as an amber "Transcript lines" with its name and count (never its text).

## 0.4.0 — 2026-11-26

**From 0.4.0, Counterparts is source-available under the Business Source License 1.1, not MIT; 0.3.54 and every earlier version stay MIT.** Using it stays free for everyone, personally or at work, at a company of any size; building it into a product or service you offer others, or offering it as a hosted or API service, needs a commercial license, and each version becomes Apache 2.0 four years after its release. What you'll notice: on hosted, the sign-in email also carries a 6-digit code, the emailed link works in any browser after one press, and the account page opens with your dashboard and the setup steps. The memory tools take far less of every session's context (their text went from about 90,700 characters to about 26,300), `recall` is loaded from the start in Claude Code, and `remember` keeps a memory even when one of its fields can't be read, saying what it left out. Asking for facts reads a range of days and can look ahead ("next week"), and lists what else is due then. The start of a session no longer puts the same open item in front of you every day, dates "Coming up" by the sentence that names the day, and now carries a letter or person you wrote down in one folder into the next session in another, naming that folder. OpenAI's Codex can now use the same memory (`counterparts connect --host codex`, reading it as itself, not as your counterpart). In Claude Code, when a turn reads documents, web pages or letters, or sends a letter, and nothing is kept with `remember`, the end of the turn adds one line saying how many (never what or from whom); turn it off with `"noticing": {"enabled": false}` in `claude-code.json`. No store-format change (store v15, cache v7), no migration, and no `counterparts connect`: after upgrading, restart the dashboard and every open Claude Code session. Going back to 0.3.54 is a reinstall with no store restore: `counterparts disconnect`, 0.3.54's install, then `counterparts connect`.

- **Codex can use the same memory.** `counterparts connect --host codex` adds four hooks to Codex's
  `hooks.json` and a `counterparts` MCP server to its `config.toml` (both backed up first); then approve the hooks with
  `/hooks` in Codex and restart it. Codex gets the wake, recall on each prompt, the end-of-session ask and turns kept
  for write-up; it reads the memory as itself, not as your counterpart, and its memories are labelled with Codex and
  the model. No dreams, reflection or self page run there, and Windows isn't wired yet. `counterparts disconnect
  --host codex` takes out only what connect added. Details in QUICKSTART's "Codex (new)".
- **Hosted: an hourly cap on sign-up emails while spots are open.** While anyone can sign up by email, hosted counts
  the sign-in asks each hour; once 100 are counted (the operator changes it with `spots emails M`), a new address
  waits for the next hour and the page says "lots of people are signing up right now" to everyone alike. People
  with an account, or a live invite code, still get their link. The count is kept in the control database, so a deploy doesn't
  reset it.
- **Hosted (claude.ai): a lighter, plainer tool list, ready for Anthropic's connector directory.** The tools
  claude.ai loads are about 40% smaller (67 KB to 40 KB) and say plainly what each does; Memory status and recall are
  marked read-only (they save and delete nothing), and deleting a memory is its own tool, `delete_memory`, marked as
  one that deletes (hidden at once, erased after 24 hours, undo before then, as before). Claude Code's and Claude
  Desktop's tools are unchanged.
- **Hosted: Claude Code can sign in.** Adding `https://app.counterparts.ai/mcp` to Claude Code now completes the
  sign-in (it was refused with "invalid_redirect_uri").
- **Hosted: clearer error messages.** A refused request says what happened and what to do, instead of a bare number.
- **Hosted: account events and a deleted account's record are kept 12 months, then erased.** The record of account
  events (sign-ups, sign-ins, connections, exports, deletes: codes and ids, never content) used to be kept with no
  end. Now a row is erased 365 days after it was written. When an account is deleted, what's left of it (the marker
  that it existed and its event rows, with no email) is erased 365 days after the deletion. The account page's beta
  note, the deletion pages and the deletion email say so.
- **From 0.4.0, Counterparts is source-available under the Business Source License 1.1, not MIT.** Using it
  stays free for everyone, personally or at work, at a company of any size. Building it into a product
  or service you offer others, or offering it as a hosted or API service, needs a commercial license.
  Each version becomes Apache 2.0 four years after release. Versions released before this one stay MIT.
  Nothing changes in how it runs, and there's nothing to do after upgrading.
- **`recall` loads up front in Claude Code.** Claude Code keeps most MCP tools behind its tool search
  until they are needed; `recall` now asks to be loaded from the start, so a session can look
  something up without first searching for the tool. Its description is tightened to fit Claude
  Code's limit for tools loaded this way. Claude Desktop and claude.ai are unchanged.
- **Each turn's recall record says which check kept a memory's words from showing.** The
  `recall.decision` row now names the check that kept a memory's words off the turn (the strong
  floor, the cue fraction, the bar and so on), with up to five memories that did not show at all,
  closest to the threshold each one missed first. It holds ids and numbers only. What recall shows
  is unchanged.
- **Asking for facts reads a range of days as one stretch.** "Between 12 and 18 October", "from 12 October to 18
  October", "Oct 12-18" and the like now cover every day from the first to the last; before, only one of the two days
  was read (and "Oct 12-18" was read as December 18).
- **Asking for facts can look ahead.** "Tomorrow", "next week", "next month", "this weekend" and "the coming week" are
  read. A question whose days run past today, or that asks about today, also finds what is due in them by its
  reminder date, a repeating one by its next time. It leaves out a one-off marked done whose date is today or
  earlier, one due today that a newer memory says has happened, a repeat's time already marked done, and the old date
  of a reminder that was moved. Memories with no date of their own still come back for such a question, after the
  ones in the window.
- **A memory with a reminder date says so.** Where facts answers said "no event date" for a memory that had a reminder
  date, they now say "due" and the date.
- **Asking about the days ahead also lists what is due then.** A question about a topic with a window still to come
  ("what about the vet next week") answers with its matches as before, then lists the other reminders due in that
  window, by date and title, under "also due in this window", so a reminder the question's words didn't reach is still
  in sight. A repeating reminder is one line. The list isn't counted as matches.
- **An open item is no longer put in front of you every day.** "Still open" at the start of a session lists an open
  item the day it is new (in every session that day), then again 3 days later and 7 days after that, and then parks
  it: counted as parked, not listed. This holds whichever way the session-start text is put together. It is the same
  schedule a question waiting on you already followed when a conversation touched it, on one record for both, so an
  item already raised that way counts. A session nobody is reading (an agent's, a routine's, the night's own) follows
  the schedule without using it up. When everything open is waiting, "Still open" says how many and that none is due
  today. After updating, an open item nobody has touched in two weeks starts out parked, not new. Nothing is closed or
  deleted: `recall "still open"` still lists every item, the parked ones marked. Items with a date keep following
  their date.
- **A memory is never lost to a field that couldn't be read.** `remember` and `session_end`
  keep the memory and leave out only what they can't use: an unreadable date, a feeling word
  they can't place, a malformed trait, a number out of range, an unknown kind. The answer
  names each field it left out (`dropped`) and each value it read as something else
  (`readAs`). Before, any of these refused the whole memory and its words were lost.
- **Dates can be written as words.** A reminder date or the date something happened can be
  "next Friday", "Oct 15", "late October", "in two weeks" or "yesterday"; the answer shows the
  date it was read as.
- **Feelings can be written as plain strings,** like "self: relieved — the test passed" or
  "owner: frustrated". A feeling word that isn't on the wheel is placed on the nearest core
  from a thesaurus of a few hundred everyday feeling words, or from an obvious misspelling,
  and kept in your own words; one that can't be placed is left out alone, and said.
- **A write-up's memories are read like any other `session_end`'s.** Sent as one object, as
  a JSON string of a list or as plain text, they're read as the list they are, where before
  the write-up refused them. Text that starts like JSON but doesn't parse (a trailing comma,
  a list cut off) is refused so it can be sent again, on any `session_end`, instead of being
  kept as one memory of raw JSON.
- **A date and time written without a time zone keeps its day.** "2026-11-14T03:00" in a
  reminder date or the date something happened is the 14th, whatever zone the server runs
  in; before, a server in a different zone from yours could file it on the wrong day.
- **A host can turn the morning share off, or cap it.** A product built on Counterparts can set `shares: "off"`, or
  `sharesPerWeek` to a number, in its configuration (or through hosted's `createApp`). The night still reflects and
  writes its entry; it just doesn't offer a share. While shares are held, nothing that would change who it is goes
  unsaid: a thread it would have closed is listed as "may be done", and a change to its core waits for a night that
  can tell you. The cap counts the shares offered over the last 7 calendar days; 0 is the same as off, and with
  shares off a share offered earlier isn't told either. Without the setting, nothing changes.
- **The memory tools take far less of every session's context.** Their descriptions and field
  texts on Claude Code went from about 90,700 characters to about 26,300 (Claude Desktop's
  similarly), mostly by saying each field in a line and dropping the long lists of guarantees
  the tools printed (every guarantee is still enforced by the code). Old call shapes still
  work: feelings and traits as objects, the 0-1 relevance, emotional and predictive scores,
  and the rest are still read, though the schema no longer lists them.
- **"Still open" is for things that block something.** The `unresolved` flag now says it
  is for a decision the counterpart needs from you, a promise, or a dated check, and never
  for curiosity about how something went.
- **Day's end after skipped days writes about the last day you used it.** Day's end only ever looked at
  yesterday, so after a day or more away the last day before the gap never reached your page's Lately section.
  Now, when yesterday is empty, it looks back up to a week for the last day with memories that no night has
  written about yet. It never writes about a day twice and never works through a backlog.
- **The page's "ahead" lines are told to catch up.** The nightly writers are now told that a line about
  something ahead, once its day has come, should say what became of it where a memory tells, or be set down.
  Before, a page could keep "the wedding is ahead" after the wedding.
- **A host that sets the page's room tells the writers that room.** With `selfTunables.PAGE_ROOM_BYTES` set,
  day's end and the reflection were told the default 4,600 bytes and then sent back at the host's number. They
  are now told the host's number.
- **"Coming up" no longer pins a date to a sentence about another day.** When a memory's title or first sentence names
  a different day from the memory's own date (the CR-V listed "on 1 Oct" in a memory dated for Marisol's visit on the
  16th), the wake and recall "coming up" list it by the sentence that names its date, shortened to about a title's
  length: "His daughter Marisol is coming home from Denver Friday 16 to Sunday 18 October,". A title or first sentence
  with no date of its own still leads, and so does a repeating reminder. A number on its own ("3rd floor", "16GB",
  "PR #16") doesn't count as a date.
- **A plain reminder is told by the sentence that names its day.** The "Today: …" line you and the model see when a
  reminder you asked to be told comes due used the memory's title or first line, so a memory that opened with
  something else ("On 1 Oct Tomás listed Elena's grey 2014 CR-V…") was told as that, on the day of the visit it was
  dated for. It now uses the rule "Coming up" uses: "Today: His daughter Marisol is coming home from Denver Friday 16 to
  Sunday 18 October,". A title, a first line with no date of its own, and a repeating reminder still lead, and the
  same holds for a reminder told late and one crossing from another folder.
- **Hosted: each memory holds up to 100 MB.** Past it, Claude is told plainly that the memory is full, that nothing
  in it was lost and recall still works, and to email support@counterparts.ai for more room. A memory already over
  the limit keeps everything.
- **Hosted: the account page links the step-by-step setup** for adding Counterparts as a connector in Claude, beside
  the connector address.
- **Hosted: where a sign-up came from is kept with the account**, when the link to the sign-in page carried it: a
  short source tag, the origin of the site the person first came from, and the counterparts.ai page they landed on.
  No full URL, query or IP. It's erased with the account.
- **The plugin directory's copy of Counterparts ships in far fewer files.** Its JavaScript
  is now bundled into about 95 files instead of one per source file, so the whole plugin is
  about 270 files where it was 510, against the directory's limit of 512. Nothing it does
  changes, and the npm package and our own plugin are as they were.
- **Recall answers a turn faster on a big store.** Two of its reads had started walking every
  memory once the store grew: the tag priming that looks for a memory's neighbours, and the
  check for which subject is you. Both read their index again. The beliefs a prompt names
  now check for new beliefs once a turn, not once for each subject named. What recall shows
  is unchanged.
- **A plan the night closed no longer shows as overdue.** When the night closed an open, dated plan (an earlier
  release step a later release showed done), it left "Still open" but "Coming up" and `recall "coming up"` kept
  counting it as overdue once its day passed. Now a closed item reads "Was <date>" there, as anything nobody owes
  does, and it's overdue again if you reopen it. Nothing to do after upgrading.
- **A practice moved off the page makes one skill memory, not two.** When the nightly page
  write moved two lines to a skill with the same words (or words differing only in case and
  spacing), it made a skill memory for each; the next night's merge archived one, and a
  set-down went on naming the archived id. Now both set-downs name one skill memory, and
  words that match a skill memory already in the store name that one instead of making a
  copy.
- **Hosted: the sign-in link works in any browser, after one press.** Opening the emailed link now shows a page
  with a Sign in button; pressing it signs that browser in. Opened in a different browser from the one that asked
  (the link tapped in a phone's mail app, say), the page asks "Sign in on this browser as you@example.com?" first,
  and says so if that browser is signed in as someone else. Opening the link alone never uses it up, so a mail
  scanner can't spend it. The email says it works once, for 15 minutes, and signs in whichever device opens it.
  Finishing a claude.ai connect on another device now says to go back to the browser where you started.
- **Hosted: a new account opens on the setup steps.** Until an AI is connected, the account page starts with the
  steps that make it work in claude.ai: the connector address and the instructions, each with a Copy button, Always
  allow, and say hi. The beta note follows them.
- **Hosted: the sign-in page says "Sign up or sign in"** for someone arriving without an account session.
- **Hosted: the sign-in email also has a 6-digit code.** Read the email on your phone and type the code on the
  "check your email" page on your computer. The code works only in the browser where you asked for it, once, for
  15 minutes, and stops after five wrong tries (the link still works).
- **The hosted account page leads with what you came for.** Signed in, it opens with your
  address and Sign out, then a button to your dashboard, then the setup steps (until an AI is
  connected) or your connected AIs, your time zone, download and delete. What we keep and your
  choices, the same words as before in a few short paragraphs, sits under its own heading at
  the foot, with where to report a bug.
- **Signing in to hosted says plainly what to do.** The check-your-email page leads with one
  suggestion: click the link, or type the 6-digit code if it opens somewhere else. The invite
  code field says it's only for someone who was given one. The account page's setup steps
  match the site's new wording.
- **A letter or a person you wrote down in one folder reaches the next wake in another.** "Since the
  last night" now also carries a person memory that isn't marked work (a letter saved as the person who
  wrote it, say), at most one such line among its three, by the same strength and folder rules as the
  rest. A line written in another folder now names that folder: `- title (distribution, 11 min)`.
- **Still open's count is lighter.** Its last line reads `(N more of mine; recall "still open")`; the
  parked count is no longer in the wake (recall "still open" still lists the parked ones). An item the
  handoff above already names isn't listed or counted again under Still open.
- **Claude Code: a short nudge to keep what you read or sent.** When a session reads letters, web pages or documents
  (a PDF or an EPUB), or sends a letter, and no `remember` follows, the end of that turn adds one line saying how many
  (never what or from whom) and pointing at `remember`. It is off for sessions nobody attends, under observer and in
  folders set off. Turn it off with `"noticing": {"enabled": false}` in the configuration; add your own shell
  commands with `"bashPatterns"` (reads) and `"bashOutgoing"` (sends). `counterparts mechanisms` shows how often it
  fired and how often a memory followed. The `remember` tool now says to keep a struck line word for word with who
  wrote it, and that a letter is about the person who wrote it.

## 0.3.54 — 2026-11-10

**Hosted gets your dashboard (read-only: home, memories, your page and dreams), and hosted sign-up can open by spots instead of invite codes (closed until we open it).** What you'll notice on hosted: the account page links "Open your dashboard", which shows Home, Memories and Self; Subjects, Flow and Health say they're not on hosted yet. The sign-in page reads "Email me a link", with an optional "Have an invite code?". For local users: the dashboard's buttons work as before (their click handling moved, nothing new). No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.53 is a reinstall with no store restore: `counterparts disconnect`, 0.3.53's install, then `counterparts connect`.

- **Hosted: your dashboard, read-only.** The account page links "Open your dashboard" (`/dashboard/`): the local
  dashboard's Home, Memories and Self pages (the days, the memories, the self page, the dreams), served from your
  hosted memory and seen only by you. Nothing on it writes; the pages that read your computer (Subjects, Flow,
  Health) say they're not on hosted yet. The local dashboard and hosted's now share one server-side answerer, and
  every button's click handling moved from inline handlers to delegated listeners: the local dashboard looks and
  works as before. Its pages retry a request that was told to slow down.
- **Hosted: sign up with just your email while the beta has spots left.** The operator sets how many accounts
  hosted takes (`spots set N`); until it's full, a new address gets a sign-up link with no code. When it's full,
  the sign-in page says so and links counterparts.ai's waiting list. Invite codes still work, and are now an
  optional "Have an invite code?" field. Spots start at 0, so nothing opens until the operator says so.

## 0.3.53 — 2026-11-09

**Your page names what it sets down and tells more than corrections; the morning wake reads cleaner; things waiting on you come up when they're relevant, not as a pile.** What you'll notice: the morning after a night's page write, the wake can say "Set down from my page last night: …"; the wake ends with a "Carried forward" line, gives overdue items as a count with the oldest date, and names the session id in its first line; and now and then a line "Waiting on <you>, ask when it fits: …" when something you owe an answer on comes up in the conversation or at the week's session start. The wake changes are in the shaped wake (on for a store created since 0.3.46, or after `counterparts wake-shape on`). `remember` takes `story: true`. No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.52 is a reinstall with no store restore: `counterparts disconnect`, 0.3.52's install, then `counterparts connect`.

- **The page says what it sets down.** The self page stays within its room, so each night a new line pushes an old
  one out. Now the night's page writers name the lines they take out, with a short why, and anything taken out
  that wasn't named is recorded anyway; a line only reworded, or folded into a story still on the page, isn't
  counted as gone. Each line set down is kept as a memory, word for word. The next morning's wake names up to two
  ("Set down from my page last night: …"), and `recall "set down"` lists them all, newest first, with why and date.
  When life brings one up again (it's used, or a newer memory says it again), the night's writers are shown it and
  may put it back.
- **The page's stories are about growth, not only corrections.** On a store that keeps its page in its own form
  (`counterparts page-form own`), the night's page writers are told to keep a mix of story kinds (corrections that
  changed how the counterpart works, and also what went right, discoveries, and moments with the owner), and that a
  story earns its place if it would still teach something in a different project. Day's end is shown the day's
  memories about me or us with a small head start over the day's work, so a busy work day doesn't crowd them out.
  A practice on the page that is only about the work may move into a skill memory, which recall brings back when
  the work calls for it; the set-down record names it. On every store, `remember` takes `story: true` to nominate a
  moment as a story: the night's writer sees it first and still decides, and one it passes by fades like any
  other memory.
- **The wake says what it points at, once.** A reminder told in another session is listed again by title instead of
  "shown earlier", which that session never saw. The night's closing line no longer repeats a sentence the page or
  day's end already says, and the same line on a second morning shrinks to a clause. Overdue items get their own count
  with the oldest date. A handoff waiting on an answer with nothing new sinks below the others, and one more than a week
  old that nothing refers to stops being listed (still under `recall "handoffs"`). Every line under Elsewhere says when.
  "Last said" quotes a whole first sentence when it fits. "Last night" stops saying the run is under way once the
  dream is written up. And the wake's first line names the session id, which the `reflect` tool asks for.
- **What waits on you comes up when it's relevant, not as a pile.** An item waiting on your answer is no longer one of
  the wake's still-open lines. Instead, when a turn you start touches one, it's raised once after the recall block,
  with what it needs and how long it has waited; and a session's wake says at most one ("Waiting on <you>, ask
  when it fits: …"), the most relevant to the folder's week first, the same item there at most once a week. Each item is raised at most once a lived day across
  every session, then again after 3, 7 and 14 lived days, and then it's parked (still under `recall "still open"`).
- **"PW" before a version number is no longer read as a password.** 0.3.52's prose-password check redacted the
  version in "PW 1.48" (short for Playwright); a bare Playwright version after "PW" is now left alone, and short
  passwords after "PW" are still redacted. The manual and README say "most passwords" named in a sentence.

## 0.3.52 — 2026-11-09

**Counterparts now runs on Windows (new: tell us how it goes), and a password said in a sentence is no longer kept.** It also brings memory that fades on purpose as it grows: old per-turn records roll up, older release notes give way to newer ones, finished things stop being overdue, and the night closes items itself. What you'll notice: the morning's "Last night" can say in one line which open items the night closed; doctor has new Growth lines saying what is filling up and whether it leaves as fast, and a Recall steps line saying where recall's time goes; fewer overdue and still-open items at wake. One thing goes for good: the per-turn recall records (`recall.decision`, `recall.credit`, `recall.rated`) are now kept 30 lived days instead of 90, and on the first night after updating, the ones older than that are rolled up into one summary row per day (counts, the memories credited, the sessions) and deleted. If you want them, copy your store before updating. No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.50 needs no store restore: `counterparts disconnect`, 0.3.50's install, then `counterparts connect` (the rows already rolled up stay gone).

0.3.51 was packed but never published; everything it held is in this entry.

- **Doctor says where recall's time goes.** Each recall now records how long each of its steps took (finding words,
  this turn's meaning, the link walk, ranking, the gate, settled pairs, habituation, the render, and the rest), and
  `counterparts doctor` has a `Recall steps` line with the last week's median for each, largest first. It only
  measures: what recall shows is unchanged, byte for byte.
- **A password said in a sentence isn't kept.** "My wifi password is …", "the PIN is …", "pw for the router
  is …": the value is replaced with `[REDACTED:password]` and the sentence stays, so the memory still says there is
  one. Ordinary sentences about passwords ("I forgot my password", "the password field is empty") are left alone.
- **The raw conversation text gets the same stripping.** What's kept of a conversation until it's written up now
  goes through the same check as a memory before it's saved, on your machine and on hosted. Text saved before this
  version isn't rewritten; it's deleted on its usual schedule. Not every secret has a shape: don't paste things you
  wouldn't want kept.
- **Counterparts runs on Windows.** Install it with npm (`npm install -g counterparts@latest`) and Node 22.15 or newer,
  then `counterparts` and `counterparts connect` as on macOS and Linux, from cmd, Git Bash or PowerShell (where
  Windows' default policy refuses npm's scripts, `counterparts.cmd` works). The hooks `connect` writes run whether
  Claude Code uses Git Bash or PowerShell for them, and the memory tools register with Claude Code installed either
  way (its installer or npm). It's new and has few users yet: tell us how it goes. Under WSL it works as on Linux.
  QUICKSTART's "On Windows" says what differs.
- **Old routine work notes fade faster once a newer one moves on.** When a newer work memory in the same folder
  says a later version in the same series was released or published ("0.3.50 released"), the night fades the
  older status note ("0.3.46 ready to publish", "0.3.47 after-publish steps") the way a revision does: it
  stays findable by id and in facts (folded under the newer one), labelled earlier, drops out of the wake's
  lines, and can be undone. Only routine notes nobody used: anything the owner said,
  anything felt, anything about the owner, us or me, and open items keep their slow fade.
- **A done memory is never overdue.** A memory marked `status: done` whose date is today
  or already passed now reads that date as when it happened: it leaves Coming up (due
  today included), the overdue count and the plain-reminder line, older memories
  included. Writing one through `remember` or `session_end` stores the date as
  `occurredOn` and says so beside the memory. A repeating reminder is unchanged: a done
  there still closes only this time.
- **Old chapters stop turning up as footnotes.** A journal chapter whose last entry is two weeks
  (14 lived days) old or more is no longer offered beside a prompt, so its slot goes to another
  memory. It's all still kept: asking (facts or meaning), opening it by id, the wake and the
  night read it as before.
- **Doctor says what is growing and whether it leaves as fast.** Five new lines, `Growth:
  memories`, `event log`, `cue pairs` and `dream queue`, plus new and swept edges on the
  `Association` line: how full each is, what came in and what left over the last 7 lived
  days, and which is faster. The memories line also says how many nights the prune takes to
  get round the store, and counts the kinds it never takes (the journal, chapter copies,
  handoffs, cards) apart.
- **The per-turn event rows are kept 30 lived days, not 90.** `recall.decision`,
  `recall.credit` and `recall.rated` make up most of the event log. Each day of them is
  summed into one kept row before it goes. The all-time numbers read those sums beside
  the rows still kept, so they don't shrink: the dashboard's counts, `counterparts
  mechanisms`, `probe-oq4`, a memory's days used and the sessions seen. Everything else in
  the log keeps 90 lived days. The table of what each recall turn showed goes after 30 too.
- **The night closes done release steps itself, and stops asking.** When a work memory in a folder says a release
  happened ("0.3.50 released"), the night closes the open items in that folder that were earlier steps of the same
  series ("0.3.46 ready to publish", "0.3.47 after-publish steps", "0.3.48 cut"). Each close is recorded with its
  reason and the memory that showed it, and the next wake says what closed in one line under "Last night". A
  question to the owner is never closed this way. What only might be done (a pinned build whose series moved on, a
  PR a later memory says merged, or what the night's reflection wasn't sure of) is no longer asked about in the
  morning share: `recall "still open"` marks it `mayBeDone`. Say one isn't done and it reopens (the reflect tool's
  `reopen`, or a write that updates it and says it's still open).
- **A reminder to do something in one folder is said in that folder.** A plain reminder written as another folder's
  work no longer shows whole in this folder's wake, above it, or in the terminal line: it waits for its own folder
  (and any folder joined to it as one project), whose first wake that day says it whole, even when another folder
  woke first. Elsewhere, "in other folders" names it by folder and title (up to two, when there's room) and
  `recall "coming up"` lists it. Reminders about you, us or me still show in every folder, once, then fold to
  "shown earlier". A claude.ai chat, which has no folder, is told only those personal ones.
- **A deadline in a folder you didn't open still reaches you.** A folder's reminder that went unsaid because no
  session ran there is said once, two days you used Counterparts after its day, in whatever session you're in,
  with its folder named ("garden: send the invoice, due Wed 4 Nov 2026"). It never interrupts a prompt, and
  checks you set for yourself wait for their folder.
- **Doctor tells a quiet folder from a missed reminder.** A reminder due while its folder had no session is an info
  line, not a warning; it's a warning only if it still wasn't said after that one crossing.
- **An open thread marked "world" stays in its folder.** Something the world owes (a reply, a dated check) is in the
  Still open of the folder it was written in, not every folder's. So is a dated item marked world.
- **A write names the open items it looks like it settles, from any folder.** When a
  memory you write through `remember` or `session_end` says something was done ("0.3.47
  published", "#760 merged"), the result lists up to three open items whose subject it
  matches, wherever they were written, with their folder, and asks you to close any that
  really are settled (`updates` + `unresolved: false`). Nothing is closed on its own. An
  item that was a question to the owner says that only their answer closes it.
- **The remember tool no longer promises mood-matched recall.** Its feelings text said a
  memory's mood would help find it again; mood has carried no weight in recall since October,
  so the promise is gone.
- **Hosted: a command-line step exits only after its output is written.** Under bun, the
  operator's commands (`migrate-keys` and the rest) could exit before what they printed
  reached a pipe, a Railway log included; they now wait for it (five seconds at most).

## 0.3.50 — 2026-11-06

**Write-only backups for hosted: a leaked environment can no longer open a backup.** This release changes only hosted Counterparts (app.counterparts.ai). Its backup keys used to be openable with a key kept in the server's environment; now the server keeps that key on its own disk and puts each backup key in the bucket sealed to a recovery key whose private half is kept offline, so the server can write those keys and never read them back. For every store made from now on, the environment and a copy of the bucket together open nothing. The stores that already existed before the operator's one-time migration keep their keys, so a copy of the bucket taken before it, together with the old environment key, still opens their backups; that is accepted for those stores only, and is why the migration runs before anyone outside the family is invited. The npm package, Claude Code and Claude Desktop behave exactly as in 0.3.49. No store-format change (store v15, cache v7), no migration on your machine. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.49 needs no store restore: `counterparts disconnect`, 0.3.49's install, then `counterparts connect`.

- **Hosted: backups are write-only.** Each store's backup key, and the key for the account
  and sign-in databases, is put in the bucket sealed to an offline recovery key: the server
  can write it and never read it back. The key the server uses day to day lives on its own
  disk, never in its environment and never in a backup. Restoring after a lost disk takes the
  recovery key, typed in by the operator for that one step.

## 0.3.49 — 2026-11-06

**The hosted beta note, and the app's front door no longer 404s.** This release changes only hosted Counterparts (app.counterparts.ai): the account page now says what the beta keeps and how to delete or download it, and the bare address opens your account instead of answering "Not found". The npm package, Claude Code and Claude Desktop behave exactly as in 0.3.48. No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.48 needs no store restore: `counterparts disconnect`, 0.3.48's install, then `counterparts connect`.

- **Hosted: the account page says what the beta keeps.** Right under who you're signed in as,
  one paragraph says what hosted Counterparts stores and what it doesn't, how the disks and
  backups are encrypted, how to delete one memory or the whole account, how to download it,
  and where to send a bug (GitHub issues) or anything else (an email address).
- **Hosted: app.counterparts.ai/ opens your account.** The bare address used to answer "Not
  found"; it now goes to the account page, which asks you to sign in first if you aren't.

## 0.3.48 — 2026-11-06

**A lighter tool list for claude.ai, hosted pages that look like counterparts.ai, and a README that explains itself.** On claude.ai the tool list a chat loads is about a third smaller; Claude Code and Claude Desktop get exactly the tool list 0.3.47 gave them. The hosted sign-in, Allow, account, delete and error pages take counterparts.ai's look, light or dark as your device is set. The README's first screen, which is also the npm page, says what Counterparts is and what the first run does. No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.47 needs no store restore: `counterparts disconnect`, 0.3.47's install, then `counterparts connect`.

- **The README opens by saying what it is: long-term memory for Claude Code, written by
  Claude itself.** Its first screen, which is also the npm page, now leads the install with
  npm (bun on the next line), says what the first run asks and changes, and has a short
  "What it remembers, and where it lives" section, with a link to counterparts.ai's guide to
  Claude Code's own memory. The npm description and keywords name Claude Code too.
- **claude.ai's tool list is about a third smaller.** The list a claude.ai chat loads went from
  about 92 KB to 65 KB (roughly 10k fewer tokens on every turn once memory is in use). The
  field descriptions are shorter, and the guarantees that change nothing about how Claude calls
  a tool are no longer spelled out there, though they are still enforced. Words that weren't
  true on claude.ai are gone: a terminal, folders, the end-of-session ask, the dashboard.
  Claude Code and Claude Desktop get the same tool list as before.
- **Hosted pages look like counterparts.ai.** The sign-in, Allow, account, pending-delete,
  error and done pages share one inline style in the site's look: its light face by default,
  its dark one when the device is set to dark. No page's words, fields or routes changed, and
  the content security policy is the same.

## 0.3.47 — 2026-11-04

**Folded reminders, honest folders, refused calls kept out of your wake, compacted sessions remembered, and delete one memory from chat (hosted).** With the wake's shape on, a reminder a session started today already showed you folds into one line in later wakes that day. A dream files work under the folder it came from, another folder's dated work is counted rather than listed as due today, and other folders go by their names, not their paths. A memory about a refused tool call or a declined permission prompt stays out of the wake and the footnotes, and a morning share no longer asks for a tool call to mark it told. What you say after a conversation compacts is written up at night. "Delete the memory about X" works in chat, on hosted and locally, with 24 hours to undo it. Also: a hosted download opens in a local install and answers straight away, the redactor keeps tokenizer code readable and catches more secret names, and uninstall names the right remover. Existing stores' starter notes about deleting change once, only where they are still exactly as they started. No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.46 needs no store restore: `counterparts disconnect`, 0.3.46's install, then `counterparts connect`.

- **A reminder you were already shown today folds in later wakes.** With the wake's shape on, the first wake of the day
  lists a plain reminder due today whole; a later wake that day, in a session that started today, counts it instead
  (`2 due today, shown earlier; recall "coming up"`). A compaction's wake folds nothing, and a reminder told only in
  last night's session after midnight stays whole. Dated items that aren't plain reminders show whole as before.
- **The manual's section index says what is inside each section.** `recall` with the handle
  `manual` now lists every section with a line that names its contents (the phrases, the
  tools, the commands), so looking for how to pause or how reminders work no longer means
  guessing from a generic opening sentence.
- **On claude.ai, the first chat of the day runs the night.** Before answering you, Claude
  sorts the day before (day's end, a dream, a reflection, about half a minute), then
  answers in the same reply and says "I sorted yesterday's memories just now. Tell me if
  you'd rather I ask first next time." One chat at a time is told (a later one only if the first never
  ran it), and none once a night has run, whether from another chat or your nightly routine. Say "ask first" to have it
  ask before it starts, or "no dreams" to turn nights off. A nightly routine still works,
  once Counterparts' tools are set to Always allow (the routine's form lists only those).
- **The night names its conversation on every step.** The dream's prompt now passes the
  session on its propose and journal steps too, so with two chats open a night's changes
  stay with the chat that runs it.
- **Tokenizer code is no longer redacted.** Code lines that assign one identifier to another
  whose last word is token, key or id (`pad_token` set to `eos_token`; letters only, no digit,
  lowercase name, `=`) are kept as written; env vars, YAML, passphrase-shaped
  values, quoted values, digits and passwords still redact as before.
- **More credential names are redacted.** `passphrase`, `db_pass` and other `*_pass` names,
  a whole-name `pin` with a numeric value, `private_key`, `signing_key`, `session_key`
  and a bare capitalised `AUTH=` / `BEARER=` now keep their name and lose their value;
  `pin_memory=True`, `session_key_fn` and key-file paths such as `private_key = "keys/a.pem"`
  stay readable.
- **Prefixed PINs and suffixed AUTH are redacted too.** `user_pin`, `SIM_PIN`, `PIN_CODE`,
  `pinCode`, `gpgPassphrase` and `BASIC_AUTH=` keep their name and lose their value.
- **Ask Claude to delete one memory, with a day to change your mind.** On hosted and on a local
  install, "delete the memory about X" makes Claude find it, say which one it is, and delete it:
  it's hidden at once from recall, the wake, footnotes and the night, and erased for good after
  24 hours. "Undo that" brings it back whole before then; recall's handle `deleted` lists what's
  waiting, and the wake counts it. On hosted the erase runs on the server's own timer and the
  backups let go of it within about a day after (the hosting provider's own short-term disk
  snapshots rotate on its schedule); on a local install it's erased at the first
  session after the 24 hours. `counterparts remove <id> --confirm` still deletes at once, and
  finishes a memory deleted in chat.
- **Recalling a removed memory by its id no longer fails with an internal error;** it reads as
  not found.
- **The starter notes say so too.** Two of them changed with this: the one about seeing and
  changing what Claude keeps now says one memory can be deleted in chat and undone within a day
  (on hosted it used to say a memory couldn't be removed yet), and the tips list gains "Delete
  that". On hosted, the note on how memory works gets the new night words too (the day's first
  chat runs the night). An existing install gets the new words once, at its next session, but only
  where those notes are still exactly as they started; one you corrected or let go stays as it is.
- **Uninstall names the right remover and cleans up after itself.** Its last line says
  `npm uninstall -g counterparts` for an npm install and `bun remove -g counterparts` for a
  bun one (both when it can't tell), where it used to say the bun line to everyone. When it
  takes its hooks out of `~/.claude/settings.json`, it also removes the backups of that file
  that connecting and disconnecting kept, and says so when the file is left as `{}`. When
  there were no hooks of ours in the file, the backups stay and it says where.
- **The docs say what goes over the network.** README, the quickstart and setup now say the
  one request Counterparts makes of its own: a daily check of registry.npmjs.org for the
  newest version number, sending nothing about you, and how to stop it (`"updateCheck":
  false` in the configuration, or asking Claude to stop the update reminders). The export example now
  works as shown (`--out` with `--passphrase` or `--plaintext`), and the docs say no command
  opens an encrypted export yet.
- **Work stays in its own folder, and folders go by their names.** A dream now files what it writes
  under the folder its memories came from, so a summary of one repo's work no longer shows up as
  another repo's news. Work drawn from several folders goes to the one most of it came from;
  something personal drawn from several folders belongs to none, so it reaches them all. Another folder's dated work
  is no longer listed as "Due today" in this folder's wake: it is counted under "in other folders"
  (personal reminders still reach every folder). And the wake names other folders as `sim` or
  `paper` instead of their full paths, falling back to the path only when two folders share a name.
- **A morning share no longer asks for a tool call to mark it told.** When last night's share
  reaches a session, handing it over marks it told, so a new person isn't shown a permission
  prompt for bookkeeping they have no context for. A session that still calls `reflect` with
  `told` gets a plain yes.
- **A memory about Counterparts' own refused calls stays out of your wake.** When a session
  writes down that a tool call was denied, that a permission prompt was declined, or what it
  couldn't do (a slash command, a tool it doesn't have), the memory is kept without a date, an
  open thread or a "me", "us" or owner mark, so it never leads Coming up, the wake's news or
  a prompt's footnotes; asking for it still finds it. The person's own words about a prompt
  are kept as usual.
- **What you say after a conversation compacts is written up, even when the session had
  already saved its own notes.** A session that wrote its handoff or chapter, then compacted,
  then carried on for a few quick lines used to have those lines treated as a short closing
  tail and never written up. Now anything said after a compaction counts as not yet
  recorded, so the next night writes it up, unless the session records itself again after
  the compaction.
- **Hosted: `/readyz` says when backups stop reaching the bucket.** The hosted server now checks
  every 10 minutes that its backups are actually landing in storage, not only that the backup
  process runs. After 30 minutes with nothing landing, `/readyz` answers `503` with
  `backups: "stale"`, and the log says so with a `backup.uploads.stale` line. A fresh start gets
  those 30 minutes before it can read stale.
- **Hosted: invite codes now expire after 7 days.** A code that leaks later can't sign anyone up. Codes made before
  this change keep working until they're used. Every page from app.counterparts.ai now tells your browser to use
  https only, and the server no longer advertises two sign-in features it never used (DPoP and the library's own
  sign-out page).
- **A hosted "Download my memory" file opens in a local install and answers questions straight
  away.** The download carries only the memory file, not its search index, so a question used to
  find nothing until `counterparts verify --rebuild` was run by hand. Now the first session that
  opens a memory with an empty search index rebuilds it, whichever way it opens (Claude Code,
  Claude Desktop, the console, the background worker). Search by meaning fills in as usual.
  `counterparts doctor` shows a "Word index" line when the index is empty (amber) and for a week
  after an open rebuilt it, and `counterparts ask`, which only looks, says why it found nothing.
- **Starter notes follow the memory to where it's opened.** A hosted memory opened by a local
  install gets the local wording of its starter notes (terminal commands instead of the account
  page), and a local memory opened on hosted gets hosted's. Only notes still exactly as they
  started change; one you corrected stays as it is.
- **The manual has a section on taking your hosted memory home:** where the downloaded file goes,
  that it replaces the local memory there, and to export the local one first.
- **Hosted's account page:** the download is now marked as not encrypted ("keep it somewhere
  safe"), and the delete section says a single memory can be deleted by asking Claude, with 24
  hours to undo it, instead of saying it can't.

## 0.3.46 — 2026-11-03

**New stores get starter memories and the new wake layout; existing stores barely change.** A store `counterparts install` (or `start-fresh`, or hosted signup) creates begins with eleven starter notes, "told, not lived", counted apart from your own memories, and its sessions start in the wake's shape, which now opens with what happened since the last night, steps an old handoff down to one line, drops empty sections and settles dated things that already happened. A store that already exists gets no starter notes and keeps its wake-shape setting; where the shape is on (`counterparts wake-shape on`), its wake gains those same changes, and on any store a reminder that a newer done memory says already happened is no longer told as due. Also: write-ups leave out permission prompts and refused tool calls, the first meeting asks easier questions, a manual ships with every install (`recall` the handle `manual`), a memory called noise twice stays quieter for 14 lived days rather than 7, and the plugin downloads its program once. No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.45 needs no store restore: `counterparts disconnect`, 0.3.45's install, then `counterparts connect`.

- **A memory two sessions called noise now stays quieter for two weeks, not one.** Rated 0 in two sessions within 14 lived
  days (it was 7), it faces the same raised bar until those ratings age out or a later 2 or 3 clears it. A turn that
  reaches it strongly still shows it. Right after installing, the longer window starts counting at the next rating.
  `recall.HABITUATION_WINDOW_DAYS` back to 7 undoes it.
- **The plugin downloads its program once on Ubuntu 26.04.** On a computer with no Bun or Node,
  the hook and the memory server starting together could both download the program (about
  56 MB), because that Ubuntu's `mkdir` can tell two processes they each made the same
  directory. The launcher now takes its lock with the shell itself. The same double download
  could follow a download that died, on any system, and now doesn't. Nothing unchecked ever
  ran: each download was checked and moved into place in one step. And on a Mac whose `sh`
  is zsh, a first start now downloads the program at all: it used to say "getting ready"
  and never start.
- **Hosted: Litestream's own log lines reach the server's log.** A backup that fails to sync (a refused upload, an
  R2 permission error, a rejected encryption key) now says so in the log, and a redeploy's log shows Litestream's
  final sync finishing. Before, those lines were dropped and only the process being up was visible.
- **Hosted: the restore drill is in the repository, and the KEK check is by fingerprint.** `hosted/drill/drill.sh`
  restores production's deployed image from a drill bucket on R2 with a throwaway key, and writes its results outside
  the repository. The offline copies of the key are now checked by a short fingerprint against Railway's, so the real
  key no longer goes into a drill. The runbook says what to do when a restore refuses a mistyped key.
- **Recall's per-conversation bookkeeping no longer piles up.** The record of what each
  conversation was already shown (so nothing repeats) is now cleared once a conversation
  has gone unused for the retention window, 90 days of use by default, in the nightly run
  beside the old-version cleanup. A conversation used inside the window keeps all of it.
- **A new store starts with eleven starter memories, "told, not lived".** `counterparts install` (and
  `start-fresh`) and hosted signup plant a short set about how this memory works and how to use it well, in each
  surface's own words, marked with the source `told` and the set's version in the store's meta. They start weak,
  fade unless used, and can be corrected or removed like any memory. Recall fills its footnotes with every lived
  memory first and never shows a starter one loud; the deliberate `recall` ranks one below a lived match of
  comparable score. The night, the wake, the core, beliefs and cards never read them. An upgraded store never gets
  them. No store-format change.
  `status`, doctor and the dashboard count them apart ("0 memories · 11 starter notes"), and `uninstall` says how
  many of the memories it counts are starter notes. `init` still makes a bare store; the harness `week` starts with
  the set unless given `--no-told`.
- **Nightly write-ups leave out permission prompts and refused tool calls.** When you decline a
  permission prompt, the host's "interrupted for tool use" line no longer reaches the write-up
  of that conversation, and whoever writes a session up (the nightly catch-up, or the next
  session pointed at it) is told that permission prompts, refused tool calls and the
  memory system's own notices aren't things that happened between you, unless you talked
  about them. A night had saved "declined permission to mark a note delivered" as a memory.
- **The first meeting asks four questions now, and easier ones.** After your week, it asks "What are you working
  on right now?", then what you've been into lately that has nothing to do with work, then a good Saturday. "What do
  you love most about what you do?" is gone, and so is "What got you started building things?". A meeting already
  under way when you update finishes as it started: the answers it gives under the old questions are still kept.
- **Starter memories no longer push out a lived memory.** On a new store, a seed that shared a word with the question
  set the deliberate `recall`'s "weak match" bar, and a lived memory found by meaning alone fell under it ("which
  coffee maker do we own?" lost the note about the espresso machine). Facts mode now lists every lived match before
  any starter one, and judges a lived match only against lived ones. The turn's footnotes read their floors from the
  lived memories too, so eleven starter notes no longer double the bar a young store's memories must clear (a
  starter memory still faces the stricter whole-store bar, so a loosely matched seed is not footnoted on a turn nothing lived answers). The
  single-binary check now runs on every pull request that touches `src/`.
- **The counterpart has a manual.** `docs/manual.md` says how Counterparts works and how to
  use it: the everyday phrases, folders, nights and dreams, seeing and changing what's kept,
  export, backup and uninstall, checking health, and how hosted differs. It ships with every
  install, so it matches the version you run and works offline. Your counterpart opens it
  with `recall`'s handle `manual` (a list of sections), and `manual <section>` opens one.
- **The wake knows yesterday's news.** In the wake's shape (on for new installs, below), a session start opens, after
  the page, with "Since the last night:": up to three of the strongest things about you, or about the two of you, saved since the last
  night ran, from any folder that's on. Something said in another folder this morning (a launch, good news from the vet)
  no longer waits a night to reach the next session. Nothing new, no section.
- **An old handoff stops leading the wake** (the wake's shape, as the next one). Half a day after a folder's last handoff, once another session has worked
  there and left something, the handoff shows as one line with its age and how many sessions came since, after what they
  did, instead of whole and first for days. A quick check-in that saved nothing, or a session still open beside yours,
  leaves it whole.
- **No empty sections in the wake.** "Nothing open.", "Nothing dated." and "Open here now: no other session." are gone,
  with their headings: a section with nothing in it isn't printed.
- **Something that already happened stops being "due today".** When a newer memory marked done says a dated thing
  happened (the shop launched a day early), its reminder isn't told and it leaves Coming up. Only on or after its day,
  and only by a memory from the day before it or later, so last week's vet visit never settles this week's.
- **A new install starts with the wake's shape on.** The top-down wake (where this folder stands, elsewhere, coming up,
  still open, yesterday, last night, each said once) is now how a new store's sessions start. A store that already existed
  keeps its setting (`counterparts wake-shape on|off|default`).
- **Help no longer says export is encrypted by default.** It never was: export refuses until you pass
  `--passphrase` (encrypted) or `--plaintext` (said on purpose). `counterparts --help`, `counterparts export --help`,
  the README and the quickstart now say so.
- **On claude.ai, the `scope` tool speaks of one memory, not folders.** Its description, its read and the refusal
  while memory is off or paused say one account is one memory, to pause, turn off and turn back on; they no longer
  show the server's file path or a `counterparts scope` command nobody on claude.ai can run. Claude Code's and
  Claude Desktop's words are unchanged.
- **A new store's starter note on using memory well points to the manual** (`recall` the handle "manual"). Stores
  that already exist keep their notes as they are.

## 0.3.45 — 2026-11-01

Nearly nothing you'd notice changes. **One thing happens at once: the first pass after upgrading deletes the raw copies of notes saved with no session or with `counterparts note` that are already past their age (3 days once the memory has landed, 14 whatever). Memories aren't touched, and raw text deleted this way doesn't come back, even if you go back to 0.3.44.** Learned cue words skip path fragments and acknowledgements. A memory that couldn't be saved can be sent again. A laptop's sleep no longer stops the night's work, and a headless session leaves the night to the next one a person starts. No store-format change (store v15, cache v7), no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.44 needs no store restore: `counterparts disconnect`, 0.3.44's install, then `counterparts connect`.

- **Learned cue words skip path fragments and acknowledgements.** Words from file and socket paths (`tmp`, `uds`, ...),
  hex ids, and replies like "sounds good, go ahead" no longer wire themselves to a memory, and what they learned before
  is ignored. Nothing in your store is changed.
- **Notes saved with no session, or with `counterparts note`, now lose their raw copies on time.** Those copies shared
  a label, so each new note restarted the clock for the old ones, and with a note every couple of days the oldest was
  never deleted. Each now goes on its own age: 3 days once its memory has landed, never more than 14. The memories
  themselves aren't touched. The first run after updating deletes every such copy already past those ages, at once;
  doctor's Raw transcripts line says how many.
- **A laptop's sleep no longer stops the night's work.** A night's watchdogs count time awake now, so a machine that
  slept mid-run picks up where it left off instead of killing the child on waking. What a run slept through is on its
  row, and a run that's asleep isn't read as lost, so no second one starts beside it. A child that's really stuck is
  still stopped on schedule.
- **A headless session no longer starts the night.** `claude -p` and the Agent SDK leave it for the next session a
  person starts, which runs it as usual, so nothing is lost by waiting. `counterparts catch-up` is run by hand as before.
  A store that only headless sessions use gets no nights, and doctor says so after two days.
- **A memory that couldn't be saved can be saved again.** When the store was locked or full
  at the moment of writing, the note was recorded as handled anyway: nothing was stored, sending
  it again was refused as a duplicate, and its raw copy started its 3-day clock, along with
  everything else that session had said if it was a `session_end`. Now nothing is marked
  until the memory is on disk, so sending it again saves it once, and an unsaved note's words
  stay owed for a later write-up. `remember` says what happened and to send it again, and the
  failure shows in doctor. A write-up part with a memory that didn't land stays open to be
  sent again, unless it's the last part and another memory from it landed; then the reply
  says to save the rest with `remember`.

## 0.3.44 — 2026-11-01

Nothing you'd notice changes by default. `counterparts page-form own` is new: one store's nightly writers amend its self page in the page's own form, and it's off until you set it (`counterparts page-form default` puts it back). The core door's shadow has stopped recording; what becomes core is decided exactly as before and nothing in it moves. No store-format change (store v15, cache v7); the switch is one setting kept in the store, with no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.43 needs no store restore: `counterparts disconnect`, 0.3.43's install, then `counterparts connect`; 0.3.43 ignores the switch.

- **A store can keep its self page in its own form.** `counterparts page-form own` tells the nightly writers to amend
  the page keeping its sections and headings, dated stories where it tells stories, instead of keeping "## How I
  work" as a few short lessons. Off unless set, one store at a time; `counterparts page-form default` puts it back.
- **The new way of deciding the core no longer runs in shadow.** 0.3.36 started it beside the old one, recording each
  night what it would have let in or kept out. Those records have stopped. The core is still decided exactly as it was,
  and nothing already in it changes. The code stays in place, and `physics.CORE_DOOR_SUPPORT` set to `"shadow"` turns
  the records back on.

## 0.3.43 — 2026-11-01

Nearly nothing changes by default. A folder you set off, observer or paused no longer puts its plain work reminders in the line above the wake: one is said if the folder is turned back on within a week of its day, and doctor counts the ones waiting. `recall "elsewhere"` lists the other folders the way the wake's Elsewhere reads them. The wake's new shape is in, switched off: with it off, every wake is byte-for-byte what 0.3.42 writes, and `counterparts wake-shape on` turns it on for one store (`off` or `default` turns it back). No store-format change (store v15, cache v7); the switch is one setting kept in the store, with no migration. Nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.42 needs no store restore: `counterparts disconnect`, 0.3.42's install, then `counterparts connect`; 0.3.42 ignores the switch.

- **The wake's approved shape, built, and off.** One section per question, no item twice, and a thing that doesn't fit becomes a whole
  title and a door. Nothing changes until it's turned on, one store at a time, with `counterparts wake-shape on`.
- **Two new doors work either way:** `recall "coming up"` lists what's due by whole title, and `recall "handoffs"` lists this
  folder's handoffs with what came after the newest.
- **`session_end` now asks a handoff to lead with what comes next**, as `next: X (waiting on Y)`, and to retire a finished one.
- **`recall "elsewhere"` lists the other folders a wake's Elsewhere had no room for**, in its order and by its rules, with the shape
  on or off. The shaped wake's `+N more folders` now points there, and its count is what the door lists past the lines it printed.
- **A plain reminder from a folder set off, observer or paused isn't said above the wake any more.** It isn't marked told either: turn
  the folder on and it's said then, on its day or within the week after. One marked about you, or with no folder, is still said
  wherever it was written. Doctor no longer counts one held back as missed, and its Fired line says how many are held back. With the
  wake's shape off, the wake's own Coming up still lists it, as 0.3.42 did; with the shape on, it doesn't.

## 0.3.42 — 2026-10-30

The wake is cleaner: it no longer lists bare ids, "Might be relevant" is gone once a store has its page, and where this folder stands is one block, led by the newest handoff. Yesterday's day summary shows again when a late write-up of another day used to hide it. Turns are faster on a large store and a late one is shown rather than lost. A folder set off, paused or to observe now stays out of the night and the catch-up, and a folder setting file that won't read stops the night and says so instead of thinning the page. No store-format change (store v15, cache v7), and nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. The first background run after updating builds recall's new index by itself, about half a second, no migration, and the cache file grows by about 15 MB. Going back to 0.3.41 needs no store restore: `counterparts disconnect`, 0.3.41's install, then `counterparts connect`.

- **The work after each turn takes about a third of the time.** On a store of about 5,000 memories
  the background process each turn starts took 3.4 s and now takes about 1 s, mostly from no longer
  opening 60 full memory cards to write the sidebar's file. The file says the same. `counterparts
  log` now shows where each of those runs spent its time (`runner.steps`).
- **Turning a folder off now reaches the sessions already captured there.** The night's catch-up,
  `counterparts catch-up` and the write-up pointer used to take every owed session whatever its
  folder's setting, so a later night could write memories from a folder you had since set off. A
  session in a folder that is off, observer or paused (a subfolder of one included) is now left out,
  isn't counted as owed in doctor or by the night, and shows as such in `counterparts coverage`. A paused
  folder you resume is owed again until its text ages out. Memories already written stay as they are.
  While `scopes.json` won't read, write-ups stop, and doctor, `counterparts coverage`, `counterparts catch-up`
  and the session-start line all say so and name the file.
- **`counterparts verify --rebuild --keep-vectors` no longer reports a false mismatch.** It counted
  archived and superseded rows as unaccounted for and exited with an error; no row was ever missing.
- **The wake says where this folder stands in one place.** The last chapter here, the last
  thing said here and the handoffs are now one block, grouped by session. The newest handoff
  leads, up to five lines and always with what it says comes next, with a newer chapter named
  under it, and the next two handoffs get a line each.
- **The wake no longer lists bare ids, and "Might be relevant" has left it.** A count points
  at a recall that lists the items by title: `still open` now also lists what's coming up,
  and a new `handoffs here` lists this folder's handoffs to expand or retire. Coming up shows
  the oldest overdue items by title and how long ago they were due. Recall already offers
  what might be relevant on every turn, with ratings. A new store keeps the lane until it has
  its first self page, since that is all its wake has of its memories.
- **Recall stops throwing away finished answers.** About one turn in twenty showed no memories because
  recall had passed its time limit, even though the answer was already done and showing it cost about
  5 ms. Those turns now show it, and the record says how late they ran.
- **Recall is faster on a large store, with the same results.** On about 5,000 memories, recall itself
  went from about 415 ms to about 110 ms when the store hasn't been read for a minute or so, and the
  whole step before your message is sent from about 725 ms to about 400 ms. The first background run
  after updating builds an index for this, about half a second, and the cache file grows by about 15 MB.
- **Yesterday's summary isn't hidden by a late write-up of another day.** A session's write-up filed
  days later, from a folder since set off, used to make every wake that morning fall back to the
  chapter list. The summary now holds back only for what day's end is handed: that day's chapters
  and memories, and what it cites, from a folder set off, paused or to observe. When it
  does hold back, it leaves a row saying what kind of thing held it, with no words and no folder.
- **The night no longer reads a folder set off, paused or to observe.** Day's end, the dream, the
  reflection and the tagging aren't shown its memories or chapters, can't find them through recall, and
  can't merge them, so what's closed stays out of the page, the day's summary and new merges. What's
  already stored stays stored, and your own sessions' recall hasn't changed.
- **A folder setting file that won't read now stops the night instead of thinning it.** With `scopes.json`
  broken, the night would have read almost nothing and could have rewritten your page from that. It now holds:
  no page, dream or reflection, doctor goes red and names the file, and it runs again once the file is fixed.
- **A reflection sent back to rewrite part of its work still can't read a folder set off, paused or to
  observe.** When a session ran its own reflection, those folders opened to its recall at the first
  finish, even with a page or share still to send again. They now stay closed until the part lands or the
  session has been quiet for half an hour. A reflection with nothing sent back gives the session its
  normal recall at once.
- **The night can leave one line of its own.** After the reflection revises the page, it may add one
  or two sentences for whoever wakes tomorrow: what stays from the night that the page doesn't say,
  told as what happened. `recall "last night"` shows it; the wake doesn't yet. It's never cut: past
  300 bytes it's asked for once more, then left empty, and an empty line is fine.
- **Chapter summaries about work fade sooner.** A new summary of an unmarked or work chapter starts
  at 0.25 instead of 0.4, so one nobody ever uses stops turning up in ambient recall after about 3
  lived days instead of about 24. A chapter marked about you, the two of you or the assistant keeps
  0.4. Replaying the last 15 days loses no day a memory was used. Summaries already written keep what
  they have, and the dream, the reflection and the wake's chapter lines read summaries by chapter, so
  they see the same ones. On a store with no self page yet, "Might be relevant" no longer lists an
  unmarked or work summary.
- **The log says more about what recall and the wake decided.** Each recall turn names up to three
  memories that almost showed, and what each shown memory's words, meaning and bar came to. A session
  start records the bytes of each wake section and how much of the page it printed. Wake renders list
  the ids each section kept, and `refresh` renders no longer carry the list of trimmed ids. Ratings
  and reflections count why a return was refused, and a dream's opening row says how far down the
  queue the night reached. Ids and numbers only, on rows that were already being written.
- **A memory the dream folds or merges keeps the memory ids its parts pointed to.** A note that named
  another memory by id would lose that pointer when the night folded it, so the memory it pointed to stopped
  coming along. New folds and merges now keep those ids on a last line, up to four, and it comes along as
  `See also` again. What's already folded stays as it is.
- **A memory that names another by id no longer brings along one from a folder set off, paused or to
  observe**, unless you're working in that folder. Your own recall of it hasn't changed.

## 0.3.41 — 2026-10-30

A memory that names another memory by its id now brings that one along: when a note about a rule comes to mind, the rule shows beside it as a `See also:` line (at most two a turn, and the first lines to go when room is tight). Recall no longer lifts a memory just for being near the session's recent talk, so there should be fewer loosely related footnotes. In the first meeting, a question step sent without an answer is no longer shown as failed, and the meeting's last step is now called `origin`. The night sorts up to 30 cards into people, projects, places and topics, up from 10. No store-format change (store v15, cache v7), and nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.40 needs no store restore: `counterparts disconnect`, 0.3.40's install, then `counterparts connect`.

- **A memory that names another by its id brings it along.** When a memory that comes to mind
  mentions another memory's id (a note about a rule, say, that names the rule), that memory
  shows beside it as one `See also:` line, if nothing else keeps it back. Used, it learns the
  words that brought it, so next time it can come back on its own. At most two a turn, kept
  short, and the first lines to go when room is tight.
- **Recall no longer lifts a memory just for being near the session's recent talk.** The "train of
  thought" head start is off: memories it lifted were rated the least useful of any group. Memories
  linked to what the session used, wrote or has open here, and those sharing its tags, still get
  their head start.
- **In the first meeting, a question step sent without an answer no longer shows as "Failed".** It now comes back as
  a plain note that nothing was stored, and that starting the meeting needs no call, instead of an error.
- **The first meeting's last question no longer looks like "the meeting has started".** Its step is now called
  `origin` (the old name `started` still works with an answer), the script says that choosing "Now" needs no call, and
  a bare call to it gets plain words saying the meeting begins with `meet` and no step.
- **The night sorts three times as many cards.** Each night's tagging step now asks which kind
  (person, project, place or topic) up to 30 cards are, up from 10, so the cards waiting for a kind
  stop piling up.
- **The wake's project line leaves a record.** Each session start in a project's folder now records
  whether that line showed, and if not why (no belief strong enough yet, or no room), with its size
  and which beliefs it showed. Ids and counts only, never the text.
- **On claude.ai and Claude Desktop, Memory status is no longer marked read-only.** A status call there that names its
  conversation updates that conversation's record, so the read-only label wasn't true; in Claude Code it still is.
- **Hosted: a sign-in or account page left open across a server update still works.** The forms' key now comes from
  the server's cookie keys, so an update no longer answers "This form expired"; only a deliberate key rotation does.

## 0.3.40 — 2026-10-29

Open items nobody has touched for two weeks are now parked: they leave the wake's "Still open", which says how many are parked (`· 12 parked`), and nothing is deleted or closed. `recall "still open"` still lists every one (the parked last, marked), a question about one still finds it, and using one again brings it back. Items with a date still to come, a `settlesWhen`, or `status: "asked"` (a question or request still waiting) are never parked. The first wake after upgrading may count a lot of parked items at once on a store that has gathered many; that's the backlog of two-week-old threads, all still there. `counterparts doctor` has an Open items line. No store-format change (store v15, cache v7), and nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.39 needs no store restore: `counterparts disconnect`, 0.3.39's install, then `counterparts connect`.

- **Open items nobody has touched for two weeks are parked.** An open item untouched for 14
  lived days (it was 21) leaves the wake's "Still open", and the list's count line ends with
  how many are parked (`· 12 parked`). Parked isn't closed: `recall "still open"` lists parked
  items last, marked, a question about the thing still finds one, and using one again (opening
  it and working with it, quoting it, revising it) brings it back. Items with a date still
  to come (or a week past it, or repeating), or that say what would settle them
  (`settlesWhen`), are never parked; a one-off date that has gone by parks like the rest. `counterparts doctor` has an
  Open items line counting open, carried and parked.
- **The wake says how many open items are parked, even when "Still open" is short or empty.**
  When "Still open" lists everything it carries, it now ends with `(3 parked; recall "still
  open" lists them)`; when nothing is carried at all it reads `Still open: nothing current · 3
  parked (recall "still open" lists them)`. The one-line summary a tight wake folds its lanes
  into keeps the parked count too. Nothing is added when nothing is parked.

## 0.3.39 — 2026-10-28

Counterparts now tells you when an update is out: once a day it asks the npm registry for the newest version number (nothing about you or your memory goes with it), and when you're a few releases behind, or a release is worth taking, your Claude says so once, with the steps for how you installed. **To turn it off,** tell your Claude to stop reminding you about updates, or set `"updateCheck": false` in `~/.counterparts/claude-code.json`, or `COUNTERPARTS_UPDATE_CHECK=off`; it never runs under Claude Code's `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`. A store now keeps its id after its first week (the session-start cleanup no longer deletes its handle salt). When `claude` isn't on PATH, the `claude mcp add …` line to paste sits on one line of its own. No store-format change (store v15, cache v7), and nothing to run after upgrading beyond the usual restart of the dashboard and every Claude Code session. Going back to 0.3.38 needs no store restore: `counterparts disconnect`, 0.3.38's install, then `counterparts connect`.

- **Counterparts now tells you when an update is out.** Once a day, it asks the npm registry
  (`registry.npmjs.org`) for the newest version number. The request carries no memory, no
  conversation, no identifier, not even which version you have; because it's daily, npm
  can see your computer's network address and that Counterparts checked that day. When
  you're a few releases behind, or a release is worth taking, your Claude mentions it once,
  with the steps for how you installed. **To turn it off, tell your Claude to stop
  reminding you about updates, or set `"updateCheck": false` in
  `~/.counterparts/claude-code.json` (or `COUNTERPARTS_UPDATE_CHECK=off`).** It doesn't
  run under Claude Code's `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`; a copy that checks
  nothing says once, after 30 days, that a newer one may be out. `counterparts doctor` has
  an Updates line.
- **Plugin users are offered Claude Code's own auto-update, once.** /plugin → Marketplaces →
  counterparts → Enable auto-update keeps Counterparts current without asking.
- **The plugin's update step is now Update marketplace.** Fix lines say /plugin →
  Marketplaces → counterparts → Update marketplace, which refreshes the listing before it
  updates, instead of Installed → Update now.
- **npm lines say `@latest`.** Doctor's and the wake's npm steps, and the install lines in the README,
  QUICKSTART and docs, say `npm install -g counterparts@latest`: on Node 20 the bare form quietly
  installs 0.3.10. After the bun installer, the docs say to open a new terminal.
- **A store keeps its id after its first week.** The session-start cleanup removed the store's handle salt
  (`sessions/expansions.salt`) seven days after it was made, so the next session made a new one: the store's id
  changed (the sidebar compares it) and earlier handle lookups no longer matched. The salt is now kept however old
  it is. A store that already lost its salt has nothing to recover: the one it made since is kept from now on, and
  handle lookups only last a day anyway.
- When `claude` isn't on PATH, setup and connect print the `claude mcp add …` line to paste on one line of its own, never wrapped, so pasting it works on a narrow terminal (it's the same line doctor prints). The `claude mcp remove …` line disconnect prints in the same case is on its own line too.

## 0.3.38 — 2026-10-28

Dreams can be found: ask about a dream, or about something only a dream held, and recall shows it labelled `[dream]`, told as dreamed and never as lived; `recall "last dream"` reads the newest one whole. An open item can say what would settle it ("settles when …"), and the night closes a few when that plainly happened. The wake says so when search by meaning is switched on but can't run, with the fix for how you installed, and an open window that meets a memory another window's newer Counterparts upgraded says whether to reload or update. A nightly run that fails now records what Claude Code said, so the next failure can be read. Short check-ins are written up by the next night, and "Last here" names the newest session. **Privacy:** your store is now readable by your account alone (folders 700, files 600, tightened the first time this version writes to it), and `counterparts connect` adds one `deniedMcpServers` entry to `~/.claude/settings.json` so Claude Code never loads Counterparts Online beside this install. **Run `counterparts connect` once after upgrading from npm** to add that entry: until then doctor's new Online line reads amber. No store-format change (store v15, cache v7). Going back to 0.3.37 needs no store restore: `counterparts disconnect`, 0.3.37's install, then `counterparts connect`. Restart the dashboard and every Claude Code session afterwards so the long-running memory server and dashboard load the new version.

- **Still open lists this folder's threads first.** A session's "Still open" leads with the
  open threads written in its folder (and the folders joined to it as one project), then the
  personal ones (about me, us or the owner) from anywhere. Another folder's work stays in that
  folder, as "Work here" does, and the "N more open" line counts only what could show here.
  The `still open` recall handle lists by the same rule. A thread with no folder recorded is
  shown with the personal ones.
- **Short sessions are written up too.** A session that ends without leaving a record of its
  own (no answer to the end-of-session ask, no chapter, no write-up) is now owed a write-up
  whatever its size, so a quick check-in is remembered by the next night instead of being let
  go. Notes saved in the moment still count as written, but they are not the session's record.
  The 15-minute floor still applies to a closing line after a session's own record.
- **A night runs for check-ins.** When the dream has too little new to work on, each session
  owed a write-up counts as one new memory, because the night writes it up first; with three,
  the night runs whole instead of its catch-up alone — and dreams only if the catch-up did
  write them up; when it could not, the night stays the catch-up alone.
- **"Last here" names the newest session.** When the folder's newest session wrote no chapter,
  the wake's "Last here" names it, with its newest memory (or "not written up yet"), and the
  older chapter after it, instead of the older chapter as if nothing had happened since.
- **"Last here" quotes the session's own words, and passes over runs nobody attended.** It no
  longer quotes what the night filed under a session (a dream's gist or merge, a reflection's
  entry) as if the session had said it: the quote is the session's own note, its write-up, or
  "not written up yet". A `claude -p` or Agent SDK run is passed over for the person's own
  session, and a session with no chapter now gets its room in the wake too.
- **Doctor no longer goes amber every morning for short check-ins.** Yesterday's sessions are
  owed until that night's catch-up, which runs at the day's first prompt, so a doctor read before
  it was amber every morning. Its Catch-up line is now amber only when a session is overdue: a
  catch-up ran on a later day and left it owed, or two days of use passed with no catch-up since.
  The sessions left to lapse are now named for what they are: short headless runs (`claude -p`,
  the Agent SDK), and short sessions with no session record.
- **The memory server speaks MCP 2025-11-25 when a client asks for it.** claude.ai's connector and Claude
  Desktop's chat ask for it, and now get it back instead of being answered in 2025-06-18. Nothing a
  client sees changes beyond the version: that revision's additions are optional, and this server
  uses none of them. A client asking for a version the server doesn't know still gets 2025-06-18.
- **Under Node, a deleted row's words no longer linger in the database file.** Node's built-in
  SQLite leaves `secure_delete` off, so a deleted or rewritten row stayed in the file's free space
  until the page was reused. The store now sets it to FAST on every open, as it already was under
  Bun.
- **A nightly run that fails now says why.** When a background child of the nightly run exits
  with an error, the run's record, `counterparts doctor` and `dream --show` carry one short
  line of what Claude Code said (for example "Not logged in · Please run /login"), with
  anything that looks like a key or token blanked out. Before, it said only "claude exited
  with an error (exit 1)". A run that stopped because Claude Code was signed out, such as
  after switching accounts mid-run, now says so plainly, and the next session offers to dream
  there.
- **`counterparts connect` keeps Counterparts Online out of Claude Code.** Claude Code loads
  your claude.ai connectors into every session, so with both this install and the hosted
  connector you would get two memories over two stores. `connect` (and so `install`) now adds
  one entry, `{ "serverUrl": "https://app.counterparts.ai/*" }`, to `deniedMcpServers` in
  `~/.claude/settings.json`, with the same backup and leaving everything else as it is;
  `disconnect` takes out exactly that entry. `doctor` has an Online line; an install from
  before this version reads amber there until you run `counterparts connect` once.
- **Your memory is private to your account on this computer.** The store, its snapshots and
  everything Counterparts writes under `~/.counterparts` are now readable by you alone
  (folders 700, files 600; they were 755 and 644). An existing store is tightened the first
  time this version writes to it; a drive that doesn't keep permissions (exFAT, some network
  drives) is left as it is and still opens. `doctor` has a Privacy line that says when the
  store is readable by other accounts, with the two commands that close it.
- **`backup --out` and `export` write private copies** (the database `600` in a `700`
  folder) wherever you point them. A store you share with a group on purpose is made
  private again the next time Counterparts writes to it; there is no switch for that yet.
- **A `snapshots.dir` you pointed somewhere of your own stays yours.** Only the snapshots in
  it (the dated copies and the copies taken before an upgrade) are made private; the folder
  itself is closed only when it holds nothing but snapshots, and never when it is your home
  folder or above it. Everything else in it keeps its permissions.
- **`uninstall --delete-memories` now deletes a store `rollback` set aside, and says so.** A
  `rollback-aside-…` folder beside your store is a whole earlier copy of your memory; it used
  to be left behind. The plan names it as memory on its own line and counts it ("That is 2
  memory stores: yours, and 1 …") before you type the confirmation.
- **`uninstall --delete-memories` never takes a `snapshots.dir` you chose.** A snapshots
  folder your configuration points at, even one inside the same folder as the
  configuration, is now listed under what is left alone instead of among what is deleted.
- **`doctor`'s Privacy line is right about setgid folders and the snapshot mirror.** A store
  folder carrying a setgid or sticky bit (on Linux, a folder made inside a setgid one inherits
  it) is never changed by a session, so the line now gives the one command to run by hand
  (`chmod go-rwx …`, which keeps the bit) instead of saying the next session will do it. With a
  `snapshots.mirror` configured, the line says the mirror is not checked.
- **Installing through a `~/.counterparts` link to a folder that is not there yet** now says so
  and how to fix it (make the folder, or remove the link), instead of a bare `ENOENT`.
- **Dreams can be remembered by what they were about.** Asking about something a recent dream
  was about ("keys", "locked doors") brings that dream up as one line after the answer, even
  when the question never says "dream": one at most, and only when its meaning is close.
  Asking about a dream ("did you dream about the greenhouse?") finds it by its words or
  meaning, however old, and shows it first with a few lines of it. Either way it is labelled
  `[dream]` with its date and id, and said to be dreamed, not lived, so it is told as a dream
  and never as something that happened. "When did you last dream?" always names the newest
  one, including one from earlier the same day.
- **Dreams fade unless they are talked about.** A recent dream comes up beside other
  questions only for a day or so, unless it is read, asked about by what it was about, or
  told; each day it is, it stays longer. It is never deleted: asking about dreams, "last
  dream" and its id still find it.
- **Dreams follow the folder setting for where they ran.** A dream that ran in a folder set
  off or paused is not shown in another folder's answers or as its "last dream". The rule
  is about where the dream ran, not what it is about.
- **`recall "last dream"` reads the newest dream whole.** The handle `last dream` (or `last
  night`, any case) returns the newest dream in full, its title, whole journal and what it did,
  with the reflection after it and its share; nothing is credited or marked told. A dream's or
  a reflection's id given alone as a handle reads whole too.
- **Dreaming off stops a dream on every host.** With dreaming set off, `dream` refuses to
  launch, and refuses its writer and begin steps called without a launch, in Claude Code, the
  Code tab and Desktop chat alike; a run already under way finishes. Desktop chat's dream and
  reflect words say to follow the prompt in the chat itself, with no background agent.
- **Your counterpart tells you when search by meaning can't run.** When it's switched on but
  its files didn't install or won't load, the session's wake carries one line for the assistant
  to pass on: what's off, that memories are still found by their words, and the fix for how you
  installed (for the plugin, `/plugin` → Installed → counterparts → Update now; for npm,
  installing Counterparts again). If it keeps failing for another reason, it says so once a day
  and points at doctor. Nothing is said when it's healthy or when you switched it off.
- **The fix for missing meaning files now works for npm installs.** Doctor and `install` used to
  say `bun add -g counterparts-model-potion`, which Counterparts doesn't look for; they now say to
  install Counterparts again (`npm install -g counterparts` under Node, `bun add -g counterparts`
  under Bun).
- **An open item can say what would settle it.** Beside `unresolved: true`, `remember` and
  `session_end` entries take an optional `settlesWhen`, a short phrase like "the landlord
  replies". "Still open", in the wake and in `recall "still open"`, shows it after the
  item ("… · settles when the landlord replies"; the wake cuts a long one at about
  80 characters). From the day after it was written, the nightly reflection is shown open items
  that name one, and closes at most three a night when a memory plainly shows that thing
  happened, with a why and the way back; when the memory it points to is missing, is the item
  itself or is older than it, the morning share says so. Items without one behave exactly as
  before. `status` counts open items that name one, that have only a date, and that have
  neither.
- **An open window that meets a memory a newer Counterparts upgraded says what to do.** For the plugin, it used to say
  "Run /mcp and Reconnect", which restarts the same old version. Now it says to run `/reload-plugins` (with `--force`
  if it warns about the cache), or start a new session (first, in Claude Desktop's Code tab), when Claude Code already
  has the newer version, and to update the plugin first when it doesn't. The npm install keeps "/mcp and Reconnect".
- **The hook in that window says the same, and tells the assistant too.** The red "memory is OFF … Run: counterparts
  doctor" line now names the step for how you installed (plugin installs have no `counterparts` command; an npm
  install is told to update itself), and the assistant gets a line so it doesn't act as if it remembers. Doctor's
  Store open line gives the same step.
- **After an upgrade, the next session you start names the windows that still run the old version.** Once, with the
  step for each (reload, or `/mcp` and Reconnect for npm); Claude Desktop's wake says it too.
- **"Counterparts was updated" names the right step for plugin users.** The once-a-session line after an update said
  "Run /mcp and Reconnect" to everyone; a plugin window is now told to run `/reload-plugins` or start a new session.
- **The end-of-session ask invites a `settlesWhen` beside an open item.** When the assistant marks something still
  open, the ask now suggests naming what would close it, if it can, so more open items reach the nightly check that
  closes them.
- **An old window's "memory is OFF" line and doctor no longer say reload when a reload wouldn't help.** When the
  plugin version Claude Code records is newer than the window but older than the version that upgraded the memory,
  they now say to update first, as the memory tools already did.
- **Claude Desktop chat brings up the night's share.** A chat's wake never carried the
  morning share a reflection left, so on a store used from Desktop chat alone it stayed
  unsaid. The next chat's wake now carries it, once, right after its session line. Claude
  Code's terminals wait for the reflecting session to end, as before.
- **"Today, elsewhere" dates an open folder by its open session.** A folder whose session from
  yesterday ended this morning beside a new one read "open since" yesterday's start; it now
  reads the open session's own start, and "quiet since" measures that session's silence.
- **The night no longer turns a missing record into "I didn't".** The dream and the page's
  writers are told that finding no record of something is not a memory that it didn't happen,
  so the page says it doesn't know instead. Guidance only: nothing checks a sentence.
- **`counterparts mechanisms` and the dashboard show Schemas as built.** The row said nothing
  forms beliefs yet; it now counts the beliefs the nights formed, the ones adopted from a dream,
  and the memories filed for and against them, and the dashboard's Schemas panel shows the
  newest beliefs.

## 0.3.37 — 2026-10-25

The wake says what the night did: a "Last night:" line under Yesterday, or, before the day's own nightly run, "The night of Oct 24: …" naming the latest night that finished. "Still open" counts what it leaves out calmly and points at `recall "still open"`, which lists every open item, and a terminal left open for hours reads "quiet since …" instead of "(live)". The Yesterday line can now open with day's end's own summary of yesterday, which in 0.3.36 never showed (a chapter's summary recorded no folder), also when yesterday's work spanned several folders. Ambient recall looks up memories by the meaning of what you just typed, not the exchange before it. **Privacy fixes:** a folder you have turned off no longer shows its chapter summaries ("Might be relevant") or its chapter titles (the Yesterday line) in another folder's session start, whichever way the wake arrives: built at session start, handed over as the last turn-end left it, or read back for a lost session. No store-format change (store v15, cache v7), no wiring change: `counterparts connect` is not needed after upgrading. Going back to 0.3.36 needs no store restore: `counterparts disconnect`, 0.3.36's install, then `counterparts connect`. Restart the dashboard and every Claude Code session afterwards so the long-running memory server and dashboard load the new version.

- **Recall's meaning lookup is about what you just asked.** Each turn now looks up memories by the meaning of
  its own prompt, not the exchange before it, so a change of subject is followed at once rather than a turn
  later. A store too large to look up in line on every turn still uses the previous exchange, as before.
  Asking `recall` directly is unchanged. To go back: `recall.SEMANTIC_THIS_TURN` false.
- **Yesterday's line can open with day's end's summary again.** A chapter's summary memory was written with no
  folder, so the privacy check behind "Yesterday, in day's end's words" refused every day with a chapter in it and
  the summary never showed. A chapter's summary now records the folder its chapter was written in, and summaries
  written before are read as written in their chapter's folder. Nothing in the store changes; the privacy check is
  as strict as before.
- **The wake says what last night did.** A session start's wake has a "Last night:" line
  under the Yesterday line: what the dream and the reflection did, by id and in a few
  words ("dream drm_… made 11 links, 1 fold and 1 feeling; reflection rfl_… rewrote the
  page"), or "a quiet night", or that the nightly run is under way; before the day's run it
  names the latest night that finished (below). A store that has never had a night shows no line.
- **"Still open" counts the rest calmly.** The line under the open items reads "(96 more
  open, kept quietly; recall "still open" lists them)" instead of a count of how many
  were untouched for two weeks and five bare ids.
- **A terminal left open is quiet, not live.** "Today, elsewhere" (and "Here, also open")
  says "open since 10-24 16:49, quiet since 07:12" for a session with no turn for two
  hours, instead of "(live)".
- **A handoff's staleness reads in two parts.** "(1 day old, with a newer chapter here
  since; release 0.3.34 then, 0.3.35 now)" where it said "1 day old; since then: a newer
  chapter here; written on 0.3.34, 0.3.35 now".
- **Each turn's recall record says what kept memories from showing** (internal): near misses of the bar, habituation, full tiers, the byte budget and duplicates are counted beside the echo and project skips, along with whether a person started the turn. What shows is unchanged.
- **Yesterday's line can tell the whole day when you work in several folders.** Day's end's summary of
  yesterday may now mention work from your other folders, the way "Today, elsewhere" already names their work.
  Until now one cited piece of work from another folder kept the summary out, so for anyone who works in more
  than one folder it almost never showed. A folder you have turned off or paused still keeps it out: if
  yesterday touched one, the wake lists yesterday's chapters instead, as before.
- **A folder you have turned off no longer shows its chapter summaries under "Might be relevant"** in another
  folder's session start. They were listed there before, whatever the folder's setting.
- **Recall can list what's still open.** `recall` with the handle "still open" lists every
  open item the wake's "Still open" carries, in the wake's order, with ids, titles and how
  long since each was touched, twenty to a page. Asking "what's still open?" or "open
  threads" in facts mode gets the same list. The wake's count under "Still open" now points
  at it: "(94 more open, kept quietly; recall "still open" lists them)".
- **The first wake of the day says what the last night did.** Before the day's nightly run,
  the night line describes the latest night that finished, dated by the day it read ("The
  night of Oct 24: dream drm_… made 11 links, 1 feeling and 1 fold; reflection rfl_…
  rewrote the page."), instead of "Last night: none yet today". A night more than three
  days back says so: "The night of Oct 19 was the last to run: …".
- **A folder you have turned off keeps its chapter summaries out of "Might be relevant" in other folders, also
  when a session start hands over the wake as the last turn-end wrote it** (for example, in a second app with a
  different size limit).
- **That wake's "Yesterday" line is the one this folder's own wake would carry**, so a turned-off folder's chapter
  titles are no longer in it. The wake the crash fallback reads a lost session with leaves chapter summaries out
  too.

## 0.3.36 — 2026-10-25

A session opened mid-day now sees what this folder did earlier today (a "Today so far here" line), and the Yesterday line opens with day's end's own summary of yesterday when everything it rests on may be shown in this folder; on a tight day, "Still open" keeps its items before "Today so far" keeps its summaries. When you write the newer state of a recent memory without linking it, a turn that brings back both shows the newer one first and labels the older one "may be out of date". A word that brought a memory back, which the session then used, is wired to it, so next time the word alone can bring it back. The core is decided every night instead of every third (still at most three a night), and a belief you repeat awake counts as support for the one that already says it. A new way of deciding the core, by how much real use has backed a memory, runs **in shadow only**: it records each night what it would have let in or kept out, and nothing changes yet. **This release changes the store's format (v14 to v15, one new table), so after installing, quit the dashboard and every open Claude Code session, then start them again**: one left running from before the update keeps the old code against the upgraded store and stops working on it until it is restarted. The first open saves a copy of your store before upgrading it. **0.3.35 and older refuse the upgraded store**, so going back to 0.3.35 is `counterparts rollback` first, while 0.3.36 is still installed (it puts that pre-upgrade copy back; anything remembered since is set aside, not deleted), then 0.3.35's install and `counterparts connect` as it prints. Cache v7 unchanged; no wiring change, so `counterparts connect` is not needed after upgrading.

- **The core is decided every night, not every third night.** A memory that has earned its
  place in who I am joins at the next sleep instead of waiting up to two more days. Still at
  most three a night.
- **Practising a cue makes its answer come back faster.** When a word in what you typed brings a
  memory back and the session then uses it (opens it, quotes it, draws on it, or rates it 2–3),
  that word is wired to the memory, and next time the word alone can bring it back. A memory
  rated 0 for a word drops for that word only. Only words some memory already holds are ever
  kept, and a turn's words leave with the conversation after 14 days. Store format 15 (one new
  table); the upgrade copies the store first, and an older build refuses the upgraded store.
  Switch: `physics.CUE_LEARNING`.
- **A session opened mid-day sees what this folder did earlier today.** A "Today so far here"
  line under the Yesterday line names today's earlier chapters in this folder, each with its
  time, title, id and the first sentence of its summary. It gives up room before anything
  else under the framing.
- **Yesterday reads as day's end told it.** When day's end left a summary of yesterday, the
  Yesterday line opens with it, word for word, and lists the chapters after it. It does this
  only when everything the summary rests on may be shown in this folder, and otherwise lists
  the chapters as before.
- **A belief you repeat awake now counts for the one that already says it.** When a session
  writes a belief that an existing belief already says, it is still turned away with that
  belief's id, and the memory now counts as support for it, once per session, instead of
  waiting for the night's reflection.
- **A change you didn't link wins a close race right away.** When you write something that reads
  as the newer state of a recent memory without saying so ("the car is a Rivian now"), the two
  are marked as a pair for the night to confirm. Until then, a turn that brings back both now
  shows the newer one first; the older one still shows, labelled "may be out of date", whenever
  there is room, and on its own it shows as before. Nothing is changed in the store. Switch:
  `recall.UNSETTLED_COMPETES`.
- **The nightly reflection is offered its unmarked memories again, and says so.** On a busy night
  the room was full before the offer of memories nobody had marked was fitted, so from 10-10 the
  reflection was offered none and its record said nothing. Now it is offered up to 24 a night
  whatever the room, and every reflection records how many it was offered and how many it marked,
  0 included.
- **On a tight day, "Still open" keeps its items before "Today so far" keeps its summaries.**
  The chapter summaries in the "Today so far here" line step down to titles before any "Still
  open" item is dropped, since a summary can still be opened by its chapter's id. The titles
  keep their place.
- **A memory joins the core when life has backed it enough, by one measure instead of two
  lanes.** Real uses of a memory about me or us (opened, quoted, drawn on, rated useful)
  from separate moments and lived days add up, the way a belief's support does; feeling
  makes each count more, so a strongly felt memory that comes back once, a couple of days
  or more after it was made, is in, and an ordinary one needs to come back on another day.
  The day after a memory is made counts as the same occasion as its making. Being shown counts nothing, and a
  reflection citing a memory counts only once a later use echoes it, never on its own.
  Each new core memory's record lists what backed it. **For now it runs in shadow:** the two
  lanes still decide what becomes core, and each night this measure records, beside them, which
  memories it would have let in or kept out, so a week of real nights can decide.
  Switch: `physics.CORE_DOOR_SUPPORT` (`"shadow"` by default, `"on"`, `"off"`).

## 0.3.35 — 2026-10-24

The morning reflection reads a shorter list of the memories that may become core: at most 30 a night, the 20 strongest and 10 taking turns through the rest, with the others counted in one line (on a copy of the author's store, 132 candidates → 30 shown and "+102 more", the reflection's reading 85k characters in 4 parts → 74k in 3; a tail of about 100 comes round in about 10 nights). Day's end's known misread from 0.3.34 is fixed: a night that tells the day and then writes the page reads as a page revised. A memory written in one session now counts as used the first time another session draws on it, the same day. No store-format change (store v14, cache v7), no wiring change: `counterparts connect` is not needed after upgrading. Restart the dashboard and every Claude Code session afterwards so the long-running memory server and dashboard load the new version.

- **The morning reflection is shown at most 30 core candidates a night, not every one.** The 20 strongest felt and
  newest come every night, and 10 more take turns through the rest, the ones it saw longest ago first, so each still
  comes round. The rest are counted in one line. On a store with about 130 candidates the reflection's bundle is
  about 11k characters shorter and one part fewer. Switch: `dream.REFLECT_CANDIDATES_CAP`.
- **Day's end that tells the day first and then writes the page anyway is read as a page
  written.** The night's row, doctor and the dashboard said "nothing to say" for that night
  although the page had changed; now they say it was revised, and the day summary stays
  with it.
- **A memory can be credited on the day it was written, by any session but the one that wrote
  it.** Until now no use counted on a memory's first day, so a note another session opened or
  drew on within minutes stayed at zero uses. The rule's real cause was the writing session
  seeing its own words in its reply, so that session is now the one refused that day. Switch:
  `physics.OWN_WRITE_GATE`.

## 0.3.34 — 2026-10-23

The night is lighter and better organised. Its helpers start slim, with only the memory tools they use and a short prompt of their own, and the dream's and the reflection's reading goes out as plain lines with short ids (on a copy of the author's store the dream's bundle fell by 43–45%, the reflection's by about 13%, with the same memories shown). The nightly page writer is now called **day's end**: it runs first, in its own child, reads the day by its chapters' summaries and its strongest memories, writes Lately and How I work, and leaves a short account of the day that the dream reads first; the reflection writes Core. The reflection sees the long view again: on busy nights it had been shown no core memories at all, and now it reads them first, with the last three weeks as a line a day. `counterparts night last` and doctor say what a night cost in tokens. No store-format change (store v14, cache v7), no wiring change: `counterparts connect` is not needed after upgrading. Restart the dashboard and every Claude Code session afterwards so the long-running memory server and dashboard load the new version.

- **The nightly page writer is now called day's end: it closes the day before the dream.** It now reads the day
  as it was told, each of the day's chapters by its summary, plus the day's 12 strongest memories, and can say which
  memories a sentence on your page rests on. The setting keeps its old name (`pageWriter.mode` in `claude-code.json`).
- **The night writes the self page in two lanes.** Day's end now runs first, on its own, and
  amends the day's sections (Lately, How I work); the reflection writes Core, the long view. Each
  keeps to its own sections, a sentence kept word for word keeps what it rested on, and the dream no
  longer carries the day's page work. One setting turns it back (`self.PAGE_SPLIT`).
- **Day's end leaves a short account of the day; the dream reads it first and the reflection sees the last three
  weeks as a line a day.** With its one closing call each night (with the page, or alone when the page stands), day's
  end writes a few lines about what the day was about and what is in motion, and the memories they rest on. The
  dream opens with it, above everything it was going to read anyway, and the morning reflection gets a timeline of
  the last 21 days, so it can see a pattern across weeks. `counterparts night last` and the dashboard's page strip
  show it. Switch: `self.DAY_SUMMARY`.
  - **A known misread:** if day's end sends its summary alone and then writes a page anyway, that night's row
    reads "nothing-to-say" although the page changed. Day's end is told to send the summary alone only when the
    page stands.
- **The reflection reads the long view first.** On a busy night the morning reflection was handed the day's
  chapters and a line for everything the dream saw before any of its core memories, and often never got to them
  (on the author's 10-21 and 10-22 nights it was shown no core memories, candidates or strongly felt ones at all).
  Now your core memories, the memories that may become core and the most strongly felt ones always come first,
  then the last few days' chapters by their summaries, then what the dream changed.
- **The night reads lighter.** The dream's and the reflection's bundles now go out as plain
  lines with short ids for the night (m1, m2… for memories, c1… for journals) instead of
  JSON inside JSON, and the dream reads each chapter by its summary with its address, a
  lookup away from the whole. On a copy of the author's store the dream's bundle fell from
  about 147k characters in 4–5 parts to about 82k in 3, the reflection's by about 13%,
  with the same memories shown. Every tool the night uses takes the short ids, and real
  ids still work. `propose` and the reflection's `finish` answer with counts and only what
  went wrong. On a quiet day the dream's room shrinks, spending less on whole texts while
  showing the same memories. `dream.LEAN_BUNDLE` off puts the old shape back.
- **The night's helpers start lighter.** Each background run of the night (day's end, the dream, the
  reflection, tagging, a write-up owed) now starts with only the memory tools it uses and a
  short prompt of its own, instead of Claude Code's full coding setup, so it spends fewer
  tokens before it begins.
- **`counterparts night last` shows what a night cost in tokens.** The night's line says its
  total, and `counterparts doctor`'s Nightly run line says it too.
- **For a host built on the package:** `counterparts` now exports `SPLIT_DREAM_TOOLS`, `SPLIT_REFLECTION_TOOLS`
  and `seatTools` (which memory tools each night child is served), and `counterparts/claude-code` exports
  `NIGHT_SERVED_TOOLS`, `NIGHT_SYSTEM_PROMPT`, `childUsage` (a night child's tokens from its `result` line),
  `NIGHT_DEBUG_DIR`, `NIGHT_TRANSCRIPT_DAYS`, `nightDebugDir`, `writeNightTranscript` and `pruneNightTranscripts`
  (the dev-only `debug` switch, documented in CONTRIBUTING.md). Nothing was removed.

## 0.3.33 — 2026-10-23

On the first new lived day after upgrading (when the first turn or session ends on a new day; if today's card pass already ran, tomorrow), the card pass merges once the pairs of cards that share a name (a race fixed in 0.3.31 left them; the author's store had 50 pairs): the younger card of each pair is archived under the older one, which gains the links neither had while both were live. `counterparts dream --undo-twins` puts the cards back if you want them. The same night hands cards that were filed as a person or a place only by how they were born back to its kinds question. The dream takes in more of the day's new memories a night (a 16,000-character list, 4 neighbours each; an experiment, checked 10-29). `counterparts note --tags` and `counterparts dream --undo-tags` are new, and `counterparts mechanisms` says how often a settled thing comes back. No store-format change (store v14, cache v7), no wiring change: `counterparts connect` is not needed after upgrading. Restart the dashboard and every Claude Code session afterwards so the long-running memory server and dashboard load the new version.

- **One name, one card again.** Once, the night merges pairs of cards that share a name, left by a
  race fixed in 0.3.31 (the author's store had 50 pairs). It archives the younger card of each pair
  under the older one, and leaves alone any pair that differs in any way. While both cards were live,
  a memory naming the name was linked to neither. The older card now gains those links: on a copy
  of the author's store (10-23), 50 pairs merged, none left alone, and 239 memories gained 338 links.
  - `counterparts doctor`'s v14 upgrade line says how many it merged and linked.
  - `counterparts dream --undo-twins` puts the cards back. The links stay, because they are true. The
    cost: the name is held twice again, so new memories naming it link to neither card, and the night
    won't merge them again.
- **A card is no longer called a person or a place just because of how it was born.** "Counterparts"
  had been filed as a place and "Anthropic" as a person, from a single memory each. Only your own
  card is a person without anyone judging it now. Once, the night hands the cards the upgrade sorted
  that way back to its kinds question, which a model answers.
- **A night's dream takes in more of the day's new memories.** The list of new memories the
  dream is handed may run to 16,000 characters (was 12,000), and each new memory comes with its
  4 nearest older memories (was 6). On the 10-22 night that is 64 new memories instead of 44,
  for about 1,300 more tokens, with nothing else left out; fewer memories come with their whole text
  (11 instead of 20). An experiment, checked 2026-10-29.
- **`counterparts note` takes tags:** `--tags garden,katie`. They are kept the way a session's tags
  are, and the console says which it kept and which it left off.
- **`counterparts dream --undo-tags` takes back a night's tagging:** the newest night's by default,
  or a named night and every night since. It removes the tags, tag merges and card kinds that night
  set. Your own tags stay.
- **Marking a weekly reminder done through `remember` closes this week's occurrence** on the day the
  session sees, even when the store's clock is a day behind.
- **`counterparts mechanisms` says how often a settled thing comes back.** A new line under the
  mechanisms: of the memories changed or corrected before this week, how many a session drew on
  the old side of again (changed and corrected apart: a corrected one is archived, so little can
  reach it), how many came up again (a new disagreement, or a new memory saying the old thing),
  and how many were only shown, split by the build that wrote them. `--json` prints the short
  view as JSON, with example ids.
- **For a host built on the package:** `counterparts/claude-code` now exports `deliverTurn`
  (what a hook prints on a turn, and the reminders it claims only once they are certainly
  shown), `hostDelivery`, and `expansionIdsOf` (the recall ids a turn's transcript expands).
  With them come `envelopeJson`, `HOST_SESSION_START`, `HOST_USER_PROMPT_SUBMIT` and `HOST_STOP`
  (`counterparts/claude-code`), `settledReading` and `settledLines` (`counterparts/cli`, the
  mechanisms line above), and `birthKindSubjectKind` and `deterministicSubjectKind`
  (`counterparts/store`). Nothing was removed.

## 0.3.32 — 2026-10-22

The sidebar is now a plugin of its own, `counterparts-sidebar`, and `counterparts` is the memory alone. If you use the plugin, the update (`/plugin marketplace update counterparts`) removes the sidebar; `/plugin install counterparts-sidebar@counterparts` brings it back, starting from the default view, theme and avatar. With the npm install beside both plugins, doctor's Claude Code line is green: the plugin stays installed for the sidebar and stands down. Open threads change meaning: an item is open only when someone owes an answer (a question to you, a check with a date, a promise), and one nobody has touched in 21 lived days, with no date and not a question you were asked, stops being carried in the wake and offered to the reflection; it is not closed, and using or revising it carries it again. **The first morning after upgrading counts the whole untouched backlog at once**, so that morning's share may say a large number left; it says the number once, never the list. Beliefs now show: the strongest two or three about a person, project or topic a message names come up beside the footnotes, and a project's folder may open with a short line of them. Doctor gains a Builds line. The core from beliefs is built and off (`self.CORE_FROM_BELIEFS`). No store-format change (store v14, cache v7), no wiring change: `counterparts connect` is not needed after upgrading. Restart the dashboard and every Claude Code session afterwards so the long-running memory server and dashboard load the new version.

- **The sidebar is a plugin of its own: `counterparts-sidebar`.** `counterparts` is now the
  memory alone (hooks, memory server, commands); the pane beside the chat comes with
  `/plugin install counterparts-sidebar@counterparts`, which installs `counterparts` too
  if it isn't there. If you already have the plugin, `claude plugin update
  counterparts@counterparts` moves you to memory alone and the sidebar goes until you
  install it; installing the sidebar before that update stops and tells you to run it, so
  you never get two panes. The sidebar starts with the default view, theme and avatar.
  With the npm install, adding the sidebar plugin gives one pane and every memory tool
  once, as before.
- **Doctor beside the sidebar plugin.** With the npm install, the `counterparts` plugin and
  the `counterparts-sidebar` plugin (the way to get the sidebar with the npm install), doctor's
  Claude Code line is green now: it says the plugin is installed for the sidebar, which needs
  it, and stands down. It is amber only when both installs really run (a plugin build that
  doesn't stand down), and then it says to update the plugin, never to uninstall it. The
  plugin's one session-start line there says the same: nothing needs to change.
- **The first meeting's close** names `/counterparts` only where a sidebar answers it: with
  the sidebar plugin (installed, on, and with a `counterparts` it accepts), or a
  `counterparts` plugin from before the split. That now includes the npm install beside
  the sidebar plugin.
- **"Open" now means someone owes an answer.** A memory is marked open only for a question to
  you, a check with a date, or a promise; a bug note, a design note or a fact is kept without
  the open flag. The end-of-session ask says so too.
- **The end-of-session ask names that session's own open items**, by title, up to five, so
  closing one is a glance at a line rather than a search. A session with nothing open sees the
  ask as before.
- **Open items nobody has touched in three weeks stop being carried** (an experiment). One with
  no date and not a question you were asked, untouched for 21 lived days, leaves the wake's
  "Still open" and its count, and the nightly reflection stops being offered it. It is not
  closed: recall still finds it, and using it (rating it, drawing on it) or revising it carries
  it again; only seeing it again in a footnote does not. The morning share says how many left,
  once, never the list.
- **What I believe about something comes up when you mention it.** When a message names a person,
  project or topic I hold beliefs about, the strongest two or three appear in their own short
  block beside the usual footnotes, each with how sure I am and how many memories back it. Rating
  one counts as using it, never as evidence for it.
- **A project's folder opens with what I hold about the project** (an experiment): a short line of
  its strongest beliefs at the foot of the wake, only when there is room left.
- **Tags help warm up related memories.** Memories sharing a tag with what a session is using get
  a small head start in recall, beside the links that already do.
- **Doctor names the builds this store has run.** Each new version, the first time it
  opens the store, notes the day it arrived, and what it writes (memories, the night's
  rows, the log) carries its version, so a later look can say which build did what.
  Doctor's new green Builds line lists the last three. Nothing else changes; a `"build"`
  key now shows wherever a row is printed raw (`--json`, exports, the dashboard's raw rows).
- **The core from beliefs, built and off.** With `self.CORE_FROM_BELIEFS` on, the night's
  reflection would state as settled in the core only what a well-backed belief about me or
  us says. It is off (a code tunable, not a setting), so nothing about the core changes in
  this release.
- **For code that embeds Counterparts:** new exports, nothing removed. `counterparts`
  adds `beliefCoreCandidates`, `coreBeliefFloors`, `coreBeliefMiss`, `coreFromBeliefs` and
  `livedSupportDays`; `counterparts/store` adds `BUILD_LOG_PREFIX`, `BUILD_UNKNOWN`,
  `buildLogKeys`, `parseBuildLog`, `readBuildFrom`, `runningBuild`, `setRunningBuild`,
  `setSettingsInForce`, `settingsInForce` and `withBuild`.

## 0.3.31 — 2026-10-22

This release changes the store's format (v13 to v14), so **after installing, quit the dashboard and every open Claude Code session, then start them again**: one left running from before the update keeps the old code against the upgraded store and stops working on it (the dashboard answers with errors) until it is restarted; an older version that opens the store afresh refuses it plainly. The first open saves a copy of your store before upgrading it, and doctor gains one green line saying what the upgrade did. Going back to 0.3.30 is `counterparts rollback` (it puts that copy back; anything written since is set aside, not deleted), then 0.3.30's install and `counterparts connect` as it prints. What you will see: the dashboard has a subjects tab, a page for every person, project, place and topic your memories name, under a tag cloud. Memories can carry a few tags, and each night tidies them and, in a short separate step on a small model, tags memories that have none and sorts cards into person, project, place or topic. The night's reflection and dream start forming beliefs from real memories; nothing shows them in sessions, the wake or the core yet. Related folders can be one project (`counterparts project join`, or a yes when the morning share asks), and craft learned in one folder takes turns in every folder's "Work here"; work from another project needs a slightly stronger match to come up while you talk. Two fixes: one nightly cycle at a time per store, and a name no longer gets two cards (cards already doubled stay doubled for now). The night's tag work and the beliefs are each one switch in the tunables (`schemas.TAGS_NIGHT`, `schemas.BELIEFS_BIRTH`), both on. Store v14, cache v7 unchanged; no wiring change, so `counterparts connect` is not needed after upgrading.

- **The store moves to schema v14, room for what comes next.** The first open after the
  upgrade saves a copy of your store first, as every upgrade does, then adds empty places
  for tags, beliefs and what supports them, which project a folder belongs to, and what
  each recall showed; nothing uses them yet. People and places among your cards are marked
  as such, and so are new ones as they are made. The old confidential column is removed,
  after the memories still marked are counted (the count `counterparts doctor` already
  shows). Doctor has one green line saying what the upgrade did.
- **Restart what was left running across this update.** An older version refuses the
  upgraded store when it opens it, but one that already had it open does not: a dashboard
  or a Claude Code session started before the update stops working on it (the dashboard
  answers with errors) until it is restarted. The way back to the older version is the
  saved copy (`counterparts rollback`).
- **Memories can carry a few tags.** `remember` and each `session_end` entry take an
  optional `tags` list — a few words for what the memory is about (a topic, a person, a
  project). They are stored with the memory; a revision keeps its memory's tags unless it
  sends its own. Nothing about recall changes yet: the tags are the start of topics that
  grow into subjects.
- **A subjects tab on the dashboard.** Every person, project, place and topic your memories
  name has a page: its kind, name and other names, what I believe about it (each belief with
  how strongly it is held, how many memories hold it up and those memories, one tap away),
  what it often comes up with, and the newest memories that mention it. `#subjects/me` is the
  page of what I believe about myself and about us, linked from the self tab. Above them, an
  old-school tag cloud: subjects in bright type (tap to open the page), tags beside them (tap
  to see their memories), each sized by the memories behind it; point at a word to light up
  the words it comes up with. Until memories carry tags, the cloud is the subjects alone. A
  memory card for a subject, or a belief about one, links to the page. Nothing here writes.
- **Beliefs can be earned.** A belief now starts weak, whoever writes it, and grows only
  as lived memories back it: your own words about it, my real choices, use at work, and
  older memories a reflection connects (a little less, until life echoes them). Each memory
  counts once per belief, and memories from the same day, conversation or folder count less.
  A memory that goes against a belief presses on it the way a correction always has. Nothing
  writes beliefs yet, and none are shown anywhere: not in recall, not in the wake, not in
  the core.
- **Folders can be one project, and craft follows you.** `counterparts project join <folder>
  <project>` puts related folders (say a product and its website) in one project, and each
  one's wake then shows the work of all of them under "Work here" — the folder you are in
  keeps at least half the lines; a folder set off or paused shares nothing. A skill written
  from now on with no mark (or marked world) is craft: a couple of places in every folder's
  "Work here" take turns showing craft learned elsewhere, saying where, from folders whose
  setting is on. Skills written before keep their folder. `counterparts project list` and `leave` read
  and undo it. Off: `PROJECTS_TRAVEL` in the self tunables.
- **The night tidies tags and grows topics from them.** Each night, memories linked to a
  person's or project's card carry its name as a tag; tags that are the same word in another
  form are merged; and a short separate step on a small model tags memories that have none,
  asks whether two look-alike tags are one topic, and sorts cards into person, project,
  place or topic. A tag that keeps coming up — on several days, in several sessions, more
  so when it was used or felt — becomes a topic of its own. Recall and the wake don't use
  tags or topics yet.
- **Another project's work comes to mind a little less readily.** While you talk, a memory
  that is work from a folder outside this folder's project needs a slightly stronger match
  to come up (`CROSS_PROJECT_BAR_LIFT`, 1.25; 1 turns it off). Personal things and craft
  are not affected, and a folder joined to this one's project counts as here. The recall
  record counts what the higher bar held back, for a review after a week. A stricter
  switch that leaves such work out entirely (`RECALL_BY_PROJECT`) is built and off.
- **The night may ask whether two folders are one project.** When two folders were worked
  in on the same days and their memories name the same things, the morning share asks once
  whether to treat them as one project; a yes joins them (as `counterparts project join`
  would), a no is left alone for a week. Off: `PROJECT_JOIN_ASK` in the dream tunables.
- **The night's reflection starts forming beliefs.** After a dream, the reflection is shown
  what I hold about the people and things in play, and about me and us, and may back a
  belief with a memory that fits, note a memory that goes against one, or write a few new
  ones, each resting on real memories and starting weak. A belief that met more against
  it than for it can be let go. Beliefs are still not shown in sessions, the wake or the
  core. Off: `BELIEFS_BIRTH` in the schemas tunables (a code tunable, not a setting).
- **Beliefs from the dream, from the moment, and the owner's word.** The dream may now
  suggest a belief it sees across several memories; it never makes one, and the morning's
  reflection keeps it or lets it go. A session can write one in the moment, rarely, from
  the owner's own words, a real choice, or a strongly felt moment. And when the owner says
  a belief is wrong, it is let go at once, its history kept. Beliefs are still not shown in
  sessions, the wake or the core.
- **One nightly cycle at a time.** When a session closed, its two end-of-session workers
  could both run the night's cycle at once: the card births ran twice (the doubled cards)
  and the wake was rendered twice. The cycle now holds the memory while it runs, and a
  second worker that arrives meanwhile still saves its associations, then leaves the cycle
  to the first, at once, and says so in the log. A worker that died mid-cycle gives way
  after ten minutes, and the next cycle finishes its work.
- **A name no longer gets two cards.** When a session closed, its two end-of-session
  workers could both run the night's card births at once, and each gave the same names a
  card of its own: Google and Google, Bash and Bash, all with the same birth day. A card is
  now born only after checking, with the store locked, that no other process has just made
  it. Cards already doubled stay doubled for now; merging them comes separately.
- **For code that embeds Counterparts:** new exports, nothing removed. `counterparts`
  adds `SLEEP_CYCLE_HELD_EVENT`; `counterparts/store` adds `BIRTH_ROUTES`,
  `CRAFT_BORN_META`, `SUBJECT_KINDS`, `V14_UPGRADE_KEY`, `backfillSubjectKinds`,
  `normalizeTag` and `retireConfidentialColumn`.

## 0.3.30 — 2026-10-21

Nothing is held back from your sessions any more. Confidential memories are gone: nothing in Counterparts could set that mark, so on most stores nothing changes on screen; a memory marked that way through the store directly now reads like any other everywhere, and doctor shows one amber line with how many remain only if your store had any. The split between your sessions and guest ones is gone too: any session, a Claude Desktop chat and the nightly run included, can close a thread or a reminder by its id from any folder (a protected memory still never closes), and every session gets its folder's "Last said here"; observer stays read-only. The nightly run no longer leaves a Claude Code transcript under `~/.claude/projects/`; transcripts from earlier nights are left to Claude Code's own cleanup, or you can delete the folder named after your memory store. The `owner` line in your configuration is now ignored and doctor names it under "Old settings" (you may delete it); `export --include-confidential`, the memory server's `--owner` and `COUNTERPARTS_OWNER` are accepted and ignored for this release. Code that embeds Counterparts loses the confidential fields and options listed below. No store-format change (store v13, cache v7) and no wiring change: nothing to run after upgrading from 0.3.29, and `counterparts connect` is not needed.

- **Confidential memories are gone: nothing is held back as confidential any more.** No
  part of Counterparts could mark a memory confidential; only code calling the store
  directly with a `confidential` meta key could. A memory marked that way is now recalled,
  named, dreamed on, reflected on and written up like any other, in every session: the
  owner's, a Claude Desktop chat, the night run and an observer. If your store had any,
  they are counted once, at the first open after the upgrade, and `counterparts doctor`
  shows one amber line with how many are still there (the ids are in `doctor --json`)
  for as long as any remain, so you can remove any you don't want with
  `counterparts remove <id>`. A store with none shows nothing.
- **A night may count a few more memories as new** on a store that had confidential
  memories, since the dream's queue no longer leaves them out. The recall tool's
  description no longer mentions confidentiality.
- **The dashboard, the sidebar and the console show every memory's words.** A memory
  that carried the old confidential key reads like any other on every page (the card,
  the list, search, Today, traits, the journal and the dreams), in the sidebar, in the
  `remove` list and in `dream`, `night` and `core --list`, where the `[confidential]`
  marker is gone.
- **`export --markdown` carries everything.** Every live memory, earlier wording,
  dream and reflection is in the tree, and the manifest no longer has an "omitted"
  line. `--include-confidential` is still accepted for one release, does nothing, and
  says so in one line; it goes in the release after. Without `--markdown` it is still
  refused by name, as before.
- **Doctor's mechanism census has one row fewer**: the "confidentiality" row is gone,
  with the gate it counted.
- **Every session can close what it finds, from any folder.** A thread or a reminder
  is closed by its id from whichever folder you are in, from any session: Claude Code,
  a Claude Desktop chat, the nightly run's write-ups, and the reflection's `close`. A
  protected memory is still never closed. Until now a session that was not "yours"
  (a Desktop chat, the night run) could not close something written in another folder.
- **"Last said here" in every session.** Any session that opens in a folder gets the
  wake's "Last said here" line and can recall "last exchange", a Desktop chat and the
  night run included. Under observer it is still not given.
- **No more "owner".** `status` no longer reports `owner`, `ownerFrom` or `ownerMeans`;
  doctor's Mode line just says "remembering" (or the observer line). `install` no
  longer writes `"owner": true`; an existing configuration's `owner` is ignored and
  named under doctor's "Old settings" (you may delete it). `COUNTERPARTS_OWNER` does
  nothing now, and the memory server's `--owner` flag is accepted and ignored for one
  release.
- **For code that embeds Counterparts: the confidential leftovers are gone from the
  API.** `confidentialByMeta`, `isConfidential`, `StoredMemory.confidential`,
  `TraitRead.confidential` / `withheld`, the `includeConfidential` option on the trait
  reads and `{ confidential }` on `memoryCountsByScopeSince` / `planCandidates`, the
  `confidential` member of `copiesOf` and `coreList()`, `MemoryRow.confidential` and
  `RecallRow.confidential`, `WriterJournal.omitted`, the `confidential` member of the
  page writer's `omit` predicate, and the verdict and refusal
  names `confidential-withheld`, `handle-confidential-withheld`, `confidential` and
  `other-directory` no longer exist; the dashboard's JSON rows no longer carry a
  `confidential` field (nor the traits view a `withheld` one). Nothing changes on screen. `export --include-confidential` is
  still accepted, and ignored, this release. With the yours/guest split, `OWNER_FALSE_NOTE` is
  gone from `counterparts/mcp` (written at release from #568's diff).
- **The nightly run no longer leaves a Claude Code transcript behind.** Each night child
  (the dream, the reflection, a write-up owed) used to be saved by Claude Code under
  `~/.claude/projects/`, with the memories it read and the conversation it wrote up,
  kept there until Claude Code's own cleanup (30 days by default) and out of reach of
  Counterparts' own retention. It now runs with `--no-session-persistence`, so nothing is
  saved there. Transcripts from earlier nights are not touched; Claude Code's cleanup
  removes them in time, or you can delete the folder named after your memory store.

## 0.3.29 — 2026-10-21

Personal news now travels between your folders: each night the reflection looks at up to 24 memories nobody marked (it was 5), the personal-looking ones first, and marks the ones about you or the two of you so every folder's wake can show them, while work notes stay in the folder they came from; the morning share names what it re-marked and how to have one marked back, and nothing written in a folder you set off or paused is offered or carried out. In the plugin's sidebar the fox goes to work while Claude's turn runs and sits back down when it ends. The self page now keeps which memories each sentence rests on, doctor gains two reading-only lines ("Self page claims" and "Core"), and the dashboard's Self page shows the page in layers across its kept versions. The mechanism counts now include a dream's folds and band rises, so Consolidation and Interference read higher and Reconsolidation lower than before. Most of these are experiments, to be checked in a few days. Update the plugin with this release for the working fox and for sidebar mechanism counts that match the dashboard's; a 0.3.28 plugin keeps working beside this core, with the older counts. No store-format change (store v13, cache v7) and no wiring change: nothing to run after upgrading from 0.3.28, and `counterparts connect` is not needed.

- **A dream's folds count as Consolidation and Interference.** A fold gathers memories that
  belong together into what they add up to; it now counts under both, as a dream's merges do,
  on the dashboard, in `counterparts mechanisms` and in the sidebar. The settles a fold writes
  over its parts count once, as the fold, and no longer under Reconsolidation.
- **"Rose a band" counts.** A memory that moves up a band now counts under Consolidation,
  whichever pass recorded it. Before, the count looked only for a pass that never records a
  crossing, so it was always 0. The crossing into the core is still counted once, as "became
  core".
- **The exact-copy merge is worded for what reaches it**: "exact copy merged into the one
  already held". A repeat in the same folder is turned away when it is written, which leaves no
  row to count. A copy written from a second folder is merged at sleep, and a new test proves
  that happens. Near-copies are still merged only in a dream; merging them at sleep too is
  open.
- **The self page keeps what each claim rests on.** The nightly reflection can now cite memories
  per sentence (`page.claims`) as well as for the whole page. The cites are kept beside the page,
  and the page's words are unchanged. A sentence with no memory behind it is a hypothesis: it
  is shown as one, never removed. An experiment.
- **Two new doctor lines, both readings only.** "Self page claims": how many claims the page
  makes, how many memories it cites and how many of those are live, archived or missing, and how
  many claims have no memory behind them. "Core": how many core elements there are, how many
  have only one episode behind them, and the range of days and contexts their support spans.
  `counterparts core --list` shows each element's returns, derivations and links.
- **The dashboard's Self page shows the page in layers.** It shows how each section read across
  the page's kept versions, and how far back those versions reach. Below that it lists the
  page's hypotheses. It is a view only; nothing is kept longer.
- **Personal news reaches your other folders more often.** The nightly reflection now looks
  at up to 24 unmarked memories a night (it was 5), the ones that look personal first: a
  feeling, someone's name, a weekend or a visit. When it marks one as about you or the two
  of you, every folder's wake can show it. Work notes stay in the folder they were written
  in. The morning share says what it re-marked: up to three by name; past that, two by
  name and the rest as a count, and how to have one marked back. A memory written in a
  folder you set off or paused is never offered, and never carried out of it by a mark.
  An experiment.
- **The `about` field says what the mark does.** On `remember` and `session_end`: mark
  anything personal owner or us, and it reaches every folder. Work belongs to its folder,
  though sessions elsewhere may see its title. Left unmarked, a fact counts as this
  folder's work.
- **The nightly run asks a seat.** For anyone embedding Counterparts: the package entry now
  exports `Seat`, one interface for the model work the memory asks for at night (writing up
  missed sessions, the dream, the reflection), with Claude Code's own night as its first
  implementation. Nothing changes in how the night runs on Claude Code.
- **The sidebar's fox is at work while Claude's turn runs, as an experiment.** Send a prompt
  and he gets up and goes to work: an alert face, with a tail wag, an ear twitch or a glance
  every few seconds. He never lies down or naps mid-turn, and a dream or a saved memory still
  plays and hands back to work. When the turn ends, for any reason, he blinks back to sitting
  and lies down at 45 seconds and naps at 2 minutes, as before. In terminals that draw the
  finer sextant fox, and on the desktop, he redraws about three times as often during a turn.

## 0.3.28 — 2026-10-20

The morning share now closes the open threads that are plainly done, and says which and why; say one isn't done and it is reopened. The session-start wake repeats nothing: each session is named once, and "Today, elsewhere" and a new "Here, also open" say by title what the other open sessions are working on. Saying "done" to a weekly reminder closes just this week; it comes back on its next date. Last night's dream and reflection open by their ids, and `counterparts night` reads them without changing anything. The nightly run keeps the self page within its 4,600-byte room, the reflection answers core memories that have waited a week for keep or retire, and facts list the next twenty matches by title. Most of these are experiments, to be checked in a few days. If you use the plugin, update it with this release: the wake's head is now one tag, and a plugin of 0.3.27 or earlier reads the meeting and the store as unknown until it is updated, so its sidebar footer offers the 5-minute intro again and it skips its store check. No store-format change (store v13, cache v7) and no wiring change: nothing to run after upgrading from 0.3.27, and `counterparts connect` is not needed.

- **The nightly reflection closes open threads that are plainly done, and tells you, as an
  experiment.** When a memory shows a thing finished, it closes the thread itself and the
  morning share names it with why; say it isn't done and it is reopened, and then only
  ever asked about. Threads it is unsure of, and private ones, are still asked about, as
  before.
- **Last night opens by its id.** Recall now reads a dream's id (`drm_…`) or a
  reflection's (`rfl_…`) — the ids the morning wake and the share name — as a short,
  read-only summary: what the dream did, the memories it touched and its gists; the
  reflection's entry, its share and whether it was told, what it cited, and any closes.
  Opening one changes nothing. A night that rests on a confidential memory is withheld from
  a session that isn't yours, and says so.
- **`counterparts night` reads the nights and changes nothing.** The recent dreams and
  reflections, `last`, `last-reflection`, or one by id — the same lines as `dream --show`,
  from a command with no undo, so a session can run it with you. Undo stays on
  `counterparts dream`.
- **A weekly reminder can be marked done for this week.** Saying a repeating reminder was done
  (a memory that updates it with `status: "done"`) closes just this time: it stops coming up
  today, the reminder keeps its date and repeat, and it comes back on its next date. The answer
  says which day was closed and when it returns. Dropping the date (`eventDate: null`) still
  ends the repeat.
- **A "done" note written on its own points at the reminder it answers.** When a memory saying
  something was done (or that you said it) lands next to a reminder due now, the answer names
  the reminder and how to close it.
- **A memory a session just replaced still counts as drawn on.** Naming in `drewOn` a memory the
  same session had just updated with a newer one (or one replaced that day) no longer refuses it.
  One put away by a correction is still refused.
- **The session-start wake names each session once.** The Yesterday line leaves the newest
  chapter written in this folder to "Last here", and "Last here"'s "Before it" and "+N more
  here" lines, and the chapter-about-me line, leave out what Yesterday already names. A
  Yesterday chapter with no room for its title is counted ("and 3 more"), never printed as a
  bare id.
- **One tag at the top of the wake.** The meeting's state and the store's id are now fields of
  the wake's own opening comment (`<!-- counterparts:wake meet=done store=st_… elements=…
  bytes=… -->`), or of one `<!-- counterparts:session … -->` tag when there is no wake to
  carry them. The sidebar reads both forms. An older sidebar (plugin 0.3.27 or before) reads
  them as unknown until the plugin is updated: it skips its store check and keeps the
  "5-minute intro" line in its footer.
- **The chapter-about-me line says where it is from first**: "A chapter about me from
  ~/site: session …, Oct 19 — "…" (epi_…)."
- **"Coming up" at a session start lists what is due today.** A plain reminder due tomorrow is
  counted with the other dates, as the evening's bundle still lists it for the next morning.
  Every "Coming up" item now carries its own id, beside any "(earlier: …)" pointer.
- **One backup a day, even when two background runs start at once.** The daily snapshot
  claims the day before it copies, so two runs at one boundary no longer leave two copies.
- **The nightly page writer and reflection keep your self page within its 4,600-byte room,
  as an experiment.** The night's first page past the room is sent back to be cut, with how
  many bytes over, rather than kept with a short version. A second try is kept, and a page
  that was never sent again is kept when the night ends, so a night's rewrite is never lost.
  A page past the room that has a short version now shows the short version in the wake, so
  the lists beside it keep their room. Pages you or a session write are not held.
- **A core memory that has waited a week for "keep or retire" gets answered, as an
  experiment.** The nightly reflection is offered up to three that have waited 7 lived
  days, decides the ones it can with a reason, and the morning share says which, in one
  line. Say one was wrong and it is undone: a memory a reflection retired comes back into
  the core with a keep (`counterparts core --reaffirm <id> --reason "..."`, or just say
  so in a session). Agree with one instead (`counterparts core --demote <id>`) and it
  is recorded as your retire, which no session can undo; your own `--reaffirm` still
  can. The wake's "Still open" leads with a week-old one, and still says
  "keep or retire it" when the memory is also unsettled. Doctor's Reflection line counts
  the ones waiting.
- **Asking for facts also lists the next matches by title.** After the ten results, the next
  twenty are listed one line each (title, id and date), so a memory ranked a little lower is in
  sight and can be opened by its id without asking for page 2. Being listed doesn't strengthen
  a memory; opening it does.
- **"Lately" and "recently" no longer hide older facts.** A facts question with "lately",
  "recently", "these days" or "nowadays" ranks the past week's matches first instead of keeping
  only those, and says so. "What happened lately?" on its own still means the past week, and
  "last week" or "in September" still keep only that time.
- **The sidebar's fox stays up while Claude is working, as an experiment.** Any tool call,
  including one waiting on a permission prompt, starts his idle clock over, so he no longer
  lies down or naps in the middle of a long call; he lies down at 45 seconds and naps at 2
  minutes after the last activity, as before. A memory saved from a session shows his
  notepad once.
- **"Today, elsewhere" and "Since you started" say what the other sessions are working on.**
  Beside each folder's memory count they name up to two of its memories by title and id,
  work in progress first ("planned" or "done" marks, then work memories), newest first:
  `~/random open since 08:33 (live), 8 memories: "Wake check 10-20" (mem_…), "Spans out of
  backups" (mem_…)`. Other sessions open in the same folder get a clause of their own:
  `Here, also open: session 25e12e7d on Fable 5 since 10:05: "…" (mem_…)`. Never from a
  folder that is off, paused or observed, never a confidential memory, a dated one, one about
  you, about the two of you or about your counterpart itself, or small talk. "Since you
  started" names only what was written since it last told you. Both lines stay within their
  old size.

## 0.3.27 — 2026-10-19

Recall learns from use, and finds "baking" when you say "bake". The memories a session rates useful, draws on or opens count as used, memories found useful together get linked, and one rated noise twice comes up less for a while; what the conversation has been about, and what is open in its folder, gives related memories a head start. Recall matches word forms and counts everyday words for less, a session's first prompt is matched by meaning too, footnotes skip what this session wrote, and a newer memory stands in for the one it replaced. Most of these are experiments, to be checked in a few days. `counterparts doctor` gains a Feedback loop line. No store migration (store v13) and no wiring change, so `counterparts connect` is not needed; the word index re-indexes itself once in the background (cache v6 to v7, under a second on a typical store). Going back to 0.3.26 is not a plain reinstall: its memory tools refuse the newer cache, and its hooks miss word matches without saying so. To go back, delete `~/.counterparts/store/cache/cache.sqlite*`, then run `counterparts verify --rebuild --keep-vectors --dir ~/.counterparts/store` on 0.3.26 (recall by meaning comes back over the next few sessions, as the background worker re-reads the memories); `counterparts rollback` does not cover a cache change.

- **Recall by meaning works on a session's first prompt.** Until now the first prompt of a
  session, and any prompt whose background cue from the turn before wasn't ready, was
  matched by words only. Those prompts are now matched by meaning too, computed on the spot
  with the same local table. It adds a few tens of milliseconds on a typical store.
- **Asking for facts ignores "how many" and "how often" wording.** Words like "many",
  "much", "often", "typical" and "usually" no longer count as part of what the question is
  about, so they stop pulling in memories that merely contain them.
- **Footnotes no longer repeat what this session just wrote (an experiment).** A memory
  written in the current conversation is already in front of the model, so it no longer
  comes back as a footnote or a "came to mind" line there. After the conversation is
  compacted, what it wrote before the compaction can come back again. Asking for a memory on
  purpose still finds it.
- **The nightly dream replays what the day used (an experiment).** Memories the day opened,
  quoted, drew on or rated useful are handed to the night's dream, even ones it already
  dreamed over, with the ones that changed what was said first, and pairs used together
  listed for it to link.
- **The nightly run's own sessions get no footnotes (an experiment).** The background
  sessions that dream and reflect overnight are no longer handed memories at their first
  prompt; they read what they need on purpose.
- **Rating what you were shown now counts, as an experiment.** When a session rates the
  memories it was shown at the end, a 3 counts as a full use of the memory, a 2 most of one,
  a 1 a little, and a footnote left unrated a glimpse; a 0 counts nothing. Used memories fade
  more slowly, as before. This is deliberately strong so its effect can be seen, and will be
  tuned after a few days.
- **A memory a session says it drew on counts as a full use, as an experiment.** Naming it
  in `drewOn` now counts like opening it (it was half a use); still once a day, at most three
  per boundary.
- **Memories found useful together get linked strongly.** Two memories rated useful (or
  opened, quoted or drawn on) since the session last rated are linked strongly enough that
  the second time it happens, one can bring the other to mind as a quiet pointer. Memories
  shown on the same turn get a faint link, unless one was rated noise.
- **A memory rated noise twice comes up less for a while.** Rated 0 in two sessions within
  a week, it needs a closer match to show as a footnote. It recovers when those ratings are
  a week old, or at once when a later session rates it useful.
- **`counterparts doctor` has a Feedback loop line** with what the ratings credited by
  score, the pairs they linked, the links now strong enough to show as pointers, and how
  many memories are holding back as noise.
- **An earlier version of a memory no longer shows without the one that replaced it.** When
  a turn's words lean towards a memory that a newer one has settled over, the newer one now
  shows in its place (labelled with the earlier one), where before the earlier one could
  slip through on its own as a quiet footnote. If the newer one doesn't clear the bar, the
  earlier one stays out too. If the newer one was written in this same
  session, neither is shown, since it's already in the conversation. This is a trial, to be
  checked in a few days.
- **A new memory is no longer linked to what was shown when it was written, as an
  experiment.** These faint links were almost never confirmed by use and mostly noise, and
  memories found useful together are now linked by ratings instead. Links between memories
  written one after another stay, and the links already made fade on their own.
- **A memory that looks like an older one's update no longer fades the older one right away,
  as an experiment.** It is still marked "may be out of date" and the nightly dream is asked
  to confirm it; only a confirmation fades it. The guess was wrong too often to cost the
  older memory anything before then.
- **Recall matches word forms and quiets everyday words (an experiment).** A prompt that
  says "bake" now finds a memory that says "baking" or "baked", and words like "any",
  "what" or "you" count for much less when deciding what a prompt is about. This applies to
  recall as you work and to asking for facts. The first time the background worker runs
  after the update it re-indexes the words of your memories (under a second on a typical
  store); until then recall matches both the old and the new word forms.
- **Recall follows the conversation's train of thought (an experiment).** What a
  conversation has been about, what it opened, rated useful or wrote, and what was left
  open in its folder now give related memories a head start, so they win close calls they
  used to lose. Only memories the current message already touches can get one, a memory
  the conversation wrote itself is still never handed back, and the head start fades
  within a few messages once the topic moves on. A conversation's first message, with
  nothing open in its folder, is recalled exactly as before.

## 0.3.26 — 2026-10-18

The wake leads with what is live. "Still open" puts the questions touched in the last two weeks first and counts how many of the rest have gone untouched; a stale handoff says how stale it is in one sentence, and when every handoff listed is stale only the newest shows whole; the Yesterday line names the other folders worked in instead of counting them; and a session still open from an earlier day says its start with the date. Doctor reads mood matching, switched off since 10-10, as disabled rather than amber. No store-format change (store v13, cache v6) and no wiring change: nothing to run after upgrading from 0.3.25, and `counterparts connect` is not needed.

- **"Still open" shows what is live first.** Open questions touched in the last two weeks come
  before the ones nobody has touched since, a plain one before one that may be out of date,
  and the count says how many of the rest are weeks old.
- **A handoff says how stale it is in one sentence.** "2 days old; since then: a newer
  chapter here; written on 0.3.24, 0.3.25 now". When every handoff in a folder is stale, the
  wake shows the newest and lists the others by id.
- **The Yesterday line names the other folders worked in**, rather than counting "sessions in
  other projects", and only the folders the "Today, elsewhere" line may name.
- **"Today, elsewhere" dates a session that started on an earlier day.** A session opened
  the day before and still live read `open since 09:08 (live)`, a clock that looked like a
  time later today; it now reads `open since 10-16 09:08 (live)`.
- **Doctor's Fired line reads mood matching as `disabled`** while both mood weights are 0
  (stood down by decision since 10-10), instead of amber "gone quiet". Turning the weights
  back up restores the ordinary grading.
- **Facts: a coarse event date only partly inside the time asked says so.** A month, year
  or range that straddles the window reads `happened 2023-04 · may be inside the time
  asked`, where a bare month beside a day window read as outside it. Held lightly.

## 0.3.25 — 2026-10-16

A chapter of the journal is now stood for by one short summary memory instead of a full copy: the `chapter` tool takes a `summary`, the engine writes a short one from the chapter's opening lines when the session gives none, and summaries fade like any other memory while the chapter itself keeps every word. The nightly reflection can propose closing items that have sat in "Still open" for days, and nothing closes until you say yes. The wake is shorter and lists more: long items as one line each, the tags on one line, today's date said once, "Coming up" only what is due today, and the self page written to about 4,600 bytes. Recall reads "in the last month" and "the past 3 months" as rolling windows, and facts' event dates carry their weekday. The plugin's sidebar says where you left off, can be clicked again in a few small ways, and the build from Anthropic's directory stands down beside the npm install. No store-format change (store v13, cache v6) and no wiring change: nothing to run after upgrading from 0.3.24, and `counterparts connect` is not needed.

- **The sidebar's fox tries a picture first, everywhere.** Instead of guessing from your
  terminal's name whether it can show pictures, it tries one and lets Claude Code say: where
  the picture can't show, it draws the finer sextant fox in terminals whose fonts have them
  (iTerm2, WezTerm, VS Code, Ghostty, kitty) and the half-block fox elsewhere. It reads four
  environment variables for that, down from seven.
- **The sidebar keeps its numbers beside an npm install when the plugin is loaded from a
  folder.** A plugin started with `claude --plugin-dir` stands its own server down there, and
  until now nothing told the npm install's processes the sidebar was present, so they deleted
  its status file. The stood-down server now leaves a small marker beside the configuration
  while its session runs (`sidebar-plugin-here`, refreshed every ten minutes, counted for
  thirty, or for up to a day while that server is still running, so a laptop waking from sleep
  keeps the file), and the memory server asks again at each write instead of once at its start.
- **After a rollback or a snapshot restore the sidebar catches up straight away.** A status
  file written before the store was put back named a later point in the log than the log now
  has, and both the writers and the sidebar kept it until the log caught up. A writer now
  replaces a file that is ahead of the log, and the sidebar accepts an older point in the log
  from the same store when the file is more than five seconds newer.
- **The store's note of where the sidebar file lives no longer disappears every week.** It is
  touched on every write, so the session-start cleanup keeps it.
- **The plugin from Anthropic's directory stands down beside the npm install.** It reads none
  of Claude Code's files, so it couldn't tell the npm install was there, and Claude was
  offered every memory tool twice. The npm install now leaves a small note beside its
  configuration, `~/.counterparts/npm-live.json`, when it connects and as its sessions
  start; the plugin's hooks and server stand down while the note is recent and the program
  it names is still installed. `counterparts disconnect` and
  `uninstall` remove it.
- **Installed twice now recommends keeping one.** The session-start line, the stood-down
  server's note and `counterparts doctor` no longer say "nothing needs to change": both use
  the same memory, so nothing is lost either way, and they name both ways out, `counterparts
  disconnect` (keep the plugin) or `/plugin uninstall counterparts@…` (keep the npm install).
- **The sidebar says where you left off.** Under the last dream, the sidebar shows the first
  of these that has something: where you left off in this folder ("Last here"), what's
  coming up next (with its date as "Today", "Tomorrow" or "Oct 20"), or what happened
  yesterday. Click it to read all of it, as with the dream. It's the first thing to make room when the session fills the sidebar.
- **The sidebar's footer stops offering the intro once you've had it,** and while the fox
  shows it says how to hide it: `/counterparts avatar off`.
- **The "Mechanisms today" bars are on a log scale,** so a mechanism that fired once and one
  that fired a dozen times look different even beside one that fired a hundred times. The
  count beside each bar is unchanged.
- **The plugin's README says what the sidebar can reach.** A "What it can reach" section
  lists what it reads (the nine environment variables among them), runs, sends and keeps,
  how it treats text other hooks add, and the `claude plugin validate` lines that show it.
- **A chapter is stood for by a summary, not a full copy.** The `chapter` tool takes a
  `summary`: the memory that stands for the chapter, while the chapter keeps every word. When
  a session gives none, the engine writes a short one from the chapter's opening lines, and a
  summary the session writes later replaces it. Summaries are ordinary memories and fade like
  one; the full copies made before this release stay as they are. Dreams and reflections see a
  busy day's chapters as their summaries, so more of the day fits. Doctor has a `Chapter
  summaries` line: written vs automatic over the week. No store-format change.
- **The nightly reflection proposes closing stale open items.** It is shown up to five
  memories still open after four lived days untouched, and may propose closing the ones that
  look done; the proposal comes as one question in what it shares. Nothing closes until you
  say yes, and then the reflect tool's new `close` phase closes only what it proposed.
- **The wake lists more of what's open, coming up and relevant.** A long memory in "How I
  work", "Still open", "Might be relevant" or "Coming up" now shows as one line, its date,
  its title and its id, instead of its whole first paragraph, so many more fit beside the
  self page. The first item of "Still open" and of "Coming up" is still shown in full when
  there's room, and so is a reminder due today. Recall reads any of them in full by its id.
- **Doctor's Lookups line counts the wake too:** how many of the items it listed as a line a
  session then read in full.
- **The plugin's sidebar can be clicked again, in a few small ways.** In the terminal,
  "Meet your counterpart" sits at the top while the first meeting is waiting: a click puts `/counterparts:meet` in your
  prompt box, and you press Enter (a draft you are writing is left alone, and the row says so).
  The footer's Dashboard line does the same with `/counterparts:dashboard`. On the terminal,
  COUNTERPARTS ↗ links to the dashboard again; Counterparts now writes the dashboard's address
  into the sidebar's status file for it. The footer's view and avatar switches are back: one
  click closes the pane to quiet, or turns the fox on or off. The plugin directory's build of
  the sidebar is unchanged.
- **Recall reads "in the last month" as a rolling month.** "In the last month", "the past
  month" and "the past 3 months" (digits or words) now mean back from today, like "the past
  week"; plain "last month" is still the calendar month. Facts' event dates carry their
  weekday ("happened Mon 05-15").
- **A shorter, roomier wake.** The three tags at the top of a session's memory share one line;
  today's date is said once, on the `Now:` line (the header, "Yesterday" and the page's
  "Last revised" no longer repeat it, and item dates read "Oct 15 (due Oct 18)"); the header
  and the line under it are shorter. "How I work" no longer lists craft memories (they still
  come up when a conversation reaches them), and "Coming up" lists what is due today,
  with one line counting the rest by id (the overdue said so). The self page is now written to about
  4,600 bytes, with "How I work" as a few short lessons. The room goes to the lists.

## 0.3.24 — 2026-10-14

Forgetting now waits: a memory is put away only after 14 lived days under the floor, not 14 days after it was last used, and a release that changes how strength is read starts that wait fresh for everything it lowered. So nothing is archived for the first 14 lived days after you upgrade to this release; archived memories keep their words and stay readable by id. Old claims the claims era lowers now read at today's default all the way down. At the end-of-session ask Claude now also rates the memories it was shown, 0 to 3; the ratings are only recorded and change nothing yet. The `salience` field tells Claude to leave routine work at the default, a faded match is labelled "faded: weak, below reach", closing a reminder closes every memory it moved through, a revision with no title keeps the old one's, and `recall` takes `query` as another name for `question`. With both the plugin and the npm install, uninstalling the plugin and keeping the memories leaves the npm install's memory server and hooks working. The sidebar counts feelings under Emotion. If `/plugin update counterparts@counterparts` does nothing, run `/plugin marketplace update counterparts`, then `/plugin uninstall counterparts@counterparts` and `/plugin install counterparts@counterparts`. These are Claude Code's own plugin commands, not `/counterparts:uninstall`, and your memories in `~/.counterparts` are untouched. No store-format change (store v13, cache v6) and no wiring change: nothing to run after upgrading from 0.3.23, and `counterparts connect` is not needed. Going back to 0.3.23 gives up the wait: it counts 14 days from last use again.

- **A memory leaves only after 14 lived days under the floor.** The floor prune used to count
  its 14 days from a memory's last use, so a memory unused for weeks was archived the first
  night it faded under the floor. Now it waits 14 lived days under the floor first, and a
  build that changes how strength is read never archives anything the night it arrives: the
  wait for everything it lowered starts that night, so a store archives nothing for its
  first 14 lived days on this release, whichever release it upgraded from. Archived memories
  still keep their words and stay readable by id.
- **Old claims now read at today's default all the way down.** A memory written before the
  claims era whose claim the era lowers now reads at that default as a whole, instead of being
  held up by the relevance and predictive scores written alongside the old claim; a quarter
  of the lowered memories were not lowered at all before. Memories the era raises, and the
  ones it leaves alone (the core, the owner's own, protected, a pending or repeating date),
  read as before. No store-format change.
- **Claude now scores the memories it was shown.** At the end-of-session ask, Claude rates
  each footnote it was shown since it last wrote, and every memory it says it drew on, from
  0 (noise) to 3 (changed what it did or said). The scores are only recorded: they change
  nothing about any memory yet. `counterparts probe-oq4` prints them by day and by kind of
  showing, beside what the replies actually used.
- **Routine work is left at the default salience.** The `salience` field on `remember` and
  `session_end` now tells Claude to leave it unset for a routine work event or an ordinary
  work fact unless it changed something, and to claim 0.4 or more only for what struck it
  or changed how it will work, so weak work memories fade on their own. The owner's
  rulings and corrections still stay high.
- **A faded match is labelled "faded: weak, below reach".** Asking for facts used to label
  it "not used for a long while", which was false for a memory two days old that simply
  started weak. The dashboard's search says the same. Ranking is unchanged.
- **Closing a reminder closes all of it.** When a memory says a dated thing is done (its
  date dropped, or `status: done`), every earlier or later memory the same reminder moved
  through loses its date too, so one "done" stops it coming back. Other memories nearby
  that still hold a date are listed in the reply, by id and title, so Claude can close
  them in the same step if they are the same thing; they are never closed for it.
- **A revision keeps its title.** A memory that revises another (`updates`) and has no title
  of its own now takes the old one's, as it already took what it was about, who said it,
  its status and its date. When it closes something (a dated thing done, or any
  `status: done`), the old title would read as still open, so none is carried and the
  reply asks for a title. A confidential memory's title is never carried.
- **`recall` takes `query` as another name for `question`.** A recall sent with `query`
  used to be refused for having no question; it is now answered as one. A mode is still
  required.
- **Uninstalling the plugin no longer takes the npm install's memory server with it.** With
  both installed, the plugin's uninstall (keeping the memories) ran `claude mcp remove
  counterparts -s user`, which removed the server the npm install registered. The plugin
  never registers one there, so it now leaves it alone and says so; `counterparts
  uninstall` still removes its own.
- **Uninstalling the plugin leaves a working npm install's hooks alone too, and cleans up
  after one that is gone.** With both installed, the plugin's uninstall (keeping the
  memories) took the npm install's wake and recall hooks out of `~/.claude/settings.json`.
  It now removes a Counterparts hook or memory server only when the program it runs is no
  longer there, which is what an npm install removed without `counterparts uninstall`
  leaves behind. Run at a terminal, the plugin's uninstall now asks whether to delete the
  memories before it removes anything of the npm install's, so answering no leaves that
  install working. A hook line written as `~/…counterparts-hook`
  or `$HOME/…` now reads as live, here and in doctor and the plugin's stand-down, as the
  shell that runs it would read it.
- **The sidebar counts feelings under Emotion.** "Mechanisms today" showed Emotion at 0
  every day, because its only proof was a mood match, and mood matching is off. It now
  counts a memory saved with a feeling and a memory carrying a feeling that came to mind,
  and opening Emotion lists those memories with their feeling words. The dashboard's
  Emotion light reads the same proofs. `sidebar.json` gains a `felt` detail on those rows
  (its version stays 1).
- The sidebar's footer says "Dash · /counterparts:dashboard", which fits the docked pane
  on one line.

## 0.3.23 — 2026-10-14

The plugin's sidebar now shows your memory and does nothing else: it has no buttons and no links, runs no command, calls no tool and makes no network request. Its footer says how to do the rest yourself (`/counterparts:meet`, `/counterparts:dashboard`, say "pause memory here", `/counterparts quiet`). What it shows comes from a small file Counterparts writes for it, `~/.counterparts/sidebar.json`, only while the plugin is installed, so the dashboard no longer has to be running for the sidebar to show anything. The sidebar's brain is gone and the fox stays. The plugin directory's build of the plugin no longer reads Claude Code's user configuration file and leaves out the dashboard's 3D brain; beside an npm install it does not stand down, so keep one or the other. No store-format change (store v13, cache v6) and no wiring change: nothing to run after upgrading from 0.3.22, and `counterparts connect` is not needed.

- **The sidebar shows memory and no longer acts.** It has no buttons: the "Start the
  5-minute intro" row, the desktop's dashboard buttons, the folder switch (on, paused, off)
  and its confirm, and the view and avatar switches are gone. Its footer says how instead:
  `/counterparts:meet` for the intro, `/counterparts:dashboard` for the dashboard, say
  "pause memory here" to Claude to pause a folder, `/counterparts quiet` to hide it. A
  paused folder still says so, with how to resume; `/counterparts resume` now says how
  rather than resuming. COUNTERPARTS and a long memory's `more` are plain words, not links.
- **The sidebar makes no network request.** It used to ask the dashboard on 127.0.0.1;
  now Counterparts' own background processes (the one after each reply, and the memory
  server) write `~/.counterparts/sidebar.json` (mode 0600, beside `claude-code.json`) and
  the sidebar reads it every 15 to 30 seconds while it is open. The file holds the day and
  the count, today's counts, the last dream, recent activity and the memories it names
  (title and the first 800 characters; a confidential memory's text is withheld). It is
  written only while the plugin is installed; an npm-only install never writes it, and
  once the plugin is gone the next Counterparts process deletes it. A surfaced memory's
  title can take up to about 30 seconds to appear. `COUNTERPARTS_DASHBOARD_PORT` no longer
  matters to the sidebar.
- **The sidebar's brain is gone; the fox stays.** `/counterparts avatar` takes `animal` or
  `off`; a brain chosen before shows the fox. `/counterparts fps` is gone with it.
- **The directory build never reads `~/.claude.json`.** The plugin as built for
  Anthropic's directory does not open Claude Code's user configuration file. The cost: it
  can't see an npm install's memory server there, so beside a wired npm install it doesn't
  stand down; both run on the same memory and Claude is offered the memory tools twice.
  Keep one: `counterparts disconnect` and a restart keep only the plugin, uninstalling the
  plugin keeps only the npm install. The npm install's doctor tells the two plugin builds
  apart and says this. The marketplace's plugin (the full build) is unchanged and still
  stands down.
- **The directory build leaves out the dashboard's 3D brain** (and three.js); its home
  page draws without the picture. No file in that build is over 256 KiB.
- **Uninstalling the directory build with no `claude` on PATH keeps your memory.** It
  can't confirm the memory server registration is gone, so it stops before deleting or
  moving the store, and prints the `claude mcp remove` line to run.
- The dashboard's icon is now a file of its own (same address, same picture).

## 0.3.22 — 2026-10-14

The sidebar is ready for Anthropic's plugin directory, and the plugin now installs from a repository of its own. In the sidebar the search box is gone, COUNTERPARTS and a memory's `more` are links to the dashboard in a terminal and buttons in the desktop app, and the sidebar no longer runs a command to open a browser; `counterparts dashboard` opens the dashboard already running for your memory instead of failing on its port. The plugin's marketplace entry now names `counterparts-ai/counterparts-plugin`, a generated folder that holds only the plugin, so an install clones a few hundred files instead of the whole development repository; if you added the marketplace before, run `/plugin marketplace update counterparts` first, and your memory and the plugin's data folder stay where they are. Also: the memory tools tell a host which of them only read and which can take something away, and the context a session starts with offers the first meeting and its other steps instead of ordering them. No store-format change (store v13, cache v6) and no wiring change: nothing to run after upgrading from 0.3.21, and `counterparts connect` is not needed.

- **The plugin installs from its own repository.** The marketplace entry now names
  `https://github.com/counterparts-ai/counterparts-plugin.git` at the release tag: the
  plugin alone, generated from this repository at each release, without its tests, docs
  and development tools. The marketplace keeps its name, so the plugin's data folder and
  your memory are unchanged. If you added the marketplace before, run
  `/plugin marketplace update counterparts` first.
- **The memory tools now say what they do to a host.** Each one carries MCP's tool annotations: a
  short title, and whether it only reads (`status`), writes, or can take something away (`dream`,
  whose undo removes a dream's links and gists). A host can show these beside a tool or ask before
  a call.
- **Session context offers rather than orders.** The first-meeting line now offers the
  meeting to the person and describes the `meet` tool as where the script lives; the
  morning share and the contradiction note describe the `told` and `settle` steps instead
  of ordering a tool call nobody asked for.
- **The sidebar is ready for Anthropic's plugin directory.** The search box (hidden since
  0.3.20) is gone. In a terminal, COUNTERPARTS and a memory's `more` are now ordinary links
  to the dashboard, opened by your terminal (on some terminals with a ⌘- or Ctrl-click); in
  the desktop app they are buttons that run `/counterparts:dashboard`. The sidebar no
  longer runs a command to open a browser. The fox's pictures load from the plugin's own
  image files.
- **`counterparts dashboard` opens the dashboard that is already running** for your memory,
  instead of failing because its port is taken. A dashboard for another memory on that
  port still fails, and says so.

## 0.3.21 — 2026-10-13

Your conversation text is kept for less time, and never in a backup. The text of a conversation is now deleted 3 days after it has been written up and the session has ended (it was 7), and it is never kept more than 14 days after the session's last activity, written up or not; both numbers can be changed with `"retention": {"afterWriteUpDays": 3, "maxDays": 14}` in `claude-code.json`. The first time the new version runs on an existing memory, everything older than those limits is deleted in one go, so if you want to keep more, add the `retention` setting before your first session on 0.3.21. Daily backups stop copying conversation text; backups made before this update still hold it until they rotate out, or until you run `counterparts delete backups`. New `counterparts delete conversation-text`, `delete backups` and `delete activity-log` (and "Delete data…" on the dashboard's Memories page) each delete one kind of data after showing what they would delete. The few words recall carries from your last message are cleared once a session has been quiet past the same 14-day limit. Also: the plugin installs over HTTPS without a GitHub SSH key (run `/plugin marketplace update counterparts` first if you added the marketplace before), "installed twice" is said once, the first meeting says where the sidebar appears, and the sidebar's fox and its look in the Claude Desktop app are polished (the Desktop shows the fox, not the brain, this version). No store-format change (store v13, cache v6) and no wiring change: nothing to run after upgrading from 0.3.20, and `counterparts connect` is not needed.

- **The plugin installs without a GitHub SSH key.** On a computer with no SSH key that
  GitHub accepts, `/plugin install counterparts@counterparts` failed with "Permission denied
  (publickey)", even though adding the marketplace had worked. The marketplace now names the
  repository by its `https://` address, which needs no key. If you added the marketplace
  before, run `/plugin marketplace update counterparts` first, then install again.
- **"Installed twice" is said once.** With both the npm install and the plugin, the plugin
  stands down and said so at the start of every session, which read like an error. It now
  says it at the first session that finds both, then stays quiet; `counterparts doctor`
  still shows it. Nothing about how the two share the memory has changed.
- **Conversation text is kept for less time, and never in a backup.** The text of your
  conversations is deleted 3 days after it is written up and the session has ended (it
  was 7), and is never kept more than 14 days after the session's last activity, written
  up or not. Both can be changed in `claude-code.json`:
  `"retention": {"afterWriteUpDays": 3, "maxDays": 14}`. Daily backups no longer copy it
  at all, so restoring one loses whatever was not yet written up. Backups made before
  this update still hold it until they rotate out, or until you delete them.
- **Delete one kind of data at a time.** `counterparts delete conversation-text`,
  `delete backups` and `delete activity-log` each delete that one kind and nothing else.
  Each shows what it would delete first (for conversation text, how many sessions were
  still waiting to be written up and would be lost) and asks once; `--yes` skips the
  question for a script. The dashboard's Memories page has the same three under
  "Delete data…".
- **The first meeting says where the sidebar is.** In the plugin, the end of the first
  meeting now says the memory sidebar appears on the right once the window is wide
  enough.
- **The sidebar's fox is a little more alive, and calmer about it.** He does small things
  more often (a blink, a flick of his tail tip, an ear twitch, a glance), and flicks his tail
  within a few seconds of the sidebar opening. When something comes to mind he perks up,
  curious, with one ear raised. Left alone, he lies down after 45 seconds and naps after two
  minutes; anything you do gets him up. His small moves no longer make his whole body
  flicker, in the desktop app and in Ghostty or kitty. In iTerm, WezTerm and VS Code he
  now has his intended colours (a warmer orange, a cream chest), and his notepad shows.
- **A clearer hint when the window is too narrow for the sidebar.** The line under the
  prompt now says to widen the window, instead of naming a command that can't open it there.
- **Your words from a session's last turn no longer stay in the database.** Recall keeps a
  few words from your previous message to help with the next one. A session that ended,
  or was closed abruptly, kept its last few words indefinitely. Now they are cleared once
  the session has been quiet for the retention limit (14 days unless you changed it),
  including for sessions from before this update. Backups taken from then on don't
  contain them either.
- **The sidebar looks right in the Claude Desktop app.** It now uses the app's own colours (light or
  dark), has no lines of dashes, wraps its text to the app's font, leaves a blank row between
  items, and draws the "Mechanisms today" bars at a readable size. The fox no longer shows a dark
  edge on the light page and fits a narrower pane.
- **The memory count sits on the sidebar's title row, beside the day** ("1511 memories · day 22",
  shortened when the pane is narrow), in every app, and the search row appears only when search is
  switched on.
- **The sidebar's "quietly available" titles read cleanly.** "Earlier (now [id]): ..." shows as
  "Earlier: ...", "Unsettled - may be out of date, see [id]: ..." as "Unsettled: ...", "Corrected by
  [id]: ..." as "Corrected: ...", and the trailing "(earlier: [id])" and "(corrects [id])" are left
  off; a click on one opens that memory, not the one its note points at.
- **In the Desktop app the avatar is the fox or nothing.** The brain doesn't draw there yet, so the
  avatar row offers animal and off, and a brain chosen in the terminal shows the fox on the Desktop. The
  terminal keeps its brain.
- **Pressing the Counterparts switch in auto mode no longer shows an engine error.** When auto mode
  declines the press, a short note says so and tells you what to ask Claude instead ("pause
  Counterparts here"); the switch stays as it was.

## 0.3.20 — 2026-10-12

New installs from the plugin now remember from the second day. (Plugin first runs and scripted `install --yes` had never set a size limit for the wake, so every session opened on "No briefing has been composed yet"; earlier plugin installs had the same gap, and they are fixed automatically, with no action and no change to your configuration file; the first session after upgrading may still open on that line, and the wake is composed when that session ends.) The first meeting is the heart of this release. A new install now opens with a short, easy conversation where Claude introduces itself, asks one question at a time (all fine to pass), writes up what it learned right there, and ends with "What would you like to work on today?". Nothing interrupts it: no dream starts and the end-of-turn write-up waits, so the first dream comes the next day. Everyday words replace the internal ones: session starts say "Coming up:" and "Might be relevant:", dates read "Oct 11", and the dashboard uses the same words. A brand-new install's first `counterparts doctor` shows no ambers, a plugin install gets a one-line welcome, and the README is honest about what recall by meaning can and cannot find. The sidebar gains onboarding, a small fox, a second theme and the dashboard's store id; its Claude Code memory switch is gone, and the dead read of an A/B file in the home directory is removed. Reminders are no longer spent on a compaction nobody reads, and the wake never drops a section without saying so. No store-format change (store v13, cache v6) and no wiring change: nothing to run after upgrading from 0.3.19, and `counterparts connect` is not needed.

- **The sidebar's first-meeting prompt reads like a sentence.** The line Claude Code shows when the plugin asks Claude to say hello is now "Counterparts is installed. Claude would like to introduce itself."
- **The sidebar's quiet line reads as one phrase.** A fresh save shows as `Stored "title" — ` and as much of what was written as the width allows, cut at a word, instead of `stored: ` before a title that has its own prefix.
- **On the classic screen the sidebar's line suggests `/tui fullscreen`.** Where the pane cannot dock, the dim line under the prompt now says that `/tui fullscreen` shows the memory sidebar; nothing about the setting is changed for you.
- **The first meeting is no longer interrupted.** While you and Claude are getting to know each other, no dream starts and the end-of-turn write-up waits. When the meeting finishes, Claude writes it up right there and tells you in a few lines what it will remember. The first dream comes on your next day, not the first one.
- **The opening asks once.** Claude introduces itself in one line and asks whether you have five minutes in the question dialog only, not in the text as well.
- **Easier questions.** The meeting now asks about the highlight of your week, what you're enjoying working on, what you love about what you do, a good Saturday, and what got you started. One question at a time, at most one follow-up, and "pass" is always fine. It never asks your pronouns. Until you say them, Claude writes about you by name or as "they", in memories, chapters and dreams.
- **The meeting ends with what to do next.** It ends with "What would you like to work on today?" rather than a list of facts. Where your memory lives, what is kept and how to uninstall are given word for word when you ask.
- **Plugin installs are told what to say, not what to type.** The first-run line says to say "no dreams" and no longer gives a `counterparts` command. A dream's summary now says to say "undo that dream", and Claude can undo it through its own tools.
- **The README and the plugin's page say what recall by meaning can and can't find.** The
  small on-device model finds close paraphrases ("my doctor" finds a note about a
  physician), but not a description that never names the thing ("a pet that purrs" for a
  note about your cat). Exact words are strongest, and a short memory matches better than
  one padded with names and details.
- **A brand-new install's first `counterparts doctor` no longer goes amber while the first night run is still working.** On the first day your memory lives past midnight, the Sweep, Sleep, Backfill and Snapshots lines now say in green that the first night run starts today and writes them when it finishes; they turn amber only once a whole earlier day has passed with nothing written.
- **A reminder isn't spent on a session nobody reads.** When Claude compacts a long conversation (or a subagent compacts its own), a reminder due today is no longer said there and marked as told. It waits for the next message you type. The nightly dream run is also no longer handed the day's reminders as quiet hints, so it can't use up the nudges meant for your day.
- **Nothing in the wake disappears without a word.** When the wake is short of room, a section that
  can't fit all its items now always keeps a line saying how many more there are and the ids to open
  them, like a table of contents. Before, that line went in last and only when room was left over, so
  a whole section ("Still open" or "Arriving:") could vanish with no sign. A section that still lists
  something keeps its count right under it. Sections that list nothing fold into one line when they
  must: "More than this wake lists: 3 still open (recall ids: …); 2 on how I work (recall ids: …)". A
  plain reminder due today is still said in full.
- **"Nearby" says how many it left out, when there's room.** The hints the wake picked and then had no
  room for are counted with their ids, in room nothing else wants. They never push out "Last here" or
  another section's items. The rest of the store is still not counted: recall finds it by asking.
- **Doctor tells a step-down from a drop.** A section shown by count is the wake doing its job. A
  memory the wake picked and then left out of every line turns the Wake line red, as a bug to report.
- **The sidebar has a second look.** `/counterparts theme cozy` turns the pane warm (dark walnut, parchment text, leaf green and pumpkin) in every session; `/counterparts theme tron` brings back the black, cyan and amber it has always had, which stays the default.
- **The sidebar's button for a put-off first meeting says what it starts.** It reads "Start the 5-minute intro" (was "Meet your counterpart").
- **The sidebar no longer sounds broken when there is nothing to show.** With the dashboard closed, Mechanisms today says "Counts appear once the dashboard is open (/counterparts:dashboard)", the same for every install; with nothing new yet, the quiet line under the prompt reads "Watching quietly · nothing new yet".
- **Plainer first-week wording.** The privacy answer, the first-meeting style notes, the daily tidy-up line, the day-one health check, `counterparts --help` and the README now say things in everyday words. The style notes use your name (or "They") instead of "the owner", and the privacy answer spells out exactly how long session text is kept.
- **Dates read like dates.** The "Yesterday" and "Last here" lines at the start of a session say "Oct 11" instead of "10-11", say "2 sessions in other projects" instead of "chapters from 2 sessions in other directories", and no longer count chapters.
- **A friendlier first day.** Before a first page and identity exist, the assistant says "We've only just met" and "Still forming: I write this page after a few sessions". The session-start headings "Arriving:" and "Nearby, if it helps:" are now "Coming up:" and "Might be relevant:".
- **README.** Says the "who I am, who you are" opening arrives after the first few sessions, and that Windows is not yet supported.
- **The dashboard uses the same words as the session start.** Where the dashboard said "Arriving" and "memories nearby", it now says "Coming up" and "Might be relevant", the headings a session opens with. "Lived day 12" is now "day 12 of use", as the health check says it, and "the owner" is "you". Places your sessions ran are "projects", not "directories".
- **Clearer count lines at the session start.** When there's no room to list everything, the count line now says "3 more coming up" or "2 more might be relevant" rather than "arriving" or "nearby".
- **Status shows a readable date.** The opening line of `counterparts dashboard status` says "I have had 19 days of use — the latest Oct 11" in place of "I have lived 19 days — the last of them 2026-10-11".
- **Claude's first hello says the memory grows with you.** The first meeting's introduction now ends "so I can carry what matters from one session to the next, and grow along with you." When the sidebar's "Meet your new counterpart." starts the meeting, Claude reads it as the meeting and opens with that introduction.
- **A one-line welcome.** A new plugin install's first session now says "Counterparts is set up: a memory that stays on this computer, in ~/.counterparts. (Daily tidy-up, called dreaming, is on; say "no dreams" to turn it off.)" instead of three lines.
- **The dashboard says which memory it shows.** `GET /api/whoami` returns a short store id and the version, and `/api/onboarding` carries the same id. Each session start names the same id for the sidebar, so with two memories on one computer the sidebar can tell whether the dashboard on its port is the right one. The id never contains the folder's path.
- **A small fox now lives at the top of the sidebar.** Most of the time it sits still. Every so often it blinks, glances around, flicks an ear or swishes its tail, and after a few quiet minutes it curls up for a nap until your next message. It also shows what your memory is doing: it perks up with a spark when something comes to mind, writes on a notepad when a memory is saved, waves during your first meeting, and sleeps with a dream beside it while a dream runs.
- **The fox is drawn as finely as your terminal allows.** You get a full picture in kitty and Ghostty, fine block characters in iTerm2, WezTerm and VS Code, and half-blocks everywhere else. In the desktop app it is a drawing. `/counterparts avatar detail auto|images|fine|basic` picks one yourself, and `/counterparts avatar brain|animal|off` switches between the fox, the brain and no avatar. If you chose the brain before, you keep it.
- **"Start the 5-minute intro" starts the intro in any session.** The button now runs `/counterparts:meet`, so Claude knows what you asked for, even in a session days after you put the meeting off.
- **The sidebar starts the dashboard for you.** When the dashboard isn't running, the Mechanisms section says "Start the dashboard to see stats here", and clicking it runs `/counterparts:dashboard`.
- **The sidebar never shows another memory's numbers.** If the dashboard on your machine belongs to a different memory store (a trial store, say), the sidebar shows "This dashboard belongs to another memory." in place of its counts.
- **The sidebar's search box is hidden for now.** In some terminals it couldn't be clicked into. It will come back once that is fixed. Ask Claude to recall things in the meantime.
- **The sidebar no longer offers to turn off Claude Code's own memory.** The opt-in "Claude memory" switch is gone, along with the `COUNTERPARTS_SIDEBAR_CC_MEMORY` setting that showed it. If you had turned Claude Code's memory off with it, your MEMORY.md files and Claude Code's memory instructions come back from your next session.
- **Counterparts no longer reads a file outside its own directories.** The parallel run's
  switch, which could read an A/B assignment file in your home directory when a `parallel`
  setting was turned on, is gone; a configuration that still has a `parallel` key keeps
  working and the key is ignored.
- **New installs from the plugin now remember from the next session on.** An install made by the plugin's first run, or by `counterparts install` from a script, never set a size limit for the wake. With no limit, the briefing was never composed, so every session opened with "No briefing has been composed yet" even after days of use. Your memories were still saved, and recall still found them. Every Claude Code install now sets the same 9,000-byte limit the terminal install always set. An install made before this, without the setting, now uses 9,000 too, without any action from you; your configuration file is not changed. The first session after upgrading may still open on that line: the wake is composed when that session ends. `counterparts doctor`'s Config line says which limit is in use and whether it is the default.

## 0.3.19 — 2026-10-12

Reminders now arrive. A reminder due today stays under "Arriving:" in the wake all day, the near ones come first when a session starts, a reminder is no longer counted as told to a message nobody typed (an agent's hand-back or a task notification), and a memory that reads like a reminder but has no date now says so. Counterparts also reads far less of Claude Code's own files: the nightly run no longer scans `~/.claude/projects`, and the wake-arrival check is off unless you ask for it, which is what the plugin directory asked for. Underneath: the core can change (a kept promise can retire, a declared change moves it in about three days), the night folds memories that belong together and writes up everything it was owed, cards for people and projects are born at last, and the biggest source files are split so the plugin bundle fits the directory's file limit. No store-format change (store v13, cache v6), so there is no migration, and nothing to run after upgrading from 0.3.18.

- **The core can change now.** A core memory used to be write-once in practice: a kept promise could never
  retire the promise. A change you declare at one now counts at full daily weight, so it moves in about three
  days of saying so, and a plan the core held (with a status or a date) leaves it at once when a memory says it
  is done. Either can be undone.
- **A moved reminder's old memory steps back.** When a reminder moves to a newer memory, the one it left is
  marked as the earlier one and fades, instead of staying as current with its future-tense words. The few
  older ones get the same once.
- **One record for every "this replaces that".** A dream's merge, a settle, a write that updates a memory, the
  core's slow change and a moved reminder now all leave the same record and the same undo, and a settle over a
  memory with a date still to come carries the reminder to the newer one. A dream's merge keeps its originals
  as faded earlier versions behind the merged memory (hidden from what comes up on its own) until they fade
  out, instead of putting them away, and one original can be brought back on its own. A corrected memory hands
  its links to the one that holds.
- **"Done" ends a reminder.** A memory that says something is done no longer takes over the reminder of the
  plan it finishes, so it does not remind you on the day of something already done. The dashboard counts what was noticed (merges, newer states found) apart from what
  was declared, so nothing shows under both.
- **Earlier versions say so in more places.** A "meaning" answer marks an earlier moment with the memory that
  holds now, and a newer memory reached only through a link now stands in for its earlier version instead of
  showing beside it.
- **Cards for the people and projects you talk about are born at last.** A card used to be
  born only when a memory's title was exactly a name, which almost never happens, so a store
  in daily use for weeks had one card: yours. Now, once a day at the end of a session, the
  names your memories keep saying (in at least 3 memories on at least 2 days) get a card, ten
  a day at most, the most-said first. Capitalized words that are also ordinary words, and days
  and months, don't. A new card links every memory that names it, and a question by that name
  reads those links.
- **A card no longer shows up as a memory.** A newborn card holds only its name, so it isn't
  shown in a turn's recall or among the results of a question by name; the memories it links
  are.
- **A card you remove stays removed.** Removing a person's or project's card no longer lets
  the nightly count of names give it a new card from the same memories.
- **What keeps coming back can become core.** The slow road into the core asked for five separate days of use
  over three weeks, and nothing ever made it. Now it counts a memory together with its earlier and later states:
  used, cited in a reflection, or written about again, on four days, in three sessions, over a week, within the
  last month, as long as the memory itself was used. The newest state is the one that crosses.
- **The core is about me and us.** A memory about you alone, a fact, or a plan no longer becomes core. The ones
  already there that this moves out are not dropped: they show as "being reconsidered", in the wake's Still open
  list and on the dashboard's Self page, and stay core until one of us decides.
- **Nothing leaves the core without a decision.** A core memory that stops coming back for 60 lived days is
  reconsidered too, never dropped on its own. You keep one with `counterparts core --reaffirm <id> --reason "…"` or send
  it back with `--demote`. I can do the same, awake (`remember` with `core`) or when I reflect, and a flag lifts
  itself when its reason goes away (say a memory is re-marked as about us).
- **The night folds what belongs together.** When several memories are parts of one event or one stretch
  of work (a day's merges, a release, one book), the dream can now fold them into one memory that says what
  they add up to. The fold starts as strong as its strongest part, and the parts stay, marked earlier under it,
  at half their strength, so recall leads with the fold and the parts are there when you ask for detail.
  Readings, strongly felt memories about you or someone, and the core are never faded by a fold. At most five folds a night; any past that
  are counted and said in the morning line.
- **A correction reaches the summary.** When a memory a fold was made from is corrected, the fold is flagged
  beside the correction as possibly out of date, so it gets read again instead of carrying the old claim.
- **A personal fold can become core the ordinary way.** A fold is about you or about us only when most of its
  parts are. Once folded, what comes back counts toward the slow road into the core: the fold's own uses and
  its parts' later uses, across sessions and days. Its parts' history from before the fold does not.
- **A newer settle no longer stands an outdated memory back up.** Settling "B replaces A" after "C replaces B"
  used to make B current again over C. Now a settle speaks only about the two memories it names, and B stays
  earlier under C. To make B current again, settle B over C: that reorders the pair.
- **A catch-up no longer re-reads what a session already wrote up.** A long session that wrote its own
  chapters as it went left parts whose every word was already written up, and a catch-up handed each one to a
  reader anyway, about 24 KB at a time, only for it to answer "nothing new" in two seconds. Those parts are now
  passed over without a reader and cost a batch nothing, and the run's summary says how many there were
  ("16 parts written, 11 of them already written up in their own session"). On the first live catch-up's
  biggest session that is one child instead of three, with about the same memories kept.
- **A catch-up's "nothing worth keeping" says why.** In the nightly run or `counterparts catch-up`, an empty
  answer for a part that holds words not yet written up now needs a one-line reason; without one the part is
  not counted as written, stays owed for the next run, and doctor and `counterparts coverage` say how many
  parts were left unread. A live session's empty answer is unchanged.
- **`counterparts catch-up --reowe <run>`.** Owes again the parts a named run closed with nothing kept, when
  their words were not yet written up. It prints the plan first, then asks for the run's id typed back
  (`--yes` skips that, `--dry-run` stops at the plan), and refuses by name what it cannot do: a session the
  run went on to write up, parts after them that brought memories back, or words no longer kept. It reads the
  run from the log, which keeps a week.
- **A note no longer marks the whole session as written up.** A note written mid-session used to count everything
  said before it as written up, so one short note could leave hours of conversation that nothing ever wrote
  down. Now a note covers only the turn it was written in; the rest waits for the session's own write-up, a
  later session, or the night's catch-up, and the end-of-session ask still comes when it is due.
- **`counterparts coverage` agrees with the catch-up and doctor about who owes.** A small stretch from a session
  that was not a person's (`claude -p`, the Agent SDK) is listed as left to lapse, not as owed, and the line about
  parts a catch-up left unread shows only for today or for the date that run was on.
- **The night picks what to dream by what it is worth and how close it is to fading.** The dream used to read
  only the newest 2,000 not-yet-dreamed memories and keep each one waiting for at most a week. Now it reads all of
  them and ranks them by value (how much a memory mattered, how strongly it was felt, whether it is dated or on
  my mind) times how weakly it is held on its own forgetting curve. A memory waits as long as it is still within
  reach, however old, and one that fades below reach before a dream gets to it is counted and said, not dropped
  silently. The night's budget is the same as before.
- **A fold the night had no room for comes back.** When a night has already made its five folds, the parts of
  the next fold are carried to the next night, together and first in line, so it can be made then. Parts a fold
  would not fade (readings, strongly felt memories, dated ones, the core) are not carried.
- **A reminder due today stays under "Arriving:" all day.** A dated item that had already come up twice in
  conversation in the days before, or had come up once earlier the same day, dropped out of the wake's
  "Arriving:" list, sometimes on the very day it was due. A plain reminder told to the first session of its
  day also dropped out, even when that "session" was an agent's message at midnight that nobody read. Now
  the list keeps a dated item until its day is behind it. How often a reminder is raised mid-conversation is
  unchanged.
- **"Arriving:" no longer goes silent.** When a long self page left room for no dated line, the wake said
  nothing at all about what was arriving. Now it always gives the one-line count with the ids
  (`Arriving: 7 — no room to list them in this wake`), taking that room from "Work here", the Yesterday
  line's titles and the handoffs. Doctor's Wake line now counts these as renders of the wake, and its advice
  says what actually gives way.
- **A reminder written without a date now says so.** When a memory reads like a reminder ("remind", "don't forget", "follow up", "check back" beside a date such as "Oct 14", a weekday or "tomorrow") but is stored with no `eventDate`, the `remember` and `session_end` answers carry a one-line `reminderHint`: it will never come back on a date, and revising it with an `eventDate` makes it fire. The date is never guessed from the text and the write is never refused.
- **Fewer reads of Claude Code's own files.** The nightly run no longer looks through `~/.claude/projects` for
  its own background session's transcript: it reads what that session printed as it ran, and doctor's Tool
  results line says whether that output was read. Claude Code's compaction summaries, skill bodies, hook
  feedback and other lines it writes for itself are no longer kept with a session's words; a message another
  session sent to this one still is.
- **The wake-arrival check is off by default.** It read the start of the session's transcript only to confirm
  the wake arrived whole. Set `COUNTERPARTS_WAKE_CHECK=1` in Claude Code's environment to turn it back on;
  doctor's Wake line names the setting when no wake was checked.
- **A reminder is no longer "told" to a message nobody read.** When an agent's hand-back, a task
  notification or another session's message started a turn, a plain reminder due that day was said
  there and counted as told. Now it waits for the next message you type. The same goes for the
  morning's dream line and share.
- **Dated items due in the next few days come first when a session starts.** At session start, the
  "Arriving:" lines due today through three days ahead are listed first and take room before "Last
  here", "Last said here", "Today, elsewhere" and the older handoffs. The newest handoff always keeps
  its place.
- **A quiet dated item that already came up leaves after its day.** One that had been raised twice in
  the days before stayed under "Arriving:" for a week as "was due". Now it leaves once its day is past.

## 0.3.18 — 2026-10-11

A new install now starts with a first meeting: in its first session Counterparts offers,
once, to take about five minutes to get to know each other (where memory is on, what you're
working on, how you like to be talked to), and keeps each answer as an ordinary memory; the
plugin's sidebar opens that conversation itself, and dreaming is on for new installs. The
plugin is ready for Anthropic's plugin directory: Bun no longer fetches anything on its own,
`/counterparts:dashboard`, `/counterparts:meet` and `/counterparts:uninstall` work without a
`counterparts` command, and doctor's fixes fit how you installed. Older memories with no
salience of their own now read at today's default for what they are about, so memories about
you or the two of us written before your 0.3.17 upgrade come back into reach. The nightly run writes up every
session still owed (`counterparts catch-up` does it on demand) and reflects in a session of
its own, a memory that replaces another comes up in its place, and `counterparts uninstall`
offers to delete your memory, at a terminal, behind a typed phrase. **Nothing to run after
upgrading from 0.3.17**: the hooks, the memory server's registration and Claude Desktop's
entry are the same as 0.3.17's, and an existing memory keeps its dreaming setting and is
never offered the first meeting. **No store-format change** (still v13, and the search cache
v6): nothing is copied or upgraded, and 0.3.17 opens the same store. To go back to 0.3.17,
don't run `counterparts rollback`: it undoes a format upgrade, and within 14 days of 0.3.17's
it would offer to put back the copy taken before it, without everything remembered since.
Run `counterparts disconnect`, reinstall 0.3.17, then `counterparts connect`.

The first meeting (#419, #416, #424, #426, #393).

- **A first meeting, on every install.** A new install's first session offers, once and
  at the end of a reply, to take about five minutes to get to know each other: where memory
  is on (every folder, or just this one, unless a folder was already set), what you're working on, something you've loved,
  how you like to be talked to (straight to it, think it through with me, friendly and easy,
  or like a character you name) and a few more, each one skippable. Each answer is kept as
  an ordinary memory marked as from onboarding, a style becomes a few preferences that keep
  honest pushback, and the next session may bring one of them back on its own. "Later"
  offers it again another day (the offer comes on three days at most); Claude's new `meet` tool starts it any time. A memory that
  already existed is never offered it.
- **The sidebar starts the first meeting.** In the first session after an install, Claude
  speaks first ("Counterparts is installed. Say hello and introduce yourself.", shown as sent
  by the plugin), once per install, never in a `-p` run, in a folder that is paused or off,
  or after you've typed. If you put the meeting off, a **Meet your counterpart** row at the
  top of the sidebar starts it when you're ready.
- **`/counterparts:meet` starts the first meeting any time.** For a plugin install, the short getting-to-know-you conversation can be started with this command as well as with the sidebar's "Meet your counterpart" button, so someone in the quiet view, or past the first days' offers, still has a way in. It asks the memory server's `meet` tool for the meeting and runs nothing else.
- **Dreaming is on for new installs.** Once a day the first session starts a short
  background run that goes over what was saved, and the install, the plugin's first-run line
  and `counterparts doctor` say so and how to turn it off ("no dreams", or
  `counterparts dream --setting off`). An existing memory keeps its setting.
- **`counterparts start-fresh` begins with a first meeting**, and `--undo` brings back the
  parked memory as it was.
- **A new person's first day gets written up even with only a few memories.** With dreaming
  on its own, the nightly run used to start only when there was enough new to dream on, so
  someone who skipped the first meeting and saved one or two memories got no run on day 2,
  and their first day's conversations were never written up. Now the run also starts when
  sessions from an earlier day still owe a write-up: it writes them up quietly in the
  background and skips the dream, and `counterparts doctor` says "the catch-up alone" rather
  than a failed dream. Dreaming `ask` and `off` work as before.
- **A new install's doctor has no puzzling amber before the first session.** The Vectors line
  read amber, about embedding "per boundary", until the first session ended. Before then it
  is green and says the search by meaning builds after your first session; on a store that
  has had sessions, a real shortfall is still amber.

The plugin, ready for Anthropic's directory (#396, #394, #399, #416).

- **Bun no longer fetches the embedding table on its own.** When a plugin install's
  packages didn't install (the package manager its lockfile names wasn't on the PATH,
  Claude Code's 60-second limit, offline), Bun used to download the table from the npm registry the first time it was
  needed, at whatever version was newest, without saying so. Now nothing is fetched: recall
  matches on words, and `/counterparts:doctor` says the table is missing. npm and Bun
  installs of the package are unaffected.
- **Doctor's fixes fit how you installed.** When the model table is missing or damaged, or
  the search cache came from a newer build, doctor used to say `bun add -g …` even on a
  Claude Code plugin install, which may have no bun at all. A plugin install now gets
  `/plugin → Installed → counterparts → Update now` (or uninstall and install it again); the npm install keeps
  its `bun add -g` command; and where doctor can't tell which it is, it names both.
- **Plugin installs can start the dashboard: `/counterparts:dashboard`.** A plugin install
  has no `counterparts` command, so the sidebar's "start it with `counterparts dashboard`"
  couldn't work there. The new command starts the same dashboard from the plugin, in the
  background, until the session ends. With the dashboard down, the sidebar names the way
  that works for your install: `counterparts dashboard` for the npm install,
  `/counterparts:dashboard` for the plugin.
- **The sidebar finds a dashboard on another port.** When `COUNTERPARTS_DASHBOARD_PORT` is
  set, the sidebar reads and links to that port, as the dashboard itself does, instead of
  assuming 4747.
- **The sidebar's Counterparts switch has three positions: on · paused · off.** Paused and
  off each ask first and hold for every session in that folder; on resumes a pause at once,
  and turns a folder you set off back on after one confirmation ("Nothing from while it was
  off was kept."). It stays as careful as before: a state it couldn't read is never shown
  as on, and it changes only a folder with a setting of its own. A folder that is off or
  paused because a folder above it is, it explains, naming that folder, and leaves alone.
- **The "Claude memory" switch is hidden unless you ask for it.** It turns Claude Code's
  own memory (MEMORY.md) on and off, which most people don't need beside Counterparts. If
  you had already turned Claude Code's memory off, you keep the switch. To show it anyway,
  start Claude Code with `COUNTERPARTS_SIDEBAR_CC_MEMORY=1` in the environment (for
  example `export COUNTERPARTS_SIDEBAR_CC_MEMORY=1` in your shell profile). What it does
  when shown is unchanged.

Uninstalling (#414, #421, #425).

- **`counterparts uninstall` asks whether to delete your memory too.** Once Claude Code is
  disconnected, at a terminal, it lists every path that would go (the store, its snapshots,
  the configuration) with its size, says what it leaves (Claude Code's own files), and asks
  "Also delete all memories and related data? This can't be undone. [y/N]". Enter keeps your
  memory. A yes asks you to type `DELETE MEMORIES` before anything is deleted. It isn't asked
  from a pipe, with `--yes`, or with the new `--keep-memories`, and isn't offered while a
  Claude Code session, the dashboard or the worker has the memory open.
- **`--delete-memories` also waits for open sessions.** It now refuses while a Claude Code
  session's hooks ran on the store in the last ten minutes, or a memory server is recorded
  as running on it, not only while one shows up in the process list.
- **`counterparts uninstall --json`, for the plugin's own command.** On its own it prints
  the plan as one JSON object and changes nothing: what a delete would remove and leave, the
  count, and whether it can go ahead now. With `--keep-memories` it uninstalls and keeps your
  memory. It never deletes: that is always typed by you, at a terminal.
- **Uninstall's last lines fit a plugin install.** Run through the plugin, they name the
  plugin's own command line and Claude Code's `/plugin` to remove it, not `bun remove -g`.
- **`/counterparts:uninstall`, for a plugin install.** It shows what an uninstall would do,
  then asks whether to keep your memories or delete them too. Keep disconnects Counterparts
  and leaves your memories where they are; then you remove the plugin from `/plugin`. Delete
  runs nothing: it has you disable the plugin first (so it doesn't set itself up again when
  Claude Code next opens), then gives you the one command to type in a terminal with Claude
  Code closed, where you confirm the delete yourself. Claude can't delete your memories from inside a session.
- **Uninstalling with the plugin no longer leaves an empty memory folder behind.** After
  `uninstall` deletes or sets aside your memories, a plugin install is now told to remove the
  plugin right there in the terminal (`claude plugin uninstall …`), before opening Claude Code
  again. Opening Claude Code first let the still-enabled plugin set Counterparts up again, with
  a new, empty memory folder that stayed after the plugin was gone. If you have both the npm
  install and the plugin, it now names the plugin too.

Writing up what was said, at night (#401, #407, #413).

- **The nightly run catches up on everything owed.** Sessions that ended before they were
  written up used to wait for a new session in the same folder, or for the nightly run,
  which took at most four of them a night. The nightly run now writes up all of them,
  oldest first, in short batches, with a ceiling of 100 parts and an hour a night against
  runaway cost. What it leaves stays owed for the next night.
- **The nightly run's catch-up stops at 100 parts.** A typical morning owes 20 to 40 parts
  and clears in one night; a heavy day takes two, and what the night leaves stays owed for
  the next one. `counterparts catch-up`, which you run on purpose, still takes up to 400
  parts. Both still stop at an hour.
- **`counterparts catch-up` does it now.** It writes up every ended session that is still
  owed, through the same windowless `claude -p` the nightly run uses, while your other
  sessions stay open. It prints each batch, then how many sessions it caught up and how many
  sessions and parts are left. It uses your Claude subscription like any session.
- **New sessions no longer write up other sessions at the start.** With dreaming on `auto`,
  a new session isn't pointed at an older session's words any more; the nightly run and the
  command do that work. Your sessions' own write-ups are unchanged. With dreaming on `ask` or
  `off`, no nightly run happens, so the pointer stays.
- **Doctor says how far a catch-up got.** Its Catch-up line (it was Write-ups) and its
  Nightly run line count the parts written and the parts still owed. On 10-11, "wrote up 0 of
  1" was shown for a night that wrote 5 of a session's 17 parts. When the night has caught
  up, the next session is told in one line.
- **A nightly run cut off by an update says so.** If an install migrates the store while the
  nightly run is going, the run is recorded as unreadable after an update mid-run. It used
  to say the run had used none of its tools.
- **The nightly reflection starts with a fresh mind.** The background run now runs in two
  parts, one after the other: the page writer and the dream, then the reflection in a
  session of its own, which reads tonight's dream from memory instead of carrying the whole
  dream in its context, so a night needs far less room at its peak. If the dream fails or
  has nothing to do, the reflection still runs on the last few days. `counterparts dream
  --list` and doctor say which parts ran, as before.

What a memory is about, and how long it lasts (#395, #398, #400, #403).

- **Older memories read at today's defaults, the same as new ones.** A memory written before
  the upgrade with no salience of its own was given the old flat default, so a memory about
  you or us from the last few days faded within days, while the same memory written today
  starts higher and lasts weeks. It now reads at today's default for what it is about, higher
  or lower: about you or us 0.40, a finished piece of work 0.20. A salience someone actually
  set still reads as it did. Nothing is rewritten; `counterparts claims-era` and doctor's "Old
  claims" line say how many read lower and how many higher, and `--off` reads every one as
  stored again.
- **A merged memory keeps what it was about.** When a dream merges near-copies, the merged
  memory now takes what its strongest original was about, and a memory about you, us or me is
  never turned into a work one by merging it with one. It also fades the way its originals did:
  a memory written before the upgrade is still read at today's default after a merge, instead
  of starting over at the claim the old build gave it. `counterparts claims-era --off` reads it
  as stored, the same as the rest.
- **A revised memory keeps what it was about.** When you revise a memory (`updates`) without
  saying what the new one is about, it now takes the mark of the memory it revises, and counts
  for as much: a memory about you or the two of us, revised without restating `about`, stays
  yours and keeps its higher starting weight instead of dropping to the unmarked one. Saying
  `about` on the revision still wins.
- **A dream's pattern keeps what it is about.** A pattern a dream draws from memories about you
  or the two of us is now marked so, like the memories it came from, instead of coming out
  unmarked and counted as one folder's project work. It still starts low and rises only by
  coming back in your sessions.

What replaces what (#420, #408, #422).

- **A newer version of something is noticed without being named.** When a memory you write reads
  as the newer state of a recent one (the same release, a plan now done, the latest count), the
  older is marked as possibly out of date and faded a little, and the write says so; settle it
  then, or the night's dream confirms it or says they are two different things. Dated reminders,
  readings and core memories are never proposed.
- **What holds now comes up in place of what it replaced.** When recall reaches a memory a later
  one changed, it shows the later one, which names the earlier; the two no longer show side by
  side with the old one first.
- **A memory a later one changed is marked wherever it is listed.** When you write a memory,
  the close existing memories it comes back with no longer show an older version by its bare
  title: it reads `earlier (now mem_…)`, naming the one that holds now, or is left off when
  that one is already in view. Dreams and reflections see the same mark, and a reminder a
  later memory replaced no longer shows on the dream's "coming up".
- **"Earlier (now …)" names the latest version.** When a memory was changed and then
  changed again, recall's label points at the newest one, not the one in between, and a
  memory a later settle put back in place no longer reads as earlier.
- **Facts answers name the memory that holds now.** When a facts-mode `recall` shows an
  earlier version on its own, its "earlier — now …" line names the end of the chain (on
  A, then B, then C, it says C), the same memory recall's other labels and a write's
  neighbours name. An earlier version that a newer settle re-affirmed reads as current.
- **Updating a removed memory no longer fails the write.** A `remember` whose `updates`
  named a memory you had removed used to fail outright, and the new memory was lost with
  it. Now the new memory is stored on its own, unlinked, and the reply says the memory it
  named was removed. It is never attached to a similar memory in the removed one's place.
- **A memory's weight follows how it was last felt.** A later feeling recorded about a memory
  (awake, in a dream or in a reflection) is what its weight reads now, so a hurt that has been
  talked through can soften; the first feeling stays on record. Settling over a felt memory asks
  how it sits now.
- **Fewer wrong settles.** A reading is no longer faded by a fact that shares its topic (the two
  are kept side by side), a reminder still to come can't be settled over without the newer memory
  carrying it, and the check on a write's `updates` now measures how close is close in your own
  store. A settle closes the other open questions about the memory it moves, and a question left
  open for a week is asked again once.

Reminders (#393, #411).

- **A plain reminder keeps its place under "Arriving:".** The wake lists two arriving items,
  and two quiet ones due sooner could take both lines from a reminder you asked to be told
  about. Arriving now lists plain reminders first, then the nearest dates; whatever doesn't
  fit is still named in the "more arriving" line.
- **A reminder whose day you missed is still said, once.** If a reminder marked plain falls on
  a day you don't open a session (or no session that day had room for it), the next session
  within the week after says it once, with the day it was for: "This was for Mon 12 Oct 2026:
  pay your taxes". It is never said twice, and never after that week.
- **A reminder you've dealt with stops coming back.** When a session says it drew on a dated
  memory (`drewOn`), that memory stops coming back as a footnote for that date. A reminder
  marked plain is still said on its day.
- **The dashboard shows repeating dates.** The Mechanisms panel's "waiting" list now includes
  birthdays and other repeating dates, at their next occurrence ("every May 14").

Association (#423).

- **What you drew on together is linked.** The memories one `drewOn` names together each get a
  link to the others, as strong as two memories opened in the same reply.
- **A note is faintly linked to what was in mind.** A memory noted mid-conversation gets a faint
  link to the memories recall showed on that same turn. Memories written up at a session's end
  don't, since what was on screen then isn't what each of them was about. The link fades in about
  a month unless using them together strengthens it, and it never pushes out a link use made.
- **Dreams lay faint trails.** When a dream opens, each new memory it is shown is faintly linked
  to the older memories shown beside it. No model call; it is not one of the dream's changes, so
  undoing a dream leaves it.
- **Fewer dead links.** Links to a chapter copy that regrew, or to the originals a dream merged,
  are cleared once they've been handed on; undoing a dream's merge hands them back. Memories that
  faded keep their links, so one that comes back keeps them too. Temporal neighbours link one
  step apart now, not two.
- **Association says what it did.** The dashboard counts links laid, not rows rewritten, and a
  second number: memories a link brought to mind. Once a store has a couple of weeks behind it,
  Association shows amber when links were laid but none brought anything to mind that week; a new
  store shows it waiting instead.

The wake, recall and chapters (#392, #405, #404, #409, #415).

- **"Last said here."** A new session in a folder now gets one line pointing at the last
  exchange there: when, which session, and the first few words of the last message that
  session got, such as `Last said here, 18:42 (session 3fa9c1d2): "ok now let's fix the reserve…" —
  recall "last exchange"`. It comes from the most recent other session in the same folder,
  within about a day, and never from another folder. Asking `recall` for the handle
  `last exchange` returns both messages, the last message there and the assistant's last reply,
  with their times, each cut at a sentence. The end-of-session ask and its answer, text the host
  added (reminders, task notifications, subagent reports, skills, slash commands) and tool-only
  turns are skipped; text the host adds with no mark of its own (a coordinator's message) can
  still read as a message, so neither the line nor the handle says who sent it. It is read only
  from what Counterparts already captured in that
  folder, and never stored, and only in your own sessions: an observer folder, or a
  session that is not yours, gets no line and no answer. A session that was killed after you typed and before it
  finished replying is named by the last exchange it did finish. The line sits beside "Last
  here" and the handoffs, and is the first of them to give way. Dated items and the page
  always come first.
- **Recall shows the order of things said on the same day.** When two or more facts in one
  answer happened on the same day and were learned on the same day, each says the time it was
  learned (`learned 05-25 09:52`), so two updates from one day no longer read as a tie. A lone
  result, or results on different days, look as before.
- **Chapters ask for the day's details.** A chapter is now asked to be a diary of what happened, in order and in detail: what was said, what was decided and why, what went wrong, with a list or a pasted text kept word for word when it matters, and without what the repo or the logs already hold. The lessons and patterns go to the nightly reflection, which now says so.
- **A list or table you care about is kept word for word in the memory.** When a list, a table or a
  pasted text matters in its specifics, the assistant is now asked to keep it whole in the memory's
  own words rather than summarize it, with what it is, whose and when in the title and first line
  so it can be found. Asking for facts says when a memory holds one ("a list, 100 items; read whole
  by id"). A trial, to be looked at again after a few days.
- **Less room spent on tools and resumes.** The memory tools' descriptions are shorter
  (`session_end` about 21 KB to 15.5 KB as loaded, `remember` 19.6 to 16.2) and keep every
  rule that changes a call. A session you resume the same day gets one line pointing at the
  wake already above it, instead of a second wake of up to about 9 KB; after a compaction,
  on a later day, after `/clear` or in a fork, the full wake comes as before.

## 0.3.17 — 2026-10-11

The plugin's sidebar shows what memory is doing in 35 columns: what came to mind for your
last message, what was quietly offered, what this session saved, which mechanisms fired
today, and last night's dream. Forgetting now changes what comes to mind: each memory fades
on its own curve, slower the more it mattered, was felt or was used, and one that falls
below reach stops coming up on its own, though asking still finds it, labelled faded. One
under the floor for 14 lived days is archived, never deleted. Memories written before this
version are read at the defaults for what they are about (`counterparts claims-era` turns
that off). Claude's in-the-moment tool is `remember` now (`note` still works), the wake is
put together when a session starts and names the other folders worked in today, and
`counterparts rollback` is the way back. **Nothing to run after upgrading from 0.3.16**:
the hooks, the memory server's registration and Claude Desktop's entry are the same as
0.3.16's (coming from 0.3.14 or earlier, see those versions' notes on `counterparts
connect`). If your Claude Code settings allow `mcp__counterparts__note`, you'll be asked
once to allow `mcp__counterparts__remember`. **The store's format changes (v12 to v13, and
the search cache v5 to v6)**: the first open after the upgrade copies your memory to
`snapshots/…-pre-migration-v12-to-v13` and upgrades it. 0.3.16 refuses the upgraded store,
and a memory server still running 0.3.16 answers "Counterparts was updated" until it is
reconnected (`/mcp`) or restarted, so close your sessions, quit Claude Desktop and stop the
dashboard before installing. To go back to 0.3.16, run `counterparts rollback` while 0.3.17
is still installed, then QUICKSTART's "Going back to an earlier version": `counterparts
disconnect`, the 0.3.16 reinstall, then `counterparts connect`.

The sidebar mod, v0.2 (#375).

- **The sidebar shows what memory is doing, in 35 columns.** A small brain beside the
  title (click COUNTERPARTS for the dashboard), the day, the count and a search box; then
  **Memories**, what was said to Claude in full for your last message, and
  **Subconscious**, the titles it was quietly given (`↗ opened` on one it looked up);
  **Saved this session**, newest first; **Mechanisms today**, how many times each of the
  twelve fired today, as bars (a click on one lists what its firings were about: the
  memories that came to mind, what faded, what was merged, never bare counts); and **Last
  Dream**, its first sentence (a click opens more of the dream). Each item takes up to
  three lines, and when they don't all fit, fewer show. A click opens any item in place,
  and again closes it; a long one shows 20 lines and ends with **more**, which opens that
  memory on the dashboard (the dashboard now opens one memory by `#memories?id=`). Dates
  in titles read short ("Oct 9"; today's are dropped). A click on a section's heading
  gives it the room. Three rows of switches at the bottom: Counterparts in this folder
  and Claude Code's own memory (each as safe as before: a pause still asks first, and an
  unknown state is never shown as on), the view, and the brain. On a laptop screen the
  sections fold to fit, each keeping its heading.
- **Closed, it says the newest thing in one line.** `/counterparts quiet` (or the pane's
  ✕) shows it dim at the end of the line under the prompt, as in "remembered: …", "stored:
  …" or "dreamed: …", always ending with "· /counterparts opens it". The amber status line
  is gone except to warn that a folder is paused or off, and clearing it gives the row
  back. `/counterparts brain turning|still|off` (or the footer) sets the brain: turning
  sways gently, still lights only when something fires, off leaves it out. A view or brain
  you set before carries over; v0.1's "full" opens the sidebar, its "quiet" and "hidden"
  are quiet.
- **The dashboard counts each mechanism's firings today.** `/api/mechanisms` carries
  `firedToday` on every mechanism: how many times it fired on today's date, counting
  rows rather than amounts, and one dream once. With a dashboard from before this
  release the sidebar counts them itself from the activity feed.

Forgetting (#372, #377, #379, #385, #386).

- **Forgetting now changes what comes to mind (store v13).** Each memory fades on its own
  curve: steep at first and flat later, slower the more it mattered, the more it was felt,
  used or came back. A routine note leaves the working layer in about two days; a felt
  reading lasts months; a strong fact about a year. Under a line ("below reach") a memory
  stops coming up on its own — in turns, as a pointer from a link, or in the wake's work
  lines — but asking for it still finds it, labelled faded, and
  using it, opening it or a dream replaying it brings it back. A memory that has sat under
  the floor for 14 lived days (was 90) is archived — never deleted, still readable by id.
  A reminder is held at full strength until its date and the week after, then fades on its own curve as if it had
  never been held (so a routine one written weeks before its date is archived that night —
  never deleted, still readable by id); a repeating date is held
  around each time it comes round. Chapters, their copies and live handoffs are never let
  go. A feeling now counts once for how high a memory stands and once for how slowly it
  fades, and softens from the day it was recorded. The nightly pass reads only the
  memories whose standing changes that day. The dashboard counts "below reach now" and
  "exited" apart. Skills and places now count their salience as fully as any other memory
  (they counted it at 0.4, which left a quiet skill out of reach from the day it was written).
  The band-symmetry check now warns only when memories climb with nothing behind it; fading
  down a band is the curve working. The store upgrades to v13 on the first open, after taking a copy; a
  build from before refuses the upgraded store, and the copy is the way back. These are
  lightly held decisions; they are listed in `docs/IMPROVEMENTS.md` under "Decisions to
  review".
- **A dated memory goes back to fading normally once its day and the week after have
  passed.** It is still held at full strength until then, and a repeating date is still held
  around each time it comes round. After that it no longer fades faster: it reads as if it had
  never been held, counted from when it was made or last used. So an old routine reminder
  leaves at once, and one written weeks before its date is archived that same night — never
  deleted, still readable by id. A strongly felt dated fact lasts as long as any memory like it.
- **Old claims are read as defaults (an era, not a rewrite).** Memories written before this
  build reached the store, with a salience claim made under the old field text ("set it on
  anything that should last"), are read by the forgetting curve at the default for what they
  are about — a done work event 0.20, other work 0.25, the world 0.35, me 0.40 — when that is
  lower, so the store starts to fade. No claim is rewritten. The core, memories about you or
  about us, things marked as said by you (memories written since 10-08), protected memories
  and dated ones still ahead or repeating keep their claim; older rulings of yours with no
  such mark may fade. `counterparts claims-era` says whether it is on and how many memories it
  affects; `--off` reads every claim as stored again, `--on` puts it back; doctor shows the
  same in one line. The reading is what turns back: a memory let go at the floor while it
  was on stays archived (readable by id). A lightly held decision, listed in
  `docs/IMPROVEMENTS.md`.
- **Asking for facts shows faded memories in full, among the rest.** A match that has faded
  (below reach) is ranked with the live ones by how well it matched, its words shown and
  labelled faded, and the header counts them ("3 of them faded"). It was a title line after
  the main results, which left counting questions one item short. Things that come up on
  their own still leave faded memories out; being shown strengthens nothing, opening or
  quoting one does. Meaning mode is unchanged.
- **Say which memories you drew on.** `session_end` and `chapter` take an optional `drewOn`
  list: the ids of memories shown this session (a footnote, a recall result) that changed
  what was done or said. Each gets half a use, so it holds longer: once a day per memory, at
  most three per ask, and only ids this session was actually shown. An id it was not shown,
  a superseded memory or one faded under a newer one is refused by name. Opening it later
  the same day still lifts it to a full use. A wake line is still credited by opening it.
- **Each further use adds less.** What a memory gains from being used now levels off gently
  instead of climbing in a straight line to a cap at five uses.
- **The doctor counts it.** The Credit line says how many `drewOn` credits landed over the
  last week, beside the newest boundary's reading.

Writing memories (#369, #374, #383).

- **`note` is now `remember`, and memory is asked for by attention.** The tool Claude
  writes a memory with in the moment is called `remember`. **The old name `note` still
  works** for at least this release — a session that started before the upgrade keeps
  calling `note` and is served exactly as `remember`; only `remember` is listed. Its words
  changed with it: memory forms only from what Claude writes here and at the end-of-session
  ask (nothing reads the transcript afterwards), so it asks Claude to write in the moment,
  as things catch its attention — a line read and why it struck, something said about the
  person or about Claude, news, a decision, a work event — one idea per call. The
  end-of-session ask now asks for "what caught your attention since you last wrote, one idea
  each — what you read, what they said, what happened" (474 characters at most), and no
  longer says "nothing worth keeping is a real answer"; an empty list is still accepted, as
  the `memories` field says. The salience field gives an anchored scale by attention (about
  0.1–0.2 a routine merge or status change; 0.4 or more a line that struck, or a reading
  engaged with; the person's rulings, preferences and corrections high even about work), and
  `relevance` now means how much it bears on the person, on Claude or on the two of them —
  not only on the task. A dated decision, a kill or renew date and an outside deadline are
  named as `eventDate`s. The CLI's `counterparts note` keeps its name.
- **Three things you may notice after upgrading.** If your Claude Code settings already allow
  `mcp__counterparts__note`, you will be asked once to allow `mcp__counterparts__remember`.
  A few strongly felt memories claimed at 0.42–0.50 now start episodic rather than semantic.
  The text of a session that still owes a write-up is now kept up to 14 days of use plus the
  ordinary 7 days, not 2.
- **An unclaimed memory starts by what it is about.** A memory written without a salience
  used to start at 0.25 whatever it was. Now: 0.20 for a work event that is done, 0.25 for
  other work and for an unmarked one, 0.35 for the world (readings, news), 0.40 for the
  person, the two of you or Claude (or said by the person). All stay under the semantic
  floor, and a strong feeling on a silent memory lifts it to at most 0.49: a default sets how
  high a memory starts, never its band.
- **The core's fast lane can open again.** "Strongly felt" is read against the word's own
  default: a feeling at 0.6, or one at 0.5 or more that is 0.1 above what its word is stored
  at when nobody weighs it, now counts. Since the feelings wheel gave every word a default (all at or under 0.55),
  nothing written without a number could reach the old 0.6 bar. A word nobody weighed
  still never opens the lane on its own.
- **Mood no longer lifts memories in recall** (both weights 0, the code kept for a re-test):
  memories it lifted were used less than others (1.3% against 2.4%). Recall also stops
  reading recent feelings each turn while it is off.
- **What a session said and nobody wrote up stays owed for fourteen days of use**, not
  three, so the nightly write-up (oldest first, four sessions a night) reaches it; past that
  it is let go and said as lost. And a session at its ask limit for the day is still asked
  when it holds an unwritten stretch that is due.
- **A memory written with `remember` (or its old name `note`) reaches the next session's
  wake the same day.** Only write-ups, chapters and the self page used to bring the wake up
  to date between days, so a note left Still open, Nearby and Arriving as they were for up
  to a day, in every directory, a question it answered included. Now every memory that
  lands, and every handoff written or retired, re-renders the wake at that turn's end, in
  the background.
- **You can say what a memory is about.** `counterparts about <id>` prints its mark (me,
  us, owner, work or world) and who set it; `counterparts about <id> owner --why "..."`
  changes it as you, keeping the why, recorded the way a nightly reflection's re-mark is.
  It works on an archived memory too, and an earlier version's id marks the current one.
  The dashboard's memory card shows the mark and has a small picker that runs the same
  command. A personal memory written in a project, left unmarked or marked work, counts as
  that project's work and is shown only there; marking it owner or us shows it everywhere.
- **Claude can fix a mark in the moment.** `remember` takes `remark: {id, about, why}` for
  a memory the session was shown, recorded as set by the counterpart itself. A dream's or a
  reflection's words can only be moved toward work or world this way; you can mark them
  anything.
- **A full night still offers the unmarked memories to be marked.** The nightly
  reflection is offered up to five memories nobody has marked; on a busy night they were
  squeezed out of its bundle entirely (10-10: none). They now keep a small room of their
  own, a line each at least, and unmarked skills are offered too.

The wake, and other folders (#376, #380, #382, #387).

- **A session's wake is put together when the session starts.** "Still open", "Arriving:",
  the Yesterday line and the self page are read at that moment, so the morning's first
  sessions see yesterday's chapters and a question or reminder noted last night, not the
  wake the evening's last turn left. "Nearby" and "Who I am" still come from the last turn's
  end. Reads only, no model call: a few milliseconds.
- **"Today, elsewhere."** One line in the wake names the other folders worked in today:
  when, whether a session there is still open, how many memories it wrote, and its chapter's
  title when that chapter is about you or me (the "About me, from another directory" rule).
  Never what was said there, a work memory's title, or a handoff. Folders whose scope is not
  on are not named. It is at most 300 bytes (more folders become "+N more"), and it is
  given room ahead of "Nearby", "Still open" past its first item, "Work here", the
  Yesterday line's titles, "Last here" and the older handoffs, so it prints beside a long
  page. The page, "Arriving:", "Still open"'s first item and a plain reminder due today
  still come first, and on days no other folder was active the wake is unchanged.
- **"Since you started."** A session that is already open now hears what changed in other
  folders while it worked: one line for the assistant, at a prompt, such as "Since you
  started (10:40): ~/deadfront ended 11:05, 3 memories; ~/random open since 10:52, 2
  memories." Only when something changed there (a session started or ended, a
  chapter, new memories), never at the first prompt after the wake, and at most once an
  hour. The same rules as "Today, elsewhere": counts, not what was said; a chapter's title
  only when it is about you or me; folders whose scope is not on are not named. It takes
  only the room recall left, and waits for the next prompt when there is none. Reads only,
  no model call: about 5 ms on a prompt that checks, nothing in the hour after a line.
- **The Yesterday line keeps other folders' chapters to their folders.** At a session start
  it names a chapter from another folder by title only when that chapter is about you or me
  and that folder's scope is on, the rule "About me, from another directory" and "Today,
  elsewhere" already keep. Other chapters join the line's count ("and 2 more"); when that is
  all there was, the line says how many sessions wrote chapters in other folders. Chapters
  written in this folder are named as before.

Going back (#384, #382).

- **`counterparts rollback` takes your memory back to before an upgrade.** When an upgrade
  changed the store's format, the older version can't open it. This puts back the copy the
  upgrade made first (the newest one, or `--to` names another), says how many memories would
  be lost, and asks you to type a word. Nothing is deleted: the upgraded store and its cache
  are set aside in a `rollback-aside-…` folder beside it. It refuses while a session, a
  memory server or the dashboard has the store open, and says which. Until you install the
  older version, the newer one leaves the store alone, and its sessions say why. `--undo`
  puts the upgraded store back if nothing has written to the restored one, and
  `--upgrade-again` lets this version upgrade it again from a fresh copy, so rolling back
  twice on one day no longer reuses the first copy. `counterparts doctor` shows a Rollback
  line while a rollback is in place. After a rollback, a later version leaves the store alone
  too, until you run `counterparts rollback --upgrade-again` once on it.
- **A search cache from a newer build says so.** When only the search cache was written by a
  newer Counterparts (after going back to an older version, say), the memory tools no longer
  say "Counterparts was updated — run /mcp", which did not help. They say a newer build wrote
  the search cache: if that build is installed, reconnect; if you went back to an older one,
  delete `cache/cache.sqlite*` in the store (no memory is kept there; it is rebuilt) and then
  reconnect. `counterparts doctor` says the same. A store from a newer build keeps its message.

At ten times today's size (#368, #373).

- **Recall counts the memories instead of listing them on every turn.** At ten times
  today's size that list was about a sixth of a turn. A second speed-up, not looking up
  words found in almost every memory, is built but off: it changed what recall showed on
  small stores.
- **The sleep pass no longer reads forgotten memories to skip them.** The census, the
  duplicate check and the fading pass ask the database for the rows they need instead of
  reading every row, archived ones included. Their counts are unchanged.
- **The store reuses its prepared database statements.** It used to prepare each query
  again on every read. A new day's sleep pass at ten times today's size went from about
  3.7 to 1.1 seconds.
- **A night's dream starts in about a second at ten times today's size, not half a
  minute.** The cache keeps each memory's nearest memories from when it was written, so
  the dream reads them instead of comparing every queued memory against every stored one.
  A new memory's list is the older memories nearest it when it was written; one written
  before the upgrade gets its list the first night it is dreamed. The cache's format goes
  to v6 and fills itself in. An MCP server still running the previous build refuses its
  tools until it is reconnected (`/mcp`), as after a store-format change.
- **New memories in a dream part Claude Code cut go back in the queue.** When the nightly
  run's transcript shows a part of the dream was cut to a preview the run couldn't open
  (and it wasn't fetched again whole), the new memories that part carried are dreamed on
  another night instead of being marked as seen. Any the dream changed or looked up stay
  done. The morning's line about the cut says how many went back.
- **A reader for which memories recall shows and the replies ignore.** `probeMemoryHits`
  reads the ids the credit row already lists as shown and not used, and gives a hit rate
  per memory and per lane (loud, footnote, pointer). It only measures. Nothing reads it
  to change a memory's strength or how readily it comes to mind.

Fixes (#378, #382).

- **Two installs that meet a damaged claims file deliver the event once on Linux too.**
  When one hook moved the damaged file aside, the other, still holding the old file, could
  delete the new file's journal while the first hook was writing to it. That hook then
  gave up on its claim, and the event went out twice (2 of 30 runs of the twins test under
  load). Now a hook that finds its journal gone tries once more, and a claim that was
  already saved when that happened counts as made.
- **Hook claims hold up in three more corners.** A claims file another hook holds is given up
  on after one wait instead of three; a lock dated in the future after the clock steps back
  is treated as a dead process's instead of waited on; and a hook whose own claim landed while
  its write reported a failure delivers the event instead of standing down for itself.
- **A plugin's first run can't be held up from a shared /tmp.** Another user's directory at
  the first-run lock's name made the first run wait 20 seconds and fail; it is passed over
  now, and the install runs.
- **`counterparts self-page --write --short <file>` works.** The spaced form was refused;
  only `--short=<file>` worked, though the help and the page's room note print the spaced
  one. Both forms work now.

## 0.3.16 — 2026-10-10

The self page is kept whole up to 16 KB, and when it doesn't fit, the wake steps down to
something whole instead of cutting it: the page, a short version written with it, an
outline, the headings, or one line saying where to read it. At the default 9,000-byte
ceiling the page's room is now 5,681 bytes (it was 6,078). Dated items come before the
wake's furniture: an "Arriving:" item or a plain reminder due today is listed before the
handoffs, "Last here" and "Work here" take their room, and doctor's Wake line turns amber
when one still goes unlisted. A paused folder says so in one line when a session starts.
Each field of a hook's output is now held to Claude Code's 10,000-character limit on its
own, so a red doctor notice shows beside a full wake. A damaged claims file mends itself,
a late twin of a session's first start stands down, and every `counterparts scope` command
Claude is shown names its folder. The plugin's first-run line is back, and its sidebar
lights every mechanism an event proves. **Nothing to run after upgrading from 0.3.15**:
the hooks, the memory server's registration and Claude Desktop's entry are the same as
0.3.15's (coming from 0.3.14 or earlier, see those versions' notes on `counterparts
connect`). **No change to the store's format (still v12)**: a page's short version is kept
in the page's own record, which 0.3.15 reads past. Going back to 0.3.15 is the order in
QUICKSTART's "Going back to an earlier version": `counterparts disconnect` while 0.3.16 is
still installed, then the 0.3.15 reinstall, then `counterparts connect`.

The self page in the wake (#363).

- **A long self page is kept, not refused, and the wake steps down to something whole.**
  0.3.15 refused a page past 6,078 bytes. Now the page is kept whole up to 16,384 bytes,
  and the wake shows the first of these that fits, each one whole: the page; a short
  version its writer wrote with it; each section's heading and first sentence; the
  headings alone; or one line saying where to read it. Each starts with a line giving the
  page's size and the line it ends with — "if you don't see that line, it was cut off:
  read it whole with the self_page tool or `counterparts self-page`" — and ends with that
  line. The page's room at the default 9,000-byte ceiling is now 5,681 bytes (it was
  6,078; the new top and end lines and the wake's opening line take the difference): a
  page within it always shows whole, even on a day the wake also holds handoffs and
  "Work here" lines, and a longer one still shows whole on most days, borrowing the room
  held for "Work here". The nightly writer, the reflection and the self_page tool are told
  to aim under it and, when a page runs past it, asked for a short version in the same
  call (the tool's new `short`, the console's new `--short <file>`). A short version
  belongs to the page it was written with — a page rewritten without one shows its
  headings and first sentences, never an old short version — and crosses the same checks
  as the page, a reflection's included (no confidential memory's words, no dream marks).
  Adding a short version on its own never undoes a page written in between, and the
  wake's own top and end lines are never stored as part of the page. Doctor's Self page
  line says what the last wake showed: green for the page or its short version, amber
  below, with what to do. Every wake's opening line now also says: if a note says this
  was too large and saved to a file, read that file — which is what Claude Code does with
  a hook's output past 10,000 characters (measured on 2.1.296: the model then sees only
  the first 2,000 characters and is not told to look). Past 16,384 bytes a page is
  refused, never cut. Below a ceiling of about 530 bytes the wake is now larger than its
  ceiling, because of those fixed lines; the default is 9,000.

Dated items first in the wake (#367).

- **Dated items come before the wake's furniture.** A wake could say "Arriving: 1 — no
  room to list them in this wake" while it still printed yesterday's chapter titles and
  four handoffs: the room held for the handoffs and "Last here" was never offered to the
  rest of the wake. Now the wake follows one declared order of what gives way: when an
  "Arriving:" item has no room, "Work here" shows fewer lines first, then the Yesterday
  line swaps titles for chapter ids one at a time, then "Last here" is dropped and fewer
  handoffs are shown in full, the others named by id while there is room for them. The
  newest handoff's own room goes only to a plain reminder due that day; no other line
  can take it. Only then does a dated item go unlisted. An arriving item past the two
  the wake lists is no longer left out silently: the lane's "N more arriving" line names
  it by id, and when even that line has no room, doctor counts it as unlisted. "Still
  open" keeps its first item before Arriving's second line, as before, but now after
  those same lanes give way. A plain reminder due the day the wake is read comes first
  in "Arriving:" (and in the two the wake is offered), and it outranks the self page
  borrowing past its room: the page steps down to its short version or outline rather
  than leave it out. The page within its own room still comes first. Beside a page that
  borrowed, the Yesterday line was sometimes dropped whole; it now keeps its ids. If a
  dated item still goes unlisted, doctor's Wake line says so in amber, with what to do.

Paused folders and the scope commands (#362, #366).

- **A paused folder now says so when a session starts.** With memory paused in a folder
  (`counterparts scope . --pause`, or the sidebar's switch), a new, resumed, cleared or
  compacted session there shows one line naming the paused folder and the command that
  turns it back on, which works from any terminal. If the pause is on a parent folder, the
  line names that folder and the command resumes it there. Claude gets a matching line so
  it doesn't act as if it remembers.
  Nothing else changes: no memories are loaded or recorded, nothing is written, other
  hooks stay silent, and a folder turned `off` stays completely silent.
- **Every `counterparts scope` command Claude is shown now names the folder.** In a
  folder that is off or paused, the memory tools' refusal used to tell Claude to run
  `counterparts scope . --resume`, and the question a new folder gets in its first session
  said `counterparts scope . --on`. The `.` meant wherever the command was run, and from a
  subfolder `--resume` refuses. Now the command names the folder, and when the setting
  belongs to a parent folder it names that one ("paused for ~/work, which includes this
  directory"). Under the plugin it uses the plugin's own launcher, and with a
  configuration other than the default it adds `--config`, as the paused notice does.

The hooks: each output field, the claims file, late twins (#366).

- **A red doctor notice now shows beside a full wake.** Measured on Claude Code 2.1.296:
  the 10,000-character limit applies to each field of a hook's output, not to the output
  as a whole. Counterparts held the whole output to 9,500 characters, so on a morning with
  a full wake the doctor's notice was left out, and plain reminders, the dream question and
  the update notice waited for a later turn. Now each field is held to the limit on its
  own: they show beside a full wake or a full recall, and wait only when Claude's own text
  would pass the limit.
- **A damaged claims file repairs itself.** If `sessions/claims/hook-claims.sqlite`
  can't be read as a database, the next hook moves it aside (one copy is kept) and makes a
  new one, and the event is still delivered. Before, every event printed an error and the
  guard against double delivery stayed off until someone deleted the file. Doctor's new
  amber "Hook claims" line says when it happened, for a week. The claims folder and file
  are now private to you (0700 and 0600), like the log, and the log says why a claim
  could not be made instead of giving only the length of the message.
- **With two installs live, a session's first start runs once even on a busy machine.**
  The 0.3.15 release check found one double wake under load: the second hook started 45
  ms after the first had finished, so its claim read it as a new event. A session's first
  start, and a prompt Claude Code gives an id, are sent only once, so a second copy within
  15 seconds now always steps aside. Doctor's "Installed twice" line no longer says
  nothing was delivered twice; its fix also names `~/.claude/settings.json`.
  A correction to the 0.3.15 notes, which said the claim "works between any two
  versions": the plugin stepping aside is the main guard, and the claim is a backstop. It
  catches a second hook that runs at the same time; for a resumed or compacted session, a
  Stop, or a prompt without an id, one that starts after the first has finished can
  still deliver again on a busy machine.

The plugin (#360, #365).

- **The sidebar lights every mechanism an event proves.** Each event is one row and lights
  every mechanism it proves: a turn where a matching mood brought a memory closer lights
  Emotion beside Retrieval, and a dream that wrote a gist and merged near-copies lights
  Gist, Interference and Consolidation beside Dreaming.
- **A new plugin user is told their memory was set up, again.** In 0.3.15, the
  sidebar's hooks module makes Claude Code start the plugin's SessionStart hook later,
  after the plugin's server has already made the new memory, so the first session
  didn't show "Counterparts: first run — a new memory was set up". Now whichever of the
  two makes the memory leaves a note, and the first session start shows the line once,
  never again after. Beside a live npm install the plugin still stands down and says
  nothing about a first run. Nothing else changes.

## 0.3.15 — 2026-10-10

The self page is never cut in the wake. A page may now be at most 6,078 bytes, which the
wake prints whole at its default 9,000-byte ceiling; a longer one is refused and written
again shorter. A page written before this that is longer still prints whole, borrowing the
room held for "Work here", and doctor's Self page line is amber until the next revision
comes in under the limit. With the plugin and the npm install both connected, each event
runs once. `counterparts connect`, and `install` at a terminal, now rewrite Claude
Desktop's entry too, and doctor's Runtime line reads it. **If you connected Claude Desktop,
quit it and run `counterparts connect` once after upgrading**; until then doctor's Runtime
line is amber. Claude Code's hooks and server registration are the same as 0.3.14's, so
with Claude Code alone there is nothing to run (coming from 0.3.13 or earlier, run
`connect` once, as 0.3.14 said). The Claude Code plugin brings the sidebar mod (v0.1).
**No change to the store's format (still v12)**: the hooks keep their claims in a small
file of their own, `sessions/claims/hook-claims.sqlite`, which 0.3.14 leaves alone. Going
back to 0.3.14 is the order in QUICKSTART's "Going back to an earlier version":
`counterparts disconnect` while 0.3.15 is still installed, then the 0.3.14 reinstall, then
`counterparts connect`. The hook and server commands are the same in both versions, and
Claude Desktop's rewritten entry runs on 0.3.14 as it is.

The self page in the wake (#358).

- **The self page is never cut in the wake.** The page may now be at most 6,078 bytes,
  which is exactly what the wake prints whole at the default 9,000-byte ceiling, even on
  a day the wake also holds room for handoffs and "Work here" lines. Before, a page could
  be written up to 16,384 bytes and the wake showed only its first 6,078 to 6,144, cut
  with a marker. A longer page is refused, never cut: the self_page tool, the console and
  the nightly reflection say the limit and how many bytes to take out, and the writer
  says it shorter. The limit is in bytes, so accented letters, dashes and CJK count for
  more than one. A page written before this that is over the limit still prints whole
  when it fits with the room held for "Work here" lent to it (at 9,000, a page of about
  7,200 bytes fits even on the tightest day), and doctor's Self page line goes amber until the next revision comes in under
  the limit. Only a page that doesn't fit even then, or a ceiling set below what the page
  needs, gets one line instead, pointing to the self_page tool or `counterparts
  self-page` — never part of the page. If the nightly writer's page is refused as too
  long and the run moves on without sending it again shorter, that night now reads as
  failed, with the numbers, instead of "nothing to say". And "Still open" keeps its
  "N more" count beside its first item when a long page leaves no other room for it.

Claude Desktop's entry, and the way back (#354, #356).

- **`counterparts connect` now fixes Claude Desktop's entry too.** 0.3.14 told Bun to
  skip a project's `.env` and `bunfig.toml`, and `connect` rewrote the hooks and Claude
  Code's server registration to match. It left alone the entry that
  `install --host claude-desktop` puts in Claude Desktop's own config file. Now `connect`
  rewrites that entry as well: only the command that starts the server changes, and the
  store it names stays the same. Desktop rewrites that file while it's open, so with
  Desktop running `connect` leaves the entry as it was and asks you to quit Desktop and
  run `connect` again. Doctor's Runtime line now reads Desktop's entry too, and stays
  amber until it's done.
- **`counterparts install` at a terminal fixes Claude Desktop's entry the same way.**
  Running `install` again after an upgrade now rewrites Desktop's entry as `connect`
  does: only the command changes, a backup is kept, and nothing is written while Desktop
  is open. Its last line no longer promises a green doctor while Desktop's entry is left
  as it was. The scripted install (`--no-connect`, or not at a terminal) still reads no
  host file.
- **Going back to an earlier version is in the quickstart** ("Going back to an earlier
  version"): `disconnect` first, then the reinstall, then `connect`, and
  `install --host claude-desktop` again if you use Claude Desktop. Done in the other
  order, every hook breaks and the older version's doctor still reads green.

One delivery per event when two wirings are live (#355, #359).

- **With the plugin and the npm install both connected, each event now runs once.**
  The plugin is meant to step aside when the npm install's hooks are in your settings.
  A plugin from before 0.3.14 didn't recognise the hook lines 0.3.14's `connect` writes,
  so it didn't step aside, and every session got two wakes and two recall blocks per
  prompt. The plugin now recognises our hook by the script it runs, whatever flags a
  later version adds around it. As a backstop, each hook claims its event first: when
  two Counterparts hooks fire for the same event, the first does the work (the wake,
  the recall, the Stop's question, the capture, the background worker) and the other
  exits without output. This works between any two versions from this one on. The
  claims are kept in a small file of their own in the store's `sessions` folder, so
  the background worker writing to the store doesn't hold a claim up. With one install
  nothing changes; the claim adds two small writes per event, about a third of a
  millisecond.
  Doctor has a new amber line, "Installed twice", when a hook stepped aside this way in
  the last week, and says how to keep just one install. No change to the store's format.

Recall (#356).

- **Facts recall reads "by 1/5" asked in late December as the coming January.** A date
  with no year after "by", "until" or "before" now takes whichever year puts it nearest
  today: "by 1/5" asked on 12-28 runs through next year's January 5, where it ran through
  this year's and left out the year since. "Until Dec 30" asked on January 3 is still the
  one four days back. Asked in early October, "by 1/5" and "finish by 1/2" now mean the
  coming January too. "Since" and "after" still reach back to the last time the date came
  round.

The plugin's sidebar (#342).

- **The sidebar mod (v0.1), inside the Claude Code plugin.** In Claude Code's fullscreen
  layout, a pane beside the transcript shows the brain turning in braille, the twelve
  mechanisms, search, and what this session kept and recalled (with the night's dreams and
  fading, and other sessions folded into one line). It also has two switches,
  "Counterparts memory · this folder" and "Claude Code's own memory". Pausing Counterparts
  asks first; a folder paused for every session shows it in amber in the pane and says so
  in the status line; a state the sidebar hasn't read yet never shows as on. `‹` makes it
  quiet (narrow, nothing moving); its `✕` hides it to one status line; `/counterparts`
  opens it anywhere. Beside an npm install, a plugin run from a folder
  (`claude --plugin-dir`) now says that is expected, instead of suggesting
  `counterparts disconnect`, and the plugin's `/counterparts:doctor` shows the npm
  install's own doctor.

## 0.3.14 — 2026-10-09

The Claude Code plugin now runs on a Mac or Linux computer with neither Bun nor Node.js:
it downloads one prebuilt Counterparts program for that computer from this version's GitHub
release, checked against a sha256 the plugin carries. A project's `.env` and `bunfig.toml`
no longer reach into the hooks, the memory server or the `counterparts` command. **If you
installed through npm, run `counterparts connect` once after upgrading** to rewrite the
hooks and the server registration; until then doctor's Runtime line is amber. The wake keeps
the first "Still open" item beside a long self page and says when a reminder was due. Facts
recall names corrected memories with an id to open and reads amounts as amounts, meaning
recall says when the person asked about has no card, and the dashboard dates everything in
the configured zone. **No change to the store's format (still v12).** Going back to 0.3.13
takes three steps, in this order: `counterparts disconnect` while 0.3.14 is still installed,
then the 0.3.13 reinstall, then `counterparts connect`. 0.3.14's hook and server commands
name a file 0.3.13 doesn't ship, and 0.3.13's `connect` doesn't recognise them, so it would
add its own beside them.

A project's `.env` and `bunfig.toml` stay out (#349).

- **A project's `.env` and `bunfig.toml` no longer reach into Counterparts.** Bun reads
  both from the folder it starts in, and Claude Code starts the hooks and the memory
  server in your project. So a project whose `.env` set `COUNTERPARTS_DATA_DIR` or
  `COUNTERPARTS_CONFIG` could send the plugin's server, an npm install's hooks or the
  `counterparts` command to a different store, and a `bunfig.toml` with a `preload`
  ran its own code inside them. Every place Counterparts starts Bun now passes
  `--no-env-file` and `--config=` pointing at an empty bunfig in the package: the hook
  and server commands `install` and `connect` write, the plugin's launcher, the
  installed commands, and the workers and nightly run it starts itself. Node reads
  neither on its own. **If you installed through npm, run `counterparts connect`
  once** to rewrite your hooks and server registration. Until you do, doctor's Runtime
  line is amber and says so. Plugin users get the change when the plugin updates.

The plugin on a computer with no Bun or Node (#351).

- **The plugin works on a Mac or Linux computer with no Bun or Node.js.** Until now it
  gave up there. Now it downloads one prebuilt Counterparts program for that computer
  (55–75 MB, over HTTPS, from this repository's GitHub releases), checks it against a
  sha256 that ships inside the plugin, keeps it in the plugin's data folder, and runs
  that. It re-checks the kept program too: the whole file each time the memory server
  starts, and a quick stamp of it at every hook; one that changed is deleted and fetched
  again. Windows isn't offered a program yet; there, the plugin still says to install
  Bun or Node. The first session says it's getting ready and that memory starts in the
  next one. A failed download says so once and tries again later; nothing unchecked is
  ever run. `COUNTERPARTS_BINARY_DOWNLOAD=off` forbids the download. The program is the
  whole of Counterparts, with the model and the dashboard packed in. It starts a little
  faster than `bun` (a prompt's hook takes about 86 ms vs. about 102 ms). It won't wire
  Claude Code or Claude Desktop itself: `counterparts connect` from it says to use the
  npm install for that. How it is built and released: `docs/single-binary.md`.

The wake (#350).

- **"Still open" lists its first item beside a long self page, and never prints a heading
  over a count.** With a long page, the Yesterday line and the Arriving lines taking the
  room, a 9,000-byte wake could print "Still open:" with only "(20 more still open; recall
  ids …)" under it. The self page is still never cut for this: it prints whole up to its
  cap, as before. Instead "Still open" keeps its first item and its count, and the room
  comes, in order, from the "Work here" lines (fewer of them that morning), Arriving past
  its first line, and the Yesterday line's titles (fewer named, the rest counted). A lane
  that still has room for nothing says so in one line: "Still open: 20 — no room to list
  them in this wake; recall ids …".
- **An Arriving reminder past its date says it was due.** A one-off reminder stays under
  "Arriving:" for a week after its date, and the wake written the evening before is read
  the next morning, so "(due 2026-10-08)" was read on the 9th as if still to come. The
  line now reads "(was due yesterday, 2026-10-08)" the morning after and "(was due
  2026-10-05)" later. A reminder due on the day it was noted now reads "due 2026-10-08"
  rather than the date alone.
- **A plain reminder said on its day leaves "Arriving:" at the next turn.** When the
  day's wake was written before the reminder was said (a session running past midnight),
  it stayed under "Arriving:" all day and into the next morning.

Recall (#345, #347, #348, #352).

- **Facts recall no longer reads an amount as a date, or "since 10/25" as an empty
  window.** "7-8 hours", "3/4 cup", "5-10%" and "$5-10" were read as dates (July 8, March
  4, May 10) and filtered the answer to them; they are amounts now, and a date later in
  the question is still read. "Cut it by 1/2" or "reduced to 1/3" is a fraction, not a
  deadline of January 2; "finish by 1/2" still is one. And "since 10/25" or "after 10/25"
  asked before the 25th of this month means last year's 10/25, where it gave nothing (or
  only what is still to come). "Before", "until" and "by" a coming day keep this year's.
  "2-3 weeks ago" and "3 or 4 days ago" cover both ends, where only the far one was read,
  and a zero-padded "09-28" stays a date whatever word follows it.
  Questions with no time in them answer exactly as before.
- **Facts recall reads "by 12/20" asked in October as this year's December 20th.** A
  date with no year under "by", "until", "up to" or "before", in a month that has not
  begun yet, was read as last year's: "what's due by 12/20" asked on 10-09 kept only what
  happened through 2025-12-20 and hid the ten months since. It is now this year's
  whenever that is the nearer of the two, so those months are no longer cut off.
  "Until Dec 30" asked on January 3rd is still the one four days back, and "since" and
  "after" still reach back to last year's date as before.
- **Facts recall now names corrected memories, so they can be opened.** A memory
  settled as corrected (it was wrong) is never offered as a fact. Facts answers used to
  say only "1 corrected version hidden" under the memory that corrected it, with no way
  to reach it, even when the question named it. If the correction itself pointed at the
  wrong memory, a true memory became unreachable. Each one now gets a line under the
  memory that corrected it, marked as wrong, with its id:
  `corrected (was wrong): "…" (learned 09-10), corrected 09-11 · mem_…`. Opening that id
  with `recall` shows the whole memory and which memory corrected it. Up to three are
  named, the ones the question's words reach first, and any more are counted. The
  dashboard's Ask shows them the same way, with links. Answers that have no corrected
  versions are unchanged.
- **Meaning recall says when the person you asked about has no card.** "What has Han
  been to Mike?" on a store where only Mike has a card used to come back as Mike's story
  with no word about Han. Now the answer opens with "No card for Han yet; here is what
  mentions Han", follows the memories that name Han, and lists Mike's card as one to ask
  about. If nothing mentions Han, it says that instead. The name leads only when every
  card the question names is mentioned in passing ("been to Mike", "since Driftwood").
  When a card is asked about or named plainly ("how have Han and Oskar been?", "what did
  Oskar say about Han?"), the answer follows that card as before and opens by saying Han
  has none. The dashboard's Ask shows the same first line.
  A question that names no card at all ("what has Han been up to?") is answered as
  before, by its words and meaning. A first name of a card's longer name ("Marguerite"
  for Marguerite Solberg), an acronym ("API", "Q3") and a question typed in Title Case
  are never taken for a name with no card.

The dashboard, doctor and the tool descriptions (#343, #346, #347, #352).

- **The dashboard no longer says a repeating reminder is about to be put away.** A memory
  whose date still repeats is kept for its next time however faint it has grown, so the
  memories list no longer marks it "fading" and its card names no day it would be put
  away. The row says how often it comes round instead ("repeats every May 14"), and the
  card says "It comes round every May 14, so I'll keep it while it does." A protected
  memory's card no longer names such a day either, since the nightly cleanup never lets
  one go: it says "It's protected, so I'll keep it even if nobody uses it."
- **The dashboard dates everything in the zone the hooks use.** With a `timeZone` in the
  configuration that differs from the computer's, the dashboard used the computer's zone
  and the browser's own, so one page could show two days for one moment: a memory's
  "recorded" chip on one, its "Written" line on the next. The dashboard now reads the
  configuration's `timeZone` (the named one, else the one beside the store), every view
  dates in it, and the card's "Written" day and the Health cycle line come from the
  server already dated. The card's details row names that zone ("Sep 28th, 2026, 11:47
  MDT") instead of printing UTC, and the Flow page's fired footer names it instead of a
  stale "(UTC)". Without a `timeZone` set, nothing changes.
- **Doctor's prune line no longer reads BLOCKED over protected memories it was keeping
  anyway.** The nightly cleanup counted every protected memory (the self page is one) as
  a refusal every night, even when it was nowhere near being let go, and did the same for
  a memory in the middle of being corrected. It now counts `protected` and
  `in-live-revision-chain` only where that is what kept the memory, as it already did for
  `recurring`. Nothing is cleaned up differently.
- **Doctor counts held corrections.** When a new memory says it changes or corrects one
  that doesn't look related, the old one is left alone and the hold is recorded (0.3.13).
  Doctor's Contradictions line now says how many were held in the last 7 lived days and
  how many were settled by hand since ("2 corrections held because they didn't look
  related to the memory they named, 1 settled by hand since; if the other was meant,
  settle it with counterparts settle, which lists it"). It stays green. `counterparts
  settle` lists the ones still held, each with the command that settles it.
- **Three more reads keep the newest rows.** Past the number of rows each reads,
  `counterparts settle` (and doctor's held-corrections count) took the newest held
  corrections for never settled, and the self tab's page history left its newest
  versions and days undated. They read the newest now. Below those limits nothing
  changes.
- **Tool descriptions put how to call each tool first.** Claude Code shows the model only
  the first 2,048 characters of a tool's description when the tool is loaded up front:
  with tool search off, behind a custom base URL or proxy, or on a model without tool
  search. Seven of the nine descriptions are longer than that. Each tool's purpose, when
  to call it and every "Do NOT" were already inside that first part. The cut fell in
  the list of guarantees, so `note`, `recall`, `session_end` and `reflect` now lead
  that list with the claims about how to call them: which fields are fields, that a
  question needs a mode, that an empty `memories` is an answer. No wording changed, and
  nothing behaves differently.

## 0.3.13 — 2026-10-09

A dated memory can now repeat (daily, weekly, monthly or yearly), and a reminder that
repeats stays alive by coming round. A memory that says it corrects an unrelated one is held
instead of fading it. Facts recall reads "last Saturday" and "before 7/22" as meant, meaning
recall answers about the person you asked about, and the dashboard's Ask speaks both modes.
Doctor stops raising false alarms: the Fired line knows mechanisms that only wait or run
once, the Wake line no longer counts unchecked wakes as lost, and the nightly run now reads
its own transcript for Claude Code's cut. Counterparts can also be installed as a Claude Code
plugin. **No change to the store's format (still v12):** going back to 0.3.12 is a plain
reinstall, and there a repeating date reads as a one-off date that has passed.

Dates that repeat, and corrections that are held (#339, #340, #341).

- **Dates can repeat.** A dated memory can now say `recurring`: `daily`, `weekly`,
  `monthly` or `yearly`, counted from its date. A birthday saved as 1990-05-14 with
  `yearly` comes back every May 14 — a plain one is said on the day each year, once, and
  a quiet one can surface around it each year, at most twice. The wake's Arriving line
  and recall's open items show it beside the date: "due 2026-10-12, every Monday" (a
  daily one takes no Arriving line; it's every day, not arriving). Monthly on the 29th,
  30th or 31st falls on the last day of a shorter month, and yearly on February 29 falls
  on February 28 in other years. Only a single day can repeat (not a month or a range);
  every other week and "the first Monday" aren't supported. Revising the memory keeps
  the repeat unless you say otherwise, and never repeats a reminder already given that
  day. No change to the store's format.
- **A repeating reminder is no longer lost between its dates.** Each time a repeat
  comes due and is actually said or surfaced counts as a use of the memory, once per
  date, the way going over something keeps it fresh. A daily pill reminder or a weekly
  one now stays as strong as it was. A yearly one is used only once a year, which isn't
  enough to stay above the floor, so the nightly cleanup no longer lets go of a memory
  whose date still repeats (it is listed as `recurring` beside `protected` when that is
  what kept it). It may still fade in between, as before, but a reminder that still
  repeats comes round on its date even when it has faded: a quiet yearly one is still
  surfaced, and a plain one is still said. One-off dates are unchanged, and a reminder
  whose repeat you drop fades and is cleaned up like any other memory.
- **A memory can no longer fade or retire an unrelated one by mistake.** When a new memory
  says it changes or corrects an older one (`updates` with `how: changed` or `corrected`),
  Counterparts now checks the two are about the same thing first: by meaning, through the
  local embeddings, or by shared words when there are none. If they look unrelated, the
  new memory is stored but the old one is left as it was and the two are not linked. The
  reply shows the old memory's title and text and asks the model to settle it itself with
  `note` if it really meant the correction. In a benchmark with a smaller model, about two
  thirds of these pointers named the wrong memory (one about a mole removal retired a
  passport name change); on Opus they were right. Closing an open thread, moving or
  dropping a reminder's date, and changing a status still go straight through, however
  short the note. A write-up or the nightly catch-up has nobody to read the reply, so
  there the old memory simply stays. Each hold is recorded; the dashboard's flow shows
  them.

Recall and the dashboard's Ask (#329, #333, #334, #335, #338).

- **Facts recall reads "last Saturday" and "before 7/22" the way you mean them.** "Last
  Saturday" (any weekday, or "this past Saturday") was read as no time at all; it is now
  the most recent Saturday before today, so asked on a Saturday it is the one a week ago.
  "Before 7/22" kept only 07-22 itself; now it keeps every day before it, "after 7/22"
  every day after it, and "until 7/22" or "by 7/22" every day through it; when the date
  names something on that day ("before the 7/22 flight"), that day stays in. "Since 7/22" is
  unchanged: from that day to today. The same goes for `2023-07-22`, `7/22`, "July 22" and
  `7/22/2023`, and a year written with the date (`7/22/2023`, "July 22, 2023") is now the
  year used; it was ignored before. "This Saturday" and "on Saturday" are still not read,
  since either can mean the coming one.
- **Recall by meaning answers about the person you asked about.** A question naming two
  people, or you and someone else, was answered about whichever had more memories, which
  is usually you: "what has Ilya been to Mike" through the `recall` tool came back as
  Mike's story, with Ilya listed underneath. It now goes by how the question is worded and
  the order of the names ("what has Ilya been to Mike" is Ilya's; "how has Ilya changed
  since Nkechi arrived" is Ilya's). When two are asked about alike ("tell me about Ilya and
  Nkechi") it follows the first and says so. And "what have I been like" or "how have I
  changed", asked by meaning on the dashboard, finds your own card again.
- **The dashboard's Ask reads 0.3.12's answers.** After recall took a mode, the Memories
  page kept reading the old answer, so most dates, the "strong match" words and the "from
  chapter" links vanished, and "by meaning" got a facts answer. The switch beside the box
  now has three ways: **by word** (as you type, as before), **facts** (every memory that
  answers the question, counted and paged, each saying who said it, when it happened or was
  learned, and what it was before it changed) and **by meaning** (the chapters that hold a
  person, a project or a feeling, in time order, with their moments and whose feelings
  they were). The match-strength words are gone, as recall has none now.
- **`counterparts ask --mode meaning`** answers in meaning mode, as the `recall` tool's
  `mode: "meaning"` does; facts stays the default. `--page` pages either.
- **A memory id written inside a memory's words is a link.** On the Memories page,
  "(mem_cb6eea7a6b9f)" shows as "memory ↗" and opens that memory; a chapter's address
  opens its journal.
- **A chapter's memory keeps its links when the chapter grows.** Each journal chapter is
  also kept as an ordinary memory, and when the chapter grows that memory is rebuilt and
  the old one archived. The links the old one had learned (to what was written beside it,
  what was used with it, what a dream tied it to) stayed on the archived row, where they do
  nothing: about a quarter of the links in one real store. The rebuilt memory now inherits
  them, the way a dream's merged memory inherits its originals'. Links already left behind
  are carried over once, the first time the store is opened after the update.
- **Recall now records what it showed that no reply used.** At the end of each answer, the
  credit check now also notes which of the memories recall showed since the last check the
  reply neither opened nor quoted, by kind of showing (shown in full, a footnote, a pointer
  reached through links). Each showing is counted once. `counterparts probe-oq4` prints the
  resulting hit rate. This only measures: nothing is strengthened, weakened or ranked
  differently because of it.
- **A memory's card in the dashboard says the day it was written on your calendar.** "Written
  …" used the UTC date, so in Denver anything written in the evening showed the next day, and
  east of UTC anything written early in the morning showed the day before. It now uses this
  computer's date, the same day as the card's "recorded" line.

Doctor, and the nightly run (#325, #330, #337).

- **Doctor's Fired line no longer turns amber over a mechanism that simply had nothing to
  do.** Some mechanisms fire only when something happens: a reminder falls due, you erase,
  export or un-merge a memory, or something fails. One, the check after the v8 upgrade,
  runs only once. `counterparts mechanisms --all` now lists the first kind as **waiting**
  and a one-time job that ran as **done**, instead of "gone quiet" or "never fired", and
  doctor counts them the same way. One silence is still a fault: a reminder you marked
  plain that fell due on a day you used Claude Code and was not said. That turns the line
  amber, and the short `counterparts mechanisms` view says so on its Prospective line.
- **Doctor's Wake line no longer reports wakes as lost that were never checked.** Since
  about 09-25 Claude Code writes a session's transcript only after the first prompt, which
  is when the check read it, so nearly every session said its wake was "not found in the
  transcript". The check now waits: if the file is not there yet it reads again at the next
  prompt or when the first answer ends. Rows already in the store from before say "not
  checked (no transcript to read)" and are left out of "N of M arrived whole", and the
  dashboard no longer shows them in orange. A transcript still missing when the first answer
  ends, or one that could not be read, is named on its own.
- **The nightly run notices if Claude Code cut what it was handed.** Counterparts keeps every
  tool result under 40,000 characters, under Claude Code's limit of 50,000 — but Claude Code
  can lower that limit on its own, and a result past it reaches the model as a short preview.
  After each nightly run, Counterparts now reads that run's own transcript for Claude Code's
  marker on its tool results. If it finds one, doctor's Tool results line turns amber and
  says which result and how large, and the next morning your session tells you plainly that
  last night's run read only part of what it was handed. Memories that merely quote the
  marker are not counted. Doctor's green line also says whether the last night's transcript
  was found and read.
- **A reflection handed its bundle in parts is told, first thing, to read every part before
  it writes.** One finished without its second part during the 0.3.12 release check.
- **Doctor's Reflection line counts "returns this week" from your local midnight**, not
  UTC's. West of UTC it counted returns from the evening before the week; far to the east
  it missed the first hours of the week.
- **With `CLAUDE_CONFIG_DIR` set, `connect`, `install` and doctor use the settings file
  Claude Code actually reads**, `$CLAUDE_CONFIG_DIR/settings.json`. They used
  `$CLAUDE_CONFIG_DIR/.claude/settings.json`, which Claude Code never opens, so the hooks
  never ran while doctor, reading the same file, said they were connected. `install` also
  now recognises Claude Code from that directory. Nothing changes if you don't set the
  variable. If you do and ran `connect` before, run it again; the stray
  `.claude/settings.json` inside that directory can be deleted.

The wake, export and connect (#331, #332).

- **A plan changed after a handoff is shown with it.** When a session left a handoff and
  later wrote a note or a `session_end` memory that changed the plan (status `planned`,
  `proposed` or `asked`, or marked `unresolved`), the next session in that directory saw
  only the handoff. The handoff now has a "Since this handoff:" line under it naming up to
  three such memories by title and id, newest first, from any session working in that
  directory, including the one that wrote the handoff. Memories written in the same answer
  as the handoff are left out, and a memory named there is not repeated in "Work here"; an
  open question the wake already lists under "Still open:" is left to that list. When the
  wake has no room for the line, the handoff is shown as before.
- **The self page no longer prints "Last revised" twice.** A page that carried its own
  "(Last revised …)" line showed it under the wake's own date line. The wake now leaves the
  page's line out, and so does writing the page, so a stored page loses it the next time it
  is revised. Only a line that is a date goes: prose, a list entry, a quote, a code block or
  a page's own history that begins with the same words stays.
- **`counterparts export --markdown` now includes your dreams and reflections.** Each dream
  is a file under `dreams/`, by date: its journal and every change it made, undone ones
  marked. Each reflection is a file under `reflections/`: what it was asked, what it wrote,
  and its morning share and whether it was told. The README at the top of the export
  counts both. A dream or reflection that touched a memory you have since marked
  confidential is left out unless you pass `--include-confidential`, and the export says
  how many.
- **`connect` no longer calls every running memory server "the previous version".** It used
  to count every one on the machine as out of date, including your own sessions on the
  version you just installed and the session you typed the command into. Now it checks the
  version each server recorded. It says how many still run an older version (and which),
  how many already run this one, and how many it can't place, for example a server for
  another store. When it can tell, it names the session you ran it from.

The Claude Code plugin (#328).

- **Counterparts can be installed as a Claude Code plugin.** `/plugin marketplace add
  mlapeter/counterparts`, then `/plugin install counterparts@counterparts`. The first session
  sets up the memory in `~/.counterparts`, where the npm install keeps it, with no terminal
  step and no edit to `settings.json`; `/counterparts:doctor` runs doctor. It needs Bun 1.3+
  or Node 22.15+ on the computer. The marketplace names this release's tag, so a plugin
  install only ever gets a released version. If the npm install's hooks or server are wired
  too, the plugin stands down and says so once: `counterparts disconnect` moves you to the
  plugin, `counterparts install` moves you back, and the memories are the same either way.
  Doctor recognises the plugin. The plugin's tools are named
  `mcp__plugin_counterparts_counterparts__…`, so a permission rule written for
  `mcp__counterparts__…` doesn't match them. Nothing changes for an npm install.

## 0.3.12 — 2026-10-08

`recall` now asks which kind of question it is. Facts mode answers with every match,
counted and paged, each fact saying who said it, when it happened and whether it still
holds; meaning mode lays out a person's, a project's or a feeling's arc across chapters.
Memories record when the thing happened, who said it and what kind of thing it is, and
are linked to the people and projects they name. The nightly run reads its whole bundle
again (every tool result stays under 40,000 characters), and doctor checks what reached
the model, not only what ran. **The store's format changes (v11 → v12).** The first
process that writes to the store after the install copies it to
`snapshots/<time>-pre-migration-v11-to-v12` and then upgrades it; 0.3.11 cannot open a
v12 store, so going back to 0.3.11 means putting that copy back, and what was remembered
since is lost.

Deliberate recall: two modes, and what a memory records (#321, #322, #323).

- **`recall` asks which kind of question it is.** A question now needs `mode`: `facts` (what
  happened, who said it, when, and whether it still holds) or `meaning` (how something went
  and what it adds up to). There is no default; a question without one is refused with the
  two modes named. `ids` and `handle` are unchanged and take no mode, and `ids` / `handle`
  now also read one chapter by its address, `epi_…#2`. The vivid / quiet / dim tiers are
  gone.
- **Facts mode answers with every match.** It considers every memory the question's words
  reach, every memory about a person or project it names, and the 100 closest by meaning,
  and ranks them by how strongly and how many ways they matched. The answer opens with a
  count (`12 match · showing 10 · 2 more → page 2`) and pages with `page: 2`. Each fact says
  who said it, what kind of thing it is, when it happened and when it was learned, and whether
  it is current, with earlier versions folded under it. A time in the question ("last week",
  "in September", "around the cut-over", "where did we leave off") keeps only what is inside
  it and counts the rest. Memories that faded from long disuse are listed after the results.
  Quoting the words of a fact it showed you now counts as using that memory, as opening it by
  id does. `counterparts ask` answers in facts mode too; `--full` prints the whole answer.
- **Meaning mode lays out an arc.** Asked about a person, a project or "us", or about a
  feeling, it shows the chapters that hold the subject in time order, the feelings in each
  with whose they are, earlier readings from dreams and reflections, and what is still open,
  for you to read what it adds up to. Faded means the same in both modes.
- **Memories record when it happened, who said it, and what kind of thing it is (schema
  v12).** `note`, each `session_end` entry (write-ups included) and a dream's gist take three
  optional fields: `occurredOn` (a day, month, range or year — resolve "last week" to a date
  while you know it), `saidBy` (owner, self, inferred) and `status` (done, planned, proposed,
  asked). One that cannot be read is dropped and said beside the memory, which is stored all
  the same; revising a memory by its id carries them over unless new ones are sent. Facts mode
  reads them (above); old memories say "speaker unknown", and doctor's new `Write fields` line says how
  often each one is filled. The upgrade copies the store first, as every upgrade does; old
  memories keep empty fields.
- **Memories are linked to the people and projects they name.** Each memory is linked at its
  write to the entity cards its words name, a new card links the memories already naming it,
  and the memories from before the upgrade are linked once at the first open after it. Both
  recall modes read the links; a possessive ("Han's") names the card too.
- **A chapter has an address.** `epi_…#2` names the second chapter of an episode and resolves
  to its heading, its text, the stretch it wrote up and the memories its session wrote in that
  stretch. Chapters now record the moment they were written. Meaning mode names chapters this
  way, and `recall` with `ids` or `handle` opens one.

Follow-ups from 0.3.11 (#318, #319).

- **`docs/HANDOFF.md` is no longer in the repository.** The note one session leaves for the
  next is written locally and ignored; its history stays.
- **The wake is rebuilt after an install.** Until now the first wakes after an upgrade were
  the ones the old version composed, until the next write-up or nightly run, so a question
  the new version closes stayed in "Still open". Now the first turn-end after an install
  re-renders it: the session that was open during the install wakes once more with the old
  wake, and every session after it with the new.
- **A memory server left open across an install says so.** Every tool result, not only
  Desktop's wake, now carries a line saying Counterparts was updated and how to reconnect,
  because until then the server ignores anything newer, such as a field added to a tool. This
  starts with the servers of this version; one from before it says nothing.
- **Your own Claude Code sessions are the owner's in the memory tools too.** The hooks already
  were; the memory server was not, so closing an open question from another directory was
  refused while the wake dropped it from "Still open" anyway. Now the server Claude Code starts
  takes the install's `"owner": true`, and so does a Claude Code session from Desktop's Code
  tab: it can close a question opened anywhere, and confidential memories are said in its
  answers. A dream's and a reflection's bundles still leave confidential memories out, on
  every server. A Desktop chat is unchanged, the nightly run keeps its old stance, and
  `COUNTERPARTS_OWNER=0` on the server's launch turns it off. A close that is still refused
  now leaves the question in "Still open". Nothing to reinstall: it takes effect on upgrade,
  once the memory server reconnects.
- **"Work here" takes turns.** When a directory has more work than the wake shows, the newest
  line stays first and the others rotate from one day to the next, so the older work comes
  round too. A wake that had more work lines than it carried leaves a record, which doctor
  and the dashboard's wake bar read.
- **Doctor sees what a session start could not carry.** A hook's output past Claude Code's
  10,000-character cap, a session start over its reported ceiling, a notice dropped to make
  room, a part that waited for room, and a handoff or "Last here" line with no room are now
  recorded and read on the Wake line; the first two turn it amber. The Reflection line says
  how long a share has been waiting to be told.
- **Claude Desktop: wake first, and Always allow.** A Desktop chat whose tools still asked
  permission never called `wake`, answered "what do you remember about yesterday" from a
  search alone, and called that the full record. The install, the quickstart, the help and
  doctor's Claude Desktop line now say to set the counterparts tools to Always allow; the
  server's instructions and the `wake` tool tell the model to wake first in every new chat
  and never to present a search as the complete record.
- **Doctor's Spawn line sees a step that failed two days running.** It read only today's
  failures, so "the same step failed today and yesterday" could never be said.

The night run's bundles, and what reached the model (#315).

- **The nightly run reads its whole bundle again.** Claude Code does not hand a tool result
  over 50,000 characters to the model: it saves it to a file and shows a 2 KB preview, and the
  headless run cannot open the file. On the nights of 10-01 and 10-02 the dream's first part
  and its second, and the reflection's first, went that way, so the dream read about a third
  of what it was given. Every tool result is now kept under 40,000 characters: the dream and
  the reflection come in more, smaller parts, and the page writer's day shrinks to fit beside
  the page. A result that would still be too long is cut there, with a note saying so to the
  model, instead of vanishing.
- **Doctor checks what reached the model, not only what ran.** A new Tool results line goes
  amber when a result was cut to fit, or when a dream or reflection finished without reading
  a part it was handed. A new Wake line goes amber when a session's wake arrived cut short.
  The Spawn line goes amber when the background worker failed after it last started, or the
  same step failed two days running, and the Self page line says when the wake shows only the
  start of a long page.

Feelings, round 3 (#317).

- **The nightly reflection sees how feelings ran over the last four weeks.** Its bundle now
  carries a short pattern, a few hundred characters: how many feelings of each kind were
  recorded each week, mine and the owner's apart, what changed over the last two weeks, and
  the memories that pattern rests on, so it can cite them. It is counted from the recorded
  feelings, not from the text. It may say the pattern on the self page in its own words,
  citing those memories.
- **A memory can be felt again during a session.** When an old memory comes up and feels
  different now, `note` takes `feelingsNow`, with or without text. It records how the memory
  feels now beside the original feeling, which stays, the same way the nightly reflection
  does. It works only on a memory this session was shown, at most once a day per memory. The
  feeling is marked as recorded later, while awake. The core counts it only when it would
  count a feeling a reflection recorded later. Doctor's Reflection line says how many there
  are in all, how many are strong enough for the core's fast lane, and how many are the
  owner's. A memory such a feeling carries to the core is said apart from one a reflection's
  feeling carried ("became core on a feeling recorded looking back in a session"), and the
  morning share names only a reflection's.
- **The reflection is offered unmarked memories to mark.** A fact written in a project with
  no "about" mark counts as that project's work. So a personal one, like a note about a
  person, showed under "Work here". Each night the reflection is now offered up to five
  memories nobody has marked. Those with a feeling, an entity, or the owner's name come
  first, then the most used, then the oldest. It is asked to mark each as owner, us, work or
  world. A mark the writer set is never offered to be changed.
- **Fixed: a dream's merge no longer re-dates feelings.** Every feeling a merge carried used
  to be dated to the merge night. Each now keeps the moment it was first recorded, as trait
  nudges already did. A merge no longer sets the next morning's mood either.
- **Fixed: "fear" in a question now reaches scared and frightened, not only afraid.** A word
  the wheel reads as an alias (fear, thankful, touched) now counts as its wheel word.

## 0.3.11 — 2026-10-01

The nightly run now writes up the sessions that ended before they were written up, in
any directory, before it writes the page, and the wake gets a dated "Yesterday" line.
The wake splits work from personal: "Work here" lists the work done in the directory the
session opens in, and Nearby keeps what is personal, so a session in one project no
longer wakes to another project's plumbing. Counterparts runs under Node 22.15 or newer,
and on Linux. Claude Desktop's Code tab files its memories under its own session again,
asking by feeling finds more of what was felt, and the wake says when a handoff may be
out of date. **The store's format does not change** (still v11): nothing is upgraded and
no pre-migration copy is taken, and 0.3.10 can open a store 0.3.11 has used.

The morning catch-up and the "Yesterday" line (#308).

- **The nightly run writes up what was left unwritten, in any directory, before it
  writes the page.** Until now a conversation that ended before it was written up waited
  for the next session opened in the same directory, and a project nobody reopened within
  two days of use simply let it lapse. Now, when the day's first prompt starts the
  nightly run (dreaming `auto`), a short `claude -p` of its own goes first: it is allowed
  one tool (`session_end`), and it writes up at most 4 sessions or about 96 KB of their
  words a night, oldest first. What it leaves stays owed, for another night or a session
  in its directory. It costs one more `claude -p` start on a night with something owed,
  and nothing on a night without. That run can only write up: it can't write memories
  of its own, notes, chapters or handoffs. A run that stops early (a usage limit, say)
  is recorded as partial, and one whose process was killed has its permission ended at
  the next run.
- **A written-up memory belongs to the conversation it came from.** It carries that
  session and its directory, is marked as written up second-hand (and by whom), and its
  "happened" date is the day the conversation was lived. Its "learned" date stays the day
  it was written. The page writer reads it on the day it happened, not the day it was
  written. This is true of the in-session catch-up too.
- **The writer now sees both sides.** The part handed over carries the session's own
  replies, labelled `[its reply]` and each cut at about 1.5 KB, beside what was said to
  it. A part may hold a little less of what was said than before.
- **Two writers never write the same stretch.** Whoever fetches a stretch holds it until
  it comes back (at most two hours). The session-start pointer passes over one the
  nightly run holds, and a session that tries to fetch one gets "the nightly run is
  writing that session up now".
- **A conversation that crashed without an end can be written up from another
  directory.** "Ended" is now read the same way the rest of the write-up rule reads it:
  nothing captured since the date changed. A refusal always says why.
- **The wake has a "Yesterday" line**: yesterday's chapter titles with their ids, with
  the date in the line ("Yesterday, 09-30: …"), so a wake composed late at night still
  reads right in the morning. It takes its room from the wake's existing budget.
- **`counterparts doctor`** says what the nightly run's catch-up did (written up, left
  owed) on the Nightly run and Write-ups lines, and counts yesterday's Claude Desktop
  chats as unmeasured rather than lost. `counterparts log` shows an
  `adapter.night.writeup` line for it.

The wake: work here, and what is personal (#313).

- The wake's craft lane is now the work done in the directory the session opens in: "Work
  here, if it helps:" lists that directory's newest few work memories (marked `work`, or
  unmarked skills and facts written there), each a title, a short excerpt and its id.
  Nearby keeps what is personal, so a session in one project no longer wakes to another
  project's plumbing.
- The chapter tool takes `about` (me, us, owner, work or world), and the chapter's memory
  copy keeps it. A chapter marked me, us or owner reaches the wake in other directories;
  one marked work stays in its own.
- `note` and `session_end` entries take `unresolved: true` for an open question or a
  promise still pending; the wake shows those under "Still open:" (at most five). A later
  write that `updates` one with `unresolved: false`, or with `how: "changed"` and the
  answer, closes it.
- The end-of-session ask (and Desktop's write-up ask) now says to close anything dated or
  open that got done in the session, so a finished follow-up stops coming back.
- The day's lines (the dream line, the night run's report, plain reminders, the update
  notice) go only to a session someone can see: the terminal or Desktop's Code tab, not
  `claude -p` or the SDK. A headless session can still start the nightly run, and the next
  session you are in says so. The assistant now says the day's dream line itself, once, in
  its first reply; the terminal line is extra.

Node and Linux (#312).

- **Runs under Node 22.15 or newer, and on Linux.** `npm install -g counterparts` works
  without bun. The setup wires Claude Code to whichever runtime ran it (`bun run …` under
  bun, `node --import …/node-hooks.mjs …` under Node), and `counterparts doctor` has a
  Runtime line naming it and saying whether it is still there. The four commands now
  start under bun when bun is on PATH, else Node. On Linux, `install --host
  claude-desktop` says Claude Desktop is not available there instead of writing a config.
  Tested on Node 22 and 24, macOS and Linux (Debian, arm64); no daily user on Node yet.

Continuity, round 2 (#311).

- A handoff that may be out of date says so at the wake: "written 09-30 18:45 by session
  a1b2c3d4, before 0.3.10 was installed" when an older release wrote it, or "a newer chapter
  here since" when another session wrote a chapter in that directory after it. The end-of-
  session ask now says any session may retire a handoff here whose work is done.
- Recalled by its id, a handoff says who wrote it and when, not "an earlier session" and the
  date its row was first made.
- "Last here" shows the first sentence of the chapter the episode's title was written with
  (and "2 chapters" when there are more), not a later chapter's under the first one's title.
  A question about time in recall does the same (for "yesterday" or "this morning", the first
  chapter written then), and says how many chapters there are.
- A note written before the memory server knows its session is filed under the session its
  host opened in that directory, when that match is exact. An older such note, written
  inside exactly one session's stretch, says "session a1b2c3d4 (placed by when it was
  written)".
- Nearby leaves out what the self page already says, a memory a later one has settled
  (changed or corrected), and a memory already under Arriving; and it no longer ends with a
  "(331 more nearby; recall ids…)" line.
- A chapter about me written in another directory reaches the wake elsewhere, as one line,
  when its memory is marked about me, us or the owner, the directory it came from is on, and
  it is not confidential. A confidential chapter is named in "Last here" to the owner only.
- A "Last here" line dropped for room now leaves a record, and the dashboard's Health wake
  bar goes amber for it.
- recall says why `considered` can be above `consideredCap` (links between memories and a
  feeling the question named have their own bounds).
- With only Claude Desktop, an older store waiting for its upgrade says to open Desktop or
  start a new chat in it, not to quit and reopen it.

Claude Desktop's Code tab (#309).

- Claude Desktop's Code tab files its memories under its own session again. There, the
  counterparts tools the assistant sees turned out to be Claude Desktop's memory server, not
  the session's own (both are named `counterparts`, and Desktop's wins), so a Code-tab
  session's notes, chapters and write-ups were filed under the most recent Desktop chat, or
  refused. Now the Code tab's wake gives the assistant one line with its session id, and a
  call that passes that id is filed exactly as Claude Code would file it: in that session's
  folder, under that session, with no Desktop write-up reminder added. Only a session Claude
  Code's hooks recorded, and that is still running, is taken this way, and only for that one
  call, so it can't spill into a Desktop chat's next call. A Code-tab call that passes no id
  still lands under the most recent Desktop chat; its result now says which chat, and tells a
  Claude Code session to pass its own id. The `wake` tool's description no longer says it is
  never offered in Claude Code, and doctor's Claude Desktop line says the Code tab's tools
  come from Desktop's server. Terminal sessions are unchanged. Each prompt now also marks
  its session as still running, so a Code-tab session left idle for hours is recognised
  again at its next prompt, and a call whose session id wasn't accepted says why.

Recall by feeling, round 2 (#310).

- Asking recall by feeling finds more of what was felt. Any feeling word reaches its family on
  the wheel: "when was I afraid", with nothing recorded as afraid, answers with the strongest
  uneasy moments, and a moment recorded as afraid still comes first. Everyday words off the
  wheel ("shame", "dread", "relief"), forms like "happiest" or "sadness", and phrases like
  "caught out" are understood, and so is your name in the possessive ("Mike's feelings"). Asking for the most, the
  strongest, or "ever" ranks by how strongly something was felt at the time, not by how fresh
  it is. Memories that only talk about feelings (notes on the wheel itself, say) no longer
  crowd out the moments that were actually felt.

Dashboard Health (#306).

- A full wake is the normal state, so the Health wake bar is green for it ("The wake is
  full — normal: …"). It turns amber only when being full cost something (the self page
  cut or left out, a handoff a session start had no room for, the page writer held back
  for room), and the line names the cost.
- The archive list shows one line per memory: a chapter's copies are one item that says
  how many times, and opens the newest.
- The folded rows under "all fine" use the same plain words as the main rows ("… —
  harmless; nothing to do") and no longer say "You may remove".
- The last sleep shown is the last one that did something, not a check that found
  nothing to do. The map's `?` describes the three named rings.
- The Lookups row is "Looked up in dreams and reflections", in doctor's words. A dream's
  start says how many memories wait for the next night and how many aged out, and a merge
  the dream saw less than whole says so ("seen only as a line").

Small fixes (#307).

- The wake's "Arriving:" lines say when each thing is due, not only when it was learned:
  `2026-09-27 (due 2026-10-03) · …`.
- When the console or the dashboard meets a store still waiting for its upgrade, it says who
  will upgrade it in your hosts' words: with only Claude Desktop it no longer tells you to
  wait for a Claude Code session.
- Whoever rewrites the self page (the page writer, or the nightly reflection) is asked to name
  the model when a claim is about one model, to write dates rather than "tonight" or
  "today" (the page is read on later days), and not to add a revised-on line of its own.
- Wake labels: the line under the header no longer also starts "Counterparts memory", and it
  says only the listed memories open with a date (the page is dated on its own line); a
  memory whose words already start with its date shows that date once; and the closing
  comment says `page=1` beside `identity=0` when the wake carries the page.
- The install loop (`tools/install-loop`, in the package) reads what it captured with a
  here-string, so a long output can no longer fail a check that had matched.

Not proven here.

- No one uses Counterparts on Node daily yet. Linux was tested on arm64 Debian, in a
  container. Dreaming and the nightly run under Node go through the same wiring, but
  were not run, since that needs a real `claude`. Windows was not attempted.
- The night catch-up was checked in tests and in a throwaway home with a stand-in
  `claude` that drives the memory server as the real one's single tool would, never with
  a real `claude -p` or on a real store.
- The Code tab's sessions were measured read-only on a real Desktop, and the serving was
  checked in tests, not on a day's real use.

## 0.3.10 — 2026-09-30

Feelings now sit on a new wheel of seven cores — happy, warm, calm, curious, sad,
uneasy, angry — and every feeling already recorded is re-filed onto it. A feeling
written under a core is kept under that core, and every word carries default numbers,
so a note can name just the word. Several sessions working in one directory each keep
their own handoff now, and the wake says who left each one. A new session's wake has a
"Last here" line naming the latest chapter written in this directory, and asking "what
do you remember from our most recent session?" leads with that session. Every recall
result says which session it came from. **The store's format changes, v10 → v11, and a
pre-migration copy is taken.**

**The format change, and why every session must be closed.** The first Counterparts
process to open the store for writing after installing copies it (as every upgrade since
0.3.1 has) and upgrades it. Usually that is a Claude Code hook, even the next prompt in a
session left open. With only Claude Desktop, it is Desktop's memory server as it starts,
or, if Desktop was left running, the background worker its next chat starts. The upgrade
adds three
columns to `feelings` (`valence`, and `core_v10` / `emotion_v10`) and re-files every
recorded feeling onto the seven cores. A re-filed row keeps its old core and word beside
it, and nothing else in the store changes. Until the upgrade, `counterparts doctor` and
the dashboard can't read the store (a v10 store is older than they read) and say so.
**Close every Claude Code session before installing, and if you have connected Claude
Desktop, quit it.** A v11 store can't be opened by 0.3.9: anything of 0.3.9's that opens
it afterwards refuses at once (`SCHEMA_AHEAD`), and its hooks stand down. A memory server
that was already running keeps 0.3.9's code with the store already open. Its tools
re-read the format on every call and refuse ("Counterparts was updated and this server
is still running the old version, so this tool did nothing."), ending with `/mcp` →
Reconnect in Claude Code and "Quit and reopen Claude Desktop" in Desktop. The hooks are
fresh processes at every event, so they run the new code at once. To go back to 0.3.9
you reinstall it and put back the copy the upgrade took; anything remembered since is
lost.

The feelings wheel, v2 (#301).

- **Seven cores: happy, warm, calm, curious, sad, uneasy, angry**, in 37 groups,
  180 words in all (a group's name is a word too). Every word from the first wheel, its additions and aliases, and
  every word a counterpart has recorded in its own words has a home. Recognition is a
  group under curious (also warm). Guilt sits under uneasy, disgust is a word under
  angry, and hopeful is under happy.
- **Every word carries default numbers**: a valence (−1 to +1) and an intensity (0 to
  1). On `note` and `session_end`, `core` and `strength` may be left out: a feeling with
  no core takes its word's home core, and a feeling with no strength takes the word's
  intensity, capped at 0.55. A `valence` may be given to override the word's. A strength
  you give is never changed.
- **The writer's core is kept.** A word named under a core it doesn't sit under is
  stored under the core the writer chose, with nothing reported as moved. (0.3.9 moved
  it to the word's home and said so.) A first-wheel core name (`fear`, `anger`,
  `surprise`, `disgust`) sent by a session or dream still running is filed the way the
  upgrade files it, and comes back as a `core` repair.
- **The upgrade re-files every feeling.** fear → uneasy; anger and disgust → angry; sad
  stays sad, except guilty, remorseful and ashamed → uneasy. Rows under happy and
  surprise, and `other` words under them, go by the word: to its home core, unless the
  word can also be written under the old core (bittersweet under happy stays happy). A
  word off the wheel stays happy under happy and goes to curious under surprise. Each
  re-filed row keeps its old pair. It runs once. Doctor prints what moved ("Upgrade to
  v11: feelings use seven cores now … N of M recorded feelings re-filed (…), each keeping
  its old core beside it").
- **What a feeling does, by its valence.** How high a feeling holds a memory is
  unchanged. How fast that hold softens now depends on valence: a negative feeling's hold
  softens fastest (angry about 16 days), a positive one's slowest (happy and warm about
  26). Mood matching compares valence instead of core, and a low mood meeting a low
  feeling counts a quarter as much, so a low mood can't feed itself.
- **Recognition reaches the core's fast lane.** An unmarked memory carrying the
  counterpart's own recognition feeling (at least 0.6, felt in a session) counts as about
  itself for the fast lane only; a mark still wins, and the slow lane still needs one.
  Doctor counts it ("Recognition").
- **Readers.** The dashboard's radar, chips and dots show the seven cores in seven
  colours, warm pink and angry red ("dislike" for "disgust" is gone; disgust is a word
  under angry). In recall, a
  stamp also answers to its group's word, so "when was I afraid" still reaches scared.
  The dream and reflection prompts name the seven cores.

Handoffs, one per session (#295).

- **Each session in a directory keeps its own live handoff.** Writing again revises your
  own; another session's write makes a new one beside it. Until now the last session to
  end wrote over the others.
- **The wake shows every live handoff here, newest first, and who wrote each** (the
  session's short id and model, "this session" for your own). With several, a count line,
  up to three one-line entries, the older ones by id, and how to retire one.
- **Retiring.** `handoff: ""` retires only your own. `session_end` takes
  `retireHandoff: [ids]` to retire any handoff in this directory, whoever wrote it. A
  `handoff` write returns `others`, the other sessions' live handoffs here, so finished
  ones can go in the same call.
- **Claude Desktop:** a `session_end` with no session named can't leave or retire a
  handoff (`session-unnamed`); the rest of the call goes through.

Continuity (#300, #302).

- **"Last here" on the wake.** In a directory where a session wrote a chapter within the
  fortnight, the wake says which session it was, its model, when it ran and the
  chapter's title and first sentence. It is read from what is already stored, so chapters
  written before this release show at once. A finished session needs no handoff for it.
- **The handoff pointer says how far the work since is written up**: "written up to
  17:50 (chapter), 3 pieces after" instead of "not yet written up" when a chapter or a
  memory covers part of it.
- **A question about time leads with this directory's last session.** "What do you
  remember from our most recent session?", "where did we leave off", "this evening" and
  the like bring that session's latest chapter first, then the memories it wrote, newest
  first, each marked `recent`. The rest of the answer is ranked as before.
- **Every recall result says where it came from**: `from: "session a1b2c3d4, ~/garden,
  09-30 17:41"`, or "this session". Older rows say less (nothing is backfilled).
- **A note from before the session was known (#305).** In Claude Code the memory server
  learns which session it serves only at the first `chapter` or `session_end`; a `note`
  before that is filed under no session. Such a note now reads "a session that hadn't
  been identified yet" with its directory and time, never "this session". A question
  about time still brings a finished session's earlier notes back with it when they were
  written here, while that session was at work, and no other session was working here at
  the same moment.

Tests only (#303): child processes in the suite get the test's time zone, and two
fixtures moved, so the suite passes at every hour in any zone. No product change.

Not proven here.

- Nothing ran on a real store. The re-filing of your own recorded feelings, the writer's
  core on real notes, the softening and mood by valence, and the recognition lane were
  checked on a seeded store and in tests only.
- The upgrade from Claude Desktop's memory server (a Desktop-only user) was checked over
  stdio with a client that calls itself `claude-ai`, not against the real app.
- "Last here", the recency lead and handoffs from several sessions were checked with
  driven sessions in one throwaway directory, not across a real day's parallel sessions.

## 0.3.9 — 2026-09-30

Counterparts now reaches Claude Desktop's chat: one command connects it, a chat wakes
with the same memory a Claude Code session does, and each call says which chat it
belongs to. Underneath, the host-neutral part of a session moved out of the Claude Code
adapter so a second host could use it; Claude Code behaves as it did, apart from two
small, deliberate changes. Recall can now answer a question about how something felt,
and a journal chapter and the memory made from it come back as one. **The store's format
does not change** (it stays v10), so nothing is copied or upgraded. The hooks run the
new code at once; a session left open keeps 0.3.8's memory server until it is restarted
or `/mcp` → Reconnect.

Claude Desktop chat.

- **`counterparts install --host claude-desktop`** connects Desktop's chat. Quit Claude
  Desktop first: it rewrites its own config file while it runs, and can write over the
  change. The command makes (or keeps) the store and configuration exactly as the
  scripted install does, then merges one `counterparts` entry into Desktop's
  `claude_desktop_config.json`, found under the home directory it was given. The file is
  backed up first, every other server and setting in it is left exactly as it was, and
  a second run changes nothing ("already connected"). The file is written back as
  2-space JSON, the way Desktop writes it. If it replaces an entry that named a different
  store, it names that store: the memory there is still there. Plain `install` is
  unchanged and doesn't touch Desktop.
- **The `wake` tool** is Desktop's session start, and only Desktop is offered it. It
  starts a new session (host `claude-desktop`, in the `claude-desktop:` place) and
  returns what a Claude Code session start would: the wake, the clock, today's plain
  reminders, the day's dream line when it is an ask, the update and doctor notices, and
  the write-up pointer, sized for a tool result. It also starts the turn-end worker, as
  the hook does. It doesn't ask the first-launch question and doesn't start the headless
  nightly run. Desktop also lists one prompt, **"Start with Counterparts"**, which asks
  the chat to call `wake` first and keep the session id it gets.
- **Each call binds to a session, and says when it guessed.** One server serves every
  Desktop chat, and Desktop sends no chat id, so every Desktop tool takes an optional
  `session`. A call that names a live Desktop session is filed under it. A call that
  names none binds to the most recent live Desktop session and says so (`boundTo`,
  `boundBy: "most-recent"`, and one line). A tool that needs a session (`session_end`,
  `chapter`, `dream`, `reflect`) refuses a named id that is unknown or has gone quiet
  (`session-unknown`, `session-not-live`), and never swaps in another; with no live
  session at all it refuses and names `wake`. The other tools (`note`, `recall`,
  `status`, `scope`, `self_page`) run unbound in those cases, as they always could. Only a call that names its session keeps that session alive
  and counts toward its write-up ask; a guessed call moves nothing, because it may belong
  to another chat.
- **The write-up ask.** After 3 named calls and 20 minutes since the later of the wake,
  the last `session_end` or `chapter`, and the last ask, the next named result carries a
  write-up ask. `session_end` can be called again in the same chat; later calls add to
  what the first one wrote.
- **Desktop's own place.** `claude-desktop:` is a place, not a folder: `counterparts scope
  claude-desktop: --on` and the other mode flags work on it, the off and paused refusals
  are worded for Desktop, and observer is read on every call, so a change takes effect
  at once. Desktop never takes on the observer setting of the folder the server was
  started in.
- **Doctor has a Claude Desktop line.** It is quiet when Desktop has no entry, green with
  the last wake and last session when it has one, and amber only when the entry names
  another store.
- **`counterparts coverage` shows Desktop sessions as unmeasured**: "Claude Desktop: N
  sessions that day — unmeasured: Desktop chat keeps no transcript, so what they did not
  write up cannot be counted (not lost; what was written through the tools is kept)."
- **A Desktop session may write up a chat that went quiet, only when its launcher grants
  it.** A session's record can carry `mayWriteUp`, the ended sessions it may write up.
  Only a launcher writes it (`sessions.ts#grantWriteUps`); no tool can, and a
  `mayWriteUp` argument is ignored. The subject must be listed, ended, and owed, and its
  memories are filed where it was lived. Nothing in this release grants it yet.
- **How the server tells the hosts apart.** The client's name at `initialize` decides:
  `claude-ai` (chat) or `local-agent-mode-*` (Cowork) makes it Desktop's. A process whose
  environment carries Claude Code's markers (`CLAUDE_PROJECT_DIR`, `CLAUDECODE`,
  `CLAUDE_CODE_ENTRYPOINT`) was started by Claude Code and stays Claude Code's whatever
  its client says. Any other client gets the handshake, the nine tools and the refusals
  it always got: `wake` is an unknown tool there.

Claude Code: two deliberate changes.

- **`status` explains `owner: false`.** When the server isn't the owner's,
  `status.stance.ownerMeans` says in one phrase what that means: "owner: false is the
  ordinary setting — confidential memories are left out of this server's answers;
  nothing is wrong."
- **No scope question in Desktop's scratch folders.** The first-launch scope question is
  skipped in a Code-tab "No folder" workspace
  (`…/Library/Application Support/Claude/scratch-workspaces/…`).

The host seam (#292; no change in behaviour).

- **The host-neutral part of a session has its own module.** `src/adapters/lifecycle.ts`
  (`HostLifecycle`, `Lifecycle`) holds what any host does at a session's start, turn
  boundary and end: the registry record, the wake, recall and its record, capture, the
  ask pacer, the write-up ask, the worker. The Claude Code adapter extends it, and each
  hook runs the same steps in the same order. `src/adapters/hosts.ts` holds the wording
  that differs by host; Claude Code's strings are byte-identical.
- `config.ts` and `spawn.ts` moved from `src/adapters/claude-code/` to `src/adapters/`.
  The `./claude-code` export still re-exports everything that moved.
- **Registry records carry `host`.** A record written before this reads as `claude-code`.
- **New package exports**: `counterparts/lifecycle` and `counterparts/hosts`.

Recall and chapters.

- **Recall by feeling, for a deliberate question.** Asked "what have I felt most
  strongly" or "what moved me", the `recall` tool (and `counterparts ask`) answers from
  the feelings recorded on memories, strongest first. Stamps rank the answer only when
  the question is really about a feeling: a feel-word (`feel`, `felt`, `feeling`,
  `emotion`, `mood`), or a feeling word used about a person. Everyday phrasings don't
  trigger it: "the happy path", "moved the parser", "I feel like…", "I moved it to src",
  "is my build open" still work as ordinary words. "I" is whoever asks: the counterpart
  in `recall`, you in `counterparts ask`. "afraid" is now an alias of scared. The
  per-turn recall never opens this path.
- **A journal chapter and the memory made from it are one result**, and that memory now
  keeps the chapter's title (the next time its chapter grows; nothing is backfilled).
  The chapter is the row shown; credit reaches the copy only when recall showed the
  chapter this session.
- **`status` counts `replaced` apart from `exited`.** `symmetry.exited` now means only
  what left for good (let go, removed); a revision, a merge, a correction, or a journal
  copy rebuilt when its chapter grew is counted under the new `symmetry.replaced`. A
  store whose chapters keep growing used to read as losing its self-kind memories, so
  **any note comparing `exited` across days sees a step on the day this is installed.**
- **The dashboard's Ask shows a chapter as its journal entry** (it used to show the
  memory, with a "from chapter …" link), and the questions it rewrites into the
  counterpart's voice ask as the counterpart (`--voiced`): there "I" means the
  counterpart. An exact ask and a typed `counterparts ask` keep you as "I".

Not proven here.

- Desktop has never run against a real Claude Desktop app. The client names, the
  prompt, the per-call binding and the write-up ask were checked over stdio with a
  client that calls itself `claude-ai`.
- The Desktop Code tab's environment and client name were never measured live. A Code
  tab session is expected to carry Claude Code's markers and stay Claude Code's.
- A process that Claude Code did not launch, started in a folder set to observer, opens
  the store writable before `initialize` tells it which host it serves.
- A Desktop-only user on automatic dreaming gets no dream line: the wake leaves the
  headless run for a Claude Code session to start.

## 0.3.8 — 2026-09-30

When two memories disagree, Claude can now say how: the fact changed, the old one was
wrong, or it's still open, with a trail and an undo. What hasn't been written up is
counted in one place, and a debt lapses after a few days of use instead of waiting
forever. The wake keeps up with the day, a process log records what the hooks, the
worker, the nightly run and the memory server did, and the dashboard takes the 09-30
feedback. **The store's format changes (v9 → v10).**

**The format change, and why every session must be closed.** The first Claude Code
session after installing copies the store (as every upgrade since 0.3.1 has) and
upgrades it: two new tables for contradictions and their trail, and one new column on
every memory (`fade`, 1 unless a memory was settled as changed). Every contradiction a
dream flagged and nobody settled is carried onto the new table, with its "already
raised" mark. Nothing else changes, and all memories come through. Until that first
session, `counterparts doctor` and the dashboard can't read the store yet (a v9 store is
older than they read) and say so; the next session's hook does the upgrade. **Close
every Claude Code session before installing.** A v10 store can't be opened by 0.3.7:
anything of 0.3.7's that opens it afterwards refuses at once (`SCHEMA_AHEAD`), and its
hooks stand down. But a session that was already open when you installed keeps its own
memory server, still running 0.3.7's code with the store already open, and that open was
the one place the check ran. Its memory tools re-read the format on every call and
refuse ("Counterparts was updated and this server is still running the old version, so
this tool did nothing. Run /mcp and Reconnect to load it."), so in a session opened
before the install, don't rely on the memory tools: quit it and start a new one, or run
`/mcp` → Reconnect. The hooks are fresh processes at every event, so they run the new
code at once and are fine. To go back to 0.3.7 you reinstall it and put back the copy
the upgrade took; anything remembered since is lost.

Contradictions.

- **Three ways a disagreement is settled, each with its own outcome.** When Claude
  writes a memory that `updates` an older one, it says `how` (`changed` is the default):
  - **changed** — true then, not now. The older memory takes one strength cut (half) and
    stays recallable, labelled `Earlier (now [id])`. A later use resets its fading as
    always but doesn't lift the cut.
  - **corrected** — the older one was wrong. It is put away (archived): it leaves recall
    and stays readable by its own id, `Corrected by [id]`. Nothing is deleted.
  - **open** — both stand, and recall shows each with `(disagrees with [id])`.
- Beliefs, the core, current-state and protected memories keep their own paths; a `how`
  sent at one of those is not applied, and the answer says which path ran.
- **Claude notices at write time.** A `note` or `session_end` memory comes back with up to
  three of its nearest live memories and one line inviting a settle, if one of them
  disagrees. No model call.
- **Settling a pair that already exists**, from anywhere: `note` with `settle` (no new
  memory needed), the dream's new `settle` action (a reason is required), the
  reflection's `settle` phase (only on memories it was shown), and yours:
  **`counterparts settle`** lists what's unsettled and what was settled lately, settles
  one (`--pair … --holds … --how … --why "…"`), or undoes one (`--undo`). Settling an
  existing pair rewrites no memory.
- **Every settle and every undo leaves a trail row**: who (a session, a dream, the
  reflection, you), how, why, which memories, and when. An undo puts back exactly what
  the settle did: the strength, the archive, the flags it closed. Removing the memory
  that settled a pair puts the other one back.
- **Unsettled pairs are labelled.** The older memory of a pair nobody has settled reads
  `Unsettled — may be out of date, see [id]`, in recall and in the wake's lanes. Dream
  flags are raised once awake, as before, now naming the pair and the `note` settle.
- **A replaced memory is readable by its own id**, with `replaced by [id]`; `counterparts
  ask` prints a memory's standing above its words.
- Doctor has a **Contradictions** line (the last 7 days: flagged, settled by kind and by
  whom, undone, still open or unsettled) and an **Upgrade to v10** line.
  `counterparts mechanisms` counts reconsolidation as built and interference as partly
  built.

What is written up, and what is owed.

- **One place says what hasn't been written up yet.** A piece of conversation counts as
  written up only when something claims it: a memory from it, a write-up answered
  "nothing new" (`memories: []`), or a chapter. A handoff alone doesn't. Each claim is
  for the project it was made in.
- **One rule for what a session owes**: at least 3 unwritten pieces spanning 15 minutes
  or more, in a session that has ended or captured nothing since the date changed. It
  replaces the old asked/answered rule and the 12-hour silence window. Short sessions
  (1–2 pieces, or 3 or more inside 15 minutes) owe nothing. A small debt (under 6 pieces)
  gets the same pointer with one more sentence: "It was a short session: one line is
  enough, or memories: [] if nothing in it is worth keeping." The next session's pointer
  and caps are unchanged: two pointers a day across the store, this project only.
- **A debt lapses instead of waiting forever.** An owed stretch has two more days of use
  (days with a turn end) after the day of its latest piece; at the first turn end of the
  third, it lapses. Nothing is deleted: the session stops owing, and its text goes on the
  ordinary 7-day retention. On a store with old unwritten stretches, the first pass
  lapses them, one record each.
- **The in-session ask has a third reason**: three pieces not yet written up, half an
  hour after the later of the first of them and the last ask (`due-unwritten`). The
  day's cap on asks is unchanged, and an unanswered ask isn't repeated without new
  pieces.
- **The handoff pointer says how current it is**: `Where I left off in this directory
  (written 09-29 12:47): …`, and when work here ran after it, `(written 09-29 12:47; work
  here 13:02–15:41 since, not yet written up)` or `…, written up since`. The excerpt is
  the first real sentence, without a leading list marker.
- **`counterparts coverage [--date YYYY-MM-DD]`** says, in plain words, what was written
  up and what is not yet, for a day. Doctor's **Crash write-up** line is now **Write-ups**:
  yesterday's state, amber when a stretch the pointer can offer is still owed from
  yesterday or earlier, small debts it never offers named apart as "left to lapse", and
  the week's lapses. The 3-day wait is gone.

The wake.

- **The wake keeps up with the day.** It used to be written once, at the day's first
  turn end, so a self page written later, a write-up that landed, or the nightly run's
  page reached no session until the next day. Now each of those marks the wake behind,
  and the next turn end re-renders it; the nightly run re-renders it when it finishes.
  Re-renders on the same day are stable: the same Nearby memories, the identity lane
  rotating once a day.
- **The wake says what it trimmed.** A lane that lost memories to its cap or to the size
  budget gets one quiet line, like `(3 more still open; recall ids: mem_…, mem_…, mem_…)`,
  up to five ids that recall reads whole. Most wakes will carry a "(N more nearby…)"
  line.
- **A plain reminder, once told, leaves "Arriving"** for the rest of its grace week.
  Recall still finds it.
- **One size budget per hook message** (10,000 bytes; 9,500 for the JSON form). When a
  session start or a prompt is crowded, parts give way in a stated order and wait for a
  later turn; nothing is cut, and nothing is marked told that wasn't shown. The
  first-launch question is now measured against this budget, so it can fit beside a full
  wake.

The log.

- **A process log**: one line per event from the hooks, the turn-end worker, the nightly
  run and the memory server, in `sessions/log/<date>.log` inside the store (kept 7
  days). Ids, counts and codes, no conversation text. **`counterparts log [--date
  YYYY-MM-DD]`** prints a day, oldest first. Doctor has a green **Log** line (where it
  is, how many days it holds, today's failures).
- Two failures now leave a durable record: capture failing to write, and a write-up
  failing.

Cleanup.

- **The page writer's host mode is removed** (the windowless `claude -p` the worker
  started for the self page alone, off by default since the nightly run). A config that
  still says `pageWriter.mode: "host"` loads, reads as `session`, and doctor's "Old
  settings" line names what it ignores.

The dashboard.

- **Dates** in one style ("Sep 30th", with the year when it isn't this year). **Self**:
  the day-by-day note reads as a sentence, and Arriving items are titles that open the
  memory. **Memories**: a "by word | by meaning" switch beside the search box, matched
  words highlighted, close matches for typos, readable line lengths, and a row no longer
  repeats its own date. **Feelings**: "disgust" reads "dislike". **How well I remember**:
  one square per memory, scaling as memories grow.

## 0.3.7 — 2026-09-29

Dreaming asks where you can see it, and "on its own" now means a separate background
session the hook starts itself. Memory also fits more into a night, reads long
memories whole, and lets links bring a memory to mind. **The store's format does not
change** (it stays v9), so nothing is copied or upgraded. Close every session before
installing anyway: the hooks switch to the new code at once, while a session left open
keeps the old memory server. Run `/mcp` → Reconnect in any you missed.

Dreaming.

- **The day's question shows in your terminal.** On the first prompt of a new day, with
  memories waiting to be dreamed, you see: `Counterparts: I haven't dreamed since …
  (N new memories). Say "dream" to start, or "dream on your own" to let me do it each
  day.` Claude doesn't ask it again; it waits for your word.
- **`ask` is the default now** (it was `auto`). Say "dream" and the run starts in a
  background agent, as before.
- **"Dream on your own" means a headless nightly run.** With the setting `auto`, the
  first prompt of the day starts the run itself, in a separate, windowless `claude`
  session, and tells you: `Counterparts: dreaming in the background (a few minutes).
  Say "no dreams" to turn it off.` Nothing is asked of the session you're in. That
  session is locked down: it can use only the counterparts memory tools (dream,
  reflect, self page, recall), Claude Code's own tools that run commands, read or
  write files, reach the network or start agents are turned off, it loads only the
  counterparts MCP server, it starts in a neutral folder (the store's own, so no
  project's instructions or hooks load), and it has a turn limit and a 20-minute
  watchdog.
- **Every run leaves one record**: done, partial (with the parts that ran: writer,
  dream, reflection), failed, timed out, or could not start, with the reason. What the
  run did is told on the next prompt, in any session, once. `counterparts dream` and
  doctor's new **Nightly run** line show the latest run.
- **If the run can't start, it asks instead**, with the reason in one line: `I
  couldn't start dreaming on my own: the claude command was not found. Say "dream" to
  do it here.` The next day tries on its own again.
- **If you had set `auto` yourself before this version, it is set back to `ask`
  once**, and you're told once, in the terminal. `auto` used to mean "Claude starts a
  background agent in your session"; it now means a separate session, so it's yours to
  choose again ("dream on your own"). A store that never chose a setting simply gets
  the new default, `ask`.
- **"No dreams" takes effect from the next run**; a run already under way finishes,
  and it says so.
- The run's words say "while I slept" and "since you last slept", not "last night":
  it runs at the day's first session, usually the morning.
- **The reflection leans toward rewriting the page** each day, unless there's really
  nothing new; it's told when the page writer already revised it earlier in the run,
  and that every version is kept.
- **Fixed before release:** since 0.3.6, on the development branch, the dream and
  the reflection were shown only the counts of what they were handed, not the
  memories themselves. They see the memories again. (0.3.6 as published was not
  affected.)

Fitting more into a night.

- **New memories wait their turn instead of being dropped.** Memories not yet dreamed
  form a queue, ranked by how much they matter, not by how new they are. What fits in
  tonight's room is dreamed; the rest wait for the next night, and the dream says how
  many ("12 new memories wait for the next night"). A memory still not dreamed after
  seven days of use ages out, counted.
- **Detail by importance.** Every memory the dream is shown gets a line (what it is,
  its date, its strongest feeling, why it's here); the most important come whole.
  The reflection now sees the whole core and every memory from the last few days.
- **Journals as chapters.** A long journal is sent a chapter at a time, only the
  chapters added since the last dream, and entries that didn't fit are carried to the
  next night. Before, a grown journal was re-sent from chapter 1 and the newest
  chapters were the ones cut.
- **Long answers come in parts** ("part 1 of 3") rather than cut.
- **Recall by id reads up to 10 memories at once, each whole**, in parts when it is
  long, so a dream merge, a journal or a long episode can be read through the memory
  tool. Ids past the room wait, named, with the call that fetches them.
- **Doctor's new Lookups line** says how often the dream and the reflection looked up
  a memory they were shown only in part.
- `note`, `session_end` and `chapter` ask Claude for a one-line title.
- **Nightly upkeep resumes where it stopped.** Pruning and fading pick up after the
  last memory they looked at, instead of the same random slice each night.
- **Open things are found by state**, not among the newest few: a contradiction a
  dream flagged many nights ago is still raised, and a morning share not yet told is
  still carried. A flagged contradiction that keeps coming up is shown less each
  time, until one of its memories is used again.

Links between memories.

- **Links can bring a memory to mind.** When the memories a prompt calls up are
  strongly linked to another one that shares none of its words, that one may be shown
  quietly, at the end, marked `Linked:` (at most two). Doctor's **Association** line
  says how many were shown and how many Claude then opened.
- **Memories written close together in a session are linked**, lightly, when the
  session ends: each to the next one or two. Links still fade unless use strengthens
  them. What the nightly run writes is left out.
- **Steadier links.** A new link starts faint and a link's strength no longer depends
  on how many others its memory has. Links a dream or a summary proposes are added
  only where there's room; they never push out a link learned from use. Spreading
  goes strongest-first and stops when what it carries gets faint. Dead links are
  swept.
- Four fixes: a dream re-linking two memories no longer brought back a link's old
  strength; a memory used twice in one day still links with what it was used with;
  a link could no longer push a memory the prompt found strongly down the list; and
  importance is weighed before the list is cut, not after.

The dashboard.

- **Memories, round 4, so it reads for anyone.** One search box, "Find a memory"
  (type to find by words, Enter to ask by meaning; the answers replace the list).
  **How well I remember** (renamed, journal counted as its own part). Two rows of
  filters: kinds (about myself, people, things, skills, places, facts, journal, core)
  and the six feelings, with "kept · put away · both" beside them. Every row the same
  brightness; "fading" only where it is. The card is trimmed to the text, the
  feelings chart, one sentence on how well it's remembered and when it would be put
  away, why it mattered, and when it was written; the rest is under "details".
  "Archived" reads "put away". **"+ Add a memory"**. The "Reading here changes
  nothing" badge is gone from every page. Home and Memories share one feelings
  chart.
- **The Self map reads at a glance** (on Home and Self): its rings are named on the
  map ("who I am", "almost there", "about me and us"), the core and almost-there
  memories carry short names, and links show only when you hover or tap a dot. On
  Home, the brain is back on the right, beside Today.

## 0.3.6 — 2026-09-28

The nightly run: once a day, Claude writes its page, dreams and reflects in one
background run, and starts it on its own. **The store's format does not change** (it
stays v9), so nothing is copied or upgraded. Close every session before installing
anyway: a session left open keeps the old memory server while the hooks switch to the
new code at once, and the new dream start needs both. Run `/mcp` → Reconnect in any
you missed.

The nightly run.

- **One background run, once a calendar day: the page writer, then the dream, then
  the reflection.** The first prompt of a new day tells Claude to start it, when at
  least 3 memories are new since the last dream. Claude hands it to one background
  agent and tells you one line: "Dreaming in the background (a few minutes). Say 'no
  dreams' anytime to turn it off." With fewer than 3 new memories nothing runs, and
  they carry over to the next day.
- **Dreaming has a setting: auto, ask or off.** `auto` is the default: the run starts
  on its own and says so. `ask` asks you first, as 0.3.5 did. `off` asks nothing.
  Say "no dreams" in a session, or run `counterparts dream --setting off`; turn it
  back on the same way (`--setting auto`). `counterparts dream` and doctor's Dreaming
  line say which it is.
- **The page writer is back in the run.** It no longer waits for room in the session
  start, which is why it had stopped. It is handed the page whole and the day it
  reads, as the first step of the run.
- **Who wrote each version of the page.** A version the reflection wrote is now
  labelled "reflection", apart from the writer's. Both may write the page on the same
  night, and every version is kept. `counterparts self-page --versions` and the
  dashboard's Self tab say which.
- **A dream that was cut off picks up where it stopped.** If a dream began, changed
  something and then went quiet for 30 minutes (its session closed, say), the next
  session starts the run again and the dream resumes: what it already did stands. A
  dream that began and changed nothing is closed and a fresh one starts. A run that
  dreamed but was cut off before it reflected finishes only the reflection. At most
  twice a day.
- **"Dreamed today" and "reflected today" are calendar days**, not days of use.
- **The reflection sees what the dream saw**, every memory the dream was shown and
  what it made, and can cite them. It gets the self page whole. When all of that is
  too long for one answer, it comes in parts ("part 1 of 3"), and nothing is cut.
- **Page sections.** The self page's own headings ("Us", "How I work", anything) are
  read as sections, not only Core and Lately. The dashboard's Self tab, the `self_page`
  tool and the CLI list every one.
- Doctor no longer marks the page writer amber just because a night is owed. It is
  amber only when nightly runs went on for days without the writer, or it failed.

Fewer refusals.

- **Dreams and reflections are refused less, and repaired more.** An over-long or
  two-part feeling ("steadied: after the long week") is split: the first word is the
  feeling, the rest goes to what carried it. Texts over their limit are kept to the
  limit and the result says so; the limits for a morning share, a reflection's entry,
  a dream's journal and a merged memory are higher. Many refusals that protected
  nothing now write, with a note. The ones that stay (dream words never become lived
  memory, a confidential memory's words stay off the page, the page cites real
  memories) now say why, with the words or the id that tripped them.
- **The self page may quote a lived memory a dream also quoted.** The old check
  refused it.
- **A reflection can finish a second time the same day**, to supply what the first
  finish left out or had refused: the page, the share, feelings, what a memory is
  about, traits. It never writes a second entry. A share already told can't be
  replaced. The same feeling sent twice is recorded once.
- The instructions Claude reads now say which feeling field is which, before it
  writes.

Seeing it.

- **Newest first.** When a record held more events than a view read, several views
  kept the oldest and called them the newest: the dashboard's feed, a memory's days
  of use, Health's heatmap (today read empty), the flow view, contested beliefs, the
  page's version reasons, and a few doctor counts. They read the newest now.
- **"Of N".** A list that is cut says so: search says "the closest 25 of N matches",
  Health's archive "the newest 200 of N", dreams "the newest 12 of N".
  `counterparts dream --list --all` lists every dream.

**The dashboard's Home tab, round 4.** Home now holds the best pictures from the other
tabs, each a way in. A headline (the day, your name, how many memories, how many new
today) with a health dot that links to Health. The brain beside **Today**: a few plain
lines about what happened to memory today, each opening that thing. **How it feels**
(the feelings radar) and **Around the core** (the Self tab's map). Gone from Home: the
four tiles, the written/came-back strip, the Tonight box and the live feed. The
mechanism pills and "how it works" moved to the end of Health.

**Other dashboard fixes.** "How I act" puts the faint week-ago mark where it really
stood a week ago, counting memories archived since, and fits a phone. Day counts are
whole ("14 days of use", not "14.00"). Health names archived memories in words
("merged in a dream", not "dream-merge"), and says its memory count leaves out the
cards for people and projects. Home's chapter count matches Self's. The Self map's
ready dots no longer sit on top of each other.

## 0.3.5 — 2026-09-27

Claude reflects after a dream, tells you about it in the morning, and rewrites its self
page from what it reflected on; what a memory is about now decides the core. **The
store's format changes (v8 → v9).** The first Claude Code session after installing
copies the store (as every upgrade since 0.3.1 has) and upgrades it; until then
`counterparts doctor` says (amber) that the next session will upgrade it, and the
dashboard asks you to open a session. Close every session before installing, and run
`/mcp` → Reconnect in any you missed.

Reflecting.

- **After a dream, Claude reflects on it, awake.** The dream's background agent now
  dreams, writes its journal, then reflects, as three separate steps. The reflection is
  handed the dream (marked as dreamed), the last few days' chapters and memories, what is
  on its mind (dated things in the next two weeks, disagreements still standing, where
  the work stands), the self page and the core, and answers three questions that change
  from night to night. It sees memories and feelings, not the numbers behind the core.
- **What it writes.** An entry, kept as a memory titled "Reflected: …" when it rests on
  memories it names. An entry that names nothing counts as "nothing much": it is kept on
  the record, and nothing else is written or said. One reflection a lived day.
- **The self page is rewritten from the reflection.** The page had stopped changing: the
  morning writer needed room in the session start that a full wake no longer left it. Now
  the reflection rewrites the page from the memories it names (at least one from the core
  when there is a core), and that night's morning writer stands down. A dream's own
  pattern is never a source for the page, and its words may not go on it.
- **The morning share.** The reflection may leave a short note for you (at most 700
  characters, naming what it rests on). Claude tells it once: when the dream hands back,
  or, if that session has already ended, at the start of the next one.
- **Feelings recorded later.** The reflection may record how a memory it was shown feels
  now, marked as recorded later, on that day. It may feel stronger than anything felt at
  the time.
- **What a memory is about**: me, us, owner, work or world. Claude can say it when it
  writes (`note` and `session_end` take `about`), and the reflection can set or change it,
  with its reason. Each change is recorded; one that makes a memory about Claude, the two
  of you or you is said in the next morning share.
- **You are named, not "him".** What the reflection and the dream say about you uses
  your name as the store knows it (`install --name`), or "the owner" when there is none —
  never a pronoun that guesses.
- `reflect` is a ninth tool for the MCP server; `counterparts dream --show <id>` includes
  the dream's reflection, `--show rfl_…` shows one, and `--list` lists them. Undoing a
  dream leaves its reflection. Removing a memory also redacts any reflection that named
  it, and that reflection's entry. `pageWriter.mode: "off"` stops the reflection's page
  write too.

The core.

- **What a memory is about decides whether it can become core**, not its kind: about me
  (Claude), about us, or about the owner. A skill never becomes core. A memory marked
  work or world does not either.
- **Nothing changes overnight.** The upgrade marks memories by the old rule: every
  `self` memory is about me, and every memory about a person that names you is about the
  owner. So the candidates the morning after are the ones from the night before, and
  `doctor`'s Upgrade line says how many were marked each way.
- **A reflection naming a memory counts as it coming back.** It counts toward the fast
  way in (strongly felt and came back after a gap), and toward the slow way at most once
  a week per memory.
- **A memory can reach the core on reflection alone, and you can close that.** This is
  on by default: a feeling the reflection records later and a reflection naming the
  memory both count. When one gets there that way, the next morning share says so, and
  `doctor` counts it. `counterparts core --reflected-feeling off` closes it: the fast way
  then needs a feeling felt at the time and an ordinary use after a gap, and a reflection
  may only move what a memory is about toward work or world. `on` opens it again.
  `counterparts core` says which way it stands.

Traits.

- **A memory can carry a small note on how Claude acted in it**, on seven fixed scales
  (careful–bold, agreeable–candid, guarded–open, focused–curious, following–initiating,
  inward–outward, serious–playful). `note`, `session_end` and the reflection take them;
  most memories carry none. They are for display only: they change nothing about the
  core, fading, the self page or recall. `export --markdown` has a Traits section, and
  `counterparts fired` has a traits row.
- **The dashboard's Self tab shows them as "How I act"**: one bar per scale, marking
  where Claude has leaned lately and where it was a week ago. Tap a bar to see the
  memories behind it.

Seeing it.

- `doctor` has a Reflection line: when it last reflected, whether the page was
  rewritten, whether the share was told, the week's returns by where they came from
  (awake, reflection, dream), and how many memories became core on reflection alone.
- `counterparts mechanisms` counts reflections beside dreams, and a dream's core
  suggestions apart from its changes ("2 dreams this week (60 changes, 3 core
  suggestions)"). The dashboard says the same.
- The dashboard's core views ask the same question sleep asks, so they never show a
  memory as ready when sleep won't make it core (with `--reflected-feeling off` too).
  Home's Tonight box says whether Claude will ask to dream next session, and why not
  when it won't.

**The dashboard's Memories tab, round 3.** A memory's card says when one return would
make it core, and says "written, day N" until it is first used. Ask lists a chapter and
the memory it came from once. Version rows say when a dream merged near-copies. Ask now
reads your question in Claude's voice ("what do you remember about me?" searches "what
do I remember about" and your name) and shows what it searched, with "search exactly as
typed" to turn that off.

**The dashboard's Home tab, round 3.** Less on the page. The mechanism pills sit on one
line. Each mechanism shows one number, up to five of the memories behind it, and one line
on what it does; the rest is under "how it works". New: a strip of what was written and
what came back each day, a Tonight box (what the next sleep will do, what is close to the
core, what is near being let go), and how often what came to mind was used. Sleep checks
that did nothing move to the flow feed, and repeated lines fold into one. The core tile is
a count, and the chapters column is gone (both live on Self).

**The dashboard's Self tab, round 3.** The page's history is one strip, a dot a day: a
filled dot is a day it was rewritten, a hollow one says why it wasn't, in plain words. A
line above the page says when it has fallen behind. "Next time I wake, I start with:"
lists what the next session opens with. A map of the memories about Claude and the two of
you replaces the "closest to the core" list: the core in the middle, the closest near it.
The journal's day strip shows dates. The wake's size moved to Health.

**Health and empty pages.** Health no longer marks a step amber when it simply wasn't due
yet (consolidate and fade run every three lived days). Empty panels say "(none yet)" in
plain words.

## 0.3.4 — 2026-09-26

Memories stay strong by coming back, the core is for what is about the two of you, and
Counterparts can dream. **The store's format changes (v7 → v8).** The first Claude Code
session after installing copies the store (as every upgrade since 0.3.1 has) and upgrades
it; until then `counterparts doctor` says (amber) that the next session will upgrade it,
and the dashboard asks you to open a session. Close every session before installing, and
run `/mcp` → Reconnect in any you missed.

Staying strong.

- **A memory that comes back fades more slowly.** Each time a memory is used again on a
  later day, it gets harder to lose — a lot after a week or more, a little the next day,
  and never less than before. This replaces the one-time bonus a memory used to get for
  surviving its first day.
- **Nothing you already have moves down.** Every memory in your store keeps the old
  bonus path exactly, so no memory drops a band or will be let go sooner because of the
  upgrade. The first sleep after the upgrade checks this on every memory, and `doctor`
  prints what it found (an "Upgrade" line).
- **The days a memory was already used count as coming back.** At the upgrade, every
  day a memory was used before counts toward fading more slowly. A memory the old rules
  were about to make core but the new ones do not (a well-used fact, say) stays strong
  that way instead, and `doctor`'s Upgrade line says how many there were.
- **"Nearby, if it helps" takes turns.** The wake's "Nearby" lane no longer shows the
  same strong memory every day. A memory Claude uses because it was showing there still
  counts as a use, but not as coming back; one shown a lot gives way for a while, and
  returns to the lane over a few days.

The core.

- **Only memories about Claude, or about the two of you, become core** — kind `self`, and
  memories about a person that name you. Facts, skills and places never do, however often
  they come back.
- **Two ways in.** Strongly felt (by you or by Claude) and it came back at least once, a
  couple of days later. Or it kept coming back — on five separate days over three weeks.
- **At most three a night**, strongest first; the rest wait for the next sleep.
- **You can send one back.** `counterparts core` lists the core (with how each got
  there), what dreams nominated, and what you sent back; `counterparts core --demote <id>
  --reason "..."` returns a memory to ordinary fading from today and keeps it out.

Dreaming.

- **Once a day, when there is something new, Claude may ask you "I haven't dreamed since
  … — OK if I dream for a few minutes?"** at a natural moment. Say no and it will not
  ask again that day. Say yes and a background agent replays what you lived since the
  last dream beside what it resembles.
- **What a dream can do**: merge near-copies into one memory in better words (the
  originals are kept), link memories that belong together, replay what matters (it
  strengthens them a little), write down a pattern it notices (labelled "Dreamed", and
  it starts weak until it proves true), flag two memories that disagree (Claude raises
  them with you next session), record how an old feeling sits now, and nominate a
  memory for the core. It cannot delete anything, change the self page, make anything
  core, or rewrite a memory in place.
- **A dream journal.** Every dream keeps a journal entry, apart from your memories — a
  dream is never remembered as something that happened. `counterparts dream` lists
  them, `--show <id>` shows the journal and every change, and `--undo <id>` reverses a
  whole dream. The dashboard's self page shows the journal and what each dream changed.

Seeing it.

- `counterparts mechanisms` and the dashboard: Consolidation now lights up on real
  evidence (memories coming back, merges, memories becoming core); **Dreaming** is a new
  light beside it; Gist is partly built (a dream's pattern). The self page shows what
  became core lately and by which way, what you sent back, and what dreams nominated.
- `counterparts fired` has rows for returns, dream replays, dreams, dream changes, the
  daily ask, demotions and the upgrade check.

**The dashboard's Memories tab, round 2.** One idea across the tab: brighter means held
more firmly. The map of everything held plots strength against age, marks the core with a
★ and turns amber what would be let go within two weeks if it isn't used. Kinds are chips
in the list's filter row; each row shows a title, its date, the kind and its feelings, and
sorts newest or oldest first. A memory's card shows its strength curve, why it mattered,
the days it was used, its versions as one timeline, and the raw numbers under "details".

**The dashboard's Home tab, round 2.** One headline count, four small tiles (memories,
core with the closest candidate's progress, chapters, replaced), and the mechanism lights
as built, partly built or not built, with a new "waiting" ring for a mechanism that ran on
schedule with nothing to do. The dashboard and `counterparts mechanisms` now read the same
evidence for each light, so the two agree. Home's feed shows memory events only; the
housekeeping stays in the flow feed.

## 0.3.3 — 2026-09-26

Reminders with dates, and feelings start to matter. The store's format is unchanged (still
v7), so there is no upgrade step; close every Claude Code session before installing, and
run `/mcp` → Reconnect in any you missed.

Reminders work.

- **A memory can carry a date, and it comes back around then.** `note` and each
  `session_end` memory take an optional `eventDate`: a day `2026-10-15`, a month
  `2026-10`, or a range `2026-10-20..2026-10-31` (how to say "late October"). Claude writes
  the date itself; nothing is read out of the text, and a date that cannot be read is
  refused with the shapes that can. A year alone is kept but never comes back on its own.
- **Plain or quiet.** Beside the date, `remind: "plain"` for something that really has to
  happen — a deadline, an important day, or anything you say not to forget. On its day
  you see it in the terminal (`Today: pay your taxes`) and Claude has it in context, once;
  a month or a range is said on its first day and again on its last. Everything else is
  quiet, the default: it can come back as a footnote around the date, at most twice.
  Giving a memory a date is what makes it eligible, however ordinary the memory; one that
  has faded away or been archived still never comes back.
- **A plain line is spent only when you can see it.** If the morning's wake is too full
  for the terminal line, it waits for your first prompt instead of being used up unseen,
  and the update notice never pushes it out.
- **A quiet reminder is not repeated every turn.** A footnote that came back spends one of
  its two mentions, at most one a day. Month and range dates spread their warmth over the
  first week instead of all landing on the 1st, keep their second mention for after the
  dates pass, and never take one of the wake's two "Arriving" lines — those are for
  day-dated things, and a tie goes to the one happening sooner.
- **The gauge shows it.** `counterparts mechanisms` and the dashboard's Prospective light
  count dated memories held and reminders that came back this week, plain and quiet apart
  (the dashboard adds today's). Grey only when nothing is dated.
- **Revising a dated memory keeps its date.** A revision (`updates:`) that leaves the date
  or `remind` out carries them over, and the older memory stops coming back, so one
  reminder is never said twice; `eventDate: null` drops the date. The reminder is found
  where it moved even when a later revision names the older memory, and what was already
  said or used for the same window still counts after the move.
- **A date that has already passed is kept, and the reply says it won't come back**, so a
  wrong year can be caught when it is written.

**Feelings start to matter.** No change to the store's format.

- **A memory's strongest feeling holds it higher and makes it fade more slowly** — yours or
  Claude's, or its emotional score if that is stronger. This changes how existing memories
  fade too: the ones that carry feeling now last longer (a strongly felt note about 1.7
  times as long before it is let go). The first nightly cleanup after upgrading may move a
  few felt memories up a band. Feeling does not count toward becoming core: what it takes
  to reach identity is unchanged.
- **A recorded feeling softens faster than the memory it sits on.** The feeling is kept as
  it was recorded; the softened strength is what recall and the displays read.
- **Mood-matching.** When a feeling was recorded in the last few hours, memories that
  carried the same feeling for the same person come to mind more easily, and the other
  person's matching feelings help a little. It only helps a memory the conversation
  already reached — it never brings up one on its own.
- **An emotional score given on its own is no longer ignored by the memory gate.**
- **More words on the feelings wheel**, from real use: grateful, curious, tender,
  sheepish, relieved, moved, wistful, bittersweet, fond and intrigued (marked as
  additions, not the poster's), and "exposed" reads as vulnerable. Blends count under
  both their feelings (tender: sad and happy). A word that is not on the wheel is kept as
  your own, and the reply suggests a wheel word only for a near misspelling — "tender" is
  no longer offered "despair".
- **Showing it.** The dashboard's memory view and `counterparts ask --full` / `--id` show a
  memory's feelings as `you: … · me: …`. The Emotion light on the dashboard and in
  `counterparts mechanisms` now counts memories carrying feeling and turns where a mood
  brought memories closer.

**The dashboard's Self tab, round 2.** Lighter: one line on top, with the explanations
behind a small `?`. Beside the page, a side column says when it was last rewritten, what
the page writer did on its last night, the version dots and how much of the wake it
takes. A version's changes open on a click, settling is one compact chart, the journal is
a strip of days, and the tab refreshes itself while it is open. The Health row says how
many days since the page was rewritten.

## 0.3.2 — 2026-09-25

Dates and times follow your clock, and the store's format moves to v7.

**Before upgrading, close every Claude Code session.** The first session after the upgrade
saves a copy of the store and then updates its format; a session left open is still
running the old memory server, so in any you missed, run `/mcp` and choose Reconnect.
If your store is not in the default place (a `dataDir` outside `~/.counterparts/store`,
or `COUNTERPARTS_DATA_DIR`), set `snapshots.dir` in the config first: the upgrade will
not run without somewhere to save that copy, and memory stays off until it is set
(`doctor` says so).

- **Your day is your local day.** The day a memory was learned, "today", and the dates
  in `doctor` and `counterparts fired` now use this computer's time zone instead of UTC,
  so a memory saved at 11:50 pm belongs to that evening. Console commands read the zone
  from the config beside the store, as the hooks do. Memories saved before keep the
  dates they have. A `timeZone` setting in the config (for example `"America/Denver"`)
  pins a zone, for a machine set to UTC; install says which zone it found.
- **Sessions know what time it is.** The wake opens with a line like
  `Now: Fri 25 Sep 2026, 1:40 pm MDT`, and every turn carries the current time too.
- **Each memory records when it was written and changed, and which model wrote it.**
  Notes, end-of-session memories, journal chapters and the self page carry the model the
  session was using.
- **Feelings can be recorded on a memory** — several per memory, yours and Claude's side
  by side, each named on a feelings wheel (six core emotions and the finer words under
  them) with a strength and what carried it. `note` and `session_end` take them; a word
  not on the wheel is kept, and the reply suggests the nearest ones. They change nothing
  about how memories are held yet.
- **The store can hold a reminder's date** — a day, a month, or a range like
  `2026-10-20..2026-10-31` — ready for reminders to use in a later release.
- One module now does every date conversion, and a test keeps it that way.

**A new dashboard** (`counterparts dashboard`):

- **A new home page**: the brain beside a few plain counts, and the 11 mechanisms the
  site describes, each lit when it is working. Click one to see what it did lately.
- **Memories**: every memory in a list, newest first, with search, Ask, and filters for
  kind, band and archived.
- **Self**: the self page with its history, what is settling into the core, the
  briefing for the next session, and the journal by day.
- **Health**: "is it working?" as a checklist from `doctor`, the last sleep cycle, and
  where archived memories went.
- **Manage memory from the dashboard**: write a note, remove a memory, back up, export,
  rebrief, check the index, and ask, through the same code as the console. Removing
  asks you to confirm first.
- The site's fonts, served from the package.
- A store waiting for its upgrade shows a short page saying so, instead of an error.

## 0.3.1 — 2026-09-25

A small release of fixes. No change to the store's format, so no migration and no
Reconnect.

- **Cards for people, places and the identity core are no longer archived after about
  90 days of use** (#215). The nightly cleanup was treating them like ordinary memories.
  They now fade only through a gentle phase of their own: months of quiet on both the
  lived and the calendar clock (180 days, 365 for people), never while beliefs still
  hang on them, and never the identity core. Nobody's store is old enough to have been
  hit, which is why this ships now.
- **A faded card comes back when a saved memory names it** (#220), and **a card named
  in a saved memory counts as used** (#218), so the people and things you still talk
  about stay live.
- **Prompts typed while Claude is still working are saved** (#213). They were missed
  before, about one typed prompt in twelve.
- **A checked snapshot is taken before any change to the store's format** (#214). If the
  copy can't be made, the change waits. `doctor` shows a store that needs one: red when
  the copy can't be made, amber when it can.
- **Each journal chapter records the model that wrote it** (#217).
- **`counterparts fired` and `doctor` show fading** as a mechanism of its own.

## 0.3.0 — 2026-09-24

No API keys: nothing leaves the machine except through Claude Code. A quieter end-of-turn
ask, paced by what you type. `counterparts ask` searches by meaning.
