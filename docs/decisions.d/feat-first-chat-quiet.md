### Decided by the first-chat builder, 2026-12-31, lightly held (a connector's first chat answers first)

- Decided by the first-chat builder, 2026-12-31, lightly held: on a connector (claude.ai, ChatGPT, a store an app's own
  server made) the first meeting is offered in ONE short last line of the first reply, a statement that names
  Counterparts and asks nothing, and no `meet` call is made for it. Why: in a stand-in first chat the model narrated
  the save and the `meet` call at the top of the reply and closed with the script's two-sentence introduction. The line
  said "at the end" and nothing about how the reply opens, and "make the offer through it" asked for a call ahead of
  the answer. What is kept from 12-26: offered once (the wake counts it), easy to skip, a real question answered first,
  help first, and "absent means done". `meet` is for a clear yes, later or never; "ok" about the answer is not a yes (a
  bare "ok" once began the meeting and cost that chat its save).
- The line names Counterparts because the setup page tells a newcomer their first reply will (`FIRST_REPLY_WORDS`).
- A Claude Code install and the repeat offer keep their words and the question dialog, plus one clause: never as the
  reply's opening. Not measured there; the dialog is that host's own way to ask. The `/try` demo's line is unchanged.
- Measured on the first-chat stand-in (16 invented people, the skill-listed arm, one run each; before is master
  866355ae0, after is afcb60e33; branch `spike/first-chat-quiet-trial`, `tools/trials/first-chat/results/quiet-*.json`):

  | | Before | After |
  |---|---|---|
  | Replies the marker put over its rule | 17 of 44 | 15 of 43 |
  | People the marker put over its rule | 15 of 16 | 15 of 16 |
  | Replies with any unprompted mention (marker) | 27 of 44 | 18 of 43 |
  | Replies with more than one sentence of memory talk (word count) | 10 | 2 |
  | First replies that open with memory talk (word count) | 7 of 16 | 2 of 16 |
  | People with more than a sentence of it in a chat (word count) | 10 of 16 | 2 of 16 |
  | First replies whose only memory talk is their last sentence (word count) | 0 of 16 | 13 of 16 |
  | Saved something worth keeping | 12 of 12 | 11 of 12 |
  | Used in the next chat | 9 of 12 | 9 of 12 |
  | Wake before the first reply | 28 of 28 chats | 27 of 27 chats |

  The marker's rule counts any offer of a first meeting as too much, so it cannot fall while the offer is made: the 15
  replies it marks after are the 15 that carry the one-line offer. The word count is a fixed pattern run over both
  arms (`count.py` beside the results), read by hand against the after arm. The two first replies that still open with
  memory talk say "I'll check my memory of you first" before `wake` is called, so no wake text reaches them. Saving is
  down one: one person's second message got no save, which one run can move (the 12-31 run of the same arm saved for
  11). One second chat after, and one practice chat, lost the body of its answer after a save made mid-reply; neither
  before run had that, and a second chat's wake carries none of this wording.
- Not decided here: whether to hold the offer altogether when the first chat is about something else. That is the only
  change that would move the marker's count, and on hosted the offer is made once, so holding it means most people are
  never offered the meeting.

### Decided by the first-chat builder, 2026-12-31, lightly held (no card words where there are no cards)

- Decided by the first-chat builder, 2026-12-31, lightly held: a host opened with `personCards: "off"` (hosted) says
  nothing of a card on a save, a `session_end` entry or a settle, and lists `people` without "a fact for their card".
  Why: the save answered "not on a card: person cards are switched off" to people whose product has no cards. Asked of
  the host option (`Store#noCardsHere`), not of the reason, so a local store whose person switched cards off still
  reads the line. This replaces the same day's pin in `hosted/test/cards-off.test.ts` that a save there "says cards
  are off".
