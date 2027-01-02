# The hosted server: runbook

For `app.counterparts.ai`: the first deploy, the checks after it, restores, key rotation and rollback. The design is
in `DESIGN.md`, the guarantees in `hosted/CONTRACT.md`, what is still owed in `hosted/INTERFACE-GAPS.md`.

Written 2026-10-26 (OL2b). The first deploy to Railway and R2 was 2026-10-29: sections 2 to 5 are corrected from
it, and the steps it checked say VERIFIED. A step that hasn't been run yet says so.

Never paste a secret into a chat, a commit or an issue. Every value below goes into Railway's variables page, a
password manager, or (the recovery private key only) its paper copy, and nowhere else. **The recovery private key
never goes into Railway** at all: not a variable, not a file, not a log.

Since WB1 (2026-11-06, "Write-only backups" below) there is no KEK to make or keep: the server makes its own key on
the volume, and what leaves for R2 is sealed to a recovery key whose private half only you hold.

---

## 1. Before you start (about 10 minutes, any time)

1. **Make the recovery keypair** on your Mac, from `~/counterparts` (bun, or Node 24 with
   `--import ./src/adapters/node-hooks.mjs`):

   ```sh
   bun hosted/src/main.ts recovery-keygen
   ```

   It prints `HOSTED_RECOVERY_PUBKEY=…` (the public half, for Railway: public, fine in env), its `fingerprint`, and
   the PRIVATE key (one line, `cp-recovery:…`) to the terminal, once. It writes no file (a file on a synced or
   backed-up Desktop would be a third copy, and `rm -P` does nothing on macOS's disks).
   **Keep the private key offline in two places before you use it**: a password manager, as "Counterparts hosted
   recovery key", and a paper copy somewhere safe. **Without it, a lost volume can't be restored.** Then clear the
   terminal: Cmd-K clears Terminal.app's and iTerm2's scrollback, but not tmux's or screen's history (run it outside
   them), Warp maps Cmd-K to something else (use its "Clear blocks"), and iTerm2's session restore or a clipboard-history
   app may keep a copy (turn them off for this, or clear them after). Clear before quitting Terminal.app, which can
   restore a window's text. Check each copy (it reads the key from the prompt and doesn't show it; it must print the same
   fingerprint), and write the fingerprint beside both:

   ```sh
   bun hosted/src/main.ts recovery-fingerprint
   ```
2. **Generate the cookie keys** (these sign the OAuth library's cookies):

   ```sh
   openssl rand -base64 48
   ```

   Save it too. It is less precious: losing it only ends sign-ins that are in progress.
   The first key also derives the sign-in forms' CSRF key, so forms survive a redeploy. To rotate, put the new key
   first (comma-separated, newest first) and keep the old one after it for a while; each form open at that moment
   expires once ("This form expired"), which a reload fixes.
   The keys also seal the onboarding emails' "stop these emails" links (EM2): sealed with the first, opened with
   any key listed. A link keeps working while the key that sealed it stays in the list; drop a key and the links
   sealed under it stop working (the page asks them to reply instead). **Keep a rotated-out key in the list at
   least 8 days**, past the day-two reminder's whole window (sent within 7 days of sign-up), so every link in a
   recent email still works. Without COOKIE_KEYS `serve` sends no welcome or day-two email at all.
3. **Resend.** The sending domain (`counterparts.ai`) must be verified. You'll need an API key that can send only.

## 2. Railway (about 15 minutes)

1. Create a new project with one service, built **from this GitHub repo**.
   - Settings → Scale: a new service starts in **EU West**. Set the region to **US West**.
   - The builder: the easiest way is the variable `RAILWAY_DOCKERFILE_PATH=hosted/Dockerfile` (in step 3's table).
     Settings → Build then shows "Dockerfile, set via variable". The root directory stays the repo root.
     VERIFIED 2026-10-29.
   - Settings → Deploy:
     - healthcheck path `/livez`, never `/readyz` ("The healthcheck", below);
     - **one replica**: the rate limits live in memory, and the stores must have one writer.
   - Railway turns on **auto-deploy on every push to master**. Since 2026-11-04 (Mike) the service deploys from a
     branch of its own instead: Settings → Source, the branch is `hosted-live`, which the release process moves
     forward (`docs/RELEASING.md` §5, step 6). A merge to master no longer redeploys; a release, or an urgent fix
     moved to `hosted-live` on purpose, does. Before the switch, `hosted-live` is created once, by hand, at the live
     sha (the newest `success` deployment of `fabulous-recreation / production` on GitHub; the `content-beauty /
     production` rows there are another project), so the switch deploys nothing new. Railway's **"Wait for CI" stays
     off** for this service: it waits for a workflow run on a push to the deploy branch, `tests.yml` runs only on
     `master` and `release/**`, so with it on a `hosted-live` deploy waits forever (2026-11-04). The CI gate is step
     6's check that every run on the commit passed before `hosted-live` moves.
     A GitHub ruleset, "hosted-live: no force-push, no deletion" (id 26567959, active since 2026-11-04), blocks
     force-pushing and deleting `hosted-live`. The release's fast-forward push (`docs/RELEASING.md` §5, step 6) is
     unaffected: the ruleset sets no update rule.
     Railway stages a settings change (the branch, a disconnect) until **Deploy Changes** at the top of the project
     canvas is pressed; until then the old source stays live. On 2026-11-04 the switch sat staged and the next
     master merge still deployed, so press it, then check that a docs-only merge to master makes no new
     `fabulous-recreation / production` deployment.
   - Leave Railway's **Edge** section (CDN caching, edge rules, Under Attack Mode) off. Caching in front of sign-in
     pages and `/mcp` isn't something this server expects, and any of it could change the hops in section 5, step 3.
2. Add a **volume** to the service, mounted at `/data`, and set the variable `RAILWAY_RUN_UID=0` from the start.
   - Railway mounts volumes owned by root, and the image runs as the `node` user. Without it the first boot
     restart-loops on `[hosted] did not start: EACCES: permission denied, mkdir '/data/control'`. VERIFIED
     2026-10-29: that was the first boot, and `RAILWAY_RUN_UID=0` fixed it.
3. Add the **variables**. These are names only; the values come from step 1 and step 3 of this runbook.

   | name | value |
   |---|---|
   | `HOSTED_DATA_ROOT` | `/data` |
   | `PUBLIC_ORIGIN` | `https://app.counterparts.ai` |
   | `TRUST_PROXY` | `2`: the number of proxy hops in front. Railway adds an edge hop (section 5, step 3) |
   | `RESEND_API_KEY` | Resend's key |
   | `MAIL_FROM` | `Counterparts <memory@counterparts.ai>` |
   | `COOKIE_KEYS` | the cookie key from 1.2 |
   | `HOSTED_RECOVERY_PUBKEY` | the public key 1.1 printed (public: it can seal, never open) |
   | `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` (no bucket, no path) |
   | `R2_BUCKET` | the bucket's name |
   | `R2_ACCESS_KEY_ID` | the R2 token's access key id |
   | `R2_SECRET_ACCESS_KEY` | the R2 token's secret |
   | `LOG_FORWARDED_FOR` | `1`, **for the first deploy only** (section 5, step 3) |
   | `RAILWAY_RUN_UID` | `0` (step 2) |
   | `RAILWAY_DOCKERFILE_PATH` | `hosted/Dockerfile` (step 1) |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `60`, so Litestream's last sync finishes before a redeploy kills the old container (unverified; check Railway's current name for it) |
   | `HOSTED_COUNTS_TOKEN` | optional: the bearer token for `GET /ops/counts` ("The counts endpoint" below). `openssl rand -hex 32`; 24+ characters, no spaces. Unset: that path is a 404 |
   | `HOSTED_OPENAI_APPS_CHALLENGE` | optional: the token OpenAI gives when you verify the domain for ChatGPT's directory, answered at `/.well-known/openai-apps-challenge`. One token, no spaces. Unset or blank: that path is a 404 |
   | `HOSTED_FUNNEL_OURS` | optional: our own addresses the `funnel` command leaves out, comma-separated, `*` for any run of characters (Mike's and Katie's; the public ones are built in). Read by `funnel` and `mail`, and by the server at its start for the daily totals of sign-in links. Unset: only the built-in ones are left out, and `funnel` says so |
   | `HOSTED_ALERT_EMAIL` | optional: your address for the alerts ("Alerts to you" below). Unset: no alert is sent |
   | `HOSTED_STORAGE_ALERT_BYTES` | optional: the first storage alert at this many used bytes instead of 70% of the volume. Leave unset |
   | `DEMO_ANTHROPIC_API_KEY` | optional: the /try/ demo's own Anthropic key ("The /try/ demo" below). Unset or empty: the demo's doors answer "off" and no model is called |
   | `HOSTED_DEMO` | optional: `off` keeps the demo off whatever `demo on` says. Leave unset |
   | `HOSTED_DEMO_ORIGINS` | optional: browser origins the demo answers, comma-separated. Unset: `https://counterparts.ai` only |
   | `HOSTED_SYNC` | optional: `1` lets people's computers sync with their online memory. Unset: its paths are a 404 and no memory gains anything. Before turning it off after use, read "Two-way sync, switched off" below |
   | `HOSTED_HOOKS_DOOR` | optional: `1` turns on the hooks door (`/hooks/wake`) and the hooks keys on the account page, for the Claude plugin. Unset: both a 404 |
   | `HOSTED_HOOKS_PLUGIN_DOWNLOAD` | optional (for everyone since PL2): `1` puts "Download the plugin" on every account page (the claude.ai cloud plugin, zipped with a new hooks key inside, counted against the five). **Does nothing without `HOSTED_HOOKS_DOOR=1`**; the start logs a warning if it's set without it |
   | `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY` | optional: the same download for these accounts only, comma-separated emails (any case) or person ids, e.g. `you@example.com`. Set alone, or beside the one above (the list wins). Everyone else: no button, the form a 404. Also needs `HOSTED_HOOKS_DOOR=1`. A list naming no valid account offers it to nobody, with a warning |

   A malformed value in `HOSTED_COUNTS_TOKEN`, `HOSTED_OPENAI_APPS_CHALLENGE`, `HOSTED_ALERT_EMAIL`, `HOSTED_STORAGE_ALERT_BYTES` or `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY` never stops the server: the start logs `[hosted] warning: …` naming the
   variable, and that feature stays off. After setting them, look for that line in the deploy log.

   Don't set `PORT`: Railway sets it. Don't set `MAIL`, `BACKUPS`, `RESTORE_ON_BOOT` or `NEW_BUCKET`. Don't set
   `HOSTED_KEKS` (before WB1 the KEK lived here; a new server never needs it).

## 3. Cloudflare R2 (about 10 minutes)

1. Create a bucket, e.g. `counterparts-hosted`. Use automatic location.
2. **No bucket lock rules and no object lifecycle rules.** Above all, nothing on `keys/`. A delete has to be a
   delete: a locked or retained `keys/<store>.sealed` would keep a deleted person's key alive. (R2 keeps no object
   versions of its own, as of 2026-11-06, unverified on R2's current docs: check there is no versioning setting on
   the bucket, and leave it off if there is.)
3. Create an **API token**:
   - permission "Object Read & Write";
   - **scoped to this one bucket**;
   - no TTL, or a long one you'll remember to renew.

   It gives you an access key id and a secret, which go into Railway (2.3). The account id in the endpoint is on the
   R2 overview page.

## 4. DNS (5 minutes, then a wait)

`counterparts.ai`'s DNS is at **Namecheap**, not Cloudflare. R2 lives in a Cloudflare account, but it doesn't need
the domain on Cloudflare.

1. In Railway: service → Settings → Networking → Custom domain → `app.counterparts.ai`. It asks for **two records**:
   a CNAME and a TXT.
2. In Namecheap: Domain List → `counterparts.ai` → Advanced DNS. Add both, typing only the host part, because
   Namecheap appends the domain:

   | type | host | value |
   |---|---|---|
   | `CNAME` | `app` | `<id>.up.railway.app` (the target Railway shows) |
   | `TXT` | `_railway-verify.app` | `railway-verify=…` (the value Railway shows) |

   - Namecheap has no proxy toggle, so nothing adds a hop here.
   - VERIFIED 2026-10-29: both resolved within a minute. Railway issued the TLS certificate itself a few minutes
     after that.
   - If the DNS ever moves to Cloudflare, keep `app`'s proxy off (DNS only, grey cloud). With it on, Cloudflare adds
     another hop in front of Railway's, and `TRUST_PROXY` would be wrong (section 5, step 3).

## 5. First boot checks

1. **The deploy log** shows `[hosted] serving https://app.counterparts.ai on port …` and no `refused:` line. Every
   refusal names the variable it wants.
2. **Ready:**

   ```sh
   curl -s https://app.counterparts.ai/readyz
   ```

   Expect `{"ready":true,"checks":{"started":"ok","control":"ok","keys":"ok","backups":"ok"}}`. VERIFIED 2026-10-29:
   exactly that body.
   - `backups: "down"` means the Litestream child isn't running. Look in the log for its own lines.
     `sidecar.launch.failed code=<code>` there means it couldn't be started at all (`ENOENT` no such program, `EACCES`
     not allowed to run it, `EAGAIN` or `ENOMEM` no process or memory for it). The app works and nothing is backed up.
     It is tried again at most a minute apart, and `sidecar.start` says it runs. **Don't restart for it: a start without
     Litestream refuses.** `ENOENT` or `EACCES` is the image or `LITESTREAM_BIN`: deploy a build that has it.
   - `backups: "stale"` means the child runs, but nothing it sent has been seen landing in R2 for 30 minutes (G3:
     every 10 minutes the server LISTs `control/accounts.sqlite/` for a TXID above the last look's, then writes a
     heartbeat row for the next look to find). The log has `[hosted] backup.uploads.stale minutes=<n>
     reason=<code>` at each look while it lasts: `no-rise` (the LIST answers, nothing new: R2 refusing PUTs, a
     wrong token, a refused SSE-C key), `list-failed` (R2 didn't answer the LIST either), `heartbeat-failed` (the
     accounts database refused the write). Litestream's own `level=ERROR` lines say why. A restart doesn't fix it;
     the token or R2 does. `[hosted] backup.uploads.ok after=<n>` says it landed again.
   - A fresh boot can't read `stale` before 30 minutes (the clock starts with the sidecar), so a deploy passes the
     healthcheck even while that is still `/readyz`. After the deploy Railway keeps checking, and restarts the
     server when the check keeps failing: that is why the healthcheck path is `/livez` ("The healthcheck", below).
   - The body never holds an id or a key. If it ever does, that's a bug.
3. **The proxy's hops** (INTERFACE-GAPS §4). Find your own IP (`curl -s https://ifconfig.me`), then run the
   `/readyz` curl again. The log shows `[hosted] /readyz X-Forwarded-For: …`. `TRUST_PROXY` is the number of
   addresses in that line when you curl directly: the server takes that many from the end, so the entry it uses is
   yours, and nothing a client writes in front of it counts.
   - Found 2026-10-29: **your IP, then a Railway edge address** (`<your IP>, <Railway edge IP>`). That is two hops,
     so `TRUST_PROXY=2`. With `1`, every person would have shared the edge address's rate-limit bucket.
   - Keep doing this check after a change on Railway's side (or any proxy put in front): Railway could change its
     hops. Your IP alone would mean `1`; three addresses would mean `3`. If your IP isn't in the line at all, tell
     the coordinator before inviting anyone.
   - Then **delete `LOG_FORWARDED_FOR`** and redeploy.
