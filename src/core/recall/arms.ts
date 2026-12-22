/**
 * SESSION ARMS (2026-11-30, Mike's go): several recall changes measured in the
 * same window, each against its own control, with no calendar holds.
 *
 * A change that is armed runs its OLD path in about half the sessions and its
 * NEW path in the rest. Which half is a hash of the change's name and the
 * session id, so a session stays on one arm for its whole life, and two changes
 * split the same sessions independently of each other (about a quarter in each
 * pairing). The `recall.decision` row carries the session's arms
 * (`arms: {"oq4-header": "new"}`), and `counterparts probe-oq4` reads by them.
 *
 * OPT-IN PER STORE: the host configuration's `"sessionArms": true`
 * (`adapters/config.ts`). A store without it always takes "new" — the shipped
 * default — and its rows carry no `arms`. Only the owner's store opts in.
 *
 * THE END-DATE RULE: every arm names an end date. Past it the arm resolves to
 * "new" for everybody and is no longer recorded; a test fails once an arm is
 * more than `ARM_GRACE_DAYS` past its end, so the losing path is deleted rather
 * than left in the code.
 *
 * Pure: no store, no clock. The caller passes the calendar date.
 */
import { createHash } from "node:crypto";

import { addDays } from "../time.js";

export type Arm = "old" | "new";

export interface ArmSpec {
  /** The change's name, as the decision row records it. Never renamed while live. */
  readonly name: string;
  /** First calendar date the arm splits sessions (YYYY-MM-DD, inclusive). */
  readonly start: string;
  /** Last calendar date it splits them (inclusive). After it: "new" for all. */
  readonly end: string;
  readonly description: string;
}

/** Days past an arm's end before `arms.test.ts` fails: time to read and delete. */
export const ARM_GRACE_DAYS = 14;

/** THE REGISTRY: every live arm. Delete an entry together with its losing path. */
export const ARMS: readonly ArmSpec[] = [
  {
    name: "oq4-header",
    start: "2026-11-30",
    end: "2026-12-14",
    description:
      "OQ4 footnote header: old = FOOTNOTE_HEADER_STEP_1 (\"ignorable; …\"), new = FOOTNOTE_HEADER_STEP_2 (\"may be relevant; …\"). docs/CHECK-AFTER.md, OQ4 step 2.",
  },
  {
    // UNLIKE OQ4: "new" is the experiment, not a shipped default. A turn with
    // no arm for it (a store not opted in, or past the end) runs today's path
    // (`index.ts` reads `turn.arms.arms[LT3D_ARM]`, never `armOf`).
    name: "lt3d-demote",
    start: "2026-12-01",
    end: "2026-12-21",
    description:
      "LT3-D: old = shown as today (the would-be hold logged), new = a memory rated 0-1 in 2+ earlier sessions and never 2-3 held back from the quiet tier for up to 7 lived days. recall/demote.ts; docs/CHECK-AFTER.md, LT3-D.",
  },
  {
    // As LT3-D: "new" is the experiment, and a turn with no arm for it runs
    // today's path (`index.ts` reads `turn.arms.arms[LT3P_ARM]`, never `armOf`).
    name: "lt3p-prefs",
    // After OQ4's last day (12-14), so it never hides OQ4's header mid-read (Mike, 12-01 08:11).
    start: "2026-12-15",
    // 12-29 at first; Mike extended it 2026-12-22, so the narrowed pick (#1042) gets two weeks of its own.
    end: "2027-01-12",
    description:
      "LT3-P: old = an owner preference about him or us the turn cues shown as a title, as today (the pick logged), new = shown in full with its id, once per session, at most 3 a turn. recall/prefs.ts; docs/CHECK-AFTER.md, LT3-P.",
  },
];

/** Arms more than `ARM_GRACE_DAYS` past their end on `today`: overdue for deletion. */
export function overdueArms(today: string, registry: readonly ArmSpec[] = ARMS): ArmSpec[] {
  return registry.filter((a) => today > addDays(a.end, ARM_GRACE_DAYS));
}

/** The hash's own arm, ignoring dates and the registry: stable across builds. */
export function hashArm(change: string, sessionId: string): Arm {
  // The NUL keeps "ab"+"c" and "a"+"bc" apart.
  const first = createHash("sha256").update(`${change}\u0000${sessionId}`).digest()[0] ?? 0;
  return (first & 1) === 0 ? "old" : "new";
}

function spec(change: string, registry: readonly ArmSpec[]): ArmSpec | undefined {
  return registry.find((a) => a.name === change);
}

/** Whether an arm splits sessions on this calendar date. */
export function armActive(a: ArmSpec, today: string): boolean {
  return a.start <= today && today <= a.end;
}

/**
 * The arm a session takes for a change. "new" when the change is not in the
 * registry or not active today (expired, or not started).
 */
export function arm(change: string, sessionId: string, opts: { today: string; registry?: readonly ArmSpec[] }): Arm {
  const a = spec(change, opts.registry ?? ARMS);
  if (a === undefined || !armActive(a, opts.today)) return "new";
  return hashArm(change, sessionId);
}

/**
 * One turn's arms, as the recall build reads them: the session's arm for every
 * active change, and the "would have" tally an old arm fills (`armedChoice`).
 * Absent on a turn (not opted in, or no session to split): every change is "new".
 */
export interface TurnArms {
  readonly arms: Readonly<Record<string, Arm>>;
  /** change → how many times this turn the old arm kept the old result where the new would differ. */
  readonly would: Record<string, number>;
}

/** The session's arms for every change active today; null when there are none. */
export function armsFor(sessionId: string, today: string, registry: readonly ArmSpec[] = ARMS): TurnArms | null {
  const arms: Record<string, Arm> = {};
  for (const a of registry) if (armActive(a, today)) arms[a.name] = hashArm(a.name, sessionId);
  return Object.keys(arms).length === 0 ? null : { arms, would: {} };
}

/** A change's arm on this turn: "new" when the turn carries no arms or not this one. */
export function armOf(turn: TurnArms | undefined, change: string): Arm {
  return turn?.arms[change] ?? "new";
}

/**
 * THE "WOULD HAVE" PATTERN, for a change to how ONE footnote (or one line) is
 * drawn — the way noticing counts `would` beside `nudged`. Compute both
 * results; the new arm takes the changed one; the old arm keeps the current
 * one and, when the two differ, counts a "would" for the change. The decision
 * row then carries `armsWould: {change: n}` beside `arms`, so the old arm's
 * sessions say how often the change would have moved something.
 */
export function armedChoice<T>(
  turn: TurnArms | undefined,
  change: string,
  current: T,
  changed: T,
  same: (a: T, b: T) => boolean = Object.is,
): T {
  if (armOf(turn, change) === "new") return changed;
  if (turn !== undefined && !same(current, changed)) turn.would[change] = (turn.would[change] ?? 0) + 1;
  return current;
}
