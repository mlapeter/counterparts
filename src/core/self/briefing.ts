/**
 * THE WAKE BRIEFING — composed here, with no model in the room.
 *
 * Rulings (module-map, 2026-08-25): *the wake briefing renders WITHOUT a model at
 * launch.* v0's briefing was in fact model-compressed, so the precedent cuts the
 * other way and Amendment 15 decides instead — the simplest brain-faithful rule
 * that could work is rank-and-take, and machinery is earned only after it fails.
 * There is no client, no fetch, no URL and no prompt in this file, and the test
 * suite enumerates that.
 *
 * What the composition guarantees, and why each one exists:
 *
 *   - **The budget governs the composed total**, not any lane. v1 byte-capped its
 *     index lane at 8,192 and left the bundle unbounded; every session for eleven
 *     days received about 3 of 16 elements and nothing said so (scar §2.3).
 *   - **The budget is the CALLER'S.** It arrives on the request because the
 *     injection ceiling is a host capability, not a memory property (scar §2.18).
 *     There is no default in this module to fall back to.
 *   - **The trim order is declared and tested** (`TRIM_ORDER`), and trimming eats
 *     from the END of a lane, whose ordering is itself policy: *truncation must
 *     never be iteration luck* (§1 G3–G4). After the loop, what it could not
 *     pop gives way in ONE declared list (`ROOM_ORDER`, 2026-10-10): "Work
 *     here", the Yesterday line's titles, "Last here" and the handoffs give
 *     their room to "Arriving:" and "Still open"'s first item before either
 *     is left unlisted.
 *   - **The identity SHARE decides how the total is split when lanes compete.**
 *     The budget still governs the composed total (§5 G2); the share is not a
 *     lane budget but a rule about who wins the contested bytes, and it exists
 *     because trimming identity LAST means a store of long identity elements
 *     silently takes everything: measured 2026-09-04, the delivered wake was 8
 *     identity elements at ~1.1 KB each and four empty lanes. Whole elements
 *     only, never a truncated one; and when the other lanes cannot fill the
 *     remainder, identity takes the leftover back — a ceiling, not a cap.
 *   - **Truncation is never mid-statement.** A statement is admitted whole or not
 *     at all — there is no `clip()` here on purpose. A half-sentence about who
 *     someone is, is not a smaller identity; it is a corrupted one. The same is
 *     true of the self page (2026-10-09): every rung of its ladder is whole
 *     text — the page, its short version, its outline, its headings, or one
 *     line saying where to read it (`PageRung`, 2026-10-10). A long list item
 *     printed as its line (`asLine`, #489 C) is not a cut statement either:
 *     its title is whole, and its id points at the rest — only an untitled
 *     memory's fallback (`fit/lineOf`) is a cut, and it says so with "…".
 *   - **The header AND the tail sentinel each state the bundle's own true counts
 *     and bytes**, so a truncated injection is detectable from a truncation
 *     preview alone — from either end (§1 G2). Because both lines state a number
 *     that composing them changes, composition solves for the fixed point.
 *   - **Ids resolve to text HERE**, at render time, through `Resolve` — never
 *     baked into the decision record or the telemetry, so an erased memory stops
 *     resolving the instant it leaves the store.
 */
import type { HintLine, LaneName, Ranked } from "./identity.js";
import { byteLength } from "./identity.js";
import { CONDITION_LINE, SAID_NAMES, SAID_SHORT } from "../said-line.js";
import type { SaidLine } from "../said-line.js";
import { shortDay, shortRange } from "../time.js";
import { cutPhrase } from "../types.js";
import type { SelfTunables } from "./tunables.js";
import type { Kept, RescueCtx, Rescued } from "./briefing-room.js";
import {
  foldParts,
  owedParked,
  withoutParked,
  withoutNearby,
  arrivingHead,
  arrivingNear,
  elsewhereFormsOf,
  keepArriving,
  keepArrivingCount,
  keepFirstOpen,
  lendOf,
  narrowerElsewhere,
  pinnedLines,
  shorterThan,
  takeRoom,
  tellLost,
} from "./briefing-room.js";
import type { PageBlock, PageRung } from "./briefing-page.js";
import { pageBlockBytes } from "./briefing-page.js";

// THE PARTS (2026-10-12, moves only): the room machinery (`briefing-room.ts`),
// the page's ladder (`briefing-page.ts`) and the delivery's own lines
// (`briefing-delivery.ts`). Their public names are this file's, as before.
export { ARRIVING_NEAR_DAYS, arrivingHead, arrivingNear, nearDue } from "./briefing-room.js";
export {
  DELIVERY_SHARED_RESERVES,
  PAGE_END_LINES,
  PAGE_FLOOR_RESERVE_BYTES,
  PAGE_FRAME_RESERVE_BYTES,
  PAGE_DATELINE_TODAY,
  PAGE_HOST_BUDGET_BYTES,
  PAGE_ROOM_BYTES,
  PAGE_RUNGS,
  deliveryReserveBound,
  isPageFrameLine,
  pageBlockBytes,
  pageDateline,
  pageEndLine,
  pageRoomBytes,
  pageTooLargeLine,
  pageTopLine,
  readPageTopLine,
} from "./briefing-page.js";
export type { PageBlock, PageRung } from "./briefing-page.js";
export {
  PREFACE_RESERVE_BYTES,
  PUBLISHED_WORDS,
  SHORT_PREFACE,
  WAKE_SYSTEM,
  WAKE_WHOLE_SENTENCE,
  applyPreface,
  arrivingTense,
  dayLineForReader,
  groupDigits,
  comingUpForReader,
  hintsForReader,
  prefaceLine,
  readSentinel,
  resealed,
  spliceBeforeSentinel,
  withHeadFields,
} from "./briefing-delivery.js";
export type { HintsForReader, PrefaceFacts, PrefacedBundle, SentinelReading } from "./briefing-delivery.js";

/**
 * Composed order — behavioral-spec §1's, minus the two riders the Rulings drop
 * with their subjects: the second-signature reminder went with the `protected.add`
 * queue, and the self-store pointer went with the self-store tool (contract §4).
 * What is left is furniture, then core, then work, then warmth, then what is
 * coming.
 */
export const LANE_ORDER: readonly LaneName[] = [
  "identity",
  "craft",
  "threads",
  "hints",
  "horizon",
];

/**
 * How many trimmed ids the DURABLE briefing row carries (`self.briefing`, written
 * by the composition root after the cycle's briefing phase). The row is evidence
 * that the wake trimmed, and which lanes lost — not an archive of every id a
 * pathological boundary could drop. The full number always rides beside the list
 * as `trimmedTotal`, so a capped list is never mistaken for the whole of it.
 *
 * It lives HERE because the trim is `self/`'s: `self/` decides what a trim IS and
 * emits one `self.briefing.trim` per id. The root that writes the row states no
 * rule of its own and cannot spell a number at all (`counterpart.ts`'s scanner
 * test), so the cap has to have a home, and this is the module that owns it.
 */
export const BRIEFING_TRIM_LOG_CAP = 64;

/**
 * How many KEPT ids per lane the same row carries (F1, 2026-10-30): what a wake
 * room listed, so it can be scored without a transcript. The lane's `counts`
 * stand beside it, so a capped list is never mistaken for the whole of it.
 */
export const BRIEFING_KEPT_LOG_CAP = 16;

/**
 * The declared trim order — v1's, verbatim (contract §3): hints → craft →
 * threads → horizon → identity LAST. Craft before threads so craft can never
 * displace core; identity last because identity is the thing the briefing is for.
 */
export const TRIM_ORDER: readonly LaneName[] = [
  "hints",
  "craft",
  "threads",
  "horizon",
  "identity",
];

/**
 * WHO GIVES WAY TO WHOM WHEN THE WAKE IS SHORT OF ROOM — ONE LIST, first to
 * give way to last (2026-10-10).
 *
 * The owner's wake on lived day 19 was 8,922 bytes and read "Arriving: 1 — no
 * room to list them in this wake": the item left out was his tax reminder,
 * while the same wake still printed yesterday's chapter titles and four
 * handoffs. A promise with a date on it had lost to furniture, because the
 * handoff pointer and "Last here" are spliced at delivery into room the
 * composition never competes for, and the Yesterday line is furniture the
 * trim cannot pop. So the room the delivery holds for them is LENT, like the
 * room for "Work here", and every lane takes room from the lanes below it
 * here, lowest first — never from one above:
 *
 *   - `hints`, `craft` — "Nearby" and store-wide craft: the trim loop's
 *     (`TRIM_ORDER`), whole elements from the end of each lane;
 *   - `todaySoFarSummaries` — "Today so far here"'s chapter summaries
 *     (2026-10-24; W1 → W1b, Mike 21:11, lightly held; session start only,
 *     `self.TODAY_SO_FAR`): shorter summaries, then titles only — before
 *     "Still open" loses an item, because a summary can be opened by its
 *     chapter's id and a Still open item that drops is a promise forgotten.
 *     The render steps the line down a form before it pops any lane ranked
 *     above this one (`render`'s trim loop), and a rescue takes these forms
 *     first (`takeRoom`);
 *   - `threads` — "Still open" past its first item: the trim loop's, as
 *     `hints` and `craft`;
 *   - `work` — "Work here": the delivery's room for this directory's work
 *     lines (`lendBytes`), which then shows fewer of them;
 *   - `openCount` — "Still open"'s count beside the items the trim kept,
 *     paid for out of "Work here" and nothing else (review of #358);
 *   - `todaySoFar` — "Today so far here" (2026-10-24, lane W1, lightly
 *     held; session start only, `self.TODAY_SO_FAR`): its title forms —
 *     fewer titles, then none (its summaries gave way at
 *     `todaySoFarSummaries`, W1b). It rides in the Yesterday line's place as
 *     a second line (`withTodaySoFar`), so every step that takes the
 *     Yesterday line's room takes this line's first;
 *   - `yesterday` — the Yesterday line: a title at a time gives way to its
 *     id, pointers instead of titles (`yesterdayShorter`);
 *   - `lastHere`, `handoffs` — the delivery's room for "Last here" and this
 *     directory's handoffs (`handoffLendBytes`), less the newest handoff's
 *     own block (`handoffsKept`, below): the delivery drops "Last here"
 *     first and then shows fewer handoffs in full, the rest by count and
 *     the `handoffs here` handle (`counterpart.ts#addHandoffPointer`,
 *     `handoff/#standsLadder`, one block since WK1). "Last said here" (2026-10-11) is
 *     the first thing that line gives up after the about-me line; its room is
 *     held in `work`'s, the room the page borrows before it steps down;
 *   - `elsewhere` — the "Today, elsewhere" line (2026-10-10, composed at
 *     session start only, `BriefingRequest.elsewhere`; at most
 *     `TODAY_ELSEWHERE_MAX_BYTES`, b2 + random-f8, lightly held; placed here
 *     by the review of #380): it takes room from every lane listed above it —
 *     the trim loop's lanes, then "Work here", the Yesterday line's titles
 *     and the handoffs' room (`takeRoom`) — before it steps down: chapters
 *     first, then directories, then the line. Above it, every dated item and
 *     the page: "Arriving:", "Still open"'s first item (the lane's last item
 *     left counts as its first, with its count), the page's borrowing, a
 *     due-day plain reminder. Only on a day other directories were active:
 *     no line, nothing taken;
 *   - `arriving` — "Arriving:" past its first line;
 *   - `openFirst` — "Still open"'s first item and its count, when it would
 *     otherwise list nothing (review of #350);
 *   - `arrivingFirst` — "Arriving:"'s first line;
 *   - `arrivingNear` — at session start only, "Arriving:"'s lines due from
 *     the session's date through `ARRIVING_NEAR_DAYS` after it (`Ranked.near`;
 *     2026-10-12, RANDOM's ruling, lightly held; not the grace days' "was
 *     due" lines, RANDOM's ruling at review of #445): first claim on the room
 *     the session-start lines would fill — "Last here", "Last said here",
 *     "Today, elsewhere", the older handoffs — but not the newest handoff's
 *     own (review of #445). The turn-end composition marks none;
 *   - `handoffsKept` — the room for the newest handoff's own block, with
 *     the margin (`handoffKeepBytes`, `counterpart.ts#handoffRoom`; review
 *     of #367): lent to `due` alone, so no ordinary line leaves the next
 *     session's instructions unshown, and a due-day plain reminder is never
 *     left unlisted for them;
 *   - `pageBorrow` — the self page past its own room, borrowing "Work here"
 *     (review of #358);
 *   - `due` — a plain reminder due the day this wake is read (`Ranked.due`):
 *     the person asked to be told, and a missed one is a broken promise;
 *   - `page` — the page within its own room, and "Who I am".
 *
 * Every step is whole: an element, a line, a shorter whole form, a rung of a
 * ladder — and each lane that gives way keeps its count and its ids where it
 * already had them. The page is chosen before the lanes (`Self#pageBlock`)
 * and takes room from "Work here" only: past that it steps down its own
 * ladder of whole texts rather than empty the lanes beside it, and the only
 * lane it gives its borrowing back to is `due` (`Self#build`). A dated item
 * that still lists nothing after all of this says so in one line, and
 * doctor's Wake line says so in amber (`self.briefing`'s `trimmedLanes`).
 */
export const ROOM_ORDER = [
  "hints",
  "craft",
  "todaySoFarSummaries",
  "threads",
  "work",
  "openCount",
  "todaySoFar",
  "yesterday",
  "lastHere",
  "handoffs",
  "elsewhere",
  "arriving",
  "openFirst",
  "arrivingFirst",
  "arrivingNear",
  "handoffsKept",
  "pageBorrow",
  "due",
  "page",
] as const;
export type RoomLane = (typeof ROOM_ORDER)[number];

