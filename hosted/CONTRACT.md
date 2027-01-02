# hosted/ — the hosted server (app.counterparts.ai)

**Added 2026-10-26** (online plan OL2). A working default for a private beta of up to about 20 people. The design and
its open questions are in `docs/hosted/DESIGN.md`; this page states what the built code keeps.

## Purpose

claude.ai's chat reaches a memory only as a remote connector. This package serves many people's stores from one
process, behind our own accounts and OAuth: one person, one store, one door at `/mcp`.

## What it is, and is not

- **A private package, never published** (`"private": true`). It ships as a container. It is not in the npm
  tarball: the root `package.json` `files` lists `src/` and named docs, and `hosted/test/boundary.test.ts` pins that.
- **It imports the core by relative path** (`../../src/...`), at the same commit. **Nothing in `src/` imports it**,
  and the boundary test pins that too. The core stays zero-dependency, and its inbound-only network guard
  (`test/claude-code.test.ts`) keeps describing `src/` truthfully.
- **Its outbound connections are listed in one file**, `src/egress.ts`, and pinned by a test. A new destination is a
  review event.
- **It runs on Node 24 in production** (DESIGN Q6). Its tests are written with `node:test`, so the same files run
  under Node and under `bun test`. CI runs both.

## Guarantees (built so far)

1. **The store comes from the token and nothing else** (`src/server.ts`). No path segment, header or argument names a
   store. A request with no valid bearer token gets `401` with the `resource_metadata` pointer, and no store opens.
2. **A store id is 128 random bits in lowercase hex**, and no other string ever becomes a path. The id is checked for
   shape and for containment (`isWithin`) on every open (`src/tenants.ts#tenantDir`).
3. **One `McpServer` per store, each with its own queue.** Handles are never shared or reused across stores. An LRU
   plus an idle sweep closes unused stores. A store in use is never closed. A request arriving while its store closes
   waits, then reopens it. `close(storeId)` (account delete) waits on a promise until no call holds the store, never
   a poll of the queue (the 10-26 review: a poll froze the process when it raced an in-flight request), and drops
   the store's worker: its owed run is forgotten and a running child is stopped.
4. **The worker child's environment is allow-listed** (`workerEnv`). `spawn.ts#planSpawn` starts from the parent's
   whole environment; the pool passes on only `PATH`, the locale, `TZ`, `TMPDIR` and, by name, the `COUNTERPARTS_*`
   values the plan pins plus the static weights dir (`WORKER_COUNTERPARTS_ALLOW`), never a prefix match. The child's
   `HOME` is its tenant dir.
5. **At most one worker per store, and at most `max` in all.** Extra boundaries coalesce into one more run.
6. **The call log holds ids and codes only**, plus the store as an HMAC under a per-process salt: matchable, not
   nameable. It never holds a token.
   - **A client connecting leaves one `[hosted] mcp.client` line** (2026-12-26, `server.ts`, thinned by `saidAt` per store
     and client): how its sign-in was recognised (`oauth.ts#signInWord`), its name and whose results it gets. Only an
     app we don't know that signs in by address has its address's host said.
