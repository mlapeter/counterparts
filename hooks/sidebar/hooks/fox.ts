/**
 * The fox at the top of the sidebar (2026-10-12): which way this surface
 * draws it, what it does when, and each frame in that way. Pure: no `$`, no
 * engine. The timer that drives it lives in `register.tsx`.
 *
 * ONE DESIGN, FOUR WAYS TO DRAW IT. The art (`fox-art.ts`, the art agent's
 * data module, and the PNGs in `../art/fox/`, built from its export by
 * `tools/fox-art/build.ts`) holds every frame three times over, and the
 * moments and schedule once:
 *
 * - `image`: an `Image` of the PNG file, which the terminal reads itself
 *   (`{ file, format: 'png' }`), where the terminal draws pictures
 *   (kitty, Ghostty). Elsewhere an Image draws its alt text, dim, so `auto`
 *   tries it first and a blit refused because the Image draws its alt drops
 *   to `fine` or `basic` for the session (register.tsx).
 * - `fine`: sextants (U+1FB00, 2 x 3 pixels a cell, two colours a cell), where a
 *   picture can't show and the font has them (iTerm2, WezTerm, VS Code, Ghostty, kitty).
 *   A `Raster` takes only BMP code points and sextants are not BMP, so this
 *   tier is rows of `Text` runs, and a frame change is a redraw of the pane.
 * - `basic`: half-blocks (`▀`, two pixels a cell) on a `Raster`, everywhere
 *   else (Apple Terminal, tmux, anything unknown). A frame change is a blit.
 * - `svg`: the desktop app (no Raster, no Image): an `Svg` of rects from the
 *   half-block pixels, with the PNG frame over them as a data URI (the rects
 *   are what shows if the surface drops the image, or the file can't be read);
 *   the hooks module reads each PNG's bytes once (`$.fs.read`) and keeps them.
 *
 * `/counterparts avatar detail auto|images|fine|basic` overrides the choice.
 */

import { encodeCells } from './cells'
import { FOX_FINAL } from './fox-art'
import { FOX_NATIVE } from './fox-art-native'
import { SEXTANT_FRAMES } from './fox-art-sextant'

/** The art, its sextant frames joined back in (they live in a module of their own: fox-art-sextant.ts). */
const ART = { ...FOX_FINAL, sextant: { ...FOX_FINAL.sextant, frames: SEXTANT_FRAMES } }

/** A Raster cell's colour that means the terminal's own default (RasterProps). */
const DEFAULT_COLOR = 0x01000000

// ── which way to draw it ────────────────────────────────────────────────────

/** `svg`: the desktop and the other remote surfaces, drawn as an Svg (`fox-svg.ts`). */
export type FoxTier = 'image' | 'fine' | 'basic' | 'svg'

/** The person's override (`$.store` `avatarDetail`): `auto` tries a picture and lets the engine say. */
export type FoxDetail = 'auto' | 'images' | 'fine' | 'basic'

export function normDetail(v: unknown): FoxDetail {
  return v === 'images' || v === 'fine' || v === 'basic' ? v : 'auto'
}

/**
 * The environment variables the fallback reads, once at session start: which
 * terminals' fonts draw sextants. Pictures need none (the engine says); these
 * four only choose sextants over half-blocks where a picture can't show
 * (Mike, 2026-10-15: the best fox each terminal can draw).
 */
export const TIER_ENV = ['TERM_PROGRAM', 'TERM', 'KITTY_WINDOW_ID', 'WEZTERM_EXECUTABLE'] as const

export type TierEnv = {
  TERM_PROGRAM?: string
  TERM?: string
  KITTY_WINDOW_ID?: string
  WEZTERM_EXECUTABLE?: string
}

const present = (v: string | undefined): boolean => v !== undefined && v !== ''

/** Whether this terminal's font has sextants: the ones known to draw them. */
export function sextantsLikely(env: TierEnv): boolean {
  const p = env.TERM_PROGRAM ?? ''
  if (p === 'iTerm.app' || p === 'WezTerm' || p === 'vscode' || p === 'ghostty') return true
  return env.TERM === 'xterm-kitty' || env.TERM === 'xterm-ghostty' || present(env.KITTY_WINDOW_ID) || present(env.WEZTERM_EXECUTABLE)
}

/**
 * The tier for a drawing: the desktop and the other remote surfaces draw the
 * Svg (`fox-svg.ts`, a file of its own); a terminal, the override or else a
 * picture first. Whether pictures show is not guessed: the engine
 * draws an `Image`'s pixels where the terminal can and its alt elsewhere, and
 * says so by refusing the blit. `noImages`: an Image here drew its alt, so
 * `auto` draws the next best: sextants where the terminal's font is known to
 * have them (`sextantsLikely`), else half-blocks, which every terminal draws.
 * `hasPngs` false (no PNG folder found): never a picture, whatever was asked.
 */
export function pickTier(surface: string, detail: FoxDetail, env: TierEnv = {}, noImages = false, hasPngs = true): FoxTier {
  if (surface !== 'terminal') return 'svg'
  if (detail === 'images' && hasPngs) return 'image'
  if (detail === 'fine') return 'fine'
  if (detail === 'basic') return 'basic'
  if (detail === 'auto' && !noImages && hasPngs) return 'image'
  return sextantsLikely(env) ? 'fine' : 'basic'
}

// ── the stage's footprint ───────────────────────────────────────────────────

/** The stage is the pane's body width, edge to edge. */
export const STAGE_COLS = 34

/** Below this many pane rows the stage would crowd the body out: the plain header instead. */
export const STAGE_MIN_PANE_ROWS = 30

/** The Image's box in cells: the PNG's aspect at a cell twice as tall as wide, about the sextant fox's footprint. */
export const IMAGE_COLS = 30
export const IMAGE_ROWS = 16

/** Rows the stage takes in a tier. */
export function stageRows(tier: FoxTier): number {
  if (tier === 'basic') return Math.ceil(ART.half.box[1] / 2)
  if (tier === 'fine') return ART.sextant.rows
  if (tier === 'image') return IMAGE_ROWS
  return 0 // the Svg sizes itself; the desktop counts no rows
}

/** Where the fox's box starts on the 34-column stage: centred with room for the effects beside its head. */
export const HALF_X0 = 1
export const FINE_X0 = 2
export const IMAGE_X0 = 2

// ── what it does when ───────────────────────────────────────────────────────

export type FxRef = readonly [name: string, place: string]
export type Step = { frame: string; ms: number; fx: readonly FxRef[]; moment: string }

type Moment = readonly (readonly [string, number, ...FxRef[]])[]
const MOMENTS = ART.moments as unknown as Readonly<Record<string, Moment>>
const SCHEDULE = ART.schedule

/**
 * The working pose (2026-10-20, an experiment): while Claude works on a turn
 * he sits alert (`perk`'s face: eyes wide, an ear up) and keeps moving, from
 * existing frames only: short holds (WORK.holdMs) each ending in a wag of the
 * whole tail (most often), the tail tip, an ear or a glance. Never a yawn, a
 * drowsy blink, a lie-down or a nap. Its own moments live here, not in the
 * art's data module; each frame is one every tier draws.
 */
const WORK_MOMENTS: Readonly<Record<string, Moment>> = {
  workWag: [['tail1', 220], ['tail2', 300], ['tail1', 220], ['tail2', 300], ['tail1', 220]],
  workGlance: [['lookL', 900], ['perk', 300], ['lookR', 900]],
}

export const WORK = {
  /** A hold of the alert face before each moment: shorter than idle's 4–9 s. */
  holdMs: [1500, 3500],
  /** The moments he draws from while working: the tail most. */
  weights: { workWag: 4, tailSmall: 2, ear: 2, workGlance: 1.5 } as Readonly<Record<string, number>>,
  /** A prompt that never became a turn (no turn.start, no main-loop call) stops being work after this. */
  askMs: 30000,
  /** A turn whose end was never heard stops being work after this long with nothing happening and no call running. */
  quietMs: 10 * 60000,
  /**
   * Work that ran at least this long ends in `content` (a long blink, the slow pleased opening, the tail tip's
   * flick, about 2.2 s); a quicker exchange ends in the plain blink (`bridge`), so back-and-forth stays quiet.
   */
  contentAfterMs: 10000,
  /**
   * Work that starts again this soon after it ended is the same stretch: a background agent's end is followed at
   * once by the main loop's turn reading its report (a task notification), and that turn's end should still read as
   * the end of the whole stretch.
   */
  resumeMs: 5000,
} as const

/**
 * The variants of `note` and `came` (round 9 batch 2), each with its weight (the art's `variants`): one plays per save or
 * recall, never the same one twice running (`pickVariant`). A variant's steps carry its base moment's name (`note`,
 * `came`), so everything keyed on a moment's name (REAL, HELD, the after-tilt `came`, the hops' bookkeeping) treats it
 * as the moment it stands in for.
 */
const VARIANTS = ART.variants as unknown as Readonly<Record<'note' | 'came', Readonly<Record<string, number>>>>

/**
 * Sleep and lying down (round 9 batch 4, the art's `sleep`): each nap pass is drawn by `napWeights` and each dream pass
 * by `dreamWeights` (a twitch of the paw or the ear now and then: `napPaw`, `napEar`, `dreamPaw`, `dreamEar`, whole
 * passes of the same length with the twitch inside), and with probability `circleP` he gets comfortable first
 * (`circleIn`: up tall, a look back at his tail, the tail sweeping) in place of the plain `lieIn`. Like note's and came's,
 * these variants carry their base moment's name (`nap`, `dream`, `lieIn`), so HELD and everything else keyed on a
 * moment's name treat them as the moment they stand in for.
 */
export const SLEEP = ART.sleep as unknown as {
  readonly napWeights: Readonly<Record<string, number>>
  readonly dreamWeights: Readonly<Record<string, number>>
  readonly circleP: number
}

const VARIANT_OF: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(VARIANTS).flatMap(([base, w]) => Object.keys(w).map(v => [v, base]))),
  ...Object.fromEntries(Object.keys(SLEEP.napWeights).map(v => [v, 'nap'])),
  ...Object.fromEntries(Object.keys(SLEEP.dreamWeights).map(v => [v, 'dream'])),
  circleIn: 'lieIn',
}

export function momentSteps(name: string): Step[] {
  const k = name.startsWith('oversee') ? KITS.overseeStretch : 1
  const moment = VARIANT_OF[name] ?? name
  return (WORK_MOMENTS[name] ?? MOMENTS[name] ?? []).map(([frame, ms, ...fx]) => ({ frame, ms: Math.round(ms * k), fx, moment }))
}

/** A frame and its effects, as one key: what is on screen. */
export function stepKey(s: Pick<Step, 'frame' | 'fx'>): string {
  return [s.frame, ...s.fx.map(f => f[0])].join('+')
}

