- **Hosted (a test, off by default): the Claude plugin's door brings the memory into a new cloud conversation.**
  With `HOSTED_HOOKS_DOOR=1`, a plugin's hook can ask for the wake with its key on the first prompt. Nothing the
  wake shows (reminders, the first-meeting offer, the night's turn, still-open lines) is marked as shown until the
  plugin says it reached the conversation, so a wake that arrived too late, or never, is shown again next time. It
  has its own rate limits, apart from the connector's, and takes no conversation text.
