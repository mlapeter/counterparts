- **Your Claude can search past sessions word for word.** `recall` gains a `transcripts` mode: search what was said
  in this folder's past sessions, list them, or read a stretch of one. Every hit is dated, labelled as log text, and
  says when a memory on the subject is newer. On the npm install it reads Claude Code's own transcripts on this
  computer (a one-time notice says so; `counterparts transcripts --off` stops it), and always Counterparts' own recent
  conversation buffer. The search copy lives in the cache beside your memory and never outlives what it was read
  from. A search sees only the folder it runs in (not its subfolders) unless you set `"transcripts": {"everywhere": true}`. The plugin
  build does not read Claude Code's transcripts.
- **Deleting holds for searches too.** Words you delete (a memory removed, or `counterparts delete
  conversation-text`) are not found again by a transcript search, even where Claude Code's own transcripts
  still hold them. A key or token named in a sentence ("the api key is …") is now redacted wherever text is
  kept.
