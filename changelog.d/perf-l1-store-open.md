- **Opening the memory is quicker after a pause.** Each prompt starts by opening the store, and two of its first reads
  used to pull most of the memories into the disk cache to answer questions about the cards, beliefs and other
  self-written rows (about a tenth of the store). They now read only those rows. On a 14,000-memory store, once the background worker has built its read indexes, the
  prompt hook took about 70 ms less with its files cold and about 15 ms less warm. Nothing it says changes, and the
  store's format is the same.
