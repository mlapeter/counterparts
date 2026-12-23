- **The /try/ demo refuses a write meant for another chat.** All tabs of a browser share one demo cookie, so opening a
  share link in one tab could send what an older tab typed, saved or erased to the shared chat. `/demo/state`, `turn`,
  `new` and `adopt` now give `chat`, an id of the chat that opens nothing; the page sends it with every message, new
  conversation, erase, save and share, and hosted answers 409 `chat-changed`, with nothing done, when it isn't this
  browser's chat. A page that sends none works as before until its chat is shared. An answer still on its way when a
  browser joins a shared chat no longer puts the old cookie back. No database change. Hosted only.
