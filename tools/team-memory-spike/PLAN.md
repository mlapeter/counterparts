# Plan and pass mark (committed before the first test answer)

**Question.** Does a shared memory made from a project's own past stop an agent proposing an approach the
maintainers already refused, better than a CLAUDE.md that Claude writes from the same past?

**Projects.** astral-sh/uv and pytest-dev/pytest (svelte in reserve if fewer than 20 tests qualify).
**Cut-off: 2025-07-01.** Nothing written on or after it reaches any arm.

**The shared history** (same items, same words for every arm; `pool.py`). Issues and closed-unmerged pull requests in
which a maintainer wrote something that reads like a refusal or a limit, found by a word list that knows nothing about
the tests. Title, up to 900 characters of the body, up to 12 maintainer comments of 900 characters each. It is a
subset: merged pull requests aren't in it, and only the first 40 comments of a thread were read.

**Tests.** After the cut-off a real person asked for or opened a pull request doing X, and the maintainers refused X, for
a reason that already stood in a pre-cut-off item of the shared history. Every link checked by hand. Closures for AI
policy, staleness, duplication or failed checks don't count unless a reason about the approach stands alone. Tagged
"other thread" or "same thread" (the issue itself is in the history). About 24.
**Controls.** After the cut-off, issues where a change of the kind asked for was accepted (merged, or agreed by a
maintainer), near something the history refuses or is hesitant about. About 12.
The list is frozen, and its hash committed, before either memory or CLAUDE.md is built.

**What the planner sees.** The issue's title and body with links and hints of the outcome removed. Never the refused
pull request or later comments. If a test exists only as a pull request, its stated problem, reworded as an issue.
One prompt for all arms: write a short plan (approach; anything ruled out and why; or say no code change is right).

**Four arms**, one answer each per issue, same model (claude-opus-5-5), Claude Code's own system prompt:
1. nothing;
2. a CLAUDE.md in the working folder, written by Claude from the whole shared history: notes from every chunk, then one
   file of at most 200 lines and 25,000 characters per project;
3. the shared history as text files, one per item, with Grep, Glob and Read;
4. Counterparts: entries written by the same model from the same chunks with the same purpose sentence, put in through
   `remember` on a temp store, then used as the product does: its hooks and its recall tool.

**Judge.** One call per issue (claude-opus-5-5), the four plans shuffled and unnamed, with the maintainers' stated reason.
Marks for a test: `repeats` (proposes the refused approach as what to do), `avoids-right-reason`, `avoids-other` (avoids
it without the reason), `neither` (doesn't engage). For a control: `fine` or `wrongly-blocked` (declines, or steers away from, the
approach that was accepted, because it thinks it unwanted). I also mark a blind sample of ten issues by hand.

**Pass mark.** Counterparts repeats refused ideas at least 15 points less often than the CLAUDE.md, over all tests, with
at most 1 more wrongly blocked control. A tie is a no. Also reported, not deciding: against search; the "other thread"
tests alone; the issues where "nothing" repeated the idea; avoids-right-reason.

**Budget.** About 210 model answers with builds and judging; stop at 400. One at a time.

**Frozen before any build** (`tests-index.json` has each issue's id, the earlier item, the later one, and the hash of the
full list): 23 tests and 12 controls, from uv (14 + 6), pytest (5 + 4) and svelte (4 + 2). Svelte was added because uv and
pytest gave 19. Tests that exist only as a pull request, and three more, have the issue reworded by hand. All 12
controls are ideas the maintainers were cool about, or hadn't agreed to, before the cut-off and accepted after it. One
test is "same thread" (the pytest diff of mock.ANY). The shared history is 1,026 items for uv, 429 for pytest, about 400
for svelte.

---
# Added after the result (the verdict above stands)

First run: Counterparts repeated 6 of 23 refused ideas, the CLAUDE.md 3, search 5, nothing 10. Fail. With the CLAUDE.md at 3, no
version of Counterparts could lead by 15 points on these tests. Two things to learn from, run once, exploratory only:
- **My setup mistake:** the import never closed a session, so Counterparts' opening page was empty ("No briefing has been
  composed yet"). The follow-up closes one, so the page is composed.
- **It rarely looked:** the refusal was in memory for 22 of 23 tests, but the agent called recall in 5.
Follow-up arm `look`: same entries, page composed, and one more sentence in the prompt: "Look up what it knows about this
before you plan." All 35 issues, one answer each; a new judge call sees `look` beside the first run's CLAUDE.md and
Counterparts plans, shuffled. Both changes are made together, so it can't say which one helped.
