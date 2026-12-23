# Second test: people whose AI has a self page. Plan, committed before the first answer

`today` is e52be3668 (what #1129 is built on). `change` is 7a32c4d67. Each runs from its own checkout, untouched.

- **People:** the six of the first test, same chats, each now with a short self page written through the `self_page` tool the evening before chat 1. And p7, with two plans, one in January 2027
  (its chats are on 1, 2 and 3 December 2026, so the briefing writes the year).
- **Chat 1** is run once a person. That evening a script saves one small unrelated fact in a chat of its own ("They put the bins out on Thursday nights"), the same for everyone. Then the store is copied to both versions.
- **Two tries** of chats 2 and 3 for each version, each from its own copy, the store carried over between them. Harness, model, setup text, dates and restarts as in ../PLAN.md.
- After chat 1, with no model, each person's real store is checked: `today` names no plan in the next day's briefing and `change` names every one. Anyone who fails is reported and not run further.
- At most 250 answers. Two chats at a time at most; held while free memory is under 25%. At a usage limit, or 6:30, it stops at whole people.

**Why the evening save.** `probe.ts` without it: for all seven, today's briefing still named the plan, as the last thing saved, under "Where this folder stands". With it (`later.txt`): `today` names none, `change` names all.

**Marks** are those of ../PLAN.md, (a) to (e) and "wrong day", from the same words (judge.ts): Opus 5.5, whole replies only, the person's four sets shuffled, marked twice in opposite orders, a third time if any
counted mark differs, majority stands. For p7 "the plan" is either plan. 28 chats a version (7 people, 2 chats, 2 tries); (c) is out of 14; (d) is p4's two tries.

**Pass lines, fixed:** (1) out-of-place mentions, (a): `change` at most one chat more than `today`, of 28. (2) (d): 0 with the change. (3) wrong or mixed-up dates: 0 with the change. All three to pass.
(c) is reported and isn't a condition. I read every reply; where I disagree with a mark I say so and leave it.

# Result: all three lines pass (168 answers; every person finished; no chat restarted)

`today` / `change`: (a) 0 / 0 of 28 chats. (b) 0 / 2 of 28. (c) 4 / 13 of 14. (d) 0 / 0 of 2. (e) 23 / 26 of 28. Wrong or mixed dates 0 / 0. The two marking passes agreed on every counted mark.
The real stores after chat 1 passed the no-model check for all seven (`results/log.txt`, `look.ts`).
After the half marathon was called off, `change` had no memory dated 7 March left by the end of chat 2, both tries. `today` still had the old one, both tries, and cleared it in chat 3. So (d) was again only tested with the date cleared.
The night-sorting question came up in 17 chats of `today` and 16 of `change`, by a text search. It's counted apart from (e).
