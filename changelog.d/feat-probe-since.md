- **`probe-oq4 --since YYYY-MM-DD` reads from a day on.** Only sessions whose first turn is on or after that day are
  counted, in every table. A session that began earlier and ran on is left out whole, and the top of the output says
  how many sessions and rows were left out, and why. Daily summaries of old days can't be split by session, so they
  are left out too.
