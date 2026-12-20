- **The first conversation of a day reads today's wake.** A hosted store (claude.ai, ChatGPT) with no wake budget delivers
  the bundle the last turn's end published, and the day's first one was yesterday's: "Coming up" said "none due
  today" with a plan due that day. The day's first wake now renders the bundle again for today before it is read, in the
  room it was composed in. Later wakes that day are unchanged, and the wake budget stays opt-in. It adds about 40 µs a
  memory to that first wake (about 17 ms at 400 memories, 110 ms at 3,000, 310 ms at 10,000, 1 s at 25,000).
- **The door's token-check 401s are logged.** A /mcp call answered 401 because its token was missing or didn't check
  writes one line (a locked store's and a revoked connection's 401s are not logged here),
  `[hosted] door.unauthorized n=<count> why=no-token|bad-token client=<name>`. The count is this process's since it
  started. The client is the name the connection's `initialize` gave, when the door knows the connection, else the
  User-Agent's product word, cut to a short plain word. A token that didn't check is logged every time. A call with no
  token, which is how every OAuth client starts, is logged at the 1st, 10th, 100th and then every 1,000th, with its own
  count. The line never carries the token or anything made from it, and it carries no store, since a token that didn't
  check names none.