/**
 * The schedule (round 6's design, the art's `schedule`; round 8's polish,
 * Mike 2026-10-13): a still hold of 4–9 s, then one small moment at random by
 * weight (a blink, the tail tip's flick, an ear, a glance; rarely the whole
 * tail or a yawn). The first hold after the fox appears is short and ends in
 * the tail tip's flick. After 45 s with nothing happening (no prompt, no tool
 * call begun, ended or still running: 2026-10-20) he lies down (the
 * loaf: `lieIn`, the pose changing behind shut eyes), keeps small moments
 * lying (`lieWeights`), and at 2 min settles into a nap from there
 * (`lieNapIn`), which a prompt (or anything real) wakes. The real-state
 * moments: `came` (something came to mind), `note` (a save), `hello` (the
 * first meeting) and `dream` (while a dream runs, until it ends); each gets
 * him up first. A hold is one still frame: no breathing in between (the
 * owner's round 2: calmer).
 *
 * While Claude works on a turn (2026-10-20, an experiment) he rests in
 * `work` instead of sitting idle: the alert face, short holds, the tail going
 * (WORK). A moment still plays over it and returns to it; a dream still holds
 * the stage until it ends. The turn ends and he relaxes, behind a blink, and
 * the idle clock starts there.
 */
export type Director = {
  /** `wrap`: settled in at the session's end (`settleIn`), holding `tailWrap` until someone is there again (SESSION). */
  mode: 'idle' | 'lie' | 'nap' | 'dream' | 'work' | 'wrap'
  queue: Step[]
  cur: Step
  /** When `cur` ends. */
  until: number
  /** When `cur` itself ends, before steps showing the same thing were joined to it (`until` may be later). */
  stepEnd: number
  /**
   * Claude's turn, apart from what is on screen (a dream or a moment may hold the stage meanwhile):
   * `asked` a prompt was sent, `open` a main-loop turn began (or a main-loop call ran), `none` it ended.
   * While it is not `none` he rests in `work`, not `idle`.
   */
  turn: 'none' | 'asked' | 'open'
  /** The turn's last sign of life: the prompt, its start, a model request (`step`), a call beginning or ending. */
  turnAt: number
  /** When a turn's end was last heard: from then on only a turn's start (or a prompt) opens one. */
  endAt: number
  idleSince: number
  napSince: number
  dreamSince: number
  /** The first hold is still to come: a short one, then the tail tip's flick. */
  fresh: boolean
  /** Tool calls running now (`busy` in, `busyEnd` out): while any runs, he never lies down. */
  busy: number
  /** When the count last went up from none: a count left up BUSY_MAX_MS from there is dropped (an end never heard). */
  busySince: number
  /** When the last save's notepad began: another save inside NOTE_SPAN_MS writes no second time. */
  noteAt: number
  /** When the last save was heard, written on the notepad or folded into one already running: its rows are older. */
  saveAt: number
  /**
   * The agents running now (subagents, background or not, and teammates mid-turn), by id, each with its last sign
   * of life: what `$.agent.list()` says runs (`agents`), kept alive by its loop's model requests and calls
   * (`agentLife`). While any runs he is at work, whether or not the main turn is.
   */
  agents: Map<string, number>
  /**
   * Agents that stopped counting while the list may still name them: expired (silent WORK.quietMs) or whose turn's
   * end was heard. A list read does not count them again; a sign of life from one (its next model request, call or
   * turn) does. Gone from the list, they are forgotten.
   */
  quietAgents: Set<string>
  /** When work last began: how long it ran decides how it ends (WORK.contentAfterMs). */
  workSince: number
  /** When work last ended: work starting again inside WORK.resumeMs keeps its `workSince`. */
  workEndAt: number
  /** When `content` last played: once a stretch of work (one already played since `workSince` is not played again). */
  contentAt: number
  /**
   * The kits (agent sprites) the stage has announced: kitIn played up to this many, kitBack down from it. The running
   * count (capped at KITS.max) is what it follows; while it is above none he oversees them (`oversee<n>`) at work.
   * None outside work (a dream, sitting): kits shown again after one hop in again.
   */
  kits: number
  /** Where in the oversee loop the next plan picks up: it is planned a few steps at a time, so an expiry is seen soon. */
  overseeAt: number
  /** A mechanism moment heard while another moment held the stage: it plays when that ends, unless MECH.staleMs old by then. */
  pending: { moment: MechMoment | FeelMoment; at: number } | null
  /** When each mechanism moment last began (MECH.cooldownMs), and when any last began (MECH.burstMs). */
  mechAt: Partial<Record<MechMoment, number>>
  mechLast: number
  /** When a feeling last began (FEEL.cooldownMs). */
  feelAt: number
  /** The variant of `note` and of `came` played last: the next one is another. */
  lastVariant: { note: string | null; came: string | null }
  /** When the main turn last began (from none: a prompt, its start, a main-loop call opening it): FOCUS counts from here. */
  turnSince: number
  /** The focus face has come in this turn (`focusIn` played): the work schedule holds `focus` from here, no second focusIn. */
  focused: boolean
  /** The last sign of someone there or something running: a prompt, a turn, a call, a model request, an agent's life. */
  lifeAt: number
  /** When sniffAir and shakeOff last began (SESSION's cooldowns). */
  sniffAt: number
  shakeAt: number
  /** The session_end tool call ran in this turn: its end plays `settleIn` in place of content (SESSION). */
  bye: boolean
  /** Settled in: where he rests when no turn or agent runs (`restMode` says `wrap`) until someone is there again. */
  wrap: boolean
  /** When an agent's end was last heard: a main turn starting soon after reads its report (SESSION.reportTurnMs). */
  agentEndAt: number
  /**
   * The cooldown clocks a moment set as it began, each with the value it replaced: a moment cut before it played out
   * (a save or a recall replaces the queue, a dream begins) gives them back (`refundCut`), so it spends nothing.
   */
  coolPrev: Partial<Record<string, readonly (readonly [CoolKey, number])[]>>
}

/** A cooldown clock: a mechanism moment's, the feelings', sniffAir's or shakeOff's. */
type CoolKey = MechMoment | 'feel' | 'sniff' | 'shake' | 'burst'

const STILL: Step = { frame: 'idle', ms: 0, fx: [], moment: 'rest' }
const STILL_LIE: Step = { frame: 'lie0', ms: 0, fx: [], moment: 'lieRest' }
const STILL_WORK: Step = { frame: 'perk', ms: 0, fx: [], moment: 'work' }
/** A long turn's rest face (FOCUS): `focus`, ears forward, a flat brow. Its moment is the work schedule's own. */
const STILL_FOCUS: Step = { frame: 'focus', ms: 0, fx: [], moment: 'focus' }
/** Settled in at the session's end: the tail wrapped round his feet (SESSION). */
const STILL_WRAP: Step = { frame: 'tailWrap', ms: 0, fx: [], moment: 'wrapRest' }

/**
 * The kits (round 9 batch 1, 2026-12-01): while agents run he oversees one small fox per agent at his feet, up to
 * three (`oversee1..3`, looped like `dream`, in place of the plain work face). An agent starting: its kit hops out
 * (`kitIn<n>`, n the new count); one ending: it hops back (`kitBack<n>`, n the count before) and he perks. The main
 * turn alone, no agents, keeps the plain work face. The kits exist only inside these moments (prebuilt PNGs), so a
 * moment of another kind (a save, something coming to mind) shows him without them and then he oversees again.
 */
export const KITS = {
  max: 3,
  /**
   * The oversee loops' holds, stretched (coordinator, 12-01): the art's 320 ms steps changed the picture about three
   * times a second, each a full redraw in the sextant and desktop tiers, for as long as agents run (many minutes).
   * Stretched, it changes no faster than the plain work pose (about 1.2 a second); every frame is kept.
   */
  overseeStretch: 2.7,
} as const

/** The memory mechanisms' moments, heard on the status poll (`feed.ts#mechMoments`). */
export type MechMoment = 'reminded' | 'linked' | 'letGo' | 'weighed' | 'settled' | 'weighSettle' | 'merged' | 'becameCore'

const MECH_MOMENTS: readonly MechMoment[] = ['reminded', 'linked', 'letGo', 'weighed', 'settled', 'weighSettle', 'merged', 'becameCore']

/**
 * The mechanism moments (round 9 batch 1 and 3): `reminded` (a reminder came due), `linked` (memories linked), `letGo`
 * (forgetting, calm); batch 3's `weighed` (a contradiction noticed or a revision weighed: thought dots, a glance between
 * two points), `settled` (one settled: a green check), `weighSettle` (both heard in one poll: the dots, then the check),
 * `merged` (memories merged: two paper notes patted into one) and `becameCore` (a memory became core: a gold star on
 * his chest). Rows arrive in bursts, so one poll plays at most one, the highest `rank`; one heard within `burstMs` of the
 * last one beginning is the same burst and plays nothing, except a settled within `settleAfterWeighMs` of a weighed
 * beginning (the "…" then the "✓": it waits for weighed to end, then plays). One heard while another moment holds the
 * stage (hello, a dream, a save, a get-up, the kits hopping) waits for it in one slot (a higher rank replaces a lower; a
 * settled meeting a weighed waiting there makes it weighSettle), and is dropped if it would start more than `staleMs`
 * after it was heard. `cooldownMs`: each at most once in that long (Mike's counts, 2026-12-01: forgetting 91 a day,
 * association 52, consolidation 19, reconsolidation and interference about 12 each, prospective 7); reminded and
 * becameCore have none. weighSettle is a weighed and a settled: it begins (and is held by) both their clocks, and with
 * one of them cooling it plays the other alone. Napping or settled in, only `wakes` get him up: the rest are dropped.
 */
export const MECH = {
  rank: { reminded: 3, becameCore: 2.6, settled: 2.2, weighSettle: 2.2, linked: 2, merged: 1.6, weighed: 1.3, letGo: 1 } as Readonly<Record<MechMoment, number>>,
  burstMs: 30000,
  staleMs: 20000,
  cooldownMs: { letGo: 10 * 60000, linked: 10 * 60000, merged: 10 * 60000, weighed: 5 * 60000, settled: 5 * 60000 } as Readonly<Partial<Record<MechMoment, number>>>,
  settleAfterWeighMs: 60000,
  wakes: ['reminded', 'becameCore'] as readonly MechMoment[],
} as const

/** The cooldown clocks a mechanism moment begins and is held by: weighSettle is a weighed and a settled. */
function mechClocks(m: MechMoment): readonly MechMoment[] {
  return m === 'weighSettle' ? ['weighed', 'settled'] : [m]
}

/** Whether a mechanism moment's own clock (one of its clocks) is still cooling. */
function mechCooling(d: Director, m: MechMoment, now: number): boolean {
  const ms = MECH.cooldownMs[m]
  return ms !== undefined && now - (d.mechAt[m] ?? -Infinity) < ms
}

/**
 * What a mechanism moment heard now may play, its cooldowns considered, or null: weighSettle with the settled clock
 * cooling plays weighed alone, with the weighed clock cooling settled alone, with both nothing.
 */
function uncooled(d: Director, m: MechMoment, now: number): MechMoment | null {
  if (m !== 'weighSettle') return mechCooling(d, m, now) ? null : m
  const w = !mechCooling(d, 'weighed', now), st = !mechCooling(d, 'settled', now)
  return w && st ? 'weighSettle' : w ? 'weighed' : st ? 'settled' : null
}

export function isMechMoment(v: string): v is MechMoment {
  return (MECH_MOMENTS as readonly string[]).includes(v)
}

