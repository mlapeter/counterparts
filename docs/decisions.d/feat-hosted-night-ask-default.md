### Decided by the DIR2 builder, 2026-12-01, lightly held (a new hosted account starts on dreaming ask)

- Mike, 2026-12-01 19:37 ("agree with your rec for that"), from the directory policy pass's O7: a store the
  hosted server creates starts on dreaming `ask`, so a night runs in a chat only after the person says yes.
  Accounts that exist keep their setting, `auto` included; local installs still start `auto`.
- Decided by the DIR2 builder, lightly held: `startNewStore` writes no setting (`beginNewInstall(store,
  { dreaming: false })`), so the store reads `DREAMING_DEFAULT`, the same unset path a local `start-fresh`
  takes. Why: no new meta, and "just do it each day" writes `auto` with its marker as any chosen setting does.
- Decided by the DIR2 builder, lightly held: the hosted starter notes' nights words (`HOSTED_NIGHTS_TIP`,
  `HOSTED_NIGHTS_HOW`) say both ways (ask, or run it first if told to just do it each day), not the default,
  since a note outlives the setting it was planted under. No new starter-set version: existing accounts keep
  their words (true on `auto`), and those earlier words are frozen in `told.ts` so the surface switch still
  reads them as planted.
- Decided by the DIR2 builder, lightly held: claude.ai's `dream` and `reflect` descriptions say launch
  returns the procedure as text, not to follow the steps it returns (O8); the launch result's `how` still says
  to follow its prompt, and the wake's night lines are unchanged.
