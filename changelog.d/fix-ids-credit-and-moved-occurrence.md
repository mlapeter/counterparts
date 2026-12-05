- **Reading an old id credits the memory standing for it now.** `recall {ids: [...]}` with an id
  that has since been superseded showed the old memory, but the session's boundary credited nobody:
  it saw only the archived id. Each id's use now lands on the memory that replaced it, as a title
  passed as `handle` already did; an old id passed as `handle` does the same.
- **Moving one occurrence of a repeating reminder moves only that one.** `remember {updates: <id>,
  eventDate: <new day>}` at a weekly (or daily, monthly, yearly) reminder re-anchored the whole
  series, so every later occurrence shifted. Now it moves the occurrence it is about (the one open,
  or the next, whichever is nearer the new day): the old day stays silent, the new day comes up
  once, and the next occurrence stays on schedule. To move every occurrence, send `recurring`
  beside the new date, as before. The reply says which it did.
