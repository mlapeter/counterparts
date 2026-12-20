- **The first conversation of a day reads today's wake.** A hosted store (claude.ai, ChatGPT) with no wake budget delivers
  the bundle the last turn's end published, and the day's first one was yesterday's: "Coming up" said "none due
  today" with a plan due that day. The day's first wake now renders the bundle again for today before it is read, in the
  room it was composed in. Later wakes that day are unchanged, and the wake budget stays opt-in. It costs that first wake
  about 17 ms on a store of 400 memories and about 90 ms at 3,000, measured locally.
- **The door's 401s are logged.** Each /mcp call answered 401 writes one line,
  `[hosted] door.unauthorized n=<count> why=no-token|bad-token client=<name>`. The count is this process's since it
  started. The client is the name the connection's `initialize` gave, when the door knows the connection, else the
  User-Agent's product word, cut to a short plain word. A token that didn't check is logged every time. A call with no
  token, which is how every OAuth client starts, is logged at the 1st, 10th, 100th and then every 1,000th, with its own
  count. The line never carries the token or anything made from it, and it carries no store, since a token that didn't
  check names none.
