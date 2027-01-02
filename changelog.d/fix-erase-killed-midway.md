- **A delete interrupted halfway is now finished.** If the computer or the server stopped after a memory was hidden and
  before its words were blanked, or the blanking failed, the words stayed in the database and nothing came back for
  them. A later clean-up, an hour or more after, now blanks them, and one that keeps failing is reported instead of being counted as done.
  Stopped later than that, the words could stay in the search index and in freed parts of the files, and some other
  memories out of the word search; and a deleted chapter's own file could stay under `journal/`. That clean-up does
  every one of those steps again, for deletes an earlier version left half done too. A delete is recorded as complete only
  after every step that can be tried again has been done; if something couldn't be reached and can't be tried again, the
  record says so. And `counterparts doctor` says when one can't be finished.
  Online, a delete no longer holds everyone up for five seconds while the backup has the file open, and it is recorded as
  complete only when the words have left the file beside the database too.
  And what you do while a delete runs stays as you did it: a memory or a copy you bring back, a correction, a card.
