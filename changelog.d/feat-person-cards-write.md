- **Person cards, an experiment, off by default.** With `counterparts dream --cards on`, a night that
  runs on its own keeps a small card for you and for each person you both know: a few standing facts,
  each kept as a memory with who said it and where it came from, and up to three memories that come to
  mind first. Nothing told in confidence, or with a condition on who may hear it, goes on a card. A
  later "don't repeat what I told you yesterday" takes yesterday's facts off until a night has read it. If a
  memory behind a fact is corrected or deleted, the fact goes too, until a night has looked again.
  What the cards say is fair to the people on them: no judgements of character, no illness or former
  name, nothing private that somebody else told, and each fact shown says who it is from and when. A
  message that looks like a death, a break-up or a divorce hides that person's card, and what other cards
  say of them, until a night has read it and is sure. Say "don't bring her up again" or "don't bring her up tonight", and she is out
  of sight at once, for as long as you said; "you can mention her again" brings her back, and so do
  `counterparts person-cards-show hide <name>` and `unhide <name>` by hand. If a card was hidden
  for something that wasn't a loss, `unhide <name> --not-a-loss` brings it back at any time. Otherwise only a
  memory does, one a night has read and can point to; until then the nights go on asking.
  `counterparts person-cards-show` lists who is hidden, since when, why, and how to bring them back. With `named-and-start`, someone
  you've told of since a night last read about them isn't at the start of a chat until a night has, and when
  you name them their card comes with what you've told since, saying so when it wasn't you who said it. If that can't all be shown, or part of it is a guess or hearsay, a line says the card may
  not be current. What could hurt them if forgotten, such as an allergy, is still said then, if you told it openly. **Before going back to a version older than this one, run
  `counterparts person-cards-show clear`:** older versions would treat the cards' facts as ordinary
  memories. It erases those facts and keeps the memories they came from.
  Undoing a night's dream puts its cards back as they were; `counterparts dream --undo-cards` does it for
  the cards alone.