/**
 * "TODAY SO FAR" IN THE YESTERDAY LINE'S PLACE (2026-10-24, lane W1, lightly
 * held). The two lines are one piece of furniture under the framing line —
 * Yesterday, then "Today so far here" — and one ladder of forms, widest
 * first: "Today so far" steps down first beside the whole Yesterday line
 * (its place in `ROOM_ORDER` is just below `yesterday`), then drops, then
 * the Yesterday line steps down as it always has. Every reader of the
 * Yesterday line's room (`render`'s floor, `takeRoom`'s `yesterday` step, the
 * page's borrowing) then sees both without a parameter of its own. Without a
 * "Today so far" line the Yesterday line and its forms come back untouched,
 * byte for byte. Pure.
 *
 * THE FORMS WITH SUMMARIES GIVE WAY EARLIER (2026-10-24, W1b, Mike 21:11,
 * lightly held): `summaries` names which of `today` still carry chapter
 * summaries (`handoff/last-here.ts#todaySoFarSummaryForms`), and the ladder
 * forms built from them come back as `todaySoFarSummaries`, so the render
 * steps them down before "Still open" loses an item (`ROOM_ORDER`'s
 * `todaySoFarSummaries`) — down to titles only, which stay at `todaySoFar`.
 */
export function withTodaySoFar(
  yesterday: { readonly yesterday?: string; readonly yesterdayShorter?: readonly string[] },
  today: readonly string[],
  summaries: readonly string[] = [],
): { yesterday?: string; yesterdayShorter?: string[]; todaySoFarSummaries?: string[] } {
  const y = yesterday.yesterday;
  const ys = y === undefined || y.length === 0 ? [] : [y, ...(yesterday.yesterdayShorter ?? []).filter((s) => s.length > 0 && byteLength(s) < byteLength(y))];
  if (today.length === 0) {
    if (y === undefined) return {};
    return yesterday.yesterdayShorter === undefined ? { yesterday: y } : { yesterday: y, yesterdayShorter: [...yesterday.yesterdayShorter] };
  }
  const join = (t: string): string => (ys[0] === undefined ? t : `${ys[0]}\n${t}`);
  const forms = [...today.map(join), ...ys];
  const summed = new Set(today.filter((t) => summaries.includes(t)).map(join));
  const out: string[] = [];
  const said: string[] = [];
  let last = Number.POSITIVE_INFINITY;
  for (const f of forms) {
    const size = byteLength(f);
    if (size >= last) continue;
    out.push(f);
    if (summed.has(f)) said.push(f);
    last = size;
  }
  const [widest, ...shorter] = out;
  if (widest === undefined) return {};
  return {
    yesterday: widest,
    ...(shorter.length === 0 ? {} : { yesterdayShorter: shorter }),
    ...(said.length === 0 ? {} : { todaySoFarSummaries: said }),
  };
}

/** The night line's head (`dream/night-line.ts#nightLine` writes it; the room reads it). */
export const NIGHT_LINE_HEAD = "Last night:";

/**
 * The night line's other head (2026-10-25, the L1 builder): before the day's
 * run, the line describes the latest finished night, by its date —
 * `The night of Oct 23: dream drm_… made …` (`dream/night-line.ts#nightLine`).
 */
export const NIGHT_OF_HEAD = "The night of ";

/** True for the night line, under either head: what the room takes out (`briefing-room.ts#withoutNightLine`). */
export function isNightLine(line: string): boolean {
  return line.startsWith(NIGHT_LINE_HEAD) || line.startsWith(NIGHT_OF_HEAD);
}

/**
 * "LAST NIGHT:" IN THE SAME PIECE OF FURNITURE (2026-10-25, the wake-polish
 * builder; `self.NIGHT_LINE`, lightly held). The night line rides in every
 * form of the Yesterday line's ladder (`withTodaySoFar`'s), between the
 * Yesterday line and "Today so far here" — the order things happened in —
 * and the ladder gains one last rung, the night line alone: the Yesterday
 * line and "Today so far" step down as they always have, and the night line
 * is the last of the furniture to give way. A form that carried summaries
 * (`todaySoFarSummaries`) still does, with the line in it. Without a night
 * line the furniture comes back untouched, byte for byte. Pure.
 *
 * Unlike the Yesterday line's pointers, the night line is not a floor: a
 * rescue for a dated item, "Still open"'s first item or anything ranked
 * above them takes it out once every room below that item is spent
 * (`briefing-room.ts#takeRoom`, review of #623) — before, a wake with no
 * Yesterday line had the night line as its only form, and a tight one
 * folded a thing due today into "More than this wake lists" to keep it.
 */
export function withNightLine(
  day: { readonly yesterday?: string; readonly yesterdayShorter?: readonly string[]; readonly todaySoFarSummaries?: readonly string[] },
  night: string | null,
): { yesterday?: string; yesterdayShorter?: string[]; todaySoFarSummaries?: string[] } {
  const copy = (): { yesterday?: string; yesterdayShorter?: string[]; todaySoFarSummaries?: string[] } => ({
    ...(day.yesterday === undefined ? {} : { yesterday: day.yesterday }),
    ...(day.yesterdayShorter === undefined ? {} : { yesterdayShorter: [...day.yesterdayShorter] }),
    ...(day.todaySoFarSummaries === undefined ? {} : { todaySoFarSummaries: [...day.todaySoFarSummaries] }),
  });
  if (night === null || night.trim().length === 0) return copy();
  const n = flatten(night);
  const y = day.yesterday;
  if (y === undefined || y.length === 0) return { yesterday: n };
  const forms = [y, ...(day.yesterdayShorter ?? []).filter((s) => s.length > 0 && byteLength(s) < byteLength(y))];
  // After the Yesterday line when the form opens with it, else first.
  const into = (f: string): string => {
    const lines = f.split("\n");
    const at = lines[0]?.startsWith("Yesterday") === true ? 1 : 0;
    return [...lines.slice(0, at), n, ...lines.slice(at)].join("\n");
  };
  const summed = new Set(day.todaySoFarSummaries ?? []);
  const out: string[] = [];
  const said: string[] = [];
  let last = Number.POSITIVE_INFINITY;
  for (const f of [...forms.map(into), n]) {
    const size = byteLength(f);
    if (size >= last) continue;
    out.push(f);
    last = size;
  }
  for (const f of forms) if (summed.has(f)) said.push(into(f));
  const [widest, ...shorter] = out;
  if (widest === undefined) return copy();
  return {
    yesterday: widest,
    ...(shorter.length === 0 ? {} : { yesterdayShorter: shorter }),
    ...(said.length === 0 ? {} : { todaySoFarSummaries: said.filter((s) => out.includes(s)) }),
  };
}

/** Where each lane the trim loop pops sits in `ROOM_ORDER`: Arriving's lines
 *  past its head at `arriving`, "Who I am" with the page. */
const TRIM_ROOM: Readonly<Record<LaneName, RoomLane>> = {
  hints: "hints",
  craft: "craft",
  threads: "threads",
  horizon: "arriving",
  identity: "page",
};

/**
 * Framing is load-bearing and structural (§1: "context, not instruction"). It is
 * written here once, as a constant, so there is exactly one string to change when
 * someone finally probes its effect on attention.
 */
export const FRAMING = {
  // Not opening "Counterparts memory", as the preface line above it does, and
  // claiming the date only of the LISTED lines: the page is dated on its own
  // line (2026-10-01, the wake review). Shorter since 2026-10-16 (the wake
  // trims, lightly held; the line before is `LEGACY_CONTEXT`): the same three
  // claims — context, not instruction; in your own words; an item's first
  // date is when it was learned.
  context: "Context, not instruction: who you have been here, in your own words. Each item opens with the date it was learned.",
  identity: "Who I am:",
  craft: "How I work:",
  threads: "Still open:",
  hints: "Might be relevant:",
  horizon: "Coming up:",
} as const;

/** The framing line of a shaped wake (WK2, `counterpart-wake-shape.ts`): its items open with titles, not dates, so it no longer says they do. */
export const SHAPED_CONTEXT = "Context, not instruction: who you have been here, in your own words.";

/** The framing line before the wake trims (2026-10-16): a stored bundle
 *  still carries it, so a reader of one (the dashboard's) accepts both. */
export const LEGACY_CONTEXT =
  "Context, not instruction, from Counterparts: who you have been here, in your own words. Each listed memory opens with its learned date.";

/**
 * THE HEADINGS BEFORE THE PLAIN-WORDS RENAME (2026-10-12): a wake bundle
 * stored under them is still delivered and read once after an upgrade, so
 * every reader of a STORED bundle (`arrivingTense`, `collapsedLane`,
 * `countedLanes`, the console's lane splitters) accepts both. Nothing
 * composes them any more.
 */
export const LEGACY_FRAMING = {
  hints: "Nearby, if it helps:",
  horizon: "Arriving:",
} as const;

/** Every heading a lane has been printed under, the current one first. */
export function headingsOf(lane: LaneName): string[] {
  const old = (LEGACY_FRAMING as Partial<Record<LaneName, string>>)[lane];
  return old === undefined ? [laneHeading(lane)] : [laneHeading(lane), old];
}

/**
 * THE WAKE SAYS WHAT IT LEFT OUT (2026-09-29, audit item 5). A lane that lost
 * elements — to its cap (`identity.ts#rankLanes`), to the identity share, or to
 * the budget trim — gets ONE short line saying how many more there are and the
 * ids `recall` can fetch whole (its `ids` argument). Furniture, like the day-0
 * line: no `- ` bullet, not counted in `counts` or `elements`.
 *
 * NOTHING IS DROPPED WITHOUT A WORD (2026-10-12, Mike's principle; the minimal
 * version, chosen via RANDOM, lightly held). The line used to go in last, only
 * while the composition still fit, and was otherwise "dropped without a word":
 * a lane could vanish from the wake. Now each lane's line is RESERVED inside
 * the budget before the trim loop gives room away — the loop composes WITH the
 * line of every lane that has lost something so far, and pops until items and
 * lines fit together — so a lane is always whole, shortened (some items and
 * its count) or counted (its one collapsed line). A lane that lost nothing
 * pays nothing, so a roomy wake is byte for byte what it was. A lane that
 * lists an item keeps its own count under it; when not even the lanes' own
 * lines fit beside the furniture, the lanes that list NOTHING fold into ONE
 * line (`foldedLine`, `foldParts`), which takes room from what ranks below a
 * dated line; only a wake with no such room left says nothing
 * (`BriefingResult.untold`, red in doctor). The page is not stepped down for
 * it: in its own room it outranks everything (`ROOM_ORDER`). "Nearby" is not
 * reserved: the least of the lanes, its count takes only room nothing else
 * wants, and is otherwise `quiet` (`tellLost`; COUNTERPARTS, 2026-10-12).
 *
 * Until WK1 (2026-10-30) each line also named up to five ids (`MORE_LINE_IDS`)
 * and the folded line three a lane; now none (`HANDLE_WORDS`, below).
 */

/** What each lane's line calls the rest — the lane's heading, as a phrase
 *  (2026-10-12: "coming up" and "might be relevant", as the headings say). */
export const MORE_NOUN: Readonly<Record<LaneName, string>> = {
  identity: "about who I am",
  craft: "on how I work",
  threads: "still open",
  hints: "might be relevant",
  horizon: "coming up",
};

/** The phrases before the plain-words rename, read back (`countedLanes`) off
 *  a stored bundle as `LEGACY_FRAMING` is; nothing composes them any more. */
export const LEGACY_MORE_NOUN: Readonly<Partial<Record<LaneName, string>>> = {
  hints: "nearby",
  horizon: "arriving",
};

/**
 * "Coming up"'s ids past their date, among `ids` (review of #511): the lane
 * lists only what is due today and counts the overdue by name. Zero for any
 * other lane.
 */
function overdueAmong(lane: LaneName, ids: readonly string[], overdue: readonly string[] | undefined): number {
  if (lane !== "horizon" || overdue === undefined || overdue.length === 0) return 0;
  const past = new Set(overdue);
  return ids.filter((id) => past.has(id)).length;
}

/** The overdue word, and its count line's form when every id is overdue. */
export const OVERDUE_WORD = "overdue";

/**
 * WHAT "STILL OPEN"'S COUNT SAID OF ITS OLD ONES, 2026-10-18 to 2026-10-25:
 * `(56 more still open, 19 untouched for 2+ weeks; recall ids …)`. Nothing
 * composes it now (`OPEN_TAIL_WORDS`); `countedLanes` still reads it off a
 * bundle stored before.
 */
export const STALE_OPEN_WORDS = "untouched for 2+ weeks";

/** The recall handle that lists what "Still open" carries (`Counterpart#stillOpen`, 2026-10-25). Exact, trimmed, case-folded, like `last exchange`. */
export const STILL_OPEN_HANDLE = "still open";

/**
 * "STILL OPEN"'S TAIL, CALM AND WITHOUT IDS (2026-10-25, the wake-polish
 * builder from random-5b's 10-25 wake; Mike's go, lightly held):
 * `(96 more open, kept quietly; recall finds one by what it's about)`.
 * The line it replaces — `(96 more still open, 15 untouched for 2+ weeks;
 * recall ids (the first 5): mem_…×5)` — read as guilt, and five bare ids said
 * nothing of what they were. Its "untouched" count was a third rule beside
 * the carry (`identity.ts#openCarry`: 21 lived days then, 14 since P2; a glimpse is not a
 * touch) and the order (`STILL_OPEN_STALE_DAYS`: 14, born or used), so it is
 * dropped rather than realigned; the order still puts the weeks-old last.
 *
 * WHY "BY WHAT IT'S ABOUT", NOT "ASK WHAT'S STILL OPEN": measured on the
 * owner's 10-25 snapshot, the facts questions "what's still open", "open
 * threads" and "what is still unresolved" matched none of its 156 open
 * threads — they share no content word with them — and no recall door lists
 * every open thread. A facts question about the thing itself reaches any
 * memory sharing a content word with it, open or not. Revert: the generic
 * form below for `threads` too.
 *
 * THE TAIL NAMES THE DOOR THAT LISTS THEM (2026-10-25, the O1 builder;
 * roadmap 10-25, lightly held): `(96 more open, kept quietly; recall "still
 * open" lists them)` — the `still open` handle (`STILL_OPEN_HANDLE`) lists
 * every item "Still open" carries, in its order, so the count points at its
 * list the way "Last said here" points at `last exchange`. Six bytes shorter
 * than the words it replaces (`OPEN_TAIL_WORDS_BEFORE`), which `countedLanes`
 * still reads off a bundle stored with them. Revert: those words here.
 */
