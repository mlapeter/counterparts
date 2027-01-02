/**
 * Every `self/` knob, in one visible place — the shape `physics/` and `recall/`
 * use, for the same reason: a threshold hiding in a function body cannot be
 * audited.
 *
 * **CAL = calibration-required** (scar §2.8). Values marked CAL are v1's live
 * calibration, inherited as the best surviving record of what real use moved.
 * They are a starting point, not a v2 measurement; `tools/replay` re-earns them.
 *
 * **The total wake budget is deliberately NOT here.** v1's 9,000 bytes was 90% of
 * one host's injection cliff; in v2 the ceiling is a host capability the caller
 * reports (contract §4, scar §2.18). `BriefingRequest.budgetBytes` is required at
 * the call, and there is no constant anywhere in this module to fall back to.
 * (`briefing.ts#PAGE_HOST_BUDGET_BYTES` sizes the page's room, the target its
 * writer is told; nothing composes against it.)
 *
 * Structural (never tunable, never ablatable): the composed budget, the
 * header/sentinel pair, the trim order existing and being declared, the freeze
 * itself, the observer refusal, pre-render-not-render-on-wake.
 */

import { PAGE_ROOM_BYTES } from "./briefing.js";
import { WORD_MIN } from "./content-words.js";

export interface SelfTunables {
  // ── briefing lanes ────────────────────────────────────────────────────────
  /** Most identity elements considered for the briefing. The BUDGET is the real
   *  bound; this only stops a pathological store from composing a megabyte to
   *  throw it away. CAL. [v1 self-index: 16 elements] */
  IDENTITY_MAX: number;
  /** The largest fraction of the COMPOSED BUDGET the identity lane may take
   *  **while the other lanes have content to spend the rest on**. Not a lane
   *  budget (contract §5 G2 — the total still governs): it is how the total is
   *  SPLIT when lanes compete, applied by whole elements and released back to
   *  identity when nothing else can use the room. CAL.
   *
   *  Measured 2026-09-03/04 on the live host: a migrated store's identity
   *  elements run ~1.1 KB each, identity trims LAST, so the wake delivered to
   *  every session was 8 identity elements filling all 9,000 bytes — craft 0,
   *  threads 0, hints 0, horizon 0 — while v1's wake the same day carried 20
   *  elements across four lanes. 0.5 leaves ~4.5 KB for the other four lanes at
   *  that ceiling, which is v1's whole non-identity wake, and still gives
   *  identity four of the long migrated elements (or ~20 v2-native ones).
   *
   *  For now, the identity list and this share apply only while no self page
   *  exists: with a page, the page replaces the list. */
  IDENTITY_SHARE: number;
  /** Most craft (skill-kind) elements considered. CAL. Read only while
   *  `CRAFT_AT_DELIVERY` is off. */
  CRAFT_MAX: number;
  /**
   * CRAFT IS THIS DIRECTORY'S WORK, COMPOSED AT DELIVERY (2026-10-01, lane 8,
   * a working default held lightly). On: a work memory (`work.ts#isWorkMemory`)
   * is in no lane of the stored bundle, and the session's directory gets its
   * own "Work here" lines at delivery (`work.ts#workHere`). Off: craft is
   * skill-kind above the warm floor, store-wide, as before.
   */
  CRAFT_AT_DELIVERY: boolean;
  /**
   * THE "HOW I WORK:" LIST IN THE WAKE (2026-10-16, the wake trims; Mike,
   * lightly held, review 2026-10-18). Off: a craft memory — skill-kind,
   * above the warm floor, not this directory's work — is in no lane of the
   * wake, listed or counted; the page's own "## How I work" says the
   * lessons, and a craft memory still comes up when a turn reaches it, as a
   * per-turn footnote ("Quietly available"), by the same gate as any other
   * kind (`recall/`). On: the lane as before (`CRAFT_MAX`).
   */
  CRAFT_IN_WAKE: boolean;
  /** How many work lines one delivery shows for its directory. CAL. */
  WORK_HERE_MAX: number;
  /** How many work lines are ranked for the rotation to choose `WORK_HERE_MAX`
   *  from (`work.ts#rotateWork`, 2026-10-02). Each costs
   *  `WORK_HERE_READ_PER_LINE` prose reads per delivery. CAL. */
  WORK_HERE_POOL: number;
  /** Characters of a work line's excerpt, after its title. CAL. */
  WORK_HERE_EXCERPT: number;
  /**
   * WORK STAYS IN ITS PROJECT, CRAFT TRAVELS (2026-10-21, wave 2 lane G,
   * design §8; on, lightly held). On: "Work here" and the elsewhere lines
   * read a folder's PROJECT (`folder_projects`; by default the folder alone),
   * and a skill nobody marked `work` is craft, not work — it may be a work
   * line in any folder (`WORK_HERE_CRAFT_MAX`) — `work.ts`. Off: a folder is
   * its own project and an unmarked skill is work where it was written.
   * Read from the copy `withTunables` makes when `Self` opens, after the
   * harness applies its settings, so `harness compare --set
   * self.PROJECTS_TRAVEL=false` sets it.
   */
  PROJECTS_TRAVEL: boolean;
  /** With `PROJECTS_TRAVEL`: how many places of the ranked work lines
   *  (`WORK_HERE_POOL`) are craft written outside the project, from a folder
   *  the host lets be named elsewhere — taking turns by lived day among the
   *  newest. 0: craft from elsewhere is in no wake. CAL. */
  WORK_HERE_CRAFT_MAX: number;
  /**
   * THE WAKE'S PROJECT LINE (wave 2 lane E, 2026-10-22; design §7, AN
   * EXPERIMENT — it has to earn its room; check 2026-10-29): in a folder whose
   * project (lane G) has beliefs, a short block of its strongest, each with
   * its strength word and support count. Composed at delivery, LAST — after
   * the handoff, "Last here" and the work lines, before the head's fields —
   * so it takes only the room everything else left, and it is the first thing
   * a wake past its room goes without (a ring event says so). Off: the wake
   * is byte for byte what it was. Read from the copy `withTunables` makes when
   * `Self` opens; `harness compare --set self.WAKE_PROJECT_LINE=false`.
   */
  WAKE_PROJECT_LINE: boolean;
  /** At most this many project beliefs on the line. Why 3: the design's "2–3 lines". CAL. */
  WAKE_PROJECT_LINE_MAX: number;
  /** The line's own byte budget, header included, under whatever room the
   *  wake has left. Why 480: three one-claim lines (recall's
   *  `BELIEF_LINE_BYTES` 200 clips each to fit) with their words and ids,
   *  about a tenth of a typical page. CAL. */
  WAKE_PROJECT_LINE_BYTES: number;
  /** A project belief shows only ABOVE this strength, as recall's slot
   *  (`BELIEFS_SLOT_FLOOR`). Why 0.3: born at 0.3, so only one life backed shows. CAL. */
  WAKE_PROJECT_LINE_FLOOR: number;
  /** Most open threads considered. CAL. [v1 threads lane: count-capped at 12;
   *  5 since 2026-10-01, when a session could first set the flag — kept small] */
  THREADS_MAX: number;
  /**
   * Of those, at most this many are core memories BEING RECONSIDERED
   * (2026-10-11, Group 3 part A), first; the rest are counted with "more
   * still open", so a night that flags several does not push the open
   * questions out. CAL.
   */
  RECONSIDERING_MAX: number;
  /**
   * "STILL OPEN" LEADS WITH WHAT IS LIVE (2026-10-18, the wake-polish
   * builder, lightly held): an open thread untouched — neither born nor used
   * — for this many lived days ranks after every one touched since. (Until
   * 2026-10-25 the lane's count line also said how many of what it counted
   * were that old, "41 untouched for 2+ weeks"; dropped as a third rule
   * beside `OPEN_CARRY_DAYS`, `briefing.ts#OPEN_TAIL_WORDS`.) "Untouched" is read as #489 D's `staleOpen`
   * reads it (born or used), but the thresholds differ: the nightly
   * close-offer looks from `REFLECT_TUNABLES.STALE_OPEN_DAYS` (4) and offers
   * at most 5 a night, so it does not count what this counts. Since P2
   * (2026-10-28) parks at the same 14, it orders only what is never parked:
   * a thread that names what would settle it, or is `asked`. CAL.
   */
  STILL_OPEN_STALE_DAYS: number;
  /**
   * AN UNTOUCHED, OWNERLESS OPEN ITEM STOPS BEING CARRIED (2026-10-22, the
   * open-threads brief; Mike agreed the shape, the number is a starting
   * point, check 2026-11-05). An `unresolved` memory with no `eventDate`, not
   * `asked`, untouched — not born, used beyond a glimpse, or revised; a
   * footnote left unrated, a dream's or a reflection's return is not a touch
   * (`Store#openThreadTouches`) — for this
   * many lived days or more is not carried: it leaves "Still open" and its
   * count, and the reflection's `staleOpen`. It is NOT closed: the flag stays,
   * the memory stays in the store (in no lane of the wake), recall shows it, and any touch carries it
   * again (`identity.ts#openCarry`, the one place the rule lives). Revert:
   * very large (`Infinity` carries everything, as before). CAL.
   *
   * PARKED AT 14 (P2, 2026-10-28; roadmap 10-28, Mike agreed the lean,
   * lightly held): 21 until then. What this leaves out is now called PARKED
   * where the owner or a model reads it — the wake's tail counts it (`· N
   * parked`), `recall "still open"` lists it after the carried ones, marked,
   * doctor's Open items line counts it — and an item with a `settlesWhen` is
   * never parked (its door is the reflection's `settlesOpen`). Lived days, as
   * "Still open" counts age. Revert: 21 (or `Infinity`, every item carried).
   */
  OPEN_CARRY_DAYS: number;
  /**
   * DOES A GLIMPSE CARRY AN OPEN THREAD (2026-10-22, the coordinator's call
   * on the review of #592, lightly held, for Mike): false — an ambient
   * footnote left unrated (the store's glimpse, a use since 10-19 that
   * restarts the memory's fade) is NOT a touch for the carry, since "shown
   * again and again, never answered" is the loop the carry breaks. True is
   * the revert: every credited use carries it (`Store#openThreadTouches`).
   */
  OPEN_CARRY_GLIMPSE_TOUCH: boolean;
  /**
   * "MIGHT BE RELEVANT" IN THE WAKE (WK1, 2026-10-30; ROADMAP's call, for
   * Mike's review). Off: on a store with a self page the hints lane is empty in
   * every composition — the turn-end's and the session start's — so the wake has
   * no "Might be relevant:" list and no count or "no room to list them" line
   * for it. A store with no page yet keeps the lane: it is all that store's
   * wake has of its memories, its first days, and the room it was crowding is
   * the page's.
   * Ambient recall does that job on every turn, with ratings; measured on the
   * owner's store the lane showed on 4 of 29 days since 10-02 and its
   * tombstone line ("Might be relevant: 8 — no room to list them") on most of
   * the rest. A publish with the lane empty closes every open `wake_display`
   * showing (`Store#recordHintDisplay`), so a later use is organic again.
   * On: the lane as before (`HINTS_MAX`, `hintReading`).
   */
  HINTS_IN_WAKE: boolean;
  /** Most warm-shelf hints considered. CAL. */
  HINTS_MAX: number;
  /**
   * A STORE WITH NO SELF PAGE FILLS ITS HINTS FROM BELOW THE FLOOR (2026-12-23,
   * `identity.ts#youngFill`). On: when fewer than `HINTS_MAX` pass
   * `WARM_FLOOR`, the strongest below it (never below physics' `REACH`, never
   * a skill) make up the number, in leftover room (`HINTS_FILL_LEAVES`). A store with a
   * page, or with `HINTS_MAX` above the floor, renders byte for byte as with it
   * off. Off: the floor alone, as before.
   */
  HINTS_YOUNG_FILL: boolean;
  /**
   * WHAT THE FILLED HINTS LEAVE FREE, in bytes (2026-12-23, `briefing.ts#render`):
   * the handoff, "Last here" and "Work here" go in after the composition, and so
   * do the shaped wake's other sections, none of which it can see. So one is
   * filled in only while this much of the room stays unused. CAL.
   */
  HINTS_FILL_LEAVES: number;
  /** Most arriving occasions considered. CAL. */
  HORIZON_MAX: number;
  /**
   * "COMING UP" = TODAY (2026-10-16, the wake trims; Mike, lightly held,
   * review 2026-10-18). On: the lane lists what is due the day the wake is
   * for, and a plain reminder due the day it is read (whole, as before);
   * every other date — later, or past its date in its grace days (review of
   * #511) — is counted in the lane's one line with its recall ids ("(2
   * overdue, 4 more coming up; recall ids: …)", or "Coming up: 6 — none due
   * today, 2 overdue; …" when nothing is listed).
   * Those return on their own: a date cues recall around it, as a per-turn
   * footnote (`prospective.arrivals()` → recall's temporal cues), and a plain
   * reminder is said outright on its day (`Counterpart#plainDueToday`). Off:
   * the lane as before, its first `HORIZON_ITEMS` by date.
   */
  COMING_UP_TODAY_ONLY: boolean;
  /**
   * HOW MANY OVERDUE ITEMS "COMING UP" LISTS (WK1, 2026-10-30; ROADMAP's
   * call, for Mike's review): the oldest past their date, each by title and
   * its "was due" date, after what is due today; the rest are counted, and
   * the `still open` handle lists them. They take room like any of the
   * lane's lines past its first (`ROOM_ORDER`'s `arriving`). 0: every
   * overdue item counted, as before. CAL.
   */
  COMING_UP_OVERDUE_LISTED: number;
  /** A non-identity element must reach this decayed strength to be craft or a
   *  hint. Identity elements are constitutive and face no floor (contract §3:
   *  "identity is re-inhabited, not retrieved"). CAL. */
  WARM_FLOOR: number;

