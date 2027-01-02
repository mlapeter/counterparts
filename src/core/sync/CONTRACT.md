# `sync/` — CONTRACT

*This contract guides the work; it doesn't limit it. Anything here can be raised for discussion at any time and revised when there's a better way (constitution line 13).*

*Status, 2027-01-01: built, and not released. The doors record, every kind has its handler, `counterparts sync --on` turns it on, and the account's log runs in the hosted server. It lives on `sync/integration` only: no version on npm has it, and the online server doesn't run it. What is left is in §10.*

## 1. Purpose

One memory on a person's several computers. Each keeps the whole of it and works offline. What somebody does (a save, a correction, a delete, a use) becomes an ACTION, and the account keeps all of them in one order.

## 2. Brain analog

None. A person has one brain; this is what lets one memory be in two places.

## 3. Keeps

- **Off is off.** With sync off the store does what it did before this module: `withAction(write)` is `write()`. Nobody is synced who didn't turn it on.
- **One memory, one account.** A store is tied to the account its person said yes to (`adapters/sync/account.ts#accountOf`), and stays tied when sync is turned off. `sync --leave-account` cuts the tie, for an account that is gone for good: a person types it in a terminal; the memories and the copies from before stay. The tie, the switch, the sign-in, the log and what is owed to it are written in one step (`round.ts#turnOn`), after the yes and after asking once more whether another account was there before: killed anywhere, a computer is as it was or on with all of it. Every round asks whose each token is before anything else, and sends and reads nothing if that isn't the tied account or either isn't known. A store that has synced and whose note of the account is gone or can't be read takes nobody's yes (`account.ts#tieOf`).
- **A sign-in is this computer's user's, and nothing that travels with the folder is enough.** Two locks, and both must hold (`adapters/sync/this-computer.ts`, `here.ts`):
  1. The sign-in in the store's folder is encrypted. Its key is in the user's own place on this computer, one file (mode 600) for each sign-in: `~/Library/Application Support/counterparts/` on a Mac, `$XDG_STATE_HOME` or `~/.local/state/counterparts/` on Linux, `%LOCALAPPDATA%\counterparts` on Windows. The folder alone opens no account, in any program's hands.
  2. The folder is the one that signed in: the same inode, and the time it was made within a millisecond where both are known, otherwise the same path too. For a copy on the same computer, and for a home folder moved whole to a new one.
  Either one failing: the sign-in counts as none, nothing is sent or read, the person is told, and signing in there makes it a computer of its own. A folder moved on the same disk stays signed in. A disk that gives new inodes each time asks each time. Where the place for the key can't be used, or the disk can't tell a folder from its copy, sync isn't turned on, with the reason; where the key can't be read later, sync pauses, says why, and goes on by itself. Never by the folder alone. Turning off, an ended sign-in and uninstalling take the key along and end the sign-in on the server; where it can't be reached, the person is told that the account page still lists this computer. A plugin uninstalled beside an npm install leaves the sign-in to that one, and says so. A key left behind opens nothing: doctor says how many there are, and the next turning on removes what a killed program left (halves of files, and keys whose folder is there and goes by another, a day old). KNOWN LIMITS, not caught: a disk copied block by block, the image of a virtual machine or a container, and somebody who copies both the folder and the user's own files on purpose, or changes the place written in the folder to one of theirs (it is believed wherever it points). Nor, on one computer and for one user: two disks that keep no time of making (ExFAT sticks, as macOS reads them), each with the store as its top folder, in the same place one after the other. That one stays in the person's own account. A renewal replaces or forgets only the sign-in it asked with.
- **Turning on holds no other window up.** Rows are read and queued in short writes, with room for others between them. What changes meanwhile is told after what was read of it, and each batch goes by the deletes, the folders and the switch as they are when it is sent, in the one write that marks it sent. Rows read anew once the log brought something take the old entries' place one by one: cut short, the queue is as it was; an entry the new reading doesn't bring again stays, unless there is a reason (`merge/still-owed.ts`). What came from another computer is not told again from here; of a memory's row that holds only where the other's was seen, as it landed, to say everything there was about it here (`apply.ts#saidAll`, `merge/says-all.ts`). Otherwise this computer's own goes too, and the two are joined everywhere. Whose a memory is, said differently on two: the person's word, then a session's, then a night's, and between equals the later one (`handlers/about.ts`). KNOWN LIMIT: what is taken OFF a memory while sync is off is not written down. A tag removed on one computer with sync off comes back once sync is on, if another computer or the online memory still has it, and has to be taken off once more. Measured 2027-01-01 on a busy M-series laptop with 50,000 memories: on after 10 s, all sent after a minute, and another window's 174 saves, corrections and deletes meanwhile waited 0.85 s at the longest (`test/sync-d-long-write.test.ts`; a save gives up after 5 s, `BUSY_TIMEOUT_MS`).
- **Actions, not rows and not diffs**, with what the door carried over from an earlier memory in them (`as-written.ts`).
- **The change and its action commit together** (`Store#withAction`), and so do what arrives and the cursor (`applyIncoming`).
- **An id minted once** and reused on every retry. The first merge's rows have ids fixed by what made them; a night's results keep theirs in the queue, under one claim (§11).
- **One entry never stops the ones after it.** What can't be applied is kept, with its reason.
- **Each computer does its own arithmetic.** Use marks are shared; lived days, strength, pruning and the duplicate pass are not.

## 4. Drops

