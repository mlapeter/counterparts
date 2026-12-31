- **An updated memory keeps its feelings, counted once.** When Claude updates a memory through `remember` and sends
  no `feelings`, the new version keeps the feelings the old one had, each from the moment it was felt, and the
  feeling counts (the weeks, the mood, a question about feeling) count that moment once. A correction copies none:
  its answer lists the old feelings and asks Claude to resend the ones that still hold. Sending `feelings`, even an
  empty list, sets the new version's own. Every host.