/**
 * The session's moments (round 9 batch 3), and how they pace:
 * - `sniffAir`: a web search or fetch begins in the main loop, at work: nose up, two sniffs of the air. At most once in
 *   `sniffAirCooldownMs`; one while something holds the stage is dropped (stale news), and spends nothing.
 * - `shakeOff`: a main-loop tool call ends in an error (not a refusal by the person): ears flat, a quick shake. At most
 *   once in `shakeOffCooldownMs`; dropped likewise when held.
 * - `welcome`: a prompt after `welcomeAfterMs` with no prompt, turn, call or agent life: a stretch and a hello in place
 *   of the tilt (`welcomeNap` from the nap, in place of the nap's own get-up; from lying, he sits up first).
 * - `settleIn`: the session_end tool call marks its turn, and that turn's end plays settleIn (the tail wrapped round his
 *   feet) in place of content; so does a /clear (`session.end` with `clear`: the pane outlasts it). He then holds
 *   `tailWrap`: what the rest of that turn does (its steps, calls and end), a slash command, the poll's rows do not
 *   unwrap him, nor do background agents ending and the turn reading their report (one starting within
 *   `reportTurnMs` of an agent's end). A prompt, any other turn (a slash command running the model, a /loop, a peer's
 *   message), an agent starting, a save, something coming to mind or hello does: `settleOut` first. Napping's rule holds settled in too: only MECH.wakes get him up; feelings are skipped.
 */
export const SESSION = {
  sniffAirCooldownMs: 2 * 60000,
  shakeOffCooldownMs: 3 * 60000,
  welcomeAfterMs: 20 * 60000,
  /**
   * Settled in, a main turn starting gets him up (a slash command or skill running the model, a /loop, a message from
   * a peer or the SDK: he is not curled up while visibly working), except one starting within this long of an agent's
   * end: that is the main loop reading the agent's report (a task notification), and he stays wrapped.
   */
  reportTurnMs: 10000,
} as const

/**
 * A long turn's rest face (round 9 batch 3): once the main turn has run `afterMs`, the work schedule holds `focus` (ears
 * forward, a flat brow) instead of `perk`, `focusIn` once on the change, and draws `weights` (the tail tip, a slow
 * blink; no wag, no glance) after holds of `holdMs`: calmer and steadier. The kits' oversee loop (agents running) wins:
 * it keeps its own faces. Work's end ends it as ever.
 */
export const FOCUS = {
  afterMs: 2 * 60000,
  holdMs: [3000, 7000],
  weights: { focusTail: 3, focusBlink: 2 } as Readonly<Record<string, number>>,
} as const

/** The feelings' moments (round 9 batch 2), one per family. */
export type FeelMoment = 'feelJoy' | 'feelProud' | 'feelWarm' | 'feelCalm' | 'feelCurious' | 'feelSad' | 'feelUneasy' | 'feelAngry'

/**
 * The feelings (round 9 batch 2): a memory saved or brought to mind with a feeling (`felt` on a `gate.deposit` or
 * `recall.decision` row, heard on the status poll, `feed.ts#feltWords`) plays its family's moment. Paced like the
 * mechanism moments, more sparingly: one a poll, at most one in `cooldownMs` (counted from when one begins; one
 * dropped spends nothing). One heard while a moment holds the stage takes the shared slot only if it is free (a
 * mechanism moment outranks every feeling and replaces it there), and is dropped `staleMs` after it was heard. Lying
 * down or napping it is skipped: the art has no lying feelings, and a feeling is not worth getting up for.
 */
export const FEEL = {
  cooldownMs: 3 * 60000,
  staleMs: 20000,
} as const

const FEELINGS = ART.feelings as unknown as {
  familyMoment: Readonly<Record<string, FeelMoment>>
  words: Readonly<Record<string, readonly string[]>>
  aliases: Readonly<Record<string, string>>
}

/** Each wheel word's family's moment: the art's table, read once. */
const FEEL_OF: ReadonlyMap<string, FeelMoment> = new Map(
  Object.entries(FEELINGS.words).flatMap(([family, words]) => {
    const m = FEELINGS.familyMoment[family]
    return m === undefined ? [] : words.map((w): [string, FeelMoment] => [w, m])
  }),
)

const FEEL_MOMENTS: ReadonlySet<string> = new Set(Object.values(FEELINGS.familyMoment))

export function isFeelMoment(v: string): v is FeelMoment {
  return FEEL_MOMENTS.has(v)
}

/**
 * A feeling word's moment, or null (off the wheel: nothing plays). As the wheel reads a word: case and outer spaces
 * ignored, an alias as its word, a first-wheel qualified key (`fear.insecure`) by its word.
 */
export function feelingOf(word: string): FeelMoment | null {
  const raw = word.trim().toLowerCase()
  const direct = FEEL_OF.get(raw) ?? FEEL_OF.get(FEELINGS.aliases[raw] ?? '')
  if (direct !== undefined) return direct
  const dot = raw.indexOf('.')
  return dot > 0 ? (FEEL_OF.get(raw.slice(dot + 1)) ?? null) : null
}

/** Of a poll's rows' first feeling words (newest first), the moment of the newest one on the wheel, or null. */
export function topFeeling(words: readonly string[]): FeelMoment | null {
  for (const w of words) {
    const m = feelingOf(w)
    if (m !== null) return m
  }
  return null
}

/** A pending moment's rank in the shared slot: every mechanism moment above every feeling. */
function slotRank(m: MechMoment | FeelMoment): number {
  return isMechMoment(m) ? MECH.rank[m] : 0
}

/** The highest-ranked of the moments a poll heard, or null. */
export function topMech(ms: readonly MechMoment[]): MechMoment | null {
  let best: MechMoment | null = null
  for (const m of ms) if (best === null || MECH.rank[m] > MECH.rank[best]) best = m
  return best
}

/** Steps of the oversee loop planned at once. */
const OVERSEE_CHUNK = 3

const KIT_MOMENT = /^(oversee|kitIn|kitBack)[1-3]$/
const isKitMoment = (m: string): boolean => KIT_MOMENT.test(m)

/** What the work schedule plans: the hold and the moments it draws from (the kits' loop among them). */
const WORK_PLANNED = new Set(['work', ...Object.keys(WORK.weights), 'oversee1', 'oversee2', 'oversee3', 'focus', 'focusIn', ...Object.keys(FOCUS.weights)])

/**
 * Moments of what really happened, and the get-ups before them: a change between working and resting
 * lets these play out. The schedule's own (a hold, a blink, the tail) are cut, behind a blink.
 */
const REAL = new Set(['came', 'cameLie', 'note', 'hello', 'napOut', 'lieOut', 'bridge', 'kitIn1', 'kitIn2', 'kitIn3', 'kitBack1', 'kitBack2', 'kitBack3', ...MECH_MOMENTS, ...FEEL_MOMENTS, 'sniffAir', 'shakeOff', 'welcome', 'welcomeNap', 'settleIn', 'settleOut'])

/**
 * Idle moments a prompt (or a turn, a call) lets finish once begun, then the tilt (round 9 batch 4): the pounce, so a
 * prompt mid-hop does not cut him out of the air. One planned and not yet begun is dropped as the others are.
 */
const PLAYS_OUT: ReadonlySet<string> = new Set(['pounce'])

/** Moments a mechanism moment never cuts: it waits for them (MECH). */
const HELD = new Set([...REAL, ...PLAYS_OUT, 'tilt', 'content', 'napIn', 'lieIn', 'lieNapIn', 'dream'])

/** Whether something a mechanism moment must not cut is on screen (its own step, not a hold joined to it) or queued. */
function stageHeld(d: Director, now: number): boolean {
  return d.mode === 'dream' || (HELD.has(d.cur.moment) && now < d.stepEnd) || d.queue.some(s => HELD.has(s.moment))
}

export function newDirector(now: number): Director {
  return { mode: 'idle', queue: [], cur: STILL, until: now, stepEnd: now, turn: 'none', turnAt: -Infinity, endAt: -Infinity, idleSince: now, napSince: 0, dreamSince: 0, fresh: true, busy: 0, busySince: 0, noteAt: -Infinity, saveAt: -Infinity, agents: new Map(), quietAgents: new Set(), workSince: now, workEndAt: -Infinity, contentAt: -Infinity, kits: 0, overseeAt: 0, pending: null, mechAt: {}, mechLast: -Infinity, feelAt: -Infinity, lastVariant: { note: null, came: null }, turnSince: -Infinity, focused: false, lifeAt: now, sniffAt: -Infinity, shakeAt: -Infinity, bye: false, wrap: false, agentEndAt: -Infinity, coolPrev: {} }
}

/** How many agents run now: what the kits count. */
export function runningAgents(d: Director): number {
  return d.agents.size
}

/** The kits the stage should show: one per running agent, up to KITS.max; none away from work. */
function kitTarget(d: Director): number {
  return restMode(d) === 'work' ? Math.min(KITS.max, runningAgents(d)) : 0
}

/** The hops from the kits announced to the kits wanted, one kit at a time (1 to 3: kitIn2, kitIn3); the count moves now. */
function kitSteps(d: Director): Step[] {
  const want = kitTarget(d)
  const out: Step[] = []
  while (d.kits < want) out.push(...momentSteps(`kitIn${String(++d.kits)}`))
  while (d.kits > want) out.push(...momentSteps(`kitBack${String(d.kits--)}`))
  return out
}

function coolGet(d: Director, k: CoolKey): number {
  return k === 'feel' ? d.feelAt : k === 'sniff' ? d.sniffAt : k === 'shake' ? d.shakeAt : k === 'burst' ? d.mechLast : (d.mechAt[k] ?? -Infinity)
}

function coolSet(d: Director, k: CoolKey, at: number): void {
  if (k === 'feel') d.feelAt = at
  else if (k === 'sniff') d.sniffAt = at
  else if (k === 'shake') d.shakeAt = at
  else if (k === 'burst') d.mechLast = at
  else d.mechAt[k] = at
}

/** A cooled moment begins: its clocks read now, and what they read before is kept for a cut (`refundCut`). */
function beginCool(d: Director, moment: string, keys: readonly CoolKey[], now: number): void {
  d.coolPrev[moment] = keys.map((k): readonly [CoolKey, number] => [k, coolGet(d, k)])
  for (const k of keys) coolSet(d, k, now)
}

/**
 * The queue is about to be replaced (a save, something coming to mind, hello, a dream): a cooled moment on screen and
 * not over, or still queued, is cut before it played out, so its clocks go back to what they read before it began
 * (#892's review: a feeling cut by a save had spent its cooldown for nothing).
 */
function refundCut(d: Director, now: number): void {
  const cut = new Set(d.queue.map(st => st.moment))
  if (now < d.stepEnd) cut.add(d.cur.moment)
  for (const m of cut) {
    const prev = d.coolPrev[m]
    if (prev === undefined) continue
    for (const [k, at] of prev) coolSet(d, k, at)
    delete d.coolPrev[m]
  }
}

/** A mechanism moment's steps, from where he is (up from lying or a nap first); it counts as begun now. */
function mechSteps(d: Director, m: MechMoment, now: number, up = true): Step[] {
  // the burst clock too: a moment cut before it played out does not hold the next one off as its burst
  beginCool(d, m, [...new Set<CoolKey>([m, ...mechClocks(m), 'burst'])], now)
  d.mechLast = now
  d.idleSince = now
  const steps = [...(up ? getUp(d) : []), ...momentSteps(m)]
  // Up from lying, a nap or settled in: sitting (or at work) from here.
  if (d.mode === 'wrap') d.wrap = false
  if (d.mode === 'lie' || d.mode === 'nap' || d.mode === 'wrap') d.mode = restMode(d)
  return steps
}