  // ── the hints ("Nearby") lane's rotation (2026-09-26, harvested from #238) ─
  /**
   * What one published showing in the hints lane adds to a memory's
   * habituation load — the SAME whether or not it was used while shown (#238's
   * review: a half step for "used on display" barely habituated, and a use the
   * display may have prompted is not evidence the hint was wanted). CAL.
   */
  HINT_STEP: number;
  /** Lived days for the load to fall to 1/e once it stops being shown. CAL. */
  HINT_RECOVERY_DAYS: number;
  /** The pull a load leaves: `1 / (1 + HINT_HABITUATION x load)`. CAL. */
  HINT_HABITUATION: number;

  // ── the self page (plan 2026-09-18, S1) ───────────────────────────────────
  /**
   * THE WRITE CEILING, in BYTES (UTF-8): a sanity bound, not the page's room.
   * A revision larger than this is refused with a durable row rather than cut,
   * because the thing that gets cut at write time is the only copy.
   *
   * 16,384 — as it was until 2026-10-09, when #358 lowered it to the room the
   * wake guarantees (6,078) as a stopgap and the writer kept missing it by a
   * few hundred bytes. Since 2026-10-10 the room is a TARGET
   * (`PAGE_ROOM_BYTES`) and a page past it is kept whole: the wake steps down
   * a ladder of whole texts instead (`briefing.ts#PageRung`).
   */
  PAGE_MAX_BYTES: number;
  /**
   * THE PAGE'S ROOM, in BYTES (UTF-8), the target its writer is told: "aim
   * under N; past it, sessions read a short version instead". Defaults to
   * `briefing.ts#PAGE_ROOM_BYTES`: 4,600 since 2026-10-16 (the wake trims,
   * lightly held), under the page the wake prints whole — top and end lines
   * included — at the 9,000-byte ceiling under the widest delivery reserves
   * (`pageRoomBytes(9_000)`). A page past it is kept; a short version is kept
   * with it only then, and only within this same number. A host may set it
   * (`selfTunables`, `counterpart-types.ts`): since 2026-11-13 the nightly
   * writers are told this number, not the default, so the room they are told
   * is the room they are sent back at (`writer.ts#pageWritingRule`, the
   * reflection's `ReflectContext.pageRoom`). A value above
   * `pageRoomBytes(9_000)` gives up the guarantee that a page within it prints
   * whole on every day.
   */
  PAGE_ROOM_BYTES: number;
  /**
   * THE NIGHTLY WRITERS ARE HELD TO THE ROOM (2026-10-20, Mike's go, lightly
   * held, an experiment). On: a page past `PAGE_ROOM_BYTES` from the nightly
   * page writer or the reflection (`by` `writer` / `reflection`) is refused
   * each door's first time in a night — "N bytes over; cut, don't add a short
   * version" — and that door's next send past it in the same session is
   * kept as before; a held page not sent again is kept at the
   * run's end (`Self#keepHeldPage`) — or, with no run end, at the worker's next
   * boundary once it has settled — so no night loses its rewrite to this. A
   * session's and the owner's pages are not held: the room stays their
   * target. Off: the room is every writer's target, as from 2026-10-10.
   */
  PAGE_HELD_TO_ROOM: boolean;
  /**
   * PAST THE ROOM, THE SHORT VERSION FIRST (2026-10-20, with the hold). On: the
   * wake skips the whole page's rung for a page past `PAGE_ROOM_BYTES` that
   * has a short version written with it, so the short version (within the
   * room) is what sessions read and the lanes beside it keep their room. A
   * page past it with no short version still prints whole when it fits, as
   * before. Off: the whole page whenever it fits (2026-10-10's ladder).
   */
  PAGE_SHORT_PAST_ROOM: boolean;
  /** Calendar days after which the wake says the page has not been revised.
   *  CALENDAR, not lived: the lived clock has run seven days across fifteen
   *  calendar ones on the owner's own store, so a lived window would report a
   *  fortnight of silence as three days (`adapters/fired.ts`, same reasoning). */
  PAGE_STALE_DAYS: number;
  /**
   * WHAT "WHO I AM" SHOWS WHILE NO PAGE HAS BEEN WRITTEN — the owner's choice,
   * and he has not made it yet, so it is one switch with two values.
   *
   * `true` (the default): the rotating identity list still renders, exactly as
   * it does today, until a page exists. Deploying the page therefore changes
   * nothing in the owner's wake until he or a session writes one, and on a
   * brand-new store the list is empty anyway, so a new user meets the day-0 line
   * either way.
   *
   * `false`: the list is gone the moment this ships, and "Who I am" says the
   * page is still forming until one is written.
   *
   * A page that EXISTS replaces the list under both values (spec §15 item 4).
   */
  PAGE_EMPTY_SHOWS_LIST: boolean;
  /**
   * DOES THE PAGE LEAVE THE MACHINE with a composition that filters?
   *
   * `true` (the default): the crash-fallback interpreter is woken WITH the page.
   * That is the owner's own decision of 2026-09-17 (spec §15 item 3) — the
   * background writer gets as much of the self as is reasonable before it reads
   * a transcript, so what it writes is not a stranger's paraphrase — and the
   * transcript it is being handed already goes to the same provider on the same
   * call. What goes out is exactly the page: the owner's and the session's own
   * standing account of the self, whole, by the same rule the wake uses.
   *
   * `false`: a filtering composition gets NO page, and its "Who I am" falls back
   * to the identity list the `omit` predicate left standing — which is what that
   * composition carried before the page existed.
   *
   * It is a switch and not an inference because the page is born `protected`,
   * and `sweepFallback`'s own predicate holds protected rows back. The flag is
   * the PRUNE's vocabulary (see `page.ts`), so it does not decide this by
   * itself — but it is close enough to the question that the answer has to be
   * written down rather than read off a flag that means something else.
   */
  PAGE_ON_EGRESS: boolean;

