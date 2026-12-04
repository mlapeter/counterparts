- **`counterparts export --move-up <file>` writes your memory as one file for Counterparts
  Online.** It is the database, gzipped, for the account page's "Bring your local memory" (not
  switched on yet). It isn't encrypted (the service has to read it), and it says so. It leaves
  out each conversation's recall state, keeps your folders, and trims old telemetry only when the
  memory is over the online limit, saying what that costs. It also says how many sessions still
  wait to be written up, since their words don't travel. The memory on your computer is only read.