/** A feeling's steps, from where he is (sitting or at work: from the work face, a blink first); it counts as begun now. */
function feelSteps(d: Director, m: FeelMoment, now: number, up = true): Step[] {
  beginCool(d, m, ['feel'], now)
  d.idleSince = now
  return [...(up ? getUp(d) : []), ...momentSteps(m)]
}

/** Whether a feeling may play where he is: not lying down, napping or settled in (nor settling into either). */
function feelAllowed(d: Director): boolean {
  return d.mode !== 'lie' && d.mode !== 'nap' && d.mode !== 'wrap'
}

/** Which variant of `note` or `came` plays now: by the art's weights, never the one played last. */
export function pickVariant(d: Director, base: 'note' | 'came', rand: () => number): string {
  const last = d.lastVariant[base]
  const weights = Object.fromEntries(Object.entries(VARIANTS[base]).filter(([v]) => v !== last))
  const v = Object.keys(weights).length > 0 ? pick(rand, weights, base) : base
  d.lastVariant[base] = v
  return v
}

/** A save's or a recall's steps: its variant (`note` itself writes twice, as before the variants). */
function variantSteps(d: Director, base: 'note' | 'came', rand: () => number): Step[] {
  const v = pickVariant(d, base, rand)
  return v === 'note' ? [...momentSteps('note'), ...momentSteps('note')] : momentSteps(v)
}

/**
 * An agent the list still calls running but whose loop has made no model request and no call for WORK.quietMs,
 * with no call running now, stops counting (an end never heard; a subagent held on a background shell; a pane
 * teammate whose `running` outlived its pane). It stays out (`quietAgents`) until a sign of life from it: list
 * reads alone never bring it back. Says whether it dropped one.
 */
function expireAgents(d: Director, now: number): boolean {
  // A call still running (a permission prompt, a long command) is an agent alive, as for the main turn.
  if (d.busy > 0 && now - d.busySince < BUSY_MAX_MS) return false
  let dropped = false
  for (const [id, at] of d.agents) {
    if (now - at >= WORK.quietMs) {
      d.agents.delete(id)
      d.quietAgents.add(id)
      dropped = true
    }
  }
  return dropped
}

/** A tool call that never said it ended stops holding him awake after this long. */
export const BUSY_MAX_MS = 30 * 60000

/** How long a save's notepad runs (it writes twice): a burst of saves inside it writes once. */
export const NOTE_SPAN_MS = 2 * momentSteps('note').reduce((a, s) => a + s.ms, 0)

/**
 * When the idle clock last ran from: the last activity, or now while a tool
 * call runs (a long command or an agent is work, not nobody being there).
 */
function idleFrom(d: Director, now: number): number {
  return d.busy > 0 && now - d.busySince < BUSY_MAX_MS ? Math.max(d.idleSince, now) : d.idleSince
}

/**
 * A count up for BUSY_MAX_MS since it last rose from none is dropped: one
 * call whose end was never heard would otherwise, with any call at all every
 * half hour, keep him up for good. Calls running then end into a count of none.
 */
function expireBusy(d: Director, now: number): void {
  if (d.busy > 0 && now - d.busySince >= BUSY_MAX_MS) d.busy = 0
}

/**
 * A turn whose end was never heard (a reload as it ended, a prompt that started none) ends by itself:
 * an ask after WORK.askMs, an open turn after WORK.quietMs with no model request or call meanwhile and
 * none running. The idle clock starts there, so he sits, then lies down, then naps, as after any end.
 * Says whether it ended one.
 */
function expireWork(d: Director, now: number): boolean {
  if (d.turn === 'none') return false
  if (d.busy > 0 && now - d.busySince < BUSY_MAX_MS) return false
  if (now - d.turnAt < (d.turn === 'asked' ? WORK.askMs : WORK.quietMs)) return false
  d.turn = 'none'
  d.idleSince = now
  // An end never heard is not the session_end turn's end seen: the plain blink, no settling in.
  d.bye = false
  d.focused = false
  return true
}

/** Where he rests when nothing plays: at work while a turn or an agent runs, else sitting idle (settled in, after settleIn). */
function restMode(d: Director): 'work' | 'idle' | 'wrap' {
  // Settled in, he stays so whatever still runs (a background agent, the turn reading its report) until something
  // gets him up and clears `wrap` (a prompt, a save, a recall, hello, an agent starting, reminded or becameCore).
  if (d.wrap) return 'wrap'
  return d.turn === 'none' && d.agents.size === 0 ? 'idle' : 'work'
}

/** Content cut sooner than this after it began showed only its opening blink (650 ms): it was not seen. */
const CONTENT_SEEN_MS = 650

/**
 * Work ends: `content` after a long enough stretch of it, once a stretch; else (a quick exchange, an expiry, the
 * stretch's content already played) the plain blink back to the sitting face.
 */
function endWork(d: Director, now: number, expired = false): Step[] {
  // The turn the session_end call ran in ends: he settles in, in place of content (SESSION).
  if (d.bye && !expired) return settle(d)
  if (expired || now - d.workSince < WORK.contentAfterMs || d.contentAt >= d.workSince) return momentSteps('bridge')
  d.contentAt = now
  return momentSteps('content')
}

/** He settles in (settleIn) and holds the wrap from here: the session_end turn's end, or a /clear. */
function settle(d: Director): Step[] {
  d.bye = false
  d.wrap = true
  if (d.mode === 'idle') d.mode = 'wrap'
  return momentSteps('settleIn')
}

/** A get-up going to work ends on its blink: the sitting face it would end on is left out, so the alert face follows the blink. */
function upTo(steps: Step[], to: Director['mode']): Step[] {
  return to === 'work' && steps.at(-1)?.frame === 'idle' ? steps.slice(0, -1) : steps
}

/** A dream that never said it ended stops after this long. */
export const DREAM_MAX_MS = 20 * 60000

/**
 * One of `weights`' keys, by weight. A draw at the very top (`rand()` 1, or float rounding leaving `r` at 0) takes the
 * last key with a weight (#892's review: it fell back to `fallback`, which for a variant could be the one excluded as
 * played last); `fallback` only when no key has any.
 */
function pick(rand: () => number, weights: Readonly<Record<string, number>>, fallback: string): string {
  const total = Object.values(weights).reduce((a, b) => a + b, 0)
  let r = rand() * total
  let last = fallback
  for (const [k, v] of Object.entries(weights)) {
    if (v <= 0) continue
    last = k
    r -= v
    if (r < 0) return k
  }
  return last
}

/** How a frame holds him: sitting, lying (the loaf) or asleep. A real event gets him up from where he is. */
export function poseOf(frame: string): 'sit' | 'lie' | 'asleep' | 'wrap' {
  // nap0, nap1 and the twitches (napPaw, napEar): an event on a twitch still gets him up behind napOut.
  if (frame.startsWith('nap')) return 'asleep'
  if (frame.startsWith('tailWrap')) return 'wrap'
  return frame.startsWith('lie') ? 'lie' : 'sit'
}

/**
 * A still hold in `range`, then `moment`. One that would run past `deadline`
 * (the mode changes there) is the still alone, up to it: the change always
 * starts from the still frame, never from a moment's last frame.
 */
function holdThen(d: Director, still: Step, moment: string, now: number, deadline: number, range: readonly number[], rand: () => number): void {
  const lo = range[0] ?? 0, hi = range[1] ?? lo
  const hold = Math.round(lo + rand() * (hi - lo))
  const steps = momentSteps(moment)
  const end = now + hold + steps.reduce((a, s) => a + s.ms, 0)
  if (end >= deadline) d.queue.push({ ...still, ms: Math.max(1, deadline - now) })
  else d.queue.push({ ...still, ms: hold }, ...steps)
}

function plan(d: Director, now: number, rand: () => number): void {
  // A mechanism moment that waited for the stage: now, unless it went stale (a dream still holds it, so it waits on).
  if (d.pending !== null && d.mode !== 'dream') {
    const p = d.pending
    d.pending = null
    if (isFeelMoment(p.moment)) {
      if (now - p.at <= FEEL.staleMs && feelAllowed(d)) {
        d.queue.push(...feelSteps(d, p.moment, now))
        return
      }
    } else if (now - p.at <= MECH.staleMs && ((d.mode !== 'nap' && d.mode !== 'wrap') || MECH.wakes.includes(p.moment))) {
      d.queue.push(...mechSteps(d, p.moment, now))
      return
    }
  }
  if (d.mode === 'dream') {
    if (now - d.dreamSince > DREAM_MAX_MS) {
      d.mode = restMode(d)
      d.idleSince = now
      if (d.mode === 'work') d.workSince = now
      d.queue.push(...upTo(momentSteps('napOut'), d.mode))
      return
    }
    d.queue.push(...momentSteps(pick(rand, SLEEP.dreamWeights, 'dream')))
    return
  }
  if (d.mode === 'wrap') {
    // The session_end turn ended while a moment played out (its end left to the plan): settleIn first.
    if (d.bye) {
      d.queue.push(...settle(d))
      return
    }
    // Settled in: the wrap holds until someone is there (a prompt, a save, an agent starting: `trigger`).
    d.queue.push({ ...STILL_WRAP, ms: 60000 })
    return
  }
  if (d.mode === 'nap') {
    if (now - d.napSince > SCHEDULE.napMaxMs) {
      d.mode = 'idle'
      d.idleSince = now
      d.queue.push(...momentSteps('napOut'))
      return
    }
    d.queue.push(...momentSteps(pick(rand, SLEEP.napWeights, 'nap')))
    return
  }
  if (d.mode === 'work') {
    expireWork(d, now)
    expireAgents(d, now)
    // Marked for the session's end with no main turn running (agents only, after a dream): settle in now, kits home.
    if (d.bye && d.turn === 'none') {
      d.wrap = true
      d.mode = 'wrap'
      d.workEndAt = now
      d.queue.push(...kitSteps(d), ...settle(d))
      return
    }
    if (restMode(d) === 'idle') {
      d.mode = 'idle'
      d.idleSince = now
      d.workEndAt = now
      // The kits still out hop back first (an expiry: the plain blink after).
      d.queue.push(...kitSteps(d), ...momentSteps('bridge'))
      return
    }
    // From any face but the alert one or a blink (a moment ended on the sitting face, the notepad or hello, or
    // work began from a still hold), a blink first, never a cut. The work schedule's own moments go on as they are.
    const fromFace = !WORK_PLANNED.has(d.cur.moment) && !isKitMoment(d.cur.moment) && d.cur.frame !== 'blink' && d.cur.frame !== 'perk' && d.cur.frame !== 'focus'
    // A long turn's focus face comes in behind its own blink (focusIn), so not behind a second one.
    const focusIn = d.kits === 0 && kitTarget(d) === 0 && !d.focused && d.turn !== 'none' && now - d.turnSince >= FOCUS.afterMs
    if (fromFace && !focusIn) d.queue.push(...momentSteps('bridge'))
    // The kits: hop in or back to the running count, then oversee them; none, the plain work face.
    const hops = kitSteps(d)
    if (hops.length > 0) {
      d.overseeAt = 0
      // From the focus face the kits' hop (which starts on the alert face) comes behind a blink, never a cut.
      if (!fromFace && d.cur.frame.startsWith('focus')) d.queue.push(...momentSteps('bridge'))
      d.queue.push(...hops)
      return
    }
    if (d.kits > 0) {
      // A few steps of the loop at a time (its holds are stretched: a whole loop is about 14 s), so an agent or a turn
      // gone quiet is noticed within seconds, as with the plain work pose's holds.
      const loop = momentSteps(`oversee${String(d.kits)}`)
      const i = d.overseeAt % loop.length
      d.queue.push(...loop.slice(i, i + OVERSEE_CHUNK))
      d.overseeAt = i + OVERSEE_CHUNK >= loop.length ? 0 : i + OVERSEE_CHUNK
      return
    }
    // A main turn that has run FOCUS.afterMs: the focus face (focusIn once), calmer moments, longer holds.
    if (focusIn) {
      d.focused = true
      d.queue.push(...momentSteps('focusIn'))
      return
    }
    if (d.focused) {
      // Back to the focus face from the alert one (the kits gone home end on perk): a blink between, never a cut.
      const onFocus = d.cur.frame === 'blink' || d.cur.frame.startsWith('focus')
      if (!fromFace && !onFocus) d.queue.push(...momentSteps('bridge'))
      holdThen(d, STILL_FOCUS, pick(rand, FOCUS.weights, 'focusBlink'), now, Infinity, FOCUS.holdMs, rand)
      return
    }
    holdThen(d, STILL_WORK, pick(rand, WORK.weights, 'workWag'), now, Infinity, WORK.holdMs, rand)
    return
  }
  // The session_end turn ended while a moment played out (its end left to the plan): he settles in now.
  if (d.bye && d.mode === 'idle') {
    d.queue.push(...settle(d))
    return
  }
  const since = idleFrom(d, now)
  const napAt = since + SCHEDULE.napAfterMs
  if (d.mode === 'lie') {
    if (now >= napAt) {
      d.mode = 'nap'
      d.napSince = now
      d.queue.push(...momentSteps('lieNapIn'))
      return
    }
    holdThen(d, STILL_LIE, pick(rand, SCHEDULE.lieWeights, 'lieBlink'), now, napAt, SCHEDULE.holdMs, rand)
    return
  }
  // Sitting. Straight to a nap only when lying down was skipped (a pane hidden a long while, catching up).
  if (now >= napAt) {
    d.mode = 'nap'
    d.napSince = now
    d.queue.push(...momentSteps('napIn'))
    return
  }
  const lieAt = since + SCHEDULE.lieAfterMs
  if (now >= lieAt) {
    d.mode = 'lie'
    // Now and then he gets comfortable first (circleIn, named lieIn): not on the catch-up path straight to a nap.
    d.queue.push(...momentSteps(rand() < SLEEP.circleP ? 'circleIn' : 'lieIn'))
    return
  }
  if (d.fresh) {
    d.fresh = false
    holdThen(d, STILL, SCHEDULE.first, now, lieAt, SCHEDULE.firstMs, rand)
    return
  }
  holdThen(d, STILL, pick(rand, SCHEDULE.weights, 'blink'), now, lieAt, SCHEDULE.holdMs, rand)
}

