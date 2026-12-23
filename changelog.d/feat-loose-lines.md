- **Recall can end with the nearest other things it knows (off by default).** On a store of up to 30 memories, asking
  about a subject whose word the memory doesn't use ("what do they do for a living?" for "they run a small bakery")
  often found nothing. With this on, a facts answer ends with up to ten more memories, nearest first, marked as not
  matches. Each is shown whole or left out, so what was asked to be kept private stays with it. They aren't counted as
  matches, don't keep a memory from fading, and only use room the matches left. A larger store's answers don't change.
  Hosted turns it on with `HOSTED_LOOSE_LINES=1`; there is no local setting yet.