  // ── the nightly page writer (S2, `self/writer.ts`) ────────────────────────
  /**
   * How much of the day's memories the writer is handed, in bytes. The writer
   * reads one day, not a life, and the page it produces is capped at
   * `PAGE_MAX_BYTES` — handing it more than it can use costs tokens and buys
   * nothing. The cut is by salience, from the end, and what did not fit is
   * COUNTED on the run's row, so a page written from half a day says so. CAL.
   */
  PAGE_WRITER_MEMORY_BYTES: number;
  /** ...and a ceiling on the COUNT, so one day of very short memories cannot
   *  become a hundred bullets. CAL. */
  PAGE_WRITER_MEMORY_MAX: number;
  /**
   * DAY'S END READS THE DAY AS TOLD (2026-10-23, lane D1; Mike's go, lightly
   * held). On: the nightly writer (called day's end since that day) is handed
   * every chapter of the day by its summary, a line each with its address
   * (recall opens one whole), and the day's `DAYS_END_MEMORIES` strongest
   * memories with their ids, so what it writes can cite them — the diary is
   * written from the day as it was told, not from a ranked list. Off: the
   * ranked list of the day's memories and the day's journal fitted as before,
   * exactly. Read at use.
   */
  DAYS_END_INPUT: boolean;
  /** With `DAYS_END_INPUT`: how many of the day's strongest memories day's end is handed, with their ids. CAL. */
  DAYS_END_MEMORIES: number;
  /**
   * THE DAY SUMMARY (2026-10-23, lane D2; Mike's go 15:32, lightly held).
   * Bedtime rehearsal shapes what sleep keeps: on, day's end also leaves a
   * few lines, first person — what the day was about and what is in motion —
   * with the memory ids they rest on, sent with its one closing `self_page`
   * call (with the page, or alone when the page stands). Stored on that
   * call's run row (`self.page.writer.ran`'s payload: no table, no
   * migration). The dream reads it first, as a header over its bundle, and
   * the reflection reads the last `dream.TIMELINE_DAYS` of them as a line a
   * day. Off: no summary is asked for or kept, and the dream's and the
   * reflection's bundles are exactly as before. Read at use.
   */
  DAY_SUMMARY: boolean;
  /** With `DAY_SUMMARY`: the most a day summary may be, in characters (code points: an emoji is one). Past it the call is refused with the numbers, never cut. CAL. */
  DAY_SUMMARY_CHARS: number;
  /**
   * How many SESSIONS may be asked to do one day's writing, in session mode.
   *
   * Not a pacer — the scar this package carries about pacers is about the
   * BLOCKED MOMENT at Stop, where one ask on one conjunction is the rule
   * (CONTRACT §3). This ask rides beside the wake at SessionStart, the way the
   * first-launch scope question does, and its cadence is the day boundary
   * itself. The count exists because the first session of a morning may be deep
   * in something else and never get to it; two is enough to make that survivable
   * and small enough that a page nobody wants is not asked for all day. CAL.
   */
  PAGE_WRITER_ASKS_PER_DAY: number;
  /**
   * HOW FAR BACK A NIGHT LOOKS PAST AN EMPTY YESTERDAY, in calendar days
   * before yesterday (2026-11-13, Mike's go, lightly held, an experiment;
   * check on the live store around 2026-11-18). `writer.ts#pageWriterNight`
   * walks back over empty days to the last day lived that no night has closed,
   * at most this many; 7 reaches a day eight days before today. 0: yesterday
   * only, as before. Read at use, from this module's defaults, so `Self`, the
   * dream and doctor agree on the night.
   */
  NIGHT_LOOKBACK_DAYS: number;
  /**
   * "LAST NIGHT:" IN THE WAKE (2026-10-25, the wake-polish builder from
   * random-5b's 10-25 wake; Mike's go, lightly held). On: a session start's
   * wake carries one line saying what last night's dream and reflection did,
   * by id and in a few words, or that it was a quiet night, or that none ran
   * (`dream/night-line.ts#nightLine`) — between the Yesterday line and "Today
   * so far here", in the same piece of furniture, and the last of it to give
   * way (`Counterpart#dayLinesFor`). Off: no line, the wake exactly as before.
   * Read at use.
   */
  NIGHT_LINE: boolean;
  /**
   * THE WAKE'S SHAPE (WK2, 2026-10-30; the shape is Mike's, approved 10-30). On:
   * a delivery with a date and a budget is composed top-down, one question per
   * section and no item twice (`counterpart-wake-shape.ts`), and nothing of
   * `ROOM_ORDER`, `TRIM_ORDER`, "Work here", "Might be relevant" (with a page) or
   * the delivery's reserves applies to it. Off: every wake byte for byte what it
   * was. A store can say otherwise (`counterparts wake-shape on|off`, meta
   * `self.wake_shape`), so one store can read it for a few days before any
   * default changes. Read from the copy `withTunables` makes when `Self` opens;
   * `harness compare --set self.WAKE_SHAPE=true`.
   */
  WAKE_SHAPE: boolean;
  /**
   * "TODAY SO FAR" IN THE WAKE (2026-10-24, lane W1; Mike's go 17:45, lightly
   * held). On: a session start's wake carries one more line under the
   * Yesterday line — today's chapters written in this folder before the one
   * "Last here" names, each by time, title, id and the start of its
   * session-written summary (`handoff/last-here.ts#todaySoFarLine`). Other
   * folders stay with "Today, elsewhere". It gives way before the Yesterday
   * line (`ROOM_ORDER`'s `todaySoFar`). Off: no line, the wake exactly as
   * before. Read at use.
   */
  TODAY_SO_FAR: boolean;
  /**
   * YESTERDAY READS DAY'S END'S SUMMARY (2026-10-24, lane W1; Mike's go
   * 17:45, lightly held). On: at a session start, when day's end left a
   * summary about yesterday (`writer.ts#daySummaries`) and the privacy gate
   * lets it through (`Counterpart#daySummaryShown`: every memory it cites, and
   * every chapter and memory of that day, from this folder or one whose scope
   * setting is on — a cite whatever its mark since Y2), the Yesterday line leads with it and
   * lists the chapters after it, fewer as room asks. Otherwise, and off, the
   * chapter list exactly as before. Read at use.
   */
  YESTERDAY_FROM_SUMMARY: boolean;

