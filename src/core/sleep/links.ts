/**
 * The "same as" phase (S2, 2026-12-20): the night links one thing told twice —
 * both memories stay, each points at the other — and never merges, fades or
 * archives anything. Right after `dedup`, so a pair dedup already folded is not
 * linked too; every lived day.
 *
 * `core/same-links.ts` owns the verdict and the write (`Store#linkSame`);
 * `sleep/` owns the cadence and the budget (`BUDGETS.links` a night). Like the
 * interference sweep, the work is handed in as a `SameLinkFn` by the
 * composition root: this module does not import it. A missing fn is
 * `did-not-run` with reason `no-links-fn`; the switch off is a run that did
 * nothing, counted `switched-off`. Under observer it counts what a night would
 * link and writes nothing.
 */

import type { SameJudgeOpinion, SameMemory } from "./same.js";
import type { PhaseCtx, PhaseOutcome } from "./types.js";
import { countSkip, emptyOutcome } from "./types.js";

export interface SameLinkInput {
  readonly day: number;
  /** False under observer: write nothing, count what a night would link. */
  readonly apply: boolean;
  /** Links a night at most. */
  readonly budget: number;
  /** Judge opinions for a pair, already in hand (a cache); read only when the linker's judge switch is on. */
  readonly judge?: (a: SameMemory, b: SameMemory) => readonly SameJudgeOpinion[] | null;
}

/** One link: the later memory, the earlier, and the rule. Ids only. */
export interface SameLinkRecord {
  readonly later: string;
  readonly earlier: string;
  readonly why: string;
}

export interface SameLinkOutcome {
  /** False when the linker is switched off. */
  readonly on: boolean;
  readonly examined: number;
  readonly linked: readonly SameLinkRecord[];
  /** Why each pair read stayed unlinked, by reason. */
  readonly skipped: Readonly<Record<string, number>>;
  readonly skippedForLimit: number;
}

export type SameLinkFn = (input: SameLinkInput) => SameLinkOutcome;

export interface LinksResult extends PhaseOutcome {
  readonly linked: readonly SameLinkRecord[];
}

export function runLinks(ctx: PhaseCtx, links: SameLinkFn | undefined): LinksResult {
  const out = emptyOutcome();
  if (links === undefined) {
    out.skipped["no-links-fn"] = 1;
    return { ...out, linked: [] };
  }
  const r = links({ day: ctx.day, apply: ctx.apply, budget: ctx.budget });
  if (!r.on) {
    countSkip(out, "switched-off", 1);
    return { ...out, linked: [] };
  }
  for (const [reason, n] of Object.entries(r.skipped)) countSkip(out, reason, n);
  out.examined = r.examined;
  out.changed = r.linked.length;
  out.budgetExhausted = r.skippedForLimit > 0;
  out.skippedForBudget = r.skippedForLimit;
  ctx.event("sleep.links.sweep", undefined, {
    day: ctx.day,
    examined: r.examined,
    linked: r.linked.length,
    skippedForLimit: r.skippedForLimit,
  });
  return { ...out, linked: r.linked.map((l) => ({ later: l.later, earlier: l.earlier, why: l.why })) };
}
