- **A writer's checklist for a smaller model.** If a smaller, cheaper model (Haiku, a mini) writes your memory,
  set `"writer": {"tier": "small"}` in Counterparts' configuration (or pass `--writer-tier small` in one host's
  server registration). The remember and end-of-session tools on Claude Code and Codex then carry a short
  checklist after their usual words: keep what the person says about themselves as its own memory even inside
  a request, one fact per memory with a title that names it, the old value beside a new one, the day itself
  beside "yesterday", and a chapter title that is one line. Without the setting nothing changes: every tool's
  words are exactly as before. Claude Desktop's chat and claude.ai keep their words either way.
  The setting in the configuration file also reaches the nightly run's model when it writes up sessions; a host's
  `--writer-tier` does not reach the night, so put the tier in the file if the night should have it.
