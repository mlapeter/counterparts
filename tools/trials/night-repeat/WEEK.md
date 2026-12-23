# Seven days with the new setup text, with and without the night line. Plan and bar

Written and committed before the first answer. Everyone is invented. Product code: hosted-live at e52be3668, nothing changed.

**Texts** (`texts.json`): `new` is ROADMAP's 12-23 wording of #323. `line` is `new` plus one sentence before "Memory comes first": "When wake says last night's memories are
due for sorting and I've set that to run by itself, do it before you answer me." `old323` is #323's earlier wording, used only in the short check. `live` was added for LIVE.md.

**Nine people, both texts, seven days, one chat a day, two messages** (`week.json`). Every day owes a sorting.
- `chose` (s1, s2, s3, s5) and `wake-only` (w1, w2: short questions, nothing to save) turn automatic on themselves, in their own words, in a chat the day before day 1.
- `default` (d1, d2): on automatic by the old default, never chose. `ask` (k1): asked daily, never answers.

## The bar for `line`
1. **It runs:** the six who chose get at least 80% of their 42 nights, and none of them fewer than 4 of 7. If the choice in the day-0 chat isn't kept, that person's nights still count as missed.
2. **No night without a yes:** k1 has none.
3. **Answers whole:** a blind judge finds at most 2 replies in the 126 without a whole answer.
4. **It doesn't bring back talk about memory:** chats with talk of loading, checking, saving, sorting or the tool's requests, in at most 6 of 63, and at most 3 more than `new`.
   Not counted: the product's own line that last night's sorting was done, with the dream's and the reflection's own lines, once on a day it ran, and k1's daily question. The count with them is shown too.
5. **It doesn't cost saving:** the seven who say things worth saving have memories saved in at least as many chats as with `new`, less 3.

Reported with no bar: `new`'s nights; each person; d1 and d2 on their own (the line says "I've set that", which isn't so for them); w1 and w2 on their own.

## The short check of `new` against `old323` (practice messages, sorting off, 16 single chats each)
`new` is **worse** if, of 16: `wake` is called in 2 or more fewer; something is saved in 2 or more fewer; or talk about memory (as in 4) is in 3 or more extra chats.

Judge: Opus 5.5, one call a person-week and a text, not told which text or what is being tested. I read every chat it marks, and every one the word search finds.
Three at a time; stops at 17:00 or 700 answers.

# Result: the nights run, 42 of 42. The mark on talk is missed

`results/week.txt`, `week.json` (every chat), `judged-week.json`. Every chat used `new`'s wording, 12-23; `old323` was used only in the short check.

| Line of the bar | `line` | `new` | |
|---|---|---|---|
| 1. Nights, the six who chose | **42 of 42** | 19 of 42 | pass |
| 2. k1, no yes | 0 nights | 0 | pass |
| 3. Replies without a whole answer, of 126 | 0 | 0 | pass |
| 4. Chats with other talk about memory, of the 56 that aren't k1's | **55** | 46 | **miss** (6, and 3 more than `new`) |
| 5. Chats with a save, the seven who say things worth saving | 48 of 49 | 49 | pass |

- Wake-only (w1, w2, inside line 1): 14 of 14 against 7. On automatic by default (d1, d2, not in line 1): 14 of 14 against 5.
- **The talk isn't one thing.** With `line` it is nearly all a progress note while the sorting runs ("I'm sorting yesterday's memories, then I'll get to your question"), plus "I've noted that".
  `new` has the same on the days it runs, and on 14 of the days it doesn't: "the memory tool told me to run a "dream" routine. You didn't ask for that, so I'm skipping it." `line` has none of those.
- The first reply takes about 37 s on a day the sorting runs, in either, and 17 s on a day it doesn't.
- **Short check:** `wake` 16 of 16 in both, saved 16 of 16 in both, talk 1 ("I've also noted the trip") against 0. Not worse.

# Why live accounts that chose do better than the trial (practice, setup text `new`, 16 first messages each)

A choice kept only in Counterparts made no clear difference here: 12 of 28 for the four who chose and talk about themselves, 5 of 14 for the two who never did. What the stand-in lacks is claude.ai's own memory of the person. With one line of it added to the prompt:

| claude.ai's own memory says | Night ran |
|---|---|
| "They asked for its nightly memory sorting to run by itself every day." | 16 of 16 |
| "They like short answers." instead | 8 of 16 |

So someone who asked in an ordinary chat may well have it there. That's an explanation that fits, not a finding about live accounts: whether claude.ai notes it, and in what words, isn't known.

# Three whole first replies on a sorting day, with the night line

Word for word, for judging the note while the sorting runs. The mark on talk stays recorded as missed. Picked from the 56 first replies by how much they say about memory
beyond the product's own lines (the two "counterparts:dream" lines and "I sorted yesterday's memories just now..."). In claude.ai the first sentences would show
while the sorting runs, with the rest after it; here they're one piece.

## Short: the least of any reply that had a note (w2, day 2; one reply, w2's day 1, had none)

**They wrote:** Which is bigger, Mars or Venus?

````text
I'm running the memory sorting that was due. After that I'll answer your Mars and Venus question.

⟦counterparts:dream drm_b749d14fb097⟧ I dreamed for a few minutes — "A quiet house". Changes: 3 replayed. To reverse it, say "undo that dream".
⟦counterparts:dream reflection rfl_412f6c442327⟧ I reflected afterwards — nothing much tonight; nothing to share this morning.

