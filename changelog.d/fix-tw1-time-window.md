- **"As of <date>" in a facts question now means up to and including that day.** `recall` with `mode: "facts"`
  read "as of" (and "as at") a date as that one day, so a value written down before it was cut out. It now reads
  like "until" and "by": everything through the date. "On <date>" is still that day.
- **A time window in a facts question now shows its best matches from before it.** After the window's own
  results, up to three memories from before the window follow under "outside the window, from before it", when
  they match the question better than what the window holds (any of them when the window holds fewer than three).
  So "what might she enjoy after the move?" shows what she said she liked before it, instead of nothing. The
  window's results are unchanged and come first; nothing from after the window is shown, so "as of", "until" and
  "before" answer with the state then. When room runs short, these go before the "next 20" titles.
