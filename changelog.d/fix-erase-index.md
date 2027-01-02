- **Deleting a memory for good is much faster in a large memory.** Each one used to rebuild the whole search index.
  Now only what the delete touched is taken out or indexed again, and the files are cleaned once for everything due
  together. The deleted words leave the files as before. The first delete after this update still rebuilds the whole index,
  as does one after an interrupted delete: 20 to 50 seconds in test memories of about 20,000, where every delete took a
  minute or more before. What is saved in that time is kept: the save may take 5 seconds, and it may not show up in search until
  the next background run.
  Online, other people's calls are answered between the steps of a delete.
