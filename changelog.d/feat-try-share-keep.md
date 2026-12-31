- **A shared demo chat can be saved from any browser it's open in.** With the /try/ share link (still off by
  default), a browser that joined by the link can now press Keep. The keep belongs to the browser that started it:
  only that browser's sign-up is tied to it, only a press there (or a later sign-in from there) moves the memories,
  and while its link is out no other browser can start one. A message or a new conversation from any browser now
  calls a pending keep off instead of being refused; that sign-up link then moves nothing and the account page says
  "This chat moved on; start Save again." Once a keep moves the memories, the link dies and every other browser of
  that chat is unlinked and starts on a fresh demo. `/demo/state` adds `devicesJoined` (every browser, while sharing
  is on); the share panel says "Anyone with this link can see this chat and what it kept, continue it, or erase it.", with
  `saidSmall` "Erasing or saving ends the link." Hosted only.
