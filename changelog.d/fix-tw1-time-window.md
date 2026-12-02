- **"As of <date>" in a facts question now means up to and including that day.** `recall` with `mode: "facts"`
  read "as of" (and "as at") a date as that one day, so a value written down before it was cut out. It now reads
  like "until" and "by": everything through the date ("as of 12/20" asked in October is last December's). "On
  <date>" is still that day, and "as of today" or "as of last week" still mean that period. A value changed
  after an "as of", "until", "by" or "before" date no longer replaces the one that held then: the earlier value is
  the answer, marked as changed since. Other times ("last week", "on <date>") still lead with the current value,
  the older one shown beneath it.
- **A time window in a facts question now shows its best matches from before it.** After the window's own
  results, up to three memories from before the window follow under "outside the window, from before it", when
  they match the question better than what the window holds (any of them when the window holds fewer than three).
  So "what might she enjoy after the move?" shows what she said she liked before it, instead of nothing. The
  window's results come first; this list never takes anything from after the window, and a window still to come
  ("next week", "tomorrow") has none. When room runs short, these go before the "next 20" titles.
  `counterparts ask --full` and `--json` show them; the short `counterparts ask` list and the dashboard don't yet.
