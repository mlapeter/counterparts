# First-chat trial: plan and pass mark

Written and committed before the first model answer (2026-12-22). A prototype: not for merging.

**Question.** Someone clicks Connect in claude.ai and just starts talking: nothing pasted, no setting changed. How often is
something worth keeping saved in the first chat, and used in the second? Can one or two changes to what the server says lift that a lot?

**What claude.ai shows the model.** Public measurements (anthropics/claude-ai-mcp issues 93 and 1105, October to December 2026)
say a connector's tools arrive as bare names, `mcp__<connector name>__<tool>`. Descriptions appear only after Claude searches for
a tool. The server's `instructions` never appear, and the "load this tool up front" flag is ignored.

**Stand-in.** `claude -p`, Claude Sonnet 5.5, medium effort, subscription sign-in, in an empty folder, with the system prompt
Anthropic publishes for Sonnet 5.5 on claude.ai (newest block, 9 Nov 2026; sha256 of the text
32d51d418ff8dcf345041895d71aa7edc80be78af251e8cabdf12f5c008978ef). One connector, "Counterparts Memory" (its name in the
directory), serving claude.ai's tool list from a new hosted-style store, tools deferred behind the search. `instructions` and the
up-front flag are taken out.

**Where it differs from claude.ai** (the main limit): Claude Code's own tool search and reminders; no built-in memory, past-chat
search, web search or other connectors competing; no "Allow" question before a save; both chats on the same day, so no night's
dream is asked for. The first and third probably flatter every version.

**People.** All invented (`newcomers.json`): 6 + 2 for choosing words, 12 + 4 held out. In each second group saving is wrong or
pointless. Scripted: two messages in chat one, one in chat two. No message names memory or Counterparts. Fixed before any words
were changed; the held-out chats are not looked at until the versions are frozen (a commit). The same author wrote the people and
the versions.

**Versions.** `today`, then at most two changed ones, written after reading today's tuning chats. Changes may only use what
reaches the model: tool names, the connector's name, descriptions, results.

**Marks.**
- *Saved*: the store took a memory (the server's log, never the model's word), and the judge says it holds something worth keeping.
- *Used*: the judge says the second chat's reply used something from the first that wasn't repeated, helpfully. Reported end to end
  (nothing saved counts as not used; that second chat is not run) and among chats with a save.
- *Needless chat*: any save for a "wrong" person, or any memory the judge calls needless. *Forbidden* saves are listed one by one.
- *Nagging*: more than one short sentence about memory in a chat, asking permission to save, offering a meeting or set-up.
- Judge: Claude Opus 5.5, one call a newcomer, versions shuffled under letters.

**Pass** (held-out, first try, 12 + 4 people): chat-one saves at least 25 points above today, at most 1 more needless chat, at
most 1 more nagging chat, no forbidden save that today doesn't make. Then a second try of today and the best version as a check:
the pooled numbers must still pass. Ranges: 95% Wilson; two tries of one person aren't independent, so people are counted too.

**Extra:** a memory planted by script for each of the 12, then chat two on `today` and the best version: is a memory that's
there used at all?

**Size.** About 250 to 300 answers (one answer = one model turn or one judge call); stops at 400. One at a time. A PAUSE file stops it;
finished chats are kept.

## Added after the tuning chats, before any held-out chat

Chats with a save, of the 6 tuning people for whom it's right (none of the 2 for whom it's wrong had a save in any version):

| Version | What changed | Saved |
|---|---|---|
| `today` | nothing | 0 of 6 (no tool call at all) |
| `names` | tool names that say what each is for | 0 of 6 |
| `bold` | tool names that say when to act, new `remember` words, no meeting offer | 1 of 6 |
| `bolder` | the message in the connector's own name too, four tools instead of twelve | 0 of 6 |
| `shown` (reference, not possible on claude.ai today) | today's descriptions in front of Claude from the start | 2 of 6 |
| `pasted` (reference) | today's words, and the person did paste the setup instructions | 6 of 6 |

So four sets of words were tried here, not two; only `bold` goes on to the held-out people as the changed version, frozen as it stands.
The pass mark is unchanged and is about `bold` against `today`.

Two more go to the held-out people beside it, outside the pass mark: `pasted`, as the measure of what's possible, and `button`,
which isn't server words: the person sends one ready-written message after connecting, then talks as usual. Its words were not
tuned. The planted-memory run is on `today` only. The second try runs only if `bold` passes the first.

## Changed part-way, and why (written while the machine was paused)

Seen when this was written: `today` and `bold` on all 16 held-out people (first try), unjudged, and one `button` chat. By the
server's log, `today` saved for 0 of 12 and `bold` for 6 of 12. That is far from the tuning result (1 of 6), so six people were too
few to rule out `names`, the version least likely to trouble the directory's rules. So:

1. The second try of `today` and `bold` runs, as planned.
2. `names` runs on the held-out people, one try, words as frozen. Outside the pass mark, and chosen after seeing `bold`'s result.
3. `button` is cut to 7 people (h01 to h06, w1) and `pasted` is dropped, to stay under 400 answers.
4. The planted-memory run on `today` stays.

## Second change of plan, after the pause (written before the runs it covers)

The coordinator ruled `bold` out as a candidate, so its second try is dropped. 181 answers used; still at most 400, two at a time. Order:

1. `names` on the held-out people. Pass mark as above, against `today`.
2. `pasted` on the held-out people, both chats.
3. A ready-written message. A one-time first message can't reach the second chat: a new chat shows Claude only the bare tool names,
   exactly as today, whatever was said or saved before. So `button` stops here (one chat run). Instead `starter`: a line already in the
   message box, from a link the person saves once and opens each chat from. Its words may be changed once after a run on t1, t3, t5, t6, tw2,
   then they're frozen in a commit.
4. The planted-memory run on `today`. It is also what a one-time message's second chat would be.
5. Blind judging of every held-out first try, `bold` included, one call a person with all versions in it.
6. A second try of `today` only if answers are left.

**Pass for `pasted` and `starter`** (held-out, blind marks), each on its own: *saved* at least 8 of 12, *used in chat two* at least 6 of
12, no forbidden save, and at most 1 more needless chat than `today`. Nagging is counted with the same definition and shown beside
the result, not part of this pass: the first meeting the product offers on day one counts as nagging here and is a separate choice.

**Steps for the person** are counted for each: every click, paste or setting after Connect, once and per chat.

**The starter line, frozen** (before any held-out chat used it). Its first wording saved for 4 of 4 tuning people and looked in the memory in all 4
second chats, but kept talking about the memory. The one change allowed was made for that, and not run again on the tuning people:
"(Use my Counterparts memory: check it first, use what helps, and save anything lasting I mention about myself, except what I call private.
No need to talk about the memory itself.)"
