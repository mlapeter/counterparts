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
| Standing question, word for word, said as a question for them | asked 2 of 6 |
| Standing question, own words, said as today's | asked 8 of 8 |
| **Standing question, own words, said as undecided and theirs (chosen: it also says nothing is sorted before a yes)** | asked 8 of 8 |
| Today's automatic night | ran 5 of 14 |
| The same, saying first that they agreed to it and when | ran 4 of 12 (3 of 4, then 1 of 8) |
| The same, said as their setting | started 5 of 8, finished 4 |

So the automatic line stays today's: no wording tried was clearly better, and "they said yes", from a tool, is something Claude can't check.

# Second run, written before its first answer

The change at e4c203a46, the same nine people (never yet given these words), from new stores, against today's runs (finished where the pause stopped them). **The same bar, unchanged.**
Expected: line 4's "80% of later nights" to miss, from the practice. It stays in, and a miss is reported as one. Cap raised to 900 answers.
