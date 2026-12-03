### Decided by the ONB1 builder, 2026-12-03, lightly held (what counts as a repeat offer)

- Decided by the ONB1 builder, 2026-12-03, lightly held: the short repeat (no introduction)
  is for a meeting put off on an earlier day: state `later`, or an `offered` an earlier day
  left (`onboarding.ts#repeatOffer`). A `not_started` whose day-one wake offer Claude never
  acted on (no `meet` call) still gets the full introduction on day two. Why: nothing
  records that the person saw an introduction then; the cost is that a Claude that offered
  in prose without calling `meet` will introduce itself again on the second day.
