- **A pause now holds for what you typed while it lasted.** Until now, anything you typed
  in a paused folder — or after stepping into a folder set to off — was saved anyway at
  the first turn-end after memory came back on, and the night's write-up could read it.
  Now a turn is kept only if memory was on when you typed it: each prompt typed while
  memory is on leaves a small marker (a hash of the words, never the words), and a
  turn-end keeps only the turns those markers vouch for. Everything else is passed over
  for good, including a prompt typed while paused whose turn ended after you resumed.
  Text from before this version keeps the old rule. In Claude Code and Codex.
- **Shell lines you run with `!` in Claude Code are no longer saved to memory, paused or
  not.** What matters usually gets said in the next turn, which is. (Their output often
  holds things that shouldn't be kept, a login command's among them.)