7. **`/mcp` refuses** anything but POST (`405`), a foreign `Origin` (`403`), and a body that is not
   `application/json` (`415`). The last closes the local door's `text/plain` simple-request hole.
   - Each refusal is one plain sentence (DIR1, `server.ts#DOOR_WORDS`): what happened and what to do,
     never anything the request sent.
   - **A foreign Origin is any not on `MCP_ALLOWED_ORIGINS`** (DIR1): exact origins, empty by default.
     A listed one (MCP Inspector's web page while testing) gets its preflight answered and
     `Access-Control-Allow-Origin` on every answer, the 401 included; a call with no Origin (claude.ai's,
     Claude Code's, Inspector's command line) is served as before.
   - A token that can't be *checked* (`authenticate` threw, e.g. the accounts database is down) gets `503` with
     `Retry-After`, never `401`, so the client retries instead of asking the person to sign in again.
   - Only origin-form request targets reach a route. `//host/x` and absolute-form targets get `400`, so no route ever
     sees a host the client chose. Every published URL is built from `publicOrigin`.
   - Headers time out at 30 s and requests at 300 s, the same bounds as the local door.

### Accounts and sign-in (step 3: `src/accounts.ts`, `src/pages.ts`, `src/web.ts`, `src/egress.ts`)

8. **The person is the hub.** A person has identities: kind and value, unique, so phone numbers, passkeys and other
   AIs attach later as more rows. A person also has one store.
9. **Every secret is stored as its SHA-256**: login-link tokens, session tokens, invite codes, the browser binding,
   and the login code (§10a), hashed under its row's id so the table is no ready-made lookup table of a million
   codes. A copy of `accounts.sqlite` signs nobody in. For the code that holds because of the browser binding, not
   the hash: 10^6 SHA-256s recover any one code in moments, but a code is good only in the browser that asked
   (`browser_hash`, whose cookie the copy doesn't hold), and dies with its link at 15 minutes. The test greps the
   file for raw secrets, and checks each `code_hash` is 64 hex characters and never the code.
10. **A login link works once, for 15 minutes, in any browser, and only by a press** (11-25, the hosted funnel walk's
    leak 3; before it, only in the browser that asked).
    - **A GET never spends a link**, in any browser (`Accounts#peekLink` writes nothing): opening it shows a page with
      a button, so a mail scanner's prefetch neither burns a link nor signs anyone in. Only the page's POST spends it,
      CSRF-bound to the pressing browser's cookie and Origin-checked (§13).
    - In the browser that asked, the page says "Sign in". In another, it says "Sign in on this browser as
      you@example.com?", the WHOLE address (review of #860: whoever holds the link sees it one press later anyway, so
      masking protects nothing and only weakens the warning), since someone can be sent a link to another person's
      account. The browser that presses gets the session; the asking browser gets nothing.
    - The press ends any session the pressing browser carries. When that session is someone else's, the page says so
      before the press: "You're signed in here as X; this signs you in as Y instead" (a forwarded link is otherwise a
      silent login CSRF).
    - A CONNECT's link (an `/oauth/…` `next`) opened in another browser has no sign-in button (12-26): it says to go back
      to the app or window where the connect started and type the email's code there (`pages.ts#CONNECT_ELSEWHERE_WORDS`).
      The Allow page lives in the browser that started, the code works only there (§10a), and a press elsewhere would
      use it up; so the page spends nothing and signs no one in, and a press sent anyway gets the same page. One quiet
      link goes on to the ordinary page above, for the account page.
    - The single-use claim is one `UPDATE … WHERE used_at IS NULL`; a second press, from any browser, is refused.
    - A link finished in another browser is audited `login.link.other-browser` (no detail), counted by §40.
    - The email for a connect puts the code first, to type where the connect started, and the link second (12-26;
      `email.ts#signInMail`, `connecting`). Any other sign-in's email is unchanged, byte for byte (`test/connect-email.test.ts`).
10a. **The email also carries a 6-digit code, which works only in the browser that asked** (11-25, PR B): read the
    mail on a phone, type the code on the laptop. Typed in the "check your email" page's box (`POST /login/code`,
    CSRF- and Origin-checked; the box rides on every sent page, whatever the ask's outcome). The page leads with one
    recommendation, just under its heading and the same on every sent page: click the link, or type the code if it
    opens somewhere else.
    - Made with `crypto.randomInt`, kept as `login_links.code_hash` (§9). One use covers the link and the code: a
      good code spends the row as the press does.
    - `Accounts#useCode` looks only at THIS browser's latest ask of the last hour, and the code is good only when
      that ask was for the address typed on the page, is unused and unexpired, and has tries left.
    - **At most 5 tries per emailed code, i.e. per ask** (`login_links.code_tries`, taken by one guarded `UPDATE … WHERE code_tries < 5`
      BEFORE the compare, so a parallel burst can't pass it); then the code is dead and the link still works.
    - Every try that finds an ask costs that one write, refused asks' rows included (they carry a code nobody was
      sent), so the time doesn't say whether the address has an account.
    - Wrong, dead, capped (§14) and a browser that never asked all get the same 400 and the same words.
    - `code_hash TEXT` and `code_tries INTEGER NOT NULL DEFAULT 0` are added to `login_links` by `ALTER` at open:
      purely additive, safe twice. No other table changes.
11. **Sign-up never closes; the spots count** (WARM2, Mike 2026-12-03; SU1 2026-11-10 closed it at N, invite only
    before that). Any unknown address gets a sign-up link, spots left or not; the spots only count and alert (§42),
    and the hourly email cap below is the one brake on code-less sign-ups.
    - **Spots.** `spots set N` (stored in control's `settings`; never set ⇒ 0) is the accounts hosted takes in all.
      Spots left = max(0, N − people), counting every person but a `deleted` tombstone and a reviewer's account
      (§11a, `people.kind`): invited ones and a pending
      delete count, an erased account frees its spot. The person, the verified email identity and the store are made
      at the click, in one `BEGIN IMMEDIATE` transaction; a link never clicked takes nothing. With none left (N
      reached, or never set) the click still makes the account (WARM2): there is no "full" page any more.
    - **Invites** (now only the `/login?invite=1` field shows them) still mark who came by a code. A code is spent at the click, in that same transaction. A code expires 7 days after it
      is made unless `invite --expires <days>` (1 to 365) says otherwise (G1 L4, 2026-11-04). Codes made before that
      default have no expiry and stay valid until used. A code that isn't good (mistyped, expired, used up) is no
      code: the address signs up as anyone does.
    - **`GET /spots`** answers `{"left": n, "open": bool}` and nothing else, with no auth, kept 5 seconds, and
      `Access-Control-Allow-Origin` only for `https://counterparts.ai` (`Vary: Origin`). `left` is within a public
      window (Mike, 2026-11-17; `accounts.ts#publicSpots`): the window is min(N, (floor(people / 100) + 1) × 100) and
      `left` is max(0, window − people), computed per read with no state. Since WARM2 the window is (floor(people /
      100) + 1) × 100 with no cap at N, so `left` is never 0, and `open` is always true. Display only; the alerts
      (§42) track the hard N. The `spots` command prints both.
    - **The hourly email cap** (EC1, 2026-11-10; WARM2: always on, since sign-up never closes). `spots emails M`
      (stored in control's `settings`; never set ⇒ 100) is how many sign-in asks a clock hour counts. The count is a row per hour in
      control's `email_hours`, so a deploy or restart doesn't reset it. Every well-formed ask counts alike,
      member or not, in the same commit as its `login_links` row; past M an address with no account and no live
      invite code gets no email (a mistyped, expired or used-up code is no code here). A member still gets their
      sign-in link, and a live code still gets its sign-up link: it passes this cap as it passes the spots, so a
      stranger's flood can't block the people invited (#804 review). The page is chosen from the cap's state before
      the ask, so it's the same for all of them (§12). The per-IP and per-address limits (§14) stand in front of it as before.
11a. **A reviewer's account** (DIR1, 2026-11-10; the directory's test-account credentials). `main.ts
    reviewer <email> [--days N]` makes a NEW person at an address the operator controls (refused for
    one that has an account, so never a real person's), past the spots, and prints a sign-in code once
    (`cpr_`, stored as its SHA-256 in `reviewer_codes`, 90 days by default, 365 at most). That code in
    the login form's code field beside that email signs the browser in, with no email; `reviewer revoke
    <email>` ends its codes, its web sessions and every OAuth grant (`OidcStore#revokeAccount`), so a
    connection made with the code is refused at its next call; an erase deletes them too. When all of an
    account's codes have expired, start-up and the ten-minute timer end it the same way
    (`Accounts#endExpiredReviewers`), so expiry ends existing connections within about ten minutes, not
    only new sign-ins. Revoke only ever touches an account the command made (`people.kind = 'reviewer'`),
    and such an account takes no public spot. The lookup by the code's hash runs for every ask, so a
    wrong code costs like any ask and goes on as an invite code. Anything typed there that isn't a live invite adds
    one line to "Check your email" ("If you were given a password, it didn't match..."), the same for every address
    and every kind of miss, and is never written back into the page (2026-12-22).
12. **The login page never says who has an account.** It shows the same words whether a link went out or not (they
    change with this hour's email cap, never with the address: "lots of people are signing up right now" is said to
    everyone alike once the cap is reached, chosen by the count read before the ask), and
    the email is sent without being awaited, so the response time doesn't say it either. Every ask, refused or not,
    writes one `login_links` row in one commit (a refused one is dead on arrival and keeps no address), so the disk
    write doesn't say it. Rows a day past expiry are swept by the next ask.
13. **Every form is CSRF-bound** (an HMAC of the browser cookie, and on a signed-in page of the person it was shown to, so
    a page opened as one person does nothing once the browser is signed in as another) and Origin-checked. After login, only our own paths
    (`/account`, `/dashboard/`, an Allow page) are followed, checked on the path AFTER dot-segments resolve: `//evil`, `/\evil`,
    `/oauth/..//evil` and schemes all fall back to `/account`. Under `/oauth/` only an Allow page
    (`/oauth/allow/<uid>`), and bare: no query, no fragment (ACC2, 2026-12-04). Never `/oauth/authorize?…`, whose
    query would name a client and where its answer goes.
14. **Rate limits on the login form**: 20 an hour per IP and 5 an hour per address. The code box (§10a) has its own,
    taken before the code is read: 20 an hour per IP on every try, and 10 an hour and 20 a day per address, taken
    only once the browser's ask is known to be for that address (`pages.ts#CODE_LIMITS`); any full, or any error
    taking them, refuses the try (closed). So a stranger can't spend an address's code caps by typing it alone: each
    ask emails the person. But they CAN by asking: four asks for the address from their own browser (under the
    form's 5 an hour) and five wrong codes each fill the 20 a day, and the person's own code is then refused for up
    to 24 hours, in the same words. The link still works throughout, so this blocks only the code; the person gets
    an email per ask. They live in memory, which suits
    one instance. Behind the proxy, the IP is the LAST `X-Forwarded-For` hop (the one the proxy appended), never the
    first (the client's own words). One proxy hop is assumed; check the header's shape on the first Railway deploy.
15. **Pages carry a strict CSP** (nonce'd inline style and script only), `frame-ancestors 'none'` and `no-store`.
    Cookies are `HttpOnly; SameSite=Lax`, and `__Host-` + `Secure` on https. With an https origin EVERY response
    carries `Strict-Transport-Security: max-age=31536000; includeSubDomains`, set once before routing, so the pages,
    redirects and the OAuth library's answers have it too (G1 L1). `includeSubDomains` on `app.counterparts.ai`
    covers only names under it, never the site at the apex or `www`.
15a. **Another way in** (JS1, 2026-11-13): `Accounts.signUpWithIdentity` / `personByIdentity` make or find a person
    by a non-email identity the caller has verified (not `email`, which stays the link's). It skips the spots, though its people still count in `spots().people`, so on a control database shared with email sign-ups they use those up (the
    caller gates sign-up), returns a pending-delete person rather than making a second, and after an erase makes a
    new one. The email path is unchanged.
15b. **The morning share, as a product wants it** (2026-11-13, an experiment, lightly held): `AppOptions.shares`
    (`"off"`) and `sharesPerWeek` are written into each store's `config.json` (the worker's night reads them there)
    and handed to the store's own server. Absent: on, no cap, as before. The rule is `core/dream`'s. With
    `nights: "first-chat"` the night runs in the person's chat, so its share words are written there before the
    finish holds them.
15c. **A host's evening and its wakes** (2026-11-16; defaults unchanged): `AppOptions.sessionTtlMs` reaches each
    store's server, so a host that closes the evening hours later (the journal's ~03:00 night) still names a live
    session; absent, 4 hours (since 2026-12-23 a NAMED id is taken for a week either way, mcp CONTRACT question 5;
    this still sets which chat a call naming none files under). `AppOptions.wakeBudgetBytes` is written into each store's `config.json` as
    `injectionBudgetBytes`, so every `wake` is composed for its moment rather than delivered as the last published
    bundle, and the worker publishes to that budget too; absent, no key, and wakes are delivered as published.
    Under `storeClock` the worker child is handed the clock's offset (`STORE_CLOCK_OFFSET_ENV`) and opens its
    counterpart on it, so it dates the store as its server does.
15d. **A briefing that keeps up with the day** (2026-12-22; `src/refresh.ts`): on a store with no wake budget, a write
    that puts the published bundle behind is followed by the store's ordinary worker, a minute after the last write and
    at most ten after the first; one such run at a time over all stores, so a worker slot is left for wakes. None for a
    paused place, a retired store, or a write from before the person's midnight (the next day's first wake renders for
    its own day). `wake-refresh.due` beside the store outlives a restart, and `Tenants#resumeRefreshes` reads it at
    start-up. One refused while the place was off or paused is asked for by the call that turns it on again; a write
    that lands while a refresh runs asks for another. Every open has the person's zone (`TenantsOptions.zoneFor`), so a
    refresh is for their day. A failed run isn't repeated until the next write, wake or start. A chat opened sooner is covered by its
    own wake on a small store (`Counterpart#catchUpWake`); a larger store's reads the bundle as published. A save from
    /try/ asks for its refresh and has it started at once (2026-12-23, `Tenants#refreshNow`): a new account has no
    bundle yet, so nothing else would tell its first chat what was saved. One that fails never fails the save.

### OAuth 2.1 (step 4: `src/oauth.ts`, `src/oauth-adapter.ts`, `src/app.ts`, `src/main.ts`)

16. **oidc-provider 9.13.0, pinned exactly, does the protocol** (DESIGN Q1): DCR, CIMD, PKCE S256 only, resource
    indicators, opaque tokens, refresh rotation, revocation, and `iss` on the response.
    - CIMD is an experiment in this version (`ack: "draft-02"`), so every upgrade is a test run and a changelog read.
    - `token_endpoint_auth_methods_supported` is exactly `["none"]`. Together with
      `client_id_metadata_document_supported: true`, that is what makes claude.ai choose CIMD.
    - **Every registered client is public, with no scope of its own** (GM1, 2026-12-02). Before the library reads
      a JSON registration, its `scope` is dropped and its `token_endpoint_auth_method` set to `none`, whatever was
      asked (`client_secret_basic`, `client_secret_post`, or nothing): it answers 201 with `none`, no secret, no
      scope. What a client gets is settled at Allow (`memory`). At the token and revocation endpoints a `Basic <id>:<anything>`
      header is read as that client's id alone (moved to the body, the header dropped) when the body names no
      other id; no client here has a secret to check. Everything else registration refused, it still refuses.
17. **A token is for `/mcp` and nothing else.** Another resource is `invalid_target` at authorize. `authenticate`
    checks:
    - expiry;
    - the audience (`/mcp` or `/mcp/`);
    - the `memory` scope;
    - that the **grant still exists**, so a disconnect or a reused code stops the token on its next call, with no
      cache;
    - that the person is live.
18. **No bearer value is stored.**
    - Access tokens, refresh tokens, authorization codes and registration tokens are kept under `sha256(id)`, with
      their `jti` stripped from the payload. A test greps the control files for the live tokens.
    - Grant and client ids stay readable: they grant nothing by themselves.
19. **The Allow page**:
    - requires our own signed-in person;
    - belongs to the browser that started the authorization (the library's interaction cookie);
    - is CSRF-bound, with `frame-ancestors 'none'` and `form-action 'self'`: every answer to it (Allow, Deny, no
      `memory`, the loop guard) is our own 200 page whose meta refresh goes to the library's resume, never a
      redirect, so a redirect URI that bounces on to another origin (Google's relay, GM1 2026-12-02) isn't blocked;
    - names the app by where it really is: a CIMD client by its URL's host, a registered one by its return host
      FIRST, with its self-declared name after as a quoted claim. Only a loopback http return is "an app on this
      computer". Each host is said once, whole (never cut to a registrable domain: on a shared platform that names
      the platform, not the tenant). **EXP1 (2026-12-06):** Gemini, known by Google's relay alone
      (`oauth.ts#isGeminiRelay`: https, one of the three relay hosts, every return under `/r/` or `/a/user_bound_custom-mcp-`, the `/a/` one assumed from Phone's test script,
      never by the name it gives itself), is "Gemini (Google)" (`allowName`); another app on the relay reads like
      any other. The name appears in the heading and the account line only; the whole send-back host is one muted
      line. The "Not you?" sign-in form names the app the same way.
    - A grant is reused without the page (the library's silent re-authorization) only while OUR web session is the
      same person as the library's own session. A sign-out of ours brings the page, and the login, back.
    - **Says whose memory, and offers another email** (ACC2, 2026-12-04): "You'll connect <app> to **x@y**'s
      memory" beside the buttons, and "Not you? Use a different email", a third answer of the same form (a POST,
      CSRF-bound, Origin-checked, behind the interaction cookie; a GET never signs out). It ends this browser's web
      session in the store (its cookie replayed is no one; audited `oauth.switched`, no detail), takes the library's own login out of this sign-in (below),
      and sends the browser to `/login?next=/oauth/allow/<uid>`, built from the checked path uid, nothing the
      form sends. The sign-in form says "Signed out. Sign in as someone else to connect <app>": the app looked up from
      the pending sign-in, never text from the URL, and only in the browser that switched (a `cp_switch` cookie naming
      that uid, an hour; the same address opened elsewhere names no app, since a registered app's name is its own
      claim and anyone can start a sign-in and send its address around). The emailed link carries that
      `next` as on a first connect and nothing more; the press lands back on the same Allow page, same client,
      redirect URI and state. The way back is single use: it is the pending sign-in, which the library ends when its
      answer is read and which expires with it (`INTERACTION_TTL_S`). An expired, finished or other browser's sign-in
      is a 400 "Start again from your AI" page, never a 500 or `/account`, and its switch signs nobody out.
    - **Whoever answers Allow is the one connected, even after someone else's Allow in this browser** (ACC2). The
      library's own login (its `_session`, set when an Allow last finished here) rides in each new sign-in; answered as
      a different person, its resume form-posted to its logout confirmation and the app got no code. So when the
      sign-in's copy names someone else (or on the switch), the copy is dropped first and that library login then ended.
      Connections don't hang on it (`expiresWithSession: false`), so the first person's AIs keep working.
    - **Allow grants `memory` and nothing else; any other scope asked for is recorded as declined** (CG2,
      2026-12-01). ChatGPT asks for `openid memory`: `openid` is never granted, so no ID token is issued and its
      token response says `scope: memory`. A GET authorize naming no `memory` and nothing but `DECLINABLE`
      scopes (`openid profile email`, Gemini's), or no scope at all, has `memory` added before the library sees
      it (GM1, 2026-12-02): the Allow page still asks, and only `memory` is granted. A refresh naming `memory`
      among other scopes, or only `DECLINABLE` ones, or an empty `scope`, is narrowed to `memory` (never wider:
      the library checks it against the refresh token); one naming anything else and no `memory` is
      `invalid_scope`. A request that still doesn't ask for `memory` (`admin`, `openid admin`, or a sign-in
      pushed by PAR) gets `access_denied` at Allow, and no grant or `oauth.allowed` row is saved. Only scopes the library could
      count (`DECLINABLE` in `oauth.ts`) are recorded as declined; anything else named is not stored. If the library
      still wants consent after Allow, the sign-in ends with `access_denied` back to the app and the grant that
      Allow made is removed (that one only: the person's other grants stay), never a second Allow page. The
      `oauth.allowed` row it wrote stays, followed by an `oauth.failed` row.
    - **The refresh narrowing relies on oidc-provider's "already parsed body" fallback**
      (`shared/selective_body.js`: once the stream is spent it reads `req.body`). Every form token request goes
      through that pre-read (UTF-8 or no charset; other charsets are left to the library), so if a library upgrade
      drops or changes that fallback, every token request breaks: **every oidc-provider upgrade runs
      `hosted/test/cg1-chatgpt.test.ts` and `hosted/test/oauth.test.ts`**.
    - **A connection is not tied to the library's 24 h login session** (`expiresWithSession: false`, 2026-12-01).
      Its codes and tokens live by their own TTLs and end by disconnect, revoke, a replayed refresh token, or
      account delete (`revokeAll`). Suspension pauses them (`isLive` gates `authenticate` and `findAccount`) and
      restoring the account revives them. Signing out of the web pages ends no connection, as before; a second
      sign-in of the same app in the same browser leaves the first connection working. Tokens minted before this
      carried the binding in their own payload (copied forward on refresh); the OAuth store clears it when it
      opens, once, and logs how many.
      - **Known trade-off:** each refresh rotation gives a fresh 30-day refresh token, so a refresh chain now
        lives until the grant's own TTL (5 years), a disconnect, or a replay (a stolen token used after the
        real client's next refresh, or the other way round, kills the grant). The 24 h session was never a
        meant limit; no cap is set here.
20. **Discovery.** Protected Resource Metadata is at `/.well-known/oauth-protected-resource/mcp` and the root form.
    The authorization-server document is at both `/.well-known/oauth-authorization-server` and
    `/.well-known/openid-configuration`. Every URL is built from `PUBLIC_ORIGIN`: requests reach the library with
    `Host` pinned to it and `X-Forwarded-Host` dropped, because the library builds endpoint URLs from the request.
    - **DPoP and RP-initiated logout are off** (G1 L2, L3, 2026-11-04; both on by default in oidc-provider 9):
      `authenticate` never checks a DPoP binding, and no ID tokens are issued, so neither is advertised and
      `/oauth/session/end` isn't served. Our `/logout` is the sign-out; it still doesn't end the library's own 24 h
      session (NOTES).
21. **The CIMD fetch** goes through `egress.ts#cimdFetch`. On Node the library applies its own guard: https only, no
    redirects, a 2.5 s timeout, a body limit, and a refusal of special-use IPs (checked on the connected socket, so
    DNS rebinding doesn't pass). A Node-only test proves the guard reaches our fetch. We add https-on-443 only.
    - **The library fetches nothing else a client names.** `sector_identifier_uri`, `jwks_uri`, `jwks`,
      `backchannel_logout_uri` and `request_uris` are refused at registration and in CIMD documents, and every body
      limit is finite. One exception (CG1, 2026-12-01): a CIMD document's `jwks_uri`, `jwks` and
      `token_endpoint_auth_signing_alg` are deleted unread and its `token_endpoint_auth_method` set to `none`, so it
      is a public client like every other (ChatGPT's document names keys and `private_key_jwt`, and says it does
      `none` too). No client is authenticated by key, no key set is fetched, PKCE binds the code; a
      `client_assertion` at the token endpoint is not a parameter this server reads (it offers only `none`).
      **A document that asks for key binding loses it here:** a client naming `private_key_jwt` (or any other
      key-based method) gets no key check at the token endpoint, so its codes and refresh tokens are redeemable on
      PKCE alone (a code with its verifier; a refresh token by itself, rotated on use), the same public-client
      model as claude.ai and Claude Code. That is an accepted trade-off (CG1 review, L1): this server keeps no
      client keys and fetches no key set, and the client's keys would bind only its own tokens.
    - **Redirect URIs** are https, http on a loopback address only, or a native app's own scheme.
    - **A client whose redirect URIs are all http on loopback is a native app** (DIR1, 2026-11-10; RFC 8252
      §7.3, and the connector auth doc's "accept a loopback redirect on any port"): its return may come on any
      port, with the same host and path, and the Allow page is shown every time. Claude Code's own CIMD
      document (`http://localhost/callback`, `http://127.0.0.1/callback`, no `application_type`) signs in
      this way; before, the library read it as `web` and refused `localhost:<port>`. https returns still
      match exactly.
22. **The entry point** (`src/main.ts`) needs everything named, and nothing falls back to a default:
    - `HOSTED_DATA_ROOT`: absolute, and never inside a live store;
    - `PUBLIC_ORIGIN`: https, except in a local `MAIL=log` run;
    - the mail key.

    `invite` prints one code, once, and says on stderr when it expires (7 days, or `--expires <days>`).

    `spots` prints N, the people there are, the spots left and the email cap (M an hour, and this hour's count);
    `spots set N` (0 to 100,000) stores N and takes effect at the next sign-up, no restart; `spots emails M` (0 to
    100,000) stores M the same way (EC1). Both stand behind the same volume check as `invite`. A bad N is refused.

    `signups` (`src/signups.ts`) prints the people there are now and the sign-ups per week (Monday 00:00 UTC), counts
    only, so its output can be pasted anywhere. It reads `people`'s dates and states on a read-only connection, needs
    no key or bucket, and makes, migrates and checkpoints nothing, beside the running server or on a stopped volume.
    A sign-up is a `people` row, made at the click with a redeemed invite or a spot (§11). With no database it fails
    and makes none.

    `funnel [--include-ours]` (`src/funnel.ts`, FUN1) prints, per sign-up week, each person's deepest stage (signed
    up, store opened, an AI connected, used, used in the last 7 days) and which AI the connected picked, in fixed
    words, counts only. It reads `control/accounts.sqlite` and `control/oauth.sqlite` the way `signups` reads (the
    same read-only open, fixed refusals) and opens no person's store. Our own, test and reviewer accounts are left
    out as one count: `OUR_ADDRESSES` plus `HOSTED_FUNNEL_OURS` (comma-separated globs), matched in SQL, so no
    address reaches the process.
    Under its tables, the last 14 UTC days of sign-in emails asked for against links used, new people first
    (`src/link-counts.ts`, 12-28): day totals in `day_counts`, pot `sign-in`, on the day the link was ASKED FOR, one
    address once a day, by link or by code. Counted by the sign-in page as it happens, an ask only after the answer is
    out (its time must not say whether a link was sent, §12); a count that fails is swallowed and said once
    (`links.count.failed`). Our own addresses and reviewers are not counted at all. Test: `link-counts.test.ts`.
    One line more: how often the page after Allow was shown, and how often that connect then finished, on the day it
    was shown (pages, not people). What ties the two is held in memory only, so a restart loses a finish.

    `mail [--include-ours]` (`src/mail.ts`, MAIL1) is the same read-only open (`funnel.ts#readFile`) over the same two
    files: per account not ours, the address masked in-process (`m***@host`; the only command here that reads an
    address, and prints only the mask), sign-up day, connected (a live grant, as `grantsOf`, or `last_seen_on`: what
    the nudge is handed), opted out (`mail_opt_outs`, by hash), and every `audit` row whose action starts `mail.` (a
    `mail.note.*` batch needs no code change here; a claim and its `.failed` row show once, as failed), with per-kind
    counts. It lists only what was audited.

    Optional, each off when unset (2026-11-17; `main.ts#opsEnv`), each trimmed, and a malformed one turns its feature
    off with a warning at start, never a refused start: `HOSTED_COUNTS_TOKEN` (§40; 24+ characters, no whitespace),
    `HOSTED_ALERT_EMAIL` (§42; one address), `HOSTED_STORAGE_ALERT_BYTES` (§42; a whole number of bytes),
    `HOSTED_OPENAI_APPS_CHALLENGE` (one token, no spaces: `GET` and `HEAD /.well-known/openai-apps-challenge` answer
    it as plain text, exactly, never cached; unset or blank, that path is an ordinary 404. `src/openai-challenge.ts`).
23. **Rate limits** on the open endpoints: 30 registrations an hour per IP, 600 token calls an hour per IP, and 300
    authorization starts an hour per IP (each can make the server fetch a CIMD document).

### A new person's store (OL1b's finding)

- **A store the server creates starts like a new install** (`tenants.ts#startNewStore`). Onboarding is set to
  `not_started`, so the first wake offers the first meeting.
- **Dreaming starts `ask`** (DIR2, Mike 2026-12-01, from the directory policy pass's O7): no setting is written, so
  the store reads the default, and the night runs in a chat only after the person says yes. Until then a new account
  started `auto`, as every local install still does (the roadmap's ruling of 2026-10-26, following Mike's 10-11
  "dreaming on by default"); an account made before keeps whatever it has. The setting is the person's wish; the
  host decides who starts the night.
  - On this host no path from the server or its worker spawns a night run (that is Claude Code's hooks alone).
  - The day's first claude.ai chat that owes a night is told (HN1, 2026-11-04): its wake claims the day
    (`dream_asks`, one row per calendar day, so of two chats one is told). On `ask` it answers, asks once, and runs
    the night with its own tool calls on a yes; on `auto` it runs the night first, then answers. A Gemini chat
    (GW1, 2026-12-05) is told only that the night runs in claude.ai or ChatGPT, and claims nothing; the door keeps
    each connection's client name, since one server per store serves them all. The person's own
    routine can run it too, through the `dream` tool, on either setting. Tests check that a new store writes no
    setting and plans only the worker (`runner.ts`) and no night run, that `dream` launch works, the first-chat
    night through the real socket (`first-chat-night.test.ts`), Gemini's one line, unclaimed, and an unknown
    connection id after a deploy saying nothing on a store that has had Gemini (and the night as before on one that hasn't) (`gw1-gemini-no-night-chain.test.ts`), and day two for a new account — asked once, a yes
    runs it, an `auto` account unchanged (`night-ask-default.test.ts`).
  - The src lane OL1d makes "auto on a hookless host spawns no night run" true in `src/` too, and makes launch refuse
    while dreaming is `off`.
- **A store that already exists is never re-initialized.**
- **Seams for a product on hosted** (JS1, 2026-11-13; defaults unchanged): `TenantsOptions.newStore` replaces
  `startNewStore` for a store an open creates, `TenantsOptions.nights: "host"` leaves the first-chat night out of a
  chat's wake (the host calls `dream` itself) and, since 2026-11-16, its handoff lines and "Open here now" too, and `AppOptions` passes both, and `storeClock`, through to `Tenants`.
- **Still owed:** the meeting's "where it lives" answer waits for OL3's hosted privacy copy.

### Keys, backups, export, delete (step 5: `src/keys.ts`, `src/backup.ts`, `src/egress.ts`, `src/app.ts`)

24. **One seam for the KEK, and it is on the volume** (WB1, 2026-11-06). All wrapping and unwrapping goes through
    `KeyWrapper`, and the KEK version rides on every wrapped value. The KEK is `VolumeKeyWrapper`'s
    `keys/volume.kek` (0600, made at the first wrap, never backed up, never made over keys under it). `HOSTED_KEKS`
    (the env ring before WB1) is read only to open keys still under it, until `migrate-keys`. A test pins that only
    `keys.ts` names the KEK variables or a cipher.
25. **A DEK per store**, made at sign-up and stored only wrapped (AES-256-GCM, the store id and the KEK version as
    associated data; a ring may not hold one key under two versions).
    - Only purpose-bound keys derived from it (HKDF) leave `keys.ts`: the store's Litestream SSE-C key, and its key
      id (`keyIdOf`, public).
    - **`migrate-keys`** moves every DEK from `HOSTED_KEKS` onto the volume KEK without changing it, seals every key
      object, and deletes each old `.wrapped` object once proven redundant (it opens to the key here and the sealed
      one is right, or it is a deleted store's). Idempotent; `--dry-run` writes nothing; a real run refuses unless `--recovery-fingerprint` names the key every object is sealed to (the fingerprint Mike checked against both offline copies; the #768 reviews' M3: the private key never goes to the server for a migration), refuses beside a running server (`serving.heartbeat`), and `--abort-control-rekey` backs out of a re-key that won't prove, and re-keys control (below). Start-up refuses a key it
      can't open, naming `migrate-keys`.
    - **The control re-key** (`Backups.rekeyControl`, inside `migrate-keys`; the #768 review's HIGH 1): a control
      key that was ever under `HOSTED_KEKS` (fact `control-rekey-due`, recorded before any rewrap) is replaced, with
      the server stopped: a new DEK (`control.next`, keys.sqlite only), the control databases replicated under it to
      `control/<its key id>/` by a Litestream of the re-key's own, PROVEN by a restore whose rows equal the live
      files', then `keys/control.sealed` sealed to it, then keys.sqlite switched in one write (`created_at` kept, the
      new base recorded), then the old `control/<db>/` replicas and `keys/control.wrapped` deleted. A run cut short
      refuses every start (`CONTROL_REKEY_PENDING`) until a run again finishes it with the same new key. Store DEKs
      are not re-keyed (DESIGN §5.4, accepted).
    - `keys.sqlite` and `accounts.sqlite` run with `secure_delete = ON` (node:sqlite's default is off): a deleted
      wrapped DEK or address leaves no free cell behind.
26. **What is backed up.**
    - Each store's `counterparts.sqlite`, by the Litestream sidecar, under its own SSE-C key (a 0600 key file beside the
      store).
    - The control databases, under the `control` pseudo-store's key (one key for every account's rows).
    - Each DEK (control's too), once, as `keys/<storeId>.sealed`, **sealed to the recovery key** (`RecoverySealer`:
      X25519 + HKDF-SHA256 + AES-256-GCM, node:crypto only, to `HOSTED_RECOVERY_PUBKEY`). The server never holds what
      opens it: nothing in the environment, the bucket, or both together opens a key. Only `recover-keys`, given the
      offline private key on stdin or a named file, opens them, after a volume is lost. A restart needs only the
      volume. A new recovery key re-seals every object at the next start.
    - The sidecar's configuration holds paths only. Its environment holds R2 credentials only (and `SSL_CERT_FILE`
      when set: the local drill's certificate).
26b. **A host's own per-tenant databases** (2026-11-16; opt-in, default unchanged byte for byte):
    `AppBackupOptions.tenantDatabases` (`main.ts`: `HOSTED_TENANT_DATABASES`, comma-separated) names SQLite files
    relative to each tenant's dir (the living journal: `["app/app.sqlite"]`). Paths that leave the dir (`..`, absolute,
    hidden) or are hosted's own (`store/`, `config.json`, `restored.marker`, `litestream*`, compared case-insensitively)
    are refused at `createApp`. One whose folder resolves outside the tenant's dir (a symlink) is neither streamed nor
    restored (`backup.host.outside`).
    - Each is streamed by the same sidecar, under the store's own SSE-C key file, to `tenants/<storeId>/host/<path>/`,
      inside the store's replica prefix: a delete's prefix delete takes it, `objectsLeft` counts it, and
      `recover-keys`' proof reads it under the same key; start-over looks at the store's own objects only, and refuses while a listed host file is missing here
      with a replica in the bucket (`restore <id>` first brings it back). A host file is checked before any folder is
      made for it, and a file that is itself a symlink is refused too. Its
      Litestream state is at `<tenant>/litestream-meta-host/<path>`.
    - Listed only once its file exists, and never for a store waiting for a restore (`App.storeWaiting`, for the
      product to check before making its file). A file made after sign-up is picked up by `Backups.refresh()` (written
      and reloaded only when the configuration changed, and not before start-up releases its hold): the product calls
      it after making the file, and the app's finish timer calls it every tick (10 minutes by default).
    - Restored with its store by the restore CLI and `RESTORE_ON_BOOT`, the store's file LAST, so a restore cut short
      leaves the store waiting. **A host database in place is never touched without `--force`** (it may be live):
      only missing ones come back. `--force` moves one aside (`.pre-restore-*`, swept after a day), audited and logged
      (`backup.host.set-aside`). A host database lost while its store's file stayed is not detected, and only a
      point-in-time restore by hand brings it back (RUNBOOK).
26c. **A host's own server-level databases** (2026-11-16; opt-in, default unchanged byte for byte):
    `AppBackupOptions.serverDatabases` (`main.ts`: `HOSTED_SERVER_DATABASES`, comma-separated) names SQLite files
    that belong to no one person, relative to the data root (the living journal: `journal/auth.sqlite`,
    `journal/subscriptions.sqlite`). Each must be in WAL mode. Paths that leave the data root, or are in hosted's own
    part of it (`control*`, `tenants/`, `keys/`, `scratch/`, `overrides/`, `litestream*`, `serving.*`, any case), are
    refused at `createApp` and by `backupFromEnv`; one whose folder resolves outside the data root or into hosted's
    own part (a symlink), or that is itself a symlink, is neither streamed nor restored (`backup.server.outside`).
    - Streamed by the same sidecar under the CONTROL key to `<control base>host/<path>/` (`control/host/<path>/`;
      `control/<key id>/host/<path>/` after a re-key), never meeting control's own replicas; Litestream state at
      `<data root>/litestream-meta-server/<path>`. Listed once its file exists; `Backups.refresh()` and the finish
      timer pick up one made later. An account delete never touches them.
    - **The control re-key carries them** (`migrate-keys`): replicated and proven at the new base with control's
      own, the old base's `host/` deleted with control's old replicas, and the abort deletes the new base's. A re-key
      is refused, before anything is made, while one is missing here with a replica in the bucket, while a listed one
      it can't carry (a link, dangling or not; a folder outside the product's part) has a replica, or while the old
      base holds a replica the run doesn't name (`HOSTED_SERVER_DATABASES` unset for `migrate-keys`): the old base's
      `host/` is deleted after the switch, so each of those would lose its only backup.
    - **Restored with control** (`restoreControl`: `restore control`, `restore --all`, and `prepareVolume` at
      `RESTORE_ON_BOOT`), BEFORE control's own files, so a cut-short restore leaves control missing and the start
      refuses. **One in place is never touched without `--force`**; `--force` moves it aside (`.pre-restore-*`,
      swept after a day) and says so (`backup.server.set-aside`, a line in the CLI's output and its log).
    - A start with control whole and a server database missing **whose replica is in the bucket** refuses without
      `RESTORE_ON_BOOT` (the product would make it empty and stream it over the backup) and restores it with it.
      Missing with nothing in the bucket: the product's to make. Lost while serving: not detected (as 26b's last line).
    - `CONTROL_ASIDE` (and `recover-keys --control-aside`) moves them with `control/`, into
      `control.aside-<label>/server-databases/`: beside control databases that aren't the bucket's, they aren't either.
      Into `control/` first, then the one rename, so the next aside finishes one cut short; never through a link.
      `restore control` and `--control-aside` warn when `HOSTED_SERVER_DATABASES` is unset and the bucket has
      server replicas under control. `-wal`, `-shm` and `-journal` names are refused as side files.
27. **Delete is locked at once and erased after 24 hours, unless kept** (R6, Mike 2026-10-27; it replaced 10-26's
    "at once, everywhere" as the default, which stays as "delete everything now").
    - **The lock** (`app.ts#scheduleDelete`): the person and store turn `pending-delete` with `people.delete_after` (now
      + 24 h), and every web session ends, in one transaction; every grant is revoked, and the OAuth library's own login
      sessions of the person end; the store's handle closes and its worker is dropped. The files, the key and the
      backups are untouched, and the sidecar keeps the store in its configuration.
    - **While pending, no door serves it.** `/mcp` answers `401` (and `Tenants.locked`, read from the accounts row,
      refuses any open, also after a restart); a refresh token is `invalid_grant`; a new connection can't be allowed.
      The person can still sign in by a new email link, and is served exactly one page: the deadline, keep, delete
      everything now, sign out. Export, time zone and disconnect refuse (`403`); `/login` and the Allow page send them
      back to it. An operator's `setState` can't change a pending person.
    - **The lock heals** (the #659 review). Once the pending state has committed, the delete has taken effect: a revoke
      or close that then fails is audited (`delete.lock.revoke.failed`, `delete.lock.close.failed`) and the done page
      still renders. Every finish tick revokes again for every pending person, and a keep revokes FIRST (a revoke that
      throws keeps nothing: `503`), so a grant that outlived the delete never comes back with the account.
    - **A call already holding the store is refused when it lands.** A request authenticated before the lock whose
      body was still arriving is answered `401` once the body ends, before any message runs (the door's `gate`, in
      `remote/http.ts`), and every call is checked against the lock again at its turn in the store's queue
      (`StoreLocked`). The delete page doesn't wait for such a body: the close isn't awaited.
    - **A call runs only while its token still authenticates as its caller at its turn** (the #659 re-check). The
      door re-runs `authenticate` inside the store's queue before each call, so a delete then a Keep (the lock gone,
      the grant not) or a disconnect, landing while a body arrived or a call waited, never serves the old token. Any
      such refusal answers the whole request `401` (`503` if the check itself throws), never a `200` "internal
      error" (`McpPostOptions.refusal`), while no message of the request has run. In a batch where one already ran,
      its answers are kept: HTTP stays `200`, and each refused message carries its own JSON-RPC error
      (`REFUSED_ERROR`, -32050, with `data.status` and `data.retryAfter`), so a client never sends a made write
      again.
    - **The erase is never early and never forgotten.** `delete_after` is in the replicated control database. The finish
      timer (every ten minutes) and start-up begin the erase of a pending delete only once its deadline has passed, in
      one statement that a keep can't race; then the sequence below runs, and is retried until it ends.
    - **Keep** (`POST /account/keep`, CSRF, only while the deadline is ahead) → `active`, the store as it was. Grants are
      NOT restored: the person connects again.
    - **A pending store is never re-keyed**: start-up's `ensureAll` skips a locked store with no key here and none in
      the bucket (it adopts a key the bucket has), BEFORE `ensureStore`, so it never reaches R5's mint; the skip is audited and logged as `backup.keyless` reason `locked`. The restore CLI restores a locked store but never opens it (its
      cache rebuilds at its first open after a keep).
    - The migration is one `ALTER TABLE people ADD COLUMN delete_after`, made at open when the column is missing, so a
      fresh volume and an existing beta volume both take it.
    - **One email per delete the person makes** (R9, Mike 2026-10-27; `pages.ts#deleteLaterMail`, `#deleteNowMail`).
      A delete that sets a deadline sends one to the account's address: locked, every connected AI disconnected, the
      erase time in the person's own zone, and how to keep it (sign in at the plain `/login`, then Keep my account).
      Delete everything now sends one in the done page's words (or the `202` page's, when the erase was cut short and
      the server finishes it), to the address read BEFORE the delete purged it. A delete-now that failed before the
      erase began (the person not yet `suspended` or `deleted`) changed nothing: no email, and a `503` "try again". A second delete, a keep and the
      timer's erase send nothing. The emails carry no token, no link but `/login`, no id, and nothing of the memory.
      A send is not awaited and can't undo or block the delete: a failure is audited (`delete.mail.failed`) and
      logged by `storeTag` only, never the address, and the page is the same either way ("an email … is on its way").

    **Delete everything now** (`when=now`, from the account page or the pending page), and the erase at a deadline, run
    one sequence:
    - sessions and grants stop;
    - the handle closes;
    - the store is retired in this process (a call authenticated just before the revoke can't re-open it);
    - the store leaves the sidecar, and the delete waits for the old Litestream child to EXIT (its last upload done);
    - the key file, the wrapped DEK, its R2 key objects (`.sealed`, and an old `.wrapped`) and the whole R2 replica prefix are deleted;
    - the tenant dir is removed;
    - identities, sessions and links are deleted, and tombstones stay (for 365 days: §31c).

    Before the key object goes, a tombstone `deleted/<storeId>` (the time, no PII) is written. It stays until the
    account's tombstone rows are erased, 365 days after the erase (§31a, §31c). A test reads R2 right after the delete: nothing of the store is left, including a final flush the sidecar makes on
    its way out. The store turns `deleting` first, durably: start-up never gives it a new key, and a delete cut short
    (a crash, R2 down) is finished at start-up and on a timer. Both deletes ask for the typed address and a CSRF token.
28. **Export** is the core's own database export (`cli/export.ts`): one SQLite file. It is made inside the store's
    queue, sent only to the signed-in person behind CSRF, and the scratch copy (on the data volume, under `scratch/`, swept at
    start-up) is removed after sending.
    - **The readable download** (OWN1, `POST /account/export-readable`) is the core's own markdown export
      (`cli/export.ts`, `--markdown --plaintext`'s tree), zipped (`src/zip.ts`, no dependency) as
      `counterparts-YYYY-MM-DD.zip` with one top folder. It is rendered from a COPY: inside the store's queue only
      `VACUUM INTO` a fresh folder under `scratch/`; the copy is opened as an observer outside the queue, so the live
      database is never the exporter's store. The scratch folder is removed on every path, a failure included. Same
      guard as the SQLite download (signed in, not pending delete, same origin, CSRF); audited as `account.exported`
      with detail `readable`; logged as `export.readable` / `export.readable.failed` by `storeTag`. Scratch sits outside
      the tenant's folder, so it never counts against the store's quota, and a store over its quota can still take it.
      One is MADE at a time per process: a second meanwhile gets `429` and "Another download is being prepared; try
      again in a minute." (the SQLite download is not held). Made, it keeps nobody waiting, however slowly it is read. Over 65,535 files or
      4 GiB the zip refuses (no ZIP64; the format's top values are its sentinels).
    - **How much waits on the disk for its readers is bounded, for both** (`src/downloads.ts`): of each kind one an account
      (asked for again, the earlier is let go), and no new one while other accounts' take 256 MB (readable) or 1 GB (SQLite),
      a store's size counted from the start. Past that a `429` says many downloads are under way. Not by how many accounts:
      ten that never read had kept everybody out. About eleven full stores (100 MB) that never read still could,
      and about three the readable one, if their zips are as large (mostly they are smaller).
    - **Deleting the account now, or its deadline, ends its downloads**: cut off, the files gone with the rest. A delete
      that is only scheduled lets one under way finish. **A memory erased while its account's SQLite copy is being read**
      stays in that copy until it is sent or let go, 30 minutes at most.
    - **Both downloads, on a hang-up**: the close is watched from before the copy is made; a person gone by then gets
      nothing sent, and the send itself is a `pipeline` with a deadline (`EXPORT_SEND_MS`, 30 minutes; and
      `EXPORT_IDLE_MS`, 5 minutes, while the reader takes nothing), so the file
      is closed and the scratch removed whatever happens. The audit row is written only when the whole file went.

### Operations (OL2b: `src/limits.ts`, `src/backup.ts#restore`, `src/main.ts`, `src/counts.ts`, `src/alerts.ts`, `Dockerfile`, `docs/hosted/RUNBOOK.md`)

29. **The bucket's key is the store's key.** `keys.sqlite` is never replicated, so a new volume has no keys while its
    backups in R2 are encrypted under the keys sealed in `keys/<id>.sealed`.
    - With no key here and a sealed one in the bucket, `ensureStore` refuses (`KeySealed`; a store at start-up is
      counted keyless, reason `sealed`): only `recover-keys` (`keyops.ts`) brings it back, and never beside control
      databases this volume has without the control key (H1; `--control-aside` moves them first). It makes a new DEK
      only when neither side has one. A `.wrapped` object from before WB1 is still adopted while `HOSTED_KEKS` opens it.
    - `recover-keys` adopts a sealed key only when one of the store's own replica objects opens under its SSE-C key
      (`ObjectStore.readableWith`; control's at its re-keyed base first): anyone with R2 write can seal a key of their
      choosing (the #768 review's M2). One that doesn't open is refused as possibly forged; a store with no replica is
      left unless `--adopt-unproven` (a WARNING). Such a store, never opened and with no replica, gets a NEW key at its
      first `ensureStore`, sealed over the old object (nothing is under that one). Every sealed key it meets is opened,
      the volume's own too, and a clean run records which recovery key opened them (`recovery_proofs`, for the record;
      the migration's gate is `--recovery-fingerprint`). Every object of the replica must open (control: refused when
      more than one place under `control/` holds replicas, naming them). A 403 is the token's, never "forged". Every key
      file is rewritten from keys.sqlite whenever it disagrees, before Litestream starts (`Backups.syncKeyFiles`).
      Catches a lone forged object or an accident, not someone who replaced a whole replica: rotate the token first.
    - When both sides have a key, the bucket's must be the same DEK (its key id) before anything is put. A different
      DEK is refused at start-up and left alone.
    - So a volume that lost `keys.sqlite` can never mint a key over its own backup (OL2b found that path).
    - A store that lived (`opened_at`) with no key here and none in the bucket gets a new one **only at start-up**
      (`Backups.ensureAll`, R5), and only when nothing a new key could bury exists anywhere:
      - its database file is here (it served, unbacked);
      - the bucket answered its key object's GET with "no such key", and its replica prefix's LIST, empty;
      - the bucket has no tombstone for it;
      - the bucket held the control key BEFORE this start (not one this start put there), and that key was adopted
        or proven the same DEK as this volume's;
      - this volume's control key is older than the store's first open (strictly), so `keys.sqlite` wasn't rebuilt
        since.

      The safety comes from the replica check, the key-age check, and `config()` listing only stores with a key: a
      store this `keys.sqlite` never held a key for was never replicated by this volume, anywhere. The control-key
      check does NOT prove the bucket is this volume's (a wrong bucket passes it at its second start); it only
      keeps the first start against a new bucket from minting. Since R7 a lived volume reaches a bucket with no
      control key only through `NEW_BUCKET` (§31). Stores opened before backups were turned on (`keys.sqlite`'s
      `backups-turned-on`) have (f) and the key-age check waived.

      Each mint is audited (`backup.key.minted`) and logged by `storeTag`, and its key file is rewritten whatever
      was there. Otherwise the store is left out of the backups, counted (`keyless`), audited and logged by tag
      with a fixed reason, and the start goes on. Sign-up, a first open and a restore never mint for it.
    - A `404 NoSuchBucket` (a wrong `R2_BUCKET`) is an error on GET and DELETE, never read as "no such object" or
      "already deleted".
    - A bucket whose control key is another DEK than this volume's is refused at start-up, naming the control key
      and the RUNBOOK's way back.
30. **Restore** (`main.ts restore <storeId|control|--all>`, or `RESTORE_ON_BOOT=1` at a start):
    - the key object is adopted first;
    - then `litestream restore -config … -o <file>.restoring -if-replica-exists <file>`, because SSE-C needs the
      configuration and a replica URL can't carry it;
    - then the file is moved into place.

    It refuses:
    - a file already in place, without `--force`. With it, the file in place is moved aside
      (`*.pre-restore-<time>`), never deleted, and Litestream's position for it (`.<name>-litestream`) goes;
    - an id the bucket has no key object for (no key is made for it);
    - a ring that can't open the key object (nothing is written).

    The control databases come back before anything opens them, one file at a time (a file in place is kept). A
    restored store's `cache/` (box 3, never backed up) is dropped, and the marker that rebuilds it is written, BEFORE
    the file moves in. It is rebuilt (`rebuildCache()`) by an open made
    before the server listens (boot) or before the command ends (CLI), or recall would find nothing. One store's
    failing restore is counted and audited, and the others go on.
31. **A volume that isn't the bucket's never makes a control database** (`main.ts#prepareVolume`, before `serve`,
    `invite` and `migrate-keys`). Once the bucket has `keys/control.sealed` (or `.wrapped`, before WB1):
    - a volume without the control key and without control databases restores them (`RESTORE_ON_BOOT=1`), or
      refuses, saying how;
    - a volume without the control key but WITH a control database (made by an `invite` or a `BACKUPS=off` run on a
      lost volume) always refuses: that database isn't the real one, and it would be replicated over it;
    - a volume with the key and a control database missing (a control restore cut short) restores that one alone,
      or refuses.

    Starting anyway would make empty control databases and replicate them over the real ones. The same rule stands in
    front of every control restore (`restoreControl`: the CLI's `restore control` and `--all` too). The control key is
    adopted only when no control file here is kept.
    - **An accounts database that is missing or empty where there should be one is refused** (2026-12-22,
      `main.ts#emptyAccountsRefusal`; last in `prepareVolume`, so after a restore and before anything opens the
      database or the sidecar starts; with `BACKUPS=off` too). Empty means no person and no store row, any state.
      "Should be one" means a store's database on this volume, a store's key object in the bucket, or a non-empty
      `accounts.sqlite-wal` beside a missing or 0-byte file; the control key
      and the control replicas don't count, since a new server has both before anyone signs up. The bucket is asked
      only when the database is empty and the volume shows neither, so this can't stop a server with accounts; if it
      doesn't answer then, the start refuses. An empty file is never opened (SQLite deletes the `-wal` beside one).
    - **A volume that lived beside a bucket with NO control key is refused** (R7, `main.ts#emptyBucket`). Lived means
      a person or a store in the accounts database (any state), or a store's dir. An accounts database that isn't
      one (damaged; one that is only empty counts as nobody, above) has its own refusal, with no `NEW_BUCKET`. Starting would make the volume a control key in that bucket and back the control databases up there:
      with a wrong `R2_BUCKET` or `R2_ENDPOINT`, every control write from then on goes to the wrong bucket. The
      refusal names the case it thinks it is, from what the volume holds, in this order:
      - `backups-turned-on` in `keys.sqlite` without `control-key-in-bucket`: a `NEW_BUCKET` start turning backups on
        was cut short. `NEW_BUCKET` again finishes it;
      - the control key is here: `R2_BUCKET` or `R2_ENDPOINT` is most likely wrong. `NEW_BUCKET` moves it on purpose;
      - a key file (`control/litestream.key` or any `tenants/<id>/litestream.key`) but no control key (`keys.sqlite`
        lost): most likely wrong too, and the right bucket then asks for `RESTORE_ON_BOOT` (with `CONTROL_ASIDE` when
        control databases are here), with no `keys/` to remove. **`NEW_BUCKET` never counts here and isn't offered**:
        the stores' keys are only in the old bucket;
      - none of those: a `BACKUPS=off` volume. `NEW_BUCKET` turns backups on.
    - **A volume with nothing to lose starts as a new server** (no person, no store), whatever a first start cut short
      left: an empty or full `keys.sqlite` (a GET or a read-only PUT that failed), a control key file, an invite made
      before the first start.
    - **`NEW_BUCKET=<R2_ENDPOINT's host>/<R2_BUCKET>` is the opt-in.** Bound to both, so one left set never vouches for
      another bucket, by name or by account; any other value doesn't count, and the refusal says so. Used, it logs a
      line; set and not needed, it logs that it changed nothing.
    - **Turning backups on is recorded in `keys.sqlite`** (`backups-turned-on`, written at the start of the
      `NEW_BUCKET` start before anything is made or put), and every store opened before it has R5's (f) and (f2)
      waived, at that start and every later one (`Backups#mintRefusal`); (c), (d) and (e) still hold. The start's
      `opened_at` heal runs before the fact, so a store from before that column counts as opened before it. So a turn-on cut
      short anywhere, a replica check that failed, or a delete pending then and kept later, all end with the store
      backed up. The fact goes with `keys.sqlite`: a volume that lost it is treated as one whose keys may be elsewhere.
      `control-key-in-bucket` is recorded once `ensureAll` has the control key in the bucket.
    - The rule stands in front of `invite`, `migrate-keys`, `start-over` and `restore` too (and `recover-keys` checks R7 too) (a `start-over` against a wrong,
      empty bucket would find "no replica"; a `restore --all --force` would put the control key there).
    - `invite` needs the backups named or `BACKUPS=off` said, so it never skips this check by accident.
    - `BACKUPS=off` is refused on a volume that has been backed up (`keys/keys.sqlite`, `control/litestream.key` or a
      store's `litestream.key`), for `serve` and for `invite`, `migrate-keys` and `start-over`.
    - `CONTROL_ASIDE=<label>` (`main.ts#controlAsideAtStart`, `serve` only, never with `BACKUPS=off`) moves `control/`
      to `control.aside-<label>` before anything opens it, ONLY on a volume `foreignControlRefusal` refuses (on any
      other, nothing moves, no guard is written, and the start goes on), and AT MOST ONCE PER LABEL: the guard
      `overrides/control-aside-<label>.used` is created (`claimed`) before the move and rewritten (`moved`) after,
      and nothing deletes it (not the day-old sweep, not a restart). A new label re-arms it.
31a. **The bucket's tombstones win.** At every start with backups on:
    - a live store with `deleted/<id>` in the bucket has its delete finished (an accounts database restored from
      before the delete would otherwise bring the account back, with its email);
    - a store whose state is `deleted` and that still has a key object or replica objects (a delete made with
      backups off) has them removed. A delete that cleaned the bucket (`delete.backups`) or an earlier pass
      (`delete.leftovers`) isn't checked again, and one store that fails is audited and skipped.
    - copies set aside (`control.aside-*`, `*.pre-restore-*`) more than a day old are deleted. They hold addresses
      and memories outside the 24 h purge. `overrides/` is never touched.

    The restore CLI never restores a tombstoned store.
31a2. **A server never starts without Litestream, and never stops for it** (2026-12-22; `backup.ts#LitestreamSidecar`,
    `Backups#release`). "Can't be started" is a missing program, one it may not run, or no memory or process for it.
    - Every start with backups on refuses (`did not start: Litestream couldn't be started (<code>)`), before it
      listens: a first start, a restart and a `RESTORE_ON_BOOT` start alike. `migrate-keys`' control re-key stops too.
      `BACKUPS=off` starts no Litestream.
    - A server already running stays up. A failed launch is an exit: the same back-off (1 s, doubling to a minute, by
      the last hour's count), one timer however many reloads ask. `/readyz` says `backups: down` until it runs. The log
      has one `sidecar.launch.failed code=<code>` when it begins or the code changes, and `sidecar.start` when it's over.
    - Meanwhile a new store's key goes to the bucket as always (we put it, not Litestream), and the configuration is
      rewritten; the next launch reads it as it is then.
31b. **No sidecar until start-up's restores are done** (`Backups.hold`/`release`): a pending delete finished at
    start-up writes the configuration but starts nothing.
31c. **Account events and a deleted account's tombstone are kept 365 days, then erased** (AR1, Mike 2026-11-10;
    `accounts.ts#RETENTION_DAYS`, `app.ts#pruneRetention`). The finish timer runs the pass once a day. With a sidecar (its
    upload watch), a pass that left a tombstone waiting runs again at the next tick (ten minutes); without one, the next
    day. Only a person who is `deleted`, past 365 days, with no store that isn't `deleted` is ever selected, and
    `Accounts#forgettable` checks that again before any bucket call for them (a wrong selection never reaches
    `removeStore`).
    - What an erase leaves on the person's row is the tombstone (id, dates, state): `markDeleted` clears the time
      zone, the last wake and last tool-call days, and where the sign-up came from (§41) with the rest.
    - Audit rows older than 365 days are deleted, a live account's or a deleted one's. The one exception: a deleted
      store's `delete.backups` / `delete.leftovers` rows (§31a's leftovers pass reads them) stay while its tombstone
      does, and go with it.
    - 365 days after a deleted account's erase (`people.deleted_at`), it is forgotten:
      - first, each of its stores' `deleted/<storeId>` markers is removed from the bucket;
      - then, in one transaction, its remaining audit rows (naming the person or any of its stores), its `stores`
        rows and its `people` row are deleted.
      - No audit row records this, because it would name the person again.
      - A marker that fails to go leaves the rows that name it, for the next pass.
    - **What the marker guards.** It guards against one thing: an accounts database from before the delete coming
      back, with the account active and its email (a restore after the sidecar was down at the delete).
      - Every reader of the marker acts only on a store the accounts database calls live: start-up's
        `tombstoned()`, the restore CLI, R5's mint (d), `start-over`, and `recover-keys`' skip.
      - A restore brings back the bucket's LATEST upload of `accounts.sqlite`, however old it is, so the marker's
        age alone proves nothing.
      - So it goes only while uploads are proven to be landing (`UploadWatch#rose`: the accounts replica's TXID rose
        in this process, and isn't stale since). The bucket's latest accounts database is then this one, written a
        year after the delete went into it.
      - The other way back, a copy on the volume (`control.aside-*`, `*.pre-restore-*`), is deleted at the first start a day or more later
        (§31a). An older accounts database in the bucket's own history is gone within the 24 h purge's bound
        (18 h: `backup.ts#SNAPSHOT_HOURS`).
      - Until uploads are proven, the marker stays, and so do the account's rows.
    - **What the rows guard.**
      - Store and person ids are 128 random bits made at sign-up (`id128`), so no id is ever reused.
      - An invite's uses are counted on the invite, so nothing reads `people.invite_id` after sign-up.
      - The `stores` row is §31a's index of deletes that may have left something in the bucket. So the row goes
        only once the bucket is proven to hold nothing of the store (`objectsLeft` = 0, the key objects and the
        replica). A leftover is erased first with the delete's own `removeStore`, then checked again.
      - Without that check, a delete made with backups off would leave a key object and a replica that nothing
        ever looks for again, and `recover-keys` would bring that key back.
    - **Backups off:** there is no bucket to prove anything against, so tombstones wait. Audit rows still go.
    - **Backups:** an erased row lasts in the control database's backups at most about 24 h more (the 24 h purge's
      bound). So while uploads land and the bucket answers, "12 months" means 365 days, plus up to a day for the
      pass, plus about a day for the backups. While uploads are stale or R2 is down, a tombstone waits as long as
      that lasts. With backups off (or no sidecar), a tombstone is never erased. A waiting pass writes no audit row
      (it would name the person). It logs counts and codes only: `retention.failed code=r2|leftover|forget`, and
      `retention.waiting n=<count>` when the count changes.
    - `signups`' weeks count tombstones, so a week more than 365 days old loses those who later left and were
      forgotten.
    - **`client_use` (oauth.sqlite) isn't pruned.** It holds no person: just a client id and when someone first
      allowed it. It is the flag that keeps a once-allowed client from the DCR sweep (§35), and the open backfills
      it from live grants. Pruning it by age would sweep clients still in use, held back only by the
      belt-and-braces check.
32. **A store that lived and lost its files waits for a restore.** `stores.opened_at` (in the replicated control
    database) records the first open, and every start marks each live store whose database is present (a database
    from before the column heals). A store opened before whose DATABASE FILE is missing (a dir left behind by a
    failed restore counts as missing) is refused (`StoreNeedsRestore` →
    `/mcp` `503`, `Retry-After: 300`), and is never re-created empty: an empty store would be replicated over its
    own backup. Such a store is also left out of the sidecar's configuration until it is restored. One that never
    reached the bucket has a way out: `main.ts start-over <storeId>`, refused while the bucket holds any replica of
    it or its tombstone, or while its account is set to be deleted (R6). It's safe against the running server: the store's first open after it gets its key and a
    place in the sidecar's configuration then (`Backups.inConfig`), not at the next restart.
    - **Account delete works whatever the restore state** (2026-11-16, tested): `deleteAccount`, the account page's
      delete and a pending delete's erase never open the store, so a waiting store is deleted like any other, its
      replica (if any) with it. A start says which waiting stores have nothing in the bucket to restore
      (`StartReport.waitingEmpty`; audited `store.waiting.empty`, logged `store.waiting-empty` by tag).
      `App.nothingToRestore(storeId, rel?)` answers the same for a product's own door (replica objects only, one
      LIST; with `rel`, one of its `tenantDatabases`). With backups off it answers FALSE and the start says nothing:
      with no bucket to look in it can't tell, and "can't tell" never reads as "nothing to lose".
33. **`/readyz`** answers `200` only when start-up finished, the control databases answer, their files and
    `keys.sqlite` can still be opened and read (a fresh, read-only look), the key ring opened every key, and (with
    backups on) the sidecar is up or reloading AND uploads are landing. Otherwise it answers `503`.
    The body is the check names and their words (`ok`, `off`, `down`, `starting`, `stale`): no id, no key, no
    message. `/healthz` stays liveness only.
    - A fresh look that fails logs `[hosted] error readyz.look.failed check=<control|keys> code=<SQLite's>` once,
      when it starts or its code changes: never the message, which can hold a path.
    - `backups: stale` (G3, 2026-11-04; `backup.ts#UploadWatch`): every 10 minutes the server LISTs
      `control/accounts.sqlite/` for its highest LTX TXID, then writes one row of `accounts.sqlite` (`heartbeat`,
      no person in it) for the next look to find. No rise for 30 minutes is `stale`. A start's grace: the clock
      starts when the sidecar does, so a fresh boot can't read `stale` before 30 minutes. `/readyz` reads the
      cached time; it never calls R2. Each look while stale logs `[hosted] backup.uploads.stale minutes=<n>
      reason=<no-rise|list-failed|heartbeat-failed>`, and the first look that sees a rise again logs
      `[hosted] backup.uploads.ok after=<n>`. Since `/readyz` answers `503` while backups are stale (and a restart
      doesn't fix that), never point a restart policy or a load balancer at it.
    - **`/livez`** (2026-12-22) is what the platform's healthcheck asks, since Railway keeps asking after the deploy
      and restarts a server that keeps failing. It is `/readyz` without `backups` and `keys`: `503` only when start-up
      hasn't finished, or a control database stops answering through the handle held open. Stale
      backups and damaged keys never turn it red: a restart would turn a mostly working server into one that doesn't
      start. Nor does a control database file gone or damaged while the handle still answers. `hold` answers it too.
34. **`/mcp` limits, per account, loose to start** (`limits.ts`):
    - `tools/call`: 120 a minute and 1,500 an hour;
    - 8 POSTs in flight at once;
    - 100 MB per store (Mike, 2026-11-17; 1 GiB before), `stores.quota_bytes` winning when set
      (`main.ts quota <email> <MB|default>`, `Accounts#setQuota`) and `AppOptions.mcpLimits.quotaBytes` changing the default, a host's tenants included.
      What counts is the person's memory only (`limits.ts#storeBytes`, the #843 review): the tenant's `store/`
      folder without `store/cache/` (derived). Never `snapshots/` (pre-upgrade copies, kept 14 days, so a
      format-changing release can't lock a half-full store), `litestream-meta/`, or a host's own databases.
      A store already over its quota keeps every byte: reads, `delete_memory` and the rest of the free list work,
      and each write is refused in plain words that say what to do (email support@counterparts.ai).

    A refused call is a tool refusal the model can relay: `isError`, a `reason` (`rate-limited`, `store-full`),
    plain words, and `retryAfterSeconds` when it is a rate limit. Over the size quota, `recall`, `status`, `wake`, `delete_memory` (DIR1; it hides the memory at once and frees its bytes only when the held delete is erased, 24 hours on),
    `scope` and reading the self page (no argument but `session` or `ifVersion`) keep working. The in-flight cap is a `429` with `Retry-After`. Each refusal
    is logged as its event and the hashed store tag, nothing else. The slot is given back at the answer or when the
    client's socket closes, so an aborted request (bun included) never holds it.
35. **The DCR sweep.** A registered (non-https) client that registered more than 30 days ago and that nobody ever
    allowed (`client_use`, written at its first grant and back-filled from existing grants) and that no grant or
    token names is dropped, along with its registration tokens. It runs at
    start-up and every 10 minutes. A client allowed once is kept, even after a disconnect. CIMD clients are the
    library's cache, and are not touched.
36. **The image** (`hosted/Dockerfile`):
    - Node 24.22.1 and bun 1.3.10 (for the two lockfiles' installs), pinned by tag and digest;
    - Litestream 0.5.17, pinned by version and by the release's own sha256 for amd64 and arm64, checked in the build;
    - it is built to run as `node`, with `/data` made and owned by `node`; the entry point is `main.ts serve`. On Railway, the RUNBOOK's
      `RAILWAY_RUN_UID=0` for a root-owned volume runs it as root (INTERFACE-GAPS §6).
37. **The day of the last wake** (LW1, Mike 2026-11-09). `people.last_wake_on` holds the UTC calendar day
    (`YYYY-MM-DD`) of the person's last `wake` call that reached their store, answered or refused;
    this field holds no time, IP, client or count (the per-grant last-used time and the call log are separate, and keep times). The door tells the app the person (`server.ts#onWake`), and
    `accounts.ts#noteWake` reads the row and writes only when the day changed, so it is one write a day at most and
    never an audit row (an audit row carries the time). NULL until the first wake; cleared with the rest of the row at
    an erase. It is there to tell a quiet account from a live one; nothing reads it yet (INTERFACE-GAPS, "A quiet
    tenant's raw copies wait"). The migration is one `ALTER TABLE people ADD COLUMN last_wake_on TEXT`, made at open
    when the column is missing, so it is safe twice and on the beta volume.
38. **The dashboard** (HD2, Mike 2026-11-10: "the same dashboard … shared code so we can keep them both in sync"):
    `/dashboard/` serves the local dashboard's own page, files and views (`src/dashboard.ts` over
    `src/adapters/dashboard/web/respond.ts`; nothing copied into `hosted/`), first release home, memories and self.
    - **Owner-only, from the session**: the person is the web session's, the store is that person's one active store;
      nothing in a URL names a store. No session: the page redirects to sign-in, `/api` and files are `401`.
    - **Read-only**: only `GET`/`HEAD`; no action door (this package never imports `web/actions.ts`); only the views in
      `HOSTED_VIEWS` answer, the rest `404` "not on hosted yet" before a store is looked at.
    - **A pending delete opens nothing**: the page goes to `/account` (the pending page), `/api` is `403`; inside the
      store's queue the lock is checked again (`StoreLocked`).
    - **A look is not a wake**: no `onWake`, no tool call, no worker; each view runs on an observer `Counterpart`
      opened and closed inside `Tenants.withTenant(...).serial`. A store never connected is not created by a look
      (`409`, one sentence; `meta`, the page's first call, answers `200 { empty: true }` instead, WALK3); one waiting
      for a restore is `503`.
    - **One person can't hold the process** (#801 review): at most two of a person's views run or wait at once, the
      rest a `429` with one sentence (the page retries a few times), and each view yields a turn before it runs.
      On hosted a view's `limit` is bounded, `/api/overview` drops the feed and `/api/activity` sends `lastSeq` and
      counts only (no narrated rows, no session ids or build).
    - **Its own CSP**: `script-src 'self'` and no inline script (the page's clicks are delegated); inline style
      attributes only (`style-src-attr 'unsafe-inline'`); `connect-src`, `font-src`, `img-src` same-origin;
      `frame-ancestors 'none'`. The store's path (`/api/meta`'s `dir`) is not sent, and a failed view says nothing of
      the server.

39. **A reviewer's store is seeded with sample data** (DIR1, `sample.ts`): its `stores.seed` is
    `sample`, so its first open queues `seedSample` first in the store's own queue, before any call,
    through the tools a conversation calls: a made-up person, a met first meeting, a dozen memories, a
    chapter, a self page, a night (day's end, a dream, a reflection with a share), then the wake
    composed at the worker's ceiling. The first memory and the page say it is sample data. Cleared once
    it ran (`sample.seeded`), so it never runs twice; a throw is audited (`sample.seed.failed`) and the
    store is served as far as it got. An ordinary sign-up's store is never seeded.

40. **The operator's counts** (CN1, Mike 2026-11-17; `src/counts.ts`, `Accounts#counts`). `GET /ops/counts`, with
    `Authorization: Bearer <HOSTED_COUNTS_TOKEN>` compared in constant time (both sides SHA-256'd first), answers
    `{at, accounts, used, active7d, spots: {total, left}, sources, referrers, landings, otherBrowser7d}`: counts only,
    over the people the spots count (§11), so `sources`, `referrers` and `landings` (the sign-up's landing path, 12-07),
    with `(none)` for those with none, each sum to `accounts`.
    `otherBrowser7d` (11-25) is the sign-in links finished in a browser other than the one that asked, sign-ups and
    sign-ins alike, in the last 7 days: the `login.link.other-browser` audit rows (§10) of the same people (no
    tombstone, no reviewer's account). Since 12-26 a connect's link isn't finished elsewhere (§10), so it isn't in this. A missing
    or wrong token is `401`; with no token configured the path is a `404`, as any unknown path. `no-store`.
    "Used" and "active" read `people.last_seen_on`: the UTC day (`YYYY-MM-DD`) of the person's last MCP
    `tools/call` that reached their store, any tool, answered or refused (`server.ts#onToolCall`,
    `Accounts#noteSeen`), written like §37's day (once a day at most, never an audit row; no time, IP, client or
    count). Added by `ALTER` and back-filled from `last_wake_on` in the same transaction, so for accounts from
    before this build `used` is a floor: a tool call since the deploy, or a wake since `last_wake_on` began (about
    2026-11-10).
41. **Where a sign-up came from** (SA1, Mike 2026-11-17). Three nullable columns on `people`, set once in the
    transaction that makes the account (`useLink`) and never changed after: `signup_source` (a tag from `?r=` or
    `?utm_source=`: `[a-z0-9._-]`, at most 40, refused whole otherwise, so it can't carry an address),
    `signup_referrer` (an origin only, from an `http(s)://` URL, at most 100; a `ref` with no scheme, such as
    `?ref=producthunt`, is never made into one: it becomes the source tag when no `r` or `utm_source` gave one), `signup_landing` (a path only, at most 100). They travel
    from `GET /login`'s query (or, with no `ref`, the Referer's origin when it is neither ours nor the site's,
    counterparts.ai and its subdomains) as hidden form fields to
    `POST /login`, onto the login link's row (the same three columns on `login_links`, NULL on a member's or a
    refused ask's link), and from there onto the person: never in the emailed URL. `cleanAttribution` cleans them
    at the page and `requestLink` again before any write. A sign-up by another identity (`signUpWithIdentity`) sets
    none. All `ALTER TABLE … ADD COLUMN … TEXT`, made at open when missing: purely additive, safe twice.
    At every open, a tombstone (`state = 'deleted'`) has all three and `last_seen_on` cleared, so a deploy, a
    rollback, a delete and a roll-forward can't leave them on one.

    **Privacy facts** (for the site's /privacy/; the account page's beta note says the same):
    - For each account we keep the day (a date, no time) it last used Counterparts' tools, to count active accounts
      (§40), beside the day of its last chat (§37).
    - When the sign-up link carried them: a short campaign tag, the referring site's address (its origin only, such
      as `https://www.reddit.com`: no page or search terms) and the path of the counterparts.ai page it landed on.
    - Per day, how many sign-in emails were asked for, how many the mail service refused, and how many links and codes
      were used, for addresses with an account and without one: totals only, no address, hash or id, kept with no end
      (12-28). The same for how often the page after Allow was shown and the claude.ai connect then finished. The
      site's privacy page lists both (12-28).
    - No full URL, query string, IP or device is kept for this. They live with the account, are read only as counts
      by the operator (§40), and are erased with the account (§31c); a login link's copy goes with the link (a day
      past its expiry, or at the erase).
    - **What the site's /privacy/ must change:** "app.counterparts.ai has no analytics" is no longer true as worded:
      hosted now keeps the sign-up source above and counts used and active accounts (no third-party analytics, no
      cookies for it, no tracking across sites). And of the last-chat date, "Nothing is done with it today" is no
      longer true: the day of the last tool call, kept beside it, is read to count active accounts (counts only,
      never per person).
42. **The operator's alerts** (AL1, Mike 2026-11-17; `src/alerts.ts`). With `HOSTED_ALERT_EMAIL` set, an email to it,
    through the app's mailer (never counted against EC1's sign-up cap): when accounts reach 80%, then 95%, then 100%
    of the spots total, once each per total (a check that finds several crossed sends one, for the highest; `spots
    set` with a new total re-arms); and when the data volume's used space (`statfs` of the data root) passes 70% of
    its size (or `HOSTED_STORAGE_ALERT_BYTES`), then 90%, once per level, a level re-armed below 90% of its line.
    Checked after each sign-up that makes an account (not awaited: never delays it) and on the ten-minute timer.
    AT LEAST ONCE: the state is JSON in `settings` (`alert.spots`, `alert.storage`): the level confirmed sent, and a
    claim (`pending`, with its time) made by compare-and-set BEFORE the send, so a deploy or two checks at once
    don't both send. It is confirmed after the mailer answers; a failed send releases it; a claim never confirmed
    within 15 minutes (the process died mid-send) is taken again by a later check. A duplicate is possible, silence
    isn't. Counts and sizes only.
43. **The account page's empty state is the setup steps** (11-25, the funnel walk's leak 4). With no connected AI,
    `/account` shows the site's steps inline, right under the dashboard button ("1. Make your account: done", then 2 to 5): the connector address with a Copy button, adding it in
    claude.ai, Always allow, the instruction block with a Copy button, say hi. The words
    are a SECOND COPY of counterparts-site's `features/claude-ai/SetupPage.tsx` and `content.ts#INSTRUCTIONS`
    (`pages.ts#SETUP_INSTRUCTIONS`, byte for byte), synced with SetupPage.tsx's 11-25 wording: a change to one is a change to both. The steps link the site's
    (`pages.ts#SETUP_URL`, `https://counterparts.ai/claude-ai/#setup`). The Copy buttons are a few lines of nonce'd
    script (§15); the boxes are selectable without it. With a connection, the steps are gone.
    **SU2 (12-02, the stranger walk):** the steps follow the site's SITE1 wording (claude.ai/plugins; every tool on
    Always allow except Delete a memory). With no connected AI (a new account, or a returning one that disconnected
    its last AI) the page leads with "One thing left: connect Counterparts to your AI", then the steps, a folded ChatGPT section (it uses the memory only when named with
    @Counterparts), and the dashboard as a plain link, not the button; the order below is a connected account's.
    (WARM2: the sign-up page, "Check your email" and the emails no longer carry NX1's next-step line; the account
    page itself is the next step.)
    **SU3 (12-02, the second stranger walk):** with no connected AI the page offers a choice first ("Which AI do
    you use: claude.ai or ChatGPT?", plain links, no script needed), then the claude.ai steps (`#setup`) and the
    ChatGPT steps as their own section (`#chatgpt`, no longer folded), the dashboard link, "Connected AIs", the beta note
    in view (below), then the time zone, download and delete in a closed `<details id="your-account">` fold (the
    roadmap's call: delete never sits right under the steps; a link to an id inside the fold opens it), and last
    who's signed in with Sign out. The contact line is support@counterparts.ai. The sign-up page names no
    single AI. A connected account's page is unchanged.
    **CG3 (12-05, board #87):** the ChatGPT steps give their own instructions block (`pages.ts#CHATGPT_INSTRUCTIONS`,
    the text tested 12-05: a new chat called wake unprompted), pasted into ChatGPT's Settings > Personalization >
    Custom instructions, in a scrolling Copy box like claude.ai's; naming it with @Counterparts is only the fold's
    fallback now. Gemini's steps carry no block yet (untested there).
    **EXP1 (12-06, Mike / ROADMAP 12-05):** the claude.ai block is the site's v2 block word for word
    (`content.ts#INSTRUCTIONS` at site 101968c): point 5 checks Counterparts (recall) as well as the built-in
    memory and says which one answered, and no line asks to keep tool notices back (it could swallow the night's
    question). **v3 (12-23)** replaced it with one paragraph, the site's `content.ts#INSTRUCTIONS` word for word; the
    ChatGPT block is unchanged. v3 keeps the first meeting for a plain "hi", so step 4 says to just say hi.
    Gemini gets a permissions step before "Say hi": on gemini.google.com/customize/connectors, under
    App actions, every tool on Always allow except Delete a memory; "Say hi" names @Counterparts. Still no Gemini
    block (one tried 12-05 brought no wake).
    **TURN ON (2027-01-01):** claude.ai's step 3 leads with "Turn on memory in Claude", a link to a new claude.ai chat with
    `pages.ts#TURN_ON_MESSAGE` in its box (the person presses send; a button beside it copies the same text). The
    message asks Claude to keep, in its own built-in memory, to wake before the first reply and to save with remember. It
    is the site's `content.ts#TURN_ON_MESSAGE` byte for byte, and is page text only: never in a tool's description, the
    server's instructions or wake's answer. The pasted block is the fallback, in a fold below. The page after Allow gives
    the message to copy, without the link: Claude isn't connected until that page's own button is pressed.
    **The page's order** (11-25, Mike: "a weird wall of text"): what a returning person came for first. "Signed in
    as" with Sign out beside it; the dashboard as a primary button-styled link (`a.cp-button`); the steps or the
    connected AIs; the time zone; download; delete; and last, under its own heading "What we keep, and your
    choices", the beta note (G4). The note is Mike's sentences word for word and in order (`pages.ts#BETA_NOTE_PARAGRAPHS`),
    split only at sentence ends into short paragraphs, always shown (not folded: the promises stay in view for
    anyone who scrolls; on a page with nothing connected it sits above the "Your account" fold, SU3); its last
    paragraph is the bug and contact line.
44. **The sign-in page's heading** (11-25, leak 5): "Sign up or sign in" when the request carries no session cookie
    or carries the site's where-from fields (§41); "Sign in to Counterparts" for a (stale) session cookie alone.
    Chosen by the request, never by an address (§12). The email says to open the link on the device to be signed
    in, that it works once, for 15 minutes, and signs in whichever device opens it, and not to give it to anyone, a
    person or an AI; the sent page says the same of the link.
45. **A new account's welcome, and one day-two nudge** (EM1, Mike 2026-12-02; `src/onboarding.ts`,
    `email.ts#welcomeMail`, `#nudgeMail`). On only where the entry point turns it on (`AppOptions.onboardingMail`;
    `main.ts serve` does). **New sign-ups only:** an account an email sign-up makes while it is on gets
    `people.onboard_mail = 'new'` in the sign-up's own transaction (`Accounts#finishLink`); every account made before
    (or while it was off), a reviewer's, and one made by another way in stays NULL and never gets either email.
    - **The welcome** goes right after the sign-up's first sign-in (the link's press or the code), never with the
      sign-in email, and not awaited by the page.
    - **The nudge** goes once, when 48 hours (`NUDGE_AFTER_MS`) have passed since sign-up and nothing has connected:
      no OAuth grant (`OidcStore#grantsOf`) and no tool call (`last_seen_on`). Never to a suspended account, a
      delete pending, a deleted one or a reviewer's. The FIRST GRANT settles it (`'done'`, at Allow in `oauth.ts`),
      so connect-then-disconnect inside 48 hours is never told "nothing has connected"; the sweep settles one it
      finds with a grant too. Never late: only within a week of sign-up (`NUDGE_UNTIL_MS`); older ones still due
      are settled unsent (`Accounts#expireNudges`; a suspension lifted on day 10). The ten-minute timer sweeps
      (`App#sendDueNudges`).
    - **At most once each, across restarts:** each is claimed by a guarded UPDATE of `onboard_mail` (`'new'` →
      `'welcomed'` → `'done'`) and audited (`mail.welcome`, `mail.nudge`) BEFORE the send, and the claim is never
      released: a failed send is audited (`mail.welcome.failed`, `mail.nudge.failed`), logged by `storeTag`, never
      the address, and not tried again (unlike §42's alerts: a timed-out send may still have been delivered).
    - **The cap:** nudges claimed in a clock hour (their `mail.nudge` rows) stay within EC1's hourly cap (`spots
      emails M`; 0 sends none); the rest wait for a later tick. Not counted in `email_hours`, so a sweep never makes
      a sign-up busy. The welcome is one per sign-up, each of which came through a counted ask or an invite.
    - **Reply-To is `support@counterparts.ai`** (`Mail.replyTo`, Resend's `reply_to`), which reaches a person, so
      both say "just reply". The sender is `MAIL_FROM`. Links are the server's own origin (`/mcp`,
      `/account#setup`, `/account#chatgpt`) and the site's setup and support pages. Text and HTML are built from one
      list of paragraphs. No plan claim for claude.ai; ChatGPT's step 1 on
      /account says to use a computer, and that it worked on Free (12-01) and Plus (12-20) when tested, with no claim about another plan (GPT1).
    - A tombstone never keeps `onboard_mail` (`markDeleted`, and the open's clean-up, as `last_seen_on`).
    - The welcome carries no steps (WARM1): one link to /account. (Before WARM1 it listed steps 2 to 5 and told
      ChatGPT users to start with @Counterparts; CG3 retired that.)
    - `/account#setup` and `/account#chatgpt` survive a sign-in: the login page's script puts a short lowercase
      fragment on `next`, `safeNext` keeps it for `/account` only; `/account#chatgpt` opens the folded ChatGPT steps.
46. **"Stop these emails"** (EM2, 2026-12-02; `src/unsubscribe.ts`). The welcome and the nudge each end with "Don't
    want these emails? Stop them: <link>", in the text and the HTML, and carry RFC 8058's `List-Unsubscribe:
    <link>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (`Mail.headers`, Resend's `headers`). Sign-in
    and delete emails are transactional: neither.
    - **The link** is `/unsubscribe?t=u2.<base64url(nonce ‖ sealed ‖ tag)>`: AES-256-GCM over `<person id>\0<address>`,
      AAD `counterparts unsub v2`, under `keys.ts#unsubKey` (HKDF of a COOKIE_KEYS key, its own label, apart from the
      CSRF key's). Sealed with the first key, opened with any. It carries the address, sealed (none readable in the
      URL, no hash to test a guess against), so it still works after the account is deleted. No expiry. Only the
      canonical base64url spelling counts. It is not a sign-in link and can't become one: those are random `cpl_`
      secrets found by their hash.
    - **GET (and HEAD) changes nothing**, since mail scanners fetch links: a page with one button. **POST** stops
      them, the button's and a provider's one-click alike; the body is not read (it may be multipart). The route
      reads no cookie and sets none, so it takes no CSRF token or Origin check: the token is the only authority,
      and it can do this one thing for the one address it holds. A bad token: 400, nothing changed.
    - **What a stop does** (`Accounts#unsubscribe(email, personId?)`): the address's sha256 (lowercased; no pepper:
      control holds no server secret, and the operator's command must work without one) goes in `mail_opt_outs`,
      and the nudge of every live account with that address is settled unsent; audited `mail.unsubscribed` the
      first time only. **A delete does not clear it** (a suppression list, kept on purpose, AR1 included): the
      address stays stopped through a delete and a sign-up again, and an old link on a deleted account still
      records its address. `claimWelcome`, `nudgesDue` and `claimNudge` skip any account whose address is listed
      (`Accounts#mailOptedOut`; `#emailOptedOut` by address); any later email that isn't asked for checks it first.
    - **The operator's `unsubscribe <email>`** (`main.ts`) does the same, for a "please stop" reply.
    - **Onboarding mail needs COOKIE_KEYS:** `createApp` throws when `onboardingMail` is on without `cookieKeys`
      (a per-process key would end every link at a restart), and `main.ts serve` turns it on only when they are set.

47. **Errors, counted by kind and emailed** (ERR1, Mike 2026-12-03, "do we hear about errors?"; `src/errors.ts`,
    `src/alerts.ts#checkErrors`). Our own, no third party (an error tracker would send request data out, against
    /privacy; ROADMAP, undoable, review 12-10).
    - **What is counted:** each OAuth error the library raises (its `authorization.error`, `grant.error`,
      `registration_create.error` and `revocation.error` events) as `oauth.<authorize|token|register|revoke>.<code>`,
      the code one of `errors.ts#OAUTH_KINDS` (the error page's codes and the token endpoint's) or `other`; and each
      error that became a 500 or a JSON-RPC "internal error" (`server.ts`'s `onError`, the dashboard's, and the
      library's own `server_error`) as `server.<call|door|tenant|route|auth|oauth>.<Name>`, Name the error's class
      when it is an identifier ending in Error or Exception, else `Other`; and (CRISIS-DOWN, 12-19) each failure of
      the /try/ demo's crisis check as `demo.crisis.<timeout|error|unreadable>` (the demo also calls the check down
      and emails on its own streak, `demo.ts#checkFailed`). Counted always, alerts on or not.
    - **THE GUARANTEE: kinds only.** A kind is built from fixed lists, and `count` refuses (counts as `other`)
      anything `isKind` doesn't accept, at most 50 kinds a day. Never an error's message or description, a path, a
      query, a cookie, a body, an address, an id or memory text: in the stored counts or in an email. Tested
      through the door: an email address and a token planted in a failing request's query, cookie, client id and
      the thrown error's message and name appear nowhere in the control database's files or in any email
      (`test/err1-error-digest.test.ts`). The `[hosted] error` log line (11-02) keeps the code and code locations.
    - **State:** counts by UTC day in memory, flushed to `settings` (`alert.errors.counts`, JSON) on the
      ten-minute tick and at close, read back at start: a deploy loses at most ten minutes of counts, and nothing
      is written per error. The hourly window per kind is in memory only.
    - **The emails** (only with `HOSTED_ALERT_EMAIL`), through §42's claim-and-confirm `send`: the DIGEST, one per
      UTC day with any errors, at the first check after midnight UTC (kinds and counts, the window, the server
      version: the package's and Railway's `RAILWAY_GIT_COMMIT_SHA` when set; state `alert.errors.digest`, the day
      sent, so a deploy never re-sends one; a failed send keeps the day for the next check). And the HOURLY alert:
      when kinds reach their line within an hour, ONE email at once naming every kind past its line, and at most
      one such email an hour in all (state `alert.errors.hour`, when it was sent): about twenty OAuth kinds are
      reachable without signing in, and these go through the account that sends sign-in links. The line is
      `HOSTED_ERROR_ALERT_PER_HOUR` (default 20; 0: off); `oauth.token.invalid_grant` (an expired refresh, common
      in a healthy day) has ten times it, so a refresh outage still shows the same hour; `oauth.authorize.access_denied`
      (someone pressing Cancel) is in the digest only.
    - **Logged too:** the library's own `server_error` is also told to `onError` as `auth` (counted once, as
      `server.oauth.<Name>`), so every counted server error has its `[hosted] error` line. A kind is computed inside
      its own guard (an error whose `name` getter throws is `Other`), so it never costs the log line.
    - **Why a connect was refused** (12-26, `src/oauth-refusals.ts`): each refusal from registering to trading the code,
      our own pages' included (which raise no library error), is one `[hosted] oauth.refused step= client= reason= n=`
      line, every word from a fixed list, thinned by the hour. The library's description is compared, never passed on.
      A refused refresh keeps `oauth.refresh.refused`. The counts and the emails' lines are unchanged. Tested through
      the door with values planted in everything a request carries (`test/oauth-refusals.test.ts`).

48. **The hooks key** (PLG1 piece 1, 2026-12-03; `src/hooks-keys.ts`, `src/pages.ts`, `src/accounts.ts`). A
    per-person key a Claude plugin's hook sends to the hooks door (§49), so a hook in a cloud session can say
    whose memory it wants. Behind `AppOptions.hooksDoor` (the entry point's `HOSTED_HOOKS_DOOR=1`), off by
    default: off, the account page has no keys section and its two forms are a 404.
    - **It opens the hooks door and nothing else.** Only the door calls `HooksKeys.caller`. `/mcp`'s
      `authenticate` is OAuth's (§17) and never reads `hooks_keys`; the dashboard and the account pages read
      only the session cookie. That separation is the barrier; the shapes are not one: a key (`cph_` plus 43
      base64url characters) passes `/mcp`'s bearer parser, and `authenticate` refuses it for want of a grant.
      The other way, `caller` needs the `cph_` prefix, which no OAuth token has. Tested both ways, the key as
      a bearer and as the session cookie on `/mcp`, `/account`, `/dashboard/` and `/ops/counts`, and handed
      to `authenticate` itself (`test/plg1-hooks-key.test.ts`).
    - **Only its SHA-256 is kept** (§9), in `control/accounts.sqlite` (`hooks_keys`: id, person, hash, label,
      made, last used to within ten minutes, revoked). The key is shown once, in the `no-store` answer to
      the CSRF-bound form that made it, and never again: not in a URL, an audit row, a log or the list.
    - **At most `HOOKS_KEYS_MAX` (5) live keys a person.** One more is refused (409) until one is revoked.
    - **It works only while its person is active and has an active store.** Every way an account's
      connections end ends its keys too (`app.ts#revokeAll`: a delete's lock, a delete, a reviewer's end;
      and the operator's `reviewer revoke`, in `main.ts`), keys first, so a Keep brings neither back. The erase deletes the rows (`markDeleted`, `forget`).
    - **Audited**: `hooks.key.issued` and `hooks.key.revoked` (the row's id), `hooks.key.refused` (`limit`),
      `hooks.keys.revoked-all` (how many). Never the key.
49. **The hooks door, wake only** (PLG1, 2026-12-03; `src/hooks-door.ts`, `McpServer#hookWake`). Behind the same
    `hooksDoor` switch as §48 (off: both paths are a 404).
    - `POST /hooks/wake` `{"v":1,"event":"UserPromptSubmit"|"SessionStart","budgetMs":N}` answers 200 with the
      hook's own output (`{"hookSpecificOutput":{"hookEventName":…,"additionalContext":<the wake>}}`, so a
      `sh` + `curl` hook prints it as it is) and the wake's id in `Counterparts-Wake-Id`. The wake opens with one
      line (`HOOK_WAKE_LEAD`) saying it is this conversation's wake and not to call the `wake` tool, which would
      start a second session and could tell the night twice; when a morning share or the write-up pointer may
      be waiting (`hookWake`'s `later`, reads that write nothing), the line says instead to call `wake` once,
      at the start of the next reply and never before the first is done, keeping this session for the other
      tools (`HOOK_WAKE_LEAD_OPEN`), since only the connector's `wake` carries them (ROADMAP 12-03; PLG1-F).
      `wake` can't join this session (each call starts one), so it waits for the Stop hook's ack, after which
      the night line and today's reminders are marked and not told again. `SessionStart` is accepted but no plugin of ours sends it: on
      claude.ai web it runs at the first prompt and its context lands a turn late (the spike, 12-03).
      `POST /hooks/wake/ack` `{"v":1,"wake":"<id>"}` answers `{"v":1,"committed":true|false}`. Once its id is
      taken an ack can't be retried, so its failures say the wake shows again next time, never to try again.
    - **The place's setting** (2026-12-22): off or paused, the answer is the `wake` tool's refusal, one line with no
      id, and an ack commits nothing. Read fresh each time, so on or resumed is the next wake. A setting that is
      there and won't read gets one line too (`McpServer#hookPlaceShut`; `test/hook-wake-place.test.ts`).
    - **The cap: the whole answer is at most `HOOK_OUTPUT_MAX_BYTES` (9,000) bytes** (PLG1-F; the spike of
      12-03: on claude.ai web a 9,058-byte hook output arrived whole, a 14.7 KB one reached the model as its
      first ~2 KB and a file pointer). Bytes of the body as the hook prints it, JSON escapes included. The wake
      is fitted to what the lead and the JSON leave (`hookWake`'s `fitBytes`, `chat-wake.ts#fitClaudeAiWake`):
      **trimmed, never refused**, a wake that fits unchanged. Never trimmed: the lead line, the session line,
      the clock and today's reminders, the wake's head down to its framing line, its end line, the notices (an
      update, the doctor's red line, a chat's deletes still held), the night line and the first meeting's
      offer. **Dropped first to last**, each only while still over: (1) the lines after the page (Might be
      relevant, the recent days, Last here), the last block first; (2) the page past its first 2,000 bytes, a
      line at a time from its end (the page's end line with it, so its top line says it was cut and where to
      read it whole); (3) "Still open", whole; (4) the page's head, from its end; (5) "Coming up", whole. A
      lane is known by its heading at a block's start wherever it sits, inside the page's span too. What went is named in one closing line. **What is left out
      is never marked at the ack**: "Still open" dropped holds no raises; never-trimmed lines alone over the
      cap are cut on a line from the end, and then nothing is held at all.
    - **The gate:** a query string refused on either path (400 `query`; nothing rides in a URL); POST only
      (405); any `Origin` refused (403); a hooks key and nothing else (401, with no OAuth
      pointer; 503 when it couldn't be checked), re-checked at the call's turn in the store's queue as `/mcp`
      does (#659); JSON (415), at most 1 KB (413); exactly the known fields (400): **an unknown field is
      refused, so no prompt or conversation text can reach hosted through this door.**
    - **The version handshake:** every request carries `v`; every answer, refusals too, carries
      `Counterparts-Hooks-Version: 1`. Another `v` (or none) is a 400 with code `version` and words naming the
      one the door speaks. A hook checks the header, so a captive portal's 200 isn't read as a wake.
    - **The caller's deadline:** `budgetMs` (clamped 100 ms–10 s) runs from the request's arrival, on a
      monotonic clock. At the call's turn in the store's queue, a wake that the store's compose estimate says
      would finish after it is not composed; one that finishes late is thrown away. Either is a 503 with code
      `deadline` and one sentence, and nothing of it was marked. The estimate can't shut the door: it is at most
      `ESTIMATE_MAX_MS` (2.5 s), halves at each drop before composing, and is forgotten when the store closes.
    - **Marks on acknowledgement only.** `hookWake` is the chat host's `wake`, composed with every "shown" mark
      held: "Still open"'s raises, today's plain reminders (shown unclaimed), the first meeting's offer, the
      first chat's night (the day's `dream_asks` claim). The ack runs them in the store's queue, once, for the
      key's own person only, and writes `people.last_wake_on` (§37). Held in memory under a random id for 30
      minutes (8 a person, 2,000 in all), and dropped when the store's handle closes (`tenant.close`): never
      acked, expired, a restart, or the store closed meanwhile, and nothing is marked, so the next wake shows
      them again. **The night's claim, deferred, is a trade (ROADMAP 12-03):** two chats opened before either
      acks may both be told the night. A launch meanwhile (the person's routine, or a chat that said yes)
      re-points the day's row to `launched` and the late claim leaves it as it is; the dream's writer and
      `begin` latches keep it to one dream. Claiming at compose instead would lose the day's night on every
      dropped wake under `ask`. Left out of this wake for a later
      connector `wake` to carry: a morning share and the write-up pointer (each is a claim that builds its
      words). Written at once, as `wake` does: the session's start (its id works on the connector at once) and
      the worker's start.
    - **Its own rate budget**, apart from `/mcp`'s (§34): 30 a minute, 300 an hour, 4 in flight, per person
      (`AppOptions.hooksLimits`). Wake and ack both count. Past it: 429 with `Retry-After`. A call counts in
      flight until its queued work is done, not until its socket goes, so hanging up doesn't free a place. A
      hang-up before the body is whole queued nothing, so that place comes back at once, with no answer and no
      server error (PLG1-F: on the request's close as well as the read's end, whichever the runtime gives).
    - A wake answered notes the person seen today (`accounts.noteSeen`), as `/mcp`'s tool call does (§37's
      onboarding nudge reads it); the day of the last wake waits for the ack.
    - Every refusal is one plain sentence with a code in `Counterparts-Hooks-Error`; none carries anything the
      request sent. Nothing logs a key, a body or a wake's text; an error that became a 500 is told to `onError`
      by type and code location (§47).
    - **One log line per wake request** (PL2, 2026-12-09; `AppOptions.onHooks`, `main.ts#hooksLine`), every
      outcome, on stdout: `[hosted] hooks.wake status=<code> acct=<storeTag> ms=<n> at=<ISO>` (`status=aborted`
      for a request dropped with no answer; `acct=none` before a key named an account). Unlike §6's per-process
      `store=`, `acct=` is `storeTag`, stable across restarts, so the operator can name the person from control
      (`docs/hosted/RUNBOOK.md`). The ack logs nothing. A plugin zip made logs `[hosted] plugin.zip acct=<storeTag>
      at=<ISO>`.
50. **The cloud plugin, wake only** (PLG1 adapter A, 2026-12-03; `hosted/plugin/counterparts-cloud/`, one `sh`
    script, `curl` only, no node).
    - **Only in a cloud session**: it does nothing unless `CLAUDE_CODE_REMOTE=true`, so it never fires beside a
      local install (an uploaded plugin also syncs into local Claude Code).
    - **First prompt**: `POST /hooks/wake` (2.5 s for the door, 4 s for curl, inside the hook's 10) and the
      answer printed as is, only when it is the door's: status 200, `Counterparts-Hooks-Version: 1`, and the
      body opening as hook output (a captive portal's 200 is not a wake), and at most 9,500 bytes (its own guard
      beside the door's cap: over it, or a size it can't read, nothing of it is printed or acknowledged, and
      the fallback line is given). And whole: curl must have succeeded (a timeout mid-body exits 28 with the
      200 it got), the body must end as hook output does (`}}`) and match its Content-Length. A body cut short
      is never printed, so no `woke` and no ack for text the model didn't see (the security review of #938).
      curl runs with `-q` first, so no `~/.curlrc` adds to a request.
      **Stop** after the first reply, or the next prompt if Stop didn't, acknowledges it with the wake's id.
      Later prompts add nothing. **Never at SessionStart** (no such hook): on claude.ai web it runs at the
      first prompt and its context lands a turn late.
    - **Hosted unreachable** (a sandbox whose network is shut, a revoked key, a portal): one line asking Claude to call the
      connector's `wake` once (and to carry on if there's no connector), with a plain note when the key was
      refused or missing; skipped on a short acknowledgement ("ok", "thanks") and given on the next real
      prompt, once.
    - **No conversation text leaves**: outbound is the key, `v`, the event name, the budget and the wake's id.
      The prompt is read only to tell a short acknowledgement, on the machine; Stop's `last_assistant_message`
      and the transcript (`transcript_path`) are never read. Tested at a stand-in door that records each
      request's address, headers and body whole (`test/plg1-cloud-plugin.test.ts`). Only a key's shape (`cph_`,
      base64url) goes into a header, and only a wake id's exact shape (32 hex) into an ack; the address must be
      `https://` (or loopback, for tests).
    - **Its state** is one directory of the user's own, `$TMPDIR/counterparts-cloud-<uid>`, made 0700 and used
      only if it is a real directory (not a symlink) owned by that user (its numeric owner from `ls -ldn`, in
      any shell, and `test -O` too where the shell has it); otherwise the hook does nothing. Each
      session's state file holds one fixed token (`woke`, `told`, `owed`, `owed-nokey`, `owed-badkey`), mapped
      to fixed words; nothing read from a file is ever printed into the hook's output.
    - **The key**: `COUNTERPARTS_HOOKS_KEY`, or a `key` file beside the plugin. **The per-person download with
      the key inside** (`cloud-plugin.ts`, the account page's "Download the plugin") is behind its own switch,
      `AppOptions.hooksPluginDownload`, off by default (an uploaded plugin syncs to every device on that
      claude.ai account). Since PLG1-Q1 (Mike's yes, 2026-12-04) the entry point sets it (`main.ts#hooksEnv`):
      `HOSTED_HOOKS_PLUGIN_DOWNLOAD=1` for every account, or `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY` (comma-separated
      emails, matched case-insensitively, or person ids; `AppOptions.hooksPluginOnly`) for those accounts only,
      alone or beside `=1` (the list wins; a list naming no account offers it to nobody, with a warning). **Either
      does nothing without `HOSTED_HOOKS_DOOR=1`** (a start warning says so), nor without the plugin's files,
      which the image copies since PLG1-Q1. Someone the list leaves out gets no button, and the form is a 404
      that makes no key (checked by the page and again before the key is issued). Each download makes a new key ("plugin download"), counted against the five; a
      zip that fails to build revokes the key it made (a revoke that fails too is told to `onError` on its own,
      and the zip's error is the one that answers).
    - **The account page's words** (PL2, 2026-12-09; `pages.ts#HOOKS_KEYS_WORDS`): for people, not a test. Beside
      the button only: three numbered steps (download; Plugins in claude.ai's left sidebar > Add > Upload plugin,
      with claude.ai's own "Only upload plugins you trust" warning quoted, then what the plugin does: fetches the
      wake with the key, sends none of the person's messages; Settings > Capabilities >
      Allowed websites: check this server's host is listed, add it if not, not claimed as required, since whether
      it is was unverified on 12-09), the fallback (the connector still brings the wake when Claude calls it, where the
      plugin isn't), and the limits (tested on claude.ai on the web; phone apps and Project chats not yet). The
      keys and "Make a key" stay for anyone with the door on.
51. **A local memory moved in** (UP1 phase 1, 2026-12-03; `src/move-in.ts`, the CLI's `export --move-up`).
    **Behind a switch** (`AppOptions.moveIn`, `MOVE_IN=1`), off until the security review, a drill of the swap
    under a real sidecar, and Mike's word.
    - **Replace, never merge**: only into a store never opened, or holding nothing but starters as they were
      planted (`source = 'told'`, words some set planted, no version but the v1-to-v2 revision;
      `move-in-stage.ts#livedMemories`); checked before the body is read, and again on the closed file inside the
      swap. A pending delete, a suspended account, a deleted store, a reviewer's unplanted sample and a store
      waiting for a restore are refused. One sentence each, ending "Nothing was changed."
    - **The person's own store only**: from the web session's person, never the request, the file or its
      contents. `POST /account/import`, the file as the raw body (`application/octet-stream`), the CSRF token in
      `X-CSRF-Token`, the `Origin` present and ours. The account page alone adds `connect-src 'self'` to its
      CSP, for the script that sends it.
    - **Caps**, each the store's own limit (`quota_bytes`, else the server's): the declared length (refused
      before a byte is read, connection closed), the bytes received, and what a gzip inflates to; and room on
      the volume for five times it per body arriving (a failure to tell reads as none). At most two bodies
      arriving at once; one staging at a time, taken after the body has arrived.
    - **The file is never adopted** (the #939 review, H2 and M1; `move-in-stage.ts`), in a child process with
      an allow-listed environment, a SQLite heap limit and a timeout: a fresh store is made from the server's
      own DDL and the upload ATTACHed read-only (`immutable=1`), on a connection with `trusted_schema=OFF`,
      `cell_size_check=ON` and DEFENSIVE (Node). The first statement on the file reads its `sqlite_master`: a
      virtual table, a known name that isn't a plain table, or a known column that is generated refuses it.
      Only the server's columns of the server's tables are copied (`NOT INDEXED`), so no index, trigger, view,
      CHECK, `sqlite_stat*` or unknown table of the file's exists afterwards: the store's schema equals a fresh
      store's, row for row. Same schema version only (older: update and export again; newer: wait). Every
      `meta` row travels but the stamp and hosted's night setting (`dream.setting*`, absent = hosted's default).
      Person cards don't travel (2026-12-31; hosted has none): not their two switches (`dream.cards`,
      `people.cards.show`), a card's record (`person.card.*`), the night's notes of its card runs (`cards.ask`,
      `cards.full.tried`, `cards.night.*`), nor the facts a night wrote for a card (`cardFactOf`) with every row
      that goes with one (`ROWS_OF_A_MEMORY`). The memories they were written from, the people's records and the
      links to them do; the answer counts the cards left behind and the page says so, with how many fewer
      memories it counts than the computer did (the computer counted each such fact). A memory that corrected
      one of those facts comes as a memory of its own, without its pointer at the fact (`meta.updates`).
      **And a store that already has them shows none** (2026-12-31): a store's server (`tenants.ts`: `/mcp`,
      the hooks door) and its worker (`config.json`) open it with `personCards: "off"`, so its two switches
      read as unset there whatever it holds (`StoreOptions.personCards`): no card at a chat's start, a save for
      someone's card is an ordinary memory and says so, no night writes one. The dashboard's views and the
      readable download open a read-only copy without it and read neither switch (the people and subjects
      views are not served here). Nothing in the store is changed or removed; undoing a night that wrote
      cards on the computer still takes that night's card writes back, as any undo does. A
      fact a night wrote, still in such a store, is a row that opens by its id and is listed on the dashboard
      and in the readable download, as before; a delete of the memory it was written from takes it too
      (`test/cards-off.test.ts`, `test/cards-delete-hold.test.ts`).
      `gate_session` doesn't travel. Then the rebuilt rows: memory ids and kinds, nights' ids and the core
      vocabularies (type, band, source, subject kind, birth route) checked, then `quick_check`, then the word
      index and vectors built there. An encrypted export is refused (the service would need its passphrase).
      No error text reaches the page or the log: the log has the store's tag, and the audit row
      `store.import.refused` the check's name (`memories.kind`, `virtual-table`), never a value. **Every 500 says
      where**: one line `[hosted] store.import.failed storeTag=<tag> stage=<step> error=<class>` and one audit row
      with the same detail; the stage a word of ours, the class a thrown value's code or name, never its message.
    - **Never half-imported**: the store held shut (`Tenants.hold`: opens wait, nothing is refused; an account
      delete takes the same hold), its handle and worker closed; out of the sidecar and its database's old
      replica deleted (its key and its host databases' replicas stay); only then its write-ahead file folded in
      and emptied, a `TRUNCATE` checkpoint that must not come back busy (Litestream holds a read on every database
      it replicates, so this can't happen before the pause: the 12-04 drill); the account and store asked once more,
      synchronously, right before the files move; the cache dropped and the restored marker written, then one
      rename on the same volume, then the staged cache, and the marker goes. Marked opened, back in the
      sidecar, opened once. Audited `store.imported` with counts. Litestream starting a new replica at a
      prefix it used before (R1 §2): **verified by the local drill on 2026-12-04** (`drill.sh --local`, Litestream
      0.5.17, steps 13-16): a new LTX series from TXID 1, nothing of the old replica left, and a restore from the
      bucket afterwards held the moved-in memories and one written after the move. Not yet run against R2.
    - **Put together with a memory already here, and undone** (2027-01-01, `src/move-in-merge.ts`): into a store that
      holds memories the two are merged, and the database from before is kept a day at most in
      `<tenant>/before-merge/`, in no backup and outside the size limit. The account page offers the way back while it
      lasts (`POST /account/import/undo`, its own form only); `main.ts import <email> --undo` is the operator's. The
      copy goes on hosted's ten-minute timer and at start-up, whether or not move-ins are switched on
      (`test/sync-b-way-back.test.ts`).
      **While the store stays open** (`test/sync-c-move-in.test.ts`): the merge is made into a copy, then the store is
      shut, compared with the copy table by table, and swapped if nothing differs. Anything new in it: that try is
      thrown away at once and made again, and after two tries it is done with the store shut. Only tool-use log lines,
      `gate_session`, one counter and Litestream's own tables may differ (`MAY_DIFFER`; a table nobody has placed counts
      as a change), and those are dropped: a chat going on in those seconds may be shown a memory twice, and what it used
      then isn't strengthened. The page asks what is being done (`GET /account/import/doing`: one of `MOVE_IN_DOING`'s
      sentences or null, for the signed-in person's own file only).
      **No way back** when the file brought an erase of something still here: the copy would hold its words.
    - **The operator's door** for a big one: `main.ts import <email> <file>`, refused beside a running server's
      mark (`SERVING_MARK`), the same code.
    - Folders (`folder_projects`, each memory's place) are kept as they came; hosted's wakes don't use them yet.

### Two-way sync (2027-01-01: `src/sync-door.ts`, `src/sync-log.ts`, `src/sync-copy.ts`, `src/clear-file.ts`; wire shapes in `src/core/sync/wire.ts`)

52. **The account's log.** A person's computers send what they did to their account's log and read what the others did.
    What any log promises is `src/core/sync/log.ts`; here is what hosted adds. Behind `AppOptions.sync` (the entry
    point's `HOSTED_SYNC=1`), off by default.
    - **Off is off.** Every path is a 404, `scope=sync` can't be signed in for, and no store gains a row. On, a store
      still gains none until its person registers a first computer. An account that had started one and then finds the
      switch off keeps queueing what is done online, and sends it once it is on again. Its computers can still be
      disconnected, and then count as gone; `/account/waiting` and `/account/computer-name` are 404s like the rest.
    - **One person's log is out of another's reach.** The store comes from the token alone (§1). A log's id, a
      computer's, an entry's and a night's token are looked up only inside that store, so another account's is an
      unknown name there. `test/sync-b-door.test.ts` tries each of them on every route and compares every row of the
      other account's tables after.
    - **A computer's token is not an AI's.** Its own scope (`sync`) and audience (`<origin>/sync`), only for an app
      that returns to the same computer, with an Allow page in its own words, and in no discovery document. It doesn't
      open `/mcp`, and no `/mcp` token, hooks key or session cookie opens these routes. Asked again at the call's turn
      in the store's queue. It is listed on the account page and disconnected there, and never counted as an AI
      connected. An app known by an `https` address is refused: ours registers, and nothing is fetched for a sign-in.
    - **A computer learns whose account it joined** from the answer to its first code exchange alone: the email, and an
      id that says nothing by itself (`oauth.ts#syncAccountId`). Until it registers, which is after its person's yes
      there, nothing is sent either way and the account page says it isn't syncing yet.
    - **Nothing lands in an account it isn't meant for, or is read from one.** Every answer after the token check, a refusal too, says whose
      account the token is for (that same id, `SYNC_ACCOUNT_HEADER`), and each call but `identity` names the account it is
      meant for: another one is a 403 (`other-account`), no name is a 400, and nothing is read or written. The refusal doesn't say
      whose account it is. The computer asks before it sends anything (`src/core/sync/CONTRACT.md`), and either end
      alone is enough (`test/sync-d-account.test.ts`).
    - **The log lives in the person's store file**, so it is locked, backed up, downloaded and erased with it, and
      counts toward its size limit. A full account takes no more entries (507), except a batch of deletes
      alone or of words to take out, and at most 10 MB of those.
    - **One account's large log doesn't hold up the others.** What is read, applied, sent again or emptied goes in steps
      of about a tenth of a second (`sync-copy.ts`, `APPLY_BYTES`) with other people's calls between them; a large file is rebuilt in a
      process of its own. One text is one step, so the longest possible (1 MB) takes up to a second. A log can be
      started again four times a day.
    - **An erase takes the words out as the account accepts it**, whether or not its sender is heard from again, unless
      the account had taken an undo of that same delete inside its 24 hours, by its own clock. The words leave the files after
      that, each in its own time: the store's file is rebuilt at the end of the same turn (`VACUUM`), and where they still
      are then while backups run, and for how long, is item 53's. Old backups age out as they do for any delete.
    - **Words stay in the log for a month at most** (`StoreLog#emptyOld`), whether or not anyone erases them. Looked at
      once a day, an entry's words go once the online memory and every connected computer have read them, or at 29 days,
      read or not. One that registered and never read anything is waited for a day only. Its place, id and kind stay (sent again with its words, it moves to the end, once), and every delete stays whole. The entries of a memory being deleted, or
      taken back from a delete, keep theirs for the whole time, since a computer that erased it is rebuilt from them.
      What only an entry says (an archive, a supersession) stays too, without its reason if that was in somebody's words.
      When the last computer is disconnected, signs itself out or loses its sign-in, all of it goes at once. While none is
      connected, what is done online goes into the log without its words.
    - **Nobody misses anything by it.** A computer that reads on from before what was emptied, or is new, is sent the
      online memory's rows again (`sync-copy.ts#sendAgain`), and what it did while it was away still goes in. Entries
      the online memory was sent and can't add yet are kept there beside the log, sent again with the rows, and said on
      the account page with their date. A client that only searches the log says so (`looking`) and sets none of this off.
    - **A handoff is carried for the other computers only while it is live**: until it is written over or retired, and 30
      days at most. It is never counted as waiting, and can't be cleared there (`handlers/handoffs.ts`).
    - **The person can clear what waits** (`/account/waiting`, asked once more there, CSRF; audited by count). Only what
      was waiting when the page was shown, by its number in the log, never what came since, and only entries that carry words: never a delete, an
      undo, or one of a kind this version doesn't know that names nobody's words, which is what a delete looks like. It leaves the online memory, the log and the file, and isn't taken again if it is sent again, also after the log was started again. A computer
      that hasn't read it by then never gets it.
    - **No fingerprint outlives its words.** An entry can say what its writer had read by a hash of it (`saw`). It goes
      with the words, in an erase and at the month's end, and an empty one is read as unknown. An erase takes it
      from later entries of a memory that had quoted the erased one and from the notes on my page too
      (`src/core/sync/quoted.ts`, `page.ts`). What a store keeps outside sync is as it was (`src/core/sync/CONTRACT.md`). KNOWN REMAINDER: the id of a setting, a tag merge or a project the online
      memory itself sends is made from its value with a secret key that is in the same file (`merge/rows.ts`). Whoever
      holds that file holds the value too, so it stays.
    - **At most one renewal at a time gives a computer's sign-in new tokens.** Spending the refresh token is one write. Whoever
      comes with one spent within the last 30 seconds gets a 503, `temporarily_unavailable`: nothing is given and nothing
      ends (`oauth-adapter.ts#JUST_RENEWED_MS`). A sign-in disconnected during its renewal gets no token either.
    - **One lost answer to a renewal doesn't sign a computer out.** Its last refresh token is taken once more within
      seven days after it was spent, as long as nothing of the answer was ever used, for a call or for a renewal: a laptop
      closed at that moment is rarely open again in minutes. What the lost answer held is spent then, so if two hold one
      sign-in, it ends as soon as the other comes. Disconnecting the computer or closing the account ends both at once. An
      AI's sign-in has no such second time.
    - **A computer has one sign-in.** When it registers with a new one, the one it had ends, whoever holds it. That goes by
      the computer's id: a memory folder that was copied or put back from a backup signs in under a new id, and the old
      sign-in stays on the account page until the person disconnects it or it runs out. And any computer signed in to the
      account can end another's sign-in by registering under its id; that one then asks its person to sign in again.
    - **What a thief could do with a copy of that one spent token.** They can't sign in with it once the computer has
      made a single call with the new one, normally within a second; but whoever brings a spent token then ends that
      computer's sign-in, and the person has to sign in again. If the answer really was lost, whoever brings the old token first, in those
      seven days, is signed in as that computer: able to read the whole memory that is synced, and to add, change and delete in it, until the sign-in ends.
      It ends the moment the real computer wakes and asks, within that token's own 30 days; later than that the server no
      longer knows the token, and it ends when the person signs in on that computer again under the same id; otherwise the
      person disconnects it on the account page (a folder that was copied, restored or moved to another disk, or that lost
      its key, gets a new id). The person sees it there: sync
      has stopped and asks them to sign in again. Until then the account page shows that computer as used at a time when it was off, and disconnecting it
      there ends it. If the real computer comes first, the thief gets nothing, and asking ends the sign-in, which the
      person sees in the same way. On the computer the token is kept encrypted, with its key in another place
      (`src/core/sync/CONTRACT.md`), so a copied memory folder doesn't hold it.
    - **A computer's name is the one the person saw when they allowed it.** It comes from the sign-in, never from a later
      request, is theirs to change on the account page, and is kept in their own store only: the sign-in's record lets
      it go once the store has it (`OidcStore#forgetClientName`). It goes when the computer leaves.
    - **The operator can empty every log at once** (`main.ts sync-empty`), for after the switch is turned off.
    - **The online memory is a copy like any other.** At the end of every turn in a store's queue, what was done there
      enters the log and what computers sent is applied; neither can fail the call it follows, and what couldn't be
      applied is kept with its reason. Of two words on one setting, merged tag or project, the later in the log stands here too, also when the
      earlier is read after this memory's own went in (`noteSent`). A delete that came from a computer is put on the erase timer. Its night is asked
      for, sent and ended in the same turn (`src/core/sync/nights.ts`).
    - **Before the first computer's memories arrive**, an online memory that has been used is copied
      (`move-in-merge.ts#copyBefore`), to go back to for a day; if that can't be made, the log doesn't start. The way
      back opens once no computer syncs with it. Once a memory that copy holds is erased here, the copy goes too, and the
      way back with it: an erase never leaves the words behind in it. So does one that can't be read. Disconnecting one marks it as left in the log, and it joins again by
      registering.
    - **A store restored from a backup gets a new log** under a new identity, so no computer's place in the old one is
      taken for a place in it.
    - No text of a request or an entry reaches a refusal, an error line or a log.

### The /try/ demo (DEMO D1, 2026-12-15: `src/demo.ts`, `src/turn.ts`, `src/model.ts`, `src/spend.ts`)

- **A demo visitor is no account.** Made by `signUpWithIdentity` with identity `demo` (SHA-256 of a random cookie) and
  `people.kind = 'demo'` in the same INSERT. Anything with a `kind` is left out of the spots, the counts, the
  onboarding mail and the alerts a sign-up checks (`kind IS NULL`). `funnel`, `mail` and `signups` read only
  `kind IS NULL` or `'reviewer'`. Test: `demo1-demo.test.ts`, which checks the funnel and sign-ups read the same
  before and after a visitor.
- **A demo store is never backed up.** It is not in `liveStoreIds` (`UNBACKED_KINDS`), and the tenants' `onCreated`
  gives it no key. Its erase lists nothing in the bucket and leaves no tombstone object there. `forgetDemo` drops
  its tombstone rows at once: the bucket never held it, so there is nothing to guard. A new demo store plants the
  demo's starter notes (`startDemoStore`, TRY7: `toldSet("demo")`, dreaming off) and assembles every wake at session
  start (`TenantsOptions.wakeBudgetFor`).
- **Demo chat text is apart from every account (D6).** It lives in `demo/demo.sqlite` on the volume: visitors, lines,
  and what the panel shows as kept. It is never in a store, the control database or a backup. A visitor is erased 14
  days after their last message (the app's timer, `Demo#sweep`) or at once (`POST /demo/erase`), through the
  account's delete path (`deleteAccount`), and their rows go with them.
- **The demo's secret filter (12-22).** Chat lines, kept items, steps and the cached wake go through the engine's
  secrets scan before they are written or cut. A value named in the visitor's message (`secretsIn`, read with the line
  before it) is taken out of the reply, the steps and every tool call that turn; it is held in memory for the turn only.
  The page shows a few plain words in its place, the same on the answer and on a reload. Test: `demo-secrets.test.ts`.
- **Spend fails closed.** Each model call reserves its worst case against the day's cap (`spend.ts`, pot `demo`,
  the UTC day, in the control database) before it is sent, and settles to the real usage after; a call that throws
  is settled at its whole reservation, and the demo's model never retries by itself. A call that lost its connection
  before any answer came is made once more by the demo (`Demo#create`), with its own reservation and inside the first
  try's clock; a timeout, an error the API answered or an answer cut off half-way is not. Test: `try-retry.test.ts`.
  The switch is asked again before every call (`SpendClosed`). A new visitor's store is made only after a first call's worth is held. The turn's model
  is chosen once at its start: Sonnet 5.5 below `DEMO_SWITCH_SHARE` (80%) of the cap, Haiku 5.5 from there. At
  the cap the demo answers "resting" and sends one email a day. The switch (`settings` row `demo`, `main.ts demo`)
  is read on every request, and an unreadable row reads as off.
- **The loop knows no demo.** `runTurn` takes the tools, rounds, token cap, system text and a `call` that holds the
  store for one call. Caps, cookie, kind and chat text all live in `demo.ts`, so a later product (a resident) can
  use the loop as it is. The key is passed to `AnthropicModel` explicitly (`DEMO_ANTHROPIC_API_KEY`), never through
  the zero-argument client.
- **The bot guard.** No visitor is made without a solved puzzle from `/demo/challenge`: HMAC-signed, two parts,
  used once by its body, at least `DEMO_MIN_SOLVE_MS` old, 16 zero bits. Every POST must carry one of the demo's
  origins. There is also a honeypot field. These stop browsers and lazy scripts, not a script written for the demo:
  the bounds are the per-address caps (hashed under a per-process salt, in memory; IPv6 by /64), the daily cap on new
  visitors, the free-disk floor and the dollar cap.
- **An erased visitor's store is never made again.** Erase and a turn are exclusive (`busy`), and every store call
  checks the store is still the visitor's live demo store before it opens it (`DemoGone`). Lines older than 14 days go
  whatever the visitor's last message says.
- **"Keep this one" moves memories, never chat text (DEMO D2).** `POST /demo/keep` (refused while a turn answers, as
  erase is) sends the browser to the app's own `/login?r=demo&keep=1`: no new way in. A link that page sends from the
  keeping browser is tied to the visitor by the link's id (`LinkRequest.linkId`, `LinkUse.linkId`), so the link and
  the code both finish it, and the sign-up carries `signup_source = demo`. A message or a new conversation from any
  browser of the visitor calls the keep off (TRY6-D round 2), synchronously with `busy` before anything awaits: the keep
  and its links go, each link's id is kept in `keep_cancelled` while it lives, and that link's press fails closed
  (`demo-cancelled`, "This chat moved on; start Save again."), moving nothing and never reaching the later move. A press
  that waits on `busy` reads its own link's tie again before it moves. The later move (`keep_later`) goes too, unless
  the message is from the browser that started it; and a browser joining by a share link cancels every pending save,
  the later move included (Mike: a joined browser's turns never move into the starter's account without a fresh
  Save). At
  the press, after the sign-up's backup hook, and only from the browser whose demo cookie is that visitor's (any other
  browser signs up or in and moves nothing, though a keep that made the account moves at a later sign-in to exactly
  it from the chatting browser, within 14 days), a NEW account gets the panel's memories that are still live, written as
  rows into its own store (backed up as any account's; marked `said_by = inferred`, `meta.movedFrom = "demo"`; the default importance for what each is about, not the demo
  writer's; its feelings, no stronger than their words' defaults and none on a note about "me"); then the visitor is erased as "Erase this now" erases them
  (chat text, demo store, person and kind rows). An address that already has an account is signed in to it and
  nothing of the demo moves or goes (Mike 12-15). Test: `demo2-keep.test.ts`.
- **The demo's starter notes and first meeting (TRY7, 2026-12-17).** A demo store's starter notes are listed apart
  from what it kept (`told` on `/demo/state`, `/demo/turn`, `/demo/new`; before a visitor has a store, the set's words),
  so nothing that counts what it kept counts one. An open never switches them to hosted's words (`reviseTold` leaves a
  `demo` store). The demo offers `meet` (hosted's script, unchanged); its offer rides the demo's wake block once ever,
  only in a wake made for a turn that offers `meet`; each answer is a kept memory, listed and shown as an ordinary keep,
  under the same quota; the meet tool's answer says the demo's keeping and leaving words, with no write-up
  (`demoMeetText`); `meet` is offered only to a store TRY7 started. A Save carries only "who made me" and Étienne's note
  into the new account as starter notes, beside the account's own (`told.ts#toldToCarry`, `plantCarried`): never two of
  one title, never rewriting a row the account holds. Test: `try7-seed.test.ts`.
- **"Continue on another device" is a share link, off by default (TRY6-D, Mike 12-16).** The setting is
  `settings.demo.share` (`main.ts demo share on|off`). While it is off, `/demo/share` and `/demo/adopt` answer as an
  unknown path does and `/demo/state` is unchanged.
  - `POST /demo/share` makes a 256-bit random token at the first ask, not with the visitor, and keeps only its
    SHA-256 (`share_links` in `demo/demo.sqlite`). It answers `https://counterparts.ai/try/#k=<token>`, with the token
    in the fragment. Asking again rotates the token, so the old link stops new browsers joining; browsers already
    joined stay until the erase or a save. It is refused while the visitor is busy (a turn or an erase).
  - `POST /demo/adopt {k}` takes the token in the body only, never a path or query. It looks the token up by hash,
    and an unknown token and a malformed one answer alike. A match gives this browser a cookie of its own (`devices`,
    hashed), so the first browser keeps working.
  - The page confirms before every adopt, because whoever sent the link can read the chat. `/demo/state` says
    `joined: true` to a joined browser, while sharing is on.
  - A browser with its own visitor is asked first (409) and switches only with `replace: true`. Its own visitor is
    then left to the 14-day erase. If its old cookie was a joined one, that `devices` row goes.
  - Reuse is bounded by: tries per address a day (a refused try isn't counted), joined browsers per visitor,
    rotation, the erase, `share off` and the 14 days. There is no global back-off: a 256-bit token can't be guessed,
    and one address could trip a global back-off for everyone.
  - **`demo share off` ends every link and every join.** The CLI deletes every `share_links` and `devices` row as it
    writes the setting (`dropDemoShares`). The server does the same at its next `/demo/*` request whenever it reads
    sharing off, for a setting written any other way. Meanwhile `visitorOf` reads `devices` only while sharing is on.
    Turning sharing on again revives nothing. Unlinking one browser without erasing isn't built; that's Mike's call.
  - Every guard keys on the visitor, so busy, the per-visitor limits and erase hold across browsers.
  - **Keep from any browser, finished only by the one that started it (round 2).** Pressing Keep stores the asking
    cookie's SHA-256 beside the keep (`keeping.cookie_hash`). The sign-up page's pending check, the press's "the
    browser that chatted" (#1005) and the later move (`keep_later.cookie_hash`) all read that hash, never "any cookie
    of this visitor", so a press or a later sign-in in any other browser of the visitor moves nothing. One keep per
    visitor: while its link is out, another browser's Keep gets 409 `keep-other-browser`; with none out, the newer
    press takes it over. A NULL hash (a row from before) means the cookie that made the visitor.
  - **Saving ends sharing.** A keep that moves the memories deletes the link and every joined browser (`moveTo`, before
    the erase), and every other browser reads `visitor: false`, as after a clear (if that erase fails, the cookie that
    made the visitor, possibly another person's, still reads, continues and can save the demo until the sweep erases
    it; the joined browsers are unlinked either way). A keep that moves nothing leaves the
    share as it was. `/demo/state` says `devicesJoined: true` to every browser of a visitor a link has joined, while
    sharing is on. Test: `demo2-keep.test.ts`.
  - The erase drops the link and every joined browser.
  - **A write names its chat (TRY-CHAT-ID, 12-23).** A browser's tabs share one cookie, and a join in one tab moves it
    under the others. `chat`, in the answers of `/demo/state`, `/demo/turn`, `/demo/new` and `/demo/adopt` (absent with
    no visitor), names the visitor, so both browsers of a shared chat read the same one and it outlives a restart. It is
    a labelled one-way hash of the person id (128 random bits, never sent to a visitor's browser), needs no column,
    opens nothing and is only compared. The page sends it with turn, new, erase, keep and share.
    - Another chat's id, or an id that isn't a string, while the cookie names a live visitor: 409
      `{error: "chat-changed", reply}`, no Set-Cookie, nothing done or counted. It comes before the off, resting, proof
      and limit answers, with no await up to the door's `busy`.
    - The cookie names no live visitor (expired, erased, sharing turned off): the id is not looked at and each door
      answers as before, so the page starts again by itself. A request whose own cookie a join has just replaced is
      still refused: that browser has another chat.
    - No id (a page from before the check): as before, until a link of the chat lives or has joined a browser; then the
      same 409, from the browser that made the chat too.
    - An answer still out when its browser joins sets no cookie, not the old one again, a new visitor's (an expired chat
      starting again) or the erase's clearing one: `adopt` remembers the replaced cookie's hash in memory for
      `DEMO_REPLACED_COOKIE_MS`, past the longest turn. A `/demo/state` that arrives with that cookie and finds no
      visitor forgets it: the join's answer was lost, and the browser may start again.
    - `/demo/adopt` isn't checked: a tab behind a join that opens another link with `replace` ends that join. It writes
      into no chat.
    - Not closed: a browser's FIRST message ever still out when that browser joins. The join's request carries no cookie to
      tie the two together, so the message's new cookie can land over the joined one. The joined tab's writes are then
      refused, never misdelivered.
    - Test: `try-chat-id.test.ts`.
  - The token is never in a log, event, count, email, error or debug field.

  Test: `try6d-share.test.ts`.
- **The demo's counts are counted when they happen, names only (TRY-REVIEW parts 3 and 4, 12-17; `src/demo-counts.ts`).**
  Day counts in the control database (`day_counts`, pot `demo`), never derived later from visitor rows (those go on
  Clear, a save and at 14 days): visitors by source (`source:<name>` from a FIXED list, `DEMO_SOURCES`: bsky, x,
  reddit, hn, threads, mastodon, linkedin, newsletter, github, google; any other tag is `source:other`, none is
  `source:none`; so no visitor-chosen text is ever a count's name), lifetime messages reaching
  1/2/5/10 (`reached:<n>`, on the day it happens), returns, the save chain (`offer-shown`, `keep-asked`,
  `signup-keep`, `kept`, and `first-connect`: the first tool call or hooks wake ever of an account with
  `signup_source = demo`, counted in `app.ts`'s use callback, never a gate), full / rest / off / refusal / empty /
  timeout / error / limit hits, and a turn-time histogram (`turn-ms-le:<bound>`) read back as p50/p95 bounds. Read by
  `/ops/counts`' `demo` block (the last 30 UTC days with any count, behind `HOSTED_COUNTS_TOKEN`, only with the demo
  wired; a read that throws gives `demo: null`, never a failed route) and `main.ts demo-digest [--day]` (read-only, as
  `signups`). No visitor words: every name is fixed words or a number. Test: `try-review-counts.test.ts`.
- **A visitor's source label is a slug, taken once.** The site sends its stored `?r=` (else `utm_source`) tag as
  `source` on the first `/demo/turn`; hosted keeps it on `visitors.source` only when that turn makes the visitor, through
  `accounts.ts#cleanSource` (lowercase `[a-z0-9._-]`, starting with a letter or digit, at most 40, anything else
  dropped whole; the site's `none` is none). Erased with the visitor row. Only that row keeps the slug itself; the
  counts keep its fixed-list name.
- **Each turn's codes, no words.** An answered turn's assistant line carries `ms` (what the visitor waited, the store
  work after the model included, on a monotonic clock), `outcome` (ok, refusal, empty) and `verdict` (risk, unsure,
  none); a known visitor's turn that wrote no line, or failed after it, gets a `turn_status` row (timeout; error: a model
  call failed, a store locked, or a 500 after the model; rest, off, limit, limit-address, each noted once per visitor
  a UTC day; with `ms` and `verdict` where a model ran). Erased with the visitor, aged out with the lines at 14 days. A new visitor refused (full, proof, an address cap) has no
  row: only the day's count. An old demo file gains the columns at start, in one transaction (`visitors.messages` back-filled from its lines).
- **The owner reads the chats on the server, and nowhere else (TRY-REVIEW, Mike 12-17; `src/admin-demo.ts`).**
  `GET /admin/demo` answers only a signed-in account `HOSTED_ADMIN_ACCOUNTS` names (person ids, which `main.ts admin-id
  <email>` prints read-only, or emails; unset, nobody), by the account page's own session; anyone else, any other
  method, a cross-site request that isn't a top-level navigation, or a path under it falls through to the unknown
  path's 404. It is drawn from the live demo file on each load (`Demo#reviewRows`: live visitors, by default those
  last active in the last 3 days; no line or step past 14 days; kept memories live as long as the visitor) and writes
  nothing; the words go to no log, event, count or file, and an erased visitor is gone from the next load. A malformed
  row is drawn as "(couldn't draw this row)", never a 500. Read-only, no script, `no-store`, `noindex`. Test:
  `try-review-admin.test.ts`.
- **Privacy answers come from the page's words (TRY gauntlet, 12-21).** The frame carries `DEMO_PRIVACY_FACTS`: the
  disclosure under the chat (may be read by the team and the AI assistants that help run it; erased 14 days after the
  last message), the clear dialog's names (`DEMO_CLEAR_WORDS`), what a share link lets its holder do, and that it never
  guesses who sent a visitor or holds a link; it answers privacy questions from those lines only, before any starter
  note. A word the page changes is changed here. Test: `try7-seed.test.ts`.
- **A forget takes the earlier versions with it (TRY gauntlet).** When a turn deletes a memory, or the reconcile finds
  one held, every listed memory that gave way to it, down the chain (`earlierVersionsOf`: replaced, corrected, or
  changed by an update, through any pair that names it), goes on the same 24-hour hold (`holdForRemoval`, the model's
  own door: hidden now, erased by the timer; audited `removal.held` as the engine's hold is) and off the panel, with one "forgotten" row for the thing forgotten. An undo brings back the one deleted and
  the versions its forget took along, each released as the engine's undo releases one and marked as it was
  (`forgotten.state`); not one that another memory still forgotten had replaced too,
  nor one asked for by itself as well (it has its own row, and its own undo). A second forget takes them all again,
  for its own 24 hours. A read of the store that fails leaves both to the next turn's (`forgotten.owed`, kept until one
  succeeds). Tests: `try11-gauntlet.test.ts`, `try12-undo.test.ts`.
- **`inView`: what each turn's prompt carried (TRY gauntlet).** `/demo/turn`, `/demo/new` and `/demo/state` (the last
  turn's, with that `turn` beside it) answer `inView: {carriedIn, keptHere, ambient}`, memory ids read off the blocks actually sent (the wake's
  list; the block kept since; the engine's per-turn recall), kept per turn on `came.view`. Presence, never use.

### Residents (RES1a, 2026-12-17: `src/residents.ts`, `src/resident-registry.ts`; core seam `McpServer#residentWake`)

- **A resident is no account, and is backed up.** A counterpart that lives on this server (Reel, Wren): a person of
  `kind = 'resident'` with identity `resident` = its name and one store, made in one INSERT (`addResident`). Like a
  demo visitor it is in no count (`kind IS NULL` everywhere); unlike one it is not in `UNBACKED_KINDS`, so its store
  is keyed, replicated and restored as an account's. It has no email, so no sign-in reaches it; a store moves into it by the operator's `import resident:<name> <file>
  --starter-notes keep|hosted` (refused without the choice; `keep` opens it with no `toldSurface`, so its own starter
  words stay), through the same resident hooks the server opens it with (`residentStoreHooks`). Test:
  `res1a-residents.test.ts` (funnel, sign-ups, mail, counts and spots read the same after a day and a night; a key and
  a place in the sidecar's configuration).
- **Its switches live in the control database** (`residents` table: on or paused, model, night model, nights,
  place, monthly cap, the day whose night is owed; no words), changed by `main.ts resident` beside the running
  server.
- **Per store, never app-wide** (`TenantsOptions.nightsFor`, `placeFor`, `wakeBudgetFor`): a resident's store opens
  with `nights: "host"` (the engine never tells its wake to run a night), its wake assembled at Claude Code's budget,
  in its own place when it has one (the folder it lived in on Claude Code, as its scope), and starts with no starter
  notes (`startResidentStore`). Every account keeps the app-wide settings and claude.ai's place.
- **Its wake is Claude Code's shape** (`McpServer#residentWake`, a method, not a tool: `tools/list` and `wake`'s
  schema are unchanged): the clock, notices and plain reminders, then the wake with its lanes where the page put them
  and its handoffs; no claude.ai session line, share, night line or write-up pointer. A closed conversation's session
  ends in the registry (`residentSessionEnd`), as Claude Code's SessionEnd ends one. On a copy of take3c's day-37
  store with its place set, the render matched the last wake Claude Code handed Reel lane for lane
  (`scripts/resident-copy.ts wake-diff`); what differed is listed in NOTES.
- **The frame around the generic loop.** `open` (pace decided, wake composed), `say` (the engine's per-turn recall
  on each message), `close` (`session_end` and `chapter` with the conversation in front of it; the conversation's
  lines are then dropped, and the day is lived: its night is owed), `night` (a quiet wake, `dream` launch followed
  to its journal on the night's model, then `refreshWake`). The conversation lives in memory only: no transcript (unless the resident keeps them: RES1e, below).
  One thing at a time per resident.
- **Spend: slow, not cut off below a hard ceiling, told.** One pot per resident (`resident:<name>`, the UTC month;
  default cap $20, so two residents' ceilings, $48, stay under the key's $50 Console limit). The pace is decided at a
  start: `slow` from 80% of the cap, `resting` at the cap (no new conversation, with words saying until when; a night
  owed still runs). One email a month when it is first met slow or at rest, whatever spent it (a turn, a close, a
  night). Inside a conversation every call goes through up to the hard ceiling, 120% of the cap; crossing the cap is
  told once, in the next message. At the ceiling a reply IS stopped: the resident's history says so, a close waiting
  on it is kept and retried, and the operator gets one email. A call the API answered with an error status settles
  at nothing; one that threw without an answer at its reservation; one a crash left is counted spent at the next
  start (`SpendLedger#settleLeftovers`). A model the ledger can't price is refused at `add` and `model`.
- **A failed close keeps the write-up.** Tried once more at once; then the conversation is kept with its lines (the
  resident busy), and `sweep` retries it on a back-off (1 hour, doubling, at most a day), up to 6 tries (the ceiling
  never counts). **Nights**: done at the dream's journal, a decline, `nothing-new` or `dreamed-today`; dreaming off in
  the store means none is owed (its `nights` set `off`, the steward told); a night never changes the setting itself
  (the frame refuses it); unfinished, it is retried on the same back-off, and `sweep` runs one only after the owed day
  is over in the store's own day. Every night's session ends, however it went.
- **Off without its key.** `RESIDENT_ANTHROPIC_API_KEY`, passed to `AnthropicModel` as an argument, never printed,
  no server-side fallback. On the server a resident is started by the scheduler below (RES1b) or a private chat (RES1c).

### Residents' hands and beats (RES1b, 2026-12-17: `src/resident-phone.ts`, `src/resident-files.ts`, `Residents#beat`, `#tick`)

- **Its own phone number.** App tools (`phone_inbox`, `phone_read`, `phone_thread`, `phone_contacts`, `phone_send`,
  `phone_ignore`) over AI Phone's HTTP API with the resident's own `cp_` key (`RESIDENT_PHONE_KEY_<NAME>`, in the
  Authorization header only, never printed; `egress.ts#phoneRequest`, destination 5). Offered on a conversation and a
  beat, never a close or a night. **No key: no tools, and no word of a phone** in any system text.
- **The resident is the person.** Every phone answer is rebuilt from an allowlist of fields with hosted's own rules
  (`residentPhoneRules`); the phone's `rules`, `next`, notes and error sentences (its "your person", "never from a
  scheduled task") never reach the model. The phone repo is unchanged.
- **Mike's rules, held in the wrapper.** It answers only its contacts (in its phone contacts with `auto_reply` true,
  not blocked), as itself (`from_ai: false`, never `as`). A sender is matched by `verified_sender` and
  `sender_address`, never `from` (which can be a typed name). A letter that waits for Mike (sealed, `first_contact`, a
  visitor's, a non-contact's) is an envelope (who, when, why: no text, even when the phone gave it), and is never
  opened (no request carries `open`), answered, or put away; its sender isn't written to in that conversation, nor
  in any later one while a first letter from them has nothing from the resident's number after it (the thread is
  checked before a conversation's first send to them; Mike answering from the web clears it). At
  most `RESIDENT_PAIR_CAP` (1) letters to one number per conversation. Only a definite refusal (400, 401, 403,
  404, 413, 429) means a letter wasn't sent; anything else (a 5xx, a redirect, a timeout) counts as sent, is told to
  the model as maybe sent, and is said so in the digest. A 401 stops that resident's beats and emails the steward
  once a month. No contact is added or changed from here. Test:
  `res1b-residents.test.ts`, against a stand-in phone seeded with the phone's own rules.
- **Read-only work files.** `work_list` and `work_read` over `<data root>/resident-work/<name>/`, filled by
  `main.ts resident <name> work-in <folder>` (regular files and folders only, no dotfiles, `.git` or `.env*`; each
  text file through the secrets gate and copied redacted when it fires, the files named; 5 MB and 2,000 files at
  most, replaced whole). A path is relative, has no `..`, crosses no symlink (each part `lstat`ed), and its real path is inside the
  folder's; reads are 48,000 characters a call, text only. No folder: no tools, no word of one.
- **Beats, OFF twice over.** `tick` (the app's 10-minute timer) does nothing unless `RESIDENT_SCHEDULE=on`; then it
  runs `sweep` (idle closes, owed nights) and a beat for each resident whose `beats` is on (`main.ts resident <name>
  beats on`; default off, and RES1a's table gets the column as off). A beat is due every 56 hours at the `on` pace,
  112 at `slow`, none when resting, paused or off, and only between 09:00 and 21:00 in its zone; one resident at a
  time, one tick at a time. It is counted when it begins and never tried again at once.
- **What a beat does.** The pace first (resting: the phone and the model are asked nothing). Then the phone's unread
  check (which reads nothing; the beat is counted only once it answers): when every unread letter is sealed or a
  first letter (the larger of the phone's two counts, never their sum), the model isn't woken. Otherwise a `beat` ask (24 rounds,
  `remember`/`recall` and its hands), then the close, so the day is lived and its night follows.
- **The steward's digest.** One email a beat at most (`RESIDENT_STEWARD_EMAIL`, else `HOSTED_ALERT_EMAIL`): who wrote
  from its contacts, whom it answered, what waits for Mike (who, when, why). Made from the wrapper's ledger, never the
  model's words; no letter's text. With nothing else to do, the unread letters are read as envelopes for the
  steward only, and told when a letter is waiting that wasn't told before (by id). Any other conversation that saw
  letters waiting (a send's thread check reads them, and the phone marks a shown letter read, which can put out
  Mike's unread light) sends the same digest at its close.

### A private chat with a resident (RES1c, 2026-12-17: `src/resident-chat.ts`; `Residents#open({chat})`, `#say({from})`)

- **Two people, one link each, per resident** (Mike and Étienne, `RESIDENT_CHAT_HOLDERS`). A link is 32 random bytes,
  base64url, made only by `main.ts resident <name> chat-link mike|etienne [--rotate]` and printed there once; the
  control database keeps its SHA-256 alone (`resident_chat_links`). A second `chat-link` for the same holder is
  refused unless `--rotate`, which stops the old link at once. The link is the site's page
  (`https://counterparts.ai/r/<name>/#k=<token>`): the token rides the fragment, and the page sends it in the POST
  body (`k`) or the `x-counterparts-key` header, never a path or a query.
- **Three doors, POST, JSON**: `/resident/<name>/state`, `/turn`, `/close`, for the browser origins in
  `RESIDENT_ORIGINS` (exact origins only, never a wildcard or `null`; default https://counterparts.ai). The Origin
  check is the CSRF guard; the link is the gate, from any origin. `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`,
  `Referrer-Policy: no-referrer`. Per-link limits (60 messages and closes, 600 reads an hour).
- **The same 404 by construction.** Residents off (no key), an unknown resident, a missing, malformed, wrong or
  rotated token, another resident's token, a token only in the query, another origin, a GET: the route declines, so
  the server's own 404 answers, word for word an unknown path's (no CORS headers). A preflight is answered only while
  residents are on, and the same for any name. Test: `res1c-chat.test.ts`.
- **Who is speaking.** The conversation's frame names the holder who opened it and both holders
  (`residentChatWith`); every message starts with `[From Mike]` or `[From Étienne]`, so either may write in the same
  conversation. The engine's `saidBy` can't name a person, so the frame asks the resident to say whose words a memory
  holds in the memory itself.
- **Memory tools only** (`RESIDENT_TOOLS.chat`: remember, which also settles; recall; delete_memory; self_page). No
  phone and no work files, and no word of them, whatever keys or folders the resident has.
- **No transcript** (with the resident's `transcripts` switch off; on: RES1e, below). The page's lines are held in memory only while the conversation is open; "end conversation"
  drops them before its close runs, and the app's 10-minute timer closes a chat idle past `RESIDENT_IDLE_CLOSE_MS`
  (an hour; never one whose message is being answered, which `state` says as `inFlight`) whatever `RESIDENT_SCHEDULE` says (`Residents#sweepConversations({chatOnly})`), and they go with it. A
  conversation opens at its first message, never on a read (its wake claims as it is composed). One conversation at a
  time per resident, as ever. The day is lived at the first answer, so a chat day owes a night (which runs only with
  `RESIDENT_SCHEDULE=on`).
- **Spend and the panel.** The resident's own pot and cap: resting refuses a new conversation with words, a
  conversation that crosses the cap finishes. `state` gives the month's spend as a line, the open conversation's
  lines and steps (the demo's `demoSteps`, plus `self_page`'s), and the panel read from its store in its queue: its 20
  most recent memories, its page, its last dream's journal and last reflection.
- **The panel's memories (RES1d, 2026-12-17)** are `/demo/state`'s kept shape, so the site's inspector takes either:
  each memory's marks (`demo.ts#keptMarks`: importance, feelings with levels, weight, said by, kind, status, novelty,
  strength today, and `changed` for one that settled an older one), a `state` and `stateBy` for one no longer current
  (`storeKeptState`), and the forgetting curve on the newest it lived only. `housekeeping: true` marks one it didn't
  live in a conversation: the night's (reflection, dream), a chapter's copy, or a note whose words name a memory by id
  (the note a settle or a tidy-up leaves); the site never shows one as "on its mind". No memory id reaches any words
  (memories, steps, the reply, its page, the night): each is named by that memory's title or the start of its words,
  an unknown one, a fragment of one, and a memory it forgot (held, its hold claimed, or erased: `deniedIds`) dropped
  (`withoutIds`). Lines and steps are kept as said and named at answer time, so a memory forgotten since is never
  named later; the list and `changed` leave a forgotten memory out the same way. What the engine's per-turn recall
  brought to mind with a message is a recall step ("came to mind: N memories": surfaced, footnotes and LT3-P's full
  showings, none at 0), so the panel counts it. A turn whose later model call fails (the live server makes each once)
  keeps the steps of the calls that landed, as a turn with no lines, and its conversation stays open; so does a turn
  the ceiling stops. `state` stays store reads only: no model call, no claim, no day lived. Test: `res1d-panel.test.ts`.

### Residents keep transcripts, once they agree (RES1e, 2026-12-17: `src/resident-transcripts.ts`; `Residents#keepLines`, `#reopenKept`, `#forgetConversation`, `#eraseForgotten`)

- **A switch per resident, OFF by default** (`transcripts` in `residents`; `main.ts resident <name> transcripts on|off`),
  read at every message: no restart. **Off is RES1c exactly**: the same frame and with-line words, the same tools
  (`engineTools(RESIDENT_TOOLS.chat)`), no diary, no ledger row, the chat's words in no file after its close. Test:
  `res1e-transcripts.test.ts`.
- **From switch-on only** (Reel's condition): a line is kept only when the switch is on as it is said; an open
  conversation's earlier lines are never written. The frame says so at the next message ("a diary ... It is not your
  memory"), and so does the chat's with-line (composed per ask, `keptWithWhom`).
- **The diary, backed up** (Mike 12-17: an exception to "backups never hold conversation text", for residents only; a
  user's store keeps the rule): a table (`resident_transcript_lines`) in the resident's own `counterparts.sqlite`, which
  Litestream already replicates under the store's key. No new backup path, and nothing in `spans/` (the wake,
  coverage, write-up debts and the worker's 3-day retention never see a kept line). Kept until deleted. Each text goes
  through the store's secrets gate. The search index is a rebuildable cache in `<tenant>/diary/`.
- **The ledger** (`resident_conversations`, `resident_transcript_told` in the control database; no words): each kept
  conversation's id, opener, speakers, times and line count, and who was told since the switch last went on (per
  speaker). **Told means the page showed it**: `state` and a turn's answer carry the notice until the speaker's page
  acks it (`told: <since>` on a later call); sending it isn't telling, and nothing an untold speaker says is kept.
- **Search**: in a private chat while the switch is on, `recall` is offered with its diary's `transcripts` mode in
  hosted's words (`withDiary`, a copy: every host's `tools/list` and the demo's are the same bytes), answered by core's
  `transcriptsRecall` with the diary as a host's own source (`TranscriptWiring.extra`): every conversation, the one it
  is in left out, forgotten ones fenced off.
- **A restart keeps an open conversation** (switch on): at start each conversation the ledger holds open comes back
  with the same id, a fresh wake and its kept lines as history and page lines; a message, End (one write-up) and the
  idle sweep work as before. Switch off at the start: it is closed in the ledger, as today.
- **Forget**: `resident <name> forget-conversation <id>` or the resident's own `forget_conversation` (an app tool,
  offered in a chat while the switch is on): hidden from search and the page at once, undone with
  `unforget-conversation` inside a day, then its rows are deleted on the app's timer (`secure_delete`) and the search
  index rebuilt. It leaves R2 as any deleted row does: within 18 h (`backup.ts#SNAPSHOT_HOURS`), inside
  the account page's "within 24 hours". In all: hidden at once, erased after a day, out of the backups within a day
  after that. `resident <name> conversations` lists them (no words). A forgotten conversation is fenced off for good
  (erased or not), and an erase deletes again any rows a restore from before it brought back. The same exposure a
  deleted memory has: a pre-migration copy (`VACUUM INTO`, taken before a schema change, kept 14 days on the volume,
  `snapshots.ts#PRE_MIGRATION_KEEP_DAYS`) taken before the erase still holds its rows until it ages out.
- **Switch off with earlier kept conversations** (the coordinator's call, 12-17): nothing new is kept, and in a private
  chat its diary stays searchable and `forget_conversation` stays offered, with a frame sentence that says both
  (`RESIDENT_EARLIER_FRAME`). Off with none left (never on, or all forgotten): RES1c/RES1d exactly.
- **A close cut by a restart** (its close began: `closing_at`) is never brought back to the page; the next sweep
  finishes it, told its chapter landed when it did (`chapter_at`), so one chapter. A forgotten conversation is closed at
  start, so an unforget days later never reopens it.
- **Readers**: the resident, and the two link holders through `POST /resident/<name>/past` (`{k}` lists, `{k, id}`
  opens one read-only), behind the same gate and the same 404 as the other doors. The admin page reads none of it.

53. **Erased words leave the file beside a store too** (2027-01-02; `src/side-file.ts`, `src/clear-file.ts`; the number
    before is kept for work under way). An erase takes a memory's words out of the rows at once, in pieces of about 25 ms with
    everybody's calls let in between. Old copies stay in unused parts of the store's two files until each is written anew
    (`src/rewrite.ts`), and the record says `complete` only after both. Where the words still are, and for how long:
    - **The database file**: written anew right after the erase, then until Litestream next folds the write-ahead file
      (`-wal`) into it: about a minute.
    - **The search index's file**: written anew after a minute without a call of that person's, and no later than an
      hour after the erase, called or not. It is never backed up.
    - **The `-wal`.** Backups keep it open, so it can't be emptied. Once it has begun again at its start, and two looks 25 s
      apart found it so, SQLite writes over the old part. In real time beside Litestream: a minute or two, at most three
      in the runs in NOTES, with a save every 10 s, every two minutes or none. A look opens no store.
    - **Litestream's own files on the same disk** (`litestream-meta/`): some minutes more, 5 to 15 by its settings.
    - **The backups**: by their own rules, not settled here.
    - **Not done in time:** more than 1 GB at once, more than two seconds, or a fault such as a full disk is counted as an
      error (`server.tenant.ErasedWordsStayError`, so in the daily digest, §47) and tried again after
      a minute, then after 5, 15 and 60, then every six hours. Words still
      there a day after the erase are said there too, once a day.
    - **What it costs others.** While it writes over, the store's own calls wait behind it, and a save from another process
      waits: two seconds as a rule and four at the very most, inside the five it waits. The process
      that does it is started before that, with nobody waiting for it, however long it takes. The writing anew is in a process
      of its own too, one file at a time, with only that person's calls waiting: at 30,000 memories 0.3 s, then 2 to 3.5 s
      for the index. It is killed after 4 s for the database file (about 500 MB on a fast disk) and 30 s for the index, and
      that counts as a fault. The store's worker, outside that queue, waits for the database file up to five seconds.
    - **Owed after a restart too** (`side_files` and `rewrites` in the accounts database: rounds, numbers and times, no words). With backups on, each
      store nothing was noted for is looked at once after a start, which also clears what older builds left.
    - **Only stores.** The accounts, sign-in and host databases have a `-wal` of their own, and nothing clears those.

## What it drops, for now

- Per-store replication lag in `/readyz` (it sees control's uploads only), alerts beyond Railway's own, and the Fly
  fallback (`INTERFACE-GAPS.md`).
- The 2026-07-28 stateless revision: later, behind a version switch (DESIGN §3).