/**
 * The step on screen at `now`, and when what is on screen next changes (the
 * timer's one wake). Steps that end in the past are skipped, not replayed.
 */
export function advance(d: Director, now: number, rand: () => number = Math.random): { step: Step; next: number } {
  let guard = 0
  while (now >= d.until && guard++ < 200) {
    if (d.queue.length === 0) plan(d, now, rand)
    const s = d.queue.shift()
    if (s === undefined) break
    d.cur = s
    d.until = Math.max(d.until, now - 1) + s.ms
    d.stepEnd = d.until
  }
  // The next change: queued steps that show the same thing join `cur`. What follows is planned ahead
  // from when `cur` ends, so a moment that ends on the frame the next hold shows (`came`'s idle,
  // `lieIn`'s lie0) is one wake, not two.
  const key = stepKey(d.cur)
  let ahead = 0
  while (ahead++ < 20) {
    if (d.queue.length === 0) plan(d, d.until, rand)
    const s = d.queue[0]
    if (s === undefined || stepKey(s) !== key) break
    d.queue.shift()
    d.until += s.ms
  }
  return { step: d.cur, next: d.until }
}

/**
 * `busy` and `busyEnd`: a tool call began or ended, any tool, ours or not, a
 * subagent's too (2026-10-20). Activity, not a moment: the idle clock starts
 * over and a lie-down or nap on its way is called off, as a prompt does, but
 * nothing plays. A call is all it is: a background agent writing a long
 * answer makes none for a minute or more, and before 2026-12-01 he lay down
 * and napped through it (hooks/sidebar/NOTES.md, "The fox stays at work while
 * agents run"). The agents themselves are `agents` and `agentLife`.
 *
 * `agents`: the ids of the agents running now (`$.agent.list()`, status
 * running, waiting or pending), read again as one starts or ends and as the
 * session's state changes. While any runs he is at work, the main turn or
 * not; the last one ending ends work as a turn's end does. `agentLife`: an
 * agent's loop made a model request or a call, a sign of life only (a listed
 * agent silent WORK.quietMs stops counting, and only its own sign of life
 * counts it again). `agentEnd`: an agent's turn ended; it stops counting at
 * once, whatever a list read not yet caught up says.
 *
 * A turn's work ends in `content` when it ran WORK.contentAfterMs or more,
 * else in the plain blink. A `prompt` from resting first plays `tilt` (he
 * looks up), then the alert face.
 *
 * `turn` and `turnEnd`: the main loop's turn began or ended, for any reason,
 * whatever its id. A `prompt` (not a slash command) puts him to work at once,
 * ahead of the turn's start (WORK.askMs bounds one that starts none).
 * `turnCall`: a main-loop tool call began. It opens a turn only while no
 * turn's end has been heard in this module's life (a reload mid-turn): once
 * one has, every new turn's start is heard, so a call arriving after an end
 * (an Esc during its dispatch) is that turn's straggler, not a new turn.
 * `step`: a main-loop model request began or ended; a sign of life only, so a
 * turn that writes for a long while without calling a tool stays at work.
 * `look`: the person ran a slash command: someone is there, so he gets up
 * and the idle clock starts over, as for a prompt, but it is not work.
 *
 * Round 9 batch 3 (SESSION): `web`, a main-loop WebSearch or WebFetch began
 * (sniffAir); `fail`, a main-loop call ended in an error, not a refusal
 * (shakeOff); `bye`, the session_end tool call ran in the main loop, or a
 * /clear ended the session with the pane still up (settleIn at the turn's end,
 * or now when no turn runs).
 */
export type FoxEvent = 'came' | 'note' | 'hello' | 'dream' | 'dreamEnd' | 'prompt' | 'busy' | 'busyEnd' | 'turn' | 'turnEnd' | 'turnCall' | 'step' | 'look' | 'agents' | 'agentLife' | 'agentEnd' | 'web' | 'fail' | 'bye' | MechMoment | FeelMoment

/** What he does as a prompt lands: `came` follows any of them as it follows the tilt. */
const LOOKS_UP: ReadonlySet<string> = new Set(['tilt', 'welcome', 'welcomeNap'])

/** The events that are someone there or something running, for SESSION.welcomeAfterMs. */
const LIFE: ReadonlySet<FoxEvent> = new Set<FoxEvent>(['prompt', 'turn', 'turnCall', 'busy', 'busyEnd', 'step', 'agentLife', 'agentEnd'])

/**
 * What gets him up from the pose on screen, so an event's first frame never
 * jumps: from the nap a stretch (`napOut`), from lying a blink up to sitting
 * (`lieOut`), and mid-moment sitting (a glance, the tail) a blink back to the
 * sitting face (`bridge`).
 */
function getUp(d: Director): Step[] {
  return upFrom(d.cur.frame)
}

/** The get-up from a frame (getUp's, for a frame still to come: the last of a moment that plays out). */
function upFrom(f: string): Step[] {
  const pose = poseOf(f)
  if (pose === 'asleep') return momentSteps('napOut')
  if (pose === 'lie') return momentSteps('lieOut')
  if (pose === 'wrap') return momentSteps('settleOut')
  return f === 'idle' || f === 'blink' || f === 'drowsy' ? [] : momentSteps('bridge')
}

/**
 * Work over with kits out: they hop back, then work ends as ever (content or the blink). Content waits behind the
 * hops, so it begins (and counts as seen from) when they end. None out: nothing (the caller ends work as it did).
 */
function kitsHome(d: Director, now: number, expired: boolean): Step[] {
  const back = kitSteps(d)
  if (back.length === 0) return []
  const lead = back.reduce((ms, st) => ms + st.ms, 0)
  const ending = [...back, ...endWork(d, now, expired)]
  if (d.contentAt === now) d.contentAt = now + lead
  return ending
}

/**
 * A moment that plays from where he is: when work is over (an expiry this event noticed, or one the planner noticed
 * whose hops home this moment's queue is about to replace) and kits are still counted out, they go home first, with
 * work's end after them (the steps to put first; none otherwise). The planner had already ended work: the plain blink.
 */
function leavingWork(d: Director, now: number, expired: boolean): Step[] {
  if (restMode(d) === 'work' || d.kits === 0) return []
  if (d.mode !== 'work') return [...kitSteps(d), ...momentSteps('bridge')]
  d.workEndAt = now
  return kitsHome(d, now, expired)
}

/**
 * Queued hops about to be dropped (a moment replacing the queue): the kits they were planned for are taken back off
 * the count, so the next plan hops them in (or back) again rather than the picture jumping. A hop already on screen
 * (its remaining steps continuing `cur`) counts as made.
 */
function unplanHops(d: Director): void {
  d.queue.forEach((st, i) => {
    const prev = i === 0 ? d.cur.moment : d.queue[i - 1]?.moment
    if (st.moment === prev) return
    if (st.moment.startsWith('kitIn')) d.kits -= 1
    else if (st.moment.startsWith('kitBack')) d.kits += 1
  })
}

/**
 * At work, the running agents' count moved off the kits shown: the kits' loop (or the plain work face) is cut at
 * once and the next plan hops kits in or back; a moment that must play out (a hop already going, a save) ends first.
 */
function recount(d: Director, now: number): boolean {
  d.queue = d.queue.filter(s => HELD.has(s.moment))
  if (d.queue.length === 0 && WORK_PLANNED.has(d.cur.moment)) {
    d.until = now
    return true
  }
  if (d.until <= d.stepEnd) return false
  d.until = Math.max(now, d.stepEnd)
  return true
}

/**
 * Something real happened: its moment plays at once, once he is up (from a nap or lying down); a dream holds until it ends.
 * Says whether what is on screen next changed (false: the timer already waiting still stands).
 */
