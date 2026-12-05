- **Reading an old id credits the memory standing for it now.** `recall {ids: [...]}` with an id
  that has since been superseded showed the old memory, but the session's boundary credited nobody:
  it saw only the archived id. Each id's use now lands on the memory that replaced it, as a title
  passed as `handle` already did; an old id passed as `handle` does the same.
- **Moving one occurrence of a repeating reminder moves only that one.** `remember {updates: <id>,
  eventDate: <new day>}` at a weekly (or daily, monthly, yearly) reminder re-anchored the whole
  series, so every later occurrence shifted. Now it moves the occurrence it is about (the one open,
  or the next, whichever is nearer the new day): the old day stays silent, the new day comes up
  once, and the next occurrence stays on schedule. The occurrence moved is the one nearest the new
  day ("the Nov 3 one moves to Nov 4" moves Nov 3). A day the reminder already comes round on is an
  ordinary edit, not a move. Later writes at the reminder's id reach the moved time: moving it again
  replaces it, marking it done closes it, moving or ending the series takes it along, and sending
  its usual day back puts it on that day again. To move
  every occurrence, send `recurring` beside the new date, as before. The reply says which it did,
  and the dashboard's waiting list skips a moved-away occurrence.