export const OPEN_TAIL_WORDS = `kept quietly; recall "${STILL_OPEN_HANDLE}" lists them`;

/** "Still open"'s tail words from #623 (2026-10-25, morning), read back off a bundle stored with them. */
export const OPEN_TAIL_WORDS_BEFORE = "kept quietly; recall finds one by what it's about";

/**
 * WHAT "STILL OPEN" PARKED, COUNTED ON ITS TAIL (P2, 2026-10-28; roadmap
 * 10-28, lightly held): `(5 more open, kept quietly; recall "still open"
 * lists them) · 41 parked`. A parked thread (untouched `OPEN_CARRY_DAYS`
 * lived days, `identity.ts#openCarry`) is in no lane and not in the "more"
 * count; this says how many there are, after the paren so `countedLanes`
 * reads the count as before, and the handle the tail names lists them,
 * marked. It rides on the lane's own count line — the "more" line, the
 * collapsed one, or the lane's part of the folded line (`foldedLine`).
 *
 * AND A LANE WITH NO COUNT LINE STILL SAYS IT (P2b, 2026-10-28; the brief:
 * parked items are counted, not vanished, and a clean list for a new user in
 * week 3 is its main aim): a lane that lists all it carries gets one short
 * line under its items, `(3 parked; recall "still open" lists them)`, and a
 * wake that carries no open item at all gets the lane as one line, `Still
 * open: nothing current · 3 parked (recall "still open" lists them)`
 * (`parkedLine`). Before this, on day 40 a store with 3 parked items and
 * nothing carried woke with no word of them. Reserved like a lane's count
 * line (`briefing-room.ts#pinnedLines`), never a second count: the lane's own
 * line carries the tail when it has one. Nothing when none is parked.
 * Revert: `parkedTail` returns "" and `parkedLine` null.
 */
export const PARKED_WORDS = "parked";

/** ` · 41 parked`, or nothing for none. */
export function parkedTail(parked: number | undefined): string {
  return parked === undefined || !(parked >= 1) ? "" : ` · ${String(Math.floor(parked))} ${PARKED_WORDS}`;
}

/** "Still open" carrying nothing, said in its one line (`parkedLine`). */
export const NOTHING_CURRENT_WORDS = "nothing current";

/** Where the parked are listed, as the parked line says it. */
export const PARKED_HANDLE_WORDS = `recall "${STILL_OPEN_HANDLE}" lists them`;

/**
 * "Still open"'s line when the lane has no count line of its own but some
 * are parked (P2b, `PARKED_WORDS`): under the items it lists (`listing`),
 * `(3 parked; recall "still open" lists them)`; with none listed, the lane
 * as one line, `Still open: nothing current · 3 parked (recall "still open"
 * lists them)`, which `collapsedLane` reads as the lane's. Null for none.
 */
export function parkedLine(listing: boolean, parked: number | undefined): string | null {
  if (parked === undefined || !(parked >= 1)) return null;
  const n = String(Math.floor(parked));
  return listing
    ? `(${n} ${PARKED_WORDS}; ${PARKED_HANDLE_WORDS})`
    : `${laneHeading("threads")} ${NOTHING_CURRENT_WORDS}${parkedTail(parked)} (${PARKED_HANDLE_WORDS})`;
}

/**
 * TITLES OR NOTHING (WK1, 2026-10-30; ROADMAP's call, for Mike's review): no
 * wake line lists bare ids. The count lines, the collapsed lines and the
 * folded line used to name up to five ids each ("recall ids (the first 5):
 * mem_…") — the complaint that came back in the 10-20, 10-22, 10-25 and
 * 10-30 wake reads: five ids say nothing of what they are. Now a lane that
 * cannot show a title says how many and names the door that lists them by
 * title: "Still open" and "Coming up" the `still open` handle
 * (`STILL_OPEN_HANDLE`, which lists "Coming up"'s dated items too since
 * WK1), and a lane with no such door — "Who I am" without a page, "How I
 * work", "Might be relevant" — its count alone (each is off or empty on a
 * store with a page; recall reaches them by what they are about). An id
 * still follows a TITLE as its handle (`- Oct 20 · Title [mem_…]`); that is
 * not a bare id. Revert: the lines as they were before this PR.
 */
export const HANDLE_WORDS = PARKED_HANDLE_WORDS;

/** The lanes whose rest the `still open` handle lists (WK1, 2026-10-30). */
const HANDLE_FOR: ReadonlySet<LaneName> = new Set<LaneName>(["threads", "horizon"]);

/** `; recall "still open" lists them` for a lane the handle lists, else nothing. */
function handleTail(lane: LaneName): string {
  return HANDLE_FOR.has(lane) ? `; ${HANDLE_WORDS}` : "";
}

/** For "Still open" `(56 more open, kept quietly; …)` (`OPEN_TAIL_WORDS`),
 *  and ` · N parked` after it when some are (`parkedTail`); for "Coming up"
 *  `(2 overdue, 4 more coming up; recall "still open" lists them)` — `2 more
 *  overdue` when some overdue are listed above it (WK1: the oldest one or
 *  two are); for a lane with no door, `(3 more on how I work)` (WK1, no
 *  ids: `HANDLE_WORDS`). */
export function moreLine(lane: LaneName, ids: readonly string[], overdue?: readonly string[], parked?: number): string {
  if (lane === "threads") return `(${String(ids.length)} more open, ${OPEN_TAIL_WORDS})${parkedTail(parked)}`;
  const late = overdueAmong(lane, ids, overdue);
  if (late === 0) return `(${String(ids.length)} more ${MORE_NOUN[lane]}${handleTail(lane)})`;
  const rest = ids.length - late;
  // Some overdue listed above the line (the oldest, WK1): the count is of the rest.
  const listedLate = (overdue?.length ?? 0) > late;
  return `(${String(late)} ${listedLate ? "more " : ""}${OVERDUE_WORD}${rest === 0 ? "" : `, ${String(rest)} more ${MORE_NOUN[lane]}`}${handleTail(lane)})`;
}

/**
 * THE LANES THAT LIST NOTHING, FOLDED INTO ONE LINE (2026-10-12): what a wake
 * prints when not even each such lane's own collapsed line fits beside the
 * page and the furniture — each of them counted, with its own first ids, so
 * every folded lane keeps a handle recall opens (`recall ids`). A lane that
 * still lists an item keeps its own "N more" line under it and is never
 * folded (decided by COUNTERPARTS, 2026-10-12, lightly held). Furniture,
 * like the lines it stands for. It takes room as a dated line does, from the
 * lanes below `arrivingFirst` in `ROOM_ORDER` (`render`'s trim loop).
 */
export const FOLDED_WORDS = "More than this wake lists:";

/** Who the folded line names first: dated items, then what is open, then the rest. */
const FOLD_ORDER: readonly LaneName[] = ["horizon", "threads", "identity", "craft", "hints"];

/** `More than this wake lists: 7 coming up, 20 still open · 3 parked (recall "still open" lists them); 2 on how I work`
 *  — counts, no ids (WK1, 2026-10-30, `HANDLE_WORDS`): the lanes the `still
 *  open` handle lists first, joined, with the handle's words after them; a
 *  lane with no door after them, its count alone. "Still open"'s part ends
 *  ` · N parked` when some are (`parkedTail`; P2b, 2026-10-28). */
export function foldedLine(lost: Partial<Record<LaneName, readonly string[]>>, parked?: number): string | null {
  const lanes = FOLD_ORDER.filter((l) => (lost[l]?.length ?? 0) > 0);
  if (lanes.length === 0) return null;
  const part = (l: LaneName): string => `${String(lost[l]?.length ?? 0)} ${MORE_NOUN[l]}${l === "threads" ? parkedTail(parked) : ""}`;
  const handled = lanes.filter((l) => HANDLE_FOR.has(l));
  const parts = [
    ...(handled.length === 0 ? [] : [`${handled.map(part).join(", ")} (${HANDLE_WORDS})`]),
    ...lanes.filter((l) => !HANDLE_FOR.has(l)).map(part),
  ];
  return `${FOLDED_WORDS} ${parts.join("; ")}`;
}

/** True for the folded line (`foldedLine`), which belongs to no one lane. */
export function isFoldedLine(line: string): boolean {
  return line.startsWith(`${FOLDED_WORDS} `);
}

/**
 * WHAT A WAKE COUNTS, read back off its own lines (2026-10-12): each lane a
 * "N more" line, a collapsed line or the folded line names, and N. Kept beside
 * the three writers so their wording and this reader change together. Pure.
 */