4. **The bucket**: after a minute, R2's object browser shows `keys/control.sealed` (`keys/control.wrapped` before
   WB1) and `control/accounts.sqlite/…`. The deploy log has `backups: keys on this volume (keys/volume.kek); key
   objects sealed to recovery key <fingerprint>`: the fingerprint is the one beside your offline copies.
   VERIFIED 2026-10-29: the bucket showed `control/` and `keys/`.
5. **Litestream's own words**: the log has Litestream's start lines (`level=INFO msg=litestream version=…`, then
   `msg="initialized db"` and `msg="replicating to" … bucket=… endpoint=…` for each database), and no repeated
   `sidecar.backoff`. A sync that fails says so in its own `level=ERROR` or `level=WARN` lines (an R2 `403`, a refused
   SSE-C key). These lines reach the log since the build with `logging.stderr`: before it, Litestream wrote them to
   stdout, which the sidecar drops, so `/readyz` showed only that the process ran.

   **Expected, and not a failure: `level=WARN msg="timeout waiting for db initialization" … dbs="[…]"`**,
   about once a minute at `level=1` (and on their own schedules at levels 2, 3 and 9; several at once after a reload), naming one `…/store/counterparts.sqlite` for each store
   signed up and never opened. Such a store has no database file yet, so Litestream 0.5.17 can't learn its page size
   and its compaction monitor retries for 30 s and gives up on it, each round; every other database still compacts
   and uploads in that same round (the retries do cost R2 LIST requests: hosted/NOTES.md, 2026-11-30). The store stays in the configuration on purpose (backup.ts `config()`), so its first
   write is replicated without a reload: when the person first connects, the file appears and the path drops off
   the list. The count should match the stores signed up and never connected. **Don't follow the line's hint** ("try
   removing -litestream directory and restarting"): there is no such directory here, and removing a store's
   `litestream-meta/` costs it its replication position. It is worth a look only when the list names a store whose
   `/data/tenants/<id>/store/counterparts.sqlite` exists. Seen 2026-11-29/30: 7 named, all 7 never opened, no file,
   nothing in the bucket; the 9 opened stores' bucket TXIDs equal their local ones.

6. **Uploads land** (G3): 35 minutes or more after the deploy, the `/readyz` curl still says `backups: "ok"`, and the
   log has no `backup.uploads.stale` line. That is the real binary's TXID seen rising after a heartbeat; until this
   check passes once, the signal is proven only against the test stand-in (INTERFACE-GAPS §7).

## 6. Your invite, and you

1. Make an invite code, in the running container:

   ```sh
   railway ssh
   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts invite --note mike
   ```

   It prints one `cpi_…` code, once, and the time it expires. A code lasts 7 days; `--expires 30` gives it 30 (whole
   days, 1 to 365). A code made before this change was deployed has no expiry and stays valid until used. It needs the backup
   variables set, as `serve` does.
2. Open `https://app.counterparts.ai/login`, then enter your email and the code. The link comes by email: open it on
   any device and press **Sign in** (opening it alone signs nobody in; 11-25).
3. Your account page shows no connected apps yet.

### Opening spots (SU1, 2026-11-10)

**Since WARM2 (2026-12-03) sign-up never closes**: the spots only count, and the 80/95/100% alerts track them. A
new address signs up whatever the count; the hourly email cap (`spots emails M`, EC1) is the one brake. Setting the
total still matters for the alerts.

1. See where it stands, in the running container:

   ```sh
   railway ssh
   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts spots
   ```

   It prints `spots` (N, the accounts hosted takes in all), `people` (accounts that exist now, yours and invited ones
   included) and `left`.
2. Open some: `… hosted/src/main.ts spots set 10`. N counts everyone, so with 4 accounts, `spots set 10` opens 6. It
   takes effect at once (no restart); the site's count (`https://app.counterparts.ai/spots`) follows within 5 seconds.

   **The site shows a window, not N** (Mike, 2026-11-17). `/spots`'s `left` counts down within the next whole hundred
   above the people there are, never past N: with N = 500, 11 people show 89 left, 100 people show 100 left (of a
   window of 200), 499 show 1, and 500 show 0 and closed. `open` is always the real one (people < N), and only N
   gates sign-up; the alerts track N too. `spots` prints both on its `left:` line.
3. Open more later the same way (`spots set 15`). To close sign-up, `spots set 0`. Lowering N removes nobody: everyone
   with an account still signs in.

A spot is taken when someone clicks their emailed link, not when they ask for it, so a link nobody clicks holds
nothing. An account erased after a delete frees its spot; one waiting out its 24 hours still holds it.

**The hourly email cap** (EC1, 2026-11-10). While spots are open, anyone can make hosted email any address, so
sign-in asks are counted each clock hour, and once M are counted (100 unless you set it) new addresses wait. `spots`
shows it on its last line (`emails: 100 an hour while open (12 this hour)`, with `: reached` once it's hit). To
change it: `… hosted/src/main.ts spots emails 200` (0 to 100,000; at once, no restart; N stays as it is). Past the
cap, a new address with no invite code gets no email, and everyone who asks sees "Lots of people are signing up
right now. New to Counterparts? Try again in an hour." People with an account, and anyone with a live invite code,
still get their link. The count is kept in control, so a deploy doesn't reset it. While closed it does nothing. If
you see `reached` and the sign-ups look real, raise it; if they look like a flood, `spots set 0` and send invite
codes, which get through either way.

To count people, any time, beside the running server (counts only, safe to paste anywhere, your own account included): `railway ssh`, then `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts signups`.

To see how far each sign-up got (FUN1, 2026-12-03), also counts only and safe beside the running server:
`railway ssh "node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts funnel"` (`railway ssh` takes the command
as one quoted string). It reads `control/accounts.sqlite` and `control/oauth.sqlite` read-only and opens no one's
store. Per sign-up week it gives each person's deepest stage: **signed up** (nothing after), **opened** (the store was
opened once, no AI connected), **connected** (an AI allowed, by a connection now or its `oauth.allowed` event, and no
tool call), **used** (a tool call on record, the last over 7 days ago) and **used 7d**. Then how many of the used made
their last tool call on a later day than they signed up, and which AI the connected and used picked (claude.ai, Claude
Code, ChatGPT, Gemini, other; unknown when the connection and its event are both gone). A link asked for and never
used is in none of these: no account was made, and its row is erased a day after it expires.

At the end, **sign-in emails asked for, and used** (12-28), the last 14 UTC days, new people first: **asked** (addresses
sent a link that day, Send again not counted twice), **used** (signed in with one of that day's links or codes, even
after midnight), **emails** (every one sent) and **failed** (the mail service refused it). A low **used %** for new
people means they are lost before the first click: look for mail landing in spam. Day totals only, tied to no one. The
first day is a part day, and so is one with a `links.count.failed` line in the log. Our own addresses are left out as
they are counted, so a change to `HOSTED_FUNNEL_OURS` doesn't change past days, and `--include-ours` doesn't add them.

Last, where each sign-up came from (DIR1, 2026-12-20), approximate and from what control already keeps: **site** (the
site's landing page was recorded, kept since 2026-12-07), **conn claude** (no landing, and the first Allow was
claude.ai within an hour of the sign-up: Claude's directory, or a connector added before the account; the directory's
upper bound), **conn other** (the same from another AI), **none** (the rest). A **connected** count includes people
who pressed Allow and closed the page after it without its button (their `oauth.allowed` event stays; nothing works).

**Two DIR1 switches, both off by default** (Railway variables; a redeploy picks them up, and unsetting one goes back):
- `HOSTED_ARRIVAL_PAGE`: after Allow, a claude.ai connect from someone who hasn't finished setup (a site sign-up too, since 12-28)
  sees "Two quick things so it works well" (the message for Claude with Copy, the pasted instructions in a fold, Always allow) and a "Connect
  and go back to Claude" button, always in view, instead of going straight back. Three values: unset (or empty, or `off`) is off; `all` is
  everyone; anything else is a comma-separated list of email globs, matched against the signed-in person's email at
  Allow (whole address, any case, `*` any run of characters, the style of `HOSTED_FUNNEL_OURS`), for example
  `*gauntlet3*` for a walk account alone. Turn it on for everyone only after a walk inside claude.ai's real connect
  (the directory's Connect, sign up, Allow, the page, the button, connected). Don't disconnect or reconnect a claude.ai
  connector to test it: the directory dashboard counts disconnects (the close-and-reconnect path is a server test,
  `hosted/test/dir1-arrival.test.ts`). Off, the Allow page, the hand-back and the day-two nudge are as before DIR1.
- `HOSTED_WELCOME_CONNECTING=1`: a sign-up made inside a claude.ai connect gets the welcome for someone already
  connecting (the two things left, never "connect it"). Off, the welcome is as before (DIR3's). Waits for Mike's words.

The account page's setup steps (FIN1, DIR1) end at an account's first `remember` through `/mcp` or its "I've done
these" button, recorded once as an `audit` row `setup.done` (detail `remember` or `button`); accounts made before the
server first started with DIR1 (the `settings` row `setup.remember-since`) end them at the first tool call, as before.

It leaves out our own and test accounts and reviewers, printing only how many. The built-in list
(`hosted/src/funnel.ts#OUR_ADDRESSES`) has only the addresses safe in a public repo (`etienne*@counterparts.ai`, which
covers the walk account and its `+` aliases, and anything with `cptest`). Personal ones go in `HOSTED_FUNNEL_OURS` on Railway,
comma-separated, `*` for any run of characters (for example `name@example.com,name+*@example.com`); the `excluded:`
line says whether it was set. `funnel --include-ours` counts everyone. Small numbers print as they are, as with
`signups`.

To see who got which email (MAIL1, 2026-12-11), read-only like `funnel`, safe beside the running server:
`railway ssh "node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts mail"`. One row per account (ours left out
the same way; `--include-ours` lists everyone): the address masked (`m***@example.com`, never the whole address), the
sign-up day (the server's local day), connected (a live OAuth grant or a tool call: what the day-two nudge is handed), opted out
(`mail_opt_outs`), and every mail on record from the `audit` table's `mail.*` rows, found by prefix, so a new kind shows
with no change: `welcome`, `nudge`, one-off batches audited `mail.note.<name>` (the NUDGE-8 script writes
`mail.note.nudge8`). A failed send is audited as its claim row and then a `.failed` row; they show once, as
`welcome (failed) <day>`, and the footer counts it as failed, not sent. It cannot see a mail nobody audited (a batch sent
outside the app with no audit row) or sign-in links and codes; a deleted account has no address left, so it shows by an
8-character id prefix, and only if mail is on record for it.

To see the backup's bucket operations (LS1, 2026-12-16), safe beside the running server:
`railway ssh "node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts litestream-ops"`. It reads the Litestream
sidecar's metrics on `127.0.0.1:9090` (loopback only: their labels name every database) and prints aggregates only:
the sidecar's uptime, how many databases it replicates, syncs, and PUT and DELETE summed over all of them, with a
per-day rate. The counters start over at every sidecar restart, and the sidecar restarts at every sign-up and delete,
so the uptime line says what they cover. Litestream 0.5.17 doesn't count LIST: R2's Class A graph is the only count;
the line printed for it is an estimate of the L0 retention check's LISTs, the ones that run whatever the traffic. Hosted sets that check to every 5 minutes (`l0-retention-check-interval: 5m`, Litestream's default is 15 s): about 20 times fewer idle LISTs. It only changes when L0 files already merged into L1 are deleted on idle databases (up to ~5 minutes later, locally and in the bucket; an active database also cleans them after each L1 compaction, so the estimate is a floor); sync, compaction, snapshots and restore points are unchanged. To roll back, set `L0_RETENTION_CHECK` in `hosted/src/backup.ts` to `"15s"` (the default) rather than deleting the line, so the estimate stays right. The sidecar's log says it at start: `starting L0 retention monitor` with `interval=5m0s retention=5m0s`.

### The counts endpoint (CN1, 2026-11-17)

For a script (the marketing seat's daily check-in), with `HOSTED_COUNTS_TOKEN` set on Railway:

```sh
curl -s -H "Authorization: Bearer $HOSTED_COUNTS_TOKEN" https://app.counterparts.ai/ops/counts
```

```json
{"at":"2026-11-17T15:00:00.000Z","accounts":11,"used":8,"active7d":5,"spots":{"total":500,"left":489},
 "sources":{"reddit":3,"(none)":8},"referrers":{"https://www.reddit.com":2,"(none)":9},
 "landings":{"/claude-ai/":4,"(none)":7},"otherBrowser7d":1}
```

- `accounts`: accounts that exist now, as the spots count them (a pending delete included; reviewers' accounts not).
- `used`: of them, those with a tool call on record. That is any MCP tool call since this release, or, for an
  account from before it, a wake since about 2026-11-10 (when the last-wake day began; it is back-filled from it).
  So for older accounts it is a floor: one that used its tools only before 11-10 and not since reads as unused.
  It isn't "connected": an AI can be connected and never call a tool.
- `active7d`: those whose last tool call (or back-filled wake) was in the last 7 UTC days, today included. Both read
  `people.last_seen_on`, a day stamp written at most once a day per person.
- `sources` and `referrers`: accounts per source tag and per first referrer's origin (SA1, below); `(none)` for
  those that came with none. Each sums to `accounts`.
- `landings` (12-07): accounts per site page a sign-up started from (`people.signup_landing`, a path); `(none)` for
  those that came straight to app.counterparts.ai. Sums to `accounts`.
- `otherBrowser7d` (11-25): sign-in links finished in a browser other than the one that asked, sign-ups and
  sign-ins alike, in the last 7 days (the `login.link.other-browser` audit rows), of the accounts `accounts` counts
  (reviewers' not). Before 11-25 those were refused;
  this is how many the any-browser link let through.

Counts only: no address, id or name. A missing or wrong token is a `401`; with the variable unset, a `404`. To
change the token, set a new value and redeploy (the old one stops at once).

### Where sign-ups came from (SA1, 2026-11-17): what the site passes

The site links to the sign-in page with up to three query parameters, and they ride the sign-up through the emailed
link (kept on the link's row, never in the email's URL) onto the new account:

```
https://app.counterparts.ai/login?r=<source tag>&ref=<first referrer>&land=<landing path>
```

| parameter | stored as | what's kept |
|---|---|---|
| `r` (or `utm_source` when there's no `r`) | `people.signup_source` | lowercase letters, digits, `.`, `_`, `-`; at most 40. Anything else is dropped whole |
| `ref` | `people.signup_referrer` | the origin only (`https://www.reddit.com`): path, query and fragment dropped; at most 100. Only a full `http(s)://` URL; a word such as `ref=producthunt` is never made into an address: it becomes the source tag when there's no `r` or `utm_source` |
| `land` | `people.signup_landing` | the path only (`/claude-ai/`): query and fragment dropped; at most 100 |

- The site keeps the visitor's FIRST referrer and landing page (its own first-party storage) and adds them to its
  links to `/login`. Link to `/login` itself: `/` and `/account` redirect there and drop the query.
- With no `ref`, the page uses the browser's `Referer` origin when it isn't app.counterparts.ai or the site
  (counterparts.ai and its subdomains). Whether a sign-up from claude.ai's Connect button arrives with
  `https://claude.ai` that way is unverified.
- Set once, at the click that makes the account. A member signing in through a tagged link changes nothing; a bad
  value is dropped and never refuses a sign-up. An erase clears all three with the rest of the account.

### Alerts to you (AL1, 2026-11-17)

With `HOSTED_ALERT_EMAIL` set, the server emails that address, through the same mailer as sign-in links but never
counted against the hourly sign-up cap:

- **Spots**: when accounts reach 80%, then 95%, then 100% of `spots set N`. Once each per N; `spots set` with a new
  N re-arms them. Checked at each sign-up and every ten minutes. Open more with `spots set`.
- **Storage**: when the data volume (`/data`) passes 70% used (`HOSTED_STORAGE_ALERT_BYTES` overrides that line),
  and again, marked URGENT, at 90%. Once per level; a level re-arms when used space drops below 90% of its line.
  Checked every ten minutes. **When it fires, grow the
  Railway volume** (in the service's volume settings; check Railway's current docs for how, and whether it
  needs a redeploy: unverified here). The per-store quota is 100 MB, so
  500 accounts could in theory hold 50 GB, far above the 4.6 GB volume of 2026-11-17: this alert is the real guard.

Each send logs `[hosted] alert.sent which=<spots-80|spots-95|spots-100|storage-70|storage-90>`; a failed send logs
`alert.failed` and is tried again at the next check. The state is in the control database (`settings`,
`alert.spots` and `alert.storage`), so a deploy doesn't re-send one. It is at least once: a send cut off by a
crash is sent again about 15 minutes later, so now and then one may arrive twice.

### The /try/ demo (DEMO D1, 2026-12-15)

The site's /try/ page talks to `POST /demo/turn`, `/demo/new`, `/demo/erase` and `GET /demo/state`,
`/demo/challenge` here. Each visitor gets a throwaway store (no account, no backup, in no count), erased 14 days
after their last message or at once from the page. Their chat text is kept apart from every account, in
`demo/demo.sqlite` on the volume, and erased with them.

**Turning it on (once, Mike's hands):**

1. In the Anthropic Console, make a **workspace of its own** for the demo (say `counterparts-demo`) and give it a
   **monthly spend limit** (say $200). That is the second guard beside the server's own $5 a day: a shared
   workspace once ran out of its monthly limit from journal testing.
2. Make an API key in that workspace. Put it in Railway as `DEMO_ANTHROPIC_API_KEY`, on the hosted service only.
   Nothing prints it; the server hands it to the demo's model and nothing else reads that variable.
3. Redeploy. The start logs `[hosted] demo: key set; on unless demo off`.

**The switch and the cap** (`railway ssh`, then `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts demo …`;
each takes effect at the next request, no restart):

- `demo` shows on/off, the cap, today's spend and today's counts.
- `demo off` / `demo on`. `HOSTED_DEMO=off` in Railway is a second off switch; so is removing the key.
- `demo cap 7.50` sets the daily cap in dollars (default $5, at most $100).

**How the money works:** replies are Claude Sonnet 5.5 until the day's spend (spent plus calls still out) reaches 80% of
the cap, then Claude Haiku 5.5. Every model call reserves its worst case before it is sent and settles to the real
cost after; a call that fails (a timeout, a dropped connection) is counted at its whole worst case. A call that lost its
connection before any answer came is made once more, with its own reservation (logged `[hosted] demo.retry
call=<reply|check> worked=<yes|no>`, counted in the digest as `retried`); nothing else is retried. So the day's spend stays under the cap, short of a worst case estimated too low (the
input is counted at three characters a token; a message is at most 600). A new visitor's store is made only after a
first call's worth is reserved, so a day at its cap makes no stores. The switch is read again before every call,
between a turn's rounds too. Server-side model fallbacks are off: a refused reply gets the demo's own line. At the cap
the demo rests until 00:00 UTC and the page says so with the sign-up link; one email a day goes to `HOSTED_ALERT_EMAIL` (logged `[hosted] demo.cap`). One small Haiku call per
message checks for crisis words and shows help lines; it is in the same ledger.

**If the crisis check fails** (CRISIS-DOWN, 2026-12-19): a check that errors, misses its 3-second clock or answers
something unreadable is recorded as `failed` on the turn (never `none`), logged `[hosted] error demo.crisis.failed
reason=<timeout|error|unreadable> name=<error class>`, and counted (the demo digest's `check failed`, and the error
digest's `demo.crisis.<reason>`). The visitor is still answered, with no help line, but saving pauses in that
conversation as for an unsure flag, until three of their messages pass with a working check. Three failures in a
row, or a failure streak lasting five minutes, logs `[hosted] error demo.crisis.down` and sends one email to
`HOSTED_ALERT_EMAIL` per streak; the first working check after logs `demo.crisis.ok`. A check the spend cap or the
switch refused is recorded `failed` but is the demo resting, not the check down (no error line, no alert).

**Limits** (loose; tighten only on a real problem): 12 messages and 3 new conversations per visitor a UTC day, 600
characters a message, 10 new visitors and 40 messages per network address in 24 hours (an IPv6 address counts by its
/64), 100 new visitors a day in all, none while the volume has under 1 GB free (logged `demo.disk-low`), 8 MB a demo
store (its WAL counts, as on `/mcp`).

**What the bot guard is, plainly:** the proof-of-work puzzle, the Origin check and the honeypot stop browsers and lazy
scripts. A script written for this demo solves the puzzle and sets any Origin it likes. What actually bounds abuse is
the per-address caps, the daily cap on new visitors and the daily dollar cap (plus the Console workspace's monthly
limit). If bots show up in the counts (`demo`), lower the caps or turn it off; Turnstile is the plan's next step.

**Walking it locally** with the site: run the server with `PUBLIC_ORIGIN=http://localhost:8080`, `MAIL=log`,
`BACKUPS=off`, `HOSTED_DEMO_ORIGINS=http://localhost:3000` (the site's dev origin) and a key in
`DEMO_ANTHROPIC_API_KEY`; that run spends from the same workspace.

### The healthcheck: `/livez`, not `/readyz` (2026-12-22)

Railway keeps calling the healthcheck path after a deploy. A server that fails it repeatedly is marked Unresponsive
and restarted under the restart policy (docs.railway.com/deployments/healthchecks, "Continuous healthchecks", read
2026-12-22). The docs don't say how often it checks or how many failures it takes; one user reported a check every
30 seconds. There is no switch for it except removing the healthcheck.

- **`/livez` is for Railway.** `503` when start-up hasn't finished, or a control database stops answering. It leaves out
  what a restart would make worse: damaged keys (people signed in keep working, but the next start refuses), a control
  database file damaged or gone while the server still answers, and backups (a restart doesn't bring R2 back, and a start needs R2, so a restart during an R2 outage would
  take a working server down).
- **`/readyz` is for people and the alarm.** The same checks, plus the keys, the backups, and a fresh look at the
  control and key database files: `down` when one is missing or can't be read (some damage inside a file isn't seen).
  A restart fixes neither, so don't restart: copy the files first ("Copy the files", in "Down from outside"). The log
  says it once: `readyz.look.failed check=<control|keys> code=<SQLite's number>` (14: can't be opened, usually gone; 11
  or 26: damaged; 1: a table is missing, so the file was emptied; 10: the disk).
- **`/healthz`** says only that the process answers. The image's own healthcheck uses it.

**Moving the setting from `/readyz` to `/livez`, once.** It is a dashboard setting. This service has no config file in
the repo, and Railway's `railway.json` / `railway.toml` are closed to new services and stop being read on 2027-01-01.
The order matters: a deploy whose path answers `404` fails its healthcheck.

1. Deploy the code that has `/livez`. Check `curl -s https://app.counterparts.ai/livez` says `"live":true`.
2. Settings → Deploy → Healthcheck Path: `/livez`. Railway stages the change.
3. Press Deploy on the staged change. It redeploys the service, about 20 seconds down, so pick a quiet moment.
   (Holding Alt while pressing Deploy saves it without a redeploy. The running deployment then probably keeps
   checking `/readyz` until the next one; unverified.)
4. Check that the new deployment's details name `/livez`, and curl both paths.

Between steps 1 and 3 Railway still watches `/readyz`, as it did before: backups stale for 30 minutes could get the
server restarted. A fresh start has 30 minutes before it can read `stale`, so do step 3 within that time.

**Before going back to code without `/livez`, set the path back to `/readyz` first.** Railway's docs say a rollback
restores the image and the variables. They don't mention the healthcheck path.

### Down from outside (PING1, 2026-12-15)

**Woken by the alarm? Do this.**

**1. Is it really down?** `curl -s -m 20 https://app.counterparts.ai/readyz`

- **Every check says `ok`:** it came back by itself. Save the evidence (step 2), then go back to bed.
- **It answers JSON with only `backups` not `ok`:** the app is up. Don't restart, it won't help. It can
  wait for morning: search this page for `backups: "stale"`.
- **It answers JSON with `control` or `keys` as `down`:** **don't restart, even if people are locked out.** The next
  start may refuse, and the running server may hold the only good copy. Copy the volume's files first ("Copy the
  files", just below step 4), then get help.
- **An error page, a 502 or no answer:** it's down. Go on.

**2. Save the evidence, two minutes at most.** In Railway, open the project, then the service `counterparts`, and take
a screenshot of each. If one is slow to find, skip it.

1. Deployments: the active deployment's status, and an exit code or stop reason if it shows one.
2. Its deploy log: the last lines and their time.
3. Its HTTP log: the first failed request and its time.
4. Metrics: where the memory and CPU lines stop.

**3. Restart it.** Not Redeploy, not Rollback. One way is enough:

- **Command line**, from `~/counterparts`: `railway restart --service counterparts --yes`. This worked on 2026-12-22.
- **Dashboard:** open the active deployment, press `Cmd+K`, type `restart` and choose the restart. If the deployment
  says Crashed, it has its own Restart button. (From Railway's docs; not tried here.)

**4. Did it work?** Give it a minute. On 2026-12-22 it took about 15 seconds.

- The `/readyz` curl says `"ready":true`.
- `railway logs --service counterparts --lines 50` has a new `[hosted] serving …` line.

**Still down after three minutes?** Look in the log for `[hosted] did not start:`. If it names the bucket or R2, check
Cloudflare's status page: the server can't start while R2 is down, so wait for R2, then restart once more. Otherwise
don't keep restarting. Check status.railway.com (it leaves out small incidents), and ask for help at
station.railway.com. Posts there are public: no keys, and no log lines about people.

**Copy the files** (only for `control` or `keys` down). `railway ssh --service counterparts`, then paste this whole
block. It changes nothing the server uses, and it never leaves the volume. **The folder it makes opens every store's
backup**, and holds everyone's addresses: never download or post it.

```sh
( umask 077; df -h /data
need=$(( $(du -sk /data/control | cut -f1) + $(du -sk /data/keys | cut -f1) )); free=$(df -Pk /data | awk 'NR==2 {print $4}')
[ "$free" -gt $(( need * 2 + 102400 )) ] || { echo "STOPPED: too little room on /data, nothing copied"; exit 1; }
d=/data/saved-$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$d/control" "$d/keys" || exit 1
cp -p /data/keys/volume.kek "$d/keys/" && cmp /data/keys/volume.kek "$d/keys/volume.kek" && echo "copied keys/volume.kek" ||
  echo "NOT COPIED keys/volume.kek: without it the copied keys can't be opened"
for f in control/accounts control/oauth keys/keys; do said="NOT SURE $f"; for try in 1 2 3 4 5; do
  [ -e "/data/$f.sqlite" ] || said="MISSING $f"
  rm -f "$d/$f.sqlite" "$d/$f.sqlite-wal"
  cp -p "/data/$f.sqlite" "$d/$f.sqlite" &&
    { [ ! -e "/data/$f.sqlite-wal" ] || cp -p "/data/$f.sqlite-wal" "$d/$f.sqlite-wal"; } &&
    cmp "/data/$f.sqlite" "$d/$f.sqlite" && said="copied $f" && break
  sleep 1
done >/dev/null 2>&1; echo "$said"
  [ -e "/data/$f.sqlite" ] || cp -p "/data/$f.sqlite-wal" "$d/$f.sqlite-wal" 2>/dev/null
done
ls -l /proc/[0-9]*/fd/* 2>/dev/null | grep -E 'sqlite.*deleted'; ls -l "$d"/*
echo "Within a day: rm -r $d" )
```

- It should say `copied` four times (a damaged file copies too). `MISSING` means the file is gone from the volume
  (its `-wal` is still copied when there is one).
  `NOT SURE` means a copy failed or the file kept changing: don't rely on that copy. Paste the block once more, which
  makes a second folder.
- **`STOPPED`** means the volume is nearly full. Don't delete anything to make room: get help.
- Why it's safe on a running server: it only reads. The database is copied before its `-wal`, then compared again. If
  it changed in between, the pair might not fit together, so both are copied again.
- **A line with `(deleted)`** means a file is gone from the volume but the running server still has it. A restart would
  lose it for good. The path in that line (`/proc/…/fd/…`) is how to copy it out: keep it for whoever helps.
- Get help: the coordinator, with what it printed.
- **Delete the folder within a day.** Nothing else deletes it. Set a reminder on your phone now, with the `rm -r` line
  the block printed last.

**How the check works.** The alerts above come from the server, so they go quiet when it's down.
`.github/workflows/uptime.yml` looks from outside: every 15 minutes GitHub curls `/readyz` and the run fails unless every check is `ok` (five tries,
45 seconds apart; stale backups fail it, and so does `off`, which the server itself counts as ready). GitHub emails
a failed scheduled run to whoever last changed that file's schedule, so if someone else edits the cron line, the
emails go to them. Once, check it reaches you: GitHub Settings > Notifications > Actions has email on for failed
workflows, then Actions > uptime > Run workflow with a bad address (say `https://app.counterparts.ai/nope`) and
watch for the email. Run it with the default address to check by hand. Runs can start late, and GitHub turns a
schedule off after 60 days with no commits to the repo.

### Errors (ERR1, 2026-12-03)

With `HOSTED_ALERT_EMAIL` set, the server also emails you about errors. It counts sign-in (OAuth) errors and
server errors (500s) by KIND only: what failed and where, never who, never what was sent. No third party.

- **The daily digest**: one email per UTC day that had any errors, a few minutes after midnight UTC, for example:

  ```
  Counterparts hosted: 5 errors on 2026-12-02 (UTC)

  Errors on 2026-12-02, 00:00 to 24:00 UTC: 5. Server 0.4.5 (7fc4d1b3).

    3  oauth.authorize.invalid_client
    1  oauth.authorize.access_denied  (routine)
    1  server.route.TypeError
  ```

  `oauth.<endpoint>.<code>` is a sign-in or connection error (the code is what the person's error page showed).
  `server.<where>.<Error>` is a 500 or an MCP internal error; the container log has a `[hosted] error where=...`
  line for each, with its code and code locations. `demo.crisis.<reason>` is the /try/ demo's crisis check failing
  (above, the demo). A day with no errors sends nothing.
- **Why a connect was refused**: the container log has a line for each, for example
  `[hosted] oauth.refused step=return client=claude reason=already-finished n=1`. Search the log for `oauth.refused`.
  - `step`: `register`, `authorize` (the app asks), `sign-in` (the form, code or emailed link), `allow`, `return` (after
    Allow, on the way back to the app), `token`. `client`: `claude`, `claude-code`, `chatgpt`, `gemini`, `cursor`,
    `vscode`, `local` (an app on the person's computer), `other`, `unknown`.
  - `reason`, the ones a person can cause: `already-finished` (Back or a reload after it worked: often connected),
    `cookie-missing` (still waiting, but in another browser, or cookies were lost), `expired-or-finished` (over an
    hour, or finished before the last restart), `link-elsewhere` (the emailed link was opened in another browser, which says to go back),
    `link-used`, `link-expired`, `code-wrong`, `form-expired`, `person-declined`, `stuck-after-allow`. The rest name what the
    app sent (`pkce-missing`, `redirect-uri`, `resource`, `prompt`...): the full list is `hosted/src/oauth-refusals.ts`.
  - **How often going back works**: each connect whose link was opened elsewhere is one `reason=link-elsewhere` line; if
    the person then types the code where they started and finishes, one `[hosted] oauth.recovered step=return ...
    reason=link-elsewhere`. Compare them by `n`, not by counting lines, which are thinned: `n` counts within an hour
    and starts again at 1, so for each app add up the last `n` before each restart at 1. Past 5 in an hour the true
    number can be a little higher than the last `n` said. A mail scanner opening the link counts in the first only, and a restart
    between the two loses the second.
  - A bare `step=authorize client=unknown reason=client-id-missing` is usually a scanner opening the address.
  - Never who: no email, id, address or anything the request said. The first five an hour of one step, app and
    reason are each said, then the 10th, 100th and every 1,000th (`n`). The steps on our own pages (`sign-in`, `allow`)
    and `rate-limit` are in the log only, not in the counts.
- **The hourly alert**: when a kind happens 20 times within an hour, an email at once ("server.route.TypeError
  20 times in the last hour", or "5 kinds of error past their line in the last hour", listing each with its
  count). One email names every kind past its line, and at most one goes an hour. An app's expired refresh
  (`invalid_grant`) has a line of 200 (ten times); pressing Cancel (`access_denied`) never sends it. **To change 20**, set `HOSTED_ERROR_ALERT_PER_HOUR` in
  Railway's variables (a whole number; `0` turns the hourly alert off, the digest still goes) and redeploy.

The counts are kept in the control database (`alert.errors.counts`) every ten minutes, so a deploy loses at
most ten minutes of them; the digest's state (`alert.errors.digest`) means a deploy never sends one twice. Each
send logs `alert.sent which=errors-digest` or `which=errors-hour`.

## 7. BEFORE you add the connector: Claude Code

Claude Code loads claude.ai's connectors. Once the hosted connector is in your claude.ai account, every Claude Code
session would get a second memory server over a different store. So, first, in your `~/.claude/settings.json`,
extend `deniedMcpServers`. It already lists `*.trycloudflare.com`, `claude.ai counterparts-trial` and
`https://app.counterparts.ai/*` (checked 2026-10-28); add the name you'll give the connector:

```json
{ "serverName": "claude.ai Counterparts" }
```

- The name is `claude.ai ` followed by exactly what you type as the connector's name in step 8.2.
- Restart Claude Code. Then, once step 8 is done, `/mcp` in a new session must NOT list it.

## 8. The connector

1. claude.ai/plugins → Add → Add custom connector (an older claude.ai has Customize > Connectors, + Add instead).
2. The name is `Counterparts` (the same name as in step 7). The URL is `https://app.counterparts.ai/mcp`.
3. Connect, sign in, then Allow. Your account page now lists it.
4. In a new chat, ask it to wake. The first wake offers the first meeting.

## 9. The directory reviewer's account, and every tool once (DIR1, 2026-11-10)

**Two accounts, not one.** The sample is seeded at an account's first connection, with dates relative to that
day, and whatever is done there stays. So make one account for your own every-tool run below, and a second, never
connected, for the directory's reviewer, when a reviewer asks for it (or its form does, below). Each needs an address you control (delete emails go to it) that
no person uses; `REVIEWER_EMAIL` below is a placeholder for it.

```sh
railway ssh
node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts reviewer REVIEWER_EMAIL --days 90
```

It prints a code (`cpr_…`) once, on stdout. It makes a new account even with spots closed, and a reviewer account
never counts against the public spots. It refuses an address that already has one. Its memory fills with sample data (a made-up "Sam") at its first connection.

**Where the reviewer's sign-in goes depends on the directory.**

- **Anthropic's (Claude): never put credentials in its portal** (its docs, read 2026-12-01: community listings need no
  test account; if the listing goes to Verified review, a reviewer emails to ask for test access). Send the text below
  by email when asked.
- **OpenAI's (ChatGPT): its submission form asks for the reviewer's sign-in.** Enter it in the form's own review
  details, and never in the uploaded package.

The text, for either:

    Connect the app: it opens our sign-in page (on its own, that page is https://app.counterparts.ai/login?invite=1).
    Type REVIEWER_EMAIL under Email, paste the code under "Password or invite code", and press Continue, not "Email
    me a link". That signs you in at once, with no email to wait for. The account holds sample data only.

When the review ends: `... main.ts reviewer revoke REVIEWER_EMAIL`. That ends everything at once: the codes, the
web sessions and every connected app (the next call is refused). Expiry (`--days`) does the same within about ten
minutes of the last code running out. A re-review gets a new address.

**Every tool once, against the live server** (the portal's step 8; after the deploy, on Mike's word), on YOUR
reviewer account (the first one above, not the reviewer's). On your laptop, in a private browser window so your own
session isn't the one signed in:

```sh
mkdir -p /tmp/dir1-live && cd /tmp/dir1-live
export HOME=/tmp/dir1-live MCP_CATALOG_PATH=/tmp/dir1-live/mcp.json   # Inspector's login stays here
npx @modelcontextprotocol/inspector@2.14.0 --cli https://app.counterparts.ai/mcp --method tools/list --strict
```

It prints a sign-in URL: open it in the private window, sign in with the reviewer email and code, Allow. Expect
12 tools and "0 errors". Then each tool (the login is reused; `SESSION` is the `session` the wake returns):

```sh
I="npx @modelcontextprotocol/inspector@2.14.0 --cli https://app.counterparts.ai/mcp --method tools/call --format json"
$I --tool-name wake
$I --tool-name remember --tool-args-json '{"session":"SESSION","text":"Live check: the robotics club meets in room 114.","about":"owner"}'
$I --tool-name recall --tool-args-json '{"session":"SESSION","question":"what did Sam decide about the kitchen budget?","mode":"facts"}'
$I --tool-name status --tool-args-json '{"session":"SESSION"}'
$I --tool-name session_end --tool-args-json '{"session":"SESSION","memories":[{"content":"Live check entry.","about":"owner"}]}'
$I --tool-name chapter --tool-args-json '{"session":"SESSION","text":"Live check of every tool.","title":"Live check","about":"us"}'
$I --tool-name scope --tool-args-json '{"session":"SESSION"}'
$I --tool-name scope --tool-args-json '{"session":"SESSION","mode":"off"}'
$I --tool-name scope --tool-args-json '{"session":"SESSION","mode":"on"}'
$I --tool-name self_page --tool-args-json '{"session":"SESSION"}'
$I --tool-name dream --tool-args-json '{"session":"SESSION","phase":"setting","value":"auto"}'
$I --tool-name reflect --tool-args-json '{"session":"SESSION","phase":"launch"}'
$I --tool-name meet --tool-args-json '{"session":"SESSION"}'
$I --tool-name recall --tool-args-json '{"session":"SESSION","ids":["ID"]}'          # ID: the remember's id
$I --tool-name delete_memory --tool-args-json '{"session":"SESSION","id":"ID"}'
$I --tool-name delete_memory --tool-args-json '{"session":"SESSION","id":"ID","undo":true}'
```

Every answer should have no `"isError": true`. Keep the output: that is the record. The same run, against a local
server, is `hosted/test/dir1.test.ts` ("every tool once"; `DIR1_RECORD=<file>` writes its table). The Claude Code
alternative, `claude mcp add --transport http counterparts-review https://app.counterparts.ai/mcp`, works once the
DIR1 deploy is live, but your `deniedMcpServers` (step 7) blocks `https://app.counterparts.ai/*`: use Inspector.

**MCP Inspector's web page** (optional): set `MCP_ALLOWED_ORIGINS=http://localhost:6274` on the service, redeploy,
and unset it afterwards. Unset, nothing changes for anyone. Its browser-side sign-in is unverified; the command line
above is the tested path.

---

## Restore

What the bucket holds:

- every store's database, under that store's own SSE-C key;
- when a product built on `createApp` names its own per-tenant databases (`backup.tenantDatabases`, or
  `HOSTED_TENANT_DATABASES=app/app.sqlite` for `main.ts`; the living journal's `app/app.sqlite`), each of those
  too, under the same store's key, at `tenants/<storeId>/host/<path>/`. Those that are missing are restored with
  their store (the store's file last); one that is on the volume is **never replaced** unless `--force` (it may be
  live), and `--force` sets it aside and says so (`backup.host.set-aside`). A delete removes them with the store.
  Run `main.ts restore` with the same `HOSTED_TENANT_DATABASES` the server has, or it restores the store's file
  only. A product file lost while its store's file stayed needs the point-in-time steps below;
- when a product names its own server-level databases (`backup.serverDatabases`, or
  `HOSTED_SERVER_DATABASES=journal/auth.sqlite,journal/subscriptions.sqlite` for `main.ts`), each of those, under the
  control key, at `control/host/<path>/` (under control's re-keyed base after a re-key). They come back with
  `restore control` / `--all` / `RESTORE_ON_BOOT`, before control's own; one on the volume is **never replaced**
  unless `--force`, which sets it aside and says so (`backup.server.set-aside`). A start with one missing whose
  backup is in the bucket refuses until you deploy with `RESTORE_ON_BOOT=1`. Run `main.ts restore` with the same
  `HOSTED_SERVER_DATABASES` the server has (and `migrate-keys` too: its control re-key carries them, and refuses a
  replica it isn't told about). `CONTROL_ASIDE` moves them aside with `control/`;

- the two control databases (`accounts.sqlite`, `oauth.sqlite`), under the `control` key;
- each store's key (and the `control` key), once, at `keys/<storeId>.sealed`, **sealed to the recovery key**: the
  server can write these and never read them back. (Before WB1: `keys/<storeId>.wrapped`, under `HOSTED_KEKS`.)

What it never holds:

- `keys/keys.sqlite` and `keys/volume.kek`: a new volume gets a new volume key, and the keys come back from the
  `keys/` objects with the recovery private key (`recover-keys`);
- a store's `cache/` (its word index and vectors), which is rebuilt from the rows at the store's first open after
  a restore;
- `journal/` and `spans/`, which are derived or conversation text, never backed up.

**A restart never needs the private key**: the volume has every key. **Only a lost volume (or a lost `keys/`) does**,
and only for one step, `recover-keys`, with the server stopped. Without it, a restore refuses (`… sealed to the
recovery key, which the server never holds: run recover-keys …`), writes nothing to the bucket, and leaves only an
empty `keys/keys.sqlite` on the volume, which `recover-keys` doesn't mind.

### The whole volume is gone (or it's a new volume, or a move to Fly)

The private key reaches the server one way: typed (pasted) into `recover-keys` through `railway ssh`, which reads it
with the echo off and drops it when it is done. Never a variable, never a file on the volume.

1. Attach the new, empty volume at `/data`, with the same variables and the same bucket.
2. **Hold the server**: Settings → Deploy → Custom Start Command
   `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts hold`, and deploy. `hold` answers `/livez`, `/readyz` and
   `/healthz`, and nothing else (everyone else gets "Down for maintenance"), opens nothing on the volume, and keeps the container up
   so `railway ssh` reaches it. The log says `holding on port 8080 …`. (Unverified on Railway: that the deploy
   passes its healthcheck on hold's `/livez` and `railway ssh` reaches it. The local drill proves the commands.)
3. `railway ssh`, then:

   ```sh
   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts recover-keys --dry-run
   node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts recover-keys
   ```

   Each asks for the recovery private key (paste the `cp-recovery:…` line, Enter; it isn't shown). The dry run opens
   every key and writes nothing (on a new volume; on a volume with keys it records the proof); the run prints
   `recovery key <fingerprint>` (the one beside your copies), `N keys brought back from the bucket (each proven
   against its replica)`, and `next: deploy with RESTORE_ON_BOOT=1`. A key is adopted only when every object of its
   store's replica opens under it: one that doesn't is refused as `may be FORGED` (rotate the R2 token, tell the
   coordinator). A store with no replica at all (signed up, never used) is left (`not adopted: no replica`) and gets
   a new key at its first open; `--adopt-unproven` adopts such keys anyway, with a WARNING. **`more than one place in
   the bucket holds control replicas (control/, control/<id>/)`** has an honest cause too: the volume was lost while
   a control re-key (`migrate-keys`) was pending, or before a start dropped the old control replicas. A person then
   decides which place is current: the one whose id is the key id in `keys/control.sealed` (the third `.`-separated
   part of the object), and whose newest `.ltx` files are the latest. Delete the other prefix in R2's object browser
   (only after the R2 token was rotated, if a leak is possible), and run `recover-keys` again. When unsure, tell the
   coordinator before deleting anything. A wrong key refuses before anything is
   written (`this private key (fingerprint …) isn't the recovery key the bucket's keys are sealed to (…)`). It is
   safe to run again. Then `exit`.
4. **Clear the start command**, add `RESTORE_ON_BOOT=1`, raise the healthcheck timeout for this one deploy
   (Settings → Deploy → Healthcheck Timeout, or `RAILWAY_HEALTHCHECK_TIMEOUT_SEC=1800`), because every restored
   store's cache is rebuilt before the server listens. Then deploy.
5. The log shows:
   - `restored the control databases: 2 restored, 0 already here`;
   - each restored store's cache being rebuilt before `serving` (a large store takes a while);
   - `RESTORE_ON_BOOT: N store databases restored. Unset RESTORE_ON_BOOT now.`;
   - and, only if any failed, `N store restores FAILED`. Those stores wait, and everyone else is served.
6. **Remove `RESTORE_ON_BOOT`** and the raised timeout, then redeploy.

Without the flag, a server on an empty volume beside a bucket that has backups **refuses to start**, and says so. If
it started, it would make empty databases and replicate them over the real ones. (A new server with a new, empty
bucket starts normally. A volume that has lived beside an empty bucket refuses too, unless `NEW_BUCKET` says the
bucket is new on purpose: "If a start refuses".)

### One store's files are gone

Its person's `/mcp` calls get `503` with `Retry-After`. The log shows `store.needs-restore store=<tag>`. The store is
**not** re-created as an empty one, because that empty store would be replicated over its own backup. The same
`RESTORE_ON_BOOT=1` deploy restores every store that is missing, and touches none that are present.

**A store that never reached the bucket** (its person signed up and the volume died within seconds) stays at `503`:
a restore finds nothing. The start logs it (`store.waiting-empty storeTag=…`, and a count line). Its person can still
delete their account (hosted's delete never opens the store). Its way out is to start it over as a new, empty store. It is refused while the bucket holds
any replica of it, or its tombstone.

It is **safe against the running server** (`railway ssh`, then the line below). It only clears the store's
"opened" mark. At that person's next call the server makes the new store, gives it its key, and adds it to the
sidecar's configuration (a sidecar reload, logged as `sidecar.exit` / `sidecar.start`). No restart is needed.
It refuses a store whose account is set to be deleted: if its person keeps it, start it over then.

```sh
node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts start-over <storeId>
```

### A product's database lost while its store stayed (point in time, by hand)

For a product that names `tenantDatabases` (the journal's `app/app.sqlite`). If that file is lost while the store's
own file stays, the product makes it again, empty. The sidecar streams the empty file, and Litestream 0.5.17
snapshots a database that is behind its replica, so the bucket's latest state becomes the empty file. A plain
`restore`, even `--force`, brings back the empty one. **Only a restore to a time before the loss works, and not for
long: up to 12 hours back in a store in steady use, and in one that was quiet before the loss perhaps only until the next
snapshot hour (00, 06, 12, 18 UTC) or the next start of Litestream.** So do steps 1 and 2 first, before anything else
and before any deploy: the copy is safe once it is beside the live file. There is no command for it yet. By hand, on the server
(`railway ssh`), with `<id>` the store id:

```sh
T="$HOSTED_DATA_ROOT/tenants/<id>"
# 1. When was it lost? The new file's birth time (or the product's log). Pick a UTC time a little before it.
stat "$T/app/app.sqlite"
# 2. A copy from that time, beside the live file (safe while the server runs; it writes only the -o file):
LITESTREAM_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" LITESTREAM_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
  litestream restore -config "$HOSTED_DATA_ROOT/litestream.yml" -timestamp 2026-11-16T09:55:00Z \
  -o "$T/app/app.sqlite.pit" "$T/app/app.sqlite"
# 3. Check the copy holds the person's entries (sqlite3 if the image has it, or copy it out and look).
# 4. Stop the server. Move the empty file aside, put the copy in its place, drop Litestream's position for it:
mv "$T/app/app.sqlite" "$T/app/app.sqlite.empty"; rm -f "$T/app/app.sqlite-wal" "$T/app/app.sqlite-shm"
mv "$T/app/app.sqlite.pit" "$T/app/app.sqlite"
rm -rf "$T/litestream-meta-host/app/app.sqlite"
# 5. Start the server. Remove app.sqlite.empty once the person's words are back.
```

The products' own check comes before all of this: a product should ask `app.storeWaiting(storeId)` before it makes
its file, and never make one for a store that is waiting.

### How far back a backup reaches

Since 2027-01-01 a snapshot is taken every 6 hours and kept 11 (`backup.ts#SNAPSHOT_HOURS` says why). So a mistake in a
database that is still there (rows lost, a file made empty) can be undone by hand only for a short while:

- **In a database in steady use** (the accounts database; a store its person uses all day): when it is noticed within 5
  hours; after 12 it can't be. Less than 5 if Litestream was down at a snapshot's hour, by as long as that snapshot came
  late.
- **In a store nobody changed in the 11 hours before** (most stores, most of the time): perhaps only until the next
  snapshot hour (00, 06, 12, 18 UTC) or the next start of Litestream, whichever comes first. Any sign-up, delete, pause or deploy
  starts it again. The change that did the harm makes a new full copy due, and the old one goes with it.

**So copy first:** restore to a side file at once (steps 1 and 2 above, with the database's own path), then look into what
happened. Deploy nothing before the copy is there. A lost volume is another matter: that restores the latest state,
whenever. What else exists for a mistake:

- the copy a store's format change makes before it runs, on the volume, kept 14 days (only after such a release);
- Railway's own short-term snapshots of the whole volume, on its schedule (restoring one puts everybody back);
- an export a person made, which is theirs.

**The deploy that brings this setting:** its first start removes every snapshot older than 11 hours at once. Started
between 06:00 and 11:00 UTC, or 18:00 and 23:00, a busy database still has one 6 hours old or more. **The worst time is the
hour before noon or midnight UTC** (11:00 to 12:00, 23:00 to 24:00): measured, a start 11.5 hours after the last one leaves a way
back of 1 hour, a start 1 hour after it 2.5 hours, and 8 hours after it 9.5. It is 5 hours or more again after the next
snapshot or two.

**The same start takes one new full copy of every database** (`backup.ts#lookBeforeStart`), and with it every older snapshot goes
that is past 11 hours: **for a store that was quiet, the way back begins at this deploy** (timed with the real Litestream:
its only older copy was gone about a second after the start). To be able to undo something from before it, have a copy of the volume first
(Railway's own, above). **And look at the room first** (`df` on the volume): each copy is also written beside its store, where a
quiet store's stays until its next change. Free at least the size of all the databases together. The copies are taken because an older build's restarts of
Litestream could have damaged one, which can't be told from here. Once per database, and once more after going back to an
older build and forward again. Going back is otherwise safe: the older build opens everything, keeps its own snapshot
times, and ignores the one table and the one file (`litestream.copied.json`) this adds; what it can do again is damage a copy.

**`backups: waits`** on `/readyz`, and `[hosted] backup.waits storeTag=…` in the log (again every hour): that store's database is
held by something and is left out of the backups until it is let go. `backup.back` says it is streamed again. The rest of the
server and the other stores' backups are as usual, and nothing restarts for it. The outside check goes red if it lasts
over about three minutes. If it goes on, a restart of the server lets go of what it holds itself.

### Is every backup what its store is?

`hosted/src/backup-check.ts` brings each store's backup back, one at a time, and compares it with the live file row by row (a copy
a restart of Litestream damaged can pass SQLite's own check). It is run by hand, and **it brings people's memories back into
a temp folder on the server, if only for seconds**: the owner says yes first. On the server (`railway ssh`), from `/app`:

```sh
node --import ./src/adapters/node-hooks.mjs hosted/src/backup-check.ts --store <id or tag>   # one store: a test account first
node --import ./src/adapters/node-hooks.mjs hosted/src/backup-check.ts --all                 # every store; --control: the accounts' databases too
```

It prints a tag per store with `same`, `differs` or `couldn't be restored`, and the counts; nothing of what is in a store.
`differs` was asked twice, some seconds apart. Exit 0: all the same. 3 seconds a store, and its restore.

- Beside the live files it reads only, 500 rows at a time (3.4 ms the longest in a store of 82 MB), at the lowest priority.
  One exception: a store with a `-wal` and no `-shm`, which only a hard stop leaves, gets a `-shm`.
- Each store's copy is in its own folder in the container's temp folder (mode 700), removed after each, and when stopped. A kill that
  can't be caught leaves one: the next run removes it, and a redeploy does too.
- It doesn't start without room for the largest store twice over. It doesn't look at memory: 289 MB for a store of 80 MB, and 46
  for Litestream beside it, so compare the largest store with what the container has left before `--all`.
- **`differs`, or `couldn't be restored`, for a store:** see first that it isn't one left out (`backups: waits`) and that uploads
  land (`/readyz`), and run it again for that store. If it stays, the store itself is fine and its backup isn't: every database
  gets a new full copy when the server starts without `litestream.copied.json` in the data root.

### The timed run on a test bucket

What only a real bucket can show: how long a snapshot takes to land (R2 dates it from then, so that is taken from the hour
between 11 and 12), and so when erased words are really out. `drill.sh --let-go` runs the image's own server and Litestream
in one container, on the server's own configuration, with a snapshot interval of two minutes in place of 6 hours:

```sh
hosted/drill/drill.sh --let-go --local --tick 30       # first: a local S3, about three minutes
hosted/drill/drill.sh --let-go --sha <commit>          # the drill bucket on R2, about 15 minutes
```

It refuses a bucket that isn't empty, and deletes only what it made. What it does, with invented people:

1. Two memories are deleted in chat and two accounts deleted, one of each late in an interval and one early in the next,
   and nobody comes back. Every object is read with its store's key until none holds the words; then every moment that
   can still be restored is, a quarter of an hour (live) apart, and searched. **Expected: 18 hours live at most, and the
   bucket's delay; nothing brought back.**
2. How long after its hour each snapshot is dated. Live that has to stay far under an hour, with every store's snapshot
   taken one after another.
3. A restore to 5 hours ago, right after each snapshot and right before the next. Each has to work.
4. Litestream stopped, saves until the store's write-ahead file begins again, Litestream started: a restore has to equal
   the store, row for row.

The result is in `RESULTS-let-go.md` (`RESULTS-local-let-go.md`) in the drill's folder, its times in hours as they'd be live.
Run the whole drill (below) on the same commit too when snapshots, or what happens before Litestream starts, changed.

### By hand (a local copy, or the drill), with the server stopped

```sh
node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts restore --all          # control (when missing), then every missing store
node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts restore <storeId> [--force]
```

These use the same environment as `serve`, and `litestream` on PATH or `LITESTREAM_BIN`.
- A file already in place is refused, unless `--force`. With `--force` the old file is moved aside as
  `*.pre-restore-<time>` and never deleted.
- The control databases are restored one at a time, and one already in place is kept. A volume without the control
  key that holds a control database is refused (see below).
- **`--all --force` restores EVERY live store**, not only the missing ones, moving each file in place aside.
- A store the bucket has a tombstone for (`deleted/<id>`, written by every delete) is never restored. The next start
  finishes its delete.
- **Not on Railway while the service runs.** Nothing checks for the running server, so use `RESTORE_ON_BOOT` there.

### If a start refuses (the service crash-loops)

A crash-looping service can't be reached with `railway ssh`. Use a variable where one is named below, otherwise a
**start-command override**: Settings →
Deploy → Custom Start Command, deploy once, read the log, then **clear it**. The image's entry point is
`node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts`, so an override names the whole line.

- **"…but not the key that wrote the bucket's backups"**: this volume has a control database, but not the control
  key. Either something else made that database (an `invite` or a `BACKUPS=off` run on a lost volume), or only
  `keys/keys.sqlite` was lost and the control databases are fine. The server can't tell which, so both take the safe
  path, which loses at most the last seconds not yet replicated. Since WB1 the keys come back with the private key:
  hold the server (Restore, step 2), `railway ssh`, run `… main.ts recover-keys --control-aside 1` (it moves
  `control/` to `/data/control.aside-1` first, says `--control-aside 1: moved control/ …`, then asks for the private
  key), clear the start command and deploy once with `RESTORE_ON_BOOT=1`, then unset it. Without `--control-aside`,
  `recover-keys` refuses beside those databases: the control key is never adopted beside control databases that
  may not be the bucket's.

  (`CONTROL_ASIDE=<label>` as a variable still moves `control/` at a `serve`, but a `serve` can't bring the keys
  back, so on its own it only turns this refusal into "… sealed to the recovery key … run recover-keys".)

  It moves `control/` only on a volume that refuses for this reason (the bucket has the control key, this volume
  doesn't). On any other volume it logs `…isn't refusing for the control key…: nothing moved`, so it can never set
  aside the only copy of the accounts. A bucket it can't read stops it (`did not start`), with nothing moved.

  It moves `control/` aside **once per label**, ever: it writes `/data/overrides/control-aside-1.used` (`claimed`,
  then `moved` after the move), and nothing deletes that file. A re-run logs `…was used once already: nothing
  moved`. `…claimed but the move didn't finish` means it stopped between the two; `control/` is where it was. **To
  do it again on purpose, use a new label** (`2`, then `3`, …). The used labels are in `/data/overrides/`.
- **"… sealed to the recovery key, which the server never holds: run recover-keys with the recovery private key
  first"**, on a restore (`RESTORE_ON_BOOT=1`, a new or empty volume): the keys aren't on this volume yet. Nothing
  was restored, and the bucket wasn't touched; the start leaves an empty `keys/keys.sqlite`, which is no obstacle.
  Follow "The whole volume is gone" from step 2. The per-store **`backup.keyless … reason=sealed`** at a start is
  the same thing for one store (its key lost from `keys.sqlite` while the bucket has it): `hold`, `recover-keys`,
  serve again.
- **"N wrapped store keys in keys/keys.sqlite don't open"**, at a start: `keys/volume.kek` is missing or isn't this
  volume's, or (before `migrate-keys` finished) they are under `HOSTED_KEKS` and that variable was removed or
  changed. Put `HOSTED_KEKS` back as it was and run `migrate-keys` ("Write-only backups"). A lost `volume.kek` beside
  keys under it is never replaced by a new one: remove `keys/` (`rm -rf /data/keys`, in `hold`) and bring the keys
  back with `recover-keys`.
- **"this private key (fingerprint …) isn't the recovery key the bucket's keys are sealed to (…)"**, from
  `recover-keys`: a mistyped or other copy. **Compare fingerprints first** (`recovery-fingerprint` on each copy,
  against the one written beside them and the one serve logs). Nothing was written.
- **"the accounts database (control/accounts.sqlite) is missing or empty, but …"**: The accounts database is missing or
  empty. The server had accounts (people's stores are on this volume, their keys are in the bucket, or a `-wal` with something in it was left behind), so it refuses
  to start: the empty database would replace the real one's backup. The backup is still as it was. Bring it back:

  1. Hold the server ("The whole volume is gone", step 2) and `railway ssh`.
  2. Move the empty file and what is beside it out of the way. Don't open or delete them: the `-wal` may hold the
     newest accounts.

     ```sh
     umask 077; mkdir -p /data/saved-accounts && mv /data/control/accounts.sqlite* /data/saved-accounts/
     ```

     Nothing deletes that folder for you, and it can hold everyone's addresses: set a reminder on your phone now to
     delete it within a day (step 5).
  3. **If the message named only the `-wal`**, there may be no backup to restore: stop here and tell the coordinator.
     Otherwise restore it from the bucket. It should say `control: 1 restored, 1 already here, 0 with no backup`.

     ```sh
     node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts restore control
     ```

  4. Check that people are in it: `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts signups`.
     **Nobody?** The bucket's newest copy is empty too. Keep holding and tell the coordinator at once: only a
     restore to a time before the loss helps, and the way back is hours at most, so make the copy first ("point in time, by hand", steps 1
     and 2, with `/data/control/accounts.sqlite` as the database).
  5. Clear the start command and deploy. Once people can sign in, and within a day: `rm -r /data/saved-accounts`.

  `RESTORE_ON_BOOT=1` alone doesn't help when the file is there but empty: a file in place is kept. **Meant to start
  over with nobody?** Then use a new, empty volume and a new, empty bucket.
- **"the accounts database … is empty, and the bucket didn't answer"**: the server can't tell a new volume from a lost
  database. Nothing was changed. Deploy again once R2 answers; a server with accounts in its database never gets this.
- **"N of the control databases are missing"**: a control restore was cut short. `RESTORE_ON_BOOT=1` restores the
  missing one alone.
- **"Litestream couldn't be started (<code>)"**: every start with backups on needs it. `ENOENT` or `EACCES`: the
  image has no Litestream it may run, or `LITESTREAM_BIN` names the wrong path. Go back to the last build that started.
  `EAGAIN` or `ENOMEM`: the container is out of processes or memory; restart it once.
- **"…the bucket R2_ENDPOINT and R2_BUCKET name ("<host>/<bucket>") has no control key"** (R7): this volume has
  lived (a person or a store is on it), and the bucket has never been this volume's. Nothing was made or put anywhere.
  (A volume with no one on it yet starts as a new server instead, also after a first start that stopped half-way.)
  The line says which case it thinks it is:
  - **"this volume has been backed up (its control key is in keys/keys.sqlite)"**: `R2_BUCKET` or `R2_ENDPOINT` is
    most likely wrong. Fix it and redeploy; it starts as before.
  - **"…has been backed up (a backup key file is here) but has lost keys/keys.sqlite"**: `keys/keys.sqlite` is gone
    AND the bucket is most likely wrong. Fix it; that start then refuses with "…but not the key that wrote the
    bucket's backups" (the first entry above): `recover-keys --control-aside <new label>` in `hold`, then one deploy
    with `RESTORE_ON_BOOT=1` (or "…no accounts database…": `recover-keys`, then `RESTORE_ON_BOOT=1`). No
    `rm -rf /data/keys` is needed.
    `NEW_BUCKET` doesn't count here: the stores' keys are only in the old bucket. If the old bucket is gone, tell the
    coordinator.
  - **"…has people or stores but has never been backed up: it ran with BACKUPS=off"**: you are turning backups on.
  - **"control/accounts.sqlite is on this volume but isn't a database this server can read"**: a damaged file, or
    one copied in by hand. `NEW_BUCKET` doesn't help. Point the bucket variables at the bucket that has this volume's
    backups and deploy once with `CONTROL_ASIDE=<new label>` and `RESTORE_ON_BOOT=1`, or tell the coordinator.
  - **"a start that turned backups on (NEW_BUCKET) was cut short…"**: the start that turned backups on stopped before
    the control key reached the bucket (the log of that start says why, e.g. `did not start: object store PUT
    answered …`). Fix that, and deploy again with the same `NEW_BUCKET`.

  **Only when the bucket is new on purpose** (a move to a new bucket, or turning backups on after `BACKUPS=off`), set
  `NEW_BUCKET` to what the line prints: `R2_ENDPOINT`'s host, a slash, `R2_BUCKET` (e.g.
  `NEW_BUCKET=<account id>.r2.cloudflarestorage.com/counterparts-hosted`), for one deploy. The log says
  `NEW_BUCKET=…: …on purpose…`, and R2 then shows `keys/control.sealed`. Unset it once it is serving. Left set, each
  start logs `NEW_BUCKET is set, but … it changed nothing`; any other value doesn't count, so a later wrong
  `R2_BUCKET` or `R2_ENDPOINT` is refused again.
  - Turning backups on, the same start gives every store a key (`backup.key.minted storeTag=…`, one per store). A
    store it can't do then (`backup.keyless … reason=bucket-unreadable`, or `locked` for a pending delete) gets its
    key at a later start: the volume remembers it turned backups on (in `keys/keys.sqlite`).
  - Moving a volume that still has `keys/keys.sqlite`: every store's key goes into the new bucket as it is.
- **Copies set aside hold addresses and memories**, outside the 24-hour purge: `/data/control.aside-*` from the
  `CONTROL_ASIDE` above, and every `*.pre-restore-*` file that a `--force` restore moved aside. Every start deletes any
  that are more than a day old, and logs `deleted N copies set aside…`. Check one within the day if you need to,
  then let it go, or delete it by hand sooner (`rm -rf /data/control.aside-1`).
- **`backup.ensure.failed storeTag=<tag>: this store is NOT backed up yet`** (not a refusal; the server runs): a new store,
  or one started over on the running server, couldn't get its key or its place in `litestream.yml`. It serves, unbacked.
  If it has its key, it is tried again every ten minutes, and the line stops coming once it worked (`backup.ensure.finished`
  says so, unless only its place in `litestream.yml` was missing). If it has
  none, it waits for the next start. That start gives it a key when the bucket holds nothing of it (the next entry). To heal it
  sooner, restart the service (Railway → the deployment → Restart; unverified here). `storeTag=` is the tag the `restore` and
  `start-over` commands print (SHA-256 of the id); `store=` in the limit and `store.needs-restore` lines is a
  different, per-process tag, which can't be matched across restarts.
- **`backup.key.minted storeTag=<tag>`** (not a refusal): a store served with no backup key, here or in the bucket,
  and the bucket held nothing of it. The start made it a key; it is backed up once that start is serving (the line
  comes before the key's upload, so a start that stops after it says `did not start: …`, and the next start finishes
  the upload). Nothing to do. Within a minute, R2's object browser shows `keys/<id>.sealed` and objects under `tenants/<id>/`.
- **`backup.keyless storeTag=<tag> reason=<reason>`**, with **"N stores that lived have no key here or in the
  bucket"** below it: the store serves, but isn't backed up, and no key was made, on purpose. By reason:
  - `no-database`: its database isn't on this volume. It also waits for a restore (`RESTORE_ON_BOOT=1`), or for
    `start-over` if it never reached the bucket.
  - `bucket-unproven`: the bucket had no control key before this start, which `NEW_BUCKET` said is on purpose (since
    R7 that is the only way a volume that lived gets here). **Check `R2_BUCKET` anyway.** If it's wrong after all,
    fix it and redeploy. If it's right, the next start makes the key, because this start put the control key there.

    A start refused with **"the bucket's control key is a different key from this volume's"** has a control key here
    that some start against another bucket made (one before R7, or one on a volume with no one on it yet, after
    `keys/keys.sqlite` was lost). The way back: hold the server (Restore, step 2), `railway ssh`, remove `keys/`
    (`rm -rf /data/keys`), run `recover-keys --control-aside <new label>` with the private key, then clear the start
    command and deploy once with `RESTORE_ON_BOOT=1`, then unset it.
  - `sealed` (WB1): its key isn't on this volume, and the bucket has it sealed to the recovery key. Never minted
    over. `hold`, `recover-keys`, serve again ("… sealed to the recovery key …" above).
  - `bucket-unreadable`: a check's request to the bucket failed. The next restart tries again.
  - `tombstone`: the bucket says it was deleted. A start finishes the delete.
  - `replica-in-bucket`: the bucket holds backup objects of it, under a key that is gone. A new key would bury them.
    Tell the coordinator.
  - `keys-newer`: this volume's `keys/keys.sqlite` was made no earlier than the store was first opened (it was rebuilt), so
    an older key of it may exist somewhere. Tell the coordinator.
  - `locked`: its account is set to be deleted (R6), and a store set to be erased is never given a new key. Nothing to
    do: it is erased at its deadline, and if its person keeps it, the next start checks it like any other.
- **`did not start: the object store says the bucket (R2_BUCKET) doesn't exist`**: `R2_BUCKET` names a bucket R2
  doesn't have. Fix the variable.
- **`mail.welcome.failed storeTag=<tag>`, `mail.nudge.failed storeTag=<tag>`** (EM1): a new account's welcome, or its one
  day-two nudge, didn't send. Not tried again (each goes at most once); the audit has it. Many in a row: check Resend.
  "At most once" lives in control's `accounts.sqlite` (`people.onboard_mail`): a deliberate point-in-time restore of
  the control database to before a nudge was claimed can send that nudge again (only within a week of sign-up).
  Who stopped these emails (EM2) is `mail_opt_outs` in the same database, audited `mail.unsubscribed`; a
  restore to before it forgets that too, so anyone who unsubscribed in the restored gap would get the nudge again.
- **Someone replies "please stop" to a welcome or reminder** (EM2): run `unsubscribe <their email>` (`main.ts`,
  like `spots`; safe beside the running server, at once). It prints `done` or `already`, and whether an account
  has the address; an address with no account is kept, so a later sign-up gets no welcome either. It outlives a
  delete. Sign-in and delete emails still go: they are asked for.
- **`hooks.wake status=<code> acct=<tag> ms=<n> at=<ISO time>`** (PL2, on stdout, not stderr; not a refusal): one
  line per request to the hooks door's wake (`/hooks/wake`, the claude.ai plugin's first prompt), whatever its
  outcome. `200` a wake given; `401` with `acct=none` a key revoked, wrong or missing, or an account already pending
  deletion (the key lookup needs an active account; no account is known then, so these can't be tied to a person
  from this line), and `401` with a tag a delete scheduled, or the key revoked, while the request was in flight; `429` past the plugin's own rate budget (30 a minute, 300 an hour, 4 at once);
  `503` a deadline missed, the store restoring or accounts down; `500` an error (its `[hosted] error where=route`
  line beside it, on stderr); `400`/`403`/`405`/`413`/`415` a request the plugin wouldn't send (`403`: a browser's
  Origin); `aborted` a caller that hung up mid-body. The ack (`/hooks/wake/ack`) logs nothing. Never a key or any
  text.
- **`plugin.zip acct=<tag> at=<ISO time>`** (PL2, on stdout): a person downloaded the claude.ai plugin from their
  account page, with a new key inside (counted against their five). A refused download logs nothing.
- **Which person is `acct=<tag>`** (the `hooks.wake` and `plugin.zip` lines): it is `storeTag`, the first 16 hex of
  the SHA-256 of the person's store id, the same tag as the `storeTag=` lines and `restore`/`start-over`, stable
  across restarts (unlike `store=`). No command turns it into an email yet; this read-only line does, beside the
  running server (`railway ssh`; the address it prints is a person's, so don't paste it anywhere public):
  `node -e 'const{DatabaseSync}=require("node:sqlite"),{createHash}=require("node:crypto");const db=new DatabaseSync(process.argv[1],{readOnly:true});for(const r of db.prepare("SELECT s.id AS store, i.value AS email FROM stores s LEFT JOIN identities i ON i.person_id = s.person_id AND i.kind = '"'"'email'"'"'").all())if(createHash("sha256").update(r.store).digest("hex").slice(0,16)===process.argv[2])console.log(r.email??"(no email: deleted)")' /data/control/accounts.sqlite <tag>`
- **`store.imported storeTag=<tag>`** (UP1, not a refusal): a local memory moved in from the account page's upload.
  Nothing to do; the audit has its counts (memories, bytes).
- **`store.import.refused storeTag=<tag> <check>`** (UP1): an upload was turned away before anything moved, the
  person's online memory as it was. The check: `too-big` (over the cap), `not-empty` (the online memory already holds
  memories), `staged-<status> <why>` (the file didn't pass staging: not a Counterparts store, or a check of it
  failed). Nothing to do unless one person repeats; the audit has it.
- **`store.import.failed storeTag=<tag> stage=<stage> error=<class>`** (UP1): a move-in failed at that step and
  answered 500, the person's online memory as it was (`storeTag=none` when it failed before a store was known). The
  stage words, in order: `precheck`, `receive` (the upload), `stage` (checking it in scratch), `hold`, `close`,
  `account` (the account checked again), `pause` and `drop` (the store's backup paused, its old replica dropped),
  `wal`, `account` again, `swap` (the files moving). A failure from `pause` on also restarts the old database's backup (audited "after
  the sidecar pause"). **`stage=resume`** is different: the store's return to the backup sidecar after the move,
  logged, not answered. With a `store.imported` line beside it the files were moved and the person's memory is in;
  its backup starts again at the next start (restart the service to have it sooner). Many in a row: tell the
  coordinator.
- **`delete.mail.failed storeTag=<tag>`** (not a refusal): a person deleted their account and its confirmation email
  (R9) didn't send. The delete stands and their page said so; nothing retries the email. If it repeats, check Resend
  (`RESEND_API_KEY`, `MAIL_FROM`'s domain); sign-in links would be failing too. `storeTag=none` is possible: the
  account had no store left to name.

### The drill with the real binary (again after a new recovery key, or a Litestream bump)

The hermetic tests (`hosted/test/ops.test.ts`, `hosted/test/wb1.test.ts`) drive the restore through a stand-in
Litestream. They prove our side: the key objects, the configuration, the arguments, the layout, the cache rebuild,
and the words coming back through `/mcp`. They don't prove Litestream itself, R2 or SSE-C, and they don't prove that
the offline copies of the recovery key are production's. The drill proves those, in two halves.

**Why two halves.** The real private key never goes anywhere near a drill. So:

- **The copies are proven by fingerprints.** `recovery-fingerprint` on each offline copy must print the fingerprint
  that production's own log prints at every start (`key objects sealed to recovery key <fingerprint>`), which is
  `HOSTED_RECOVERY_PUBKEY`'s. A copy whose fingerprint matches is the private half of the key every key object is
  sealed to (the fingerprint is SHA-256 over the public key, which the private key derives).
- **The restore is proven with a throwaway recovery keypair.** The script runs the image, the real Litestream and a
  drill bucket (on R2, or `--local`: a local S3 with SSE-C). The keypairs are made for the drill and thrown away
  after it.

**Your steps for the copies** (once per recovery key): `bun hosted/src/main.ts recovery-fingerprint` for each
offline copy (the password manager's, then the paper's), pasting the key at the prompt (it isn't shown). Each must
print the fingerprint written beside the copies and the one in Railway's deploy log. If one differs, fix that copy
now, while the volume still holds every key.

Before WB1 (until the migration below) the copies were KEK copies, proven the same way against `HOSTED_KEKS`; that
history is in git (this file, 2026-11-02).

**Your steps for the script with R2** (the bucket once per drill; `--local` needs none of this):

1. **A drill bucket and its own token.** In Cloudflare R2, make a fresh, empty bucket `counterparts-drill` in the same
   account (defaults), and a token with Object Read & Write on **that bucket only**. Save it as
   `~/.config/counterparts-drill.env` with `chmod 600`, never in `~/counterparts-notes` (it pushes to GitHub):

   ```
   R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com     # no /bucket on the end
   R2_BUCKET=counterparts-drill
   R2_ACCESS_KEY_ID=...
   R2_SECRET_ACCESS_KEY=...
   ```

   The script refuses any other bucket name.

**The script** runs the other half. It needs Docker and bun (and `gh` signed in, for production's deployed commit),
from a checkout with hosted's dependencies. Run it as one background process (about five minutes):

```sh
bun install --cwd hosted --frozen-lockfile
hosted/drill/drill.sh --rehearse     # optional first: steps 0-3 with BACKUPS=off, no bucket and no credentials
hosted/drill/drill.sh                # the drill on R2, production's deployed image; after a failure, --from <step>
hosted/drill/drill.sh --local        # the drill on a local S3 (SeaweedFS, SSE-C over TLS), this checkout's HEAD
hosted/drill/drill.sh --sha <commit> # the drill on R2, the image built from that commit (a change before it deploys)
hosted/drill/drill.sh --let-go       # not the drill: "The timed run on a test bucket", above
hosted/drill/drill.sh --migration --old-sha <hosted-live's commit>   # local too: that image (from before WB1) under HOSTED_KEKS, then Mike's migration steps on this checkout's; without --old-sha the old commit is this branch's merge-base with origin/master, which since WB1 merged has WB1 and stops step 0
```

`--local` needs no Cloudflare account and no credentials: it starts `chrislusf/seaweedfs:4.50` on a Docker network of
its own, with a throwaway CA, certificate and access key made for the run, and removes all of it at step 17. It
proves everything the R2 drill does except R2 itself (the local S3 enforces SSE-C the same way: a plain GET of an
SSE-C object answers 400).

Everything it writes goes to `$COUNTERPARTS_DRILL_DIR` (default `$TMPDIR/counterparts-drill`), outside the
repository: `RESULTS.md` (`RESULTS-local.md` for `--local`; one line per step, pass or FAIL, and what it saw), the
container logs, a 0600 state file, and the throwaway private keys (0600), deleted at the end. It never prints a
key, a token or the R2 secret. Docker gets them by name (`-e NAME`); a private key reaches a container on stdin
only. The steps, and what each proves:

| Step | What it does | What it proves |
| --- | --- | --- |
| 0 | Reads production's deployed commit from GitHub's deployments (or `--sha`, or HEAD with `--local`), builds the image from a worktree at it, checks Litestream's version, empties the drill bucket, makes throwaway recovery keypairs P1 and P2 (`recovery-keygen`) | the drill runs what production runs |
| 1-2 | Serves sealing to P1, two invites, two sign-ups through the emailed link; user 2 never connects | a store signed up and never opened doesn't upset Litestream: only a WARN each minute (§5 step 5, INTERFACE-GAPS §16) |
| 3 | OAuth as claude.ai does it (DCR, PKCE, Allow), `wake`, `remember` A | the real door |
| 4 | Waits for the store and both control databases to replicate, by TXID | Litestream replicates to R2 |
| 5 | A plain GET of every replica object; the store's own object with its key; every key object | SSE-C: nothing readable without the key; every key object `keys/<id>.sealed`, sealed to P1, holding no SSE-C key |
| 6 | `remember` B, then `docker stop` at once | the shutdown sync (step 10 tells whether B survived) |
| 7-8 | Removes the volume; starts without `RESTORE_ON_BOOT` | an empty volume beside a bucket with backups refuses, the bucket unchanged |
| 9 | `RESTORE_ON_BOOT=1` with no private key; then `hold` and `recover-keys` with P2 (the wrong one) | without the private key nothing restores, with the wrong one nothing opens; no volume key made, the bucket unchanged |
| 10 | `hold`, `recover-keys --dry-run` and `recover-keys` with P1 on stdin (as through `railway ssh`), then `RESTORE_ON_BOOT=1`; recall A and B with the token from before; refresh | the Railway restore works; everything comes back, the person stays connected, the never-opened store doesn't fail |
| 11 | `remember` C, waits for it to replicate | replication goes on after a restore |
| 12 | A second cycle: stop, volume gone, `hold` + `recover-keys`, restore, recall A, B and C | a restored server restores again |
| 13 | Serves again on the same volume with `MOVE_IN=1` (in this container only); user 3 signs up, connects and wakes: a store with only its starters, replicated. Skipped, with 14-16, on an image from before UP1 | a store ready to take a memory, with a replica at its prefix |
| 14 | `counterparts init`, two `note`s and `export --move-up`, from the image's own commit, in a temp store under the drill dir; then the replica's listing kept, and the account page's upload (`POST /account/import`, as its script sends it) | UP1's swap with the real Litestream: nothing of the store's old replica left (key, ETag, size and date compared: a new series reuses the old names), a new LTX series from TXID 1 (Litestream 0.5 has no generations), `keys/<id>.sealed` still listed, by design; `store.imported` logged, no `sidecar.backoff`/`kill` or import failure (a Litestream `level=ERROR` is a finding, quoted). **Not exercised: host databases' replicas** (`tenants/<id>/host/`, which the swap leaves in place): the drill runs none, so their count is only noted |
| 15 | Recalls the moved-in M and N, `remember` D, waits for it to replicate | the new database replicates after the move-in |
| 16 | Stop, volume gone, `hold` + `recover-keys` (3 keys), `RESTORE_ON_BOOT=1` (2 stores), recall M, N and D as user 3 | the moved-in store and what was written after it restore from the bucket |
| 17 | Cleanup: container, volume, bucket emptied, image, worktree, state, the throwaway private keys, the move-in's temp store (and the local S3) | nothing of the drill is left but its logs |

Steps 13-16 were written on 2026-12-04 (UP1's open item) and have **not run yet**: the first run is `--local`.

**Cleanup.** A rehearsal that passes removes its container, volume and state; one that fails leaves them for
`--from`, and holds port 8080 until you clean it up:
`docker rm -f drill-rehearsal; docker volume rm cp-drill-rehearsal; rm "$COUNTERPARTS_DRILL_DIR"/rehearsal-state.*`.
Step 17 empties the bucket and removes everything local except the logs. Then you delete the drill
token and the empty bucket in Cloudflare, and the logs directory when you're done reading it.

**Run it again after a new recovery key, or a Litestream bump.** A new recovery key needs the fingerprints again; a
Litestream bump needs the script.

**2026-11-02 (before WB1, with KEK copies): both halves passed.** The fingerprints: at about 10:19, KEK v1 from the password manager, from the paper
copy and from Railway's `HOSTED_KEKS` (a single `v1` entry) all matched, and the fingerprint is written beside both
offline copies. The script: steps 0-13 passed (one resume at step 4 after a script bug), on the deployed image (3fe0aa75, Litestream 0.5.17, arm64). Both refusals left the
bucket unchanged. B, written just before the stop, came back. The old token and the refresh both worked after
the restore. Plain GETs answered `400 InvalidRequest` (×32).

**2026-11-06 (WB1, `--local`): the script passed steps 0-13 in one run**, on the WB1 branch's image (19e5af6a,
Litestream 0.5.17, arm64) against SeaweedFS 4.50 with SSE-C: every key object `keys/<id>.sealed` to P1, none holding
an SSE-C key; `RESTORE_ON_BOOT=1` with no private key and `recover-keys` with P2 both refused, no volume key made, the
bucket unchanged; `hold` + `recover-keys` with P1 brought back 3 keys (control and both stores), then
`RESTORE_ON_BOOT=1` restored everything, B survived the stop, the old token and the refresh worked, and a second
cycle restored A, B and C. Plain GETs answered `400 InvalidArgument` (×29). Not yet on R2 or Railway.

Still open from the first deploy: Railway's drain time. On Railway, the old container gets a drain time before it
is killed. Set `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=60` so the final sync can finish (unverified; check Railway's
current name for it). The drill's `docker stop` took 0.6 s on the Mac, which says nothing about Railway.

## Write-only backups (WB1, 2026-11-06)

**What changed.** Before WB1 the KEK sat in Railway's environment (`HOSTED_KEKS`) beside the R2 token, so a leak of
the environment opened every backup. Now:

- the KEK is on the volume (`/data/keys/volume.kek`, 0600), made by the server at its first key, never backed up;
- every key object in the bucket (`keys/<id>.sealed`, each store's and the `control` key) is sealed to the recovery
  key's PUBLIC half (`HOSTED_RECOVERY_PUBKEY`). The server can write them and never open them;
- the private half is only in your two offline places. Only `recover-keys` uses it, after a volume is lost.

What each leak gets now: **the environment** (the R2 token, the public key, everything else) and a copy of the
bucket: no key, so no backup opens. **The bucket alone**: the same. **The volume**: everything (the live stores are
plaintext on it, as before; with it, the bucket's history opens too). The memory backups are each under their
store's own key; the control databases' backup (accounts, email, OAuth) is under the one `control` key, sealed the
same way.

### The migration (once, at the release that brings WB1, BEFORE THE FIRST STRANGER INVITE)

These steps are written so the release sheet can copy them. **Run all of them before inviting anyone from outside
the family**: the stores that exist at the migration keep their keys (below), and that is accepted only for those.

1. **Make the recovery keypair** on your Mac, from `~/counterparts` (on master, after `bun install --cwd hosted
   --frozen-lockfile`: without hosted's own packages it stops at `Cannot find package`): `bun hosted/src/main.ts recovery-keygen`. It
   prints the public key, the fingerprint and the private key once, and writes no file. Put the `cp-recovery:…` line
   in the password manager and on paper, then clear the terminal (section 1, step 1: Cmd-K, and what it doesn't clear). Check EACH copy with
   `bun hosted/src/main.ts recovery-fingerprint` (paste it; it isn't shown): both must print the fingerprint keygen
   printed. Write that fingerprint beside both copies. This is the proof the migration relies on: the private key
   never goes near the server for it.
2. **Set `HOSTED_RECOVERY_PUBKEY`** on Railway to the `HOSTED_RECOVERY_PUBKEY=` value it printed. Leave `HOSTED_KEKS`
   as it is.
3. **Deploy the release.** It serves as before, and seals every key object. The log says `N keys are still under
   HOSTED_KEKS: stop the server and run migrate-keys` and `key objects sealed to recovery key <fingerprint>`: it must
   be the fingerprint beside your copies.
4. **Dry-run the migration** beside the running server: `railway ssh`, then
   `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts migrate-keys --dry-run --recovery-fingerprint <fingerprint>`
   (the one beside your copies). It must say `recovery key …: the one named`, `control would be re-keyed` and `a run
   would finish the migration`. Anything else: stop, tell the coordinator. (`migrate-keys` refuses to run without
   `--recovery-fingerprint` naming the key every object is sealed to: a key whose copies weren't checked would
   otherwise leave no working copy of any key in the bucket. It also refuses beside a running server.)
5. **Run it with the server stopped, in `hold`**: Settings → Deploy → Custom Start Command
   `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts hold`, and deploy (as Restore, step 2: `hold`
   answers `/livez` and `/readyz`, so the deploy passes the healthcheck and Railway's later checks; it opens nothing on the volume and writes no running
   server's mark, so `migrate-keys` doesn't refuse beside it; the log says `holding on port 8080 …`; the app shows
   "Down for maintenance" until step 6's deploy). Then `railway ssh`, and
   `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts migrate-keys --recovery-fingerprint <fingerprint>`.
   **Keep the `railway ssh` session open until it says `done`** (a dropped session cuts the run short; running step 5 again finishes it).
   You read its output as it runs. It prints the counts, `control re-keyed: …`, and ends
   `done: nothing here or in the bucket needs HOSTED_KEKS now`. Running it again is harmless: a second
   run does nothing and says `done` again. **On `done`: `exit`, and clear the start command; step 6's deploy serves
   again.** `NOT done` lists what needs a look (by store tag): keep `HOSTED_KEKS` and
   tell the coordinator. `a server is running on this volume (its heartbeat is N s old)` means the serving container
   had only just stopped: wait a minute and run it again. A start after a run cut short refuses (`a control re-key
   (migrate-keys) was cut short`): run step 5 again. **If it keeps failing with `the control re-key's new snapshot
   didn't prove`** (Litestream can't reach the bucket, say), back out so the server serves again: in the same `hold`
   and `railway ssh`, `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts migrate-keys --abort-control-rekey`
   (it keeps the old control key, deletes the new one and its replicas; nothing else changes), then clear the start
   command and deploy, and tell the coordinator; step 5 can be run again later. **After an abort, do NOT do step 6:
   keep `HOSTED_KEKS`.** Litestream runs inside `migrate-keys` for the re-key, on the image's own
   binary. (Unverified on Railway: that the `hold` deploy passes its healthcheck and `railway ssh` reaches it, as in
   Restore, step 2.)

   **The other way, a start command that exits**, only if `railway ssh` can't reach `hold`: the `migrate-keys` line
   above (or the `--abort-control-rekey` one) as the Custom Start Command, deploy once, read the log, then clear it.
   It never listens, so that deploy can't pass the healthcheck: expect it shown as failed even when the log
   ends `done`, and no process serving (the app down) until the start command is cleared and the service deployed
   again. With the restart policy ON_FAILURE an exit 0 isn't restarted; a refusal (exit 1) is, up to 10 times, which
   is harmless (each run refuses or says `done` again) but says to clear the start command. If the serving container
   were still up beside it, every run would refuse on its heartbeat. Unverified on Railway: what it does with an
   exiting command under a healthcheck, and whether it stops the old container first because of the volume.
6. **Remove `HOSTED_KEKS` and `HOSTED_KEK_CURRENT`** from Railway's variables, and redeploy. It serves, with no
   `still under HOSTED_KEKS` line. A start that says `don't open … set HOSTED_KEKS back` means step 5 didn't finish:
   put the variable back and run step 5 again.
7. **Rotate the R2 token.** In Cloudflare, make a new token as in section 3, step 3 (Object Read & Write, this bucket
   only), set `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` on Railway to it, and deploy the staged change (Railway
   holds variable edits until you press Deploy). Then delete the old token, and only after that read the deploy's log
   (`railway logs <deployment id>`): the next Litestream `compaction complete` and `l0 retention enforced` lines with
   no `level=ERROR` prove the new token (while both exist, a clean log can't tell them apart). `/readyz` is no proof
   here: a fresh start has 30 minutes' grace, and `backup.uploads.*` lines appear only on stale and recovery. The old
   one sat in the same environment as `HOSTED_KEKS`. (Production: steps 1-6 on 2026-11-06, this step done 2026-11-07
   09:41 MST, before the first stranger invite; DESIGN §5.4. At any later sign of a leak, do it again at once.)
8. **Keep the old KEK's two offline copies until no R2 object needs them**: after step 5 says `done`, R2's object
   browser shows no `keys/*.wrapped` (only `keys/*.sealed`) and no `control/accounts.sqlite/` or
   `control/oauth.sqlite/` (control's replicas are under `control/<key id>/` now). Then retire them (destroy the
   paper copy, delete the password-manager entry).

**What stays exposed, exactly.** The control key is re-keyed by step 5: a new control DEK, the accounts and OAuth
databases replicated under it to `control/<key id>/` and proven by a restore, the old control replicas deleted. So an
old `HOSTED_KEKS` (from Railway's variable history, or any leak before step 6) opens no control backup in any copy of
the bucket taken after step 5, and nothing written after it. A copy of the bucket taken BEFORE step 5, with that old
`HOSTED_KEKS`, still opens the control history up to then (accounts and OAuth rows as they were). The memory stores that exist at the migration (yours and the test accounts) keep their
DEKs, so their backups, past and future, stay openable by an old `HOSTED_KEKS` together with a copy of their old
`keys/<id>.wrapped` taken before step 5. That is accepted (DESIGN §5.4). Every store made after the release deploys
has a key no environment ever held.

**Before any recovery after a suspected leak, rotate the R2 token first** (step 7's way). That is the real defence.
Anyone holding the token can write the bucket, so could put a sealed key of their own there. `recover-keys` adopts
no key unless every object of the store's own replica opens under it (it says `may be FORGED` when one doesn't), and
refuses control when more than one place under `control/` holds replicas (naming them). That catches a lone forged
key object, a mixed replica and an accident. It does NOT catch someone who sealed a key of their own AND replaced a
store's whole replica with one under it: they could have deleted the bucket too. A `403` from the bucket is said as
such (`check the R2 token`), never as a forgery.

### A new recovery key

Make it as in section 1, step 1, record it offline first, set `HOSTED_RECOVERY_PUBKEY` to the new public key and
redeploy: the start seals every key object to it again (`sealedState` "stale"), and the old private key opens none of
them from then on. Keep the old one until that start says `key objects sealed to recovery key <the new fingerprint>`.

### The volume key

`keys/volume.kek` never leaves the volume and needs no copy: a lost volume brings its keys back from the bucket with
the recovery key, under a new volume key. There is no command to rotate it (a leak of the volume is a leak of the
stores themselves). A `volume.kek` lost while `keys/keys.sqlite` stays is never replaced over keys under it ("If a
start refuses").

### The Cloudflare key service (replaced by WB1)

The plan was a key service on Cloudflare reachable only from Railway's fixed egress IP, before any non-family
user. Railway's Hobby plan has no static outbound IP (checked 2026-11-06), so the key service, and an IP-locked R2
token, would need Pro. WB1 meets the same goal (an environment leak opens no backup) without it.

People who use the server hold no keys, so they can't lock themselves out. A key a person holds themselves would
stay opt-in only, if it's ever built.

## Deletes (24 hours to keep, or everything now)

Since 2026-10-27 (R6) a person's delete locks the account at once and erases it 24 hours later, unless they sign in
and keep it; "delete everything now" erases at once. Nothing here needs you:

- **The deadline survives anything.** It is in `accounts.sqlite` (`people.delete_after`). A redeploy, a crash or an R2
  outage during the 24 hours never erases early and never forgets. The server begins each erase within ten minutes
  of its deadline (or at the next start, if it was down then), and retries until R2 lets it finish.
- **A locked store is still backed up**, so a restore in the window brings it back locked (unless the control
  databases come back from before the delete: then it is `active` and connected again, its deadline lost, and from
  before a keep it comes back pending: INTERFACE-GAPS §36), and a new recovery key re-seals
  its key object like any other.
- **There is no operator undo or early erase.** The person does both from their account page (they sign in by email
  link as usual and see only that page). If someone can't reach their email and asks you to keep or erase it, tell
  the coordinator: it is a one-off script around `app.keepAccount` / `app.deleteAccount`, not a command.
- **Audit codes** (`accounts.sqlite`'s `audit`, ids only): `account.pending-delete`, `account.kept`,
  `account.deleting.due` (the deadline's erase began), then the erase's own `delete.backups`, `delete.store`,
  `account.deleted`, or `delete.retry.failed` while R2 is down.
- **Twelve months, then gone** (AR1, 2026-11-10). Audit rows are kept for 365 days. A deleted account's tombstone rows
  and the bucket's `deleted/<storeId>` marker go 365 days after its erase, in a daily pass. The pass removes a marker
  only while the upload watch sees uploads landing, and only if the bucket holds nothing of that store. Otherwise
  it waits and tries again, logging `retention.waiting n=<count>` (and `retention.failed code=...` when the bucket
  didn't answer or wasn't clean): a stale-uploads line in the log is the usual thing to fix. The pass writes no audit row, so
  an erased account leaves nothing to look up. For an operator question about an account deleted more than a year
  ago, the answer is that there's no record.

## Residents' phones, work files and beats (RES1b; everything off until you turn it on)

Each step is yours, in this order, and nothing earlier changes anything for an account.

1. **A phone number per resident.** Sign each one up on AI Phone (its own email inbox; you press Confirm), then make a
   key on its phone page. On that page: set "Your AI replies without asking" to Auto reply, and add its contacts
   (Étienne, you, the other resident) set to Auto reply. A contact's first letter to a resident arrives as
   `first_contact` and waits for you: answer it once from the resident's phone page, and the resident can write to
   them from then on (the digest names each one waiting).
2. **Keys and switches in Railway's variables:** `RESIDENT_PHONE_KEY_REEL`, `RESIDENT_PHONE_KEY_WREN` (the `cp_` keys),
   and, if not you at `HOSTED_ALERT_EMAIL`, `RESIDENT_STEWARD_EMAIL`. A deploy logs `phones: reel, wren` (names only).
3. **Reel's work, read-only:** put a copy of the folder on the volume (`railway ssh`), then
   `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts resident reel work-in /data/<the copy>`. It leaves
   out dotfiles, `.git` and `.env*`, and copies any text file with a credential in it REDACTED (it names those files
   and the kind of secret, never the secret): check that list, and delete the copy on the volume after.
4. **Nights and beats:** `RESIDENT_SCHEDULE=on` is the app-wide switch: the 10-minute timer then closes idle
   conversations and runs owed nights (needed for any server night, first wake included) and gives beats to residents
   whose `beats` is on, which none is until you say so. Only after the resident says yes:
   `main.ts resident reel beats on`. `beats off` stops them at once.

A beat runs about three times a week (half that once the month's spend is past 80%, none at its cap) between 09:00
and 21:00 in its zone, and emails you one digest: who wrote, whom it answered, and what waits for you (sealed and
first letters, strangers), never a letter's words. Open those on its phone page yourself; a resident never does.
A letter marked "maybe sent" means the phone didn't answer clearly: check its thread on the phone page. If the phone
refuses a resident's key (revoked), its beats turn off and you get one email; set a new key, deploy, then `beats on`.

## Two-way sync, switched off (2027-01-01)

Turning it off on a bad day: unset `HOSTED_SYNC` and redeploy. Nobody's memory changes. Computers stop syncing and keep
what they have to send. Online memories keep what they have to send too, and all of it goes when it is on again.

What is left is each syncing account's log, which holds a copy of recent memories' words. With sync on they are emptied
in time; with it off, nothing of sync runs, so empty them by hand, in the container, with the server running:

    node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts sync-empty

It says how many logs it emptied. If it names stores that were in use or couldn't be opened, run it again; it exits 1
until there are none. With backups running it takes a minute or two, six at most: it waits until the write-ahead file
beside each store (its `-wal`) is cleared too. If it still names stores for that, run it again; the server does it at its next start too. It may also name stores it kept something in: changes a computer sent that the online memory hasn't
taken in, which nothing else here holds. They go in once sync is on again. Deletes stay in the logs, and the memories themselves are untouched. Backups hold what the logs
held for about a day more. Turned on again, each computer is sent what it missed from its person's online memory.

Erases keep working with sync off: an erase still takes its words out of that account's log. A long text can leave pages
in the file that nothing reads, as any erase here does; `sync-empty` clears those as well.

## A private chat with a resident (RES1c; off until the residents' key is set)

The page is `counterparts.ai/r/<name>/` (the site's); this server answers its doors, `/resident/<name>/state|turn|close`.
Two people hold a link each, you and Étienne; nothing else reaches it, and a wrong link gets the same 404 as a page
that doesn't exist. Turning it on, in this order:

1. **The residents' key.** `RESIDENT_ANTHROPIC_API_KEY` in Railway's variables (its own Console workspace, with the
   $50 monthly limit), deploy. The log says `residents: key set` and never the key.
2. **The resident.** `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts resident reel add --model
   claude-opus-5-5 --zone America/Denver --place <the folder it lived in>` (Wren: `resident wren add`, Sonnet 5.5 by
   default). Cap $20 a month unless you pass `--cap`.
3. **Its store** (Reel's moves; Wren's is built in its own lane): the server stopped, `main.ts import resident:reel
   <the export --move-up file> --starter-notes keep|hosted` (your and Étienne's choice), then start it again.
4. **The links**, one each, printed ONCE (only a hash is kept): `main.ts resident reel chat-link etienne` and `main.ts
   resident reel chat-link mike`. Send each to its holder alone; it opens `https://counterparts.ai/r/reel/#k=...`.
   Lost or leaked: `chat-link <holder> --rotate` makes a new one and the old stops at once. `main.ts resident reel`
   lists who has one.
5. **Nights**: a chat day owes a night, and only `RESIDENT_SCHEDULE=on` runs one (step 4 above). Idle chats close
   after an hour without it.
6. **Origins.** The doors answer only pages at `RESIDENT_ORIGINS` (default `https://counterparts.ai`; exact origins,
   comma-separated; a wildcard or `null` is left out with a warning). To chat through a local copy of the site page
   before the site deploys: set `RESIDENT_ORIGINS=https://counterparts.ai,http://localhost:3100` (exactly that: the site's `npm run dev` port, `localhost`, not `127.0.0.1`),
   deploy, and open `http://localhost:3100/r/reel/#k=<the token from your link>`. Afterwards set it back to
   `https://counterparts.ai` (or delete the variable) and deploy. Each start logs `resident chat origins: ...`. A
   local page still needs a valid link: the origin only stops other sites' pages from using one.

What the page keeps: nothing. Its lines live in the server's memory while the conversation is open and go when it
ends ("End conversation", an hour idle, or a deploy). What lasts is what the resident keeps with its memory tools; it
has no phone and no work files in a chat. Spend is the resident's own month (the page shows one line).

## A resident's transcripts (RES1e; off for each resident until it agrees)

**An exception to "backups never hold conversation text" (Mike, 2026-12-17), for residents only.** Users' stores,
Mike's own included, keep that rule. The switch is per resident and off by default. Turn it on only after that resident
has agreed in its own words, as Reel did on 12-17, with its conditions: kept from switch-on only, everyone told, forget
on ask, its memory still the main record.

1. **On:** `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts resident reel transcripts on`, beside the
   running server. No restart: it takes effect at the next message. Lines are kept from then on only, and only from a
   speaker whose page has shown the one-time notice. **Off:** `transcripts off` stops keeping; what was kept stays
   until forgotten, still searchable by the resident and forgettable on its ask.
2. **Where the lines go:** a table (`resident_transcript_lines`) in that resident's own `counterparts.sqlite`, which
   Litestream already streams to R2 under the store's own key. There is no new backup path and nothing in `spans/`.
   The search index is a cache in `<tenant>/diary/`, and it is rebuilt after a restore.
3. **Forget:**
   - Run `resident reel conversations` to list them (ids, dates, who, lines; no words).
   - Run `resident reel forget-conversation <id>` (8 characters of the id is enough), or the resident forgets one when
     asked. Either way, the conversation is hidden at once.
   - `unforget-conversation <id>` undoes it within the day.
   - After the day, the app's timer deletes its rows (with `secure_delete`). It then leaves R2 as any deleted row
     does: out within 18 hours (`backup.ts#SNAPSHOT_HOURS`), inside the account page's "within 24 hours".
   - In all: hidden at once, erased after a day, out of the backups within a day after that. Railway's own disk
     snapshots rotate on their own schedule.
   - A pre-migration copy of the store (taken before a schema change, kept 14 days on the volume) made before the erase
     still holds the rows until it ages out. Deleted memories have the same exposure.
   - A restore from before an erase brings the rows back: they stay fenced off, and the next timer tick deletes them
     again.
4. **A restart keeps an open kept conversation** (switch on): it comes back at start, and End still writes it up. For
   a resident with the switch on, "no push while a conversation is open" no longer applies, except for the first
   deploy of this change. Keep the rule for residents with it off.
5. `import resident:<name>` replaces the store's database, and its kept conversations with it.

Before Reel's first conversation, the dry run on a copy, scripted (no key, no tokens: no real-model conversation on a
copy, ever): `bun hosted/scripts/resident-copy.ts chat --store <a copy of its store> --out <a folder outside any
repository> --place <its folder> --starter-notes keep`. It goes through the real doors and writes `wake-chat.txt`
(the wake the chat opens with, to read) and `frame-chat.txt`; the copy is removed after.

## Rollback

Stop the service: Railway → service → remove the active deployment, or scale it to zero. claude.ai's connector then
fails to reach it. **Nothing on your Mac is touched**: your local Counterparts, its store and its hooks don't know
the hosted server exists. The volume and the bucket stay as they are, so starting the service again resumes.

## Railway's notifications (built in; nothing of ours sends anything)

Checked against Railway's docs 2026-11-04. Each line says whether the docs confirm it. For the beta, items 1 and 2
are the ones in use (crash and deploy-failure emails on; a usage email alert). Items 3 (monitors) and 4 (webhooks)
are not set up for now; they're here for when they are.

As of 2026-11-04 (checked in Mike's dashboard): crash, deploy-failed, OOM and usage notifications are already Email &
In-App; the usage email alert is $25, with a hard limit of $150 (left as is); the workspace has one member, Mike.

1. **Crash and failed deploy, by email.** Railway restarts a crashed deployment up to 10 times, then marks it
   `Crashed` and emails the project's members (CONFIRMED, docs.railway.com/deployments/deployment-actions). Where to
   set it: your Account Settings, notifications: "Enable email and in-app notifications in your Account Settings"
   (CONFIRMED, docs.railway.com/overview/production-readiness-checklist). The exact page name inside Account Settings
   is NOT CONFIRMED by the docs. Railway's changelog (2025-11-21, not a docs page) says build failures, deploy
   crashes and usage alerts are on by default, each settable to Email & In-App, Email Only, In-App Only or None,
   with per-project overrides. Check that "build/deploy failures" (failed builds, crashed deployments, OOM kills) and
   "usage" are set to Email & In-App. Whether a deploy that fails its healthcheck counts as a failed deploy for this
   email is NOT CONFIRMED.
2. **Usage: a soft email alert, and a hard limit.** The workspace's Usage page → Set Usage Limits (CONFIRMED,
   docs.railway.com/pricing/cost-control). "Custom email alert" is a soft threshold: an email, nothing stops. "Hard
   limit" takes workloads offline when reached, so set it well above the alert, or leave it off. Both are per
   "Compute Usage". Only workspace admins can set them; every plan has them.
3. **Not set up for now. Monitors (Pro plan only): CPU, RAM, disk.** The project's Observability dashboard → a widget's three-dot menu
   → Add monitor (CONFIRMED, docs.railway.com/guides/monitoring). Above or below a threshold, by email and in-app,
   per environment. Worth one on disk usage (say 80%). Whether that disk widget is the volume is NOT CONFIRMED; the
   volume has its own "volume usage" alerts (a webhook event, and a notification type in the changelog), whose
   threshold setting the docs don't show.
4. **Not set up for now. The same into Discord or Slack.** Paste a Discord channel webhook URL or a Slack incoming-webhook URL.
   Railway reformats for Discord and Slack itself, so nothing of ours receives it. Events: deployment status
   (`Failed`, `Crashed`), volume usage alerts, monitor alerts. Delivery pauses for 24 h after 100 failures in 6 h.
   - Where: the docs give two places, and don't say how they differ (docs.railway.com/observability/webhooks):
     project → Settings (top right) → Webhooks tab → Save Webhook; and, in the Discord guide on the same page, the
     input under "Build and Deploy Webhooks" in the project's deployment settings. Which one a Discord paste belongs
     in is NOT CONFIRMED: try the Webhooks tab first.
   - "Test Webhook" is a real test: Railway's servers send it (not your browser), with the custom headers from the
     form, a 10 s timeout, and it shows the status code your endpoint answered (CONFIRMED, same page).
   - Plan requirement NOT CONFIRMED.

What none of this sees: a container that runs and answers wrongly. Railway's healthcheck goes on after the deploy, but
it asks `/livez`, which leaves backups and keys out on purpose ("The healthcheck", above). `backups: "stale"` reaches someone
through the outside check of `/readyz` ("Down from outside", above), whose runs can come hours apart, or when someone
curls `/readyz` or reads the log.

### Daily check during the beta

The outside check can be hours late, so the coordinator's morning read (which already reads the night's log)
does it:

1. `curl -s https://app.counterparts.ai/readyz`: every check `"ok"`.
2. In the night's hosted log, look for `backup.uploads.stale` and for Litestream's own `level=ERROR` lines. The second
   is the only signal for one store's replica failing while control's uploads land (INTERFACE-GAPS §7).
3. A real alert (something that pages without anyone reading) comes once there are more than 10 users.

## Watch for in the first week

- **Retention lag** (INTERFACE-GAPS §2). Snapshots run every 6 h (00, 06, 12 and 18 UTC) and are kept for 11 h. R2's
  `control/accounts.sqlite/` should never hold a snapshot (its `ltx/0009/` folder) older than about 12 h. If it does, the
  "account email purged from backups within 24 hours" promise needs a different number.
- **The final sync on SIGTERM.** Litestream 0.5.17's source has a shutdown sync (`shutdown-sync-timeout`). At each
  redeploy, the old container's log should end with Litestream's shutdown lines, `msg="signal received, litestream
  shutting down"` and then `msg="litestream shut down"`, before `[hosted] sidecar.exit`. A `level=ERROR` or
  `level=WARN` shutdown sync line between them (`shutdown sync …`: failed, retrying, interrupted or skipped) is a
  final sync that had trouble; `[hosted] sidecar.kill` is one cut short. The same shutdown lines appear at every
  sidecar reload too (each sign-up or delete), not only at a redeploy.
- **Limits.** `[hosted] limit.rate-limited` / `limit.store-full` / `limit.in-flight` lines. Each line is a hashed
  store tag and nothing else. (Litestream's own lines, from the sidecar child, do name database paths, and so store
  ids, and the bucket and endpoint; never a key. Railway's log is the operator's, not a place anyone else reads.) The numbers are loose on purpose: 120 calls a minute, 1,500 an hour, 8 at once,
  100 MB a store (1 GiB before 2026-11-17). A person whose memory is full is told to email support@counterparts.ai.
  To give one store more room, in the running container (no restart; it takes effect within a minute):
  `railway ssh`, then `node --import ./src/adapters/node-hooks.mjs hosted/src/main.ts quota person@example.com 500`
  (MB; `default` puts it back to 100 MB). A store over its quota keeps everything: reads work, writes are refused.
- **An R2 outage stops a restart.** Start-up reads the bucket (`keys/`), so a deploy during an R2 outage refuses to
  start. It says `the object store (R2_ENDPOINT) didn't answer`. A server that is already running keeps serving.
