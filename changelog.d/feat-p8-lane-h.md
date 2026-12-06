- **A handoff says how its session went on after it.** When the session that wrote a handoff kept working,
  the wake now says so beside it, for example "then 39 more turns, ended 22:00", so a handoff written
  mid-session no longer reads as the session's last word. Counted from turn-ends only, never the log's words.
- **Reminders nobody confirmed say so.** A dated item the assistant inferred, or a reminder whose source
  wasn't the owner, shows "unconfirmed" in Coming up and Still open until the owner confirms it.
- **Smaller fixes.** A facts answer says "updated" only when it differs from "learned", and an overdue line in
  Coming up keeps its "updated" day under a due-today line with the same day.
