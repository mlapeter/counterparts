- **claude.ai step 1 links Claude's directory.** The account page's first claude.ai step opens Counterparts Memory in
  Claude's directory (claude.ai/directory/counterparts-memory) to click Connect; adding it by address (a custom
  connector) is the fallback in a "Can't connect from the directory? Add it by address" fold, with a line saying to add
  it only once. Step 2 now reads "Back in claude.ai, open claude.ai/plugins". Hosted only.
- **The setup steps stay until something is kept.** For accounts made once this version runs, the account page keeps
  the setup steps open until the first memory is kept through the connector, or the person clicks "I've done these"
  (a wake alone no longer folds them). Older accounts keep the earlier rule (the first tool call). Hosted only.
- **One row per connection.** Pressing Allow twice, or closing a connect and starting again, no longer leaves a second,
  "Not working" row on the account page: the next Allow for the same app removes an earlier one that never gave
  anything out. Hosted only.
- **Two switches for the directory arrival, both off.** `HOSTED_ARRIVAL_PAGE` (`all`, or a list of email globs for a walk account) shows someone arriving from Claude's
  directory "Two quick things so it works well" (the instructions to paste, Always allow) after Allow, with a "Done,
  take me back to Claude" button that finishes the connect. `HOSTED_WELCOME_CONNECTING=1` gives a sign-up made inside
  a claude.ai connect a welcome with the two things left instead of "connect it". Off, both are as before. Hosted only.
- **Sign-ups by source in `funnel`.** A counts-only table: the site, a claude.ai connect-first sign-up (the directory's
  upper bound), another AI's, and none recorded; approximate, from the landing page and how soon the first Allow
  came. Operator tool only.
