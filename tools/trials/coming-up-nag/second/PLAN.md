# Second test: people with a self page. Stopped at the no-model check, no answers spent

`today` is e52be3668 (what #1129 is built on), `change` is 7a32c4d67, each run from its own checkout. The same six people, each with a short self page, plus p7 with two plans, one in January 2027.

The check (`probe.ts`) was that `today` leaves the plan unnamed and `change` names it. As designed, `change` passes for all seven and `today` fails for all seven:
the plan is the last thing saved, so today's briefing gives it in "Where this folder stands: ... no chapter - '<plan>'". p7's January plan shows, the December one doesn't.

Possible fix, checked with no model (`probe.ts later`, results in `later.txt`): a second chat that evening, by script, saves one small unrelated fact. Then `today` names 0 plans and `change` names every one, for all seven, one and two days on.
Not adopted: it changes the set-up, so it waits for a yes. The marking rule and judge aren't written yet; they'll be committed before any answer.