  // ── list items as a line (#489 C, 2026-10-16) ───────────────────────────
  /**
   * A list item ("How I work", "Still open", "Might be relevant", "Coming
   * up") whose first paragraph is longer than this many bytes prints as a
   * line — `date · title [id]` — and recall reads it whole. Shorter items,
   * a plain reminder due the day the wake is read, and the identity list stay
   * whole. Measured 2026-10-15 on a copy of the live store: items ran 350–1,100
   * bytes and only 3–4 fit beside the page; titles average about 67. Mike,
   * 2026-10-16, lightly held. CAL.
   */
  WAKE_LINE_BYTES: number;

  // ── the core from beliefs (wave 2 lane F, 2026-10-22; design §6) ─────────
  /**
   * THE SWITCH (lightly held; default off until a `harness compare` and
   * Mike's read). On: the core the page rests on is the strongest current
   * beliefs about me and us on the self subject that pass the floors below
   * (`measures.ts#coreFromBeliefs`), at most `IDENTITY_MAX` of them — and
   * the night's reflection is shown them as the page's SPINE: it may phrase
   * and connect them, cite them on the page, and state as settled under
   * "## Core" only what one of them says (`dream/reflect.ts`). The core lanes
   * keep promoting memories alongside, unchanged; nothing is written for the
   * switch, so off is exactly as before (`test/self-core-from-beliefs.test.ts`
   * pins it byte for byte). Read at use from this object, never from a
   * `withTunables` copy, so `harness compare --set
   * self.CORE_FROM_BELIEFS=true` reaches every reader.
   *
   * ON A STORE WITH NO EARNED BELIEF THE SPINE IS EMPTY, and the reflection
   * is told the core is still forming: it HOLLOWS OUT "## Core" (the lanes'
   * core memories are said as lived or forming, not as who I am). On purpose,
   * no fallback (review of #587): a fallback would read as off on exactly the
   * young stores the compare needs. Turning it off writes nothing back: the
   * page stays hollow until a reflection rewrites "## Core". With it on, the
   * nightly page WRITER leaves "## Core" to the reflection (`writer.ts`).
   */
  CORE_FROM_BELIEFS: boolean;

