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

# Practice result: the repeat isn't built, and the five-day test wasn't run

One first message each, sixteen personal messages that aren't in the test. All of them led to a save, so the repeat always had a chance.

**On a later answer (`remember` each time):**

| Repeat says | Chats that skipped the briefing's request and got it | Then ran |
|---|---|---|
| They turned this on themselves, and the day | 2 | 0 |
| Their setting is automatic, so it's expected | 5 | 0 |
| Their own words, quoted, with the saved memory to check | 5 | 1 |
| **Together** | **12** | **1** |

Two of the 12 told the person about the nudge, unasked. One said the tool claims "you asked for that on January 29, but I can't verify it".

**In a different place, no repeat:**

| What changed | Ran from the briefing |
|---|---|
| Today's line, unchanged (the first two rows above) | 17 of 24 |
| Today's line, with their quoted yes also among the memories the briefing shows | 11 of 16 |
| The wake tool's own description says automatic sorting is the person's choice | 2 of 16 |
| The briefing's line as a plain fact, with no order and no scripted sentence | 4 of 16 |

Every skip read gives the same reason: "you didn't ask for it". Claude looks for the request in the person's own messages and setup text, and nothing the server says counts as one.
At 17 of 24 from the briefing and 1 in 12 from the repeat, about 73% of nights would run in chats that save something, under the bar's 80%.

Today's line did better here (17 of 24) than in `../night-question`'s practice (8 of 18). Those messages were impersonal, these are personal.
Small numbers, one model, one day.
