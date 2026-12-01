- **Each prompt's memory step is quicker.** Reminder dates, recurring dates, "already done" checks and
  beliefs are now read through indexes the store already had instead of walking every memory, and the
  embedding table's identity check is remembered between prompts rather than re-hashed each time. On a
  14,000-memory store the prompt hook took about 75 ms less. Nothing it says changes, and the store's
  format is the same.
