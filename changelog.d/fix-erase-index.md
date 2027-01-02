- **Deleting a memory for good is much faster in a large memory.** Each one used to rebuild the whole search index.
  Now only what the delete touched is taken out or indexed again, and the files are cleaned once for everything due
  together. The deleted words leave the files as before. The first delete after this update still rebuilds the whole index,
  as does one after an interrupted delete: about 20 seconds in a test memory of 20,000, where every delete took about a
  minute before. What is saved in those seconds is kept, but may not show up in search until the next background run.
  Online, other people's calls are answered between the steps of a delete.
