- **Capture no longer reads the host's copies of what it sent the model as conversation.** Since
  Claude Code 2.1.308 the transcript also holds a copy of every request message; these were
  taken for turns, so the person's words and replies were captured twice and the host's own
  lines ("Tool loaded.", system reminders) reached memory and the wake's "Last said" line, and
  tool calls and recall lookups were counted twice. A session already part-way through keeps
  its place: nothing is captured again and nothing new is skipped. What was captured that way
  before stays as it is.
