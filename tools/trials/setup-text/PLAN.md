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
