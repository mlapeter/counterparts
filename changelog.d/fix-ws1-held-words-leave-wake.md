- **A deleted memory leaves the wake at once.** Deleting a memory in chat, or removing it with
  `counterparts remove`, hid it from recall and everything else, but the last published wake was a
  copy made before the delete. The dashboard, the night's dream, and a session start that couldn't
  rebuild its wake (a chat with no wake budget set, which includes hosted by default, or a second
  host with a different budget) could still show the memory's words until something else rebuilt
  the wake. Now the wake is rebuilt as soon as a memory is deleted. Any reader that still finds the
  older copy builds a fresh wake without the deleted memory, or, failing that, a short wake with the
  self page and no memories. It is never the old text and never a blank. Undoing a delete puts the
  memory back at the next turn-end.