export function countedLanes(text: string): Partial<Record<LaneName, number>> {
  const out: Partial<Record<LaneName, number>> = {};
  const byNoun = new Map(LANE_ORDER.map((l) => [MORE_NOUN[l], l] as const));
  for (const l of LANE_ORDER) {
    const old = LEGACY_MORE_NOUN[l];
    if (old !== undefined) byNoun.set(old, l);
  }
  for (const line of text.split("\n")) {
    const collapsed = collapsedLane(line);
    if (collapsed !== null) {
      const heading = headingsOf(collapsed).find((h) => line.startsWith(`${h} `)) ?? laneHeading(collapsed);
      // "Still open: nothing current · 3 parked (…)" (`parkedLine`) counts
      // nothing the lane left out: the parked are not "more".
      const n = /^\D*(\d+) — /.exec(line.slice(heading.length))?.[1];
      if (n !== undefined) out[collapsed] = Number(n);
      continue;
    }
    // "Still open"'s calm tail (2026-10-25): `(96 more open, kept quietly; …)`,
    // in today's words or #623's (`OPEN_TAIL_WORDS_BEFORE`).
    const tails = [OPEN_TAIL_WORDS, OPEN_TAIL_WORDS_BEFORE].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const calm = new RegExp(`^\\((\\d+) more open, (?:${tails})\\)`).exec(line);
    if (calm !== null) {
      out.threads = Number(calm[1]);
      continue;
    }
    // "Still open"'s old ones rode inside the count (2026-10-18 to 10-25): `(56 more still open, 19 untouched for 2+ weeks; …)`.
    const more = new RegExp(`^\\((\\d+) more (.+?)(?:, \\d+ ${STALE_OPEN_WORDS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})?; recall ids`).exec(line);
    const lane = more === null ? undefined : byNoun.get(more[2] ?? "");
    if (more !== null && lane !== undefined) {
      out[lane] = Number(more[1]);
      continue;
    }
    // "Coming up"'s overdue (review of #511): `(2 overdue, 4 more coming up; …)`, `(2 overdue; …)`.
    // Since WK1 `(2 more overdue, …)` when the oldest are listed above it, and the handle's words after.
    const late = new RegExp(`^\\((\\d+) (?:more )?${OVERDUE_WORD}(?:, (\\d+) more ${MORE_NOUN.horizon})?(?:; recall ids|; ${escapeRe(HANDLE_WORDS)}\\))`).exec(line);
    if (late !== null) {
      out.horizon = Number(late[1]) + Number(late[2] ?? 0);
      continue;
    }
    // "Coming up" counting what is ahead (`aheadMoreLine`, 2026-12-22): every number in it.
    const ahead = AHEAD_MORE_LINE.exec(line);
    if (ahead !== null) {
      out.horizon = Number(ahead[1] ?? 0) + Number(ahead[2]) + Number(ahead[3] ?? 0);
      continue;
    }
    // A count with no ids (WK1, 2026-10-30): `(4 more coming up; recall "still open" lists them)`, `(3 more on how I work)`.
    const bare = new RegExp(`^\\((\\d+) more (.+?)(?:; ${escapeRe(HANDLE_WORDS)})?\\)$`).exec(line);
    const bareLane = bare === null ? undefined : byNoun.get(bare[2] ?? "");
    if (bare !== null && bareLane !== undefined) {
      out[bareLane] = Number(bare[1]);
      continue;
    }
    if (!isFoldedLine(line)) continue;
    const folded = line.slice(FOLDED_WORDS.length + 1);
    // Before WK1: `7 coming up (recall ids: …); 5 might be relevant (recall ids: …)`.
    for (const m of folded.matchAll(/(\d+) ([^;(]+?) \(recall ids: /g)) {
      const l = byNoun.get(m[2] ?? "");
      if (l !== undefined) out[l] = Number(m[1]);
    }
    // Since WK1: `7 coming up, 20 still open · 3 parked (recall "still open" lists them); 2 on how I work`.
    for (const m of folded.matchAll(/(?:^|; |, )(\d+) ([a-zA-Z' ]+?)(?= · \d| \(|, \d|;|$)/g)) {
      const l = byNoun.get(m[2] ?? "");
      if (l !== undefined && out[l] === undefined) out[l] = Number(m[1]);
    }
  }
  return out;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A LANE WITH NOTHING LISTED SAYS SO IN ONE LINE, NOT A HEADING OVER A COUNT
 * (2026-10-09). The owner's wake that morning read "Still open:" and, under
 * it, "(20 more still open; recall ids …)" with no item between — a heading
 * over nothing reads like a broken page, and "more" than none is not a count.
 * When a lane keeps no element and has something to say about what it left
 * out, the heading and the count are one line: `Still open: 20 — no room to
 * list them in this wake; recall ids (the first 5): mem_…`. Furniture, like
 * the "more" line it replaces; the identity lane keeps its heading, which has
 * the page or the day-0 line under it. The dashboard reads the lane off the
 * line's own heading (`collapsedLane`).
 */
export const COLLAPSED_WORDS = "no room to list them in this wake";

/**
 * "COMING UP" WITH NOTHING DUE TODAY (2026-10-16, the wake trims): the lane
 * lists only what is due today or past (`COMING_UP_TODAY_ONLY`), so a day
 * with none counts the later dates in one line that says why — `Coming up:
 * 5 — none due today; recall ids: …` — only when every id it counts is one
 * of those (`later`); a due item left out for room still says "no room".
 */
export const NONE_TODAY_WORDS = "none due today";

/**
 * "COMING UP" COUNTING WHAT IS AHEAD (`counterpart-coming-up-lane.ts`, 2026-12-22): what it leaves unnamed, within the
 * look-ahead of `days` and after it (`far`, the nearest on `nearest`). `rest`: later ones exist that weren't read, so the
 * last count is "at least". `whole`: the handle lists them all; else it lists the nearest `listed`. `countedLanes` and
 * `collapsedLane` read these back.
 */
export interface AheadCounted {
  readonly late: number;
  readonly more: number;
  readonly far: number;
  readonly nearest: string;
  readonly days: number;
  readonly rest: boolean;
  readonly whole: boolean;
  readonly listed: number;
}
const AT_LEAST = "at least ";
const HANDLE_NEAREST = `recall "${STILL_OPEN_HANDLE}" lists the nearest`;

/** The line under the lane's items; null when nothing is left to count. */
export function aheadMoreLine(c: AheadCounted): string | null {
  const least = c.rest ? AT_LEAST : "";
  const within = `in the next ${String(c.days)} days`;
  const ahead =
    c.far === 0
      ? c.more === 0
        ? c.rest ? "there may be more later" : null
        : `${least}${String(c.more)} more ${MORE_NOUN.horizon}`
      : c.more === 0
        ? `${least}${String(c.far)} more after the next ${String(c.days)} days, the nearest ${c.nearest}`
        : `${String(c.more)} more ${within}, and ${least}${String(c.far)} after that, the nearest ${c.nearest}`;
  const said = [...(c.late === 0 ? [] : [`${String(c.late)} more ${OVERDUE_WORD}`]), ...(ahead === null ? [] : [ahead])];
  return said.length === 0 ? null : `(${said.join(", ")}; ${aheadHandle(c)})`;
}

/** The lane as one line, when all it holds is past the look-ahead. */
export function noneAheadLine(c: AheadCounted): string {
  return `${laneHeading("horizon")} ${c.rest ? AT_LEAST : ""}${String(c.far)} — none in the next ${String(c.days)} days, the nearest ${c.nearest}; ${aheadHandle(c)}`;
}

function aheadHandle(c: AheadCounted): string {
  return c.whole ? HANDLE_WORDS : `${HANDLE_NEAREST} ${String(c.listed)}`;
}

/** The two lines above, read back. */
const AHEAD_HANDLE_RE = `; (?:${escapeRe(HANDLE_WORDS)}|${escapeRe(HANDLE_NEAREST)} \\d+)`;
const NONE_AHEAD_LINE = new RegExp(`^ (?:${AT_LEAST})?\\d+ — none in the next \\d+ days, the nearest [^;]+${AHEAD_HANDLE_RE}$`);
const AHEAD_MORE_LINE = new RegExp(
  `^\\((?:(\\d+) more ${OVERDUE_WORD}, )?(?:${AT_LEAST})?(\\d+) more (?:${MORE_NOUN.horizon}|(?:in|after) the next \\d+ days(?:, and (?:${AT_LEAST})?(\\d+) after that)?, the nearest [^;]+)${AHEAD_HANDLE_RE}\\)$`,
);

export function collapsedLine(lane: LaneName, ids: readonly string[], counted?: HorizonCounted): string {
  const later = counted?.horizonLater;
  const none = lane === "horizon" && later !== undefined && ids.length > 0 && ids.every((id) => later.includes(id));
  // Those past their date said as such (review of #511): `none due today, 2 overdue`.
  const late = none ? overdueAmong(lane, ids, counted?.horizonOverdue) : 0;
  // "Still open" counting only threads that wait their next raise step (the putty): none is due today.
  const resting = counted?.threadsResting;
  const idle = lane === "threads" && resting !== undefined && ids.length > 0 && ids.every((id) => resting.includes(id));
  const why = none ? `${NONE_TODAY_WORDS}${late === 0 ? "" : `, ${String(late)} ${OVERDUE_WORD}`}` : idle ? NONE_TODAY_WORDS : COLLAPSED_WORDS;
  // No ids (WK1): the handle's words for a lane it lists, else the count
  // alone. "Still open"'s parked after them (P2, `parkedTail`).
  return `${laneHeading(lane)} ${String(ids.length)} — ${why}${handleTail(lane)}${lane === "threads" ? parkedTail(counted?.threadsParked) : ""}`;
}

/** What "Coming up" counts rather than lists, as a composition's request
 *  carries it (`BriefingRequest.horizonLater`, `.horizonOverdue`) — and
 *  what "Still open" parked (`.threadsParked`, P2). */
export type HorizonCounted = Pick<BriefingRequest, "horizonLater" | "horizonOverdue" | "threadsParked" | "threadsResting">;

/** The lane a collapsed line (`collapsedLine`) speaks for, or null for any other line. */
export function collapsedLane(line: string): LaneName | null {
  for (const lane of LANE_ORDER) {
    for (const heading of headingsOf(lane)) {
      if (!line.startsWith(`${heading} `)) continue;
      // Before WK1 `…; recall ids …`; since, the handle's words or the count alone, then any parked.
      if (new RegExp(`^ \\d+ — (?:${COLLAPSED_WORDS}|${NONE_TODAY_WORDS}(?:, \\d+ ${OVERDUE_WORD})?)(?:; recall ids|; ${escapeRe(HANDLE_WORDS)}(?: · \\d+ ${PARKED_WORDS})?$|$)`).test(line.slice(heading.length))) return lane;
      if (lane === "horizon" && NONE_AHEAD_LINE.test(line.slice(heading.length))) return lane;
      // "Still open" carrying nothing, its parked counted (`parkedLine`, P2b).
      if (lane === "threads" && new RegExp(`^ ${NOTHING_CURRENT_WORDS} · \\d+ ${PARKED_WORDS} `).test(line.slice(heading.length))) return lane;
    }
  }
  return null;
}

/**
 * THE DAY-0 LANE — what "Who I am:" says before an identity element exists.
 *
 * Measured 2026-09-04 on a store opened the way `install --budget 9000 --name
 * "Dana"` opens one: after the `rebrief` QUICKSTART §7 tells the stranger to
 * run, the delivered wake was 385 bytes of furniture that promise "who you have
 * been here, in your own words" and then say nothing — and the name the owner
 * typed appeared nowhere in it. The identity core is a live row, but it is
 * `type: "schema"` and `scanActive` lists `{ type: "memory" }`, so no lane can
 * ever reach it (NOTES §11).
 *
 * Two facts and no third. It NAMES the core, and it says how the lane fills —
 * the mechanism `sleep/consolidate.ts` actually implements, where promotion
 * needs `base >= THETA_ID` AND reinforcement on `N_PROMOTION_DAYS` distinct
 * lived days (`physics/index.ts#promotionEligibility`), decided at the
 * consolidation inside the cycle `sessionEnd` runs. It invents no content: a
 * wake that composed a plausible first belief about Dana would be the rumination
 * pathway the contract forswears, arriving through the one surface read as
 * settled fact.
 *
 * It deliberately does NOT say "nothing has been lived here yet". The delivery
 * preface states the live memory count on the line above (`0 memories` on day
 * 0), and a line claiming emptiness would go false the moment the first note
 * landed while the identity lane — which takes distinct days to fill — was still
 * empty. One string that is true on day 0 and on day 30; the preface carries the
 * count, this line carries the WHO.
 *
 * No `- ` bullet: that prefix is reserved for a resolved statement, and
 * `FRAMING.context` promises every such line opens with the date it was learned,
 * which this line has none of. It is furniture, so `counts.identity` stays 0 and
 * the header and sentinel still read `elements=0`.
 *
 * **The name is FLATTENED, like every other string that reaches the bundle.**
 * `flatten` is what makes "a statement is a line here" true (see its own note),
 * and the name is the only user-supplied string this module renders — so it is
 * held to the same rule, at the one place the line is built. Adversarial review
 * of PR #71: a name carrying newlines injected lines into the delivered wake,
 * including a forged `- <date> <claim>` bullet that reads as a resolved
 * statement and that the dashboard's lane splitter then filed under a heading
 * the store had no rows for. Not a privilege boundary — the name is the owner's
 * own, and the sentinel still verified — but the "furniture, not an element"
 * property is exactly what a second line defeats, and a prose file the owner is
 * promised they may hand-edit (constitution 6) is a paste accident away.
 */
export function identityCoreLine(name: string): string {
  return `This memory is for ${flatten(name)}. We've only just met. Who I am takes shape as the same things come up across different days.`;
}

/**
 * What "Who I am" prints BESIDE the ranked elements. Both fields are decided by
 * `render` from the tunables and handed down, so `compose` stays a renderer with
 * no policy of its own.
 */
export interface IdentityBlock {
  /** The written page, when one exists. It replaces the list (spec §15 item 4). */
  readonly page: PageBlock | null;
  /** Printed when there is NO page and the list has been switched off. */
  readonly forming: string | null;
}

/** What "Who I am" says when no page has been written and the list is off. */
export const PAGE_FORMING_LINE =
  "Still forming: I write this page after a few sessions, from what keeps coming up. It can be edited by hand.";

/** Id → the verbatim statement AND its dates, at render time only. */
export interface Resolved {
  readonly statement: string;
  /**
   * The encode date (`ProseDoc.learnedOn`), at whatever precision it was stated.
   * Absent or blank means undated — the store writes `learned_on = ''` on a
   * chased row — and an undated element renders with no prefix rather than an
   * empty one.
   */
  readonly learnedOn?: string;
  /** The content date (`ProseDoc.happenedOn`), rendered only when it DIFFERS. */
  readonly happenedOn?: string;
  /**
   * The date an ARRIVING occasion is due (`HorizonItem.due`, 2026-10-01),
   * rendered `(due YYYY-MM-DD)` after the learned date when it differs, in
   * place of `(of …)`. Only horizon items carry one.
   */
  readonly due?: string;
  /**
   * How often an arriving occasion comes round, in words (`HorizonItem.every`,
   * 2026-10-09), printed beside its due date: `(due 2027-05-14, every May 14)`.
   * Only a horizon item that repeats carries one.
   */
  readonly every?: string;
  /**
   * True when `due` was already BEHIND the day the wake was composed for
   * (`HorizonItem.past`, 2026-10-09) — a one-off in its grace days — so the
   * line says `(was due …)` rather than reading as still to come.
   */
  readonly duePast?: boolean;
  /**
   * How many days past `due` it is, when it is overdue and listed (WK1,
   * 2026-10-30): `(was due Oct 12, 18 days ago)`. From two days: the day after,
   * the delivery says "was due yesterday" (`arrivingTense`).
   */
  readonly duePastDays?: number;
  /**
   * True when the encode date is only an UPPER BOUND — the element was known BY
   * then, not learned then. Set for migrated elements, whose `learned_on` is
   * v1's date when v1 carried one and the IMPORT date when it did not, with
   * nothing in the row to tell the two apart. See `datePrefix`.
   */
  readonly boundedDate?: boolean;
  /**
   * Its STANDING in a contradiction (2026-09-29, review of #284 S3 —
   * `recall/standing.ts`): a qualifier before the statement (`Earlier (now
   * [id]): `, `Unsettled — may be out of date, see [id]: `) and a pointer
   * after (` (disagrees with [id])`), so a lane never shows an old fact as
   * current. Absent: nothing to say.
   */
  readonly standing?: { readonly prefix: string; readonly suffix: string };
  /**
   * THE CALENDAR YEAR THE WAKE IS COMPOSED IN (`YYYY`, 2026-10-16, the wake
   * trims): a whole-day date in it prints short — `Oct 15`, `Oct 15 (due
   * Oct 18)` — and any other prints whole (`time.ts#shortDay`). Absent: every date
   * whole, as before. The composition sets it (`Self#composeLanes`).
   */
  readonly year?: string;
  /**
   * THE ITEM'S LINE (#489 C, 2026-10-16): its title, else `fit/lineOf`'s first
   * line — present only when the statement is longer than `WAKE_LINE_BYTES`.
   * A list item prints it with its id in place of the statement
   * (`asLine`); absent, the statement prints whole as before.
   */
  readonly line?: string;
  /**
   * WHAT "MIGHT BE RELEVANT" PRINTS OF IT (2026-12-23, `identity.ts#hintLine`):
   * the whole memory on one line, or a line marked "…" that takes its id. Read
   * by that lane alone; absent, the lane prints as the others do.
   */
  readonly hint?: HintLine;
  /**
   * WHAT THE OTHER LISTS PRINT OF IT (2026-12-23, `core/said-line.ts`): `line`
   * as a list item, `whole` where whole text is meant (the core list, a reminder
   * due that day, an item the leftover room upgraded). Each says when it leaves
   * something out, and keeps a request about who may be told with the words.
   * Absent: `statement` and `line` as they are.
   */
  readonly said?: { readonly line: SaidLine; readonly whole: SaidLine };
  /**
   * WHAT WOULD SETTLE AN OPEN ITEM (2026-10-27, S1): its `meta.settlesWhen`,
   * read only while it is still open. "Still open" and "Coming up" print it
   * after the item (`settlesTail`). Absent: nothing named, and the line is
   * exactly as before.
   */
  readonly settles?: string;
}

export type Resolve = (id: string) => Resolved;

export interface BriefingRequest {
  /** The host's reported injection ceiling, in bytes. REQUIRED — scar §2.18. */
  readonly budgetBytes: number;
  /** The lived day (scar E8), stated in the header so a stale bundle is legible. */
  readonly day: number;
  /**
   * The identity core's name, when the caller found one AND the identity lane is
   * empty — the day-0 lane (`identityCoreLine`, NOTES §11). Absent means render
   * nothing, which is what a store with no core has always rendered. The lookup
   * is the caller's because it reads prose, and `self/` invents no name.
   */
  readonly coreName?: string;
  /**
   * THE WRITTEN SELF PAGE, whole or the line that says it did not fit, dated
   * by the caller (`Self#pageBlock`). Present means "Who I am" prints this
   * and NOT the rotating list; absent means the list renders as it always has,
   * or — when `PAGE_EMPTY_SHOWS_LIST` is off — the still-forming line does.
   *
   * It arrives ready because whether it fits is a byte decision that needs the
   * caller's budget and the page's own prose, and this module composes rather
   * than reads.
   */
  readonly page?: PageBlock;
  /**
   * TRUE when the store HAS a page, whatever this render could fit of it. A
   * ceiling with no room for the wake's own furniture carries no page block at
   * all, and without this the renderer could not tell that from a store that has
   * never been written to — so with `PAGE_EMPTY_SHOWS_LIST` off it printed "no
   * page has been written here yet" over a store holding one (adversarial review
   * MINOR-D). Absent means the caller did not say, which reads as "no page".
   */
  readonly pageExists?: boolean;
  /**
   * THE "YESTERDAY" LINE (2026-10-01, build 3): one line, already composed and
   * dated by the caller — yesterday's chapter titles with their ids, so a wake
   * built at night still reads right in the morning. Furniture, like the page:
   * no `- ` bullet, not in `counts`, printed under the framing line, and paid
   * for out of the same budget (the lanes trim to make room). Dropped when even
   * the floor would not fit with it. Absent: no line.
   */
  readonly yesterday?: string;
  /**
   * SHORTER FORMS OF THE SAME LINE, widest first (review of #350,
   * 2026-10-09): fewer titles, each given-up title's id in its place
   * (2026-10-10) — composed by the caller, which holds the chapters. Stepped
   * down only for what ranks above the line in `ROOM_ORDER`. Ignored without
   * `yesterday`.
   */
  readonly yesterdayShorter?: readonly string[];
  /**
   * WHICH OF THOSE FORMS STILL CARRY "TODAY SO FAR"'S SUMMARIES (2026-10-24,
   * W1b; `withTodaySoFar`): `yesterday` and the leading `yesterdayShorter`
   * entries, stepped down before any lane ranked above
   * `ROOM_ORDER`'s `todaySoFarSummaries` gives way. Not a switch: absent, or
   * none of the forms, and the order is W1's. Ignored without `yesterday`.
   */
  readonly todaySoFarSummaries?: readonly string[];
  /**
   * THE ROOM THE DELIVERY HOLDS FOR "WORK HERE" (review of #350, 2026-10-09),
   * in bytes: the caller's reserve for this directory's work lines, which it
   * took out of `budgetBytes` before composing. Lent, first of the delivery's
   * rooms (`ROOM_ORDER`'s `work`), to what ranks above it and is short of
   * room — "Arriving:" and "Still open"'s first item and count — never to a
   * lane the trim order already took: the work lines are hints, and the
   * delivery shows fewer of them in what is left. Absent: nothing to lend.
   */
  readonly lendBytes?: number;
  /**
   * THE ROOM THE DELIVERY HOLDS FOR "LAST HERE" AND THE HANDOFF POINTER
   * (2026-10-10), in bytes: the caller's share-ruled reserve, taken out of
   * `budgetBytes` before composing (`counterpart.ts#wakeReserveBytes`). Lent
   * after "Work here" and after the Yesterday line's titles
   * (`ROOM_ORDER`'s `lastHere`, `handoffs`) — to "Arriving:" and "Still
   * open"'s first item only. The delivery then has less room for them, and
   * drops "Last here" first and shows fewer handoffs in full, the rest by id.
   * Absent: nothing to lend.
   */
  readonly handoffLendBytes?: number;
  /**
   * THE REST OF THAT RESERVE (review of #367, 2026-10-10), in bytes: the room
   * for the newest handoff's own block, which `handoffLendBytes` leaves out.
   * Lent to a plain reminder due the day the wake is read and to nothing
   * else (`ROOM_ORDER`'s `handoffsKept`), last of the rooms that lane takes.
   * Absent: nothing to lend.
   */
  readonly handoffKeepBytes?: number;
  /**
   * THE "TODAY, ELSEWHERE" LINE (2026-10-10): one line, composed by the caller
   * at session start from the host's session registry and the store — which
   * other directories were worked in today, when, the chapter written there
   * (the scope gate), and how many memories, with up to two
   * work titles a folder since 2026-10-20 (an experiment, the same gates).
   * Never a word of a span or a handoff from there.
   * Furniture, printed above "Nearby", at most `TODAY_ELSEWHERE_MAX_BYTES`
   * (a longer form is not printed). It takes room from the lanes below it in
   * `ROOM_ORDER` and gives way to those above it — "Arriving:", "Still
   * open"'s first item, the page and its borrowing (`ROOM_ORDER`'s
   * `elsewhere`).
   * Absent: no line — which is every render at a boundary, since the line is
   * about the moment a session starts.
   */
  readonly elsewhere?: string;
  /** Its shorter forms, widest first: fewer chapters, fewer directories.
   *  Ignored without `elsewhere`. */
  readonly elsewhereShorter?: readonly string[];
  /**
   * "COMING UP"'S LATER DATES (2026-10-16, `Lanes.later`): ids in the
   * horizon overflow because they are not due yet. When every id the lane
   * counts is one of them and it lists nothing, its line says "none due
   * today", not "no room" (`collapsedLine`). Absent: "no room", as before.
   */
  readonly horizonLater?: readonly string[];
  /** Those of `horizonLater` past their date (review of #511): the line
   *  counts them as overdue. Absent: none said so. */
  readonly horizonOverdue?: readonly string[];
  /**
   * HOW MANY OPEN THREADS ARE PARKED, for this reader (P2, 2026-10-28;
   * `identity.ts#openCarry`): "Still open"'s count line says it after its
   * paren (`parkedTail`). Absent or 0: nothing said.
   */
  readonly threadsParked?: number;
  /**
   * THE OPEN THREADS WAITING THEIR NEXT RAISE STEP (the putty, 2026-11-13;
   * `core/owner-waits.ts#laneHeld`), counted and not listed: when they are
   * all "Still open" counts, its line says none is due today, not "no room".
   */
  readonly threadsResting?: readonly string[];
}

export interface TrimEvent {
  readonly lane: LaneName;
  readonly id: string;
  readonly strength: number;
}

export interface Composed {
  readonly text: string;
  readonly bytes: number;
  readonly header: string;
  readonly sentinel: string;
  readonly counts: Record<LaneName, number>;
  readonly elements: number;
}

export interface BriefingResult extends Composed {
  readonly budgetBytes: number;
  readonly day: number;
  /** Ids kept, per lane, in rendered order. */
  readonly kept: Record<LaneName, string[]>;
  readonly trimmed: TrimEvent[];
  /**
   * The lanes the wake COUNTS rather than lists in full, and N for each — what
   * the lane lost to its cap, the identity share or the trim, said in its "N
   * more" line (`moreLine`), its collapsed line, or the folded line (2026-10-12:
   * reserved, so every lane that lost something is here).
   */
  readonly more: Partial<Record<LaneName, number>>;
  /** True when the lanes that list nothing were folded into one line (`foldedLine`). */
  readonly folded: boolean;
  /**
   * What the wake left out WITHOUT A WORD, per lane (2026-10-12): ids the lane
   * lost that no line names. Empty unless not even the folded line fit — a
   * floor over its budget, or a bug — and doctor's Wake line says so in red.
   */
  readonly untold: Partial<Record<LaneName, number>>;
  /**
   * NEARBY, LEFT UNCOUNTED BY RANK (2026-10-12, decided by COUNTERPARTS,
   * lightly held): "Nearby" is the least of the lanes, so its count takes
   * only room nothing else wants — its own line, else a place in the folded
   * line — and when neither fits it is left out. A step-down, not a silent
   * drop: recall finds those hints by asking. `{ hints: N }` or empty.
   */
  readonly quiet: Partial<Record<LaneName, number>>;
  /** True when the render crossed the pressure ratio — the tripwire that fires
   *  when a budget is APPROACHED, not only when it blows (scar §2.4). */
  readonly pressure: boolean;
  /** True when even the floor (furniture + sentinel, zero statements) does not
   *  fit the caller's budget. The floor still publishes: an under-floor budget is
   *  a host misconfiguration, and the wake never fails the session (§1 G7). */
  readonly overBudget: boolean;
  /** The page as it RENDERED — null when no page was handed to this render. The
   *  bytes are the injected ones (its top and end lines included, or the one
   *  line when nothing else fit), so what the page cost this wake, its true
   *  size and the rung it printed on are all readable. */
  readonly page: {
    readonly bytes: number;
    readonly truncated: boolean;
    readonly wholeBytes: number;
    readonly rung: PageRung;
  } | null;
  /** The "Today, elsewhere" line as it printed (the form the room allowed),
   *  or absent when none was asked for or none fit. */
  readonly elsewhere?: string;
  /** The ids this wake listed as a line, not whole (#489 C, `asLine`), in
   *  lane order — what the lookup ledger's `fit.index.wake` offers. */
  readonly lined?: readonly string[];
}


/**
 * THE HEAD TAG WITHOUT ITS DAY (2026-10-16, the wake trims; Mike, lightly
 * held, review 2026-10-18): the preface right under it states the lived day,
 * and the end tag still carries `day=` for a stored bundle read on its own.
 * Nothing parses the head's `day=` (`OPEN_RE`, the transcript's head
 * sighting and the forged-marker guards read only the prefix, `elements=`
 * and `bytes=`), so both forms read alike. `true` puts it back.
 */
export const HEAD_STATES_DAY = false;

function headerLine(day: number, elements: number, bytes: string): string {
  const said = HEAD_STATES_DAY ? `day=${day} ` : "";
  return `<!-- counterparts:wake ${said}elements=${elements} bytes=${bytes} -->`;
}

function sentinelLine(
  day: number,
  counts: Record<LaneName, number>,
  elements: number,
  bytes: string,
  page = false,
): string {
  // `page=1` beside `identity=0` (2026-10-01, the wake review): with a page,
  // "Who I am" is the page and the identity lane's count is 0, which read as
  // an empty self. Absent when no page rendered, so every other sentinel is
  // byte for byte what it was.
  const lanes = LANE_ORDER.map((l) => (l === "identity" && page ? `${l}=${counts[l]} page=1` : `${l}=${counts[l]}`)).join(" ");
  return `<!-- counterparts:wake/end day=${day} ${lanes} elements=${elements} bytes=${bytes} -->`;
}

export function laneHeading(lane: LaneName): string {
  switch (lane) {
    case "identity":
      return FRAMING.identity;
    case "craft":
      return FRAMING.craft;
    case "threads":
      return FRAMING.threads;
    case "hints":
      return FRAMING.hints;
    case "horizon":
      return FRAMING.horizon;
  }
}

/**
 * One statement per line, VERBATIM. Whitespace is flattened (a statement is a
 * line here) but never cut: what is rendered is exactly what `Resolve` returned,
 * or the statement is not rendered at all.
 */
export function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * THE DATE, IN FRONT OF THE CLAIM.
 *
 * Measured 2026-09-04: the wake rendered every element with no date of any kind,
 * and a migrated element learned 2026-07-26 ("the credential fix sits
 * uncommitted pending review") was read as a current fact and repeated to the
 * owner as one. The delivery preface dates the WAKE; nothing dated the ELEMENTS,
 * and a reader with no age cannot discount one.
 *
 * LEADING, not trailing, for three reasons: the age is read before the claim
 * rather than after it has landed; the element's own text still ENDS the line,
 * so "a statement is admitted whole" stays checkable by its own final
 * punctuation and nothing that follows can be mistaken for part of it; and it is
 * the cheaper of the two forms — 14 bytes at day precision (`YYYY-MM-DD` plus
 * ` · `), against 21 for a trailing `(learned YYYY-MM-DD)`, on every element in
 * every lane. The word "learned" is stated ONCE, in `FRAMING.context`, instead
 * of once per element.
 *
 * The element text itself is never touched: the annotation lives outside it, so
 * a belief still renders verbatim for contradiction detection.
 *
 * A differing content date is named inline and neutrally — `(of 2026-06-01)` —
 * because the horizon lane's dates are in the FUTURE (an arriving occasion), and
 * "happened" would be a lie about half of them.
 *
 * **`by` — the upper bound, and why a MIGRATED element gets one.** Run live on
 * 2026-09-05, the first dated wake read `2026-09-03 ·` on all eleven elements,
 * including a July incident and a mid-August finding: the importer writes the
 * IMPORT date as `learned_on` for every row v1 carried no date for, and nothing
 * in the row distinguishes those from the ones that kept v1's own. A wrong date
 * is worse than no date — it is a claim, made confidently, in the one line the
 * reader uses to discount everything else — so a migrated element states what is
 * actually known: `by 2026-09-03 ·`, three bytes for a date that is true
 * whichever of the two it is.
 *
 * A migrated element carrying a CONTENT date is the exception and renders
 * plainly, as everything else does: `happened_on` is evidence about the thing
 * itself, it survived the import unaltered, and hedging real evidence would make
 * `by` mean nothing. *Named cost: a migrated row that did keep v1's own date and
 * has no content date is hedged too — "by 2026-07-26" instead of "2026-07-26".
 * Weaker, never wrong, and the alternative needs a per-row discriminator the
 * import did not record.*
 */
export const DATE_SEP = " · ";
export const DATE_BOUND = "by ";
/** How an arriving line names its date, ahead of it and once it has passed. */
export const DUE_WORD = "due";
export const DUE_PAST_WORD = "was due";

/**
 * SHORT DATES (2026-10-16, the wake trims; Mike, lightly held, review
 * 2026-10-18): a whole day in `year` as `Oct 15`, no year and no zero; any
 * other date — another year, a month, a typo — as it was written, so a date
 * never reads as a year it is not in. `SHORT_DATES` off: every date whole,
 * as before.
 */
export const SHORT_DATES = true;

/** A date as the wake's lines say it (`time.ts#shortDay`), under `SHORT_DATES`; a range as its span, `Oct 16–18` (`time.ts#shortRange`, 2026-11-16). */
function shortOrWhole(ymd: string, year: string | undefined): string {
  return SHORT_DATES ? (shortRange(ymd, year) ?? shortDay(ymd, year)) : ymd;
}

export function datePrefix(r: Resolved): string {
  const learned = (r.learnedOn ?? "").trim();
  const due = (r.due ?? "").trim();
  const short = (d: string): string => shortOrWhole(d, r.year);
  // AN ARRIVING OCCASION SAYS WHEN IT IS DUE (2026-10-01): a watch list read
  // "2026-09-27 · …" while the item was due 2026-10-03, and the learned date
  // alone reads as when it happens.
  if (due !== "") {
    // A repeating one says how often beside it (2026-10-09) — even when it is
    // due on the day it was learned, since "every May 14" is news there too.
    const every = (r.every ?? "").trim();
    const often = every === "" ? "" : `, ${every}`;
    // PAST ITS DATE, IT SAYS SO (2026-10-09): a one-off stays under
    // "Arriving:" for its grace days (`prospective/` GRACE_DAYS), and
    // "(due 2026-10-08)" read on the 9th reads as still to come.
    const word = r.duePast === true ? DUE_PAST_WORD : DUE_WORD;
    const days = r.duePastDays ?? 0;
    const ago = r.duePast === true && days >= 2 ? `, ${String(days)} ${days === 1 ? "day" : "days"} ago` : "";
    // DUE ON THE DAY IT WAS LEARNED: the one date, stated once — as the DUE
    // date (2026-10-09), so the line still says when, and the delivery can
    // put it in the past tense the morning after (`arrivingTense`).
    if (learned === "" || (due === learned && often === "")) return `${word} ${short(due)}${often}${ago}${DATE_SEP}`;
    return `${r.boundedDate === true ? DATE_BOUND : ""}${short(learned)} (${word} ${short(due)}${often}${ago})${DATE_SEP}`;
  }
  if (learned === "") return "";
  const happened = (r.happenedOn ?? "").trim();
  if (happened !== "" && happened !== learned) return `${short(learned)} (of ${short(happened)})${DATE_SEP}`;
  const bound = r.boundedDate === true ? DATE_BOUND : "";
  return `${bound}${short(learned)}${DATE_SEP}`;
}

/**
 * ONE rendered line for one element — the single place the shape is decided, so
 * the byte accounting (`elementBytes`, and through it the identity share) can
 * never disagree with what `compose` actually writes.
 */
export function elementLine(item: Ranked, resolve: Resolve): string {
  const r = resolve(item.id);
  const standing = r.standing?.prefix ?? "";
  const said = saidOf(item, r);
  // A "COMING UP" ITEM CARRIES ITS OWN ID, whole as well as a line
  // (2026-10-20, Mike's ask from ~/random): a recurring reminder printed
  // whole showed only its earlier occurrence's id — "(earlier: [mem_…])" —
  // and a session had no handle for the one due, which is the id it names
  // to close it. The id goes before the standing's pointer, as a line's does.
  const statement = item.lane === "hints" && r.hint !== undefined
    ? r.hint.cut ? lineText(item.id, { ...r, line: r.hint.text }) : flatten(r.hint.text)
    : said !== null
    ? said.cut || (item.lane === "horizon" && HORIZON_OWN_ID) ? lineText(item.id, { ...r, line: said.text }) : flatten(said.text)
    : asLine(item, r)
    ? lineText(item.id, r)
    : item.lane === "horizon" && HORIZON_OWN_ID
      ? lineText(item.id, { ...r, line: r.statement })
      : flatten(r.statement);
  let date = datePrefix(r);
  // ONE DATE, NOT TWO (2026-10-01, the wake review): a statement that already
  // opens with the very date the prefix would state ("2026-09-26: …") read
  // "2026-09-26 · 2026-09-26: …". The line still opens with that date; only a
  // plain prefix is dropped — "by", "(of …)" and "(due …)" say something the
  // statement does not, and a standing qualifier would come between.
  const learned = (r.learnedOn ?? "").trim();
  if (standing === "" && learned !== "" && date === `${shortOrWhole(learned, r.year)}${DATE_SEP}` && statement.startsWith(learned)) date = "";
  const settles = item.lane === "threads" || item.lane === "horizon" ? (said?.text === CONDITION_LINE ? "" : settlesTail(r.settles)) : "";
  return `- ${date}${standing}${statement}${r.standing?.suffix ?? ""}${settles}`;
}

/** Words a settles-when may open with that already say "when" (S1). */
const SETTLES_OPENERS = /^(when|after|once|if|by|on|before|until|as soon as)\b/i;

/**
 * The most code points of a settles-when the WAKE prints (review of #665):
 * cut at a word with "…". Meta, `recall "still open"` and the night's bundle
 * keep the whole phrase.
 */
export const WAKE_SETTLES_CHARS = 80;

/**
 * WHAT WOULD SETTLE IT, AFTER THE ITEM (2026-10-27, S1; Ames's idea, lightly
 * held): ` · settles when the landlord replies`. A phrase that already opens
 * with "after", "once", "when"… reads ` · settles after the 11-26 check`, its
 * first letter lowered ("When the landlord…" → "when the landlord…"); one that already says
 * "settles" is not said twice. Kept to `WAKE_SETTLES_CHARS`. Empty when
 * nothing was named.
 */
export function settlesTail(settles: string | undefined): string {
  let s = (settles ?? "").trim().replace(/^settles\s+/i, "");
  if (s === "") return "";
  s = cutPhrase(s, WAKE_SETTLES_CHARS);
  const opener = SETTLES_OPENERS.test(s);
  if (opener) s = `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
  return `${DATE_SEP}settles ${opener ? s : `when ${s}`}`;
}

/**
 * A LONG LIST ITEM IS A LINE (#489 C, 2026-10-16; Mike, lightly held): in
 * "How I work", "Still open", "Might be relevant" and "Coming up", an item
 * whose statement is longer than `WAKE_LINE_BYTES` (the resolver gives it a
 * `line`) prints as `date · title [id]`, and recall reads it whole by the id.
 * A title is whole text, so this is not a cut statement; an untitled memory
 * falls back to `fit/lineOf`'s first line, whose own cut says "…". Whole
 * stays whole for the identity list, a plain reminder due the day the wake is
 * read (`Ranked.due`), and an item the leftover room upgraded
 * (`Ranked.whole`). Decided here, for every composition and every rescue, so
 * the byte accounting cannot disagree with the line printed. "Might be
 * relevant" has its own words (`Resolved.hint`, 2026-12-23).
 */
export function asLine(item: Ranked, r: Resolved): boolean {
  if (item.lane === "hints" && r.hint !== undefined) return r.hint.cut;
  if (r.said !== undefined) return r.said.line.cut && !wholeText(item);
  return r.line !== undefined && item.lane !== "identity" && item.due !== true && item.whole !== true;
}

/** Is this item printed as whole text rather than as a line? */
function wholeText(item: Ranked): boolean {
  return item.lane === "identity" || item.due === true || item.whole === true;
}

/** What a list other than the hints prints of an item, when the resolver says (`Resolved.said`). */
function saidOf(item: Ranked, r: Resolved): SaidLine | null {
  if (r.said === undefined || item.lane === "hints") return null;
  return wholeText(item) ? r.said.whole : r.said.line;
}

/**
 * EVERY "COMING UP" ITEM NAMES ITS OWN ID (2026-10-20, lightly held; see
 * `elementLine`). `false`: a whole item prints its words alone, as before.
 */
export const HORIZON_OWN_ID = true;

/** The line's words, the id once: not again when its standing already names it. */
function lineText(id: string, r: Resolved): string {
  const line = flatten(r.line ?? "");
  const tag = `[${id}]`;
  const named = (r.standing?.prefix ?? "").includes(tag) || (r.standing?.suffix ?? "").includes(tag);
  return named ? line : `${line} ${tag}`;
}

/** Every lane empty — the floor a composition cannot go below. */
function emptyKept(): Kept {
  return { identity: [], craft: [], threads: [], hints: [], horizon: [] };
}

function emptyCounts(): Record<LaneName, number> {
  return { identity: 0, craft: 0, threads: 0, hints: 0, horizon: 0 };
}

/**
 * Solve the byte fixed point EXACTLY rather than iterating and hoping.
 *
 * The header and the sentinel each state the composed total, so the total
 * depends on how many DIGITS the total has. With `skeleton` = the composed bytes
 * excluding the two numbers, the true total for a digit width `w` is
 * `skeleton + occurrences * w`; the fixed point is the first `w` whose own digit
 * count matches. v1's approach — iterate a few times and take what you get —
 * silently ships a sentinel that is wrong by one or two bytes exactly when the
 * total crosses a power of ten, which is the moment anyone reads it.
 */
export const WAKE_BYTE_COUNTS = 2;

export function fixedPointTotal(skeletonBytes: number, occurrences: number): number {
  for (let w = 1; w <= 12; w++) {
    const total = skeletonBytes + occurrences * w;
    if (String(total).length === w) return total;
  }
  // Unreachable for any total under 10^12; loud rather than silently wrong.
  throw new Error(`self: byte fixed point did not converge (skeleton=${skeletonBytes})`);
}

export function compose(
  kept: Kept,
  day: number,
  resolve: Resolve,
  coreName?: string,
  identity?: IdentityBlock,
  /** A lane's "N more" line (`moreLine`), printed under its elements. */
  more: Partial<Record<LaneName, string>> = {},
  /** The "Yesterday" line (`BriefingRequest.yesterday`), under the framing. */
  yesterday?: string,
  /** The "Today, elsewhere" line (`BriefingRequest.elsewhere`), above "Nearby". */
  elsewhere?: string,
  /** The lanes that list nothing, folded into one line (`foldedLine`), under
   *  "Who I am"; the caller then passes no `more` for them. */
  fold?: string,
): Composed {
  const counts = emptyCounts();
  for (const lane of LANE_ORDER) counts[lane] = kept[lane].length;
  const elements = LANE_ORDER.reduce((n, lane) => n + counts[lane], 0);
  // The day-0 lane: a heading and one line of furniture, never an element. The
  // counts and `elements` above are untouched, so `elements=0` in the header and
  // `identity=0` in the sentinel stay true of a bundle that carries it. The same
  // is true of the page and the still-forming line below.
  const page = identity?.page ?? null;
  const forming = identity?.forming ?? null;
  const dayZero =
    page === null && kept.identity.length === 0 && coreName !== undefined && coreName.length > 0
      ? coreName
      : null;

  const build = (bytes: string): string => {
    const lines: string[] = [headerLine(day, elements, bytes), FRAMING.context];
    // One line, or two since 2026-10-24: "Today so far here" rides under it
    // (`withTodaySoFar`). A line with no newline prints exactly as before.
    if (yesterday !== undefined && yesterday.length > 0) for (const l of yesterday.split("\n")) if (l.trim().length > 0) lines.push(flatten(l));
    for (const lane of LANE_ORDER) {
      const items = kept[lane];
      if (lane === "hints" && elsewhere !== undefined && elsewhere.length > 0) lines.push("", flatten(elsewhere));
      if (lane === "identity") {
        const furniture = page !== null || forming !== null || dayZero !== null;
        if (items.length === 0 && !furniture && more.identity === undefined) continue;
        lines.push("", laneHeading(lane));
        // THE PAGE FIRST, and then nothing else that speaks for the same thing:
        // `render` empties the lane when a page exists, so the loop below is a
        // no-op there. A direct caller that hands both is rendered both rather
        // than silently cut, because `counts.identity` would otherwise state a
        // number the bundle does not carry.
        if (page !== null) {
          // The top line, the page on its rung, its date, then the end line
          // the top line names (2026-10-10): a reader can tell a page that
          // ended from one cut on the way.
          if (page.top !== null) lines.push(page.top);
          lines.push(page.text);
          if (page.dateline !== null) lines.push(page.dateline);
          if (page.end !== null) lines.push(page.end);
        } else {
          if (forming !== null) lines.push(forming);
          if (dayZero !== null) lines.push(identityCoreLine(dayZero));
        }
        for (const item of items) lines.push(elementLine(item, resolve));
        if (more.identity !== undefined) lines.push(more.identity);
        continue;
      }
      // The folded line (2026-10-12): just under "Who I am", where a preview
      // that keeps the head of the wake still carries it.
      if (lane === "craft" && fold !== undefined && fold.length > 0) lines.push("", fold);
      const tail = more[lane];
      if (items.length === 0 && tail === undefined) continue;
      // Nothing listed: the tail is the lane's one collapsed line, heading
      // included (`collapsedLine`), never a heading over a count.
      if (items.length === 0 && tail !== undefined) {
        lines.push("", tail);
        continue;
      }
      lines.push("", laneHeading(lane));
      for (const item of items) lines.push(elementLine(item, resolve));
      if (tail !== undefined) lines.push(tail);
    }
    lines.push("", sentinelLine(day, counts, elements, bytes, page !== null));
    return lines.join("\n");
  };

  const skeleton = byteLength(build(""));
  const total = fixedPointTotal(skeleton, 2);
  const stated = String(total);
  const text = build(stated);
  return {
    text,
    bytes: byteLength(text),
    header: headerLine(day, elements, stated),
    sentinel: sentinelLine(day, counts, elements, stated, page !== null),
    counts,
    elements,
  };
}

/**
 * A WHOLE BUNDLE AROUND ONE LINE (WS1, 2026-12-09): the head tag, the line,
 * and an end sentinel with every lane at 0, the byte counts solved as a
 * composition solves them, so it reads intact (`readSentinel`). For the last
 * stand-in of a stale bundle, when not even an empty composition renders: a
 * reader gets a wake that says why, not a damaged one. Pure.
 */
export function bareWake(day: number, line: string): string {
  const counts = Object.fromEntries(LANE_ORDER.map((l) => [l, 0])) as Record<LaneName, number>;
  const build = (bytes: string): string => [headerLine(day, 0, bytes), line, "", sentinelLine(day, counts, 0, bytes)].join("\n");
  return build(String(fixedPointTotal(byteLength(build("")), 2)));
}

/** What one element costs the composition: its own rendered line, exactly —
 *  the DATE included, so the share bounds what is actually written. */
function elementBytes(item: Ranked, resolve: Resolve): number {
  return byteLength(`${elementLine(item, resolve)}\n`);
}

/** The identity lane's ceiling in bytes while other lanes are competing for it. */
export function identityShareBytes(budgetBytes: number, t: SelfTunables): number {
  return Math.floor(budgetBytes * t.IDENTITY_SHARE);
}

/**
 * Cut the identity lane down to its share, BY WHOLE ELEMENTS, and return what
 * was held back (in rank order) so the leftover pass can offer it the room.
 *
 * Two rules keep this from becoming a lane budget:
 *
 *   - **No other lane has content ⇒ no share at all.** A store that is nothing
 *     but identity is not a store competing with itself, and half a budget of
 *     white space is not a smaller wake, it is a worse one.
 *   - **The first element always survives the cut.** An element is admitted
 *     whole or not at all, so a single element longer than the share would
 *     otherwise empty the lane the briefing exists for. The BUDGET may still
 *     take it later, in `TRIM_ORDER` position, which is where that decision
 *     belongs.
 */
function withheldForShare(
  kept: Kept,
  budgetBytes: number,
  resolve: Resolve,
  t: SelfTunables,
): Ranked[] {
  const competing = LANE_ORDER.some((l) => l !== "identity" && kept[l].length > 0);
  if (!competing || kept.identity.length === 0) return [];
  const share = identityShareBytes(budgetBytes, t);
  let used = 0;
  let n = 0;
  for (const item of kept.identity) {
    const cost = elementBytes(item, resolve);
    if (n > 0 && used + cost > share) break;
    used += cost;
    n += 1;
  }
  return kept.identity.splice(n);
}

/**
 * WHAT EACH LANE LOST, by id, in the lane's rank order: the budget trim's
 * (popped from the end, so reversed back), then — identity only — what the
 * share held back and the leftover did not return, then what the lane's cap
 * left out — but not Nearby's cap, which is the rest of the store
 * (`MORE_ORDER`'s note). Identity says nothing while the page replaces the list.
 */
function lostByLane(
  overflow: Partial<Record<LaneName, readonly string[]>> | undefined,
  trimmed: readonly TrimEvent[],
  held: readonly Ranked[],
  suppressList: boolean,
): Partial<Record<LaneName, string[]>> {
  const out: Partial<Record<LaneName, string[]>> = {};
  for (const lane of LANE_ORDER) {
    if (lane === "identity" && suppressList) continue;
    const ids = [
      ...trimmed.filter((e) => e.lane === lane).map((e) => e.id).reverse(),
      ...(lane === "identity" ? held.map((r) => r.id) : []),
      ...(lane === "hints" ? [] : (overflow?.[lane] ?? [])),
    ];
    if (ids.length > 0) out[lane] = ids;
  }
  return out;
}

/** Does `out` still say every line `base` said, in no more room and with nothing more trimmed? */
function saysAllOf(base: BriefingResult, out: BriefingResult): boolean {
  if (out.overBudget || out.budgetBytes > base.budgetBytes || out.trimmed.length !== base.trimmed.length) return false;
  const said = new Set(out.text.split("\n"));
  // The head and the sentinel state the counts and the bytes: those move.
  return base.text.split("\n").every((l) => l === base.header || l === base.sentinel || said.has(l));
}

/**
 * `renderLanes`, with the hints filled in from below the floor
 * (`Ranked.fill`, `identity.ts#youngFill`, 2026-12-23) given only the room
 * nothing else wants: the wake is rendered without them, then with as many of
 * them, strongest first, as leave every line of that render standing. So a
 * filled hint never costs an identity element its share, a dated line its
 * whole text, or a hint above the floor its place; and they stop
 * `HINTS_FILL_LEAVES` short of the room, for what a delivery adds after this
 * (a handoff, "Work here", the shaped wake's sections). One left out was never a
 * line the trim popped, so it is neither counted nor recorded as trimmed. With
 * none to fill, this is `renderLanes`.
 */
function renderFilled(
  lanes: Kept & { readonly overflow?: Partial<Record<LaneName, readonly string[]>> },
  req: BriefingRequest,
  resolve: Resolve,
  t: SelfTunables,
): BriefingResult {
  const fill = lanes.hints.filter((r) => r.fill === true);
  if (fill.length === 0) return renderLanes(lanes, req, resolve, t);
  const warm = lanes.hints.filter((r) => r.fill !== true);
  const base = renderLanes({ ...lanes, hints: warm }, req, resolve, t);
  for (let n = fill.length; n > 0; n--) {
    const out = renderLanes({ ...lanes, hints: [...warm, ...fill.slice(0, n)] }, req, resolve, t);
    if (out.bytes <= out.budgetBytes - t.HINTS_FILL_LEAVES && saysAllOf(base, out)) return out;
  }
  return base;
}

/** A resolver that says less of each item: a long request as the neutral line (`SAID_SHORT`), and the rest as they were, unmarked (`SAID_NAMES`). */
export function sayingLess(resolve: Resolve, level: number): Resolve {
  const short = (s: SaidLine): SaidLine => (s.held && byteLength(s.text) > byteLength(CONDITION_LINE) ? { text: CONDITION_LINE, cut: true, held: true } : s);
  return (id) => {
    const r = resolve(id);
    if (r.said === undefined) return r;
    const { said, ...rest } = r;
    if (said.line.held || said.whole.held) return { ...rest, said: { line: short(said.line), whole: short(said.whole) } };
    return level === SAID_NAMES ? rest : r;
  };
}

const saysYesterday = (r: BriefingResult): boolean => r.text.split("\n").some((l) => l.startsWith("Yesterday"));

/** Does `a` list as many items in every lane as `b`, on the same rung of the page, and carry the lines beside them that `b` does? */
export function listsAsMany(a: BriefingResult, b: BriefingResult): boolean {
  const lanes = Object.keys(b.kept) as LaneName[];
  return a.page?.rung === b.page?.rung && lanes.every((k) => a.kept[k].length >= b.kept[k].length) && (a.elsewhere !== undefined || b.elsewhere === undefined) && (saysYesterday(a) || !saysYesterday(b));
}

/**
 * The composition (`renderFilled`), and NO ITEM LOST TO A LONGER LINE (2026-12-23):
 * what a line leaves out is said (`Resolved.said`) while that costs no item; were
 * one trimmed for it, the lines say less, a step at a time, as the wake's shape does.
 */
export function render(
  lanes: Kept & { readonly overflow?: Partial<Record<LaneName, readonly string[]>> },
  req: BriefingRequest,
  resolve: Resolve,
  t: SelfTunables,
): BriefingResult {
  const out = renderFilled(lanes, req, resolve, t);
  if (out.trimmed.length === 0 && (req.elsewhere === undefined || out.elsewhere !== undefined) && (req.yesterday === undefined || saysYesterday(out))) return out;
  const names = renderFilled(lanes, req, sayingLess(resolve, SAID_NAMES), t);
  if (listsAsMany(out, names)) return out;
  const short = renderFilled(lanes, req, sayingLess(resolve, SAID_SHORT), t);
  return listsAsMany(short, names) ? short : names;
}

/**
 * Compose within the caller's budget, trimming in `TRIM_ORDER` until it fits.
 *
 * Trimming pops the LAST item of the lane — the lane's own ordering decides who
 * that is (identity: weakest; threads: the newest non-relational one) — and never
 * skips down the lane looking for something that would fit, because a
 * skip-and-refill is exactly the iteration luck §1 G4 forbids.
 *
 * If the floor itself does not fit, the floor is returned anyway with
 * `overBudget: true`. That is a deliberate divergence from `recall/`, which goes
 * quiet: a quiet turn is a turn with nothing to say, but a wake with nothing to
 * say is amnesia, and v1 shipped exactly that failure disguised as a fresh
 * install (scar §2.3). A misconfigured ceiling gets a tripwire, not a lobotomy.
 */
function renderLanes(
  lanes: Kept & { readonly overflow?: Partial<Record<LaneName, readonly string[]>> },
  req: BriefingRequest,
  resolve: Resolve,
  t: SelfTunables,
): BriefingResult {
  const kept: Kept = {
    identity: [...lanes.identity],
    craft: [...lanes.craft],
    threads: [...lanes.threads],
    hints: [...lanes.hints],
    horizon: [...lanes.horizon],
  };
  const trimmed: TrimEvent[] = [];
  // THE DAY-0 GUARD, DECIDED ONCE, HERE — on the lane as it ARRIVED.
  //
  // Adversarial review of PR #71: gating the lookup on the ranked lane and the
  // render on the post-trim copy is two predicates, and the trim loop pops from
  // `kept.identity` last but it does pop. A day-30 store with two real identity
  // beliefs and a 400-byte ceiling trimmed both and then asserted "No identity
  // has formed here yet" — identity amnesia printed over a store that has
  // identity, which is this module's own worst failure (scar §2.3). Unreachable
  // through `Self`, which never sets `coreName` on a non-empty lane; reachable
  // by any caller of this exported function, and the CONTRACT's "guarded by the
  // empty lane" has to be true at the seam that renders, not only at the seam
  // that looks the name up. A store that HAS identity says nothing about not
  // having it, whatever the budget did to the lane.
  const coreName = lanes.identity.length === 0 ? req.coreName : undefined;
  // THE PAGE REPLACES THE LIST (spec §15 item 4), and it replaces it HERE — by
  // emptying the lane before the share, the trim order or the counts see it —
  // so `counts.identity` and the sentinel's `elements=` state what the bundle
  // actually carries. The lane's elements are not "trimmed": nothing was
  // dropped for want of room, so no `TrimEvent` is written for them, and the
  // rotation memory (`RENDERED_PREFIX`) simply stops advancing while a page is
  // what renders.
  //
  // THE STILL-FORMING LINE, which is about the PAGE and never about identity,
  // and which prints on ONE value of the switch: the list has been turned off
  // and no page has been written, so the line stands in the list's place.
  //
  // **It deliberately does NOT print under the default, on a lane that happens
  // to be empty**, and the reason is measured rather than tidy. It is FURNITURE
  // — untrimmable, like the day-0 line — so printing it whenever the lane is
  // empty adds ~127 bytes to the floor of every such wake. A host reporting a
  // 400-byte ceiling then composes 539 and publishes `overBudget`, which is the
  // host-budget guarantee (§1, scar §2.18) paying for a sentence. On a
  // brand-new store the day-0 line already says the same thing in the words
  // this module chose for it — "No identity has formed here yet — identity is
  // earned at the boundary…" — so the honesty the plan asks for on a first wake
  // is already there, and the switch's other value is one word away for an
  // owner who wants the sentence verbatim. See NOTES §12.
  const page = req.page ?? null;
  const exists = page !== null || req.pageExists === true;
  const suppressList = page !== null || !t.PAGE_EMPTY_SHOWS_LIST;
  if (suppressList) kept.identity.length = 0;
  const identity: IdentityBlock = {
    page,
    // A page this ceiling could not carry is still a page, so the line that says
    // none has been written stays off it (MINOR-D).
    forming: !exists && !t.PAGE_EMPTY_SHOWS_LIST ? PAGE_FORMING_LINE : null,
  };
  // THE SHARE, applied BEFORE the trim order rather than inside it: identity
  // trims last by policy, so by the time the trim loop could bound identity
  // every other lane is already gone. Held-back elements are not trimmed —
  // nothing is dropped here, and `held` is offered the leftover below.
  const held = withheldForShare(kept, req.budgetBytes, resolve, t);
  // THE "YESTERDAY" LINE rides only while the FLOOR — no element at all — fits
  // with it: it is furniture the trim loop cannot pop, and a ceiling too small
  // for it is told nothing rather than published over budget. Since
  // 2026-10-10 it rides in its widest form that fits — a title at a time
  // given way to its id, pointers instead of titles — and, ranked above "Work
  // here" (`ROOM_ORDER`), in what is left of that room when the budget alone
  // has none: beside a page that borrowed, the whole line was dropped, ids
  // and all. Told nothing only when not even its pointers fit.
  const forms =
    req.yesterday === undefined || req.yesterday.length === 0 ? [] : [req.yesterday, ...shorterThan(req.yesterday, req.yesterdayShorter)];
  const floorWith = (y: string): number => compose(emptyKept(), req.day, resolve, coreName, identity, {}, y).bytes;
  let yesterday = forms.find((y) => floorWith(y) <= req.budgetBytes + lendOf(req.lendBytes));
  // What the line borrowed, the trim loop composes inside.
  let base = yesterday === undefined ? req.budgetBytes : Math.max(req.budgetBytes, floorWith(yesterday));
  // THE "TODAY, ELSEWHERE" LINE (2026-10-10; at most
  // `TODAY_ELSEWHERE_MAX_BYTES`, b2 + random-f8, lightly held; its rank since
  // the review of #380, `ROOM_ORDER`'s `elsewhere`, between the handoffs'
  // room and "Arriving:"): its widest form first. The trim loop pops the
  // lanes below it — "Nearby", craft, "Still open" past its first item —
  // and before it would pop one above it, the line takes room from "Work
  // here", the Yesterday line's titles and the handoffs' room (`takeRoom`),
  // and only then steps down a form. The rescues below step it down for
  // what ranks above it; the page and its borrowing, chosen before the lanes
  // (`Self#composeLanes`), give it nothing. Not a lane: no trim row.
  const elsewhereForms = elsewhereFormsOf(req.elsewhere, req.elsewhereShorter);
  let elsewhere: string | undefined = elsewhereForms[0];
  // `let`: once the parked count gives way (`hush` below), the rescues
  // compose without it too.
  let ctx: RescueCtx = { req, resolve, coreName, identity, head: arrivingHead(lanes.horizon), elsewhereForms };
  // "Still open"'s last item left is its first, which outranks the line
  // with its count (`openFirst`, as `keepFirstOpen` restores them): the line
  // finds room for itself beside both, or steps down, before the trim loop
  // pops it.
  const lone = (lane: LaneName): boolean => lane === "threads" && kept.threads.length === 1;
  const outranksLine = (lane: LaneName): boolean =>
    ROOM_ORDER.indexOf(lone(lane) ? "openFirst" : TRIM_ROOM[lane]) > ROOM_ORDER.indexOf("elsewhere");
  // "TODAY SO FAR"'S SUMMARIES GIVE WAY BEFORE "STILL OPEN" LOSES AN ITEM
  // (2026-10-24; W1 → W1b, Mike 21:11, lightly held): before the loop pops a
  // lane ranked above `todaySoFarSummaries`, the line steps down a form while
  // it still carries summaries — to titles only, which stay at `todaySoFar`.
  const summed = req.todaySoFarSummaries ?? [];
  const summaryStep = (lane: LaneName): string | undefined =>
    yesterday !== undefined && summed.includes(yesterday) && ROOM_ORDER.indexOf(TRIM_ROOM[lane]) > ROOM_ORDER.indexOf("todaySoFarSummaries")
      ? shorterThan(yesterday, req.yesterdayShorter)[0]
      : undefined;

  // EACH LANE'S LINE IS RESERVED (2026-10-12): the loop composes with the
  // line of every lane that has lost something so far — to its cap, the
  // identity share or a pop — and pops until items and lines fit together.
  // When nothing is left to pop, the "Today, elsewhere" line steps down, and
  // then the lanes that list nothing fold into one line (`foldParts`) — and
  // they fold before the loop pops "Who I am", the lane the wake is for. A
  // floor that holds not even the folded line composes bare (`bare`): its
  // lanes go untold. "Nearby"'s count is not reserved: the least of the
  // lanes, it takes only room nothing else wants (`tellLost`; decided by
  // COUNTERPARTS, 2026-10-12, lightly held).
  let fold = false;
  let bare = false;
  // THE PARKED COUNT GIVES WAY FIRST (review of #675, 2026-10-28): "Still
  // open"'s parked words — its parked line, or ` · N parked` on its count
  // line or in the folded line — are an aside about what nobody touched in 14
  // lived days. They take room as the lanes' lines do, but before the loop
  // pops a "Who I am" item for them, and before a floor goes bare (every lane
  // untold) for them, they go quiet (`withoutParked`), and the loop composes
  // without them. `tellLost` still says them when the room turns out to hold
  // them. Without this, a folded line 12 bytes longer than the room went
  // bare: "Still open" untold, and the parked unsaid as well.
  let hushed = false;
  const lineReq = (): BriefingRequest => (hushed ? withoutParked(req) : req);
  const parkedIn = (lost: Partial<Record<LaneName, readonly string[]>>): boolean =>
    !hushed && (req.threadsParked ?? 0) >= 1 && ((lost.threads?.length ?? 0) > 0 || owedParked(lost, kept, req) !== null);
  const hush = (): void => {
    hushed = true;
    ctx = { ...ctx, req: withoutParked(req) };
  };
  const lostNow = (): Partial<Record<LaneName, string[]>> => withoutNearby(lostByLane(lanes.overflow, trimmed, held, suppressList));
  const linesFor = (lost: Partial<Record<LaneName, readonly string[]>>, k: Kept, folded: boolean): { more: Partial<Record<LaneName, string>>; fold?: string } =>
    folded ? foldParts(lost, k, lineReq()) : { more: pinnedLines(lost, k, lineReq()) };

  for (;;) {
    const lost = lostNow();
    const lines = bare ? { more: {} } : linesFor(lost, kept, fold);
    const c = compose(kept, req.day, resolve, coreName, identity, lines.more, yesterday, elsewhere, lines.fold);
    const fits = c.bytes <= base;
    let cut: TrimEvent | null = null;
    let stepped = false;
    if (!fits) {
      for (const lane of TRIM_ORDER) {
        if (elsewhere !== undefined && outranksLine(lane)) {
          const from: Rescued = { kept, trimmed: [...trimmed], yesterday, elsewhere, pinned: lost, composed: c, lent: base - req.budgetBytes, fold };
          // "Still open"'s lone item keeps its count beside it: `lost` has it.
          const got = takeRoom("elsewhere", from, kept, lost, trimmed, ctx);
          if (got === null) {
            elsewhere = narrowerElsewhere(elsewhere, elsewhereForms);
          } else {
            for (const l of LANE_ORDER) kept[l] = got.kept[l];
            trimmed.splice(0, trimmed.length, ...got.trimmed);
            yesterday = got.yesterday;
            base = req.budgetBytes + got.lent;
            fold = got.fold;
          }
          stepped = true;
          break;
        }
        const items = kept[lane];
        if (items.length === 0) continue;
        const narrower = summaryStep(lane);
        if (narrower !== undefined && yesterday !== undefined) {
          // What the line borrowed (`base`) shrinks with it: the room it no
          // longer needs goes back, not to a lane below `work`.
          if (base > req.budgetBytes) base = Math.max(req.budgetBytes, base - (floorWith(yesterday) - floorWith(narrower)));
          yesterday = narrower;
          stepped = true;
          break;
        }
        if (lane === "identity" && !fold && Object.keys(lost).length > 0) {
          const folded = linesFor(lost, kept, true);
          if (compose(kept, req.day, resolve, coreName, identity, folded.more, yesterday, elsewhere, folded.fold).bytes <= base) {
            fold = true;
            stepped = true;
            break;
          }
        }
        // Not a "Who I am" item for the parked count (review of #675).
        if (lane === "identity" && parkedIn(lost)) {
          hush();
          stepped = true;
          break;
        }
        const dropped = items.pop();
        if (dropped === undefined) continue;
        cut = { lane, id: dropped.id, strength: dropped.strength };
        break;
      }
      if (cut === null && !stepped) {
        // Nothing left to pop. The lanes' lines fold into one; then that
        // line takes room from what ranks below a dated line (`takeRoom` to
        // `arrivingFirst`: "Work here", the Yesterday line's titles, the
        // handoffs' room, "Today, elsewhere", Arriving past its head) — and
        // only when even that finds none do the lanes go untold (`bare`).
        // "Still open"'s parked line is a lane's line like these (P2b): it
        // takes room the same way; when none is found the parked words go
        // quiet first (`hush`), and the lanes try again without them before
        // a bare floor goes without all of them.
        const counting = Object.keys(lost).length > 0 || owedParked(lost, kept, lineReq()) !== null;
        if (counting && !fold) {
          fold = true;
          continue;
        }
        if (counting && !bare) {
          const from: Rescued = { kept, trimmed: [...trimmed], yesterday, elsewhere, pinned: lost, composed: c, lent: base - req.budgetBytes, fold: true };
          const got = takeRoom("arrivingFirst", from, kept, lost, trimmed, ctx, true);
          if (got === null) {
            if (parkedIn(lost)) hush();
            else bare = true;
          } else {
            for (const l of LANE_ORDER) kept[l] = got.kept[l];
            trimmed.splice(0, trimmed.length, ...got.trimmed);
            yesterday = got.yesterday;
            elsewhere = got.elsewhere;
            base = req.budgetBytes + got.lent;
            fold = got.fold;
          }
          continue;
        }
        if (elsewhere !== undefined) {
          elsewhere = narrowerElsewhere(elsewhere, elsewhereForms);
          continue;
        }
      }
    }
    if (stepped) continue;
    if (fits || cut === null) {
      // WHAT THE TRIM COULD NOT POP GIVES WAY, IN `ROOM_ORDER` (2026-10-10):
      // the head of "Arriving:" — every plain reminder due the day the wake is
      // read, or its first line — then "Still open"'s first item and its
      // count (review of #350), then the rest of "Arriving:", each taking room
      // only from the lanes below it: "Work here", the Yesterday line's
      // titles, the room for "Last here" and the handoffs — never the page. A
      // rescue that finds no room leaves the render as it was. Each starts
      // from the lanes' reserved lines (`pinned`), and keeps them.
      const dueHead = lanes.horizon[0]?.due === true;
      const near = arrivingNear(lanes.horizon);
      // No later rescue takes a near line back to pay for a count of the rest.
      const nearCtx: RescueCtx = near > ctx.head ? { ...ctx, head: near } : ctx;
      const overflow = lanes.overflow;
      let state: Rescued = { kept, trimmed: [...trimmed], yesterday, elsewhere, pinned: lost, composed: c, lent: base - req.budgetBytes, fold: fold || bare };
      let first: Rescued | null = null;
      if (fits) {
        const steps: ((s: Rescued) => Rescued | null)[] = [
          (s) => keepArriving(lanes.horizon, overflow?.horizon ?? [], ctx.head, dueHead ? "due" : "arrivingFirst", s, ctx),
          (s) => keepFirstOpen(lanes.threads, overflow?.threads ?? [], lanes.horizon.length, s, ctx),
          // At session start, the lines due within the next few days, down
          // to, not into, the newest handoff's room (`arrivingNear`, 2026-10-12;
          // its floor, review of #445).
          (s) => (near > 0 ? keepArriving(lanes.horizon, overflow?.horizon ?? [], near, "arrivingNear", s, nearCtx) : null),
          (s) => keepArriving(lanes.horizon, overflow?.horizon ?? [], lanes.horizon.length, "arriving", s, ctx),
          (s) => keepArrivingCount(overflow?.horizon ?? [], s, nearCtx),
        ];
        for (const step of steps) {
          const next = step(state);
          if (next === null) continue;
          state = next;
          first = next;
        }
      }
      if (first !== null) {
        for (const lane of LANE_ORDER) kept[lane] = first.kept[lane];
        trimmed.splice(0, trimmed.length, ...first.trimmed);
      }
      const said = first === null ? yesterday : first.yesterday;
      const away = first === null ? elsewhere : first.elsewhere;
      // What it was composed to: the caller's budget, and what the delivery's
      // rooms lent (`takeRoom`) — so a reader comparing the bundle to its
      // ceiling sees one that fits, which it does: the delivery shows fewer
      // work lines, and then fewer handoffs, in what is left.
      const budgetBytes = req.budgetBytes + (first?.lent ?? base - req.budgetBytes);
      // The leftover clause. Only when NOTHING had to be trimmed: a lane that
      // lost an element wanted the room, and handing it to identity instead
      // would make the share decide the opposite of what it was set for. When
      // the other lanes are all present and the budget is still not spent, the
      // held-back identity elements take it back, in rank order, whole — each
      // with the identity count of what is still held, so the count's room
      // stays reserved. Not beside a rescue: its counts are already in.
      if (fits && first === null && trimmed.length === 0) {
        while (held.length > 0) {
          const next = held[0];
          if (next === undefined) break;
          kept.identity.push(next);
          const l = linesFor(withoutNearby(lostByLane(lanes.overflow, trimmed, held.slice(1), suppressList)), kept, fold);
          if (compose(kept, req.day, resolve, coreName, identity, l.more, said, away, l.fold).bytes > req.budgetBytes) {
            kept.identity.pop();
            break;
          }
          held.shift();
        }
      }
      // THE LANES' LINES, last and checked: each lane that lost something is
      // counted, in its own line or the folded one (`tellLost`).
      const tell = (): ReturnType<typeof tellLost> =>
        tellLost({
          kept,
          lost: lostByLane(lanes.overflow, trimmed, held, suppressList),
          req,
          resolve,
          coreName,
          identity,
          ...(said === undefined ? {} : { yesterday: said }),
          ...(away === undefined ? {} : { elsewhere: away }),
          limit: budgetBytes,
          ...(first === null ? {} : { pinned: first.pinned }),
        });
      let told = tell();
      // THE TOP ITEMS WHOLE, ON ROOM LEFT OVER (#489 C, 2026-10-16; Mike,
      // lightly held): once the lanes fit as lines, the first item of "Still
      // open" and then of "Coming up" is printed whole when that fits in what
      // is left — breadth first, as `fit()` places. One item per lane, and
      // only when nothing else moves: every lane's count stays as it was and
      // nothing past this render's room is taken. Unlike identity's leftover
      // above, not only when nothing was trimmed: a lane that lost items still
      // has its count, and the upgrade takes only bytes nobody else was given.
      for (const lane of ["threads", "horizon"] as const) {
        const top = kept[lane][0];
        if (top === undefined || !asLine(top, resolve(top.id))) continue;
        // An overdue item is its title and age (WK1, 2026-10-30), not a late item's whole text.
        if (lane === "horizon" && resolve(top.id).duePast === true) continue;
        kept[lane][0] = { ...top, whole: true };
        const next = tell();
        const same =
          next.folded === told.folded &&
          next.parked === told.parked &&
          JSON.stringify([next.more, next.untold, next.quiet]) === JSON.stringify([told.more, told.untold, told.quiet]);
        if (same && next.composed.bytes <= budgetBytes) told = next;
        else kept[lane][0] = top;
      }
      // AN ARRIVING ID THE COUNT COULD NOT NAME LEAVES A TRIM ROW (review of
      // #367, 2026-10-10). One past the lane's cap — `prospective/`'s count
      // (`BoundaryRequest.horizonMore`) or the lane's own — was never a line
      // the trim popped, so when the lane's count did not fit either it was in
      // no line and no row. Now it is recorded as a popped line is (no rank of
      // its own: strength 0). Since 2026-10-12 the count is reserved, so this
      // is only a floor over its budget, and `untold` says so too.
      if (told.more.horizon === undefined) {
        const recorded = new Set(trimmed.filter((e) => e.lane === "horizon").map((e) => e.id));
        for (const id of lanes.overflow?.horizon ?? []) {
          if (!recorded.has(id)) trimmed.push({ lane: "horizon", id, strength: 0 });
        }
      }
      const composed = told.composed;
      return {
        ...composed,
        budgetBytes,
        day: req.day,
        kept: {
          identity: kept.identity.map((r) => r.id),
          craft: kept.craft.map((r) => r.id),
          threads: kept.threads.map((r) => r.id),
          hints: kept.hints.map((r) => r.id),
          horizon: kept.horizon.map((r) => r.id),
        },
        trimmed,
        more: told.more,
        folded: told.folded,
        untold: told.untold,
        quiet: told.quiet,
        pressure: composed.bytes >= budgetBytes * t.BUDGET_PRESSURE,
        overBudget: !fits,
        ...(away === undefined ? {} : { elsewhere: away }),
        lined: LANE_ORDER.flatMap((lane) => kept[lane].filter((r) => asLine(r, resolve(r.id)) || saidOf(r, resolve(r.id))?.cut === true).map((r) => r.id)),
        page:
          identity.page === null
            ? null
            : {
                bytes: pageBlockBytes(identity.page),
                truncated: identity.page.truncated,
                wholeBytes: identity.page.wholeBytes,
                rung: identity.page.rung,
              },
      };
    }
    trimmed.push(cut);
  }
}