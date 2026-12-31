### Decided by the TRY7 builder, 2026-12-17, lightly held (the demo's starter notes and first meeting)

- Mike's OK 12-17 10:16 (relayed by ROADMAP), brief `TRY7-seed-step1.md`, plan `DEMO-SEED-plan.md`.
- **A third surface in `toldSet`, `demo`, inside v3.** No set version bump: local's and hosted's words are
  unchanged (sha snapshot in `hosted/test/try7-seed.test.ts`), and a bump would send every store through a revision
  pass for nothing. A later change to the demo's words is a new set like any other.
- **A demo store's words are never switched by an open.** Demo stores open with `toldSurface: "hosted"` like every
  hosted store; `reviseTold` leaves a store whose surface is `demo` alone, and never switches a store to the demo's.
- **Save is the surface switch said as rows, not `reviseTold` itself.** The demo's Save copies the panel's memories
  into a new account whose store `startNewStore` has already planted with hosted's factual set; the demo store is
  never opened on hosted's surface. So `toldToCarry` (demo side, read only) and `plantCarried` (account side) carry
  ONLY "who made me" and Étienne's note, never two of one title, never rewriting a row the account holds. Review of
  #1033: carrying "any starter whose words differ" would carry stale demo words into accounts after any rewording
  (demo stores get no revision pass), so it is the two and nothing else.
- **The two shared guidance notes ("show memory", "a life of my own") don't come on Save.** A new account gets the
  factual set only (DIR3b). Open for Mike: carry them too.
- **Dreaming is off in a demo store.** True there (no night runs), so the meeting's close promises no dream.
- **The meeting's offer rides the demo's own wake block** (its wake is quiet, `night: true`), once ever, in the demo's
  words (`offerLine`'s `demo`: "came to this demo" for "added a connector"), only in a wake made for a turn that offers
  `meet`, and `meet` is offered only to a store TRY7 started. Once a meet call is made the cached wake drops the offer.
- **The meet tool's answer is rewritten in the demo** (`demoMeetText`): the script's claude.ai lines to say word for word
  (Counterparts never receives our conversations; remove the connector) become the demo's (kept 14 days, may be read,
  "Clear this counterpart"), and the finish step's write-up with `session_end`/`chapter` is taken out. Core untouched.
- **A remember that `updates` a starter note** writes the visitor's memory; in the demo it loses the "Told: " title.
- **Meet answers are ordinary keeps on the panel**: listed in `kept`, shown as `remember` steps, carried in the next
  conversation's wake, moved on Save.