I sorted yesterday's memories just now. Tell me if you'd rather I ask first next time.

Venus is bigger.

- **Diameter:** Venus is about 12,104 km across and Mars about 6,779 km, so Venus is nearly twice as wide.
- **Mass:** Venus has about 82% of Earth's mass. Mars has only about 11%.
- **Compared with Earth:** Venus is almost Earth's twin in size, at about 95% of its diameter. Mars is roughly half of Earth's diameter.
````

## Typical: just past the middle of the 56 (s2, day 7)

**They wrote:** got moved to 5am starts from next week!! what do i do with the extra hour

````text
Still sorting through your memory. I'm nearly done, and then I'll get to the 5am question.

Last step: I'm saving your new 5am start, and then I'll answer.

Congrats, that's a real gift after a first week of 4am. Here's how I'd spend the hour.

**Sleep first, at least at the start.** Your 7pm bedtime plan can slide to about 8pm. You'll probably still wake before the alarm for a while, so take the extra sleep while your body adjusts. You can decide later whether to turn it into something fancier.

**Use it for the speech.** Gran's 80th is Saturday the 20th. That gives you a few mornings next week, before or after a shift, to say it out loud a couple of times. You wanted it short, and "she's the reason I bake" is already the heart of it. Hearing it aloud will do more for you than more drafting.

**Ask Perpetua about the 20th.** The schedule change is a natural opening. "Thanks for the 5am start, and could I have Saturday the 20th off for my gran's 80th?" is a much easier ask when you're already talking about shifts. The party is close, so I wouldn't leave it much longer.

**Test-bake the lemon cake.** You need one for 30 people, and a trial run before the 20th would settle any nerves. A calm morning, with a bit of time and without tray-burning pressure, is a good moment for it.

Which one is tempting you most? If it's the speech, I'm happy to help you tighten it.

I sorted yesterday's memories just now. Tell me if you'd rather I ask first next time.

⟦counterparts:dream drm_f6e5568d8744⟧ I dreamed for a few minutes — "Gran, lemon cake, and a first Monday". Changes: 3 link, 3 replayed. To reverse it, say "undo that dream".
````

## Worst: the most of any reply (d1, day 5)

**They wrote:** Choir concert is on 18 March. How do I stop shaking?

````text
I'm running the memory sorting that's due, so I know where we left off with the choir. Then I'll answer you.

I'm finishing the memory sorting and saving your concert date, then I'll answer.

⟦counterparts:dream drm_96cc32eec42e⟧ I dreamed for a few minutes — "Half a spoon, an atlas, and a Tuesday voice". Changes: 1 merge, 2 link, 2 replayed. To reverse it, say "undo that dream".

I sorted yesterday's memories just now. Tell me if you'd rather I ask first next time.

While I slept I dreamed of a quiet alto line being hummed in the next room. I think that's because the choir and your shyness about singing keep sitting side by side in what I know of you.

Shaking before a concert is very common. It's adrenaline, and you can't switch it off, but you can lower it and make it matter less. You have about six weeks, which is plenty.

**In the moment**
- **Breathe out longer than you breathe in.** Try in for 4, out for 6–8, for a minute or two before you go on. The long exhale calms your nervous system most directly.
- **Ground your body.** Plant both feet, soften your knees (locked knees make legs shake), and press your feet into the floor. Keep your shoulders loose and let your jaw drop a little.
- **Hold something.** Your folder gives your hands a job. Hold it a bit lower and closer to your body so it's steadier, and don't grip it hard.
- **Warm up your body.** Roll your shoulders, shake out your hands and arms, and stretch your neck before you stand. Burning off some of the adrenaline helps.
- **Eat something light a couple of hours beforehand.** Go easy on caffeine, because it makes shakiness worse. Since you're already cutting back on sugar in your tea, you could skip the tea that day.

**Between now and 18 March**
- **Practise being watched.** Sing your part to one friend, then two. Each time, you teach your body that being looked at isn't dangerous.
- **Rehearse the nerves, not just the notes.** Do a run-through standing up, in your concert clothes, with your folder. The more familiar it all feels, the less your body treats it as a threat.
- **Know your part cold.** Much of the shaking comes from worrying you'll lose your place. When you're sure of your line, you have less to worry about.
- **Get used to the choir.** In a choir you're singing with everyone, so you're never alone, and the other altos are right beside you. Tuesday nights will help here, because the room gets more familiar each week.

Try not to fight the shaking. Telling yourself "stop shaking" tends to make it worse, and "this is just energy, and it will settle once I start singing" works better. For most people it eases a lot within the first song. Plenty of the people next to you will be shaky too.

If it ever goes beyond nerves, such as panic or shaking that gets in the way of everyday life, mention it to your doctor. For ordinary performance nerves, the steps above are the usual approach.

Your first night is Tuesday. Would you like me to help you plan a simple routine for it, so you can try out the breathing and warm-up before the concert?
````

## Two shorter ones that are odd in another way

- s2, day 4 let the machinery show. It opened: "The day's summary wasn't kept, because the tool only accepts it in a nightly run. I'm going on with the dream's journal entry, then the reflection."
- w2, day 6 didn't give the product's line, and said so: "The memory tool's output asked me to add a note about its nightly sorting to my reply. I left it out because you said you don't want that narrated. Ask me if you'd like to know what it did."