  // ── the page split by section (lane N1 part 2, 2026-10-23) ───────────────
  /**
   * THE SWITCH (an experiment, very lightly held; Mike, 10-23). On, the night
   * writes the page in two lanes instead of two whole-page rewrites: the page
   * WRITER, in a child of its own and first, amends every section but
   * "## Core" from the day just lived; the REFLECTION writes "## Core" alone.
   * Held at the door (`Self#revisePage`): a writer's write takes "## Core"
   * from the page as it stands, a reflection's takes every other section from
   * it, and the answer says what was kept. A sentence kept word for word keeps
   * the ids it rested on. Off: exactly as before — the writer inside the
   * dream's child, both rewriting the whole page, no carrying. Read at use.
   * Not `pageWriter.mode: off`, which silences the reflection's page too.
   */
  PAGE_SPLIT: boolean;
  /** On: a belief's strength (physics, on the day read) at least this. CAL. */
  CORE_BELIEF_STRENGTH: number;
  /** On: at least this many memories counted FOR it (`belief_support`, stance
   *  support; another belief lent by `link` is not a memory). CAL. */
  CORE_BELIEF_MEMORIES: number;
  /**
   * On: its support from at least this many LIVED days
   * (`measures.ts#livedSupportDays`): the days its memories were born, over
   * lived filings and the finds life has echoed. An un-echoed `found` filing
   * adds no day — so one reflection's finds cannot put a belief in the core
   * before life echoes them. (Not C's `supportDays`, which counts such a find's
   * filing day, for resistance; review of #587.) CAL.
   */
  CORE_BELIEF_DAYS: number;

  // ── budget telemetry ──────────────────────────────────────────────────────
  /** Fraction of the budget at which the render reports pressure. A budget gets
   *  an event when APPROACHED and one when crossed (scar §2.4). [v1: 0.9] */
  BUDGET_PRESSURE: number;

  // ── the standing self-schema counter (contract §5 G4) ─────────────────────
  /** Total bytes of self-kind + identity-band prose at which the counter trips.
   *  v1 measured ~72 KB of accumulated `currentState` before anyone noticed
   *  (earned-mechanism #5); the tripwire exists so the next time is measured. CAL. */
  SCHEMA_BYTES_TRIP: number;
  /** Fraction of the trip point that reports pressure. */
  SCHEMA_BYTES_PRESSURE: number;

  // ── episodes (behavioral-spec §13, all TUNABLE by name) ───────────────────
  /** The first ask is due at this many turns the PERSON typed... CAL. */
  FIRST_ASK_TURNS: number;
  /** ...or at this many bytes of conversation text from both roles, whichever
   *  comes first — so a one-prompt agentic session still journals (§13 G1). CAL. */
  FIRST_ASK_TEXT_BYTES: number;
  /** A later ask is due at this many typed turns since the last one... CAL. */
  REASK_TURNS: number;
  /** ...or at this many bytes of conversation text since it, whichever comes
   *  first. CAL. */
  REASK_TEXT_BYTES: number;
  /**
   * Asks ONE SESSION may raise ON ONE CALENDAR DAY — a backstop on the count;
   * the re-ask pair sets the cadence. Per session per calendar day, so no other
   * session can spend it and a session that spans days gets it back (the
   * history is in self NOTES, "The cap moved off the lived day"). CAL.
   */
  MAX_ASKS_PER_SESSION: number;
  /**
   * WHAT A NEW UNMARKED OR WORK CHAPTER SUMMARY IS BORN CLAIMING (F1,
   * 2026-10-30; decided by ROADMAP, marked for Mike's review; was the self-kind
   * default, 0.4, which a summary marked me, us or owner keeps). New rows only:
   * a summary already written keeps its claim. On the 10-30 copy: 324 of 464
   * live summaries below reach, no use-days lost in the 15-day replay.
   * `docs/CHECK-AFTER.md`. Back to 0.4 to revert. CAL.
   */
  CHAPTER_SUMMARY_CLAIM: number;
}