export function trigger(d: Director, ev: FoxEvent, now: number, agents: readonly string[] = [], rand: () => number = Math.random): boolean {
  const pose = poseOf(d.cur.frame)
  // Quiet this long (no prompt, turn, call, model request or agent's life) before a prompt: he welcomes the person
  // back (SESSION). Mechanism moments, feelings, a slash command and the schedule's own naps are not life.
  const welcomeBack = ev === 'prompt' && now - d.lifeAt >= SESSION.welcomeAfterMs
  if (LIFE.has(ev) || (ev === 'agents' && agents.length > 0)) d.lifeAt = now
  // An agent's loop made a model request, a call or began a turn: a sign of life for it, before any expiry looks
  // (one at the boundary stays). Counted, nothing drawn; one gone quiet counts again.
  let revived = false
  if (ev === 'agentLife') {
    for (const id of agents) {
      if (d.agents.has(id)) d.agents.set(id, now)
      else if (d.quietAgents.delete(id)) {
        d.agents.set(id, now)
        revived = true
      }
    }
  }
  if (ev === 'busy' || ev === 'busyEnd') expireBusy(d, now)
  // An end never heard: the work it ends goes behind the plain blink, never content.
  const workExpired = expireWork(d, now)
  const expired = expireAgents(d, now) || workExpired
  if (ev === 'agentLife' && !revived) return false
  // An agent's turn ended: it stops counting now, whatever a list read not yet caught up says.
  if (ev === 'agentEnd') {
    // its report is read next by a main turn (SESSION.reportTurnMs), whether or not it still counted here
    d.agentEndAt = now
    let ended = false
    for (const id of agents) {
      if (d.agents.delete(id)) ended = true
      d.quietAgents.add(id)
    }
    if (!ended) return false
  }
  // The agents running now, as the engine lists them: the ones no longer listed have ended. One gone quiet (expired,
  // or its end heard) is not counted again by a read; one the list no longer names is forgotten.
  if (ev === 'agents') {
    const was = d.agents
    for (const id of d.quietAgents) if (!agents.includes(id)) d.quietAgents.delete(id)
    d.agents = new Map(agents.filter(id => !d.quietAgents.has(id)).map((id): [string, number] => [id, was.get(id) ?? now]))
    const same = was.size === d.agents.size && [...was.keys()].every(id => d.agents.has(id))
    // An agent starting is someone at work: settled in, he gets up for it. One gone from the list has ended.
    if ([...d.agents.keys()].some(id => !was.has(id))) d.wrap = false
    if ([...was.keys()].some(id => !d.agents.has(id))) d.agentEndAt = now
    if (same && !expired) return false
  }
  if (ev === 'busy') {
    if (d.busy === 0) d.busySince = now
    d.busy += 1
  } else if (ev === 'busyEnd') d.busy = Math.max(0, d.busy - 1)
  else if (ev === 'note') d.saveAt = now
  // A turn beginning from none: FOCUS counts from here, and its focus face is still to come.
  const opening = (ev === 'turn' || ev === 'prompt' || ev === 'turnCall') && d.turn === 'none'
  // Someone there again (a prompt, a turn but the one reading an agent's report): settled in, he gets up; a prompt
  // after the session_end call is the session going on, so that turn's end does not settle him.
  // A turn gets him up too, but for the one reading a background agent's report (SESSION.reportTurnMs).
  if (ev === 'prompt' || (ev === 'turn' && now - d.agentEndAt > SESSION.reportTurnMs)) d.wrap = false
  if (ev === 'prompt') d.bye = false
  // The turn: a prompt asks, a start (or a main-loop call) opens it, any main-loop end closes it, whatever its id.
  if (ev === 'turn') d.turn = 'open'
  else if (ev === 'turnCall' && d.turn !== 'open' && (d.turn === 'asked' || d.endAt === -Infinity)) d.turn = 'open'
  else if (ev === 'prompt' && d.turn === 'none') d.turn = 'asked'
  else if (ev === 'turnEnd') {
    d.turn = 'none'
    d.endAt = now
    d.focused = false
  }
  if (opening && d.turn !== 'none') {
    d.turnSince = now
    d.focused = false
  }
  const life = ev === 'busy' || ev === 'busyEnd' || ev === 'turnCall' || ev === 'step'
  if (ev === 'turn' || ev === 'prompt' || (life && d.turn !== 'none')) d.turnAt = now
  // A model request is a sign of life only: nothing on screen changes for it.
  if (ev === 'step') return false
  if (ev === 'dream') {
    if (d.mode === 'dream') return false
    if (d.mode === 'work') d.workEndAt = now
    refundCut(d, now)
    // Settled in, he gets up to dream (and sits after it).
    d.wrap = false
    d.queue = pose === 'asleep' ? [] : pose === 'wrap' ? [...momentSteps('settleOut'), ...momentSteps('napIn')] : momentSteps(pose === 'lie' ? 'lieNapIn' : 'napIn')
    // The kits are not drawn in a dream: after it, they hop out again.
    d.kits = 0
    d.mode = 'dream'
    d.dreamSince = now
    d.until = now
    return true
  }
  if (ev === 'dreamEnd') {
    if (d.mode !== 'dream') return false
    d.mode = restMode(d)
    d.idleSince = now
    // Work after a dream is a stretch of its own: how long it ran counts from here.
    if (d.mode === 'work') d.workSince = now
    d.queue = upTo(momentSteps('napOut'), d.mode)
    d.until = now
    return true
  }
  // While a dream runs, it is what the fox does. The session's end heard meanwhile is kept for after it.
  if (d.mode === 'dream') {
    if (ev === 'bye' && !d.wrap) d.bye = true
    return false
  }
  // A memory mechanism's moment (the status poll): once a burst, letGo and linked at most once a cooldown; one
  // heard while something holds the stage waits for it (MECH). A feeling likewise, at most once in FEEL.cooldownMs,
  // never lying down or napping, and below every mechanism moment in the one slot (FEEL).
  // A web search or fetch: sniffAir; a failed call: shakeOff: only at work, each at most once a cooldown, and only
  // onto a free stage: held, it is stale news, dropped and spending nothing (SESSION).
  if (ev === 'web' || ev === 'fail') {
    const sniff = ev === 'web'
    if (d.mode !== 'work') return false
    if (now - (sniff ? d.sniffAt : d.shakeAt) < (sniff ? SESSION.sniffAirCooldownMs : SESSION.shakeOffCooldownMs)) return false
    if (stageHeld(d, now) || d.pending !== null) return false
    const m = sniff ? 'sniffAir' : 'shakeOff'
    // Hops queued and not begun come off the count, to hop again after (the kits are not drawn in it).
    unplanHops(d)
    beginCool(d, m, [sniff ? 'sniff' : 'shake'], now)
    d.queue = [...getUp(d), ...momentSteps(m)]
    d.until = now
    return true
  }
  // The session_end call (or a /clear): at work, its turn's end settles him in; with no turn running, now (SESSION).
  if (ev === 'bye') {
    if (d.wrap) return false
    d.bye = true
    // A main turn running: its end settles him (agents still running or not).
    if (d.turn !== 'none') return false
    // None (a /clear, a reload that lost the turn): now. At work for agents alone, their kits go home first.
    unplanHops(d)
    const from = d.mode
    d.wrap = true
    d.mode = 'wrap'
    if (from === 'work') d.workEndAt = now
    const back = from === 'work' ? kitSteps(d) : []
    d.queue = [...(back.length > 0 ? back : getUp(d)), ...settle(d)]
    d.until = now
    return true
  }
  if (isMechMoment(ev) || isFeelMoment(ev)) {
    const feel = isFeelMoment(ev)
    // Asleep or settled in (or settling into either), only MECH.wakes get him up; the rest are dropped, not kept for later.
    if ((d.mode === 'nap' || d.mode === 'wrap') && (feel || !MECH.wakes.includes(ev))) return false
    if (feel && !feelAllowed(d)) return false
    let m: MechMoment | FeelMoment = ev
    if (feel) {
      if (now - d.feelAt < FEEL.cooldownMs) return false
    } else {
      const u = uncooled(d, ev, now)
      if (u === null) return false
      m = u
      // One burst plays one, except a settled following its weighed (the "…", then the "✓"). Checked before the slot:
      // a feeling waiting there must not let a mechanism moment past the burst (#892's review).
      const afterWeigh = m === 'settled' && now - (d.mechAt.weighed ?? -Infinity) < MECH.settleAfterWeighMs
      if (now - d.mechLast < MECH.burstMs && !afterWeigh) return false
    }
    if (d.pending !== null) {
      // A settled meeting its weighed still waiting in the slot: the two in one.
      if (m === 'settled' && d.pending.moment === 'weighed' && uncooled(d, 'weighSettle', now) === 'weighSettle') d.pending = { moment: 'weighSettle', at: now }
      else if (slotRank(m) > slotRank(d.pending.moment)) d.pending = { moment: m, at: now }
      return false
    }
    if (stageHeld(d, now)) {
      d.pending = { moment: m, at: now }
      // What the schedule planned past the held moment is dropped, so the wait ends with it.
      const last = d.queue.reduce((at, s, i) => (HELD.has(s.moment) ? i : at), -1)
      d.queue = d.queue.slice(0, last + 1)
      if (!HELD.has(d.cur.moment) || now >= d.stepEnd || d.until <= d.stepEnd) return false
      d.until = Math.max(now, d.stepEnd)
      return true
    }
    const home = leavingWork(d, now, expired)
    d.queue = [...home, ...(isFeelMoment(m) ? feelSteps(d, m, now, home.length === 0) : mechSteps(d, m, now, home.length === 0))]
    d.mode = restMode(d)
    d.until = now
    return true
  }
  d.idleSince = now
  // A save while the last one's notepad still runs: it is the same burst, written once.
  if (ev === 'note' && now - d.noteAt < NOTE_SPAN_MS) return false
  if (ev === 'prompt' || ev === 'busy' || ev === 'busyEnd' || ev === 'turn' || ev === 'turnEnd' || ev === 'turnCall' || ev === 'look' || ev === 'agents' || ev === 'agentEnd' || ev === 'agentLife') {
    // The session_end call's turn ends: he settles in now, even with agents still running (their kits go home first).
    if (ev === 'turnEnd' && d.bye && d.mode === 'work') d.wrap = true
    // Awake and where he should be (sitting, or at work), it stands: only the clock starts over.
    const to = restMode(d)
    if (d.mode === to) return to === 'work' && kitTarget(d) !== d.kits ? recount(d, now) : false
    const from = d.mode
    d.mode = to
    // Up from settled in to work, whatever brought him (an agent's life, a call opening a turn): the wrap is over, so
    // work's end does not drop him back into it.
    if (from === 'wrap') d.wrap = false
    if (to === 'work' && now - d.workEndAt > WORK.resumeMs) d.workSince = now
    // Content cut inside its opening blink (work again at once: the task-notification turn after an agent's end)
    // was not seen: the stretch's end may still play it.
    if (to === 'work' && now - d.contentAt < CONTENT_SEEN_MS) d.contentAt = -Infinity
    if (from === 'work') d.workEndAt = now
    // A prompt he hears: he looks up (the head tilt), then goes to work. After a long quiet he welcomes the person back
    // instead (a stretch and a hello; from the nap `welcomeNap`, which is its own get-up).
    const welcome = welcomeBack ? (pose === 'asleep' ? 'welcomeNap' : 'welcome') : 'tilt'
    const looksUp = ev === 'prompt' ? momentSteps(welcome) : []
    // A lie-down, a nap or settling in, or one on its way, is called off.
    if (from === 'lie' || from === 'nap' || from === 'wrap') {
      // (From a sitting frame of a lie-down on its way: the blink back, unless the face is already the sitting one, as
      // lieIn's blink is; circleIn's stretch or its look back gets one.)
      d.queue = looksUp.length > 0 ? [...(welcome === 'welcomeNap' ? [] : getUp(d)), ...looksUp] : upTo(getUp(d), to)
      d.until = now
      return true
    }
    // The pounce, begun: it lands first, then the tilt (PLAYS_OUT). What else was planned after it is dropped.
    if (from === 'idle' && PLAYS_OUT.has(d.cur.moment) && now < d.stepEnd) {
      const end = d.queue.findIndex(s => s.moment !== d.cur.moment)
      const rest = end < 0 ? d.queue : d.queue.slice(0, end)
      const last = rest.at(-1)?.frame ?? d.cur.frame
      d.queue = [...rest, ...(looksUp.length > 0 ? [...upFrom(last), ...looksUp] : [])]
      if (d.until <= d.stepEnd) return false
      d.until = Math.max(now, d.stepEnd)
      return true
    }
    // Between resting and working: a moment of what really happened (a save, a get-up) plays out first;
    // the schedule's own is cut, behind a blink where the face is not the sitting one.
    const real = d.queue.filter(s => REAL.has(s.moment))
    // Work over with kits out: they hop back, then work ends as ever (content or the blink).
    const ending = from === 'work' ? kitsHome(d, now, expired) : []
    // (A real moment whose last step ended, and only the schedule's hold of the same frame was joined to it, is over.)
    if (REAL.has(d.cur.moment) && now < d.stepEnd) {
      d.queue = [...real, ...ending]
      if (d.until <= d.stepEnd) return false
      d.until = Math.max(now, d.stepEnd)
      return true
    }
    // Work over: `content` after a long stretch of it, behind its long blink; else the plain blink.
    d.queue = ending.length > 0 ? [...real, ...ending] : real.length > 0 ? real : from === 'work' ? endWork(d, now, expired) : [...getUp(d), ...looksUp]
    d.until = now
    return true
  }
  if (ev === 'note') d.noteAt = now
  // Something came to mind as he looks up at a prompt (the recall block lands right after it): the tilt finishes,
  // then a blink, then the moment. The step on screen runs on; the timer already waiting stands.
  if (ev === 'came' && (LOOKS_UP.has(d.cur.moment) || d.queue.some(s => LOOKS_UP.has(s.moment)))) {
    const last = d.queue.map(s => LOOKS_UP.has(s.moment)).lastIndexOf(true)
    d.queue = [...d.queue.slice(0, last + 1), ...momentSteps('bridge'), ...variantSteps(d, 'came', rand)]
    d.mode = restMode(d)
    return false
  }
  // Lying, something coming to mind perks him up where he lies, then he sits up (round 8's lab).
  // Hops queued and not begun are dropped with the queue: their kits come off the count, to hop again after.
  unplanHops(d)
  // A cooled moment cut before it played out spends nothing; settled in, he gets up for it (settleOut).
  refundCut(d, now)
  d.wrap = false
  const home = leavingWork(d, now, expired)
  // A save or a recall plays one of its variants (lying, `came` stays `cameLie`).
  const play = (): Step[] => (ev === 'note' || ev === 'came' ? variantSteps(d, ev, rand) : momentSteps(ev))
  d.queue = ev === 'came' && pose === 'lie' ? [...momentSteps('cameLie'), ...momentSteps('lieOut')] : [...home, ...(home.length > 0 ? [] : getUp(d)), ...play()]
  d.mode = restMode(d)
  d.until = now
  return true
}

