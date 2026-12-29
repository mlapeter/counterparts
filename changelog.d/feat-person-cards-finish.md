- **Person cards at the start of a chat wait for a night to catch up** (still an experiment, off by
  default). With `counterparts person-cards-show named-and-start`, someone you've told of since a
  night last read about them isn't at the start of a chat until a night has.
  After switching it on, someone appears once a night has read their newest and most strongly felt memories,
  usually the first night; the rest isn't waited for. Anyone who may have died, whom you may have parted
  from, or whom you asked not to be reminded of stays out of sight until a night has judged it.
- **One thing told in confidence no longer hides a person's whole card for good.** Once a night has looked at it, it's left out,
  with any fact that would give it away, and the rest shows, named or at the start of a chat. If it may be
  a death or a parting, the card still waits for a night.
- **Before going back to 0.4.13 with `named-and-start` on, run `counterparts person-cards-show named`:**
  naming someone you've told news of is slower there on a large memory.
- **Deleting a memory that asks for something to be kept quiet names it by its id, not its title,** in a
  few more wordings ("she hates people knowing").
- **A missing detail isn't read as a secret any more.** "Exact day not told", "which one, I was not told" and
  "she didn't say where" made person cards treat the memory as told in confidence. "Mum was not told" and "don't tell" still do.
