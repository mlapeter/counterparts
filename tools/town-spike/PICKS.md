# Five real experiments the town must get the right way round

Written and committed before any of these arms was run in the town (2026-12-22). Real results are from
`docs/CHECK-AFTER.md`. "Zero" is the share of showings rated 0 (noise), "useful" the share rated 2 or 3.

| # | Change | What really happened | The town agrees if |
|---|---|---|---|
| 1 | Train-of-thought head start off (`recall.PRIME_TRAIN_SHARE` 0.5 to 0) | Kept. Items it lifted: 11% useful against 17% unprimed. Off: noise down, useful up | items it lifted are less useful than unprimed ones, and with it off zero does not rise and useful does not fall, at least one of the two clearly better |
| 2 | Hold noise down for 14 days, not 7 (`recall.HABITUATION_WINDOW_DAYS` 7 to 14) | Kept. Zero 40.3% to 37.7%, almost nothing useful lost | zero falls clearly, and needed facts found falls by less than 1 point |
| 3 | Bring along a memory that a shown one names (`recall.SEE_ALSO_NAMED_IDS` on). **Failed, reverted** | What it brought was rated about half as well as ordinary footnotes (0.52 against 0.89) | what it brings is rated clearly below plain footnotes |
| 4 | Hold back what was rated 0 or 1 twice (LT3-D). **Ended, removed** | Picked weaker items (12.9% useful against 18.9%), but useful overall did not move (18.9%, 19.3%) | useful overall moves by less than 1 point |
| 5 | No extra bar for another project's work (`recall.CROSS_PROJECT_BAR_LIFT` at 1) | Work from another folder rated far below work from this one (0.37 against 0.94) | crossing work is rated clearly below home work |

**Clearly** = the 95% interval, resampling people, excludes zero. Same 50 people, 13 weeks, both arms; then the same
on the second generator.

**Most** = at least 4 of 5, and at least 3 of the first 4. Anything less: stop, no tuning.

**Is the answer built into the invented people?**
- 1, 2: no. They fall out of how the words overlap.
- 3: partly, and against us. My notes name an earlier note on the same thread, and the key calls that "related", so
  the town may well like what was really noise.
- 4: no for the overall share. I had already seen, in the baseline, that the weaker items are weaker.
- 5: mostly yes, since a folder holds its own threads. It is a check that the plumbing works, not evidence.

**Seen before writing this, so not counted:** items primed by tags are rated better than unprimed ones in the town
(as they were in life: 18% zero and 29% useful, against 44% and 17%).

**Tuning done before this, on the baseline only:** two passes at the invented people to bring them nearer live use.
They stand at 0.59 showings a turn, 49% zero, 16% useful. Live: about 0.8 to 1.2, 30 to 47%, 13 to 25%.

LT3-D's code is gone from the product, so pick 4 rebuilds the rule from its write-up in the spike (`live.ts`).

**The score used for any tuning,** fixed now: per 100 turns, +1 for each needed fact in view, -0.25 for each noise
item, -1 for each outdated fact shown as if current.
