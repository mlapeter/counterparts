- **Prompts after a pause are quicker.** Once a day, after enough new memories, the background worker compacts the
  search cache so the first prompt after an idle minute reads it in a few large pieces instead of thousands of small
  ones, and two small indexes let each prompt skip its last two reads of every memory. On a 14,000-memory store the
  prompt hook took about 240 ms less with its files cold and about 15 ms less warm. Nothing it says changes, and the
  store's format is the same: an older version opens it as before.