// ── colours ─────────────────────────────────────────────────────────────────

function hexNum(c: string): number {
  const h = c.replace('#', '')
  const full = h.length === 3 ? [...h].map(x => x + x).join('') : h
  return parseInt(full, 16)
}

export function hex6(c: string): string {
  return `#${hexNum(c).toString(16).padStart(6, '0')}`
}

const FX_PAL = ART.fxPalette as Readonly<Record<string, string>>

/** An effect sprite's pixels laid over a pixel grid at (x, y); its letters are `fxPalette`'s. */
function overlay(px: (string | null)[], W: number, H: number, rows: readonly string[], x0: number, y0: number): void {
  rows.forEach((row, y) => {
    ;[...row].forEach((ch, x) => {
      const c = FX_PAL[ch]
      const X = x0 + x, Y = y0 + y
      if (c === undefined || X < 0 || X >= W || Y < 0 || Y >= H) return
      px[Y * W + X] = c
    })
  })
}

// ── basic: half-blocks on a Raster ──────────────────────────────────────────

/** The half-block tier's pixels on the stage (STAGE_COLS x rows*2), null where transparent. */
export function halfPixels(step: Pick<Step, 'frame' | 'fx'>, cols = STAGE_COLS): (string | null)[] {
  const H = stageRows('basic') * 2
  const px: (string | null)[] = new Array<string | null>(cols * H).fill(null)
  const frames = ART.half.frames as Readonly<Record<string, readonly string[]>>
  const rows = frames[step.frame] ?? frames['idle'] ?? []
  const pal = ART.half.palette as readonly (string | null)[]
  const y0 = H - rows.length
  rows.forEach((row, y) => {
    ;[...row].forEach((ch, x) => {
      if (ch === '.') return
      const X = HALF_X0 + x, Y = y0 + y
      if (X < 0 || X >= cols || Y < 0) return
      px[Y * cols + X] = pal[parseInt(ch, 36)] ?? null
    })
  })
  const fxRows = ART.half.fx as unknown as Readonly<Record<string, readonly string[]>>
  const places = ART.half.fxPlace as Readonly<Record<string, readonly number[]>>
  for (const [name, place] of step.fx) {
    const p = places[place]
    const r = fxRows[name]
    if (p !== undefined && r !== undefined) overlay(px, cols, H, r, HALF_X0 + (p[0] ?? 0), y0 + (p[1] ?? 0))
  }
  return px
}

/**
 * The frame as a Raster's cells: `▀` with fg the top pixel and bg the bottom.
 * A transparent pixel is the terminal's default colour, never the panel's hex:
 * a Raster's colours come out at 4 bits a channel, and a panel colour given to
 * cells shows as a box (theme.ts, `panel`). Top transparent: `▄` instead.
 */
export function halfCells(step: Pick<Step, 'frame' | 'fx'>, cols = STAGE_COLS): string {
  const rows = stageRows('basic')
  const px = halfPixels(step, cols)
  const out = new Uint32Array(cols * rows * 3)
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < cols; x++) {
      const top = px[r * 2 * cols + x] ?? null
      const bot = px[(r * 2 + 1) * cols + x] ?? null
      const o = (r * cols + x) * 3
      if (top === null && bot === null) {
        out[o] = 0x20
        out[o + 1] = DEFAULT_COLOR
        out[o + 2] = DEFAULT_COLOR
      } else if (top === null) {
        out[o] = 0x2584
        out[o + 1] = bot === null ? DEFAULT_COLOR : hexNum(bot)
        out[o + 2] = DEFAULT_COLOR
      } else {
        out[o] = 0x2580
        out[o + 1] = hexNum(top)
        out[o + 2] = bot === null ? DEFAULT_COLOR : hexNum(bot)
      }
    }
  }
  return encodeCells(out)
}

// ── fine: sextants as Text runs ─────────────────────────────────────────────

/** A sextant pattern (bit i: row i >> 1, column i & 1) as its glyph; 0, 21, 42 and 63 are the space and the block glyphs. */
export function sextantGlyph(v: number): string {
  if (v <= 0) return ' '
  if (v >= 63) return '█'
  if (v === 21) return '▌'
  if (v === 42) return '▐'
  const idx = v - 1 - (v > 21 ? 1 : 0) - (v > 42 ? 1 : 0)
  return String.fromCodePoint(0x1fb00 + idx)
}

/** The reverse: a glyph's pattern, or null for a glyph that is not one. */
export function sextantBits(ch: string): number | null {
  if (ch === ' ') return 0
  if (ch === '█') return 63
  if (ch === '▌') return 21
  if (ch === '▐') return 42
  const cp = ch.codePointAt(0) ?? 0
  if (cp < 0x1fb00 || cp > 0x1fb3b) return null
  let v = cp - 0x1fb00 + 1
  if (v >= 21) v += 1
  if (v >= 42) v += 1
  return v
}

/** One cell: its glyph and colours; null colours are the panel's (no colour given). */
export type FineCell = { ch: string; fg: string | null; bg: string | null }

function dist(a: string, b: string): number {
  const x = hexNum(a), y = hexNum(b)
  return Math.abs((x >> 16) - (y >> 16)) + Math.abs(((x >> 8) & 255) - ((y >> 8) & 255)) + Math.abs((x & 255) - (y & 255))
}

/** Six pixels (null transparent) as one cell in at most two colours: the two most frequent; any third goes to the nearer. */
export function fineCell(six: readonly (string | null)[]): FineCell {
  const counts = new Map<string | null, number>()
  for (const p of six) counts.set(p, (counts.get(p) ?? 0) + 1)
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0])
  const keep = ranked.slice(0, 2)
  const solid = keep.filter((c): c is string => c !== null)
  const near = (p: string | null): string | null => {
    if (keep.includes(p)) return p
    if (p === null || solid.length === 0) return solid[0] ?? null
    return solid.reduce((best, c) => (dist(p, c) < dist(p, best) ? c : best))
  }
  const px = six.map(near)
  const a = keep.find(c => c !== null) ?? null
  if (a === null) return { ch: ' ', fg: null, bg: null }
  const b = keep.find(c => c !== a) ?? null
  let v = 0
  px.forEach((p, i) => {
    if (p === a) v |= 1 << i
  })
  return { ch: sextantGlyph(v), fg: a, bg: b }
}

/**
 * A Text run's colour comes out in the 256-colour palette on the owner's iTerm
 * (fox trial, 2026-10-12): the art's rust `#a42` drew `#af5f5f`, a washed-out
 * pink, and its creams went white. That is chalk's rgb-to-256 rounding
 * (`round(c / 255 * 5)` a channel, which lifts every low channel a step). So
 * the sextant tier gives Text hand-picked xterm-256 colours (TEXT_256, the art
 * colour to the one it should land on), each spelt so that rounding lands on
 * it exactly, as does a nearest-colour mapping, and a truecolor terminal draws
 * nearly the same (`textHex`). The Raster (half-blocks) and the picture keep
 * the art's colours. A colour not in the table (black, the outline, white) is
 * passed as it is.
 */
