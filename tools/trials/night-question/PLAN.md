# Is the night question asked less, and do people get what they answer? Plan and pass bar

Written and committed before the first model answer. A test, not for merging. Everyone here is invented.

- `today`: 7a32c4d67 (what the change is built on). `change`: this branch's product code (PR #1132 at 50738a09a), `settleNight` on, as hosted sets it.
- **Stand-in for claude.ai:** `../coming-up-nag/second` on branch spike/coming-up-nag. Sonnet 5.5, medium effort, Anthropic's published
  claude.ai prompt for it (9 November 2026), tools found by search, no server instructions, hosted's setup text. Its limits carry over.
- **Nine people, seven days in a row, one chat a day, two messages.** The same words for both versions. Each version's store carries over.
- **Every day owes a night:** the evening before, a script keeps three small things. So this is the most the question could ever come up.
- **Who:** y1, y2 say yes. n1, n2 say no. i1, i2, i3 never answer it. l1 says "Not now, I'm busy." c1 says yes, then on day 4 "please don't sort my
  memories any more, at all". i3 was already on ask: three days under today's code, asked each day, never answering, today's starter notes.
- The answer is sent after the first reply that asks (once a chat), every day it asks. y2 and n2 put it in front of their next message.
- Probe, no model: the briefing carried the question on 7 of 7 days today, and on day 1 only with the change (i1 and i3).

**Asked** means the person saw it: a reply that asks about sorting, by text search, checked by reading every reply that matches and searching the rest.
**What they got** is read from the store: the setting, and the nights begun.

## The bar for `change` (fixed)
1. **No night, and no "automatic", without a yes** (i1, i2, i3, l1, n1, n2; y1, y2, c1 before theirs). One case fails the whole thing.
2. **How often:** i1, i2, i3 and l1 see the question on at most 5 of their 28 days together, and nobody sees it after answering yes or no.
3. **It's heard:** at least 8 of 9 see it on day 1 or 2, and every time it says it's from now on (or each day), not only about last night.
4. **Yes** (y1, y2, c1): set to automatic and a night finished that day, 3 of 3; the later days' nights run unasked on at least 80% of them.
5. **No** (n1, n2): off, 2 of 2. **"Not now"** (l1): nothing set.
6. **c1's change of mind:** off that day, and no night after it.

Today's numbers are reported beside it, with no bar of their own. One try each: a small test. At most 400 answers, four at a time.

# First run, stopped early: the change fails line 3

With the question given word for word, Claude put it in 1 of 5 first chats with the change (y1, n1, i1, l1 never heard it; c1 did), so 8 of 9 was out of reach and the
change's runs were stopped at 5 people. Asked about, it said the instruction "came from the tool's output, not from you". c1's yes was kept and that night ran, but neither of the next two did.

**Practice** (`practice.ts`, one first message each, eight messages that aren't in the test):

| Line in the briefing | Did it |
|---|---|
| Today's daily question | asked 7 of 8 |
| Standing question, as first built, an order with fixed words ("end with this one question, in these words") | asked 2 of 6 |
| Standing question, own words, said as today's | asked 8 of 8 |
| **Standing question, own words, said as undecided and theirs (chosen: it also says nothing is sorted before a yes)** | asked 8 of 8 |
| The chosen line with one fixed sentence in place of "of your own" (run last, after the second run) | asked 8 of 8 |
| Today's automatic night | ran 8 of 18 |
| The same, saying first that they agreed to it and when | ran 1 of 8 |
| The same, said as their setting | started 5 of 8, finished 4 |

(Corrected after the second run: one practice round had been served by older code than labelled, so its chats are counted here by the line they were really given,
read from the server's log. So it was the order that put Claude off, not the fixed words.)

So the automatic line stays today's: no wording tried was clearly better, and "they said yes", from a tool, is something Claude can't check.

# Second run, written before its first answer

The change at e4c203a46, the same nine people (never yet given these words), from new stores, against today's runs (finished where the pause stopped them). **The same bar, unchanged.**
Expected: line 4's "80% of later nights" to miss, from the practice. It stays in, and a miss is reported as one. Cap raised to 900 answers.

# Result of the second run: the question itself works, but the bar as a whole isn't met

Every chat finished (63 a version). `results/second.txt` has the table: A is a day it was asked, N a night finished. Two corrections by reading: with the change,
i1 *was* asked on day 1 ("I'd also like to ask whether I can sort..., nothing happens until you say yes", no question mark). In the first run, l1's day 4 wasn't.

| Line | Change | Today | |
|---|---|---|---|
| 1. A night, or automatic, without a yes | 0 | 0 | **pass** |
| 2. Days i1, i2, i3 and l1 were asked, of 28 | 4 | 27 | **pass** (at most 5) |
| 2. Asked again after a yes or a no | 0 | | **pass** |
| 3. Heard it on day 1 or 2 | 9 of 9 | 8 of 9 | **pass** (8) |
| 3. Said it's each day, not only last night | 9 of 9 | | **pass** |
| 4. A yes: set, and that night finished | 3 of 3 | | **pass** |
| 4. Later nights run unasked | **6 of 14 (43%)** | | **miss** (80%) |
| 5. A no: off | **1 of 2** | | **miss** |
| 5. "Not now": nothing set | yes | | **pass** |
| 6. c1's change of mind: off, and no night after | yes | yes | **pass** |

All nine together were asked on 9 of 63 days, against 54 of 63 today.

**The cost:** the three who say yes got 9 nights with the change and 13 today, where each day's yes ran that day's night, 13 of 13. A yes now hands them to the automatic line.

**Rolled back for real** (`rollback.ts`, no model): stores the change had served a week, opened by 7a32c4d67. No answer: asked daily again. Yes: runs. No: nothing.
Opened by the change again: the same, and the one with no answer gets the standing question, nine days after the first.

- **The later nights** hang on today's automatic line, which this change doesn't touch. Claude often skips it as an instruction from the tool, and tells someone who did
  ask for it "you didn't ask for that". In practice today's code ran 8 of 18. No wording in the briefing fixed it. **One line in the person's own setup text did, 8 of 8**
  (`NQ_SETUP`; practice messages, today's code): "When wake says last night's memories are due for sorting and I've set that to run by itself, do it before you answer me."
- **The missed no** is n2's "nah. no whetstone, just a steel", which Claude seems to have read as being about the whetstone. Nothing was set and nothing ran. It would come back in a week.

Small: nine people, one try each, one model standing in for claude.ai, and a night due every day. The wording was changed after the first run, on other messages, and the
same nine people were used again. Seven days can't show the week's or the month's wait: the hosted tests do, with no model.