- Folder paths and lived-day numbers (`travel.ts`).
- The librarian's own archives: two stores pick different survivors of one pair, so each keeps its own live and archives for itself. **One exception**: when the ONLINE memory sends its rows again (its log was emptied), what its librarian archived goes too, marked `archived`, and arrives out of recall. Why: by then the entry that first brought such a memory has lost its words, so a computer that joins later would never get it, and whatever is done to it where it is still live would wait there for good. A store that has the memory already keeps its own copy as it is, live or not, and an archived card never becomes a live one by its name. Brought back online, it comes back there. Not sent even then: deletes from before deletes had a day (`removed-by-owner`), starters, card facts, topics, and what a folder keeps.
- What a night made from a memory that stays on a computer, at any remove (a merge, a gist, a fold, a reflection with its entry, a belief's new wording): it has that memory's words, in whatever words. One kept source keeps the whole, and so does a dream that doesn't say what it used, where any memory is kept. It is written down (`sync_local`), so nothing done to it later sends it. One that the account may have already goes on as it was. The rule is `merge/rows.ts#madeOfKept`.
- A card's other name that only a memory staying here says: off the card, its list of names and its earlier wordings.
- What use has linked (`edges`, `cue_edges`): weights by lived day, which mean another day elsewhere. Each store learns its own. A move-in counts them (`MergeStoresReport.links`) and the page says they weren't brought.
- Nothing for how a tag or a name looks: `/loop` and `~/dotfiles` are words there, and a path everywhere else.
- Sent words: once the log has an entry, the queue keeps its number and not its text. After a log reset the rows are read again (the first merge's reader), not the queue.

## 5. Guarantees

- **G1** The same action applied any number of times changes the store once.
- **A row read twice says the same.** The id of an entry read from a row is the computer, the row, and everything the entry says of it: its number of changes and the moment of the last, and a keyed print of its words, tags, feelings, nudges, people and other names (`merge/rows.ts#keyOf`). Nothing new: the same id, and nothing is added. Anything new, its number or not: another id, and it goes. Never a plain hash of words or of a path, which could be guessed from an id that outlives an erase.
- **G2** An action before its target waits, and lands before whatever follows that target in the log.
- **G3** Delete beats edit: a change to an erased memory is finished with (`moot`), and one to a memory on its 24 hours waits for what becomes of it.
- **G4** An unknown kind, a newer entry, one that can't be read, one that throws: set aside, the cursor moves on. A fault of the disk or the lock stops the page instead, and nothing of it lands.
- **G5** What arrives is never recorded as done here.
- **G6** Recording never fails a write. A draft that holds a path or a lived day loses its payload and is kept `refused`; the memory is saved.
- **G7** An erase empties the erased memory's words in every kept entry, by the envelope's `words`, in the erase's own transaction (`blankWords`). One that arrives later with those words is `moot`, whatever its kind, and nothing of it is kept. `words` is all or nothing: a page or a journal that names an erased memory goes whole.
- **G8** A store restored from an older backup takes back what it had itself sent since: only ids in `sync_applied` count as known, never "my own computer's".
- **G9** An older build writing to a synced store isn't refused, and leaves when it began (`gapSince`), so a newer one can send those rows.

## 6. The path of one action

`door → Store#withAction → describe.ts, record.ts → sync_queue → AccountLog.append → AccountLog.read → applyIncoming → handlers/<kind>.ts → a store door`

- **When it goes**: in a round (`adapters/sync/round.ts`), run by the background worker and by `counterparts sync --now`, never by a hook or a tool call. A round reads to the end first, lets what is due be erased, and then sends. One that didn't read to the end sends nothing.
- **Over the wire**: `adapters/sync/http-log.ts` on a person's computer, `hosted/src/sync-door.ts` and `sync-log.ts` on the server. The online memory is one more reader of the log, by the same `applyIncoming`.
- **Adding a kind**: `types.ts#Payloads`, `kinds.ts#KINDS`, a handler file, `handlers/index.ts`. It does not compile until all four have it. `ENTRY_FORMAT` goes up only when an existing payload changes meaning.
- **A handler** is synchronous, puts every id through `ctx.here()`, passes `action.at` as `authoredAt`, and answers in codes, never the payload's words. It runs in a savepoint (`Store#syncStep`, `applying`, so nothing it writes is recorded again); the word index is written outside it, so a handler that writes and then says no can leave an index row with no memory (readers skip it; `pruneDeadIndex` clears it).
- **A door** wraps what it does in `withAction` (`Store#door` where an observer may stand too). What it did is read off its writes (`describe.ts`), so most doors say nothing themselves. With sync on that is one transaction: synchronous, no embedder call inside. It may hold several store writes and describe several actions. Three things about `remember` (`counterpart-deposit.ts`, `mcp/server.ts`):
  - every `await` of a deposit comes before its mint, so mint to last write is one `withAction`;
  - the proposal ledger is a file and doesn't roll back. With sync on it is claimed once the door has committed (`Store#recordingNow` says whether one is open): claimed earlier, a later throw would leave words claimed and no memory;
  - feelings, nudges and the about mark are written after the deposit returns, so they are actions of their own, in a door each.
- **A file isn't in the transaction** either, whoever writes it: a chapter's copy in `journal/` is written after the door, or the arriving page, has been kept (`counterpart.ts#chapterFiles`, `apply.ts#withChapterFiles`), and only where the chapter has a file already. One that can't be written waits for the next boundary.
- **SQL of your own** goes in your own file over `tables.db`, on `sync_*` tables only.

## 7. Store format 16

One change, for every phase. Thirteen empty tables, no new column on an old table.

| Table | For |
|---|---|
| `sync_state` | on or off, this computer's id, the log it follows, the cursor, the gap |
| `sync_queue` | what this computer did, to send |
| `sync_applied` | every action whose effect is here |
| `sync_aside` | waiting, or set aside |
| `sync_refs` | whose words a kept entry carries, and what it waits for |
| `sync_same` | one thing, two ids |
| `sync_local` | what stays on this computer |
| `sync_uses` | one use mark per memory per day |
| `sync_nights` | a night's claim, and how far its results got |
| `sync_clashes` | two computers disagreed: what to tell the person, or the next night |
| `sync_folders` | a folder's git address |
| `sync_log`, `sync_computers` | the account's side: the log, and who reads it |

Deletes need no column: `removal_record` keeps its own instants, and an undo waiting to be heard is a `release` in the queue (`unsentNaming`). Nights need none on `dreams`: `sync_nights` names the computer and the dream. Use marks need their own table, because `returns` is keyed by lived day.

None of these tables goes along in a move-in. `SHIPPED_STORE_FORMAT` stays 15 until the release that ships 16.

## 8. Defaults picked where there was no rule

In `defaults.ts`, each open to change. A handoff with no git address, and a memory saved in a fenced folder, stay on their computer. A fact true of one computer travels, with that computer's id on it. A night is undone on the computer that ran it. Three kinds of named setting travel: the first meeting being done, its answers, and "these two tags are not the same". On merge day an archive by a person or a session travels (so does a summary that told only of a deleted memory), a delete goes as a delete, and the librarian's stay.

**Going back after a merge** (`unmerge`, `merge/since.ts`) asks no clock. Right after a merge the ids of what the store holds, and keyed prints of each thing on a memory, are written beside the copy from before; what it holds later and the note doesn't was said here since, and is carried into the copy. Before a second merge, what was said online since the first goes into the kept copy and the note is made again, so an undo only ever tells what was said since the last one. A delete that stands now stands after, whoever made it. Only a copy with no note (made when a computer first synced) goes by the moments on the entries.

**A settle and what it did travel once** (`merge/rows.ts`). A memory a settle weakened goes as strong as it was without that settle, and one it took out of recall goes in recall: the settle does both where it arrives, and so its undo can put both back. Where the other memory of the pair stays on its computer no settle is sent, and the memory goes as it stands. A settle taken back is sent too (`settle.undo`); put together from a file, it takes back only the settle that computer brought, if that still stands.

**What stands when two computers said different things** (`handlers/stands.ts`, `land.ts`, `named.ts`, `last-word.ts`; 2027-01-01). Worked out from everything that was said and not taken back, never from what a store happens to hold, so every computer ends the same whatever order it hears things in, and so does a new one that reads the log from its start.
- *Two answers about one pair*: who decided comes first: the person, then a session, then a dream. Between equals, the one given later, by the moment in its own entry and not by its place in the log.
- *A clock that runs ahead doesn't win*: no moment counts as later than the account's own time when the entry arrived. A row read again carries that time (`first.came`). The same for corrections of one memory's fields; changes by one computer keep their own order.
- *The one that gave way is kept*. Whoever gave it is told once, on that computer, with the command that puts it back; that new answer is then the latest (`stand-news.ts`). When the one that stood is taken back, the one it had beaten stands again, and the undo says so. On one computer nothing changes: the door goes on refusing a second settle until the first is undone.
- *An undo names what it takes back* (`of`: its moment and its computer), and never hits another made since or apart. One without a name, or naming one that isn't there, changes nothing and is told. What is taken back is taken back for good, whichever of the two comes first, and also when the pair's other memory is on a delete or erased.
- *Out of recall* as long as one thing that put it there stands. Two replacements of one memory made apart: the later takes its place, and both are kept. A memory whose correction is erased stays put away, and one that was changed stays faded and labelled earlier, as on one computer.
- *Which of two is right* (`handlers/two-kept.ts`, 2027-01-02): a memory corrected on two computers that hadn't heard of each other leaves both corrections, and they are one open question, which every computer finds by itself, under one id. One computer never takes both, so nobody had been asked. The doors, as run: `remember` with `updates` and `how: corrected`; `remember` and then `settle` with `corrected`; and `remember` with `updates` on a line that says what is so now. Not `changed`, which is what `updates` means without a `how`: one computer takes that twice as well. Between three it is one question at a time, the two given first and after an answer the next. One that was itself corrected since is asked about as what it became. None between two that say the same words, and none about one that is on a delete or erased: an undo brings it back. Where the memory they corrected is erased, nothing more is asked.
- *The same words on two computers, one corrected before it heard of the other* (`said-again.ts`, 2027-01-02): one memory, and the correction stands, whichever the account heard first. A `save` names the memories with its words that its computer had already (`again`), and is none of those; one that names none is the old memory under another id. No clock decides. **The door counts what came by sync as said** (`cameSaying`): the same words again are a repeat, as they are for words said here, in the same project as far as anybody can tell (one without a git address travels without it). So a second memory comes to be only where one computer would make one too: said in another project, said over the correction (`updates` names it), or said once the correction was let go or erased. It is then a memory of its own on every computer, beside the correction. While the correction is on its 24 hours the old words are still a repeat. Only what gave way counts as replaced: one that faded, or that a person put away, hides nothing told anew. On the computer that said them first the door goes by its own ledger, as without sync: always a repeat there, until #1254 is joined. **A known limit** (`INTERFACE-GAPS.md`, "said unheard"): where the correction is deleted or erased before a computer that hadn't heard says the old words, those are put away on every computer with nothing in their place.
- *A place in the core*: the last keep or let-go in the log, against the settles over that memory: whichever was given later. *Two tags read as one*: the last word in the log for each tag; of two that would close a ring ("a reads as b", "b reads as a") the earlier holds. In both, a row read again counts only over what is older than it: a computer that had sync off for a week tells what was so then.

- *Whose a memory is* (`handlers/about.ts`): each marking says which ones it replaced, as far as it knew, and those are gone. Of two that didn't know each other, the person's stands before a session's, a session's before a night's; between equals, the later. A memory that takes another's place gets its mark as a marking, made once, where the replacement is made.

**A tag taken off while sync was off** is a known limit: it comes back, since the rows say which tags there are and not which were taken off.

**A tag taken off, not sent yet when its memory is deleted**, comes back with the undo of that delete, on every computer: the entry is taken back with the memory, and the rows say which tags there are and not which were taken off. A known limit too.

**Handoffs of a project never opened here** wait on a computer as long as the online memory carries one (30 days), outside the limit on what may wait, and then end. They keep nothing else out.

**A night's merge made while sync was off** is a known limit. The others get the merged memory and not that it was made of two: the two stay in recall there beside it, until their own nights see it. A person who asks there finds the same thing said twice, in two wordings. Nothing is lost.

**A night's merge that is deleted on the computer that dreamed it, where sync goes off and on before the erase**, is a known limit: what it was made of is back in recall everywhere, and now and then stays half as strong on one computer. No words are lost.

**An answer given just before one of the two is deleted** is a known limit: where the delete is made on the same computer before the answer was sent, it may hold only there. A memory it brought back ("both are true" over a correction) stays put away on the others, readable by its id. No words are lost.

**A memory that was replaced and is also core** may differ in strength, a known limit: "changed" halves the older one, but not one that is core, which only pressure moves. So a computer that hears the core mark first skips the halving. The words, and what is in recall, are the same everywhere, and a core memory's strength is whole while it is core: it shows only once the memory leaves the core. What a fix would take: `INTERFACE-GAPS.md` §1.

**Two small differences that can stay** are known limits too; neither says a word of anything, and no memory is missing. A memory replaced by one that was erased since is put away on every computer, and only some of them name what replaced it: opened by its id, it says "Replaced by" and the erased memory's id there. And an open question between two memories that took one's place, closed again before the others heard of both, is noted as withdrawn on the computer that had asked it, and not at all on the others: nobody is asked anything.

**What comes for a memory on a delete** (`merge/meet.ts`) waits as needing it: an undo lets it land in the log's order, an erase empties it.

**A card's text that says a name only a memory kept here says**, in a sentence, stays here whole; its plain name goes (`as-written.ts#cardToSend`). A card named after the home folder stays.

**A folder's own memories** (`waiting.ts`; working default, 2027-01-01). Whether a folder keeps its memories here is asked when a change is recorded and again when it would go.

- **Its setting can't be read:** everything with words about its memories waits in the queue, and so does a whole night that touched one. It goes, or leaves the queue, once the setting reads.
- **It is off, and the account never had the memory:** it stays, with what was made from it.
- **It is off, and the account has the memory:** what it shared stays shared. What is new about it (a correction, a feeling, a tag, a name, a memory made from it) waits here, and goes if the folder is turned on again. This replaces "what may have gone is followed": turning a folder off is a person saying that its words stay here, and a correction carries new ones.
- **Always:** a delete and its undo go. A mark without words goes too, unless an earlier change to the same memory waits: then it waits behind it, so the others never have the later one alone.
- **Once the log was reset** the new one never had what the old one had, so a memory of a folder that is off stays, until another computer tells the new log of it.
- **A dream's journal** that was shown such a memory waits with it; the rest of that night goes.
- The status counts both (`Store#heldForFolders`, `heldForOffFolders`), and what stays for what it was made from.

**A night's own words** (working default, 2027-01-01). Whatever a night writes while a memory that stays here was before it, and whose source it doesn't say, stays here. What it had before it: what its dream and reflection are written down as shown, the memories of its day, and the page it read (`page-cut.ts`). Every field, and what covers it:

| Written by a night | When it had a memory that stays |
|---|---|
| a merge, a gist, a fold, with title and tags; a belief, new or reworded | goes, unless a memory it names as its source stays (`made-from.ts`), or one it doesn't name whose words it has (below) |
| a dream's title and journal; a reflection's entry, title, share, questions | the whole stays when anything it was shown stays (`made-from.ts`) |
| a line set down from my page, its why, and the practice it became | stay when the line or the night had one (`made-from.ts`) |
| my page, and the reason it was written for | the page goes without such sentences; the reason becomes "amended" (`page-cut.ts`) |
| why one memory holds over another (`settle`, `settle.undo`) | **the act goes, its `why` is null** (`night-words.ts`, as the four below) |
| what carried a feeling or a nudge, and a feeling's own word | the act goes; the words are left out, and the word becomes its core's |
| why a memory is about me, us, work | the act goes, its `why` is null |
| why an open question was closed, and what shows it | the close goes without both |
| a tag, and two tags read as one or kept apart | a tag is all word: it stays, unless the memory it is on says it, or something that travels has it by another hand |
| a nomination to the core, a belief it only proposed, the night's own line | told to nobody |
| a pair that disagrees, a link, what kind a card is, a use, a replay | no words of its own |

A session's `why` for an answer goes as its saves do, unless it saved in a folder that stays or used a memory that stays. A chapter that says it drew on one (`drewOn`) stays with its summary. Settings that can't be read: the entry waits whole. A reason left out isn't sent later if the folder is turned on again.

**My page, and a memory that stays here** (`page-cut.ts`; working default, 2027-01-01).

- The copy that is sent goes without each sentence that rests on such a memory, at any remove, in every earlier version and in the first merge. Its ids and the short version go too, and the reason becomes "amended". A line set down off the page and a practice moved to a skill stay with what they rested on.
- The page here keeps every sentence. What was left out is written down by version, so a page that comes back gets them back in their places; lacking them never reads as somebody having taken them out.
- A sentence rests on what was said of it. A night's with nothing said of it rests on what that night had before it. One of the person's or a session's rests on nothing and goes. So does one the others have already, and one that stood before that night.
- A night isn't shown those sentences (`Self#nightPage`): not the page's writer, the dream, the reflection, their recall, nor the host's wake. What it writes gets them back (`revisePage`), and it is told only the room that is left. It reads no memory that stays here either, whatever that memory's folder is set to now. So its new sentences go like any others, but for the next line. With none held, or sync off, a night is as it was.
- **A folder turned off after a night read from it, and before the night's page went** (`PageHistory#bornAt`). The night can have said it in other words, and no words tell. So everything that night first wrote on the page stays here, also where it names an open source, and so does what a later night wrote with those sentences before it. It is asked each round before it sends, of the folders as they are then, and the sentences go once the folder is on again. What had gone by then is settled. A memory saved in a folder that had long been off doesn't count against a sentence with a source: no night is shown one.
- **Such a sentence leaves the page only when the person, or a writer who saw it, takes it out** (`keptFromNight`). What is put back is found as the page stands at the write: what stays here then, and what any part of a night was shown the page without. So it holds when the page changed since the night read it, the folder or sync was switched, or hours went by. It is noted by sentence and run (`night.kept`) until another night is shown the sentence. Where that note can't be read, the night's page isn't written and the record says `held-unknown`. A writer that read this very page with the sentence on it, and no reading without, may take it out or reword it, whatever the folder says by then. A session whose server began again since its night read the page goes by the same note.
- **What is written down of a copy** (`page.copy.<print>`) **goes with the entry when that is taken back unsent** (`SyncTables#takeOut`): it said what was held as it was to go. One that can't be read goes too, with what waits, and the page is read again as the folders are then (`settlePage`).
- That goes for every part of a night's run and for a session with a part of one under way, whichever door it writes by. Such a session is told how many were put back. "Remove it now" does take one out.
- Over its room, a night is held to its own words only, and is told only their size. A sentence put back stands beside what it stood beside (in a paragraph of its own where the two would read as one), or else as many paragraphs under its heading as before.
- A night run inside a session has that session's wake, page and all: what it is shown is cut too, but its uncited sentences stay.
- A sentence said twice in one paragraph comes back once.
- Not looked at: a heading's own words while anything under it goes, and what stands in a code fence.
- The status says how many sentences are only here.

**What a night had before it** (`handed.ts`, `note-handed.ts`; working default, 2027-01-01). Its bundles, its days' memories and the page; and what it opened itself or its session was told while awake. That is noted where every text leaves, a tool's answer or a hook's, by the ids in it and by the words of the memories that stay (six in a row, or a title of two telling words). So recall, the wake, and the near ones `remember` shows all count. Its reasons, tags, page sentences, journal and reflection are held by it. A session's settle is too.
- Claude Code starts the memory server without saying for which session; a first claim binds it. Until then the session is looked for by the process that started it. What was handed before the server knew is also kept in its memory and counts for the night it then runs. Where nobody can say which session it is, it is noted under none (`mcp`), and a night of a server that wasn't told its session takes what stands there of the last three days: too much rather than too little.
- One row an id, so two processes lose nothing of each other's. A month on, a note goes once its memory may travel or is gone (`tidyHanded`).
- The words are looked for the other way round: what is made ready is the text's, and each memory is read past it once. A hook is a new process each time, and nothing of a memory's words is kept on disk for this.
- Ids only, under the session, and under the night's date once a part of the night runs in it. An id the account doesn't have yet is noted too: it may still come to stay. With sync off it is noted only where a folder keeps its own, as those nights go once sync is on.
- Not seen: a kept memory told in other words, without its id. What a session itself says in a save, a chapter that names no source, or a handoff goes, by night as by day.
- The nightly run's own children are closed to every memory that stays here.
- With sync off a night's prompts are what they were. "Name every memory" is said only with sync on. A chapter's `drewOn` is kept in its row either way; with sync off nothing reads it.

**A source a night didn't name** (`unnamed-sources.ts`; working default, 2027-01-01). The night is asked to name every memory a new text draws on. Its merges, gists, folds and beliefs are also compared with the memories that stay here and that the night had before it. One it quotes (six words in a row) or has two telling words of counts as its source, so the text stays and the status counts it. A word doesn't tell when a source it names says it, or any open memory the night had.
- **A paraphrase still gets through**: the same thing in other words, or with one telling word.
- It also holds back some that took nothing. On invented nights none of 55; over long notes of one project, where much of the wording is shared, 2 to 10 in 100.
- **Not the measure an erase uses** (`core/likeness.ts`), compared 2027-01-01. That one knows nothing of what the night's open memories say, so it asks for four shared words. Of 35 quotations and rewordings it finds 30 and this finds all: it misses 5 of 12 light ones. An erase's own 80 both find.
- **It goes when its source may**: with a folder turned on again, or settings that read again. A memory first saved while its folder kept its memories here stays for good, and so does what was made from it.

**A reason goes with the memory it hangs on** (`kinds.ts`, working default, 2027-01-01). Somebody's reason can quote a memory, so the erase of that memory reaches it, in the log, in what waits and on the rows. Each kind says for itself what it can hold of somebody's words (`wrote`) and which memories they are about (`words`, and `reasonOn` for those only the reason is about).

| what somebody wrote | goes with |
|---|---|
| a memory's words, a card's, an addition, a feeling, a trait, a tag, why it is about something, is kept or was let go, a reminder's note | that memory |
| why it was put away (`archive`), why it came back, why a handoff was retired, why it changed (`revise`, and on its earlier versions) | that memory |
| why one gave way to another, or came back from it | the one that gave way: whole. The other: the reason becomes "(no longer kept)", and the act stands |
| why two that disagree were settled, or that was undone | either of the two |
| a night's journal and title, a reflection | each memory it was shown or names |
| why my page changed, and its words | none by id: looked for by its words (`quoted.ts`) |
| a setting, a tag read as another, a project's address | none |

A reason that is a code ("user-deleted") stays, since undoing goes by it. Free text is never part of a key that outlives the memory: of a reason a key says only that there was one, and the keys with a memory's tags go in its erase. `hosted/test/sync-a-reasons.test.ts` looks for the bytes, online and on each computer, and has a line for every kind.

**Starter notes** (`core/told.ts`, `starters.ts`). Each computer planted its own, and an update writes those nobody changed anew, as the store opens and outside any door. Of those nothing is sent. Before the first entry that names one, the log is told which starter it is, and there the two are one: a corrected one takes the place of the other's untouched one, and a let-go, a delete, a tag or a use reaches it. Corrected on both, both wordings stand, as for any memory corrected on two computers. One that a store doesn't have, or has in words its person wrote over it, is left as it is there, and what names it is done with, so nothing waits for it. The entry that only says which starter it is has our words and nobody's (`onlyIntroduces`), so it stays in the log whole when words go for their age or with an erase: a computer that was off, or joins later, finds by it which of its own was let go of or deleted, and its own goes too. Had its person put that one in other words before it heard, those stay, and come to the others as a memory of their own, also where the starter is erased by then. **Limit:** a log begun anew has no such entry for a starter erased before that, so a computer that joins after has its own untouched one. `test/sync-a-starters.test.ts`, `hosted/test/sync-a-starters.test.ts`.

**A store that joins** runs its once-per-store repair of card kinds first, so it only ever touches its own old cards.

## 9. FILE OWNERSHIP

Five builders, no file with two. What isn't listed belongs to nobody: ask before editing. `docs/`, `CHANGELOG`, `test/sync-shape.test.ts` and this file are the integration pass's. New tests go in your own files, `test/sync-<letter>-*.test.ts` (B and C: `hosted/test/sync-<letter>-*.test.ts` too).

| | Owns |
|---|---|
| **A. Recording, and the migration** | `src/core/store/**`. In this directory: `types.ts`, `kinds.ts`, `tables.ts`, `record.ts`, `travel.ts`, `defaults.ts`, `starters.ts`, `as-written.ts` (frozen: another builder who needs a change asks A). The write doors that record: `src/core/counterpart*.ts`, `mint.ts`, `revision.ts`, `reconsolidation.ts`, `core/remember/`, `core/self/**` but E's files, `core/handoff/`, `core/prospective/`, `core/schemas/`, `core/onboarding.ts`, `src/adapters/mcp/**`, `src/adapters/scopes.ts` (and who calls `keepHere` for a fenced folder), and the write commands in `src/adapters/cli/` that no one else has below. `creditMark`'s arithmetic. |
| **B. The account's log** | `log.ts` (frozen: D and E build on it, so a change is agreed with them), `fake-log.ts`. All of `hosted/` but C's files, the HTTP routes and `app.ts` included. New: `hosted/src/sync-log.ts` over `sync_log`, `sync_refs`, `sync_nights`, `sync_computers`. |
| **C. The first merge, and what stands** | New `merge/` in this directory (reads a store's rows into drafts, pairs what is plainly the same). `named.ts`, `last-word.ts`, `tag-words.ts`, `stand-news.ts`, `handlers/words.ts`, `handlers/stands.ts`, `handlers/land.ts`, `handlers/order.ts`. `hosted/src/move-in.ts`, `move-in-stage.ts`, `move-in-stage-bin.ts` and their tests. `src/adapters/cli/move-up.ts`, `export.ts`. |
| **D. Ongoing sync, sign-in** | `apply.ts`, `handlers/index.ts`, `handlers/not-built.ts` and every handler but C's and E's. New `src/adapters/sync/**` (the log over HTTPS, sender, receiver, sign-in, a folder's git address). The command list: `cli/commands.ts`, `cli/help.ts`, new `cli/commands-sync.ts`; `cli/commands-import.ts`. The worker's wiring: `claude-code/bin/runner.ts`, `adapters/lifecycle.ts`, `claude-code/hooks.ts`. Doctor and status lines (`claude-code/doctor*.ts`). |
| **E. Deletes and nights** | Handlers `hold`, `release`, `erase`, `delete-found`, `page-write`, `night`, `reflection`, `night-undone`. New `deletes.ts` and `nights.ts` here. `src/core/removal-hold.ts`, `other-words.ts`, `src/adapters/cli/removal.ts`, `commands-remove.ts`; `src/core/dream/**`, `src/core/sleep/**` (the night's "same as" link); `page.ts`, `mentions.ts` and `deleted-titles.ts` in `src/core/self/`; `claude-code/night-*.ts`. E records its own doors in those files. |

Two seams to agree by message, not by editing: what the memory server tells a person about a delete found elsewhere (E writes the words in `deletes.ts`, A calls them from `mcp/`), and when the worker asks for a night (E exports it from `nights.ts`, D calls it from `runner.ts`).

**Who can start now**

- **A** now. It is the longest wait for others: `save`, `revise` and the deletes recording first.
- **B** now. `log.ts` is all it needs.
- **C** now, on two temp stores and `FakeLog`. `as-written.ts` and the author's instant are real. To see a merge land it needs D's `save`, `revise`, `supersede` and `archive` handlers.
- **D** now, handlers first (those four before the rest), then the sender and receiver against `FakeLog`. The `use` handler needs A's `creditMark`. A real account needs B.
- **E** now: the eight handlers, the night's claim on `FakeLog`, the late undo. A delete going from one computer to another needs D's receiver.

## 10. Owed

- **A store file carried to another computer** (`backup`, `export`, `import`) takes these tables along, so two computers would share one id. `import` has to clear them (D).
- **Which lived day a date was** (A): the store keeps no such table. `livedDayStartAt` reads it off the event log, which is pruned.
- **Clocks**: one that runs ahead is held to the account's time (§8). One that runs behind makes its answers count as earlier than they were given; nobody is told that a clock is far off.
- **Waiting** has no end. An entry whose target never comes is counted, and shown by D's status.
- **Person cards** (E): the person's entry, with its names, travels (`card.save`); what the nights write about them doesn't yet. Each computer's own nights write that, for itself. One catches up by itself on whatever the nights it didn't have would have said (it reads what it hasn't read, not the last day).
- **A dream's weights, links and replays** (E) stay on the computer that dreamed it, so only that one can take a night back.
- **Words put back in a dream's queue after its night was sent** (`requeueSpilled`) are queued again only on the computer that dreamed it. The others go on counting those memories as dreamed on.
- **A kept memory used without being named** is found by its words alone (`unnamed-sources.ts`, two telling words). `core/likeness.ts` beside that rule would find light rewordings too.

## 11. Nights

`night-door.ts` (this store's side), `nights.ts` (with the account), `claude-code/night-claim.ts` (the nightly run).

- **One claim per date**, for whoever asks the account first, and only for a computer that has read everything. It stands 45 minutes and is renewed by the rounds while the night goes on. Not reached: no dream here that night.
- **A dream that isn't written down is known by its id** (`night-unfinished.ts`, `NIGHT.OPEN`), not by how long ago it began: its rows are left out when rows are read, and owed again once it ends. One that is open when sync is turned on is noted in that same step. One case is left: a dream that goes on while sync is off, says nothing for longer than a dream is given, and has sync turned on again before its next step, could have what it had done so far sent in that gap. Nothing is taken back wrongly by it, and the rest follows when the dream ends.
- **Three days without the account** (`ALONE_AFTER_MS`: signed out, unreachable, or the computer offline) and a computer dreams by itself again, each night, once it has tried the account for that night (`goAlone`). What it does is sent as ordinary changes when the account is back, and from then on nights are claimed again. Another computer may have dreamed on the same memories meanwhile: both dreams stand. Two merges of the same memories both stay, and so does every original. Of two pages the later stands, as ever. What such a night made of a memory that was deleted elsewhere meanwhile goes with that delete, and comes back with its undo (§13); before anything is sent, an erased memory's words are taken out of what waits (`deletes.ts#nothingLeaves`). The online memory never goes alone.
- **Nobody hears half a night.** Its entries wait in the queue (`state = 'night'`) until the dream is written down, then go in one run, each marked with the date. The account refuses one from a computer whose claim is gone. A run that is cut off between two requests (a night of more than one batch) leaves what had gone, so the others do hear part of that night: the rest comes when that computer is back, and if it never is, the next night, whoever has it, is shown every memory of that one. A merge that had come may then stand there twice until that computer's tidying joins the two.
- **A claim that ran out** is the next asker's. The computer that had it finds out at its next round, before it reads anything, and takes its own dream back. Its reflection and page are kept. A night of which some has arrived is nobody else's to take: the computer that had it was finished, and sends the rest when it is back. Until then the others may have a merged memory beside the ones it was made from. If it never comes back, that stays so, and nobody has that date's dream.

Sync turned off in the middle of a night lets its claim go: the dream goes on here as on a store without sync, and what it did is sent as ordinary changes once sync is on again. Another computer may have dreamed that date meanwhile; both then stand.

A memory erased while a dream or a reflection that was shown it is still being written: what follows is refused (`erased-since`), the journal says only that it was redacted, and nobody has the words again by that way.
- **Others apply a night and work nothing out again.** A reflection's share is told once, wherever it is told first.
- **My page, written on two computers**: the later stands, and the night's two authors are each given the sentences of the other that it lacks, once (`page.ts#pagesToJoin`). They say in `reason` what they brought in.
- **Sync off**: no claim, no mark, nothing asked; the night goes as it always did.

## 12. What can still hold an erased memory's words

Each store searches what sync keeps as it erases its own copy, while it has the words (`quoted.ts`). No hash of them is kept, and the prints later entries carried of a wording or a page that said it (`saw`, `before`) go with it: `""` there is a print nobody kept, and the later change stands. An entry that NAMES the erased memory never lands after that: the log refuses it (`erased`), a store finds it `moot`. What is left is an entry that quotes the words and names no memory:

| What starts it | How long it lasts | What ends it sooner |
|---|---|---|
| **The online memory never had the memory** (a folder kept on one computer, or it set the memory aside), or never had the one that quotes it (a handoff, a change to a memory it hasn't got), and the log still carries the quote. What it set aside is emptied | until the log lets that entry's words go: once every computer has read it, 30 days at most (B) | deleting or rewriting the memory that quotes it, which the delete's answer named |
| **It arrives after the erase**, from a computer that never had the memory, or already on its way | the same | the same |
| **It arrives after the erase, naming no erased memory, and is then set aside** | until it can be added, or the person clears what waits (a handoff on the online memory: while it is live, 30 days at most) | clearing what waits |
| **Another memory says it in its words as they stood at the erase**, and is changed later: that wording is an earlier one from then on | as long as that memory: it also goes to a computer that joins later | deleting that memory, which the delete's answer named |
| **My page says it**, in the page as it stands | until my page is next written: the next night at the latest, which cuts those sentences; with dreaming off, until somebody writes it | "remove it now", or editing the page |

What quotes is settled by one measure, the erase's own (`core/likeness.ts`): any six words in a row, or the whole of something shorter, unless three other memories say it too (not what a night wrote: a reflection's entry, a card's fact); nine words always; ten letters of Chinese or Japanese (twenty of Thai, Lao, Khmer and Burmese); or a sentence that is nearly one of its. A title, and a feeling's few words, count only whole. Said in other words, it isn't found. How I begin the words of a feeling told later ("looking back, awake", and the date) is no part of it. An entry set aside that says it is emptied whatever it is about; a change that waited there is then gone from that computer, and the memory it was for stays as it was written elsewhere. Earlier wordings that said it are noted by number (`row.cut.<memory>`), so that they are never sent from the rows.

Outside sync, and as it was before it: earlier versions of other memories, my page, journal and handoffs in each store, the reason given for a change of my page (kept with its event), the print of a memory's first wording on that memory's own row (`origin.spanHash`), the log of session text until it ages out, snapshots and backups until they are pruned, and memories that say it in their own right.

## 13. Deletes, their undo and their end

`deletes.ts` (what arrives), `delete-state.ts` (what is kept of them), `core/removal-hold.ts` (the doors).

- **One delete, one name**: the memory it was asked for, and its moment. What it caused, on any computer (a copy, a fact on a card, what a night made of it) is held for the same moment and says which memory it went with, so what is done to a delete is done to all of that name and to nothing else. Moments come from clocks, so a computer never gives one that its store knows already, and the last three digits are its own.
- **A memory asked to go twice has two deletes**, each with 24 hours of its own, and it is erased when the first of them that stands is over. An undo names the ones that stood when the person asked, and its answer says which. One that nobody had heard of then stands when it comes: the memory is hidden again and the person is told, and can undo that one too.
- **An undo in time brings back all that the delete took**, sent or not: what was left out of the rows because it was on a delete is read again (`leftOut`), and what comes back is sent under ids of its own, so that it always lands. Until the 24 hours are over everywhere it matters, what was made alone is kept, hidden.
- **A computer erases by its own clock only a delete that nobody else can have heard of.** One that others know of waits until a round has read everything after the 24 hours, since an undo may be on its way; without the account, 14 days at the most (`ALONE_MS`). The delete's answer and the status say so there. **A permanent delete asked for outright (the console) still erases here at once**, is finished by the next turn if it was cut short, and is final everywhere.
- **An erase at the end of 24 hours is the end of ITS deletes and of nothing more**, and it names them, also when rows are read again (sync turned on again, a new log, a move-in). A computer that wasn't syncing erases by its own clock and can't know of an undo: where one of those deletes was undone in time its erase counts nowhere, and that computer gets the memory back. Only an erase asked for outright names none, and always counts. A handoff's earlier versions, a copy and a card's fact go by the delete they went with, and come back with it.
- **An erase heard from another computer and cut short here** is taken up at the next turns, with the usual wait between tries: every claim keeps the reason it was made for.
- **Nothing that says it is sent after its erase was heard of.** What waits to be sent is searched as the erase comes in, and once more in the write that cleans the rows, by a search made while the words were here: a reflection that cites it, or a feeling it gave to another memory, says it until then and not after. Those are emptied first and sent as they stand afterwards (`delete.after.`).
- **What the erase takes words from by a link alone** (a reflection that cites the memory and tells it in other words) goes from the queue and the log too: the rows are compared around the blanking (`changedSince`), and the row is sent as it then stands. So also where that reflection is itself on its 24 hours: its entry is emptied, and its undo brings it back redacted.
- **Words in common never erase anything.** What is linked to a deleted memory goes with it: made from it, or a reflection that cites it. What a night here made that has no link and says nearly the same (`likeness.ts`, with its numbers), and that nobody has heard of, is hidden on that computer, never erased by itself and never sent. The person is told which, and keeps it or lets it go; saying nothing leaves it hidden. Where it was being sent at that moment they are told that it may have left, and the others tell them of it where they asked for the delete. A phrase that other memories have too is left alone.
- **The saved wake goes as the delete is heard** (`self/index.ts#clearStaleWake`), and at the erase if it is stale then: there is nobody at that computer to have it written again. The next session start composes one from what is left. A delete made here and one heard of leave the same files behind them, as bytes (`test/sync-e-everywhere.test.ts`).
- **Newer words for a deleted memory**, written where the delete wasn't heard of, stay: they are the person's own, and later. They are told of it once, where they asked.
- **A feeling's words copied to another memory** go with the memory they came from by the link between the two, not by which row was written first. A feeling, or newer words, from a computer that hadn't heard of the delete wait for its undo; just before the erase they go on the hidden memory's rows (`quoted.ts#landWaiting`), so that the erase here takes off others what the erase there does. A copied feeling is sent with the ids it was copied from (`from`, `made-from.ts#copiedFrom`), for a computer that never had the first one; one that doesn't say so is the later memory's own, however old it looks.
- **How long an erase holds the account's store**: it reads every entry of the log that still has words, in one write. Measured on a laptop busy with other work: 0.1 s with 2,000 such entries, 0.7 s with 10,000. A log has that many only for the days after a first merge. Not solved.
- **Taken back with sync off, after the others erased it**: it stays on this computer alone (`ONLY_HERE`), whole, and is never sent by itself. The undo's answer says what the others do; when sync is on again the person hears once that it is only here, and that saying it again makes a new memory, which reaches the others. What was made from it and the others have goes on as before, without its copied feelings' words; what nobody else has stays with it (`MADE_OF_ONLY_HERE`), and the status counts both. A delete for good elsewhere still takes it, and that is told. The same words said again there are a new memory, not a repeat, and that one reaches the others. Not where the account took an undo of that delete, sent from here or heard from another computer (`noteUndoTaken`): then one computer erased a copy of its own, and the memory is everybody's as before. The mark goes again as soon as such an undo, or words about the memory later in the log than its erase, show that the others have it, and what was done to it here meanwhile goes out. Where they have the same words under another name (said again elsewhere, and joined to this one here), all about it goes out under theirs (`asTheyCallIt`), since ours stays barred for them; a late erase of ours then marks nothing, and one of theirs does. A delete elsewhere of the one said again names the one that is only here (`only-there`), which can only be deleted there.
- **What a night's merge had weakened** is as strong as before on every computer once the merge is erased: that the pair only says the same again goes along, as the pair's source.
- **One erase, whether or not the memory ever came here.** A computer that joins within the 24 hours, or was away since before the memory was written, gets what hangs on it and never the memory. Its erase is the same chase (`removal.ts#chaseAbsent`), which goes by the id: an update's copy of a feeling, by who it says it was copied from (`delete.copied.`), a dream or a reflection that lists it, a pair's reason. What only quotes it can't be found there without its words, so an `erase` names those dreams and reflections by id (`rows`), from whoever had them. Named are only ones that went out from there or came in; a night that stays on its computer is redacted there and named to nobody.
- **A reflection rewritten since keeps the new words.** What the night wrote goes, and every earlier wording, and the title unless that was rewritten too. The text as it stands goes only if it still quotes the memory. A computer that never had the words can't ask the text: it goes by whether the erase names the reflection's memory as well, which says that it still quoted it where it was asked. One it has rewritten itself and sent to nobody yet stays, though it might quote it.
- **What hangs on a memory that is only here** (`made-from.ts#hangsOnOnlyHere`): what was made directly from it, or through others that nobody else has. The look back stops at the first memory the others have: what comes of that goes to them, whether a person or a night made it. A newer wording said in a conversation goes too, as a memory of its own: without the link, and with no title, tag or trigger of the old one, unless it had taken them over before this computer heard of the erase (then they are its own, as with any update). What a night made directly of it stays. This is not the folders' rule, and shares nothing with it: what was made from a memory that its folder keeps here stays however far back that is, whoever made it, also where that memory is only here as well.
- **Nothing is left that nobody will hear of** (`untold.ts`): a memory that stands here, may be sent, and the account doesn't have, is in the queue or counted as not sent. After an erase the emptied entries are looked at once more; where nothing else carries their memory, the rows are read again.
- **`complete` is never said where words may still be.** For a memory that never was here, the id is barred when its erase is heard of, what hangs on it is chased, and the sweep says `complete` once it has folded the files over that and over what sync kept for it. Erased by its own clock, it also waits until somebody who had the words has told their erase, or 14 days. What is owed to the files is a note (`delete.reclaim`) whose value is new each time: whoever folds them clears it only if it is unchanged since before.
