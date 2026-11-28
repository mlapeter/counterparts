- **Capture no longer reads the host's copies of what it sent the model as conversation.**
  Recent Claude Code versions (seen from 2.1.308) also write into the transcript a copy of
  every request message. These were taken for turns, so the person's words and replies were
  captured twice, the host's own lines ("Tool loaded.", system reminders) reached memory and
  the wake's "Last said" line, tool calls and recall lookups were counted twice, and the
  end-of-session ask counted the copies as typed turns and came early. A session already
  part-way through keeps its place: nothing is captured again and nothing new is skipped.
  What was captured that way before stays as it is.
- **Doctor says so if a transcript line of an unrecognised kind was passed over.** Capture now
  reads turns only from the transcript's ordinary user and assistant lines; any other line
  that names a speaker is counted by its kind on each session-end record, and a kind not known
  to be safe shows as an amber "Transcript lines" with its name and count (never its text).
