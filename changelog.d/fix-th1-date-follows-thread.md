- **One item, one date.** When the assistant added a guessed date to an open item, a later edit
  that named the item's first id didn't find that date: the owner's confirm left the old dated
  copy behind, still saying "unconfirmed"; a new date made a second dated copy; and "done" left
  the date in place. Now the date travels with the item, so a confirm clears "unconfirmed", a new
  date replaces the old one, and "done" drops it.
- **A side note doesn't close the item.** A memory written beside an open item (`how: open`) that
  took its date no longer drops the item from Still open.
