- **Updating an open item keeps it open.** A memory written with `updates` at an open item, without
  saying `unresolved`, used to drop the item from Still open with nothing to close it. Now it stays
  open on the new memory, with what would settle it, whatever `how` is sent; it closes on
  `unresolved: false`, `status: "done"` or `eventDate: "none"`. A later write that names the first
  id still reaches it.
- **A done close-out is not a plain reminder.** A "done" write that updates a dated plain reminder
  and restates its date is now dated quietly, so it is not said on that day, and `counterparts
  mechanisms` no longer counts done ones as plain reminders due and not said.
