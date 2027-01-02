# hosted/ — what the build learned

The OL2 lane's progress notes, folded in here when the stack was marked ready (2026-10-26). The design and its answered
questions are in `docs/hosted/DESIGN.md`, the guarantees in `CONTRACT.md`, and what is still owed in
`INTERFACE-GAPS.md`.

## Stack status (for a successor; `NOTES-OL2.md` was folded in here)

Status on 2026-10-26, late:

- **Propagation is done.** Every branch contains everything below it: master 21504d86 → `feat/hosted-server` (#639) →
  `feat/hosted-tenants` (#643) → `feat/hosted-accounts` (#644) → `feat/hosted-oauth` (#646) → `feat/hosted-keys` (#648).
  All five are marked ready, and the coordinator merges them in that order on green.
- **The review hardening list is done:**
  - the batch cap (#639);
  - 503 when a token can't be checked, origin-form targets only, door timeouts, and a real worker-child smoke test
    (#643);
  - the MAIL=log refusal with an https origin (#646);
  - the reviewers' LOW/INFO items listed in `INTERFACE-GAPS.md` (#648);
  - CONTRIBUTING's CI list (#643).
- **Folded in after that:**
  - dreaming `auto` for new stores (#644, merged up);
  - Mike's "account email purged from backups within 24 hours", with snapshots at 12 h / 12 h (6 h / 11 h since 2027-01-01), and email-under-DEK as a
    gate before any non-family user (#648).
- **Left:** if master moves again, merge it up the stack in order (hosted tests on every branch under bun and Node 24,
  plus the full root suite on #639). Nothing else is open in this pass.

## How it was built

- **One design checkpoint, then the steps as stacked PRs:**
  - #639: design + transport split;
  - #643: tenants;
  - #644: accounts;
  - #646: OAuth;
  - #648: keys, backups, export, delete.

  They merge in that order. Three high-effort security reviews approved the stack, with their fixes pushed onto the
  branches.
- **Spikes ran outside the repo** (DESIGN §11):
  - stock `bun:sqlite` and `node:sqlite` ignore `PRAGMA key`;
  - oidc-provider 9.13 ran a full DCR, PKCE, resource and refresh-rotation flow under bun and Node 24;
  - the MCP SDK v2 has no authorization server, and v1's has no server-side CIMD;
  - the native `better-sqlite3-multiple-ciphers` build was blocked, and Mike chose not to run it for now.
- **The tests are `node:test` files**, so the same files run under `bun test ./hosted/test` and under Node 24
  (`node --import ./src/adapters/node-hooks.mjs --test hosted/test/*.test.ts`). CI runs both.

## Learned

- **bun on Linux links SQLite statically.** `Database.setCustomSQLite` works on macOS only, so bun can never open a
  SQLCipher file on Railway.
- **oidc-provider prints "Unsupported runtime" on bun.** Its SSRF guard for the CIMD fetch doesn't arm there either (the
  #646 review). Production runs Node 24, and a Node-only test guards it.
- **`wake` spawns a `runner.ts` child per boundary** (`mcp/server.ts`). Multi-tenant needs the `Spawner` seam: a cap and
  per-store coalescing. On delete the store's worker must also be dropped (the #643 review), or an owed run reopens a
  removed store.
- **`spawn.ts#planSpawn` copies the parent's whole environment into the worker.** The hosted pool passes the child an
  allow-list, by name, not by prefix (the #643 review).
- **`Tenants.close()` must wait on an idle promise, never loop over a queue** (the #643 review). A call holds its ref
  while its body arrives and its answer flushes, and a loop of already-settled promises never yields the event loop:
  the whole process froze.
- **Under bun, `node:http` doesn't emit `close` when a client aborts mid-body.** That request keeps its ref, so under bun
  the handle is never evicted. Node 24 behaves; this only affects the bun test runtime.

### Accounts, OAuth, keys (steps 3–5)

- **Every login ask, refused or not, writes one row in one commit** (the #644 review). Otherwise the disk write alone (a
  WAL fsync on a network volume) tells an attacker whether an address has an account. The login email is also not
  awaited.
- **`safeNext` checks the path after dot-segments resolve** (the #644 review). `/oauth/..//evil` resolved to `//evil`.
- **Behind a proxy, the client IP is the last `X-Forwarded-For` hop** (the #644 review). The first hop is whatever the
  client wrote.
- **oidc-provider keeps its own 24 h login session**, and our `/logout` doesn't end it. Silent re-authorization must
  also check our own web session (`loadExistingGrant`, the #646 review).
- **Tokens were bound to that 24 h session until 2026-12-01** (found in the review of #898). The library's
  `expiresWithSession` defaults to "no `offline_access` granted" (`defaults.js`), which is every grant here, and
  `checkSessionBinding` (`token_helpers.js`) then refuses a code or token whose Session is gone or whose
  `grantIdFor(client)` now names another grant. So `/mcp` went 401 and refresh `invalid_grant` a day after
  connecting, unless that browser signed in again, and a second Claude Code sign-in in the same browser killed
  the first connection. Now `expiresWithSession: async () => false`; `oauth-session.test.ts` expires and deletes
  the Session row and signs in twice.
- **Existing tokens kept the binding**: the flag is stamped into each code and token's payload at mint and copied
  forward on rotation (`actions/grants/refresh_token.js`), and `checkSessionBinding` reads the token's own flag. So
  `OidcStore` sets it to `false` at open, for rows still `true` only (a second open changes nothing), and logs the
  count. Tested by stamping the flag back on, deleting the Session (401), reopening the store, and refreshing.
- **More oidc-provider details:**
  - It defaults ID tokens to RS256 and refuses DCR unless its keys match, so we configure ES256.
  - DCR issues a `registration_access_token`. That is a bearer, so it is hashed.
  - `memory` is both a plain scope and a resource scope, so the grant covers both.
  - Its endpoint URLs follow the `Host` header, so requests reach it with `Host` pinned to `PUBLIC_ORIGIN`.
  - Remote client metadata (`sector_identifier_uri`, `jwks_uri`, …) is refused. A CIMD document's `jwks_uri`/`jwks`
    are dropped instead (CG1, below).
- **node:sqlite's `secure_delete` defaults to 0** (bun's is FAST). Deleted rows stay in free cells, and so in every
  Litestream snapshot. `oauth.sqlite`, `accounts.sqlite` and `keys.sqlite` all set it on (the #648 review).
- **A half-finished delete must stay a delete** (the #648 review). The store turns `deleting` durably, start-up finishes
  pending deletes before `ensureAll`, and `Tenants.retire` refuses any later open.
- **Litestream v0.5 dropped its own encryption.** SSE-C is per replica, and `dir` mode shares one key. So each store
  gets its own `path:` entry, and each wrapped DEK is one write-once R2 object rather than a replicated keys database.

## OL2b: the ops pieces (feat/hosted-ops, 2026-10-26; `NOTES-OL2b.md` folded in here)

Built on master 6699b892 (the merged OL2 stack). What it covers: restore and the drill, `/readyz`, `/mcp` limits, the
DCR sweep, the Dockerfile, and `docs/hosted/RUNBOOK.md`. The guarantees are CONTRACT §29–§36; what is left is
INTERFACE-GAPS §4–§16.

### Found while building

- **`ensureStore` would have minted a new key over the bucket's key object.** That happens on any volume that lost
  `keys.sqlite`, and `keys.sqlite` is deliberately not replicated. The new key was then put over
  `keys/<id>.wrapped`, and the whole backup became unreadable. It runs at every start, for every live store. Now it
  adopts the bucket's key, and refuses a different DEK.
- **A restored store answers recall with nothing.** The word index and the vectors live in `cache/` (box 3), which is
  never backed up. The core doesn't rebuild a missing cache on open. So restore drops `cache/` and leaves
  `restored.marker`, and the next open runs `rebuildCache()` with the shared embedder.
- **A store whose dir is missing used to be treated as a new install** (`tenants.ts`'s `fresh`). It was given a new
  empty store, and the sidecar then replicated that store over the real backup. Now `stores.opened_at` marks a
  store that lived, and such a store waits for a restore (`503`).
- **An empty volume beside a full bucket** would have started with empty control databases and replicated them over
  the real ones. Start-up refuses that unless `RESTORE_ON_BOOT=1`.

### Learned

- **Litestream 0.5.17, read from its source** (the classifier refused running the binary on the Mac):
  - `restore` takes `-config` or a replica URL, never both, so an SSE-C restore needs the store in a configuration;
  - `sse-customer-key-path` takes the base64 of 32 bytes (what `keys.ts#litestreamKey` writes);
  - there's a shutdown sync on SIGTERM;
  - path-style is the default when an endpoint is set;
  - `addr:` serves metrics, the way to replication lag later.
- **A Litestream child killed before it has loaded has no SIGTERM handler**, so it makes no final sync. The drill
  waits for the first upload before it stops the server. In production a child lives for hours, so this doesn't
  bite.
- **`minio/minio` is gone from Docker Hub.** A real-S3 drill needs R2 itself (a second bucket), or another image.
- **The image builds and serves.** `docker build -f hosted/Dockerfile .` verified the Litestream sha256 and ran
  `litestream version` (0.5.17, arm64). A `BACKUPS=off` run answered `/readyz` 200, `/mcp` 401 with the resource
  metadata, made an invite, and was `healthy`. A run against an unreachable bucket refused to start, now naming
  `R2_ENDPOINT`.
- **Under bun, an aborted mid-body POST never ends its request** (INTERFACE-GAPS §21). The door now also settles on
  the socket's `close`, which frees both the store's ref and the in-flight slot.

### The review (high effort, after the first build)

It found two data-loss paths and several smaller holes, all fixed on the branch with a test each:

- **The guard checked `store/`, not the database file.** A restore that failed or found nothing left the dir
  behind, and the store was then made empty.
- **`prepareVolume` checked only `accounts.sqlite`.** An `invite` or a `BACKUPS=off` run on a lost volume made one,
  and the next `serve` replicated the empty control databases over the real ones. A control restore cut short
  likewise lost `oauth.sqlite`. Now the control key on this volume is what says "this volume is the bucket's", and
  each control database is restored alone.
- **The other fixes:**
  - `opened_at` is back-filled at every start;
  - one failing store no longer stops a RESTORE_ON_BOOT start;
  - `--force` moves the old file aside;
  - the cache is rebuilt before the server listens;
  - a store that lived and has no key anywhere is never given a new one;
  - the sweep keeps a client that any grant or token names;
  - an abort under bun gives its slot back.

### The independent review of #653 (high), and its fixes

Each fix has a test in `test/ops.test.ts` or `test/main.test.ts` that builds the awkward state through the same rig.

- **H1.** `restore control` (and `--all`) kept an `invite`-made `accounts.sqlite`, restored `oauth.sqlite` beside it,
  and adopted the control key. That made the fake database "the bucket's" for the next serve. The three-way rule
  (`app.ts#controlVolume`/`foreignControlRefusal`) now stands in front of every control restore.
- **M1.** A delete made while the sidecar was down came back with the restored accounts database (active, with its
  email). Deletes now write `deleted/<id>`, and every start finishes the delete of a live store that has one.
- **M2.** A delete made with `BACKUPS=off` on a volume that was backed up left the store's key object and replica in
  R2 forever. Such a start is refused now, and a start with backups removes what a `deleted` store left.
- **M3.** `/data` is made in the image and owned by `node`. A plain Docker volume there was root-owned (EACCES in the
  RUNBOOK drill); checked with a named volume.
- **M4.** The sidecar's configuration listed a lived store with no database. It now leaves it out, except during
  its own restore.
- **The LOW findings:**
  - L1: the marker comes before the move;
  - L2: no sidecar mid-boot;
  - L3: `self_page` `summary` counts as a write;
  - L5: tags, not ids, in the restore CLI's output;
  - L6: `invite` needs the backups named;
  - L7: RUNBOOK fixes (the start-command override, the drain time, the healthcheck timeout, the unverified one-off
    command, `--all --force`);
  - L8: `start-over`.
- **L4 (no global or cost-weighted budget) is flagged, not built** (INTERFACE-GAPS §14).

### The re-review of #653 (at a84f6893)

All five original findings were confirmed fixed. Its own findings were fixed, each with a test in the "#653
re-review" block:

- **N1.** A store started over on a running server wasn't in `litestream.yml` until some other reload. Its first
  open now runs `ensureStore` (key, key file, configuration, reload) when `Backups.inConfig` says it's missing.
- **N2.** One stuck deleted store in the leftovers loop crash-looped every start. The loop now catches per store and
  audits.
- **N3.** `start-over` refuses a tombstoned store.
- **N4.** The leftovers check skips deletes the audit says already cleaned the bucket.
- **N5.** Copies set aside are deleted after a day: by the stamp in the name for `pre-restore`, by ctime for
  `control.aside-*`. The RUNBOOK's override moved `control/` aside only once, so a crash-restart doesn't move the
  restored one too. (Its guard was `control.aside-1` itself, which this sweep deletes: R3 below.)

### R3: the final check's two LOWs (10-27)

- **The control override is one-shot for real.** It was a Railway start command (`sh -c 'test -e
  /data/control.aside-1 || mv …'`) whose guard was the aside copy itself, and the day-old sweep (N5) deletes that
  copy: an override left set re-armed a day later and moved the restored `control/` aside at the next restart. It
  is now `CONTROL_ASIDE=<label>` in `serve` (`main.ts#controlAside`), with the guard in `overrides/`, a dir the sweep
  never lists. The guard is an exclusive create before the move, so a crash between the two leaves `control/` in
  place (the start refuses as before) and never moves it twice. A new label re-arms it. Moved into `serve` so it is
  testable through the entry point; a shell line in the RUNBOOK wasn't. Refused with `BACKUPS=off`: the aside copy
  would be the only one, and it is swept a day later.
- **The #655 review (BLOCKING): the move checks the volume first.** As first built, `CONTROL_ASIDE` moved `control/`
  on any volume. On one with good control databases, no `keys/`, and a bucket with no control key, the only copy of
  every account went aside, `prepareVolume` let the start go on with empty control databases, they replicated, and
  the sweep deleted the aside a day later. `controlAsideAtStart` now reads `controlVolume` and moves only when
  `foreignControlRefusal` refuses; otherwise nothing moves and no guard is written. An unreachable bucket stops the
  start before anything moves. The guard reads `claimed <time>` before the move and `moved <time>` after, so a crash
  in between says so. The refusal names `CONTROL_ASIDE=<new label>` and `RESTORE_ON_BOOT=1`, not a manual `mv`.
- **`backup.ensure.failed` has a stderr line**, not only the audit: `[hosted] backup.ensure.failed storeTag=<tag>: this
  store is NOT backed up yet …` (`storeTag=`, not `store=`, which is server.ts's per-process HMAC tag elsewhere), through the app's `onEvent` and `main.ts#eventLine`. The tag is `storeTag` (SHA-256,
  the restore CLI's tag, now in `tenants.ts`), not the server's per-process HMAC, so an operator can match it to
  `restore`/`start-over` output. Never the id, an address or the error's text (a sidecar error can carry a path).
- **Found, then built as R5 (below):** when `ensureStore` failed before any key existed (the bucket unreachable at the
  first open of a started-over store), the store was still marked opened, and it served, unbacked, for good.

### R5: a store that served with no key anywhere gets one at start-up (10-27)

The rule was "no key is ever minted for a store that lived". It exists because a lived store with no key here and none
in the bucket MIGHT have lost its key: a new key would hide that, and its replica, if any, would be buried for good. But
a started-over store whose first open's `ensureStore` threw (the R3 finding) is in that state with nothing anywhere to
bury, and nothing healed it: later starts counted it `keyless`, `start-over` refused ("its database is here"), no
command minted, and the RUNBOOK's "tell the coordinator" led nowhere.

- **Now `ensureAll`, at start-up only, mints when every condition holds** (`backup.ts#mintRefusal`, the #655 review's
  list plus one):
  - (a) no key in `keys.sqlite`, and (b) the bucket's GET of its key object said "no such key" (both are what
    `StoreKeyMissing` means; a GET that throws stops the start, as before);
  - (e) its database file is here;
  - (c) the LIST of its replica prefix answered, and empty;
  - (d) no tombstone;
  - (f) the bucket held the control key BEFORE this start. It is read before `ensureStore(control)`, which puts the
    local control key into a bucket that has none. Past that call, the bucket's key was adopted or proven the same
    DEK, or the start already threw. **(f) alone does not prove the bucket is this volume's** (the #658 review): a
    wrong bucket passes it at its second start. It only keeps the FIRST start against a new bucket from minting;
  - (f2, added here) this volume's control key is strictly older than the store's first open
    (`keys.store_keys.created_at` < `stores.opened_at`; equal refuses, the #658 review). Without it, a volume that lost `keys.sqlite` and was pointed at an empty bucket passes (f) on
    its SECOND start (the first put the control key there), and every lived store would be minted at once, while the
    real keys sit in the right bucket. Every key a store can have is made or adopted in `keys.sqlite`, so a
    `keys.sqlite` older than the store's opening that has no key of it means it never had one on this volume.
  - **What makes the mint safe** is (c), (f2), and `config()` listing only stores with a key: a store this
    `keys.sqlite` never held a key for was never replicated by this volume to any bucket, and the bucket we can see
    holds nothing of it.
- **Only at start-up**: no sidecar runs yet (`hold`), so no replica can appear between the checks and the mint. Sign-up,
  a first open and a restore still throw `StoreKeyMissing` and never mint.
- **The key file is rewritten at the mint**, whatever is there. `ensureStore` writes it only when missing, so a key file
  left from a key that is gone (no normal path leaves one with (f2) holding; a tenant dir copied by hand could) would
  have put the new replica under an SSE-C key nobody holds. The heal test leaves one there on purpose.
- **A 404 NoSuchBucket now throws** in `r2ObjectStore.get` and `.delete`, so a wrong `R2_BUCKET` is never read as "no
  such object" or "already deleted". Before, a typo'd bucket read as empty until the first PUT failed.
- **The control key's mismatch says so** (the #658 review). A volume that lost `keys.sqlite` and started against a
  wrong, empty bucket made itself a new control key (#653's behaviour). Back on the right bucket, the start
  used to refuse with "a different key for that store is already here"; it now names the control key and the way
  back (remove `keys/`, one deploy with `CONTROL_ASIDE` and `RESTORE_ON_BOOT`), and a test runs that way back
  through serve. Since R7 (below) that wrong-bucket start is refused, so this path is reached only when
  `NEW_BUCKET` was set on a wrong bucket.
- **The lines are fixed words by tag** (`main.ts#eventLine`): `backup.key.minted storeTag=…`, or `backup.keyless
  storeTag=… reason=…` with one of six reasons (`backup.ts#KEYLESS_REASONS`), above the count lines. Each is audited
  (`backup.key.minted`, or `backup.keyless` with the reason in the detail). The mint is audited and logged once the key
  exists, BEFORE its key object's upload, so the line says "backed up once this start is serving", not "from this
  start": if that PUT fails, the start stops (`did not start: object store PUT answered …`), and the next start,
  finding the key here, puts it without a second `minted` line.
- **Tests run through `main.ts serve` as a process** on bun and Node 24, against the S3 stand-in over https: a
  self-signed certificate from `openssl` at test time, trusted by `NODE_EXTRA_CA_CERTS`; the Litestream stand-in gets
  it from its wrapper script, since the sidecar's environment is PATH and the R2 credentials only. The stand-in moved
  to `test/helpers.ts`, with a fault hook and `spawnServe`. The heal test reaches the keyless state for real (start-over
  on a running server, then a first open whose key GET fails) before the spawned serve heals it.
- **Chosen: the automatic mint, not an operator command** (`start-over --rekey`, the brief's alternative). The gap is
  that nobody acts. On Railway a command means `railway ssh` into a running container, and the conditions are the
  same either way. Not built: the command, and a retry on the running server's 10-minute timer (a store heals at the
  next start, which the RUNBOOK says to force with a restart).
- **Left keyless on purpose:** `keys-newer` with nothing in any bucket (a gap store whose volume then lost and rebuilt
  `keys.sqlite`) can't be told from the mass-mint case above, and nothing heals it. Rare: two failures in a row.

## R6: delete locked at once, erased after 24 hours (10-27)

Mike's change of 10-26's "at once, everywhere" (DESIGN Q4, §5.4): delete is a soft delete with 24 hours to keep the
account, and "delete everything now" beside it. Built on master 087c3b85; the guarantees are CONTRACT §27.

- **The state is the accounts row, not the process.** `pending-delete` on the person and the store, and
  `people.delete_after`, are in the replicated control database. The lock on the store is `Tenants.locked`, asked on
  every acquire, so it holds across a restart and lifts with a keep, with no in-memory set to rebuild. `retire` stays
  for the erase, which is final.
- **A pending store is still a live store** (`liveStoreIds`). Leaving it out would have dropped it from a rewrap's
  key-object re-upload (`syncKeyObjects`): the old KEK version dropped afterwards, a keep, and its backup could no
  longer be opened. It would also have dropped it from a restore and from start-up's key adoption on a new volume. So
  it stays in, and `Backups.ensureAll` alone learns `locked`: never a NEW key for it.
- **Keep and the deadline are one condition from two sides.** `keep` needs `delete_after > now`; the timer's
  `markDeleting(…, { due: true })` needs `delete_after <= now` and `state = 'pending-delete'`. Each is one statement,
  so the timer can never erase an account a keep just brought back, and a keep never lands after the erase began.
- **Sign-in had to learn a second state.** `requestLink`, `useLink` and the session lookup gated on `isLive`, so a
  pending person got no email at all. They now use `canSignIn` (active or pending); `sessionPerson` stays active-only,
  and `sessionPendingDelete` is the one other way a session counts, used by the pending page, keep, delete now and
  sign out. `isLive` stays active-only for `authenticate` and the OAuth library's `findAccount`.
- **The OAuth library's login session outlived the grants, and crashed the next authorize.** A library `Session` row
  naming an account `findAccount` no longer finds made its consent check throw (`oidc.grant` undefined): a 500 on
  `/oauth/authorize` in that browser. `revokeAccount` now deletes the person's library sessions too, so that browser is
  asked to sign in and lands on the pending page. The same 500 would have hit a suspended person's browser before
  (suspension revokes nothing, INTERFACE-GAPS §18); it isn't fixed for suspension here. The delete is a scan of the
  `Session` rows with `json_extract` (no index on a session's account): fine for a beta of twenty.
- **The tests drive the real timer.** `AppOptions.finishEveryMs` (ten minutes by default) runs it every few
  milliseconds, and `AppOptions.now` now reaches `Accounts` and the pages too, so an injected clock stands in for the
  24 hours (`test/delete.test.ts`).

### The #659 review (high), and its fixes

Each fix has a test in `test/delete.test.ts` ("the #659 review") or `test/ops.test.ts`.

- **BLOCKING: the pending state committed, then the revoke failed, and a keep brought the old connection back.** The
  reviewer made `revokeAccount` throw once: the delete page answered 500 although the delete had taken effect, and
  after Keep the OLD access token answered 200. Now the revoke and close after the commit are audited, not thrown
  (the done page renders); every finish tick revokes again for every pending person (which also heals a crash
  between the two writes); and a keep revokes first, refusing (503) if it can't.
- **Medium: a call authenticated before the delete, its body sent slowly, ran after the lock** and returned memory
  text with 200 on Node 24 (bun hides it, as it hides other mid-body behaviour, §21). The door now asks a `gate` once
  the body has arrived (`remote/http.ts`, `McpPostOptions.gate`) and answers 401; the store's queue checks the lock
  again at each call's turn. With only the queue check the same probe answers 200 with "internal error" and no
  memory; with neither it returned the memory. The delete page no longer waits for that body (the close isn't awaited).
- **The restore CLI opened a pending store** (its cache rebuild consumed the marker). It now restores it and leaves
  it closed, like start-up.
- **INTERFACE-GAPS §36 (was §34) was wrong:** `oauth.sqlite` restores with `accounts.sqlite`, so an early restore brings the
  account back connected, not only active. Corrected, with the `pending/<storeId>` marker as an option.
- **Wording:** "after <time>", not "at" (the timer's tick); "isn't read by us or any AI, shown or used" (the sidecar
  still reads the file to back it up).

### The #659 re-check

- **HIGH: a held call ran on its old token after a Keep.** A request authenticated before the delete, its body sent
  slowly, then delete, a fresh email sign-in and Keep, all before the body ended: the call ran and returned memory
  (200, Node 24; bun answered 401 and hid it). The gate and the queue's check both asked `isLocked`, a property of
  the store, and Keep clears it; what changed was the grant. The same hole was there before R6 for `/account/disconnect`.
  Now the door re-runs `authenticate` on the same token inside the store's queue, just before each call, and refuses
  unless it is still the same person and store. That also covers a whole body queued behind another call while a
  delete and a Keep land (a test the review didn't write: it tells a token check from a lock check). `touchGrant`
  writes at most once in ten minutes, so the extra check is two reads per call.
- **LOW: a queued call refused by the lock answered 200 with JSON-RPC "internal error".** `one()` in
  `remote/http.ts` caught `StoreLocked`. `McpPostOptions.refusal` now lets the door turn a call's error into an HTTP
  answer for the whole request (`401` for a locked store or a revoked token, `503` when the re-check throws). In a
  batch, answers already made were dropped with it (changed by R7's rider, below).
- All four cases (slow body + Keep, slow body + disconnect, queued + lock, queued + delete and Keep) fail on Node 24
  without the change and pass with it, on both runtimes.
- **start-over refuses a store set to be deleted** (operator only; it read `liveStoreIds`, which includes pending).

## R7: a lived volume beside a bucket with no control key (10-27)

From the #658 review (its T2/T3). `prepareVolume` let any volume start beside a bucket with no control key, and the
start then made the volume a control key in that bucket and replicated the control databases there. On a volume that
had lived, that is a wrong `R2_BUCKET` (or a lost `keys.sqlite` beside one): the control writes made in that window
went to the wrong bucket, and fixing `R2_BUCKET` then refused "a different key" with a manual way back (`rm -rf
/data/keys`, `CONTROL_ASIDE`, `RESTORE_ON_BOOT`) that lost those writes. #658's (f)/(f2) kept it from minting STORE
keys there, but the control key itself was made. The guarantee is CONTRACT §31.

- **Refused now, unless `NEW_BUCKET` names the bucket.** Lived = a person or a store (the #661 review's HIGH 2,
  below; the brief's `localKey || present.length > 0` gave false refusals). A volume with nothing to lose starts with
  no variable.
- **The refusal names its case from what the volume holds** (`main.ts#emptyBucket`): a turn-on cut short; the control
  key here (T2: the bucket is most likely wrong); a key file without it (T3: `keys.sqlite` lost, and the bucket most
  likely wrong); none (a `BACKUPS=off` volume). A key file (`control/litestream.key` or a store's) tells T3 from off
  because a `BACKUPS=off` run never writes one (the M2 refusal leans on the same files).
- **T3 fixed now needs no `rm -rf /data/keys`.** No control key is made at the refused start, so the right bucket
  refuses for the control key as #653 designed, and `CONTROL_ASIDE` + `RESTORE_ON_BOOT` bring the control databases
  back. A test runs it through serve.
- **Chosen: `NEW_BUCKET=<R2_ENDPOINT's host>/<R2_BUCKET>`, not `=1`.** Bound to both, so one left set never vouches for
  a different bucket or account (the dangerous later mistake is exactly a changed `R2_BUCKET`), and the refusal prints
  the line to paste. No guard file like `CONTROL_ASIDE`'s: once used, the bucket has the control key and the variable
  changes nothing (each start says so until it is unset).
- **Found: `BACKUPS=off` → on left every store unbacked for good, before R7 too.** The stores lived (`opened_at`) with
  no key anywhere, so R5's mint refused them: `bucket-unproven` at the first start, then `keys-newer` at every start
  after (the control key is newer than every store by construction). Now the turn-on is a fact in `keys.sqlite`
  (below), and every store opened before it has (f) and (f2) waived; (c), (d) and (e) still check the bucket. Such a
  store never had a key to lose, and both checks exist to doubt exactly what the operator said.

### The #661 review (high), and its fixes

Each has a test in `test/ops.test.ts`'s R7 block, through a spawned serve with `s3.fault`.

- **HIGH 1: the waiver lasted one start, and "never backed up" was read from files a start makes before anything
  reaches the bucket.** An off → on start cut short by the control key's PUT (P1) was then refused as "has been backed
  up … most likely wrong", and with `NEW_BUCKET` again its store went `bucket-unproven`, then `keys-newer` for good;
  likewise a replica LIST that failed at that start (P1b), and a store whose delete was pending then and kept later
  (P5). Now `app.start` records `backups-turned-on` in `keys.sqlite` before anything else, the waiver is read from it
  at every start for the stores opened before it, and `ensureAll` records `control-key-in-bucket`; a turn-on fact
  without that one is "a turn-on cut short", which `NEW_BUCKET` finishes. In `keys.sqlite`, so a volume that lost it
  loses the waiver too (T3 stays safe). Sabotage-checked: without the waiver the four off → on tests fail.
- **HIGH 2: a first deploy could be refused with false text.** A first start whose second GET failed (P6) or whose
  token was read-only (P2) left `keys.sqlite` (and a control key) and control databases, and the next start was
  refused as T3 or T2. Now a volume with no person and no store starts as a new server whatever it holds; that also
  ends the invite-before-the-first-start refusal. `keys.sqlite` existing no longer counts as a backup trace in R7.
- **LOW 3:** `NEW_BUCKET` binds `R2_ENDPOINT`'s host too (a move between Cloudflare accounts keeps the bucket's name).
- **LOW 4:** T3 never takes `NEW_BUCKET`, and its refusal doesn't print one.
- **LOW 5:** a store's `litestream.key` counts as a backup trace (T3, and M2's `BACKUPS=off` refusal), and M2 now
  also stands in front of `invite`, `rewrap` and `start-over`.
- **LOW 6:** `restore` stands behind the R7 check (`emptyBucketGate`): `restore --all --force` beside a wrong, empty
  bucket put the control key there.
- **LOW 7 (the rider):** `REFUSED_ERROR` is -32050; -32001 is the TS SDK's `RequestTimeout`.

### The #661 re-check (approved), and three small items

- **P7:** a store with no `opened_at` at the turn-on (an image upgrade and `NEW_BUCKET` in one deploy) was marked by
  the start's heal AFTER `backups-turned-on`, so it was never "opened before" and stayed `keys-newer`. The heal now
  runs first, and the waiver compares `<=` (the two writes can share a millisecond; nothing opens a store before the
  server listens).
- **A3:** an `accounts.sqlite` that isn't a database got the BACKUPS=off text, and `NEW_BUCKET` there would only have
  crashed in `Accounts`. It has its own refusal now, without `NEW_BUCKET`.
- **The hosted-bun flake** ("restore by hand", `ops.test.ts`): it waited for any object under the store's prefix, which
  `wake` had already put. It now waits for the remembered words in the replica's bytes (`replicatedText`).

### An empty accounts database (2026-12-22)

The rules above ask whether the control FILES are here (`existsSync`, since #653), not what is in them: they were
written for a lost volume and a wrong bucket. An `accounts.sqlite` emptied to 0 bytes therefore passed as whole, the
start made its tables again, and the sidecar could stream it as the newest copy. The check is on the rows, last in
`prepareVolume` (CONTRACT §31).

- **HIGH 2 above still holds:** a volume with nobody on it starts, whatever a first start left, unless there is a store
  on it or a store's key in the bucket.
- **Changed from A3 above:** beside a bucket with no control key, an `accounts.sqlite` of 0 bytes or without its tables
  used to get the "isn't a database this server can read" refusal. It now reads as nobody: the start goes on when
  nothing says there were accounts, and is refused when a store is here, its key is in the bucket, or a non-empty
  `-wal` is beside the empty file (opening the file would delete it). A damaged file is
  still "can't read".
- **Not caught:** an account that never opened its memory leaves neither, so a server with only such accounts reads as
  new. Nor is an emptied `oauth.sqlite` (people sign in again), or a file emptied while the server runs, until the next
  start.

### R7's rider: a refusal inside a batch keeps the answers made (the #659 re-check, LOW)

- **A batch's refusal replaced the whole answer, including messages that had run.** `[remember, recall]` with a
  disconnect landing between them answered `401`, but the remember was written: a client sending the batch again
  writes twice (worse with `503` and `Retry-After`, which says "send again").
- **Now** (`remote/http.ts#handleMcpPost`): until a message of the request has reached the server, a refusal still
  answers the whole request (`401`/`503`, with its headers). Once one has, the answers made are kept, HTTP is `200`,
  and the refused message and each one refused after it carries `REFUSED_ERROR` (-32050, "refused (HTTP 401): this
  message did not run", `data: { status, retryAfter? }`). A message that threw anything else counts as run (it may
  have written). Single messages, all claude.ai sends (MCP 2025-06-18 has no batches), are unchanged.
- **The test builds the window for real** (`test/delete.test.ts`, the rider block): the store's queue is held, the
  batch queued, a second hold queued behind its first message, the disconnect made once the remember ran, then the
  recall re-checks its token. It fails on Node 24 without the change.


## R9: a confirmation email at a delete (10-27)

Mike's "yes send email" (INTERFACE-GAPS §34, now closed). The guarantees are CONTRACT §27's last bullet.

- **The send lives in the page handler, not in `app.ts`.** `deleteAccount` is also the timer's erase
  (`finishPendingDeletes`), and the brief wants no email there; the handler is the one place a person's own delete
  happens, and it already holds the person (address and zone) from before the delete. A second delete never reaches the
  send (the pending page's redirect), and `scheduleDelete` returning `null` (two tabs) sends nothing either.
- **The address is read before the delete.** `markDeleted` purges the identity, so a send after it reads nothing. The
  test checks the address is gone from the accounts row and the email went to it anyway.
- **A pending person's `storeId` is null** (`Person.storeId` is the ACTIVE store). The failure's log tag takes
  `storesToDelete(personId)[0]` instead, read before the delete, so a delete-now from the pending page still logs a tag.
- **Not awaited, like the sign-in link.** Resend's 10 s timeout would otherwise hold the done page. A mailer that
  throws synchronously is caught too (the test's mailer does). So the done pages say "an email with this is on its way
  to you", the same promise `SENT_WORDS` makes, true or not of the send; that is the only page change.
- **Delete everything now cut short (the `202` page)** sends the `202` page's words ("being deleted … keep retrying"),
  not "erased". The timer finishes it later and sends nothing more, so this is the only email that delete gets.
- **The 24-hour email adds one line the pages don't have:** "If it wasn't you, sign in and keep your account before
  then." It is the case the email exists for.
- `main.ts`'s `MAIL=log` line names the email by its subject (it said "a sign-in email" for every one).

### The #662 review (high), and its fixes

- **The tests only failed the mailer at once; `resendMailer` only fails later** (a non-ok answer, or its 10 s
  timeout). A test now drives the real `resendMailer` with a `fetchFn` that answers `502` after 250 ms, behind a
  delete-now: the page and the purge are done before it fails, and the audit row and the event still appear, with
  neither the address nor the error text.
- **A delete-now that failed before the erase began got the "being deleted" email and the `202` page** (any failure
  of `deleteAccount` read as "cut short", including a database error at `markDeleting`, when nothing had changed).
  After a failure the handler now reads the person's state: `suspended` or `deleted` is the `202` and its email;
  anything else (or a read that throws) sends nothing and answers `503` "Nothing changed. Try again", still signed in.
- The audit write in both mail-failure handlers (sign-in and delete) is wrapped, so a late failure on a closed or busy
  database is never an unhandled rejection.
- The 24 h email gained the pending page's "Until then your memory isn't read, shown or used", after the deadline
  sentence so "then" has its antecedent. DESIGN §5.2 says the mail provider sees the address and keeps its own logs.

## H1: after the first deploy (10-29)

### The forms' CSRF key survives a restart

- **Every deploy expired every open form.** `Csrf` took `randomBytes(32)` per process, so a sign-in page (or an Allow
  page, which checks through the same `pages.csrf`) opened before a deploy answered "This form expired" after it.
- **The key is now HKDF-SHA256 of COOKIE_KEYS' first key** (`keys.ts#csrfKey`, info `"counterparts csrf v1"`, no
  salt; in `keys.ts` because the KEK-seam test keeps every KDF there), made in `app.ts` and handed to the pages. The binding to the browser cookie is unchanged. No `/data` file.
- **COOKIE_KEYS unset (or no key 32+ characters long):** the old random key, and one boot line saying open forms expire
  on every restart (`main.ts serve`).
- **Rotation:** putting a new key first changes the CSRF key, so a form opened before that deploy expires once. That is
  acceptable: it is one "Start again" per open form, on a deploy that rotates keys on purpose. The OAuth library's own
  cookies keep verifying under the older keys behind it; the forms don't try to.
- The test restarts the real app on the same data root and port (`accounts.test.ts`, H1): same keys post, other keys
  or a rotated ring answer 403, no keys answer 403 as before.

## 2026-10-30 — no route to the wake's shape yet (WK2)

- `self.WAKE_SHAPE` is off, and the one way to turn it on for a store is the console (`counterparts wake-shape on`, a meta row). A
  tenant has no console and this app has no setting for it, so a tenant stays on the old road. ROADMAP, 10-30: fine for now. The
  composer does serve a hosted wake when the row is set (`chatLanesFirst` knows its framing line); what's missing is the route.

## 2026-11-02 — the real-binary drill (`hosted/drill/`)

- **It passed on the first full run** (one resume after a script bug at step 4, not the server's). The results are in
  the RUNBOOK ("The drill") and INTERFACE-GAPS §5.
- **Typing the real KEK proved less than it seemed.** Two offline copies typed into a drill prove that they agree
  with each other, not that they are Railway's. Fingerprints prove that, and a throwaway KEK proves the restore, so
  the real KEK no longer goes to the Mac (DESIGN §5.4, gate 4).
- **Litestream 0.5.17 logs to stdout** unless `logging.stderr`, and the sidecar drops the child's stdout, so
  production never saw a sync error. The drill had to read `litestream ltx` by hand (the follow-up sets
  `logging.stderr`).
- **A wrong-KEK restore leaves an empty `keys/keys.sqlite`** (the `KeyStore` opens before the adopt fails). A retry
  with the right ring reads it as no control key and restores as on an empty volume. `ops.test.ts`'s drill pins it.
- **The image copies the build context's modes as they are** and runs as `node`, so a worktree checked out under
  `umask 077` builds an image that can't read its own `src/`. The script makes its worktree under `umask 022`.

## 2026-11-03 — a new person's store begins with the starter memories (S1)

`startNewStore` plants the set in hosted's words (`plantTold(store, "hosted")`, `src/core/told.ts`), beside
`beginNewInstall`, only on the open that created the store. Claude Code connected here reads the same store, so it
gets the same words. Two hosted lines wait on decisions and are constants at the top of `told.ts`: the night line
(the first claude.ai chat of the day runs the night, Mike 11-03; shipped by HN1, below) and single-memory delete. Pinned through the real
signup in `hosted/test/oauth.test.ts`.

## 2026-11-04 — the first claude.ai chat of the day runs the night (HN1)

claude.ai has no background, so the night runs in a chat: the wake of the day's first conversation that owes a night
claims the day and tells the model to run the night, then answer with one line in the same reply (`ask`:
ask first; night first is Mike's 11-04 call, lightly held: answer-first left the answer in the model's thinking on the
M1 rig). The claim is the existing `dream_asks` latch, not a new one, so a routine's launch, another chat's claim,
or a night already run or under way leave every other chat untold. No night run is spawned here; the chat's tool
calls are the night. A claim the model never acts on is taken up by a later chat after 30 quiet minutes, at most twice
a day (core's relaunch). Through the socket: `hosted/test/first-chat-night.test.ts`. M1 measured a full night at 8–9
calls and ~30 s (`~/counterparts-notes/2026-11-03-checks/M1-hosted-night-cost.md`).

## 2026-11-06 — the pages wear the site's look (gate S)

Every page shares `web.ts#PAGE_STYLE`, still the one nonce'd `<style>` under the same CSP. Light is the site's light
face (the guides' and /check-your-email's cream and teal trace), dark under `prefers-color-scheme` is the home's
navy-black and cyan; the site itself picks a face per route, so which one is the default is a call, lightly held.
System fonts stand in for the site's web fonts. The CSP's `default-src 'none'` allows no image at all, `data:`
included, so the wordmark is text. Button weight comes from markup the bodies already had (Allow, the sign-in and
keep buttons primary; the delete form's red), so no page body changed. `bun hosted/test/preview-pages.ts <dir>`
renders every variant through the real app to static files; `hosted/test/web.test.ts` pins the nonce and that the
frame loads nothing.

**2026-11-10 (LP1).** The sign-in pages (/login, check your email, the link's pages) take counterparts.ai/claude-ai/'s
warm look through `page({ warm: true })`, which appends `WARM_STYLE` in the same `<style>`. The rest keep the look
above. With no image allowed, the sidebar's fox is pixels in the page's nonce'd script drawn on one canvas (`fox.ts`),
so the CSP didn't change. `hosted/test/sign-in-look.test.ts` pins both.

## 2026-11-06 — write-only backups (WB1)

The bucket's key objects are sealed to an offline X25519 key, so the server can write them and never read them; the
KEK moved onto the volume. The design question that took the time: the old code proved "the bucket's key is this
volume's" by opening the bucket's object (and by comparing it, byte for byte, with the local wrapped value). A seal has
a fresh ephemeral key every time, and the server can't open it, so each sealed value now carries a key id (an HKDF
output of the DEK under its own label): equality without the key. That made the private key needed in exactly one
place, a volume (or `keys.sqlite`) lost, and everything else stayed as it was: `ensureStore` refuses (`KeySealed`)
where it used to adopt, and `recover-keys` is the only reader. The H1 rule (never adopt the control key beside control
databases that may not be the bucket's) moved into `recover-keys`, with `--control-aside` reusing the one-shot guard.
Railway has no way to give a crash-looping service stdin, hence `hold`: a start command that answers `/readyz` and
nothing else, so `railway ssh` reaches the volume. A piped stdin read with `for await` under bun let the process exit
0 with nothing done when the input ended before the read began; `readFileSync(0)` doesn't. MinIO's images are gone from
Docker Hub (2025); SeaweedFS 4.50 enforces SSE-C over TLS and takes region `auto`, so the drill runs locally
(`--local`). The migration changes no DEK: re-keying every store is a separate, bigger job (INTERFACE-GAPS §1).

## 2026-11-06 — WB1's review fixes (#768)

Three findings, one theme: the migration has to remove what an old environment can open, and a bucket anyone with the
token can write is not a source of truth. **Control is re-keyed** (HIGH 1): `rewrap` only re-wraps the same bytes, so
an old `HOSTED_KEKS` would have kept control's SSE-C key, every email and OAuth row past and future. A re-key needs
the new snapshot proven before the old replicas go, so the new replicas live at a new base (`control/<key id>/`,
recorded in keys.sqlite's `replica_bases`, found again by `recover-keys` from the replica itself), written by a
Litestream of the re-key's own with the server stopped, proven by a restore whose rows equal the live file's (a row
digest, not bytes: a restored file's pages needn't match). The switch is ordered for a crash: the bucket's sealed key
first, then keys.sqlite in one write keeping `created_at` (R5's (f2) reads it), then the old replicas; a pending
`control.next` row makes every start refuse until a run again finishes. **A sealed key is adopted only against its
store's own replica** (M2): a ranged GET with the derived SSE-C key; a store with no replica is left, and gets a new
key at its first open (nothing is under the old one). **`migrate-keys` needs a recorded proof** (M3) that the
recovery private key opens this bucket's keys, from `recover-keys --dry-run`, which now opens every sealed key, the
volume's own too.

The delta review (79cf4dae) found the re-key's one unordered step: the key FILE. keys.sqlite switched before the file
did, and nothing re-checked a file that existed, so a crash between them left Litestream shipping new control data
under the old (env-openable) key. Now the old file goes before the switch, and every start rewrites any key file that
isn't its key's (`syncKeyFiles`, before the sidecar starts), whatever window left it. The routine migration no
longer asks for the private key on the server: `--recovery-fingerprint` names the key Mike checked on his Mac, and
the server checks it is the key every object is sealed to. `serve` leaves `serving.heartbeat` while it runs, so
`migrate-keys` and `recover-keys` refuse beside it.

## 2026-11-09 — the day of the last wake (LW1)

`people.last_wake_on`, the UTC day of the last `wake`, for telling quiet accounts from live ones. Two things the
build learned. **An UPDATE that writes the same value commits nothing SQLite can see**: another connection's
`PRAGMA data_version` doesn't move, so a test that read only that would pass a write on every wake. The test counts
UPDATEs with a trigger on its own temp control database instead (and still checks `data_version`). **The wake is
read from the call record, not from `initialize`**: claude.ai reuses one connection across chats, and every chat's
first call is `wake` (the instruction block's rule 1), so the record's `tool === "wake"` is the one signal that
means a person came back. The door's `onCall` runs before the answer is written, so the day is in place when the
client reads the wake.

### The morning share, as a product wants it (2026-11-13, an experiment)

- `AppOptions.shares` / `sharesPerWeek` → `TenantsOptions` → each store's synthesized `config.json` (where the
  worker's night reads it: the night's reflection finishes on `mcp/bin/serve.ts`, which reads that file) and the
  tenant's own server (`openServer`). Absent: on, no cap, as claude.ai's stores have it. The rule itself lives in
  `core/dream/reflect.ts#shareHeld`; its NOTES entry says what is held and what is counted. Lightly held.

### A host's evening, its wakes, and the worker's clock (2026-11-16)

- `sessionTtlMs` is read by the store's `McpServer` and nowhere else. Two places still use the 4-hour default:
  `lifecycle.ts`'s "Today, elsewhere" live flag (cosmetic) and Claude Code's share carry (`hooks.ts`, not a hosted
  path). With a long TTL, a call that names no session binds to the most recent live one, which may be yesterday's;
  the journal always names one.
- With a reported budget the wake goes through the wake's shape (WK2) when that is on, `assembleWake` when not; the
  test counts either event. Without one, `wake` serves the published bundle, so before this a hosted store's wakes
  were one boundary behind (journal findings 13). Setting the budget also sizes the worker's bundle (an explicit key
  bypasses `withBudgetDefault`'s 9,000). A bad number is refused at `createApp`, since the config reader would call
  the file unreadable.
- The worker child is its own process, so `storeClock` crosses the spawn as an offset from the system clock, set by
  `Tenants#workerSpawner` and allow-listed in `workerEnv`. The runner opens its counterpart on it, so what reads
  the counterpart's or the store's clock moves: today's date, the lived day, the page's dateline, the hold sweep,
  the retention pass's date. That changes a simulated month's nights; production sets no store clock. The process
  log's timestamps, step timings and the session registry's own stamps stay on the system clock. `planSpawn` drops
  an inherited offset, so a shell variable never shifts a local worker.

## 2026-11-14 — the sample's "Science fair judges" is `planned`, not `asked` (#829)

`asked` means a question or request of the counterpart's still waiting on the owner, and the wake raises it
("Waiting on …"); the science-fair line waits on nobody. The lake-cabin question stays `asked`.

`wakeBudgetBytes`, on a store with the wake shape off (pre-WK2 hosted stores, or `wake-shape off`):
the fallback `self.assemble` returns null while the published bundle's ceiling differs from the
reported budget (self/index.ts ~1427). A budget other than 9,000 therefore serves the published
bundle until the worker republishes at the new size. New stores have the shape on, so they compose
fresh from the first wake. Since review: the budget must be a whole number, 1,000 or more.

## 2026-11-16 — a host's own per-tenant databases are backed up (`backup.tenantDatabases`)

Journal findings item 15: the journal keeps each person's words in `<tenant>/app/app.sqlite`, which no backup covered.

- **Inside the store's prefix, under `host/`.** Delete, `objectsLeft` and `recover-keys`' replica proof read
  `tenants/<id>/` whole, so the product's replica rides each of them with no new code; start-over reads only the
  store's own objects (not `host/`), so a product-only replica doesn't wedge it. `host` is a fixed segment that is
  not 4-hex: Litestream 0.5 puts the store's own LTX files at `tenants/<id>/<4 hex level>/`, and a product path such
  as `0001/x.sqlite` would otherwise sit among them. Unproven against the real binary: that Litestream 0.5.17's
  retention and `-if-replica-exists` on the store's path ignore a sibling `host/` tree. The stand-in can't show it;
  the real-binary drill should, before any deploy.
- **Pick-up is `Backups.refresh()`**, not `ensureStore`: the product makes its file after sign-up, so a write at
  sign-up alone would wait for someone else's sign-up or a restart. `refresh` compares the generated text with the
  file on disk and reloads only on a change (a reload restarts the Litestream child for every store), and does
  nothing until start-up has released its hold. The finish timer calls it (a failure is `backup.refresh.failed`), so
  the worst case without the product's call is one tick.
- **Restore never touches a host file that is there** (the #834 review, B1, reproduced): the journal makes
  `app.sqlite` at sign-up, before the store's file exists, so a never-opened store is in `missingStores()` and
  RESTORE_ON_BOOT used to set the live journal aside and put the bucket's older copy in its place (the sweep then
  deleted the live one a day later). The same for an opened store that lost only its own file while the product kept
  writing. Now only missing host files come back; one in place is `kept`. Only `--force` moves one aside, and says
  so (`backup.host.set-aside`, audited and logged by tag). The store's file still lands last, so a cut-short restore
  leaves the store waiting. A store waiting for a restore is left out of the configuration with its host files, so
  an empty journal made meanwhile is never streamed; but the restore keeps it too, so the product should check
  `app.storeWaiting(storeId)` before making its file.
- **A folder that resolves outside the tenant's dir** (a symlink) is neither listed nor restored, and said once per
  store and process (`backup.host.outside`). Names compare case-insensitively (`Store/` is `store/` on macOS).
- **Not covered: a host file lost while its store's file stayed.** Nothing records that it existed, so the product
  makes it empty and it is listed and streamed to the same replica path. Litestream 0.5.17 snapshots a database
  that is behind its replica (db.go ~1589 / ~1767), so the replica's LATEST state becomes the empty file: a plain
  `restore` (even `--force`) brings back the empty one. Only a point-in-time restore from before the loss, within
  the few hours a restore reaches back, recovers it: `docs/hosted/RUNBOOK.md`, "A product's database lost while its store stayed".
  There is no command for it yet; by hand.
- The restore counts in `app.start()`, its `store.restored` audit (`1`, `host`, `0`) and the CLI are per store; a
  store where only a host file came back is not opened and is counted apart ("with only a product database back").
  With the option unset they are the same as before.

## 2026-11-16 — a host's server-level databases; delete for a store waiting with nothing to restore

The journal's two asks after #834 (Mike approved 11-16).

- **`backup.serverDatabases`** (`HOSTED_SERVER_DATABASES`): the journal's `journal/auth.sqlite` (Apple revocations
  owed, sign-in nonces) and `journal/subscriptions.sqlite` belong to no person, so they ride the CONTROL key, at
  `<control base>host/<path>/`. Under control's *base*, not a fixed `control/host/`: the WB1 re-key gives control a
  new SSE-C key and a new base, and a fixed prefix would have the new key's writes land on old-key objects. So the
  re-key carries them (its config, its proof, the touch, the abort, and `dropOldControlReplicas` deleting
  `control/host/`); the stand-in drill in `wb1.test.ts` re-keys one and restores it on a lost volume. The re-key's
  touch writes a create/drop-table to each (as to control's), with the server stopped.
- **Restore order and the #834 lesson.** `restoreControl` restores them BEFORE control's own files (a cut-short
  restore leaves control missing, which every start refuses), and never touches one in place without `--force`.
  Where #834 had `storeWaiting` to stop the product making an empty file, there is no per-file record here, so the
  guard is at the start: control whole, a server database missing, and its prefix non-empty → `prepareVolume`
  refuses without `RESTORE_ON_BOOT` and restores with it. The journal opens both files in its constructor, after
  `backupsAtStart` (which runs `prepareVolume`), so that is the only place a restore can land before the product
  makes them. A file lost while serving is still not detected (26b's gap, the same here).
- **What blocked the journal's account delete: its own front door, not hosted.** `DELETE /v1/account` opens the
  person's `app.sqlite` first (to move the Apple refresh token to owed revocations), and `openJournal` throws
  `StoreWaiting` for a waiting store, so it answers 503 before `hosted.deleteAccount` is reached. Hosted's delete
  (`runDelete`: retire, close, `removeStore`, rm the dir) never opens the store; the new tests show it, through the
  account page too, for a waiting store with and without a replica, before any hosted change. Added for the product:
  `App.nothingToRestore(storeId, rel?)` (replica objects only: key objects say nothing of what a restore brings),
  and the start's `store.waiting-empty` event and `StartReport.waitingEmpty`, so an operator sees such a store.
- **The #838 review.** (1) A listed server database the re-key can't carry (its file a link, dangling or not, or its
  folder outside the product's part) passed both refusals, and `dropOldControlReplicas` would then delete its only
  backup: now refused too, before anything is made. (2) `nothingToRestore` answered true with backups off; it
  answers false now (no bucket to look in: "can't tell" must never read as "nothing to lose"), and the start says
  nothing of waiting stores then. Smaller: `CONTROL_ASIDE` checks each path (a link stays, uncounted) and moves the
  files into `control/` before the one rename, so the next aside finishes one cut short; the sweep never follows a
  linked folder; `restore control` and `--control-aside` warn when the list is unset and the bucket has server
  replicas; `-journal` is refused as a side file.

## 2026-11-17 — counts, sign-up sources, alerts, and a 100 MB quota (CN1, SA1, AL1)

- **"Connected" and "active" weren't recorded anywhere usable.** `last_wake_on` covers `wake` only; the OAuth
  `grant_use` times are per grant (gone at a disconnect) and in the other database; `stores.opened_at` is set by
  the first `/mcp` POST of any kind (an `initialize` opens the store), so it isn't "made a tool call". So a new day
  stamp, `people.last_seen_on`, written from the door's call log for every `tools/call` the same way as
  `last_wake_on` (a read, and a write once a day). Back-filled from `last_wake_on` in the ALTER's transaction, so
  today's 11 accounts that already woke count as used from the deploy on. (Named `used`, not `connected`, after
  the review: an AI can be connected and never call a tool, and the back-fill only knows wakes since ~11-10.)
- **Sources ride the login link's row, like `tz`.** No cookie and nothing in the emailed URL: `GET /login`'s query
  becomes hidden fields, `POST /login` writes them on the `login_links` row (sign-up links only), and `useLink`'s
  INSERT copies them onto the person. A member signing in through a tagged link is unchanged. The bad-email
  re-render keeps the fields. With no `ref`, the Referer's origin is used unless it's ours or the site's (the site's
  own origin as "first referrer" would say nothing). A connector sign-up (claude.ai → `/authorize` → `/login`)
  might then read `https://claude.ai`, if the browser keeps that Referer through the redirects: UNVERIFIED, the
  tests only send a Referer by hand.
- **The storage alert reads the volume, not the stores** (the coordinator's production fact, 11-17: `/data` is
  4.6 GB, 13–14 MB used by 11 accounts). A 5 GiB sum-of-stores line would never fire before the disk is full, so
  it's `statfs(dataRoot)` at 70% used, and again at 90%, with `HOSTED_STORAGE_ALERT_BYTES` as an override. Both bun 1.3.10 and Node 24
  have `statfsSync`; if it ever throws, the sum of the data root's files stands in for "used", and only an override
  can fire.
- **Alert state is durable and claimed before the send.** In memory it would re-send at every deploy, and `spots
  set` runs in another process. `settings` holds `alert.spots = <total>:<percent>`; `setSpots` clears it when the
  total changes; a failed send puts the old state back.
- **The quota drop is graceful by construction**: `limits.ts` only refuses the next write (it never trims), so an
  existing store over 100 MB (none today) keeps everything and serves reads. A delete doesn't promise room at once
  (the files shrink only when a held delete is erased), so the message says to email support@counterparts.ai,
  and `main.ts quota <email> <MB|default>` is the operator's answer.
- **The review of cdf56c75.** (1) The account page's beta note now names the sign-up source and the last tool-call
  day; §41 lists what the site's /privacy/ must change. (2) Tombstones are cleaned at every open, for a rollback that
  erased an account without knowing the new columns. (3) The quota counts `store/` minus `store/cache/` only: a
  release that changes the store's format takes a `snapshots/` copy kept 14 days, and counting it could lock a
  half-full store for that long (production, 11-17: all 11 tenants together are 12 MB on disk). (4) Alerts are at
  least once: a claim not confirmed in 15 minutes is taken again; a second storage level at 90%. (6) A malformed
  operator variable warns and turns its feature off instead of refusing the start: with one replica a refused boot
  is an outage. (7) `ref=producthunt` is a tag, not `https://producthunt`.

## 2026-11-30 — Litestream's "timeout waiting for db initialization" is the never-opened stores

Production logs `level=WARN msg="timeout waiting for db initialization" system=store level=1 dbs="[…]"` about once
a minute (and at levels 2, 3 and 9 on their own schedules). Litestream 0.5.17's `Store.monitorCompactionLevel` skips
a database whose page size isn't known (`CompactDB` → `DBNotReadyError`; `DB.init` returns early while the file
doesn't exist), retries the WHOLE level every second for `DefaultDBInitTimeout` (30 s), then warns with the list.
`config()` keeps a never-opened store in on purpose (its first write replicates without a reload), so each one is
named. Checked read-only on 11-30: the 7 named were exactly the 7 never-opened stores (no file, no objects, sealed
key present). All 9 opened stores: bucket TXID equal to local, WAL last written when Litestream last wrote its LTX,
a snapshot (level 9) for all but the one opened that day; control databases current; no other WARN or ERROR in
about 43 hours. So no store with data was missing a backup.

**Not free, though (read from the source, an estimate):** each retry pass calls `CompactDB` for every ready
database too. For an idle one whose newest destination-level file spans more than one TXID
(`srcInfo.MaxTXID > dstInfo.MinTXID`), that falls through to `Compactor.Compact`, whose `LTXFiles` is one R2
`ListObjectsV2` (Class A) that finds nothing. On 11-30 that was 2 of 11 replicas at level 1 and 9 at level 2: about
31 passes a minute at level 1 instead of 2, and 30 per five minutes at level 2 instead of 1, so roughly 170k extra
LISTs a day (~5M a month), growing with opened stores, for as long as one never-opened store exists. R2's Class A
graph is the check.

## 2026-12-01 — ChatGPT's client document (CG1)

- **ChatGPT was refused at the Allow page** with "invalid_client_metadata: jwks_uri is not accepted by this server".
  Its document (https://chatgpt.com/oauth/client.json, copied to `test/fixtures/chatgpt-client.json`) names
  `jwks_uri`, `token_endpoint_auth_method: private_key_jwt`, `token_endpoint_auth_signing_alg: RS256`, a jwt-bearer
  grant, and `token_endpoint_auth_methods_supported: ["none", "private_key_jwt"]`.
- **The library would not have picked `none` from that list itself.** `token_endpoint_auth_methods_supported` is read
  only under `features.rpMetadataChoices`, off by default; without it the field is stripped as unrecognised and
  `private_key_jwt` fails the enum ("must be none"). So the validator sets `none` for any CIMD document.
- **Where the strip happens.** `extraClientMetadata.validator` is called once per listed property, with the schema
  object itself as `metadata`, BEFORE the library's own checks run on that object (`client_schema.js`
  `processCustomMetadata` then `#initialize`). The validator deletes the key fields there and re-reads `value`. A
  CIMD document is told by its `client_id` being an https URL; a registration's `client_id` is always the library's
  `idFactory` (a registrant's own `client_id` is overwritten), so registration still refuses `jwks_uri`/`jwks`.
- **Left to the library:** unsupported grant types in a CIMD document are filtered out, not refused (`#enum`, CIMD
  only), so the jwt-bearer grant goes. `token_endpoint_auth_signing_alg` is recognised metadata only while the
  library has `clientAuthSigningAlgValues` (with `clientAuthMethods: ["none"]` it has none, and drops the field as
  unrecognised); the validator deletes it explicitly either way, so a later config change can't make it count.
- **The https check is case-insensitive** (review L2): `isCimdMetadata`, `clientLabel` and the account page's
  no-lookup test match `/^https:\/\//i`, as the library's own `isValidClientIdUrl` does (`/iu`).
- **A `client_assertion` at the token endpoint is ignored, not refused.** The token and revocation endpoints
  read only the parameters `getClientAuthParams` lists, and with `none` alone that's `client_id`. So an
  assertion never reaches `authenticateClient`: a request with `client_id` beside it authenticates as `none`, and one
  with the assertion alone is `invalid_request` (no client named). Whether ChatGPT sends an assertion at all is
  unknown. Phone's 10-27 connect got a `client_id` from it, in the body or a Basic header (Phone's token route takes
  either); here only the body works: `client_id` in Basic with an empty secret is `invalid_request` (the library reads
  it as `client_secret_basic`). Both are pinned in `cg1-chatgpt.test.ts`; watch for either on the first live connect.
- **Every CIMD document gets `none` now**, not only one that says or lists it (Phone's rule). A document that says
  only `private_key_jwt` becomes a public client too. That gives it nothing a document saying `none` couldn't already
  have: the code is still bound by PKCE, the redirect URIs by the document, and the Allow page names the host.
- **A ChatGPT session on `/mcp` is a claude.ai session.** Every store's server is opened as `CLAUDE_AI_HOST`
  (`tenants.ts`), the `Caller` carries no client identity, and ChatGPT's `clientInfo.name` isn't one `hostOfClient`
  knows. So it gets claude.ai's tool list (with `delete_memory`), scope `claude-ai:`, claude.ai's instructions, and
  the wake that asks the first chat of the day to run the night.

## 2026-12-01 — ChatGPT asks for `openid memory` (CG2)

- **Allow looped on 0.4.3**: POST allow 303 -> resume 303 -> a fresh Allow page. The second interaction's prompt was
  `consent`, reason `op_scopes_missing`, `missingOIDCScope: ["openid"]` (`interaction_policy/prompts/consent.js`,
  the `op_scopes_missing` check). `openid` counts as an OIDC scope here although `scopes` is `["memory"]`: config is
  deep-merged over the defaults (`configuration.js` `merge({}, defaults, input)`), so `claims: {}` keeps the default
  `claims.openid: ['sub']`, and `collectScopes` adds every claims key to `scopes`. `requestParamOIDCScopes`
  (`oidc_context.js`) is the request filtered by that set, and our grant held `memory` only.
- **Fixed by declining, not granting** (option (a)): Allow calls `grant.rejectOIDCScope(...)` with every requested
  scope but `memory` (since the follow-ups below, only those in `DECLINABLE`). `getOIDCScopeEncountered` counts rejected scopes, so consent is met. The code's scope is
  `combinedScope` (granted, filtered by the request: `memory`), and `issueIdToken` (`grant_common.js`) returns nothing
  unless the code's scopes have `openid`, so no ID token, at the code exchange or a refresh. Granting `openid`
  (option (b)) would have issued ES256 ID tokens signed by a per-process key: no gain for an MCP client.
- **Still advertised**: the authorization-server document lists `scopes_supported: ["memory", "openid"]` and
  `claims_supported` from the same default (pinned in `cg1-chatgpt.test.ts`). Left as is: declining keeps the
  promise, and changing the advertisement could change what ChatGPT does in ways not testable here.
- **A refresh naming `scope=openid memory` is narrowed to `memory`**, not refused. The library alone says
  `invalid_scope` for any scope beyond the refresh token's (`refresh_token.js`), which would break ChatGPT an hour in
  if it refreshes that way. It has no hook before that check (re-registering the grant needs its internal bound
  helpers; no token-endpoint callback runs earlier), so `oauth.ts#narrowRefreshScope` reads the token body first
  (the library's 56 KiB limit) and hands it on as `req.body`, which `shared/selective_body.js` reads when the stream
  is spent (and logs once: "already parsed request body detected"). Only a refresh whose single `scope` names
  `memory` among others is rewritten, to `scope=memory`, and the library still checks that against the token. A
  refresh naming no `memory` at all is left alone and refused as before: narrowing it to `memory` would grant a scope
  it didn't ask for. Read with events, not `for await`: leaving that loop early destroys the request, and under bun
  the 400 was then lost (an empty 200).
- **The loop guard** (superseded below: it now ends the sign-in with `access_denied`): an Allow page whose interaction carries `lastSubmission.consent` (Allow already pressed in this
  sign-in; the library saves `oidc.result` into the next interaction) and asks for consent again renders a "can't
  connect" page with the library's reasons, no form. Tested by revoking the fresh grant between Allow and the resume.

### CG2 follow-ups (review of #896)

- **No `memory` asked, nothing saved.** Allow for an `openid`-only or scope-less request ended in the library's own
  `access_denied`, but only after `addResourceScope` + `grant.save` + `oauth.allowed`: each try left a "connected"
  entry on the account page. Allow now finishes such a request with `access_denied` ("this server offers only
  memory") before making a grant.
- **The loop guard ends the sign-in** with `interactionFinished({ error: "access_denied" })`, so the app is sent
  back an error instead of the person being stranded on a 400 page, with one plain description for both causes
  (a scope Allow can't settle, or the grant gone before the resume) and no library reason codes. The first Allow's
  grant is destroyed when it is this person's and this client's. `grant.destroy()`, not `store.revokeGrant`: that
  deletes every row with the grant's id, and the interaction itself carries it, so the resume found no sign-in
  (`SessionNotFound`, the 400 fallback page). Tested with the grant intact, its declined `openid` stripped.
- **The token pre-read** now reads only a body with no charset or UTF-8 (any case, quoted or not); another charset
  goes to the library's reader untouched (so a refresh in, say, ISO-8859-1 isn't narrowed). A declared
  `Content-Length` over 56 KiB is refused before reading, as the library does. The 400 carries the library's own
  headers (`application/json; charset=utf-8`, `no-store`, its token CORS: the Origin or `*`, `Vary: Origin`,
  `WWW-Authenticate` exposed), compared against the library's answer in the test.
- **The pre-read relies on the library's "already parsed body" fallback** (`shared/selective_body.js`). If an
  upgrade changes it, every form token request breaks, so every oidc-provider upgrade runs the CG2 and oauth tests.
- **The guard audits `oauth.failed`** after the `oauth.allowed` row the first Allow wrote, and removes only that
  Allow's grant (tested with an earlier grant for the same client and one for another client, both kept).
- **An oversize token body closes the connection** (`Connection: close`, then `socket.end()` once the answer is
  sent). CI on bun/Linux (#898) failed now and then: after a chunked body refused mid-read, bun reused the
  kept-alive connection while the server's parser was still inside the old body, so the next request got a bare
  `400` (`HPE_INTERNAL`, no CORS headers). Reproduced locally on bun about 2 in 100; never on Node 24. The header
  alone didn't stop it; ending the socket did. The read also settles on `close`, so an aborted request can't hang.
- **Declined scopes are filtered** to `DECLINABLE` (`openid offline_access profile email address phone`): a superset
  of what the library counts today (`memory openid`, the `scopes_supported` the test checks against it), so a
  default scope coming back in an upgrade still meets consent. `admin` or a URL is no longer stored in a grant.

## 2026-12-02 — Gemini (GM1)

Gemini's web app ("custom apps", and Developer Mode at gemini.google.com/devmode) registers by DCR, signs the
person in, and comes back through Google's relay, `https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-...`.
Before GM1 the probe (a Gemini-shaped client through the real door) found two blockers and two possible ones; the
diagnosis is the coordinator's pre-check of 2026-12-01, in the private notes. `hosted/test/gm1-gemini.test.ts` pins each fix.

- **Every end of a sign-in hands back with a 200 page and a meta refresh, never a redirect** (`oauth.ts#handBack`).
  Chrome holds the whole redirect chain after a form POST to the page's CSP `form-action` (MDN form-action;
  w3c/webappsec-csp#8; Chromium CL 2689653003), so the Allow page had to list the app's origin, and Google's relay
  redirects on to another Google origin: the forum's "Gemini never calls /token" (discuss.ai.google.dev 177327), one
  of whose posters fixed it exactly this way. `interactionResult` saves the result; the page refreshes to the
  library's resume (`<origin>/oauth/authorize/<uid>`) with a plain link as the fallback. The refresh is a new
  navigation, so the Allow page's `form-action` is `'self'` alone. The resume cookie (path-scoped to the resume,
  `SameSite=Lax`) rides the same-origin refresh. The page carries no code, state or app URL: the resume's own 303
  delivers them, as before. Allow, Deny, no-`memory` and the loop guard all go through it.
  Checked once in a local Chromium (Playwright, 2026-12-02, not a test in the suite): a control page with the old
  CSP (`form-action 'self' <relay origin>`) POSTing to a 303 to a "relay" that 302s to a third origin was blocked
  ("violates the following Content Security Policy directive"); the real hosted flow with this change (DCR as
  `client_secret_basic` with `openid profile email`, sign-up by link, Allow) landed on the third origin with a
  code. A real Gemini run (Developer Mode's Event Log) is still the proof for Gemini itself.
- **A sign-in naming only OIDC scopes, or none, asks for `memory`** (`oauth.ts#askForMemory`). Google's guide for
  connected apps tells servers to expect `openid profile email`, and gemini-cli sends no scope unless configured;
  both ended at Allow with `access_denied` ("this server offers only memory"). A GET authorize whose single
  `scope` names no `memory` and only `DECLINABLE` scopes (or is absent or empty) goes on with `memory` added; Allow
  then declines the rest as for ChatGPT. `admin` or `openid admin` is left alone and still refused; a repeated
  `scope` is left for the library to refuse. The query is rebuilt with URLSearchParams (a 3,600-char state with
  `+ / = %2B` and a space comes back byte for byte). Only GET without `request_uri`/`request`: a PAR (POST to authorize is not served at all) still meets the Allow
  refusal. `offline_access` the library drops before Allow without `prompt=consent`, so it isn't recorded as
  declined.
- **The refresh narrowing follows the same rule**: only-`DECLINABLE` or an empty `scope` becomes `scope=memory`.
  A client given `memory` for an `openid profile email` ask may refresh with that ask; before, it was
  `invalid_scope` an hour in. Never wider: the library checks `memory` against the token. Changes what CG2 pinned
  (`openid` alone on refresh was refused); `admin`, `admin profile` and `openid admin` still are.
- **Registration takes any client as a public one, with no scope of its own** (`oauth.ts#lenientRegistration`), as
  Phone's does. Before: `client_secret_post`/`_basic` were 400 (`token_endpoint_auth_method must be 'none'`);
  `scope: "openid profile email"` (Google's guide) and `scope: ""` (gemini-cli with no scopes configured) were 400;
  an omitted method gave a `none` client a `client_secret` it then couldn't use by Basic (401). Now the JSON body
  loses `scope` and gets `token_endpoint_auth_method: none` before the library reads it (`req.body`, the same
  "already parsed body" fallback the token pre-read uses, `readBody` shared by both, 56 KiB, `Connection: close` on
  an oversize body). Dropping `scope`, not narrowing it to `memory`: a client's registered scope is an allow-list
  for the scopes the library knows (`scopes.js`), so `memory` registered would refuse a later `openid memory`
  authorize, and `openid` registered refused `openid` + `askForMemory`'s `memory`. With the method `none` in the
  body `Client.needsSecret` is false, so no secret is issued.
- **A Basic header at the token endpoint is read as the client's id** (in the token pre-read). The library refused
  `Basic <id>:` (400 "client_secret must be provided") and `Basic <id>:<junk>` (401), while it took the same
  client's id in the body with any `client_secret` beside it, unread. A client that registered asking for
  `client_secret_basic` and ignored the `none` answer would have died at the token step. The header's id is moved
  to the body when the body names none or the same id, and the header dropped; a different id in the body is left
  for the library to refuse. Changes what CG1 pinned (Basic-only was `invalid_request`, "unlike Phone").
  Revocation reads it the same way (review of #906: a Basic `<id>:` revoke was a 400 and the token kept refreshing);
  the form pre-read is shared (`preReadClientForm`), the refresh narrowing runs on the token endpoint only.
- **Unknown, until a real run**: which scope and auth method Gemini's web app sends, whether it sends `resource`,
  and whether Chrome now carries it past the relay. The Allow page heading lists all three relay hosts (long but
  true). Gemini Enterprise takes a manually entered client id and secret, which hosted doesn't issue; not covered.
- **Not covered by GM1**: a client DOCUMENT (CIMD) naming its own `scope` with `profile`/`email` is still refused
  (the library's schema checks it before our validator; pinned in the GM1 test), and a document with a
  shared-secret method is refused by the CIMD draft. Pressing Allow twice before the refresh fires saves two grants
  (the first unused on the account page), as a double-click could before. `page()` lost its `formAction` option:
  nothing widens `form-action` now. The drill client follows the hand-back refresh too.

## 2026-12-02 — the readable download (OWN1)

- **Why a copy, and why the copy is opened as an observer.** `exportStore` takes a `Store`; the markdown arm reads
  rows and writes nothing to the store, but the CLI that runs it opens its store writable (the durable `store.export`
  row), and a writable open of the live tenant file beside its MCP server is the thing to never do. So the queue holds
  only for `VACUUM INTO` (`core/store/pre-migration.ts#vacuumInto`, the same consistent-snapshot path the SQLite download
  takes), into `scratch/export-*/copy/counterparts.sqlite`; then `Store.open({ dir: copy, observer: true })`, the CLI
  exporter on it with `target: scratch/export-*/out`, close, zip. The render and zip run outside the queue but are
  synchronous, so for their duration they block the whole process (every tenant), as the SQLite download's copy does;
  fine at today's sizes, noted in INTERFACE-GAPS. No refactor of `cli/export.ts` was needed.
- **The zip writer is ours** (`src/zip.ts`, ~130 lines): neither bun nor Node writes zips, and the default is zero
  dependencies. DEFLATE from `node:zlib` (stored when that isn't smaller), a table CRC-32 (not `zlib.crc32`, which is
  newer than some runtimes), UTF-8 names, one entry at a time to disk. No ZIP64: it refuses past 65,535 files or
  4 GiB rather than write a wrapped count; the 100 MB quota keeps every store we know of far below. The test reads
  the zip with its own reader and with the system's `unzip -t` when present.
- **One top folder** (`counterparts-YYYY-MM-DD/`) inside the zip, so unzipping makes one folder rather than spilling
  `README.md` and `memories/` into Downloads. Inside it the tree is exactly the CLI's.
- **A separate form and route** (`/account/export-readable`), not a second button on the SQLite form: the edit to
  the page is one added form under the first, and `formFields(html, action)` stays unambiguous.
- **Not built**: a rate limit (neither download has one; loose-first), and ZIP64.

### OWN1 review fixes (#910)

- **A hang-up during the copy leaked the plaintext scratch.** The send's listeners were attached after `await make()`,
  so a socket closed during the copy left the scratch on disk and the file open. Now the close is watched from before
  the copy; the send is `stream/promises#pipeline` (closes the file and the response either way); cleanup is in a
  `finally`; the audit row only after the whole file went. Shared with the SQLite download.
- **bun reports no hang-up that comes after the request body was read**: no `close` on the response or the socket,
  `res.destroyed` undefined, and a pipe into the dead response waits forever (bun 1.3.10, measured with a raw TCP
  close; Node 24 reports it at once). Production is Node, but a pipe that never settles would hold the scratch and the
  single-flight slot, so the send has a deadline (`EXPORT_SEND_MS`, 30 minutes; `exportSendMs` for tests), which
  ends it in both runtimes.
- **Single-flight**: one readable download per process (a flag in `accountPages`), `429` with a plain sentence to a
  second. The real fix for the synchronous render is a worker thread, left for later (INTERFACE-GAPS §50).
  2027-01-02: the place was held until the zip was SENT, so one slow reader (Node, a 7 MB zip) got everybody else a
  `429` for as long as it read, up to the 30 minutes. It is for the making alone now. Holding it had also kept finished
  zips from piling up on the disk, so that has bounds of its own (`src/downloads.ts`).
- **The SQLite file has such bounds too** (2027-01-02): 12 requests that were never read left 12 copies, 294 MB of a 24 MB
  store; about 45 full ones would fill the volume, and then nobody can save. Bounded by bytes alone: with a bound of ten
  accounts, ten small ones that never read and asked again in time kept everybody else out (70 of 70 refused, in review). And five minutes of nothing taken, not two: on
  Linux a reader at 10 KB/s shows gaps of 197 s.
- **Zip limits at the sentinels**: `>=`, since 0xFFFF / 0xFFFFFFFF in the classic records mean "see ZIP64". A failed
  zip removes its half-written file. Limits are a parameter so the test lowers them.
- **Memory titles in the front matter are JSON strings** (`title: "…"`, valid YAML whatever the title holds), with every
  line-break character (CR, LF, VT, FF, NEL, LS, PS) made a space first. `core/store/render.ts`, shared with the journal
  copy, so the local `--markdown` export and the journal files change too; a journal file already on disk keeps the old line
  until it is next written. Dreams' and reflections' front matter (`cli/export.ts#nightFrontMatter`) is not changed here.

## 2026-12-02 — a new account's welcome and one day-two nudge (EM1)

The 12-02 stranger walk: 8 of 16 hosted accounts never connected an AI. Mike's terms (12-02): new sign-ups only,
the nudge at most once per account (a persisted flag), reply-to support@counterparts.ai, sender `MAIL_FROM`. The
words are the distribution seat's (`~/distribution/walks/2026-12-02/emails.md`).

- **Eligibility is written at creation, not derived.** `people.onboard_mail` (ALTER-added, like `last_seen_on`) is
  set in `finishLink`'s transaction only while `AccountsOptions.onboardingMail` is on. Deriving it from `created_at`
  against a deploy date would have needed the date stored somewhere and broken on a rollback; NULL already means
  "before", and reviewers and other ways in (JS1) never pass through `finishLink`'s sign-up branch.
- **Off by default in `createApp`**, on in `main.ts serve`. Another host on `createApp` (the living journal) would
  otherwise send Counterparts' words, and many tests count `mail.sent`.
- **At most once beats at least once here** (the opposite of AL1's alerts): the claim is written before the send
  and never released. A Resend timeout (10 s) can still have delivered; a second "only reminder" would be a broken
  promise in the email's own words. A crash between claim and send loses that email; the audit row stays.
- **The cap reading:** "respect the email caps" read as: nudges in a clock hour stay within `spots emails M`,
  counted from their audit rows (no new table). Counting them in `email_hours` would have spent sign-up asks, and a
  sweep of 100 would make the next stranger "busy". `perHour = 0` sends none.
- **48 hours, not the draft's 24:** the brief said ~48 h; the nudge says "two days ago" (the draft said
  "yesterday"). Changed from the draft too: "just reply" (replies now reach a person), the ChatGPT line (the account
  page has had `#chatgpt` since SU2), step 1 says "paste this address" as the account page does (the draft's
  "address field" name was unverified, its note (c)).
- **Mid-connect sign-ups get the welcome too** ("four steps left" while they are on the Allow page): the welcome
  goes at the press, before they finish. Left as is; a sign-up mid-connect usually connects within the minute, so
  the nudge never follows.
- **Review round (12-02):** steps renumbered 2–5 to match /account; "with pictures" dropped (the site page has
  none), linking `#connect`; the first grant settles the nudge (a connect-then-disconnect inside 48 h read as
  "nothing has connected" before); nudges only within 7 days of sign-up, older ones settled unsent; the ChatGPT
  line names @Counterparts; `#chatgpt`/`#setup` survive sign-in. A point-in-time restore of control to before a
  claim can resend that nudge (RUNBOOK): the once-only flag lives in the database it restores.

## 2026-12-02 — "stop these emails" for the welcome and the nudge (EM2)

The site's /privacy/ says "you can unsubscribe from our emails any time"; EM1's two emails had no way to. Built
before EM1 deploys.

- **A durable list, not `skipNudge` alone.** `skipNudge` only settles a nudge still to come: it does nothing once the
  nudge went, and its `'done'` also means sent, connected or expired, so "did this person opt out?" couldn't be
  answered from it (a later email, or the NUDGE-8 hand-sent note's recipient list, needs exactly that).
- **By address, and it outlives a delete** (the review of #912; the first round had a per-person column a delete
  cleared). `mail_opt_outs` holds sha256(lowercased address): someone who said stop, deleted, and signed up again
  isn't welcomed. Unpeppered: control holds no server secret, the `unsubscribe <email>` command runs without
  COOKIE_KEYS, and a peppered hash would break when the keys rotate. A sha256 of an address can be checked against a
  guess, so this is the one thing a deleted account leaves behind; a suppression list is kept on purpose.
- **The token is sealed, not stored.** Nothing to keep per email, and it can't collide with sign-in links (random
  `cpl_` secrets found by hash). The first round was an HMAC over the person id; an old link then couldn't name the
  address once the account was deleted, so it now seals `<id>\0<address>` (AES-256-GCM, key from COOKIE_KEYS
  under its own HKDF label, opened with every key, so a rotation keeps old links). No address or address hash shows
  in the URL. No expiry. The cost: a dropped key ends its links, and without COOKIE_KEYS `createApp` refuses
  onboarding mail. The review also caught base64url's spare bits (a token's last character could be changed and
  still decode the same): only the canonical spelling is accepted.
- **No CSRF on the POST, on purpose.** RFC 8058's POST comes from a mail provider's server with no cookie and no
  page of ours. The route reads and sets no cookie, so a forged POST can do only what its token says, and getting
  the token means having the email. GET never writes (scanners prefetch). The body is never read: Gmail sends
  urlencoded, the RFC allows multipart, and `readForm` takes only the former.
- **One line, last**, after the signature in the text and the second footer line in HTML, both from one `Para` so
  EM1's "text and HTML say the same" still holds.


## WARM1 (2026-12-02): one look, the fox in its sky, the notes

- **One look for every page.** LP1's opt-in `WARM_STYLE` and `page({ warm })` are gone: `PAGE_STYLE` is the site's
  Paper (app/_components/paper.css), light and dark by the browser, so the Allow page, the account page, the errors,
  delete and unsubscribe match the sign-in pages. `pageHtml`/`pageCsp` let the OAuth library's `renderError` use the
  same frame and CSP instead of its own bare page.
- **The art stays drawn, not loaded.** The CSP is still `default-src 'none'`, so the site's skies (bg_morning,
  bg_night) and the nap frames ride in fox.ts as run-length text like LP1's frames, composed per frame on one
  232x120 canvas. The emails' dusk strip is solid bgcolor bands sampled from bg_dusk.png: no image, nothing fetched.
- **The link landing knows a sign-up** (`peekLink().signUp`, the same fact `finishLink` acts on): "One more click",
  "Finish signing up". Returning people keep "Sign in".
- **Welcome and nudge are notes**: one link in the body (the account page, which asks which AI), the EM2 stop line
  and headers unchanged.

## ERR1 (2026-12-03): hearing about errors

- **Where the counting hooks in.** Server errors: `createApp` wraps `opts.onError` once and hands the wrapper to
  `createHostedServer` and the dashboard route, so a 500 is counted whether or not `main.ts` logs (the dashboard
  answers its own 500 and doesn't rethrow, so nothing is counted twice; server.ts's `told` set covers the rest).
  OAuth errors: `provider.on` for four error events and `server_error`, not `renderError`: the page shows only
  when the library can't send the error back to the app, so it would miss most of them. The library's
  `server_error` is a 500 that never reaches server.ts.
- **Why a kind has no route.** The catch-all only has the raw path, and paths carry ids and tokens
  (`/oauth/allow/<uid>`, a sign-in link). `where` plus the class name is enough to know where to look; the
  `[hosted] error` log line has the rest.
- **Why `isKind` and not a regex.** A lowercase hex token fits an OAuth code's shape (`[a-z_]+`); the test plants
  one. So a kind's every part is checked against a fixed list; the class-name part (`...Error`) is the one shape
  check, and names come from code, not requests.
- **Why not a write per error.** An error storm is exactly when the control database may be the thing failing.
  Counts flush on the tick; a crash loses at most ten minutes. The hourly window is in memory: a restart starts
  it again, but the email's own state (`alert.errors.hour`, when it was sent) is in the control database, so a
  restart within the hour never sends a second one.
- **One hourly email, not one per kind** (review of #920). About twenty OAuth kinds can be caused without signing
  in, so a scanner would have sent twenty emails an hour through Resend, past EC1's cap. Now one email names every
  kind past its line, one an hour at most. `invalid_grant` has its own line (ten times N) instead of none, so a
  refresh outage is heard the same hour; `access_denied` stays digest-only.
- **The hour is counted by the minute** (per kind, the last 60 one-minute buckets), so the hourly email says the
  hour's real count (a storm of 5,000 says 5,000, not the line) in bounded memory.
- **Without `HOSTED_ALERT_EMAIL`** nothing takes a day's counts, so `flush` drops days over a week old.
- **`Alerts.check()` now runs one more round** when called while one runs, so a kind passing its line mid-check is
  emailed at once rather than at the next tick.

## WARM2 (2026-12-03): Mike's feedback on the warm app, "most people can't or won't read much"

- **The standard.** Each page: one heading, one or two short lines, one primary button; reasons behind "Why?" or
  "Details" folds (`pages.ts#why`); nothing said twice; every page answers "what do I do next?".
- **Sign-up never closes.** No "full" page, no waiting-list line, no spots refusal in `requestLink`/`finishLink`.
  The spots count and alert (80/95/100%, unchanged); the EC1 hourly email cap is now always on and is the one
  brake. `/spots` keeps its window but no longer caps it at N, so `open` is always true: the site's Spots widget
  will never show "Full". The invite field shows only at `/login?invite=1` (reviewers' instructions say so).
- **3c/03b: the link goes on by itself, only where it was asked for.** `peekLink` already knew `sameBrowser` (the
  `cp_browser` cookie's hash matches the link's request). Only then, and only when nobody else is signed in here,
  the page adds `AUTO_CONTINUE_SCRIPT` under the page's nonce: it posts the page's own form (CSRF field, Origin
  checked by the server as for a press). The CSP is unchanged. With no script, the button is there; with script,
  it is hidden and comes back after 4 s if the post hasn't navigated. A scanner (no cookie) and another browser
  get exactly the WARM1 page, no script. The GET still spends nothing; the POST spends it once.
- **3a: the setup wizard.** Tabs for claude.ai / ChatGPT (plain anchors, `#setup`/`#chatgpt`, so the emails' links
  still work); one step at a time with "Done, next" (`WIZARD_SCRIPT`, `wizardScript(who)` since ONB 12-16, keyed per account); with no script every step shows. The
  instructions to paste sit in a ~6-line scroll box with Copy. Settings, the beta note and Sign out are folded
  under "Your account" (the beta note folded is a change from 11-25's "never folded": flagged to Mike).
- **06: landing on the dashboard.** `landing()`: a sign-in whose `next` is the plain `/account` goes to
  `/dashboard/` once an AI is connected; any other `next` (a section, an Allow page) is kept. `/` and `/login`
  signed in do the same. The dashboard gets a `<meta name="counterparts-welcome">`: `connect` while nothing is
  connected (every visit), `hello-claude`/`hello-chatgpt` once (the `cp_welcomed` cookie). The shared `app.js`
  draws one line from fixed words. The account page is "Account settings" with a way back.
- **Deletion copy (09/10/11/12)**, one line each with the time (`shortDeadline`, built from Intl parts because
  bun's ICU writes "Fri, Dec 4 at 9:25 AM" where node writes a comma). The delete emails are unchanged.
- **13: the sad fox** is the sidebar's (`hooks/sidebar/art/fox/sad.png`, `sad0.png`), re-encoded into `fox.ts`
  with the existing palette; no new drawing.
- **16: OAuth errors in words** (`OAUTH_ERROR_WORDS`), the raw code second with Copy, and a link to the setup.
- **Emails shorter**; the welcome and nudge signed "Mike, Counterparts founder" (board #27); sender name unchanged.
- **Gemini by its name** (coordinator, 12-03): the account page named Gemini's web app by its relay hosts.
  `connectionName` now says "Gemini" when a DCR client calls itself "Google" and every redirect is https under
  `googleusercontent.com` (Google's relay, so the codes only reach Google). A CIMD client keeps its host. The
  dashboard's first visit for a Gemini-only person says "Open Gemini and say hi".
- **Review of #916 (fix round).** Gemini is named only for the three relay hosts exactly, https, `/r/` paths (not any
  `*.googleusercontent.com`: a Compute Engine VM is `<ip>.bc.googleusercontent.com`); the dashboard's welcome keys on
  `ConnectionView.kind` (a known client), never the label. A used link opened or pressed by a browser already signed
  in as that link's person goes on to `landing()` instead of the 400 (`Accounts#usedLinkPerson`; a preview or a
  racing press spent it); the auto-press keeps its button hidden and brings it back on `pageshow` from the
  back/forward cache, or after 15 s if the submit hangs. The invite fold shows, closed, on a sign-in whose `next` is an /oauth/ page (RUNBOOK §9's
  reviewer). The empty-memory sentence is left out while a hello shows. The connected settings page has a closed
  "Connect another AI" fold holding the steps, so the OAuth error's `/account#setup` lands somewhere.

## WARM3 (2026-12-03): the dashboard's home for a new person (part 1)

- **Hosted only, by one switch.** `HOST.warmHome` (shared/host.js) and `DashboardHost.theme` (respond.ts): hosted
  gets the new home, the nav and the warm look; the local dashboard is exactly as it was. Why not both: the local
  one has no account and nothing to connect (the top block's whole point), and its look is the developer's
  instrument (brain, flow, health), pinned by its live tests and `tools/visual-loop`; it gets its own walk later.
- **The look is set by the server** (`<html data-theme="warm">`, rewritten in `pageFor`): the CSP allows no inline
  script, so the first paint is already warm. `tokens.css` remaps the same variable names to the app pages' Paper
  (web.ts#PAGE_STYLE), light and `prefers-color-scheme: dark`; `utilities.css` holds the rules that go with it,
  including the few near-white literals the glow look had (memory rows, map labels, diff colours).
- **The top block** (`pages/home/sections/start.js`): "Claude remembers N things about you", the newest three
  (`overview.newest`, `views/today.ts#newestWritten`: the memories "Today" counts as written, never a starter note,
  the journal or a held one), "See all N", one button, one hint. N is `hero.memories`, the count that already
  leaves the starter notes out (S1). Words are fixed strings in `startWords`, DOM-free, so the hosted tests feed it
  the served tag and the served view.
- **Which AI: `<meta name="counterparts-ai">` on every visit** (`dashboard.ts#aiFor`): `none` when no connection
  holds a live token (never connected, or all signed out: the button is "Connect your AI"), else the known client
  (`ConnectionView.kind`, never the label) of the live connection used most recently, else `other` ("Your AI", and
  no button: there's no address to open). A failed read sends no tag: no button rather than a wrong one. WARM2's
  `counterparts-welcome` is now just `hello`, once per browser (same cookie), and shows as "Welcome! Your memory is
  connected." above the same heading: one block, not a second line. Mixed kinds changed from WARM2's "Gemini only
  when every connection is Gemini" to "the most recently used".
- **No store yet** (a 409: not connected, or connected and never chatted) draws the top block at nothing
  remembered, with its button; the other tabs say "Nothing here yet" in one line and fetch nothing. Locked and
  restoring stores keep their one sentence.
- **Hidden until there's something:** "How it feels" shows once a memory carries a feeling, "Around the core" once
  the map has a memory; one alone takes the row. "Today" is left out on hosted (the top lists the newest), and the
  brain was already off there. A small row of number cards, the journal app's insight cards: "Day N" from the
  second lived day, "N new today" only when it says something the heading doesn't.
- **Nav:** Home · Memories · Settings (`/account`) · More (a `<details>`). On a phone the four pills wrap instead of
  scrolling sideways (which would clip More's list). (WARM3 listed only the tabs hosted shows under More; WARM3b
  lists them all, below.)
- **Preview:** `bun hosted/test/preview-dashboard.ts <dir>`: people through the real doors, playwright screenshots
  light/dark, phone (390) and desktop (1440), plus a memory's card and More opened.

## WALK3 (2026-12-03): the stranger's walk after WARM3 (ROADMAP's brief)

- **Check your email** names the address as typed (escaped, to the browser that typed it, the same whether a link
  went or not, §12), and has **Send again** (a quiet
  button posting the same `POST /login`: the per-IP and per-address hourly limits and EC1's cap apply unchanged; the
  where-from fields and the time zone ride along, since each ask is its own `login_links` row and the link pressed
  decides the sign-up) and **Wrong address?** (the form, `next` kept). Only the newest code works
  (`Accounts#useCode`), so the page after Send again says "use the newest one". An ask with an address refused for
  too many is no longer the bare "Too many tries" page: the check-your-email page, said plainly, the code box kept,
  no Send again (a reviewer's code form keeps the old message). The brief's "bring back the Next: connect… line"
  was dropped by the product lead (12-03): Mike's WARM2 one-line-a-page standard wins.
- **Review of #923.** A busy Send again (its ask may be refused, writing a dead row that is then the browser's
  newest, so no code works) is answered without the code box: "If a new link to x is on its way, use it. Your first
  email's link still works too." (links are tokens of their own). The same page for every address, since busy is
  per request. Tried first and reverted: `useCode` preferring a live row. That is an enumeration oracle (ask for
  your own address, then a victim's: your code works only if the victim's ask was refused); `walk3.test` keeps
  the probe as a regression test, and `useCode` stays plain newest-first. Send
  again carries a typed invite code (hidden field); Wrong address? opens the invite field (`invite=1`), never the
  code in a URL. A first ask refused for too many says "Try again in an hour", not "use the newest one".
- **Home.** `landing()` (WARM2) already sent sign-ins, `/` and `/login` to the dashboard once connected, to `/account`
  before. What was missing was the way between them: `page({ nav })` puts Home · Settings at the header's right on
  both account pages (it replaces the connected page's "← Your dashboard"); the dashboard's nav already had Settings.
  The not-connected dashboard drew the right warm step but its first call, `/api/meta`, was a 409 a browser logs in
  red: `meta` alone now answers `{ empty: true }` (200) for a store never opened, and `app.js` takes the same
  no-store path for it (the 409 is still understood; the other views keep it).
- **404.** `web.ts#notFoundRoute`, last in `createApp`'s routes: GET/HEAD whose Accept names `text/html` (a
  browser's navigation) gets a page with the fox and "Take me home" (to `/`, which routes by state); nothing of the
  address is said back. `/mcp`, `/mcp/…`, `/.well-known/…`, other methods and any client that didn't ask for HTML
  fall through to server.ts's plain line, unchanged. Under `/dashboard/` a signed-in person's unknown page gets the
  same page; a file fetch stays JSON.
- **Wizard step** in localStorage (`cp-wiz-setup`, `cp-wiz-chatgpt`; per account since ONB 4, 12-16: `cp-wiz-setup:<who>`, `who` 12 hex of sha256(person id)), clamped, for wizards outside
  `#connect-another`; the connected page's copies clear it. The tab already rides in the hash.
- **The wordmark** links to https://counterparts.ai on every app page (and on the hosted dashboard, by `app.js`,
  hosted only). web.test's "loads nothing" check takes that one link out before looking for URLs.
- **The connector address** is `white-space:pre` in its box; under 560px wide its Copy button moves under the box so
  the whole address fits at 390 (measured in chromium: 314 of 314 px), and narrower (320) the line scrolls sideways
  rather than break. The instructions box keeps wrapping.

## WARM3b (2026-12-03): the home's follow-ups

- **No button, no hint.** "Try asking…" goes with "Open Claude": an AI we don't know (`other`) or no tag shows
  neither, so the hint never hangs alone.
- **Each thread once, its current version** (`views/today.ts#newestWritten`). A `remember` with `updates` settles
  `changed` by default: the older memory stays LIVE (faded) and the newer holds over it, so both were "newest".
  A memory some live memory holds over (any settled pair; a dream merge's originals settle the same way, by the
  same rule, though only `changed` is tested) is skipped, unless that holder is archived or on a hold; two ids that
  resolve to one head are listed once by the head's id; and the list fills to three from the rest. The local
  home's `newest` (same function) dedupes too; its "Today" lines don't (not asked). The count N is unchanged (it is
  the memories list's live count, and the older one is still there, faded): "See all 6" with five threads.
- **The hosted overview computes only what the warm home draws** (`views/overview.ts#homeView`, picked by
  `DashboardHost.home`): hero, newest, feelings, map, one walk of the live rows. `bun hosted/test/bench-dashboard.ts`
  seeds 10,000 memories (mostly facts, people, places; spread over 120 days; one in 25 felt; one in 30 updated) and
  times each view as the door serves it (one observer handle per request; bun on the laptop, median of 5):
  `/api/overview` 1,578 ms as the whole view (what hosted served before), 641 ms as `homeView`; `/api/meta` 3 ms;
  `/api/activity?sinceSeq=0` 25 ms. What's left is the self map's (`self.enumerate` ~300 ms, `coreCandidates`
  ~100-200 ms), shared with the Self tab. Not a cache: nothing is kept between requests. The local home still gets
  the whole view.
- **The pulse no longer re-reads the home on an unmoved store.** The 60 s pulse asks `/api/activity` and
  `/api/meta` and re-reads the overview only when the store moved (`shell/pulse.js`), but hosted's pulse started
  from `lastSeq` 0 (only the flow tab, never drawn on hosted, set it), so its first tick took every event as news
  and computed the overview again. `/api/meta` now carries `lastSeq` and boot starts there. Playwright (preview):
  `/api/overview` asked once at load and 0 more after a pulse (1 more without the fix).
- **The first-chat page re-checks** (`app.js#untilTheFirstChat`, from WALK3's `noStoreYet`): `/api/meta` again on
  focus, when the tab comes back into view, and on the 60 s pulse while shown, never while hidden; a meta that is
  not `{ empty: true }` (nor a 409) means the first chat happened and the page reloads, as the home. With no store
  the door answers from a file check.
- **Not connected, no store: Home and Settings only.** Memories and More are hidden (each would only say "Nothing
  here yet"); a `#memories` link lands on Home. Connected and waiting for a first chat, they stay. Hiding was the
  simpler of the two (no second copy of the Connect step).
- **More lists every other page**: Subjects, Self, Flow, Health; the ones hosted doesn't show yet say so in their
  one line (`shell/pages.js#notHere`), also with no store yet.

## PLG1 (2026-12-03): the hooks key, piece 1 of the Claude plugin

- **A table of its own in the accounts database, not an OAuth grant.** The design (thin-client §2.1b) wanted a
  device key "scoped to the hooks door and `/mcp`"; the 12-01 direction keeps `/mcp` OAuth-only (§17), so this key
  is the door's alone. Making it an OAuth grant would have put it in `authenticate`'s path; a separate table and a
  separate check (`HooksKeys.caller`) that only the door calls keeps "a key opens nothing else" true by
  construction. The shapes don't add a second wall: `server.ts#bearer` allows `_`, so a key reaches
  `authenticate`, which refuses it (no grant). The review of 12-03 caught an earlier draft claiming otherwise.
- **Five live keys** is a guess: one per plugin download or device, plus room to rotate. Loose first.
- **Revoked with the account's connections**, in the one helper (`app.ts#revokeAll`) every lock path already ran.
  Keys first: the OAuth revoke can throw (its own database); the keys' is a local write in the same file as the
  person's state. The operator's `reviewer revoke` (`main.ts`) runs outside the app and calls the OAuth store
  directly, so it revokes the keys itself; the review of 12-03 found it missing (`test/dir1.test.ts`).
- **"Last used" to within ten minutes**: a hook may call on every prompt later (footnotes); one write per key per
  ten minutes keeps Litestream quiet, as `touchGrant` does for connections.
- **The page is minimal on purpose** (a list, a label box, a button, the key once with a Copy button), and the
  words say "(test)": it's behind `HOSTED_HOOKS_DOOR`, for Mike and the spike, not for people yet. The per-user
  plugin download with the key inside (brief, phase 1) waited on Mike's word; he gave it 12-04 (PLG1-Q1, below).

## PLG1 (2026-12-03): the hooks door, wake only

- **Why the wake isn't `server.call("wake")`.** `wake` claims as it composes (reminders, the meeting offer, the
  night's day, still-open raises), on the stated ground that a tool result is certain delivery. A hook's answer
  isn't: it can miss its deadline or be dropped. So `McpServer#hookWake` composes the same wake with every
  "shown" mark held as a closure, and the door keeps those under a random id until the ack. A transaction around
  the compose can't span two requests (and the session registry is files), so that wasn't an option.
- **The minimal ack.** In memory only: no schema, no table. A restart, the TTL (30 min), or the store's handle
  closing and reopening (its closures belong to the old server, checked by identity) all fail the same safe way:
  nothing marked, shown again. Who acks: the plugin, once the wake reached the model (its Stop hook after the
  first reply fires on web, 12-01 RESULT 1; or the next prompt). The ack carries the id only, never a reply.
- **The night line under deferral** is the one place the claim was also the race guard (`dream_asks`: of two
  chats, one is told). Held to the ack, two chats opened inside that window can both be told; the dream's own
  latch (a dream begun today) lets one run. Claiming at compose instead would lose the night for the day on
  every dropped wake under `ask` (an `offered` claim isn't re-offered unless a run was left behind:
  `Dreams#mayStartAgain`). The first is the smaller harm.
- **The share and the write-up pointer are left out** of the hook's wake: each is a claim that builds its words
  (`carryLine`, `deliverWriteUpAsk`), so there's no read to show first. They stay due for the connector's `wake`.
  Splitting them is a follow-up if the hook wake becomes the only wake (INTERFACE-GAPS). The security review of
  12-03 caught the first lead line telling the model never to call `wake`, which stranded both: now two peeks
  (reads only, no carry, prune, claim or event) say whether either may be waiting, and the line drops that
  sentence then. The pointer's peek stops at "something is owed" and errs toward yes.
- **The deadline** is checked where the wait is: the call's turn in the store's queue. The compose itself is
  synchronous; its last measured time (halved toward each new one) is the estimate. The clock is monotonic
  (`performance.now`), never the hook's. The review of 12-03 found the estimate could stick: it moved only
  after a compose, so one compose at or over the budget made every later wake a drop before composing, until a
  restart. Now each such drop halves it, it is capped at a quarter of the longest budget, and the store's
  close forgets it (`test/plg1-hooks-door.test.ts` makes a compose look 20 s long and sees a wake served
  within three calls).
- **Held wakes go with their store's handle** (`hooksDoor().forget`, told by `Tenants`' `tenant.close` through a
  late-bound hook in `app.ts`, since the door is made after the tenants). A held wake pins its `McpServer` in
  its closures, so dropping at the close is what frees it; the identity check at the ack stays as a backstop.
  The hold happens inside the queued call, so a close (which drains the queue first) always finds it.
- **In flight until the work is done.** The first build also gave a place back when the socket closed; a caller
  that hangs up has still queued its wake, so that let a loop of hang-ups stack the store's queue past the
  limit. Only the call's `finally` gives it back now.
- **An ack's failure isn't retryable** (its id is taken first, so two acks can't both commit), so its words say
  the wake shows again next time instead of "try again", and carry no `Retry-After`. Refusals before the id is
  taken (the gate's 401/429) keep theirs.
- **The answer is the hook's output as is** (`hookSpecificOutput`), with the id and version in headers: the
  spike hasn't said yet whether node runs in the sandbox, and `sh` can't JSON-escape 9 KB safely, so the door
  does it. The headers keep the body exactly what Claude Code reads.
- **A body over the cap is read to its end** before the 413: leaving `for await` early destroys the request,
  and under bun the answer then never arrives (an empty 200, seen in the first test run).

## PLG1 (2026-12-03): the cloud plugin, wake only

- **`sh` + `curl`, no node**, until the spike says node runs in the sandbox (`~/counterparts-notes`, plg1-spike).
  The door answers in the hook's own shape, so the script never builds or escapes JSON except its one fixed
  fallback line.
- **State per session in `$TMPDIR/counterparts-cloud-<uid>/`** (0700): `woke` / `told` / `owed` /
  `owed-nokey` / `owed-badkey`, and the pending ack id. The security review of 12-03 found the first build used a
  shared fixed path made with `mkdir -p` (another user could pre-make it, or a symlink there), kept the fallback's
  note in the state file and printed it back into the hook's JSON, and sent the ack file's digits as found. Now:
  the directory is the user's own by uid, used only if it is a real directory this user owns (`-O`, which dash
  and bash both have; `mktemp -d` can't work, since the state must outlive one hook run); the state is fixed
  tokens mapped to fixed words; the ack id must be exactly 32 hex; the session id that names the files is
  `[A-Za-z0-9_-]`, at most 128. Anything else and the hook does nothing, the connector still there. 12-01 RESULT 1: files in /tmp survived across a web chat's SessionEnd and its next prompt, and a resumed
  chat runs UserPromptSubmit with no new SessionStart, so a flag by session id is what "first prompt" means here.
- **The ack is on Stop** (it fires on web, RESULT 1), and on the next prompt as a backstop. Both send only the id.
- **"Short acknowledgement"** is a fixed list of words up to 24 characters ("ok", "thanks", "got it", …), from
  RESULT 6: a connector call on "Ok thanks" cost a round trip and bought nothing. Anything else is substantive.
- **The download was gated twice** (its switch, and the image not carrying `hosted/plugin`), so turning it on in
  production was a deliberate Dockerfile change as well as an env one, after Mike's word. The key is issued before
  the zip is built; if the build throws, the key is revoked, so no live key exists that nobody holds.
- **PLG1-Q1 (2026-12-04, Mike's yes):** the image copies `hosted/plugin` (and `Dockerfile.dockerignore` lets it
  into the context), and the env turns it on: `HOSTED_HOOKS_PLUGIN_DOWNLOAD=1` (everyone) or
  `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY` (an allowlist, for Mike's live check first). The list fails closed: an
  entry that is neither a plausible email nor a 32-hex person id is dropped, a list left with none offers it to
  nobody, and an account with no email matches only by id. The person's email is read at each request, not at
  start. The tests run the switch from the env through `hooksEnv` into `createApp` and the account page.
- **Tested against a local door** (`test/plg1-cloud-plugin.test.ts`): the script run as a hook (async spawn, so
  the door in the same process can answer), a closed port for "unreachable", a local 200-with-HTML server for the
  captive portal, and the downloaded zip unpacked and run with no key in the environment.

## UP1 (2026-12-03): a local memory moved in, after the #939 security review

- **The file is rebuilt, never adopted.** The first build checked the upload with `counterparts import`'s checks,
  dropped its triggers and views, and opened it as a store. The review showed that a file's own indexes survived
  into the live store: an expression index cost 1.5 s and about 1 GB per write on the shared loop. Now a fresh
  store is made from our DDL, the upload is ATTACHed read-only, and only our columns of our tables are copied out
  (`move-in-stage.ts`). Older or newer formats are refused rather than migrated, because migrating in place would
  run against the file's schema, and copying into today's tables would skip the migrations' data steps.
- **`quick_check` never runs on the upload**, because it evaluates the file's own index expressions. It runs on
  the rebuilt database. The read of the upload uses `NOT INDEXED`, so no index of the file's is consulted, and
  `table_xinfo` refuses a known column that is generated (it would compute on every read).
- **M3, measured 2026-12-03 on a Mac (Node 24.22).** `rebuildCache` on a 101.6 MB store (25,000 memories of
  about 1.8 KB each) took **21.4 s** with no embedder. On a 20.6 MB store with the static embedder (hosted's), it
  took 4.3 s after a 0.9 s open. So it is about 0.2 s per MB either way. That is far too long for the server's
  one loop, so staging builds the word index and vectors in the child, in the staged store's `cache/`, and the
  swap moves that folder into place. The restored marker is written first and removed only once the cache has
  followed. The first open then rebuilds nothing.
- **The shipped path at that size, measured the same day.** The same 101.6 MB store (10.6 MB gzipped) went through
  `moveUpExport` and then the child, with the static embedder: **41.6 s** end to end. The 768 MB heap limit wasn't
  reached. Scratch peaked at **410 MB**: the inflated file, the staged store, the copy's WAL and the cache. So the
  free-space check asks for five times the cap per body arriving, and the child's timeout is 5 minutes. Opening the
  staged store as a tenant does, with the same embedder, took **5 ms**. The embedder verdict was `match`, and all
  25,001 vectors were kept, none rebuilt.
- **Why a child and not a worker thread.** `hard_heap_limit` is process-wide, and staging also wants its own
  timeout and an environment without the server's keys. The child is spawned the way the tenants' workers are
  (`scriptArgs`). An image-layout copy (package.json, src, docs/manual.md, hosted/src) ran it under Node 24 with
  the static embedder, and it wrote vectors.
- **Ids are checked where a writer's shape is certain.** These are a memory's id, kind, type, band, source,
  subject kind and birth route; the memory ids in versions, edges, feelings, traits, prospective, tags, subjects
  and cue edges; and the ids of nights, feelings and traits. Looser columns were left out, so a real store isn't
  refused on a guess. What a path is built from is checked again at the writer (`paths.ts#isPathSegment`).
- **The drill's 500 (2026-12-04, `drill.sh --local` at ecbc20db, step 14).** The upload into a starter-only store
  answered 500 with no log line and no audit row. The swap checked the old database's write-ahead file for
  frames right after closing the server's handle, BEFORE the sidecar pause, and refused if it had any. Under
  real Litestream it always has them. Litestream keeps its own connection with a read open on every database it
  replicates, so the server's close isn't the last close and SQLite neither checkpoints nor deletes the file.
  Measured in the drill container: with the server's handle closed, only Litestream held the store's files, its
  `-wal` was 24,752 bytes, and `PRAGMA wal_checkpoint(PASSIVE)` answered busy 0, log 1, checkpointed 0 (the read
  pins the frame). The tests missed it because their stand-in sidecar holds nothing, so the server's close was
  the last one. Now the write-ahead file is folded in and emptied after the pause and the replica's drop
  (`settleWal`: a `TRUNCATE` checkpoint that must not come back busy, then an empty file). A test's stand-in
  sidecar now holds a connection with a read open while the store is in its configuration, and lets go when it
  leaves (`up1-move-in.test.ts`, "the drill's 500"). It answers 500 on the old code.
- **Every 500 now says where.** That refusal was a bare `refuse(500)`, and the other 500s logged a bare
  `store.import.failed store=<tag>`. Each failure now writes one event and one audit row,
  `stage=<step> error=<class>`. The stage is a word of ours (`close`, `pause`, `drop`, `wal`, `swap`, ...), and
  the class is the thrown value's `code` or name (`EACCES`, `TypeError`), never its message. The line is
  `[hosted] store.import.failed storeTag=<16 hex> stage=wal error=busy: ...`. `app.ts` used to drop the refusal's
  detail on the way to the log; it carries it now. `precheck` no longer throws: a failure there is a 500 with
  `stage=precheck`.

## PLG1-F (2026-12-03): the spike's follow-ups

- **The cap is 9,000 bytes of the whole answer**, not of the wake alone. The spike (claude.ai web, 12-03): a 9,058-B
  hook output arrived whole; a 14.7 KB one became a 2 KB preview and a file pointer (Claude Code's ~10,000-character
  field cap, `config.ts#HOST_OUTPUT_CHARS`). Bytes of the JSON as printed, so escapes and non-ASCII only make it
  safer, with the margin the spike asked for. The fit lives in `chat-wake.ts` and runs inside `hookWake`, not in the
  door, because a mark has to go with what it marks (`src/adapters/mcp/NOTES.md`, `fitBytes`). On a store with a
  real page the fit is the common path: a wake published at 9,000 B plus the session line, the clock, the lead and
  the JSON is over. The `mcp.wake` event's `trimmed` and `cut` count it.
- **The page's head outlasts "Still open"**, as the brief ordered (the lead and the clock, what's due, the page's
  head, then the rest). The lines after the page (the recent days, Last here, hints) go first, then the page's
  end, before "Still open"; "Coming up" is the last to go. The notices are never trimmed: a few short lines, and
  the held-deletes count is the person's undo window. A loose first order; the event fields would show it wrong.
- **The plugin's own cap is 9,500 bytes**, at or above the door's and under Claude Code's. `sh` can't cut JSON
  safely, so an answer over it isn't printed at all: the fallback line asks for the connector, and nothing is
  acknowledged, so nothing is marked. It is for a door that didn't fit (an older one, or a bug), not a path in use.
- **The wake stays on UserPromptSubmit.** Step 5 of the spike: on web, SessionStart and the first UserPromptSubmit
  fire in the same second, prompt logged first; SessionStart runs lazily at the first prompt, and its context
  arrives a turn late (the LARK-START-12 marker showed on the second turn, as on 12-01). The plugin has no
  SessionStart hook and sends `event: "UserPromptSubmit"` only; the door still accepts `SessionStart`.
- **Phase 2 idea only, not built:** after ~18 minutes idle the spike saw a second SessionStart (a resume) whose input
  adds `prompt_cache_likely_expired`, `seconds_since_last_response`, `context_tokens` and
  `estimated_cache_write_usd`. A plugin could re-wake there after a long gap (a new day, a night since). It would
  land a turn late on web too, so it would want the same "next prompt" delivery.
- **Privacy, tested where it leaves.** The hook input carries `prompt` (UserPromptSubmit), `last_assistant_message`
  (Stop) and `transcript_path`. A stand-in door records each request's address, headers and body whole; with
  markers in all three (quotes, a backslash and `$(…)` in them), every request is one of the two fixed bodies and
  none carries a marker. The door's unknown-field refusal stays the second wall.
- **The mid-body hang-up (review low a) didn't reproduce**: a partial body then a destroyed socket freed the place
  on bun 1.3.10 and Node 24 before any change (read from the code, not run: Node ends the read with an error,
  which the old path would have told `onError` as a 500).
  The read now also settles on the request's `close` or `aborted` before its `end`, answers nothing, and isn't an
  error. A body that stalls with its socket open is still bounded by the server's `requestTimeout` (300 s) on
  Node, which production runs; only the key's own person is held up meanwhile.
- **The open lead (review low b)**: it said nothing about `wake`, which left the connector's own "call wake first"
  to decide. It now says what `wake` is for here (a morning share or a write-up note), to call it once, and when:
  at the start of the next reply, never before the first is done, keeping the hook's session for the other tools.
  The security review of #938 found the first wording let the call come during turn 1, before the ack: a second
  session, the night line and today's reminders told again, and "use the session below" contradicted. The `wake`
  tool can't take an existing session (each call starts one, `CLAUDE_AI_WAKE`'s privileges), so the timing is the
  fix: after the Stop hook's ack those are marked, and the later `wake` carries only what is still due (the share,
  the pointer, what the schedule lets through). Its own session id goes unused. Not measured live; a second
  session from one chat shows as two `mcp.wake` events for one person, a turn apart.
- **`test -O` (review low c)**: the brief called it a curl option; it is the ownership test on the state directory.
  A `test` without `-O` exits 2, and the old `||` chain read that as "owned", so the check failed open. Now the
  numeric owner from `ls -ldn` (POSIX) must be `id -u` in every shell, and `-O` answering 1 also refuses.
- **The orphan key's revoke (review low d)**: a revoke that throws after a failed zip is told to `onError` by
  itself; the zip's error is the one rethrown, so the log names what actually failed.
- **The security review of #938, F1 (medium):** `wake.sh` never read curl's exit status. A timeout mid-body exits 28
  and still prints the 200 it got, and the half body passed the prefix check: broken JSON printed, `woke` written,
  the ack saved, and Stop then committed marks for text the model never saw. Now a failed curl is code `000`, and
  the body must also end as hook output does (`}}`) and match its Content-Length. A stand-in that sends the
  headers and part of the body, then stalls (and one that closes early), sees the fallback line, no `woke`, no
  ack. Also from it: `-q` first on both curl calls (no `~/.curlrc`), an unreadable size counts as over the cap,
  and a lane heading inside the page's span is the lane in a fit.

## ACC2 (2026-12-04): "Use a different email" on the Allow page, and connection names

- **What Mike hit (12-04 10:44):** the Allow page said "Signed in as" a test account left in his browser; "Not you?"
  was a link to `/account`, still signed in, and the claude.ai connect was gone. Now it is a third answer of the
  Allow form: sign out, then the sign-in form with this Allow page as `next` (the same return-to a first connect
  already used: a signed-out Allow page sends anyone to `/login?next=/oauth/allow/<uid>`), then back on the same
  Allow page. Nothing new is minted for the way back: the pending sign-in's uid is the binding, the library's
  interaction cookie keeps it to this browser, and it ends when the sign-in does.
- **A bug under it, older than ACC2:** after someone's Allow finished in a browser, the library kept its own login
  for them (24 h). A later sign-in in that browser answered by someone else (sign out, another person signs in,
  Allow) reached the library's resume with a different account, which form-posts to its logout confirmation
  (`resume.js`) instead of handing back a code. `oauth.test.ts` had walked to that Allow page but never pressed it.
  `leaveLibraryLogin` does what the library's own branch does: drops the sign-in's copy of the login, then ends that
  login. The order matters: a sign-in whose copy names a login that is gone is refused (`provider.js#getInteraction`).
  With the fix switched off, the ACC2 test ends on the library's page; with it, the second person's code and token.
- **`safeNext` under `/oauth/` is now one shape**: `/oauth/allow/<uid>`, bare. It used to follow any `/oauth/…`
  path with its query, so a sign-in link could carry `next=/oauth/authorize?client_id=…&redirect_uri=…`. Not an open
  redirect by itself (the library checks the redirect URI against the client), but nothing needed it.
- **Gemini's name** follows counterparts-phone's relay rule (be36d11): `/r/` or `/a/` on the three hosts, no port,
  no user or password. Hosted still asks that the client call itself "Google" too; phone doesn't. Mike's row on
  12-04 did call itself Google, so why it didn't read "Gemini" isn't known from here: a relay URI under `/a/`, or a
  live image from before WARM2's naming, would each explain it.
- **Not done here:** a browser still signed in as A, with A's grant for the same CIMD app (claude.ai), gets a silent
  code for A's memory with no Allow page at all (`loadExistingGrant`): "Use a different email" can't help there, as
  no page is shown; signing out first is the way. The site's own copy of the steps (counterparts-site) is another
  repo's to change. ChatGPT's add clicks are unchanged: the 12-04 notes walked only a reconnect.
- **Known limits of `leaveLibraryLogin`:** it sees only a library login copied into the sign-in when the sign-in
  started. With two connects open in one browser, where one finishes as A and then the other is answered as B, the
  second still ends on the library's logout page (start again from the app). Ending the library login also makes any
  other connect pending in that browser, started while that login stood, read "Start again from your AI".
- **The sign-in form names the app only in the browser that switched** (a `cp_switch` cookie with the uid, an hour).
  At first it named the app for any `/login?next=/oauth/allow/<uid>&switch=1`: anyone can register an app with a name
  of their choosing, start a sign-in and send that address around, so our sign-in page would have shown their words.
- **Gemini's rule is stricter than phone's on purpose, for ROADMAP to decide:** hosted also wants the name "Google".
- **For ROADMAP:** ChatGPT's add step still says chatgpt.com/plugins and "+" (OpenAI's help article, 12-01); only the
  reconnect lines say Settings > Integrations > Plugins. Rewrite the add step after someone walks a fresh add.

## PL2 (2026-12-09): the claude.ai plugin for every account

- **The page's claude.ai words come from Mike's screenshots (12-09 11:04).** Plugins is its own item in claude.ai's
  left sidebar (claude.ai/plugins), not under Customize: Add (top right) > Upload plugin > drop the .zip > Upload.
  claude.ai warns "Only upload plugins you trust, because Anthropic doesn't control what they do."; the page quotes
  it, then says what this plugin does (fetches the wake with the key; sends none of your messages, true of wake.sh,
  which posts only v, event and budgetMs), so it reads as information rather than "click through".
- **Allowed websites: unverified whether it is required.** Mike's account already listed app.counterparts.ai when
  the 12-09 check passed, so the step says to check it's listed and add it if not, and doesn't say the plugin
  fails without it. Walk a fresh account without it before saying more.
- **The log lines go to stdout** (the brief), while every other `[hosted]` line goes to stderr. `acct=` is
  `storeTag`, so a revoked or wrong key's 401, or one for an account already pending deletion (`caller()` needs an active
  account), is `acct=none`, and can't be tied to a person
  from the line. No command maps a tag to an email yet; the RUNBOOK has a read-only one-liner, checked only
  against a synthetic table with control's column names.

## DIR3 (2026-12-15): prepared for the connectors directory

- **"Came through the site" is `signup_landing` set** (`directory-arrival.ts`). The site sends `land` on every link
  to /login and nothing else does; `r` can be any tagged link, and `referrer` can come from the browser's Referer
  (claude.ai's included) with no site visit. A site visit whose tab storage failed, and every account from before SA1
  (11-17), read as not through the site: harmless, the pointer is true for them too.
- **The Allow page's pointer replaces BACK1's line** for those sign-ups (they have no Counterparts page to go back to),
  only on a first connect from claude.ai (`connectionKind` "claude", not Claude Code). ChatGPT and Gemini keep BACK1's
  line whatever the sign-up (the pointers are claude.ai's). Links open in a new tab so the pending sign-in stays put.
- **The plugin line shows only when the account page would offer the download** (`app.ts#pluginOffered`: the same
  locks as `hooksPluginZip`), so it never points at a button that isn't there.
- **The welcome's lines need both: not through the site, and the sign-up made inside a claude.ai connect** (`next` is
  its Allow page; `oauth.ts#pendingClaudeAi`, read in `pages.ts#signIn`). A plain /login sign-up keeps WARM1's
  AI-neutral note. This breaks WARM1's one-link note for directory sign-ups only (the brief asked for both pointers);
  every other welcome is byte for byte as before (`dir3-directory-prep.test.ts`).
- **Not verified live:** whether claude.ai's directory connect arrives with any attribution at all (expected none),
  and whether a sign-up started inside claude.ai's Connect reaches /login with a Referer.

## DIR3b (2026-12-15): starters, the night's opening, payloads once, one meeting offer

- **A new account plants 7 starters, not 11** (`tenants.ts#startNewStore`, `plantTold(…, { factualOnly: true })`,
  `told.ts#GUIDANCE_TITLES`). `toldSet("hosted")` still has all 11: it's the words, not the plant, so an existing
  account keeps its 11 (no migration, set version still v3), a surface switch still pairs the sets row by row, and a
  move-in still brings a local store's 11 (switched to hosted words by EX1 at the next open, `mv1` test), so a
  moved-in account holds the four guidance notes. A new hosted export opened locally has 7 (the
  local four aren't added). Counts are read from rows, so a new account says "7 starter notes" wherever a count shows;
  MV1's 428 = 417 + 11 is a local store's move-in and doesn't change.
- **O14 ships OFF: `prompt` and `answer` are still sent twice.** The mechanism is built (`mcp/server.ts#resultOnce`,
  cut at the end of `call`): the field goes in the text alone, and `structuredContent` names it in `inText`. But it
  applies only to a client on `hosts.ts#TEXT_READING_CLIENTS`, which ships EMPTY.
  - **What fills the list:** a probe. A tool whose text and `structuredContent` carry different words, asked about in a
    real chat on claude.ai, ChatGPT and Gemini (the 11-02 widget-probe server is the template). A host whose model
    quotes the text's words gets its exact `clientInfo.name` added.
  - **Never on it:** Claude Code, which reads `structuredContent` alone (the 09-29 finding). The claude.ai scheduled
    routine connects as "claude-code" (2.1.318, 11-04 call log), so it never belongs on the list either.
  - **Ignored even for a listed name:** a call whose own connection doesn't name the client (unknown to the door, no
    id) keeps both copies. `clientName`, whoever initialized last, is never used for this.
  - **Bytes:** there's no `outputSchema`, so tools/list didn't move (30,842 B).
- **The first meeting is offered on one day on every claude.ai surface** (`onboarding.ts#HOSTED_MEET_OFFER_DAYS`,
  passed by a claude.ai lifecycle: hosted and the local claude.ai door, `serve-http.ts`). O11's opening line keys on the
  same host. Claude Code and Desktop are unchanged. Accounts already offered once don't get ONB1's second offer. The `meet` script read on a later day
  still has ONB1's repeat wording ("you offered this earlier…"), but only when someone asks for it.
- Tests: `hosted/test/dir3b-hosted.test.ts` covers, through /mcp, nothing cut with the list empty, and a client added
  to the list getting the cut. `test/dir3b-local-unchanged.test.ts` covers Claude Code and Desktop. When a field was
  sent once, the hosted test helper `tool` reads it from the text. The local tests still read `structuredContent`
  directly, so a cut on a local door would fail them.

## DEMO D1 (2026-12-15): the /try/ demo's hosted core

- **A fresh store's wake carries no memories.** The first build fed the engine's `wake` into a new conversation and
  the opener knew nothing: on hosted a wake is the bundle the last boundary published ("No briefing has been composed
  yet"), and the demo runs no `session_end`. With an assembled wake (`wakeBudgetFor`, per store) it is the self, the
  "coming up" and the "still open", but still not "what they told me an hour ago". So the demo adds the memories its
  panel shows, read live from the store (a deleted, held, archived or replaced one is left out), under "What you kept
  about them". It also drops the wake's "Where this folder stands" paragraph, which asks for a `session_end` handoff
  the demo doesn't offer. A host with `nights: "host"` drops it the same way.
- **Quiet wake.** The demo wakes with `night: true`: no night ask, no share, no first-meeting line, on a day-2 return
  as on day 1 (test). The app's `nights` setting stays as it is: a per-store nights setting is RES1's.
- **The quota is checked in the frame.** `limits.wrap` guards the `/mcp` door only, and the demo calls `server.call`
  in-process, so `Demo#engine` refuses a `remember` once the store's bytes pass the limit. The limit is 8 MB, not the
  plan's 2 MB, because the count includes the WAL: 0.6 MB after one turn and 1.6 MB after twelve remembers (test,
  printed), before SQLite folds the WAL back at about 4 MB.
- **Disk.** A store per visitor at about 1.5 MB, kept 14 days. The review (#1002) found the first round's claim that
  spend bounds it was wrong: a visitor who sends one cheap message makes a whole store, so a script could make the
  daily cap's worth of stores for cents. Now: 100 new visitors a day (14 days: about 2 GB at most), none while the
  volume has under 1 GB free (`DEMO_MIN_FREE_BYTES`, `statfs` as the alerts read it), and a store only after a first
  call's worth of spend is reserved (so a day at its cap makes none). The storage alert at 70% still stands behind it.
  (Update 12-17: the daily cap is 400 for launch, not 100. At the full rate it reaches the 1 GB free floor in about 6
  days. Lower it after launch week.)
  (Update 12-23: 100 again.)
- **Erase and a turn never overlap.** A visitor is held `busy` through a turn and through an erase: "Erase this now"
  answers 409 (still answering) during a turn, and the sweep leaves them to the next tick. Every store call also checks,
  before the open and again in the store's queue, that the store is still that visitor's live demo store: a forgotten
  visitor's store id is unknown to the accounts, and the tenants would make an unknown store anew. After an erase the
  demo file's WAL is folded and truncated.
- **14 days is real.** The sweep deletes every line older than 14 days whatever the visitor's last message says (a
  visitor who comes back every 13 days keeps a store, never an older transcript), and lines or kept rows whose visitor
  row is gone.
- **For D3 (the site):** render `reply`, `opener`, `lines[].text` and `kept[].text` as TEXT (textContent), never as
  HTML or Markdown, and make no links of them. A model's reply and a visitor's own words are untrusted.
- **The site's origin.** counterparts.ai serves the site; www.counterparts.ai answers 308 to it (checked 12-15), so
  `https://counterparts.ai` is the one origin the demo needs.
- **Session life.** The engine lets a chat's session go quiet 4 hours after its last tool call. The demo wakes a
  conversation again 3 hours after its wake or its last call (`DEMO_SESSION_FRESH_MS`); a remember 5 hours and a
  day later still lands (test).
- **Workers.** Each wake starts the store's worker (three spawns over one visitor's three
  wakes, test), as any claude.ai chat's does. The pool caps them at 2 at once.
- **Prices and effort.** Sonnet 5.5 at $2/$10 per MTok (cache reads $0.10), Haiku 5.5 at $0.10/$0.50, both from the
  claude-api skill's table cached 2026-11-03, not the live pricing page. Both run at `effort: "low"`, since Sonnet
  5.5 refuses disabled thinking. `max_tokens` 1500 covers thinking and reply together. A server-side fallback is
  priced as the model that answered.
- **Not verified against the live API:** no key on the machine it was built on. Everything here runs on a scripted model.


## DEMO D2 (2026-12-15): "Keep this one"

- **The sign-up page is the way in, not the demo.** The site's Keep sends the browser to `/login?r=demo&keep=1`, so
  the email cap, the per-address limits, the code box, Send again and the same-browser auto press all come as they
  are, and the page reads the same for every address (no account oracle). The demo only marks the visitor
  (`keeping`) and ties the sent link to them (`keep_links`, in `demo.sqlite`, by the login link's row id).
- **A sent link freezes the visitor.** Once the sign-up page has sent a link for a keep (within 30 minutes of
  Keep), turns and new conversations are refused for as long as that link lives, so no turn can be writing the store
  when it moves. A turn before any link is sent calls the keep off instead, so nobody is held for nothing. A busy
  visitor at the press is therefore one being erased; the move waits two seconds, then reads it gone.
- **The move checks itself.** Every row must be in the account's store before the demo is erased; if one is
  missing the page says "didn't come across" and the demo stays (no retry: the address now has an account).
- **Rows, not the file.** The move writes each still-live panel memory as a new row (`putMany`, same id, `isolate`)
  into the account's store: its words, title, dates (a yearly one stays yearly), feelings and the writer's
  marks; not its session, its other meta or the writer's scores of salience. Copying the store file would carry what else a demo store holds (its sessions, recall's traces). The
  moved rows are embedded by the account's worker as any new row is.
- **Only the chatting browser moves them (#1005 security review).** A visitor can steer the demo's model into
  writing "the owner said ..." rows; moved into a stranger's store, those would be a lasting prompt injection. So the
  move happens only when the press (link or code) carries the demo cookie of the visitor the link is tied to. A
  press from any other browser still signs up or in, leaves the demo as it was, and the account page says to finish
  in the browser they chatted in. The page and the email say so up front (the email's line goes on every link sent
  from a keeping browser, member or not, so it says nothing about who has an account).
- **The move finished later (#1005 round 3).** A press elsewhere that MADE the account records that account on the
  keep (`keep_later`, the demo's 14 days). A later sign-in to exactly that account, from the browser whose demo
  cookie is that visitor's, does the move with the same markings and erases the demo. Never into an account the keep
  didn't make; a sign-in to any other account moves nothing.
- **Moved rows never read as the owner's words.** `said_by = inferred`, `meta.movedFrom = "demo"`.
  `source` is kept as the demo's writer set it.
- **Importance is defaulted, not dropped (2026-12-22).** Until then nothing
  stood in for it: `putMany` writes a row as given, past `mint.ts` and the default it gives an unclaimed memory, so a
  moved row's strength was a third of its novelty. A corrected note is a near-copy of its old version, so it landed at 0%
  and would have been put away on lived day 14. Now each gets `defaultClaimFor` what it is about, marked
  `meta.claimedDefault` as at the ordinary door. The other scores start at their defaults.
- **Feelings come too, with their own moments** (2026-12-22; before, "How it feels" was empty after a Save). Each is no
  stronger than its word's default, so a "strong" one reads as ordinary, and a note about "me" brings none.
  `demo.ts#carryFeelings`.
- **Later, not carried yet:** daily, weekly and monthly repeats (such a date comes as the one date), `remind`, `unresolved`, `settlesWhen`, tags, and the link to an earlier version. A carried
  date without `remind` reads quiet.
- **An erase that fails after the copy** still reads "moved": the visitor's last message is dated to 0, so the next
  sweep finishes the erase.
- **A crash between the copy and the erase** leaves the memories in both: the account has them, and the demo is
  swept at 14 days as any.

## RES1a (2026-12-17): residents' core

- **The render diff** (`scripts/resident-copy.ts wake-diff`, a copy of take3c's `store-day37` snapshot against the
  trace's last `wake`, clock at 2026-11-04 10:00 Denver). Three steps, each measured:
  1. claude.ai's shape vs Claude Code's: `chatLanesFirst` moves "Coming up" and "Still open" above the page; the
     resident's wake doesn't (the seam).
  2. With claude.ai's place as its scope, "here" is a folder it never lived in: the handoff lane read "No handoff
     here" and "Still open" had 1 thread of 5. With its place set to the folder it lived in (`ResidentRow.place`),
     "Still open" had all 5.
  3. A `nights: "host"` store's wake leaves handoffs out (journal finding 18). A resident's keeps them; with that,
     the render had the same 11 elements and lanes, 7,036 bytes against 7,100.
  What still differs: the head tag's `store=` marker (the mod's), "Last said" (the transcript index), and the date
  wording of overdue and open items, which today's master writes for every host ("Was 10-31", "(updated 10-23)").
  The final `store.sqlite` is not like-for-like: it already holds the night that ran at day 38's start.
- **When is a night done?** A launch that the model doesn't follow is not a night. Done: the dream's `journal`
  written, or `begin` refused `nothing-new`, or a `decline`. The engine dreams once a day, so a night that stopped
  after its launch is tried again the next day.
- **Recall quiet after a chapter that repeats a memory word for word**: in a test, a chapter whose text was the
  memory's own kept that memory out of the next turn's recall. Engine behaviour, noted, not changed.


## RES1c (2026-12-17): a private chat with a resident

- **The dry run** (`scripts/resident-copy.ts chat`, a copy of take3c's `store-day37` snapshot made with `sqlite3
  'file:...?immutable=1' .backup`, its place set to the folder it lived in, starter notes kept), through the real
  doors on a local app with a SCRIPTED model (no key, no tokens): state 200 as Étienne with the panel filled (20
  recent memories, a 4,579-byte page, a last dream and reflection); a wrong token got the unknown path's 404 word for
  word; Étienne's message round-tripped with a recall; the first ask's frame began "You are Reel", its wake was
  Claude Code's shape (6,828 bytes; lanes Now, the head tag, Counterparts memory, Context, Who I am, Where this
  folder stands, Since, Still open); the with-line named Étienne and Mike; the message began `[From Étienne]`; the
  tools were remember, recall, delete_memory, self_page; Mike's message joined the same conversation; the close wrote
  up (session_end, a chapter) and the lines were gone. The source file's hash was the same after, with no -wal or
  -shm beside it; the copy was deleted. No real-model reply on a copy (plan v1.2): the first real conversation is in
  the store that moves.
- **The chat's text reaches no file.** A test sends a sentence the model doesn't keep, closes, and finds it in no
  file under the data root: the per-turn recall and the close keep no message text in the store.
- **One app timer, two switches.** The private chat's idle close runs on the 10-minute timer whatever
  `RESIDENT_SCHEDULE` says, because the page promises its lines go; nights and beats stay behind the switch.

## RES1e (2026-12-17): residents keep transcripts, once they agree

- **Where the lines live moved twice.** First, the store's own `spans/` (core's source a). Reading the store's other
  readers ruled that out: the worker's retention deletes spans 3 days after a write-up, and the wake's budget reserve,
  "Last said here", coverage, write-up debts and the crash gate all walk every scope. Next, a span buffer of its own
  beside the store. Mike then decided (12-17 16:54) that resident transcripts are backed up. Now they are a table in
  the store's own database, which Litestream already streams, read by core's search as a host's own source
  (`TranscriptWiring.extra`, absent everywhere else).
- **A span buffer keeps one copy of identical words per scope** (its content-hash dedup). A repeated "Yes." vanished
  until each line carried a repeat count. The table's key is (conversation, position), so nothing is lost, and the
  test stays.
- **The fence is the forget.** A forgotten conversation's folder is `off` in the diary's own scopes file
  (`hidden.json`, rewritten from the ledger before each search), so core's fence refuses it at every read with no core
  change. The erase deletes the rows with `secure_delete`; a test checks the words are in no tenant file after a
  checkpoint. It drops the search index whole too, since a deleted FTS row's words can linger in free pages.
- **Consent is enforced, not only shown.** A speaker whose page hasn't acked the notice since the switch went on has
  nothing kept. An early version marked them told when hosted sent the notice, but a page from before the deploy
  ignores it, and the page drops some 200 answers. The ack (`told: <since>`) is what counts.
- **Review round (12-17).**
  - The told check moved to the message's arrival: an ack from another tab while a message is answered keeps
    nothing of it.
  - A close cut by a restart is finished, never reopened, with one chapter (`closing_at`, `chapter_at`).
  - Off with earlier kept conversations keeps search and forget.
  - The erase folds the log itself (`foldWal`). Forgotten conversations are fenced for good, and rows a restore
    brings back are deleted again.
  - A reload records its new session and doesn't recount the day.
  - A user's line carries its own send time.
- **Still to measure (H5):** how long a deleted row really takes to leave R2. Timed on file replicas: within 18
  hours (the 2027-01-01 note at the end). R2's own lag is the RUNBOOK's "timed run on a test bucket".

## The code's box on the sign-in page (2026-12-22)

- **Why it was folded.** WARM2 hid the invite field, since most people have no code. The review of #916 brought it back
  mid-connect as a closed fold, because a directory reviewer arrives that way with a code.
- **Why it isn't now.** A reviewer had to open a fold about invites and then press "Email me a link" to be signed in
  with no email. The box is in view, named "Password or invite code", with its own "Continue".
- **Why "Email me a link" stays, first and primary.** One button reading "Continue" under both boxes says nothing about
  the email that is coming, and puts a password box between a newcomer and the button. Email, then its button, then a
  line, then the box: someone with no code is done before reaching it.
- **One form, two buttons.** Neither button has a name, so the server reads the same post from both, and from Enter.
  An empty box with "Continue" sends the link, as before. Plain `/login` has no box and is unchanged.
- **A code that didn't match.** "Check your email" adds "If you were given a password, it didn't match. Go back and check
  it.", the same for any address and any miss (unknown, expired, used up, another account's). A live invite gets no
  line. That does tell a live invite from a dead one, but only to someone holding the code, which is random and long.
- **What was typed isn't written back.** Send again carries the box's text only when it's a live invite: a box named
  "Password" will sometimes hold a real one.

## The briefing after a write (2026-12-22)

Measured on the author's laptop, Node 24, invented memories; a second chat's wake right after a save, in the shared
process (median of seven):

| memories | before | now |
| --- | --- | --- |
| 20 | 4 ms | 8 ms |
| 250 | 4 ms | 19 ms |
| 440 | 4 ms | 26 ms |
| 15,000 | 13 ms | 17 ms, with nothing rendered (within the noise) |

The hosted server is slower: the render alone took 7 and 8 ms at 20 memories, 34 and 31 at 250, 74 and 41 at 470 (the
medians of two runs, low priority). So the limit is 200, and the 250 and 440 rows above now take the stored bundle.

Rendering at the wake whatever the size would hold everyone up for about 0.67 s at 15,000. The worker does it in its own
process: about 0.35 s and 190 MB for a small store, 0.4 to 1.2 s and up to 270 MB at 15,000 (3.5 s and 410 MB for a store's
first run). A burst of saves costs one more such run, or none if another wake got there first. An unchanged store costs
two meta reads a call (0.02 ms).

## "Coming up" names what is ahead (2026-12-22)

- **What broke:** a plan 23 days off had no line of its own in the next chat's briefing; from three days before it was
  "Coming up: 1". Two rules made it so: the 10-16 "due today only", and the 3-day window nothing earlier enters.
- **Made at delivery, not in the bundle.** The worker writes the bundle in its own process and can lag a write; read at the
  wake, a plan that moved or was called off is gone at once, and the reader's own fence applies. The cost is the dated
  memories, not the store.
- **Bounded** (review of #1129): the stores share one process, and the first version read every dated plan in full, twice a
  wake (37 ms at 500, 400 at 5,000). Now the ids come off the date index and the nearest 100 ahead are read once
  (`COMING_UP_AHEAD.READ`); past them a count says "at least". The two recall handles list the nearest 20 ahead. What is
  due today or overdue is outside both.
- **Measured** on the author's laptop, bun, invented memories, the core alone (median of 15), the wake without and with it,
  then the replies of `coming up` and `still open`:

| dated plans | wake | `coming up` | `still open` |
| --- | --- | --- | --- |
| 20 | 0.5, 2.5 ms | 3.8 KB | 3.7 KB |
| 100 | 0.4, 7.8 ms | 4.0 KB | 3.7 KB |
| 500 | 0.4, 8.6 ms | 4.0 KB | 3.7 KB |
| 5,000 over 700 days | 1.0, 10.6 ms | 4.0 KB | 3.8 KB |
| 5,000 within 60 days | 1.0, 19 ms | 4.0 KB | 3.8 KB |

  The last row is the horizon reading each of the 250 in its own three-day window, which the bound doesn't touch: 5,000
  plans all in the next three days cost a wake 270 ms. A plan-by-plan bound there belongs in `Prospective#arrive`, beside
  what is due today and overdue, which must all be read; left until a store looks like that.
- **Not for a store with a wake budget** (the demo, a resident): those have the shaped wake, which names later items itself.
- **A month ("in April") is named too**, by its month, though it never enters the horizon.

## Clearing the write-ahead file (2027-01-02)

Erased words leave a store's rows at once, its file at the next fold, and the `-wal` beside it only if somebody sees to it:
once a `-wal` has begun again at its start (a new round), what lies after its last frame in use is old, and stays readable
on the disk until the file grows over it. `side-file.ts` decides when, `clear-file.ts` does it.

- **A large write that is taken back.** With `cache_size = 1` SQLite puts each page of an open transaction into the `-wal`
  at once, slot after slot from the last frame in use; then `ROLLBACK`. Nothing is committed, so no reader sees it, the
  backup sends none of it and the store's file doesn't grow. A direct overwrite with zeros tested safe too, but there a
  mistake in our arithmetic could have cost a write. Here it can only leave words behind.
- **Checked by reading the file.** Each row has a mark made for that run. It is done when the last slot the file had carries
  it, and no slot has an older round's salts. A count of pages would trust SQLite to spill as it does today.
- **Two looks, 25 s apart, that find the same round.** Litestream may be copying the round before: cut into there, that one
  copy is malformed (it takes another by itself). The first number was a minute, and that was wrong: with somebody saving
  all the time Litestream begins a round every 58 to 61 s, so two looks a minute apart never found the same one, and the words
  stayed for good. Every 25 to 28 s, two looks in a row always fall into one. The looks have a timer of their own for the
  same reason: the next save, or the ten-minute tick, comes too late for the second.
- **Emptying comes before overwriting**, in every look. On a `-wal` that is all folded and hasn't begun again, the large
  write would begin the round itself, and spoil a copy Litestream is making at that moment.
- **Reading comes before emptying.** A Litestream that has just started on a folded file keeps nobody from emptying it, and then
  takes a whole new copy of the store. So a file with nothing old in it is only read (15 ms for 60 MB), and left alone.
- **Never use Litestream's own stop and start for this** (its control socket). Stop, truncate, start looks like the clean
  answer and gave a backup that wouldn't open, or lacked rows, with nothing in its log: it goes on from where it thinks it was.
- **Never open and close the store's file or its `-shm` beside SQLite.** POSIX drops all of a process's locks on a file when
  any handle to it closes, so a server that reads the file to check it loses SQLite's locks on it. The `-wal` has no locks
  and may be read.
- **Also tried:** retrying the truncating checkpoint (Litestream's read is always there), `journal_size_limit` (only works
  for the connection that writes first in a round), `secure_delete` (pages, not old frames).

**How long it takes**, from the erase until the `-wal` has none of the words: the real code and timer, a real erase, the real
Litestream 0.5.17 on its default times, on a laptop. Ten runs, saving for one to three minutes before the erase too:

| a save every | seconds, each run | longest |
|---|---|---|
| 10 s | 52, 52, 53, 55, 56 | 56 s |
| 2 minutes | 53, 81, 81, 84, 108 | 108 s |

Thirteen earlier runs, where the saving began with the erase, took 53 to 56 s, and one 161 s: a save every two minutes, and the
next round began only 124 s after the erase. Each backup restored the same as the store, and no save failed.

**Six of fourteen runs before those never cleared it**, in the quarter hour they were watched. The laptop was very busy (load
about 60), the process was killed 4 s after it was asked for, before it had begun, and the next try was six hours off. So
now the process is started first, with nobody waiting for it (it gets 30 s), the store's queue is entered only when it says it
has begun, and the 4 s count from there; and a try that failed is made again after 1, 5, 15 and 60 minutes, and only then
every six hours. The ten runs above were on a quieter laptop, and before the start was moved out of the queue; the busy one
was not made again.

How long a save can be held up, on a laptop with Node 24.22.1, another process saving every 3 ms: the slowest save took 22 ms
with 5 MB to write over, 122 ms with 63 MB, 364 ms with 211 MB. The rebuild an erase does (`VACUUM`) held one 359 ms at 48 MB,
where the overwriting held it 121 ms. It stops itself after 2 s, and its process is killed 4 s after it was told to begin (one stopped dead: 4.0 s), which is the longest a person's own call can wait; a save from
another process waits 5 s, then fails. **Owed: one measurement of both on the server's own disk.**

After a start every store is noted at once. 500 of them, each with its file held open by a reader: half with words behind their
round took 85 s in all, one after the other, and the server's own thread was never held longer than 96 ms; with nothing behind
any, 29 s and 11 ms. A store with nothing of an older round is seen to be clear by reading, without a process.

- **The limit, 1 GB**, is above what Litestream lets a `-wal` grow to (about 500 MB), so in practice the 2 s are the limit. What
  was written over by then stays so, but the next try begins at the same place: on a disk too slow for it the words stay
  until the file is emptied or grown over, and the digest says so.
- **With a full disk** it still writes over what the file has; only the pages past its end fail. That counts as not done.
- **Killed in the middle:** 16 kills, 12 of them seen half done (and 14 of 14 by the reviewer): every copy of the files sound,
  with every row. The next try finishes.
- **Under load**, two writing processes, readers on old snapshots, Litestream 0.5.17, 50 s: 42 overwrites among 1,873 commits. No
  save failed, no reader's snapshot moved, and the restore was the same as the live store, at 21 points in between too.

**The whole way of an erase** (2027-01-02), with what #1231 and #1239 do, on a laptop with the real Litestream 0.5.17 and
file replicas. Counted from the erase, which comes 24 hours after the delete:

| | ten people's erases, live times |
|---|---|
| out of the store's own file | 19 to 54 s |
| out of the `-wal` | 18 to 83 s |
| the record says `complete` | 52 to 106 s |
| out of Litestream's own folder | 287 to 383 s |

- **Out of the backups**, with six hours sped up to 30 to 60 s, 46 erases, the server or Litestream restarted 137 times among them: after
  5.3 to 14.8 h (18 is what the settings allow). Each of the 46 ended at `complete`, and each restore had the store's rows.
- **A start with 68 stores:** ready after 0.05 to 0.5 s, all streaming after 4.0 to 4.7 s, every file clear after 29 s, or 116 s with 34
  erases due. No store was left out, and 68 of 68 restores had the same rows.
- **Known limit: one step of an erase grows with the store.** Alone on a laptop the longest was 26 ms at 10 memories, 68 ms at 1,000, 0.54 s
  at 8,000, and the server's thread does nothing else meanwhile. About half is the `VACUUM`, a third the look for words left in the
  index. It waited five seconds before this.

Bun on a Mac uses Apple's SQLite, which cuts the `-wal` where it begins again and leaves nothing to write over; under Bun on
Linux only the tests run it. Not shown: Litestream on Linux, power loss, a real R2 bucket, a store over 100 MB.

**Sync's log clears through the same looks** (2027-01-02). Words leave the log's rows by an erase, by the daily emptying and by
`sync-empty`; then `sync-copy.ts#reclaim` rebuilds the store's file, and if the `-wal` couldn't be emptied it says so (`beside`)
and the store is owed the looks above, like after an ordinary erase. `sync-empty` is a process of its own and does its own
looks. A large rebuild runs in a process too, but the store's turn waits for it, its start included.

## Backups that let go, and that never fall quietly behind (2027-01-01)

Two faults in what Litestream 0.5.17 does with our settings, both reproduced with the real program through the server's own
code (`LITESTREAM_REAL=<program>`, `test/fixtures/litestream-real.ts`: file replicas, nothing leaves the computer).

**Erased words could stay for good in the backup of an account that went quiet.**

- Litestream removes its small files only below a snapshot that it has itself removed, and it removes one only when there is
  a newer one. A database that doesn't change gets no new snapshot. So the last thing that happens in an account, an erase,
  could leave the files from just before it in place for as long as nobody came back.
- Shown with `scripts/backup-let-go.ts` (the server, its own configuration, every time divided by one number).
- The fix is a write that changes nothing, in each of the next snapshot intervals (`backup.ts#LET_GO_STEPS`). It is the
  header's `user_version` set to what it is: no row, no table, no schema change for another connection to read again.
- Owed by use, not by kind of erase. A store that is opened, closed or open at a tick owes three. The night's cuts run in a
  worker that can't reach the control database, and a list of erase paths would miss the next one added. The price is three
  small snapshots after each quiet spell, and about two a day for a store in daily use, which would mostly have had them.
- A start also owes them to any store with no row (erased before this build), and to one whose database isn't as the last
  clean stop left it (erased by a command, or by a build rolled back to). As it was left, not when it last changed:
  Litestream moves the file's time as it stops, so by the time alone every deploy owed every store three more full copies.
- The write goes through its own connection and never opens the store, so no day is lived, no night falls due, and no
  last-seen moves (a test compares every row).

**A restart of Litestream could leave a backup quietly behind.**

- After a restart it reads on from where it stopped in the `-wal`. If SQLite folded that file and began it again meanwhile,
  and the last piece it had read is still there past the new end, it goes on from the new beginning and misses what came
  between. The restored database had old rows, often with its integrity check still passing, so only a comparison of rows tells.
  The next snapshot mends it, but an hourly file made across the damage can bring the old rows back until the snapshot
  after: up to about 12 hours now, 24 before. Stopping and starting the server doesn't mend it.
- So every database gets one new full copy at the first start of this build, its `-wal` emptied before Litestream starts
  (`litestream.copied.json` remembers which, each only once it was really emptied). Litestream's own state agrees with a
  damaged copy, so there is nothing to tell one by. A `litestream.yml` without this build's line says an older build ran
  last, and every database is due again.
- `Backups.lookBeforeStart` runs right before every launch, whoever asks for it (a reload, a try after a crash): a folder
  listing and two small reads per database. One whose `-wal` began again is folded and emptied, and Litestream takes a full
  copy. An ordinary restart costs no full copy.
- A `-wal` that hasn't begun again is emptied too when all of it is folded with something in it unread: the next save would
  begin it again, and one save between the look and Litestream's first read was enough (111 of 161 rows old or missing).
- One that is held then (a reader, a worker's write) is left out of that start, logged as `backup.waits` (again every hour,
  `backup.back` when it ends; `/readyz` says `waits` and stays ready), and tried every 15 seconds. A backup that stopped for a moment and said so is better than one that went wrong without a word.
- Hosted connections fold the `-wal` at 4,000 pages (`wal.ts#STREAMED_WAL_PAGES`), after Litestream does at 1,000. That makes
  a new beginning between the look and Litestream's first read very unlikely. It isn't 0 (never): with backups off, a dead
  Litestream or a paused store, nothing else would fold the file, and it counts toward the person's quota. The local product
  keeps SQLite's own number.
- Not closed: the gap of a second or so between the look and Litestream's first read. In it a `-wal` would have to be folded
  whole and begun again: over 4,000 pages (16 MB) written, or a store closed while something else reads it, and then a save.

## An erase's files, written anew in a process of their own (2027-01-02)

The VACUUM of an erase was the last thing that held everybody: 0.3 s and 2 to 3 s at 30,000 memories. Why it can't go:
`src/core/store/NOTES.md`, same date, with the numbers. `src/rewrite.ts` has it done by the helper of `clear-file.ts`.

- **The database file first, at once; the index at a quiet moment.** Quiet is a minute without a call; after an hour it is
  done anyway, since a person who calls all day would otherwise keep deleted words in the file. A call gets in between.
- **The mark is read inside the held queue, before the writing begins.** Another erase meanwhile sets the row back
  (`rewriteOwed`), and `finishFiles` ends only what both marks cover.
- **Nothing is lost by a kill.** The `rewrites` row is written in the sweep's last turn. Killed before that, the store's own
  record still says what it waits for, and the next opening of the store says so (`eraseWaitsAt`). A VACUUM killed
  halfway leaves the file as it was.
- **Its own 4 s limit for the database file** is there for the worker, which isn't in the store's queue and waits five.
- **Backups**: one whole database per erase, as before. The clean-up of earlier leftovers adds one for each store where it
  found something, the first time it is opened with this build. Most stores are under 13 MB.