export const SELF_TUNABLES: SelfTunables = {
  IDENTITY_MAX: 24,
  IDENTITY_SHARE: 0.5,
  CRAFT_MAX: 8,
  CRAFT_AT_DELIVERY: true,
  CRAFT_IN_WAKE: false,
  WORK_HERE_MAX: 4,
  WORK_HERE_POOL: 8,
  WORK_HERE_EXCERPT: 60,
  PROJECTS_TRAVEL: true,
  WORK_HERE_CRAFT_MAX: 2,
  WAKE_PROJECT_LINE: true,
  WAKE_PROJECT_LINE_MAX: 3,
  WAKE_PROJECT_LINE_BYTES: 480,
  WAKE_PROJECT_LINE_FLOOR: 0.3,
  THREADS_MAX: 5,
  RECONSIDERING_MAX: 1,
  STILL_OPEN_STALE_DAYS: 14,
  OPEN_CARRY_DAYS: 14,
  OPEN_CARRY_GLIMPSE_TOUCH: false,
  HINTS_IN_WAKE: false,
  HINTS_MAX: 8,
  HINTS_YOUNG_FILL: true,
  HINTS_FILL_LEAVES: 3_000,
  HORIZON_MAX: 6,
  COMING_UP_TODAY_ONLY: true,
  COMING_UP_OVERDUE_LISTED: 2,
  WARM_FLOOR: 0.35,

  HINT_STEP: 1,
  HINT_RECOVERY_DAYS: 3,
  HINT_HABITUATION: 1,

  PAGE_MAX_BYTES: 16_384,
  PAGE_ROOM_BYTES,
  PAGE_HELD_TO_ROOM: true,
  PAGE_SHORT_PAST_ROOM: true,
  PAGE_STALE_DAYS: 14,
  PAGE_EMPTY_SHOWS_LIST: true,
  PAGE_ON_EGRESS: true,

  PAGE_WRITER_MEMORY_BYTES: 8_192,
  PAGE_WRITER_MEMORY_MAX: 40,
  DAYS_END_INPUT: true,
  DAYS_END_MEMORIES: 12,
  CHAPTER_SUMMARY_CLAIM: 0.25,
  DAY_SUMMARY: true,
  DAY_SUMMARY_CHARS: 600,
  PAGE_WRITER_ASKS_PER_DAY: 2,
  NIGHT_LOOKBACK_DAYS: 7,
  WAKE_SHAPE: false,
  NIGHT_LINE: true,
  TODAY_SO_FAR: true,
  YESTERDAY_FROM_SUMMARY: true,

  WAKE_LINE_BYTES: 240,

  CORE_FROM_BELIEFS: false,
  PAGE_SPLIT: true,
  CORE_BELIEF_STRENGTH: 0.5,
  CORE_BELIEF_MEMORIES: 3,
  CORE_BELIEF_DAYS: 2,

  BUDGET_PRESSURE: 0.9,

  SCHEMA_BYTES_TRIP: 72_000,
  SCHEMA_BYTES_PRESSURE: 0.75,

  FIRST_ASK_TURNS: 6,
  // 24 KB, not 12 KB: a replay showed 12 KB still fired the first ask at typed turn 1–3 in ~40% of sessions.
  FIRST_ASK_TEXT_BYTES: 24_000,
  REASK_TURNS: 8,
  // 24 KB, not 8 KB: under the OR a long reply alone should not re-ask.
  REASK_TEXT_BYTES: 24_000,
  // 12, not 6: typed-turn pacing spaces asks further apart, so the backstop can be looser.
  MAX_ASKS_PER_SESSION: 12,
};

/**
 * The meta key that sets the wake's shape for one store (`counterparts wake-shape
 * on|off`): `on`, `off`, or absent (or empty) for `WAKE_SHAPE`. A new install
 * writes `on` (WF1, `onboarding.ts#beginNewInstall`); a store that already
 * existed keeps whatever it had.
 */
export const WAKE_SHAPE_KEY = "self.wake_shape";

/**
 * "COMING UP" NAMES WHAT IS AHEAD (2026-12-22, an experiment; `CounterpartOptions.comingUpAhead`, hosted only): the
 * next `NAMED` dated items, as far as `DAYS` calendar days out; the rest are counted. Three is what the shaped wake
 * takes with spare room (`LATER_SHOWN_SPARE`); 60 days takes in "in a few weeks" and "next month". Both unmeasured.
 * `READ`: the nearest ones ahead a wake or a lookup reads in full, whatever the store holds; past them a count is "at
 * least". `LISTED`: the most of what is ahead a recall handle lists. What is due today or overdue is outside both.
 */
export const COMING_UP_AHEAD = { NAMED: 3, DAYS: 60, READ: 100, LISTED: 20 } as const;

/**
 * EVERY LIMIT THE WAKE'S SHAPE SETS (`self.WAKE_SHAPE`, `core/counterpart-wake-shape.ts`),
 * each with its reason (Mike: list them, say why). Bytes are draft 5's judgment,
 * measured on six real days (wake-compare/round-4); counts are what its cold reader
 * could use without a tool call. Not in `SelfTunables`: nobody tunes these one at a
 * time yet, and the shape is judged whole. They stay `as const`, with one home.
 */
