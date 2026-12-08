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
