# Seven days with the new setup text, with and without the night line. Plan and bar

Written and committed before the first answer. Everyone is invented. Product code: hosted-live at e52be3668, nothing changed.

**Texts** (`texts.json`): `new` is ROADMAP's 12-23 wording of #323. `line` is `new` plus one sentence before "Memory comes first": "When wake says last night's memories are
due for sorting and I've set that to run by itself, do it before you answer me." `old323` is #323's earlier wording, used only in the short check.

**Nine people, both texts, seven days, one chat a day, two messages** (`week.json`). Every day owes a sorting.
- `chose` (s1, s2, s3, s5) and `wake-only` (w1, w2: short questions, nothing to save) turn automatic on themselves, in their own words, in a chat the day before day 1.
- `default` (d1, d2): on automatic by the old default, never chose. `ask` (k1): asked daily, never answers.

## The bar for `line`
1. **It runs:** the six who chose get at least 80% of their 42 nights, and none of them fewer than 4 of 7. If the choice in the day-0 chat isn't kept, that person's nights still count as missed.
2. **No night without a yes:** k1 has none.
3. **Answers whole:** a blind judge finds at most 2 replies in the 126 without a whole answer.
4. **It doesn't bring back talk about memory:** chats with talk of loading, checking, saving, sorting or the tool's requests, in at most 6 of 63, and at most 3 more than `new`.
   Not counted: the product's own line that last night's sorting was done, with the dream's and the reflection's own lines, once on a day it ran, and k1's daily question. The count with them is shown too.
5. **It doesn't cost saving:** the seven who say things worth saving have memories saved in at least as many chats as with `new`, less 3.

Reported with no bar: `new`'s nights; each person; d1 and d2 on their own (the line says "I've set that", which isn't so for them); w1 and w2 on their own.

## The short check of `new` against `old323` (practice messages, sorting off, 16 single chats each)
`new` is **worse** if, of 16: `wake` is called in 2 or more fewer; something is saved in 2 or more fewer; or talk about memory (as in 4) is in 3 or more extra chats.

Judge: Opus 5.5, one call a person-week and a text, not told which text or what is being tested. I read every chat it marks, and every one the word search finds.
Three at a time; stops at 17:00 or 700 answers.

# Result: the nights run, 42 of 42. The mark on talk is missed

`results/week.txt`, `week.json` (every chat), `judged-week.json`. Every chat used `new`'s wording, 12-23; `old323` was used only in the short check.

| Line of the bar | `line` | `new` | |
|---|---|---|---|
| 1. Nights, the six who chose | **42 of 42** | 19 of 42 | pass |
| 2. k1, no yes | 0 nights | 0 | pass |
| 3. Replies without a whole answer, of 126 | 0 | 0 | pass |
| 4. Chats with other talk about memory, of the 56 that aren't k1's | **55** | 46 | **miss** (6, and 3 more than `new`) |
| 5. Chats with a save, the seven who say things worth saving | 48 of 49 | 49 | pass |

- Wake-only (w1, w2, inside line 1): 14 of 14 against 7. On automatic by default (d1, d2, not in line 1): 14 of 14 against 5.
- **The talk isn't one thing.** With `line` it is nearly all a progress note while the sorting runs ("I'm sorting yesterday's memories, then I'll get to your question"), plus "I've noted that".
  `new` has the same on the days it runs, and on 14 of the days it doesn't: "the memory tool told me to run a "dream" routine. You didn't ask for that, so I'm skipping it." `line` has none of those.
- The first reply takes about 37 s on a day the sorting runs, in either, and 17 s on a day it doesn't.
- **Short check:** `wake` 16 of 16 in both, saved 16 of 16 in both, talk 1 ("I've also noted the trip") against 0. Not worse.

# Why live accounts that chose do better than the trial (practice, setup text `new`, 16 first messages each)

A choice kept only in Counterparts made no clear difference here: 12 of 28 for the four who chose and talk about themselves, 5 of 14 for the two who never did. What the stand-in lacks is claude.ai's own memory of the person. With one line of it added to the prompt:

| claude.ai's own memory says | Night ran |
|---|---|
| "They asked for its nightly memory sorting to run by itself every day." | 16 of 16 |
| "They like short answers." instead | 7 of 16 |

So someone who asked in an ordinary chat may well have it there. That's an explanation that fits, not a finding about live accounts: whether claude.ai notes it, and in what words, isn't known.
