- **Hosted: what you delete leaves our backups even if you never come back.** The backups drop old copies only as new
  ones are made, and nothing new was made for an account nobody used, so deleted words could stay in one. Now the
  server sees to it itself, for every kind of delete and for deletes made before this. It doesn't count as you being
  there.
- **Hosted: we closed a way a backup could fall behind without a word.** When the program that copies the databases restarted
  at the wrong moment, it could miss what was written just then. The server now looks before each start, and has it
  copy the whole database again where that happened. The first start with this copies every database anew, once, in case
  one had already fallen behind.
