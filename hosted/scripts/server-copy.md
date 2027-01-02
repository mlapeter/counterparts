# A copy of the whole volume, on the volume (2027-01-02)

For the worst case after a push: the new build damaged stored data and the undo branch alone doesn't mend it. Putting it
back puts **everybody** back to the moment of the copy.

    hosted/scripts/server-copy.sh copy      # right before the push, beside the running server
    hosted/scripts/server-copy.sh check     # before the push; must end in GOOD
    railway ssh --service counterparts "rm -f /data/whole-copy.tar /data/whole-copy.tar.part /data/whole-copy.db"   # removes it

**It has to be gone 24 hours after it BEGAN** (`copy` prints the hour). An erase can finish minutes after the copy, and
the address in it is promised gone from backups within 24 hours. The copy is made before the push, so that is less than
24 hours after the push. Nothing removes it by itself. A run cut off hard leaves its parts: the same line removes them.

Don't run `check` in the first minutes after a push: it reads the live databases, and the start wants each for a moment.

## What is in it

Every SQLite database (accounts, sign-ins, keys, every memory, the demo) and every other file: both kinds of key files
(`keys/volume.kek`, `litestream.key`), `config.json`, `spans/`, `sessions/`, residents' work, `overrides/`. **The file
opens everything: never download it.** Mode 0600, the server's own user.

Not in it: `store/cache` (made again at each memory's first opening), Litestream's own state and generated configuration,
`scratch/`, copies set aside earlier (`control.aside*`, `*.pre-restore-*`, `saved-*`), links (counted).

## The way back

Try the undo branch first; it needs none of this.

1. Push the undo branch, as usual.
2. Railway, Custom Start Command: `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts hold`, deploy. The log
   says `holding on port`. The app is down from here.
3. `hosted/scripts/server-copy.sh back`. It refuses beside a running server, holds every file against its checksum
   first, then swaps the folders by renaming. Cut off? Run it again: it goes on.
4. Clear the start command, deploy. `/readyz` all `ok`, sign in, one save.
5. **Litestream: nothing to do.** Its state isn't put back, so it starts afresh on each older database, takes a full
   copy and numbers on from what the bucket holds. `timeout waiting for db initialization` for an account that never connected is normal.
   After 10 minutes: `backup-gaps.sh`.
6. Within a day remove both: the copy (above), and what was live before,
   `/data/control.aside-before-the-way-back`, with `rm -r` by hand. Any start after a day removes that folder too.

Time: `back` 3 s and from hold to serving 16 s on a laptop (375 MB, 85 databases); with Railway's two deploys, count on
5 to 10 minutes (not timed there). Each memory's first opening afterwards takes longer: the word index is made again.

**What the way back undoes for people:** everything saved since the copy. Accounts made since have to sign up again, and
what the bucket holds of them stays there until removed by hand. A single memory deleted since comes back, and nobody
is told: look in the folder set aside for deletes since the copy and do them again. An account deleted since is
deleted again at the start, by its mark in the bucket (from the code; not in the trial).

## What it doesn't cover

- **The volume itself failing:** the copy is on it. That is what the bucket is for: up to the last seconds, with the
  recovery key (RUNBOOK, "The whole volume is gone").
- **An earlier moment from the bucket, after the push:** for a memory nobody writes to, only back to the deploy. For one in
  steady use 5 to 12 hours back (`backup.ts#SNAPSHOT_KEPT_HOURS`). So this copy is the only way to before the push.
- **One single moment for everything:** each database is whole in itself, but they are copied one after another, in under
  a minute or so. The accounts go first, then the keys.

## Tried, once, locally (2027-01-02)

c092c7db0 to e2bf74d75 and back and forward again, both images, real Litestream 0.5.17, a local S3, one invented person
using it, one who never connected, 80 quiet filler databases: copy 22 s with `/login` asked all the while (138 times, slowest 13 ms); killed
halfway and run again; stopped for too little room, nothing left behind; check 7 s; the quiet databases' files untouched;
the file untouched by the new build's start; after each start the bucket restored to exactly the live rows.
