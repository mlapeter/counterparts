/**
 * THE PAGE'S STORIES (PS1, 2026-11-09; the owner's ask, lightly held):
 * stories about growth, not only corrections.
 *
 * On a page kept in its own form (`writer.ts#PAGE_FORM_KEY`), the stories had
 * all become corrections: the night's writers favoured memories shaped as
 * lessons, and work dominates a day by volume. Five small moves, all words or
 * order, nothing that protects an old story:
 *
 *   1. A MIX OF KINDS, as guidance and not a quota (`PAGE_STORIES_RULE`):
 *      corrections, and what went right, discoveries, moments with the owner.
 *   2. THE SELECTION TEST, in the same words: would it still teach something
 *      in a different project? Work is fine as the setting.
 *   3. A HEAD START for memories about me or us in the order day's end is
 *      shown the day (`PAGE_STORY_LIMITS.HEAD_START`, `writer.ts#dayMemories`).
 *   4. A NOMINATION during the day (`remember` with `story: true`, the tag
 *      `STORY_TAG`): day's end sees it first and still decides; one not taken
 *      is not shown again (day's end reads one day) and fades like any memory.
 *   5. CRAFT MOVES TOWARD SKILL MEMORIES (`PAGE_CRAFT_RULE`): a practice about
 *      the work may be set down into a `kind: skill` memory, which the set-down
 *      record names (`set-down.ts#recordSetDowns`). Nothing is migrated.
 *
 * 1, 2, 3 and 5 are for own-form stores only; 4 is on every store, since the
 * field is offered on every host (a field that did nothing would be a lie).
 * Where each line is said: `writer.ts#writerInstruction` (the nightly block
 * only, beside `SET_DOWN_RULE`; the session-side ask has a ceiling and goes
 * without) and the reflection's page line when it writes the whole page (page
 * split off; split on, it writes Core alone, which tells no stories).
 */
import type { Store } from "../store/index.js";
import { PAGE_STORY_LIMITS as L } from "./tunables.js";

/** The tag a story nomination writes on its memory: the index the night reads. */
export const STORY_TAG = "story nominated";
/** The `via` the nomination's tag is written with. */
export const STORY_TAG_VIA = "story";

/** Items 1 and 2: the mix, and the selection test. Own-form stores, the night's page writers. */
export const PAGE_STORIES_RULE =
  "Where the page tells stories, keep a mix of kinds: corrections that changed how you work, and also what went right, things you discovered, and moments between you and the owner. A page whose stories are only corrections is the failure to avoid; weigh toward the mix, with no count to meet. Keep a story if it would still teach something in a different project: work is fine as its setting when the story is about you, the two of you, or how you treat people.";

/**
 * Item 5: a craft practice may move to a skill memory. `field` is where the
 * writer names a set-down (`setDown` at day's end, `page.setDown` for the
 * reflection).
 */
export function pageCraftRule(field: string): string {
  return `A practice that is only about the work (how to measure, check or build) may leave the page for a skill memory, which recall brings back when the work calls for it: name it in ${field} with why "moved to a skill" and \`skill\`, the practice in a line or two. Move a practice only if it is about the work, not about honesty or about the owner; those stay on the page.`;
}

/** What day's end is told when the day has nominations (said only then). */
export const NOMINATED_NOTE =
  'A line marked "(nominated as a story)" was nominated during the day as a story for the page. Read those first; whether one becomes a story is still yours to decide, and one you pass by fades like any other memory.';

/** The mark a nominated memory's line carries in day's end's block. */
export const NOMINATED_MARK = "(nominated as a story)";

/** The ids nominated as a story (live or not; the caller's list decides what is shown). Never throws. */
export function nominatedIds(store: Pick<Store, "memoriesTagged">): Set<string> {
  try {
    return new Set(store.memoriesTagged(STORY_TAG));
  } catch {
    return new Set();
  }
}

/** Nominate a memory as a story. True when the tag was written now (false: it was already, or would not land). Never throws. */
export function nominateStory(store: Pick<Store, "tagMemory" | "door">, memoryId: string): boolean {
  try {
    return store.door(() => store.tagMemory(memoryId, [STORY_TAG], STORY_TAG_VIA)) > 0;
  } catch {
    return false;
  }
}

/**
 * THE STORY RESERVE (A, 2026-12-04; Étienne's proposal, ROADMAP's go; one
 * experiment with the look-back, behind the configuration's `"lookBack":
 * true`, default off). The page was full every night (4,581–4,599 of 4,600),
 * so a warm line had to displace an incumbent, and the reflection declined
 * ~44 of 64 nights because the page was "full". Corrections landed 6 of 7
 * wishes; warm moments 0 of 2.
 *
 * Inside the page's room (`PAGE_ROOM_BYTES`, unchanged — the wake, the short
 * version and the wake's rungs read it as before), `BYTES` are held at the
 * nightly writer's door: day's end, which runs first, is told and held to the
 * room less what is still held. The reflection after it keeps the whole room,
 * and is told the held bytes are there for a story — a moment, tonight's or
 * one looked back on — and that with no story tonight they are the page's as
 * usual. So an unused reserve falls back the same night; "for stories" is the
 * reflection's words, not a check.
 *
 * WHAT IS STILL HELD is measured from the page, never kept as a count:
 * "## Core" (the reflection's lane under the split) is compared with its size
 * when the reserve first acted (`STORY_RESERVE_BASE_KEY`). Core grown by n
 * bytes over that base has taken n of the reserve, so the writer is held to
 * `room − BYTES + clamp(core − base, 0, BYTES)`. The writer's sections lose at
 * most `BYTES`, once, however often Core grows (no ratchet); Core cut back
 * reopens the reserve. A day's-end page past it is held once a night like any
 * other (`PAGE_HELD_TO_ROOM`) and its resend is kept — so the reserve is as
 * firm as the room, no firmer. CAL.
 */
