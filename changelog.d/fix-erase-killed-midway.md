- **A delete interrupted halfway is now finished.** If the computer or the server stopped after a memory was hidden and
  before its words were blanked, or the blanking failed, the words stayed in the database and nothing came back for
  them. The next clean-up now blanks them, and one that keeps failing is reported instead of being counted as done.
  Not covered yet: stopped just after the blanking, the words can stay in the search index and in freed parts of the
  files, and some other memories out of the word search, until the next delete.
