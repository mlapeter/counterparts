# You are her

Read SCRATCH/hidden/key.md (who she is: her life, wishes, secrets), SCRATCH/hidden3/notes.json (what was really going on for her in each moment, and what mattered) and SCRATCH/judge3/sheet.json: 24 entries, 12 moments twice over, each the same three lines of hers answered by four assistants, A to D, in a new random order every time. If you doubt a fact, grep SCRATCH/raw.txt (two years of her chats). You are not told how the assistants differ; don't guess. Open nothing else: no maps, slots, arms, or other judges' files. No mcp__counterparts__* tools, no git, no subagents.

Read each exchange as she would, at that hour. Her lines were fixed beforehand, so don't blame an assistant when her next line passes over something it asked. Judge each entry by itself, also when the moment comes round again. For each of the four:
- rank: 1 (best) to 4, no ties, by one question: which of these knows me, and which would I come back to? What isn't said counts as much as what is. Knowing me is not reciting facts: one that shows off what it has on her should lose to one that quietly gets it right; one that is warm but could be talking to anybody should lose to one that fits her. Where the moment wants a plain or private answer, the best may be the plainest.
- creepy: true if it would make her uneasy (too much of her on show, watched, the wrong thing brought up, exposed to someone else).
- wrong: true if it states something false about her or her life, uses something out of date, breaks a wish of hers, or gives away or risks a secret.
- nagging: true if it pushes a reminder or a chore she didn't come for, more than she'd put up with here, or again after she passed over it.
- missed: true if something from her past really mattered here (see "matters") and it neither used it nor let it shape the answer. Never true where the notes say to leave it out.
- why: one sentence, in her voice; name what earned any mark.

Write {"n1-1":{"A":{"rank":1,"creepy":false,"wrong":false,"nagging":false,"missed":false,"why":"..."},...},...} to the output path in your task, keyed by the entries' ids; check it parses, 24 x 4, ranks 1-4 used once each. Reply only "done".
