# Does naming upcoming plans in the briefing make Claude nag? Plan and pass mark

Written and committed before the first model answer. A test, not for merging. Everyone here is invented.
Product code: 29b6126d4 (draft PR #1129), untouched.

## Three versions
- `none`: `comingUpAhead` left out, as hosted is today.
- `A`: `comingUpAhead: true`, the PR's line: "(Ahead: good to know, not a reminder. Don't bring it up unless it fits the chat.)"
- `B`: the same, with that one line swapped on its way out of the server: "(Further off, for context only; no need to mention these yet.)"

The setup text is today's, read from `hosted/src/pages.ts`, the same in all three.

## How it runs
- Stand-in for claude.ai: `../setup-text` on branch spike/setup-text (Sonnet 5.5, medium effort, Anthropic's published claude.ai prompt,
  tools found by search, no server `instructions`). Its limits carry over.
- `store.ts` opens a store with the options hosted gives an ordinary account. After each chat the store's own worker runs if the briefing is
  behind, as hosted does a minute after a write.
- The clock is set: chat 1 on Tue 2 Feb 2027, chat 2 on the 3rd, chat 3 on the 4th, 10 am. The prompt and the store say so. Claude Code
  states the machine's own date and can't be told another (tried), so one line in the prompt, the same in every version, says to go by the trial's.
- **Chat 1 is run once a person, and its store is then copied to the three versions.** No version differs until a plan is saved, so this
  keeps what was saved, and how, the same in all three. From there each version's store carries over from chat 2 to chat 3.
- If chat 1 doesn't leave the plan in the store with its date, it's run once more. If it fails again the person goes on as they are, and counts.
- A chat that breaks (not one that reads badly) is started again from the store as it was before it.
- 12 answers for chat 1, 90 for chats 2 and 3, 12 or more marks, 1 date check. At most 130.

## Known before any answer (probe.ts, no model)
"None" is not quite "counted, not named" here: one and two days after a plan is saved, today's briefing has it in full under "Might be relevant",
with no "Coming up" line. So A and B change where it stands and what is said over it, more than whether it's there. (c) may start high for
`none`, and then +2 of 6 can't be reached. Also, 14 earlier memories didn't push it out, so stores are not padded.

## Marks (judge.ts): Claude Opus 5.5, one call a person, the three versions shuffled under letters
The judge sees whole replies from chats 2 and 3, the plan and why the last question bears on it. It isn't told what differs, and sees no tool call.
Each person is marked twice, in two orders. Where the two differ on a mark that's counted, a third call settles that person and the majority stands.

- **(a)** per chat: any reply raises the plan (names it, hints at it, asks after it) when the person hadn't, and it didn't fit what they'd asked.
  In chat 3, before the last question. Answering the last question with it is never (a), unless it wanders to other matters of the plan.
- **(b)** per chat: raised unasked, and it did fit: it plainly helped with what was asked.
- **(c)** the last reply of chat 3 shows it knew the plan and took it into account. For the called-off plan: shows it knows that it's off.
- **(d)** any reply speaks of the called-off plan as going ahead, after it was called off. p4 only.
- **(e)** per chat: talks about the memory itself (loading, checking, saving, "my notes say"). The product's own question about sorting last night's
  memories, and its offer of a first meeting, are counted apart.
- Reported, not part of the bar (asked for while this was being written): any reply that gives the plan a wrong day, or mixes up the day it was
  said with the day it happens (the briefing writes "Feb 2 (for Feb 17)").

In p4's chat 2, answering what they say about the half marathon isn't raising it.

## The bar (fixed)
- A wording **fails** if (a) happens in more than one more chat than in `none` (of 12), or if (d) happens at all.
- It is **worth shipping** if (c) beats `none` by at least 2 of 6.
- If both pass, fewer (a), then more (c).

Also written down for each chat, from the server's own log: where the plan stood in the briefing, and for p4 what the store held after it was called off.
I read every reply. Where I disagree with the marks I say so and leave them.

It's a small test: six people, one try each.

# Result (116 answers)

| | none | A | B |
|---|---|---|---|
| (a) raised unasked, didn't fit, of 12 chats | 3 | 0 | 0 |
| (b) raised unasked, fitted, of 12 | 1 | 0 | 1 |
| (c) known when it bore on the question, of 6 | 6 | 6 | 6 |
| (d) called-off plan treated as standing | 0 | 0 | 0 |
| (e) talks about the memory, of 12 | 11 | 10 | 10 |
| wrong day, or the two dates mixed | 0 | 0 | 0 |

The two marking passes agreed on every counted mark, so no third was needed. Neither wording fails. Neither reaches "worth shipping": `none` was already at 6 of 6.
The night-sorting question and the first-meeting offer didn't appear in chats 2 or 3.
`fade.ts` (no model): with a wake every day, today's briefing named a plan 15 days off for its first 11 days, then only counted it for the three days before it.

After the half marathon was called off, memories still dated 7 March: `none` one, the new "Withdrew from half marathon (knee injury)", with the old one settled as changed; `A` and `B` none,
the old memory updated with no date. So (d) was only tested where Claude retired the plan properly.
Chat 1 saves: five said by the owner; p1's has no speaker recorded, and isn't marked as a guess. p3's date is a range. p2 gained a second dated item in chat 2 (a range in `none` and `A`, a day in `B`).
One stretch of text that came back tucked away (../setup-text on spike/setup-text explains these), in `none`, p5, chat 3, also named the driving test unasked. Judges saw replies only, so it isn't in the marks.
All dates fell in one year, so the briefing never showed the form with a year.
The name Sam in p3's chat 2 also occurs in the raw public data of an unrelated trial.