export const TEXT_256: Readonly<Record<string, string>> = {
  '#332211': '#262626', // darkest brown (else an olive edge)
  '#443322': '#3a3a3a', // dark brown (else a grey)
  '#663322': '#5f0000', // shadow
  '#772222': '#5f0000', // shadow, red
  '#883322': '#af5f00', // fur, dark
  '#995544': '#af5f00', // fur, shaded
  '#aa4422': '#d75f00', // fur: most of the fox
  '#aa7766': '#d7875f', // fur, muted
  '#bb4422': '#d75f00', // fur, bright
  '#cc9988': '#d7af87', // light fur
  '#ccbb99': '#d7af87', // shaded cream
  '#eeddbb': '#ffd7af', // cream
  '#eeddcc': '#ffd7af', // cream chest
  '#ffbb44': '#ffaf00', // gold: the pencil
  '#ee8888': '#ffaf87', // pink: nose, tongue, inner ear
  '#775533': '#875f00', // grey-brown (else olive)
  '#99bbee': '#87afd7', // the z
  '#ffee77': '#ffd75f', // a spark
  '#ffffee': '#ffffd7', // the pencil's white
  '#cc99ff': '#af87ff', // the dream
  '#99ddff': '#87d7ff', // the "!" of reminded (kept off the z's #87afd7)
  '#88eecc': '#87ffd7', // the trail of linked
  '#44aa88': '#5faf87', // the trail's links
  '#eebb44': '#ffaf5f', // the falling leaf of letGo (kept off the pencil's #ffaf00)
  '#bb7722': '#af8700', // the leaf's vein
  '#ff77aa': '#ff87af', // the heart of warm (kept off the nose's #ffaf87)
  '#ddddee': '#d7d7ff', // the "?" of curious
  '#9999aa': '#8787af', // the puff of angry
  '#77dd66': '#87d75f', // the check of settled
  '#ffcc33': '#ffd700', // the star of becameCore (kept off the spark's #ffd75f and the pencil's #ffaf00)
  '#bbccbb': '#afd7af', // the air sniffAir smells
  '#aaaabb': '#a8a8a8', // the ticks of shakeOff (a grey on the grey ramp, which lands on itself)
  '#ffaa77': '#ff875f', // the butterfly of flutter (kept off the nose's #ffaf87 and the leaf's #ffaf5f)
  '#99cc55': '#afd75f', // the beetle of pounce (kept off the check's #87d75f)
}

/** The 256-colour cube's levels, and the value each is spelt with so chalk's rounding and the nearest both land on it. */
const LEVEL_SPELT: Readonly<Record<number, number>> = { 0: 0, 95: 76, 135: 127, 175: 175, 215: 215, 255: 255 }

/** An art colour as a Text run's colour: its TEXT_256 colour, spelt to survive a 256-colour terminal; else as it is. */
export function textHex(c: string | null): string | null {
  if (c === null) return null
  const target = TEXT_256[hex6(c)]
  if (target === undefined) return c
  const n = hexNum(target)
  const ch = [n >> 16, (n >> 8) & 255, n & 255]
  // A grey (all three equal) takes chalk's grey ramp, which lands on itself.
  if (ch[0] === ch[1] && ch[1] === ch[2]) return target
  return `#${ch.map(v => (LEVEL_SPELT[v] ?? v).toString(16).padStart(2, '0')).join('')}`
}

/** The sextant tier's cells on the stage: STAGE_COLS x the art's rows, effects laid over in sextant pixels. */
export function fineCells(step: Pick<Step, 'frame' | 'fx'>, cols = STAGE_COLS): FineCell[][] {
  const S = ART.sextant
  const rows = S.rows
  const W = cols * 2, H = rows * 3
  const px: (string | null)[] = new Array<string | null>(W * H).fill(null)
  const frames = S.frames as unknown as Readonly<Record<string, { glyphs: readonly string[]; fg: readonly string[]; bg: readonly string[] }>>
  const f = frames[step.frame] ?? frames['idle']
  const pal = S.palette as readonly string[]
  // The cells name the art's palette from 1 ('1' is the outline, `#000`; 'j', 19, the last). Read from 0
  // until 2026-10-13, every sextant colour was the next one along (the fur drew #a76, not #a42) and the
  // notepad's 'j' fell off the end and drew nothing.
  const colour = (ch: string | undefined): string | null => (ch === undefined || ch === '.' ? null : (pal[parseInt(ch, 36) - 1] ?? null))
  f?.glyphs.forEach((line, r) => {
    const glyphs = [...line]
    const fgs = [...(f.fg[r] ?? '')]
    const bgs = [...(f.bg[r] ?? '')]
    glyphs.forEach((ch, c) => {
      const bits = sextantBits(ch) ?? 0
      const fg = colour(fgs[c]), bg = colour(bgs[c])
      for (let i = 0; i < 6; i++) {
        const X = (FINE_X0 + c) * 2 + (i & 1), Y = r * 3 + (i >> 1)
        if (X < W) px[Y * W + X] = bits & (1 << i) ? fg : bg
      }
    })
  })
  const fxRows = S.fx as unknown as Readonly<Record<string, readonly string[]>>
  const places = S.fxPlace as Readonly<Record<string, readonly number[]>>
  for (const [name, place] of step.fx) {
    const p = places[place]
    const r = fxRows[name]
    if (p !== undefined && r !== undefined) overlay(px, W, H, r, FINE_X0 * 2 + (p[0] ?? 0), p[1] ?? 0)
  }
  const out: FineCell[][] = []
  for (let r = 0; r < rows; r++) {
    const line: FineCell[] = []
    for (let c = 0; c < cols; c++) {
      const six: (string | null)[] = []
      for (let i = 0; i < 6; i++) six.push(px[(r * 3 + (i >> 1)) * W + c * 2 + (i & 1)] ?? null)
      const cell = fineCell(six)
      line.push({ ch: cell.ch, fg: textHex(cell.fg), bg: textHex(cell.bg) })
    }
    out.push(line)
  }
  return out
}

/** A row of cells as runs of one colour pair: what a row of Text elements draws. */
export function runs(line: readonly FineCell[]): FineCell[] {
  const out: FineCell[] = []
  for (const cell of line) {
    const last = out[out.length - 1]
    // A blank cell (a space, no background) joins any run with no background; a run of blanks takes the next colour.
    const blank = cell.ch === ' ' && cell.bg === null
    const lastBlank = last !== undefined && last.fg === null && last.bg === null
    if (last !== undefined && last.bg === cell.bg && (last.fg === cell.fg || blank || lastBlank)) {
      last.ch += cell.ch
      if (lastBlank) last.fg = cell.fg
    } else out.push({ ...cell })
  }
  return out
}

// ── image: the PNG files ────────────────────────────────────────────────────

/** Effects with a PNG of their own (`png.fx`): a pair of a frame and only these is prebuilt; any other is laid at run time. */
const PNG_FX: ReadonlySet<string> = new Set(Object.keys(ART.png.fx))

/** Whether a step's effects are all prebuilt into its PNG (no effects: the frame's own PNG). build.ts keeps the same rule. */
export function prebuiltFx(fx: readonly FxRef[]): boolean {
  return fx.every(([name]) => PNG_FX.has(name))
}

/**
 * The PNGs `tools/fox-art/build.ts` writes to `art/fox/<key>.png`: every frame, and every frame + effects pair a
 * moment draws (`frame+fx+fx`, as `stepKey` spells it) whose effects all have a PNG of their own. Round 9 batch 4's
 * effects have none (the plugin directory's 512 files): they are laid over the frame as it is drawn (`laidFx`).
 */
export const PNG_FRAMES: ReadonlySet<string> = new Set([
  ...Object.keys(ART.png.frames),
  ...Object.values(MOMENTS).flatMap(m => m.filter(s => s.length > 2 && prebuiltFx(s.slice(2) as FxRef[])).map(([frame, , ...fx]) => stepKey({ frame, fx }))),
])

/** Whether the picture tiers lay this step's effects over its frame as they draw it: no PNG holds the pair. */
export function laidFx(step: Pick<Step, 'frame' | 'fx'>): boolean {
  return step.fx.length > 0 && !PNG_FRAMES.has(stepKey(step))
}

/** Where the PNGs sit, from the plugin's folder: the repository's plugin, or this folder as a plugin of its own. */
export const PNG_DIRS = ['hooks/sidebar/art/fox', 'art/fox'] as const

/** The PNG's file name for a step: the frame with its effects, or the frame alone, or the idle frame. */
export function pngName(step: Pick<Step, 'frame' | 'fx'>): string {
  const key = stepKey(step)
  return `${PNG_FRAMES.has(key) ? key : PNG_FRAMES.has(step.frame) ? step.frame : 'idle'}.png`
}

/** The scale the build writes the PNGs at: art pixels x 3. */
export const PNG_SCALE = 3

/** The PNGs' pixel size, for a test. */
export const PNG_SIZE = [ART.png.box[0] * PNG_SCALE, ART.png.box[1] * PNG_SCALE] as const

/**
 * The picture of a step whose effects are laid at run time (`laidFx`), as RGBA pixels at the PNGs' size (round 9
 * batch 4): the frame's native rows (`fox-art-native.ts`, written by build.ts for exactly these frames) scaled by
 * PNG_SCALE, each effect's native pixels (`fxNative`, `fxPalette`) laid over at its `png.fxPlace`, clipped at the box.
 * The same pixels build.ts would have written as a PNG (it lays fxNative's drawing the same way; a test holds the two
 * equal on the shipped pairs). Null for a frame with no native rows (the caller draws the frame's PNG alone).
 */
export function pngPixels(step: Pick<Step, 'frame' | 'fx'>): { width: number; height: number; rgba: Uint8Array } | null {
  const rows = (FOX_NATIVE.frames as Readonly<Record<string, readonly string[]>>)[step.frame]
  if (rows === undefined) return null
  const [W, H] = PNG_SIZE
  const k = PNG_SCALE
  const rgba = new Uint8Array(W * H * 4)
  const paint = (x: number, y: number, c: number): void => {
    for (let dy = 0; dy < k; dy++) {
      const Y = y * k + dy
      if (Y < 0 || Y >= H) continue
      for (let dx = 0; dx < k; dx++) {
        const X = x * k + dx
        if (X < 0 || X >= W) continue
        const o = (Y * W + X) * 4
        rgba[o] = c >> 16
        rgba[o + 1] = (c >> 8) & 255
        rgba[o + 2] = c & 255
        rgba[o + 3] = 255
      }
    }
  }
  const pal = (FOX_NATIVE.palette as readonly string[]).map(hexNum)
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x] ?? '.'
      if (ch !== '.') paint(x, y, pal[parseInt(ch, 36)] ?? 0)
    }
  })
  const native = ART.fxNative as unknown as Readonly<Record<string, readonly string[]>>
  const places = ART.png.fxPlace as Readonly<Record<string, readonly number[]>>
  for (const [name, place] of step.fx) {
    const p = places[place]
    const r = native[name]
    if (p === undefined || r === undefined) continue
    r.forEach((row, y) => {
      ;[...row].forEach((ch, x) => {
        const c = FX_PAL[ch]
        if (c !== undefined) paint((p[0] ?? 0) + x, (p[1] ?? 0) + y, hexNum(c))
      })
    })
  }
  return { width: W, height: H, rgba }
}

// ── the module's own ────────────────────────────────────────────────────────

/**
 * Whether the stage is mounted and its timer running, what is on screen, the
 * timer's generation (a stale timer stops), the tier it was drawn in, and the
 * schedule. The timer is one `$.clock.after` per change of what is on screen.
 */
export const stage = {
  live: false,
  gen: 0,
  /** stepKey of what the mounted stage shows. */
  shown: '',
  tier: 'basic' as FoxTier,
  director: null as Director | null,
  env: {} as TierEnv,
  detail: 'auto' as FoxDetail,
  /** An Image here drew its alt: `auto` draws sextants or half-blocks for the rest of the session. */
  noImages: false,
  /** Image blits refused in a row. */
  imageDenies: 0,
  /** The folder holding the PNGs (absolute), found at session start; null: none found, no pictures. */
  pngDir: null as string | null,
  /** Each PNG's bytes (base64) once read, for the desktop's Svg; '' for one that could not be read. */
  pngData: new Map<string, string>(),
}
