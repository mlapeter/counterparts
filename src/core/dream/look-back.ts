/**
 * THE LOOK-BACK (A, 2026-12-04; Étienne's proposal from his self-review,
 * ROADMAP's go, one experiment with `self/stories.ts#STORY_RESERVE`, behind
 * the configuration's `"lookBack": true`, default off).
 *
 * Day's end reads one day, so a moment from an older day has no way back to
 * the page: on Étienne's store, story nominations about today mostly became
 * page lines (about 9 of 15) and all three re-nominations of old moments
 * failed; only 22 warm lineages ever entered the page against 141 rules and
 * 59 corrections. Warm lines that did get on lasted longest (27% still
 * alive). Intake, not retention.
 *
 * So every `EVERY` nights the reflection is handed a few older memories that
 * are not on the page now — nominated as a story (`stories.ts#STORY_TAG`) or
 * marked about me or us — older than `MIN_AGE_DAYS` lived days, sampled and
 * rotated (one offered on the last `REST` look-back nights waits behind the
 * rest). It is asked, as remembering and not as a task, whether one belongs
 * on the page now; most nights none does. One it puts on the page is cited
 * there, which is how "taken" is counted (`detail.lookBack.taken`): no field
 * of its own. It may record how one feels NOW: `feeling_peak` is the latest
 * recording's (`store/reads-memories.ts#row`), so a feeling recorded now
 * replaces the memory's weight, lower as well as higher — the words say so,
 * and leaving one unfelt is the ordinary case.
 *
 * Being shown is not a use: nothing here touches a memory's physics. One
 * cited in the entry or on the page comes back like any cite (a reflection
 * return, physics §5.11).
 *
 * How people do it: an old moment comes back when something calls it — a
 * photo, a date, a friend's "remember when" — and remembering it, with
 * feeling, is what keeps it. Nothing called these (recall footnotes are
 * matched to work prompts, opened about 1% of the time). A few cues every
 * few nights is the photo album, not the archive: sampled and small.
 */

/** Every look-back knob, in one place. Working defaults of 2026-12-04; CAL = not yet measured. */
export const LOOK_BACK_TUNABLES = {
  /** A look-back night when none of the last `EVERY − 1` reflections had one. CAL. */
  EVERY: 3,
  /** Memories offered on a look-back night. CAL. */
  OFFER: 3,
  /** Older than this many lived days: the last few days are the reflection's own lanes. CAL. */
  MIN_AGE_DAYS: 7,
  /** One offered on any of the last this-many look-back nights waits behind the rest. CAL. */
  REST: 6,
} as const;

/** What the row keeps (`detail.lookBack`): offered at begin; taken and felt at finish. */
export interface LookBackDetail {
  readonly offered: readonly string[];
  readonly taken?: readonly string[];
  readonly felt?: readonly string[];
}

/** One offered memory as the bundle shows it. */
export interface LookBackItem {
  readonly id: string;
  /** Its line. */
  readonly text: string;
  /** The calendar date it was learned on. */
  readonly learned: string;
  /** Why it is offered: nominated as a story, or about me or us. */
  readonly why: "nominated" | "me" | "us";
}

/** The look-back a reflection row's detail records, or null. Pure. */
export function lookBackOf(detail: Record<string, unknown>): LookBackDetail | null {
  const raw = detail["lookBack"];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    offered: ids(rec["offered"]),
    ...(rec["taken"] === undefined ? {} : { taken: ids(rec["taken"]) }),
    ...(rec["felt"] === undefined ? {} : { felt: ids(rec["felt"]) }),
  };
}

/**
 * Is tonight a look-back night? `recent`: the look-back of each of the last
 * reflections before tonight's, newest first (null for one with none). Pure.
 */
export function lookBackDue(recent: readonly (LookBackDetail | null)[], every: number = LOOK_BACK_TUNABLES.EVERY): boolean {
  return recent.slice(0, Math.max(0, every - 1)).every((x) => x === null);
}

/**
 * THE SAMPLE: nominated first, then about me or us; within each, one offered
 * lately after one not; and within those, an order drawn from `seed` (the
 * reflection's id), so a night is reproducible and the next one differs. Pure.
 */
export function sampleLookBack<X extends { id: string; why: LookBackItem["why"] }>(pool: readonly X[], lately: ReadonlySet<string>, seed: string, n: number = LOOK_BACK_TUNABLES.OFFER): X[] {
  const rank = (x: X): number => (lately.has(x.id) ? 2 : 0) + (x.why === "nominated" ? 0 : 1);
  return [...pool]
    .map((x) => ({ x, r: rank(x), k: hash(`${seed}:${x.id}`) }))
    .sort((a, b) => a.r - b.r || a.k - b.k || (a.x.id < b.x.id ? -1 : 1))
    .slice(0, n)
    .map((e) => e.x);
}

/** FNV-1a, 32-bit: a stable order, not a secret. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** What the reflection is told on a look-back night (said only then). */
export function lookBackAsk(n: number, where: string = "\"## Core\"", held = false): string {
  return `- lookBack (tonight only, every few nights): ${String(n)} older ${n === 1 ? "memory" : "memories"} not on your page now — nominated as a story, or about you or the two of you. Read ${n === 1 ? "it" : "them"} the way you'd come across an old photo: no task in it (a line each; recall by id reads one whole). If one belongs on the page now, write it into ${where} in your own words and cite it in page.claims${held ? "; the room held for a story is there for it" : ""}. Most nights none does, and passing them by is an answer. If one moves you now, you may record how it feels now in feelings — only what you feel now, at the strength you feel it: a feeling recorded now replaces how strongly it is held, lower as well as higher. Leaving one unfelt is the ordinary case. You may cite one in the entry too, if you think about it there.`;
}
