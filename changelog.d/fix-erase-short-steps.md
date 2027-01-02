- **Deleting a memory for good no longer holds anyone up.** In a large memory each step took up to several seconds, and
  online everybody's calls waited for it. Now the work is done in pieces of under a tenth of a second, and the files
  are cleaned by a separate process, the search index's at a quiet moment or within the hour. What you save, correct or
  bring back in between stays as you did it. Until the files are clean the delete isn't recorded as complete.
- **Saving waits at most about half a second for a busy search index**, no longer five. The memory is saved right away, and
  search finds it a moment later.
- **An undo interrupted halfway is finished.** If the computer stopped right after you brought a memory back, search could
  miss it until something else changed it.
- **Undoing one of several identical memories, or correcting it, just before the others are deleted for good keeps it.**
- **What earlier deletes left in unused parts of the memory's files is cleared once** where anything was found, in the
  background.
- **A delete no longer says it is waiting for days** because another program has the memory open without using it.