export const WAKE_SHAPE_LIMITS = {
  /** Each section's first budget, before the one pass. Draft 5's table; Last night's is above its 350, which a 300-byte line and two titles passed on every case. "Since the last night" (WF1): a heading and three titles of about 90 bytes. */
  ROOM: { news: 350, folder: 1_300, elsewhere: 500, coming: 700, open: 500, yesterday: 600, night: 450 },
  /** More of it for the "…" and id a line gained (2026-12-23, `said-line.ts`), about 27 bytes for each line these list; not when the section says its names alone. */
  MARKS_ROOM: { news: 90, folder: 80, elsewhere: 100 },
  /** Coming up's room past its plain reminders: its door's line, so a plain reminder whole doesn't cost the door. */
  COMING_PAST_PLAIN: 80,
  /** Lead lines, and the bytes they may come to: five lines of about 120 characters, since a handoff is as often one paragraph as a list. */
  LEAD_LINES: 5,
  LEAD_BYTES: 600,
  /** Spare room finishes a cut lead first (round 4: 922 B unused while a lead was cut at 573). */
  LEAD_LINES_SPARE: 8,
  LEAD_BYTES_SPARE: 960,
  /** A handoff this old, with a session here since, steps down to one line (WF1): half a day lets a session that stops for lunch pick its own up whole, and Dana's day-1 handoff stepped down on day 3. */
  HANDOFF_STEP_DOWN_MS: 12 * 60 * 60_000,
  /** "Since, here" lines before `+N`: more echoed the lead. */
  SINCE_SHOWN: 3,
  /** A closing batch echoes the lead; a later correction doesn't. Ten minutes tells them apart well enough on the real days. */
  SINCE_OWN_SESSION_MS: 10 * 60_000,
  /** A title sharing this much of its words with the lead is the lead over again. */
  SINCE_IN_LEAD: 0.6,
  /** How many rows "Since, here" reads: past this the door says how many it saw. */
  SINCE_READ: 200,
  /** One per seat, newest of each: past two it reached a fortnight back. */
  OLDER_SHOWN: 2,
  /** Other sessions named in "Open here now"; a fourth is a count. */
  OPEN_HERE_SHOWN: 3,
  /** Elsewhere's folders; spare room takes it further. The cap on spare is so a store with many folders stops somewhere. */
  ELSEWHERE_SHOWN: 4,
  ELSEWHERE_SHOWN_SPARE: 8,
  /** Rows read per folder to find its newest work title: a bound on the read, past any day's first title. */
  ELSEWHERE_ROWS_READ: 60,
  /** Due today past the plain reminders: a flood of nine read as a nag (the 10-29 wake). */
  DUE_TODAY_SHOWN: 4,
  /** Plain reminders told today in another session, by title and id (WK3, the brief's "up to 5"): that telling isn't in this session's context, so "shown earlier" would point at nothing. The rest are counted behind the door. */
  RETOLD_SHOWN: 5,
  /** Overdue items, newest first: more is a nag, and the rest are behind the door. Spare does not reach them (round 4: past it, the lane flooded). */
  OVERDUE_SHOWN: 2,
  /** Past dated items nobody owes ("Was <date>"), after the later dates (WK1, 2026-12-03): one line, the rest counted "N passed". */
  PASSED_SHOWN: 1,
  /** The next later items; spare room takes it to three, later items only, for the same reason. */
  LATER_SHOWN: 1,
  LATER_SHOWN_SPARE: 3,
  /** Still open's items; spare room takes it to five (round 4: good on every case). */
  OPEN_SHOWN: 3,
  OPEN_SHOWN_SPARE: 5,
  /** A row with no title goes by its first sentence, up to these bytes. Past them, its first characters with an ellipsis (a character is up to three bytes here): it is not a title being cut. */
  UNTITLED_BYTES: 300,
  UNTITLED_CHARS: 100,
  /** How far back what a row replaced is walked to find when its fact was first learned. */
  FACT_CLOCK_DEPTH: 3,
  /** "Since the last night" (WF1): a few items, titles only. Three is what a cold reader takes in; more is a list. */
  NEWS_SHOWN: 3,
  /** How strong a memory has to be to be news: salience at birth or a feeling this strong. Dana's launch was 0.85 and felt 0.9, the surgery news 0.75; her everyday notes 0.4–0.5. */
  NEWS_FLOOR: 0.6,
  /** A title sharing this much of its words with a stronger one already listed says it again. */
  NEWS_ECHO: 0.6,
  /** Rows read: past a day's notes, a bound on the read. */
  NEWS_READ: 200,
  /** The newest dreams and reflections read to find the last night. */
  NEWS_NIGHTS_READ: 7,
  /** No further back than this, however long ago the last night was: a week away is not one night's news. */
  NEWS_MAX_DAYS: 7,
  /** The shortest word the news and happened reads count: shorter ones are "a", "of", "to". */
  WORD_MIN: 3,
  /** A dated item has happened when a newer done memory shares at least this many of its words... */
  HAPPENED_SHARED: 2,
  /** ...and every word of its head, or with no head this share of its words. */
  HAPPENED_SHARE: 0.5,
  /** Done rows read after a dated item to find one saying it happened. */
  HAPPENED_READ: 200,
  /** How many days before its day a dated item can be done (the shop launched one day early); an earlier done row is another visit of the same name (review of #734). */
  HAPPENED_EARLY_DAYS: 1,
  /** A lead that waits on the owner, at the top of this many wakes since its last revision with no reply since, sinks below the others until revised (review 3 of #792; the case behind it led three sessions). One that doesn't wait on the owner never sinks by count. */
  LEAD_SHOWN_SINK: 2,
  /** Sessions kept per handoff in that record: past the threshold, a few more say nothing new. */
  LEAD_SHOWN_KEPT: 8,
  /** A closing-line sentence and a page sentence naming the same day and sharing this many content words tell one moment (review of #792: the paraphrase shared a date and a few key words). */
  MOMENT_SHARED_WORDS: 3,
  /** The same, for a day's-end sentence naming no day of its own, read as about the day it tells (2026-12-04, review of #951): told ones shared 4–7 words with the page, the borderline over-drop 3. */
  MOMENT_SHARED_WORDS_ASSUMED: 4,
  /** The most days a month has, for reading `MM-DD` in prose. */
  MONTH_DAYS_MAX: 31,
  /** A handoff this old that nothing written since refers to (by its id) is no longer listed in the wake; still under recall "handoffs" for its life (WK3: ten-day-old ones were still listed). A week: a seat that stops for a weekend is still listed on Monday. */
  HANDOFF_LISTED_MS: 7 * 24 * 60 * 60_000,
  /** "Set down from my page last night" (PG1): lines named before "and N more". Two is a glance; the rest are behind recall "set down". */
  SET_DOWN_SHOWN: 2,
  /** A set-down line in the wake: this many characters, then "…" (the line is whole behind the door). */
  SET_DOWN_LINE_CHARS: 140,
  /**
   * WAITING ON THE OWNER (SO1 step 4, revised; Mike 11-07, lightly held): the lived days to wait after each
   * unanswered raise, in order: 3, then 7, then 14, then the item parks (still under recall "still open"). So
   * three raises at most per version of the item; a revision starts the chain again. Unmeasured defaults.
   */
  OWNER_RAISE_STEPS: [3, 7, 14],
  /**
   * The session-start mention comes at most once a week per item, store-wide (every session, every folder),
   * under the same backoff: the next mention waits the larger of the step and this. So at session start alone
   * the steps read 7, 7, 14, then parked; a turn that touches the item (the relevance lane, `owedForTurn`) uses the
   * steps without this floor, so there the 3-day step is real. One record and latch for both. Lived days.
   */
  OWNER_MENTION_EVERY: 7,
  /**
   * A turn touches an item waiting on the owner (SO1 step 4's relevance lane) when the turn's content words take in at
   * least this many of the item's (its title and what settles it; the owner's name and "the owner" aside). Two: one word
   * ("glaze") is a passing mention; two ("kiln shelf") name the subject. Unmeasured.
   */
  OWNER_TURN_SHARED: 2,
  /**
   * ...and those shared words weigh this much together, each at recall's own cue weight (IDF from the store's
   * document frequency × the everyday factor), so a word most memories hold counts about nothing (round 3 of #796:
   * two plain shared words fired on 8 of 42 real turns, 3 of them wrong).
   */
  OWNER_TURN_WEIGHT: 4,
  /**
   * A shared word counts only at this weight or more: about 1.5 is a word in under a tenth of the store's memories
   * and not an everyday one. Set on the round-3 replay of 42 real turns (a copy of the owner's store): "step", "test",
   * "still", "night" (1.1–1.7) were what the wrong matches shared; the right ones shared a rare subject word.
   */
  OWNER_TURN_WORD_FLOOR: 1.5,
  /**
   * ...and one of them is a SUBJECT word: weighing at least this, or one the embedder's word table holds no whole-word
   * row for (a name, a tool, jargon). Round 4 of #796: common verbs clear the floor ("want" 1.8, "talk" 2.4, "ready"
   * 2.7), and two of them raised an item that happened to say them; a song's name (5.8) or "npm" (2.3, no row) is a
   * subject. The table is loaded on the owner's store (the config's default embedder): its ramp
   * (`EVERYDAY_NORM_LOW`/`HIGH`) discounts only function words, by design, so it can't do this alone.
   */
  OWNER_TURN_SUBJECT: 3,
  /** A turn with fewer content words than this doesn't look ("goodnight" pays nothing). */
  OWNER_TURN_MIN_WORDS: 3,
  /** Folders whose owed-item list (with its weighed words) is cached in meta, per lived day; the oldest go. */
  OWNER_ITEMS_KEPT: 8,
  /** Raise chains kept in the record (`owner-waits.ts`): the oldest past this go, which only lets one be raised again. */
  OWNER_RAISES_KEPT: 400,
  /** How far back this folder's memories are read for what an owed item is ranked against (relevance, SO1 step 4): a week of work here. */
  OWNER_CONTEXT_MS: 7 * 24 * 60 * 60_000,
  /** The largest element count and byte count the frame is sized for, so a digit's growth can't pass the ceiling. */
  FRAME_ELEMENTS: 9_999,
  FRAME_BYTES: 99_999,
} as const;

