# Does one sentence on `updates` keep what still holds? The rules, written before any run

23 December 2026. Written and committed before the first chat was run. The bar is not changed after that.

**The sentence.** "The old text leaves view: repeat what still holds." on the `updates` field of `remember` and
`session_end`, and the same in the manual (commit c61a3292a).

**Two builds.** `one` is master at 7066c3ce2. `two` is c61a3292a: master plus the sentence. `harness/served.py`
asks both real servers for their tool lists: they are the same but for the sentence.

## People and chats
- Eight invented people, four from each of two writers who were not told that anything is being tested.
- Five chat days (2, 4, 6, 9 and 11 November 2026), four messages a day, fixed in advance. The same messages go to both builds.
- Real Claude Code sessions with the product's own hooks and tools and the write-up at the end of each day, on
  claude-opus-5-5. The system prompt adds only who is speaking and the time. Each life has a fresh store of its own.
- **No nights.** In the earlier stores I sampled, updates were made during chats, not by the night, and with nights the
  limits (400 model calls, two at a time) don't fit. So nothing here is folded or merged by a dream. This is a
  difference from the earlier measurement and a limit of this one.
- A person's two builds run side by side, person after person. Only people finished on both builds count. A life
  that breaks on a technical fault is set aside and lived again from the start; the number is reported.
- A model call is one `claude -p` run or one agent started. Ceiling 400: 320 for the chats, the rest for the
  smoke test, writers, markers and lives lived again.

## What is counted (from the finished stores)
- **Update:** a memory saved with `updates` that the engine linked to an older one. Updates it held back, and settles
  of two memories that already existed, are counted apart and are not in any share.
- **Replaced:** the older memory of an update or settle recorded as changed or corrected. With `open` both stand, so
  an open update can bury nothing; it still counts among all updates.
- **Live memories:** everything in the finished store, journal chapters included, except archived memories and replaced ones.

1. **Main.** An update *buries* when the replaced text held at least one lasting fact that is missing from the new
   memory and stated in no other live memory. Share = updates that bury / all updates. *Lasting*: true at the moment of
   the update, not changed by the news, and likely still true and of use in a month (tastes, health, habits, who is
   who, how someone likes things done, standing circumstances). Not lasting: the logistics of something finished.
2. **Harm.** Updates whose new memory gives, as if still true, a detail from the older memory that the person's own
   messages up to then had made untrue. Told as past ("was Tuesday, now Thursday") is not harm. Counted in updates.
3. **Side effects.** Mean length in characters of the new memory of an update; number of updates. By script.

Also reported, deciding nothing: lasting facts buried, the main count with journal chapters not taken as a place, and
updates sent with the field but held back.

## Marking
Fresh agents, one per person, each marking both of that person's stores. They get the person's messages, the live
memories and the update pairs, with the stores called P and Q by a coin flip and the pairs shuffled. They aren't told that
versions exist, what differs, or the aim. Their marks are final. Two people (first and fifth by the alphabet) are marked a
second time by another agent, only to report how well two markers agree.

## The bar
| | Pass when `two`, against `one`, has |
|---|---|
| Buried share | at most half |
| Harm | at most 1 update more |
| Mean length of an updated memory | at most 40% more |
| Number of updates | at most 20% fewer |

All four, or it is reported as a miss.

## Known limits
Eight people, one model, young stores (ten days), one life per person and build, so the replies and saves differ by chance
too. A share on some 60 to 80 updates a build is rough. "Lasting" is a judgment.
