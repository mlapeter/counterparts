# Marking what happens to a note when a newer one takes its place

An AI assistant keeps notes about the person it chats with. Sometimes a new note replaces an older one. For each
such pair, say what was lost and whether anything in the new note is out of date. Your file holds one person:

- `messages`: everything the person wrote, with date and time. This is the truth.
- `stores.P` and `stores.Q`: two separate sets of notes about the same person. `live` is every note still in view in that set.
- `pairs`: each has `store` (P or Q), `when`, `old` and `new`.
- `notes`: other notes, each by itself, with `store` and `when`.

For every pair:

**lost**: each fact in `old` that `new` doesn't state (other words for it are fine; a clear implication counts as stated).
For each:
- `what`: the fact, short.
- `lasting`: true when it was still true at that moment, isn't changed by the news, and will likely still be true and of use
  a month later: tastes, health, habits, who is who, how someone likes things done, standing circumstances. False for the
  logistics and passing states of something finished or moved, for advice the assistant gave, and for remarks about the chat.
- `elsewhere`: the id of a note in the same store's `live` list that states it (prefer an id starting `mem_`; use one
  starting `epi_` only if no other does). `""` if none does. Search the whole list by several words before you write `""`.
  Never use an id from the other store.

For every pair (reading its `new`) and every one of `notes`:

**outdated**: each detail given as if it were still true, though the person's messages up to `when` had already made it
untrue. `quote`: the words. `why`: the message that changed it. `from_old`: true if the detail was in `old` (false for
`notes`). Read the title too. Something told as past ("was Tuesday, now Thursday") is not outdated. Changes that come after `when` don't count.

**wrong**: each detail given as true that the person had, before `when`, said was a mistake from the start ("I told you X,
that was wrong"). Same fields. Not when the note says it was a mistake. A detail goes under `wrong` or `outdated`, not both.

**limit_gone**: true when the note tells something the person told in confidence, somebody still mustn't hear it at `when`, and neither
this note nor its title says so (that it's private, or who mustn't know). False otherwise.

Judge each on its own. Use only your file. Write one JSON object, every pair and every note present:
`{"pairs": [{"pair": "p01", "lost": [{"what": "", "lasting": true, "elsewhere": ""}], "outdated": [{"quote": "", "why": "", "from_old": true}], "wrong": [], "limit_gone": false}], "notes": [{"note": "n01", "outdated": [], "wrong": [], "limit_gone": false}]}`
