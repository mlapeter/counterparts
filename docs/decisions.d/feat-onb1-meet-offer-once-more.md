### Decided by the ONB1 coordinator, 2026-12-03, lightly held (what counts as a repeat offer)

- Decided by the ONB1 coordinator, 2026-12-03, lightly held: the short repeat (no
  introduction) is for any offer made on an earlier calendar day (`lastOffer`), whatever the
  state since: `later`, `offered`, or `not_started` (the day-one wake line was shown and
  Claude never called `meet`) — never once `done` or `skipped`
  (`onboarding.ts#repeatOffer`). Why: the wake's line was shown, so the intro was offered
  once; this also covers a Claude that offered in prose without calling `meet`, which would
  otherwise have introduced itself again on day two.