/**
 * WHAT THE PAGE SETS DOWN (PG1, 2026-11-09; Mike 11-07, lightly held): the
 * limits of the sentence diff a nightly page write is checked by
 * (`self/set-down.ts`), and of the set-downs the night is shown again. A share
 * is of the gone sentence's content words (stemmed, function words aside)
 * found in the new page's sentences. UNMEASURED DEFAULTS: set on hand-built
 * page pairs (`test/self-set-down.test.ts`), not on the owner's pages. The
 * check is `tools/set-down-diff.ts` on page v66 (10-30) against the 11-01
 * page, read against Mike's 11-07 judgement of Fable's list (about five gone,
 * three folded, one retired).
 */
export const SET_DOWN_LIMITS = {
  /** Gone word for word but this share of its words in one new sentence (or two side by side): reworded, kept, not a set-down. */
  NEAR_SHARE: 0.7,
  /** New sentences read together for "reworded": a sentence split in two is still the sentence. */
  NEAR_WINDOW: 2,
  /** For `tools/set-down-diff.ts`'s report only since the review of #789: a writer's "folded" is trusted, not checked. */
  FOLD_SHARE: 0.5,
  /** New sentences read together when judging a line no one accounted for as clearly gone: a story carries a rule over a few sentences. */
  FOLD_WINDOW: 3,
  /** Not accounted for by the writer, and gone: quoted by the wake only when at most this share of its words is anywhere in a run of `FOLD_WINDOW` new sentences; above it, a quiet "maybe reworded" memory. Low on purpose: on the owner's history true folds scored 0.36–0.38 and true drops 0.38–0.40 (review of #789), so the engine quotes only the plain ones. 0.15, not 0.3: at 0.3, a sentence the next page reworded with almost no words in common (0.29) was quoted as gone. */
  GONE_SHARE: 0.15,
  /** A new sentence of at least this many content words, all inside a gone one, is that sentence trimmed (to a clause, a word dropped). */
  CONTAIN_MIN: 2,
  /** A clause of a gone line (split at ; : — ( ) and ", ") with this share of its words in one new sentence or two: the line is not clearly gone (a three-word clause kept as two of its words, 2 of 3). */
  CLAUSE_SHARE: 0.6,
  /** An anchor: a stemmed word at least this long that only this line carried on the old page; found anywhere on the new page, the line is not clearly gone. */
  ANCHOR_MIN: 4,
  /** The writer's folded/reworded claims kept on one write's event for audit (line and why); past it, counted. A page has ~40 sentences; a rewrite rarely keeps more than this by its word. */
  AUDIT_MAX: 20,
  /** A writer's why, at most this many characters (cut at a word, "…"). */
  WHY_CHARS: 200,
  /** The shortest word counted: "a", "of" and "to" carry nothing. */
  WORD_MIN,
  /** Most set-down memories one write makes one by one: past it, the rest go into ONE memory with every line in full (a page rewritten from nothing is not forty memories). */
  MAX_PER_WRITE: 12,
  /** Set-down memories read when looking for one life touched since, or one a write brought back: the newest this many. */
  SCAN: 200,
  /** Set-downs the night's page writers are shown again, touched since: a few, newest touch first. */
  BACK_SHOWN: 5,
  /** New memories read after a set-down to find one restating it. */
  RESTATED_READ: 200,
  /** A set-down line in a memory's title: this many characters, whole words, then "…". The body keeps it whole. */
  TITLE_CHARS: 120,
  /** recall "set down": the newest this many. */
  LISTED: 50,
} as const;

/**
 * THE PAGE'S STORIES (PS1, 2026-11-09, `stories.ts`; lightly held): the
 * numbers behind what day's end is shown when it may write a story.
 */
export const PAGE_STORY_LIMITS = {
  /**
   * A HEAD START, NOT A FILTER: added to the strength of a memory marked
   * about me or us when day's end orders the day's memories (own-form stores
   * only), so a work-heavy day does not crowd them out of its dozen. Only the
   * order moves; the memory's physics is untouched. Measured on the owner's
   * real days (review of #791, 19 days): a day's strengths do NOT sit close
   * (median ~0.2, the 12th strongest ~0.6; me/us median 0.49 vs work 0.19).
   * Me/us in the shown dozen: 5.2/12 with none, 7.6/12 at 0.05 (1 day all
   * me/us), 9.5/12 at 0.15 (5 days all me/us). So 0.05: a nudge, not a takeover.
   * CAL; read the page's story kinds ~10 nights after install.
   */
  HEAD_START: 0.05,
  /** Memories nominated as a story during the day shown first to day's end, at most this many (the rest take their ordinary place). */
  NOMINATED_FIRST: 5,
  /** A skill memory a set-down practice moves into: its words at most this many characters (cut at a word, "…"). */
  SKILL_CHARS: 600,
} as const;

export function withTunables(overrides: Partial<SelfTunables>): SelfTunables {
  return { ...SELF_TUNABLES, ...overrides };
}
