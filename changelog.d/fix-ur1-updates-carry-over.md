- **Updating an open item keeps it open.** A memory written with `updates` at an open item, without
  saying `unresolved` or `how`, used to drop the item from Still open with nothing to close it. Now it stays
  open on the new memory, with what would settle it; `unresolved: false` closes it, and so does a
  `status: done` close-out. A later close that names the first id still reaches it.
- **A done close-out is not a plain reminder.** A "done" write that updates a dated plain reminder
  and restates its date is now dated quietly, so it is not said on that day, and `counterparts
  mechanisms` no longer counts done ones as plain reminders due and not said.