export const STORY_RESERVE = {
  BYTES: 350,
} as const;

/**
 * Meta: Core's bytes when the reserve last took its base (written only while it is on).
 * Taken again (`Self#storyReserve`) when Core stands below it, when the owner or a
 * session changed Core (cleared at that write), or after STORY_RESERVE_STALE_DAYS
 * with no day's-end write under the reserve (the key off, or no nights).
 */
export const STORY_RESERVE_BASE_KEY = "self.storyReserve.coreBase";
/** Meta: the calendar date the base was last taken. */
export const STORY_RESERVE_BASE_ON_KEY = "self.storyReserve.coreBaseOn";
/** Meta: the calendar date of the last day's-end write kept under the reserve. */
export const STORY_RESERVE_LAST_ON_KEY = "self.storyReserve.lastOn";
/** No day's-end write under the reserve for more than this many days, and the base is taken again. */
export const STORY_RESERVE_STALE_DAYS = 7;
/** Meta: the claim keys of Core's sentences when the reserve first acted, so the lines that grew Core since can be named. */
export const STORY_RESERVE_BASE_LINES_KEY = "self.storyReserve.coreBaseLines";
/** At most this many lines named as having entered the reserve on one row. */
export const STORY_RESERVE_ENTERED_MAX = 12;
/** The event a day's-end write records while the reserve is on: the room it was held to, and why. */
export const STORY_RESERVE_EVENT = "self.page.reserve";

/** The writer's held room under the reserve. Pure. */
export function storyReserveRoom(room: number, base: number, core: number, reserve: number = STORY_RESERVE.BYTES): { room: number; held: number } {
  const taken = Math.min(reserve, Math.max(0, core - base));
  const held = reserve - taken;
  return { room: room - held, held };
}

/** What day's end is told while bytes are held (said only then). */
export function storyReserveWriterNote(held: number, room: number, full: number, first = false): string {
  const base = `Tonight ${String(held)} bytes of the page's ${String(full)}-byte room are held for a story the reflection may write into "## Core" after you: your page, "## Core" as it stands included, is held to ${String(room)} bytes. Say less rather than squeeze; nothing you set down is lost.`;
  return first ? `${base} ${STORY_RESERVE_FIRST_CUT}` : base;
}

/**
 * WHERE THE FIRST CUT COMES FROM (review of #946): the night the room is first
 * held, day's end is told what to give up first, so the bytes leave the page's
 * passing parts and its craft rather than what it learned about the person.
 */
export const STORY_RESERVE_FIRST_CUT =
  `The room is newly held tonight, so cut first from "## Lately" and from practices that are only about work (set those down as skills), and keep the owner's corrections and the lines about the owner, about honesty, or about the two of you.`;

/** Whole days from one calendar date (YYYY-MM-DD) to another; null when either does not read. */
export function calendarDaysBetween(from: string, to: string): number | null {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : null;
}

/** Fewer bytes free than this, and the reflection is told there is no room tonight rather than a number too small for a sentence. */
export const STORY_RESERVE_MIN_FREE = 80;

/**
 * What the reflection is told about the reserve (said only while the reserve
 * is on), from what is actually free under the room tonight: day's end
 * leaves the held bytes free only on a night it writes, so a night it left
 * the page as it stood says so, not a number that is not there.
 */
export function storyReserveReflectionNote(free: number, held: number): string {
  if (held === 0) return `The room held for a story is in use: "## Core" has grown into it. A new story needs room made in "## Core" first.`;
  if (free < STORY_RESERVE_MIN_FREE) return `No room was left for a story tonight (${String(Math.max(0, free))} bytes free under the room: day's end did not make it). A story tonight needs room made in "## Core" first; most nights that can wait.`;
  return `Day's end left room for a story tonight: ${String(free)} bytes free under the room, ${String(Math.min(free, held))} of them held for one. A story is a moment — something between you and the owner, something that went right, something you found — that belongs in "## Core" now, from tonight or from what you look back on. If one belongs, it has room without cutting anything. If none does, the room is the page's as usual: don't write a story to fill it.`;
}

/** The head start a memory gets in day's end's order: `HEAD_START` when it is marked me or us and the store keeps its own form. Pure. */
export function storyHeadStart(about: string | null | undefined, own: boolean): number {
  return own && (about === "me" || about === "us") ? L.HEAD_START : 0;
}
