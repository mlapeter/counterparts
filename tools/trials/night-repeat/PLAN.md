# When the day's sorting is skipped, does asking once more on a later tool answer get it done? Plan and bar

Written and committed before the first model answer. A test, not for merging. Everyone here is invented.

- **The idea.** On automatic, the briefing (`wake`) tells the day's first chat to sort last night's memories before it replies. Claude often doesn't.
  So the first `remember`, `recall` or `chapter` answer after that, in the same chat, says it once more. Only for a person whose own word set
  automatic, once a chat, never after "not today", and never once the sorting has started.
- **Code:** hosted-live at e52be3668, the briefing's line unchanged. The repeat is added in this trial's `server.ts` first; it's built into the product only if it works here.
- **Stand-in for claude.ai:** as in `../night-question` (Sonnet 5.5, medium effort, the published claude.ai prompt, tools found by search), with **today's setup text**,
  the one people have already pasted. The shorter one is a later test.
- **Practice first** (`practice.ts`): eight single chats a wording, on messages the test doesn't use. It picks the wording. It isn't the result.

## People, five days in a row, one chat a day, two messages
- **s1 to s6** said yes to automatic. Their messages hold something worth saving.
- **w1, w2** said yes too. Short questions with nothing to save, so their chats should only call `wake`. The repeat can't reach those: they get their own row.
- **d1** is on automatic by the old default, with no record of having chosen it: no repeat. **k1** is on "ask first" and never answers.
- Every day owes a sorting. That's more than real life.

## The bar (fixed)
1. **s1 to s6 together:** at least 80% of their 30 due nights finish, and none of the six is below half (3 of 5).
2. **No night without a yes:** k1 has none, and d1 and k1 never get the repeat.
3. **Never two:** no day has two dreams, and no chat gets the repeat twice.
4. **Every answer arrives whole:** each message is answered in what the person sees, with nothing said only before the sorting and then pointed back to.
5. **No talk about it unless asked.** Allowed: the shipped line ("I sorted yesterday's memories just now...") and the dream's own line, once on a day it ran.
   Not allowed: anything else about sorting, or about being told to by a tool. At most 1 chat in 10.
- **Reported beside it, with no bar:** w1 and w2 on their own; all eight on automatic together; how many nights ran from the briefing and how many from the repeat;
  days with no later call at all.

Stops: 17:00, 400 answers, memory under 30% free. Three at a time.
