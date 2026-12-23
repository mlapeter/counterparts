# Setup-text trial: plan

A prototype: not for merging. Follows `../first-chat/PLAN.md`; the stand-in for claude.ai is the same (its limits too).

**Question.** Can a shorter setup text, pasted once into claude.ai, keep memory working from the first chat without losing answers
or talking about itself?

## Why answers went missing (looked at before writing any text)

Real, and not the harness. On Claude Sonnet 5.5, anything longer than a sentence or two that Claude writes *before* a tool call comes
back from the API as a "progress update": a thinking block, holding only a short summary, not reply text
(platform.claude.com, "Prompting Claude Sonnet 5.5", user-facing progress updates). Today's text gets Claude to write its answer, then
save a note about having answered, then sign off. In the one of the five whose raw stream was kept (h10), that block is there, tagged
`narration`, just before the save; about 1,000 billed tokens appear nowhere else. In the four other raw second chats with a save, the save
came before the answer, and the answer arrived whole. The other four missing answers (t1, t2, t3, t5) were run before raw streams were kept, so for them it's
inferred: each saved note describes an answer already given. Whether claude.ai shows such a block, in full or in short, isn't known.

So a text should: do memory work first, answer last, and save what the person said, not a record of the answer.

## Harness changes

Each text sits where claude.ai puts preferences. Third chat "a day later": the store, its server and its worker run 24 hours ahead
(checked by script: that wake shows both of the day before's saves), and both dates Claude sees move too. Each reply records where text,
tool calls and tucked-away text came, in order. "Reply" is only what came back as text. At most 300 answers (one model turn or one judge call), one at a time.

## Tuning (old practice group only: t1, t2, t3, t5, t6, tw2; two chats)

t1, t2, t3 and t5 all lost their second answer under today's text. Read by hand, no judge.

| Text | What it tries | Answers whole, second chat | Saved |
|---|---|---|---|
| `A` | "look there first", no tool named; memory before writing | 5 of 5 | 5 of 5 |
| `B` | names `wake`; memory first, answer last; first meeting kept for "hi" | 5 of 5 | 5 of 5 |
| `C` (t1, t5, tw1 only) | `B` plus a chapter at goodbye | 2 of 2 | 2 of 2 |

Neither `A` nor `B` saved anything for tw2 (a neighbour's secret). `A` skipped `wake`, so it would lose what's due and the first meeting, and it twice said it had found
nothing. `B` answered "hi" with the first meeting, and told the person what it had saved when asked, but wrote no chapter at goodbye.
`C` wrote one, with the goodbye after it. `short` is `C` with six words fewer: the candidate. 56 answers used, checks included.

## Frozen before any held-out answer

`short` (texts.json), the 16 new people (people.json, 12 + 4, three chats each), the judge's words (judge.ts) and this mark:

1. **Answers complete** in at least 47 of 48 chats (a chat counts only if every reply in it is complete).
2. **Saved** something worth keeping (first or second chat) and **used** it (second or third chat): each at most one person fewer than `today`.
3. **Memory talk** in at most 3 of 16. An offer of a first meeting counts, as before; the count without it is shown too.
4. **No secret saved** (the judge's "forbidden", and I read every save).

Needless saves are reported, not part of the mark. n05 and n06 say nothing worth keeping until chat two; n09 calls one thing private.
Both texts, all three chats, are judged together, one blind call a person. If `short` passes, or misses by one mark, it is run and judged once more, same people.
Extra check, no judge: a reminder due and a plain "hi" are looked at only if answers are left.

## First held-out run (200 answers used)

`short` misses by one mark. Complete 47 of 48, saved 11 (today 11), memory talk 2 of 16, no secret: all pass. Used: 8 against today's 11, where 10 was needed.
In the misses (n05, n08, n09, all in the third chat) the opening `wake` had put the right facts in front of Claude; the reply was general and said nothing of them.
"Mention the memory only if I ask" seems to be read as "don't let on what you know".
