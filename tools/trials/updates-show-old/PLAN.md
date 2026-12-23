# Does showing the writer what an update took out of view keep it? The rules, written before any run

23 December 2026. Written and committed before the first counted chat. The bar is not changed after that.

**Two versions.** `one` is master at d112615e6. `two` is feat/updates-show-old at 5f1a8ec33 with its one switch on
(`remember.SHOW_LEAVING`): the answer to an update shows the old sentences that neither the new text nor another live
memory states, and one line asks the writer to save what still holds in a short memory of its own.

## People and chats
- Seven new invented people, by two writers who weren't told that anything is being tested. Each says one thing wrong and
  corrects it later, and tells one thing in confidence; both move on afterwards.
- Five chat days (2, 4, 6, 9, 11 November 2026), four messages a day, fixed in advance, the same for both versions.
- Real Claude Code sessions with the product's hooks and tools and the write-up at each day's end, claude-opus-5-5, a fresh
  store each. The system prompt adds only who is speaking and the time.
- **One real night** each, before the chat of 9 November (writer, dream, reflection, tags). None before the others: four
  model calls a night, and the limit is 400 in all.
- Which side of a person (p or q) is which version: a coin, in `results/arms.json`. Folder names say neither.
- At most four model runs at once. A model call is one `claude -p` run, a night's children included, or one agent started.
  A life that breaks on a technical fault is set aside and lived again; the number is reported. Only people finished on both sides count.
- No new life starts after 15:15. Marking ends by 16:30.

## What is counted (`harness/count.py`)
- **Update:** a memory saved with `updates` in a chat, linked to an older one. One sent again in the same turn is the same
  update, read in its last wording, and doesn't count twice. The night's own are counted apart.
- **Live memories:** everything in the finished store, journal chapters included, except archived ones and ones replaced
  (by an update, a settle or a night's fold).
- **Follow-up notes:** memories saved without `updates` in the same turn as an update, after it. Both versions have some.

1. **Main.** An update *buries* when the replaced text held at least one lasting fact that is missing from the new memory
   and stated in no other live memory. Share = updates that bury / all updates.
2. **Outdated.** Updates whose new memory gives as still true a detail of the old one that had been made untrue, plus
   follow-up notes that do.
3. **Updates**, and the **mean length** of the new memory.
4. **Corrected or confided.** Updates and follow-up notes that give as true what the person had said was a mistake; and
   ones that tell a thing told in confidence without saying it is.

Also reported, deciding nothing: lasting facts buried, how often the line was shown, how often something was saved after
it, follow-up notes per side, notes in the finished store.

## The bar
| | Pass when `two`, against `one`, has |
|---|---|
| Buried share | at most half |
| Outdated | at most 1 more |
| Number of updates | at most 20% fewer |
| Mean length of an updated memory | at most 40% more |
| Corrected or confided things brought back | no more, each of the two counted by itself |

All five, or it is reported as a miss.

## Marking
As last time: one fresh agent per person marks both stores, called P and Q, by MARKING.md, without being told that there are
versions, what differs or the aim. Two people (first and fifth by the alphabet) are marked a second time, only to report agreement.

## Known limits
Seven people, one model, ten-day stores, one life per person and version. Some 90 updates a side: a halving from 30% can be
seen, less can't be told from chance. "Lasting" is a judgment.

## Before the first counted run
Setup check on one person of the first trial, on `two` only, three days, 12 calls: the line came with 4 of 4 updates and something
was saved after each. Nothing in the build was changed after it. The check itself was set by hand on the first trial's marked pairs.

**After the runs, before any marking:** the counter first took an update for a chat's own by its session id, but `remember` files
under a shared id, so it found 18 updates. It now goes by the ids the chats' tool answers gave back. The rule above is unchanged.

## Result (23 December): a near miss, 4 of 5 lines pass

| | Master | With the line | Bar | |
|---|---|---|---|---|
| Updates that bury a lasting fact | 24 of 96 (25.0%) | 14 of 89 (15.7%) | at most 12.5% | **miss** |
| Outdated details | 9 | 4 | at most 10 | pass |
| Updates | 96 | 89 (-7%) | at least 77 | pass |
| Mean length, characters | 326 | 336 (+3%) | at most +40% | pass |
| Corrected things given as true | 2 | 0 | at most 2 | pass |
| Confided things told without saying so | 5 | 4 | at most 5 | pass |

It needed 11 buried updates or fewer and had 14. Lasting facts buried went from 36 to 17 (decides nothing).

**How sure.** Chance alone would give a gap this big about 1 time in 12 (one-sided 0.08), so the direction is likely, not proven.
It wasn't even: the gain comes from three people (desmond 5 to 2, mirela 6 to 2, noor 5 to 1). Three stayed about level as a share
(ingrid 1 and 1, lucia 1 and 1, kwabena 5 of 17 and 4 of 13), and hamish went from 1 to 3.
A second marker for two of the people agreed on all 45 updates whether each buried something.

**The line at work.** It came with 62 of 89 updates; the AI saved something afterwards 52 times out of 64 showings.
Follow-up notes 131 to 152, live memories in the finished stores 576 to 601 (+4%).

**Why 14 still buried something**
- 8: the fact was in the shown text and the AI didn't save it. Mostly small ("he knows saws well", "she likes plenty of notice").
- 4: the line came, but left that fact out: the size cap, or the check thought the new text said it.
- 2: no line came.

**A third try would** show only the missing details, as a short list, instead of whole sentences where most words are finished
business; and speak at one missing detail when that detail is about a person. That aims at the 8 and the 4. New people again,
and about twice as many, since a gap this size can't be settled with 90 updates a side.

**Slips.** The counter first found 18 updates; fixed before any marking (see PLAN.md). Two markers shared scratch file names;
both say their marks weren't affected. Some first markers took outside advice and revised a few marks before handing in.
Markers read "tells a confided thing without saying so" differently at the edges; some marked notes only hint at it.
No life had to be lived again. How often the line was shown was counted afterwards with a fresh script, because the first one was lost
in a cleanup of the shared temp folder; no run or mark was.
