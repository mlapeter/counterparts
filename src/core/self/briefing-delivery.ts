/**
 * THE DELIVERY'S OWN LINES — the sentinel read back, the preface, the tense
 * only the delivery knows, and the splices that keep both byte counts true —
 * moved out of `briefing.ts` on 2026-10-12 (moves only). Imported by
 * `briefing.ts`, which re-exports its public names, and by `briefing-page.ts`
 * for the preface's reserve (`split-parts.test.ts`).
 */
import { byteLength } from "./identity.js";
import { addDays, dayOfShort, isDay } from "../time.js";
import {
  COLLAPSED_WORDS,
  DUE_PAST_WORD,
  DUE_WORD,
  FOLDED_WORDS,
  FRAMING,
  LEGACY_FRAMING,
  LEGACY_MORE_NOUN,
  MORE_NOUN,
  PAGE_END_LINES,
  collapsedLane,
  fixedPointTotal,
  headingsOf,
  isFoldedLine,
} from "./briefing.js";


// ── reading a rendered bundle back ──────────────────────────────────────────

export interface SentinelReading {
  readonly present: boolean;
  readonly line: string | null;
  readonly statedBytes: number | null;
  readonly statedElements: number | null;
  readonly actualBytes: number;
  /** The sentinel is the last line AND its stated total matches the real one. */
  readonly intact: boolean;
}

const SENTINEL_RE = /^<!-- counterparts:wake\/end .*elements=(\d+) bytes=(\d+) -->$/;

/**
 * The consumer's half of the guarantee: verify arrival from the last line alone.
 * A bundle whose sentinel is missing was truncated in transit; one whose stated
 * bytes disagree with its real bytes was edited or clipped. Both are errors, and
 * neither is silence.
 */
export function readSentinel(text: string): SentinelReading {
  const actualBytes = byteLength(text);
  const lines = text.split("\n");
  const line = lines[lines.length - 1] ?? "";
  const m = SENTINEL_RE.exec(line);
  if (m === null) {
    return {
      present: false,
      line: null,
      statedBytes: null,
      statedElements: null,
      actualBytes,
      intact: false,
    };
  }
  const statedElements = Number(m[1]);
  const statedBytes = Number(m[2]);
  return {
    present: true,
    line,
    statedBytes,
    statedElements,
    actualBytes,
    intact: statedBytes === actualBytes,
  };
}


// ── the delivery preface (composed at INJECTION, never at sleep) ─────────────

/**
 * THE ONE LINE THE BODY CANNOT WRITE FOR ITSELF.
 *
 * The bundle is composed at a boundary and then served, unchanged, to every
 * session until the next one. On 2026-09-03 the memory system under this host
 * was switched from v1 to Counterparts mid-day; the stored wake still carried a
 * v1-era finding ("bansai's surprise pipeline has never fired") as a current
 * fact, nothing in the body said which system was speaking or how old the
 * render was, and the model repeated it as current until the owner corrected
 * it. Only the HTML comment named the system, and comments are furniture.
 *
 * So one line, composed where and when the bundle is DELIVERED — which system,
 * which lived day, today's date, how big the store is — and it says out loud
 * that the body below was composed at the last boundary. Constitution 16: if
 * the owner (or the waking session) cannot see it, it isn't trustworthy.
 *
 * It is deliberately not per-session: nothing in it varies between two sessions
 * on the same day in the same store, so the delivery check the next hook makes
 * (§2.3) compares a sentinel that is stable for as long as the bundle is.
 */
export const WAKE_SYSTEM = "Counterparts";

/**
 * THE WHOLE WAKE'S OWN WAY BACK (2026-10-10), the preface's last sentence.
 *
 * Measured on Claude Code 2.1.296 (host numbers: `adapters/config.ts`
 * `HOST_OUTPUT_CHARS`, `HOST_PREVIEW_CHARS`): a hook field over the host's cap
 * is saved to a file, and the model is shown a "too large, saved to <path>"
 * note and about the first 2,000 characters — and nothing tells it to read
 * the file, which holds all of it. So the wake says so itself, where any
 * preview carries it: in the preface, the line after the opening comment. It
 * names the end (`counterparts:wake/end`, the sentinel every wake closes on)
 * and the door (the file the host made). No other door reads a session's
 * composed wake today (self INTERFACE-GAPS §13). The self page's own top line
 * (`pageTopLine`) is the second layer, for a cut inside the wake.
 */
export const WAKE_WHOLE_SENTENCE = "If this was saved to a file, read it through the wake/end line.";

/**
 * THE SENTENCE AND THE LINE BEFORE THE WAKE TRIMS (2026-10-16): what the
 * preface said until then. `SHORT_PREFACE` off prints them again.
 */
export const LEGACY_WAKE_WHOLE_SENTENCE =
  "If a note says this was too large and saved to a file, read that file: it holds all of this, down to the counterparts:wake/end line.";

/**
 * THE SHORT PREFACE (2026-10-16, the wake trims; Mike, lightly held, review
 * 2026-10-18). On: `Counterparts memory, day 25 · 1,808 memories. If this was
 * saved to a file, read it through the wake/end line.` — no date (every host
 * that delivers a wake prints the `Now:` line above it: Claude Code's
 * SessionStart and Claude Desktop's `wake` tool), no live-row count, and
 * "(composed at the last boundary)" only on a bundle delivered as published
 * rather than assembled at session start. Off: the line as it was, date,
 * both counts and the long sentence. The one switch to revert it.
 */
export const SHORT_PREFACE = true;

/** What the short preface adds for a bundle delivered as published rather
 *  than assembled at session start: it was composed earlier. */
export const PUBLISHED_WORDS = " (composed at the last boundary)";

/** The sentence the preface ends with, under the switch above. */
function wholeSentence(): string {
  return SHORT_PREFACE ? WAKE_WHOLE_SENTENCE : LEGACY_WAKE_WHOLE_SENTENCE;
}

/**
 * The room the composed budget leaves for the preface, in bytes. It is the
 * preface's OWN cap, asserted by a test at the widest plausible day, date and
 * store size — one number, not a lane cap that can drift from what it bounds.
 * Structural, not tunable: the renderer must reserve exactly what delivery adds.
 *
 * Raised 128 → 160 on 2026-09-14 with U4's second number: the widest line is now
 * 126 bytes (a six-digit day and a billion rows on both counts), and a cap two
 * bytes above its own worst case is a cap that fails the first time the line
 * gains a word.
 *
 * Raised again on 2026-10-10 by exactly the whole-wake sentence
 * (`WAKE_WHOLE_SENTENCE`) and its space, which the line now ends with: 160 +
 * 133 = 293. The page's room is derived through this number
 * (`deliveryReserveBound`), so the sentence is paid for there too.
 */
export const PREFACE_RESERVE_BYTES =
  // Measured with an encoder of its own: `identity.ts#byteLength` may not be
  // initialised yet when an import cycle evaluates this module first.
  160 + new TextEncoder().encode(` ${wholeSentence()}`).length;

export interface PrefaceFacts {
  /** Which memory system composed and is delivering this. */
  readonly system: string;
  /** The lived day (scar E8) — days lived, never calendar days. */
  readonly day: number;
  /** Today's calendar date as the HOST reports it. Absent ⇒ no date is stated. */
  readonly date?: string;
  /** Live LIVED memories in the store AT DELIVERY, not at the render:
   *  `countMemories({ type: "memory", archived: false, notSource: "told" })`. */
  readonly memories: number;
  /**
   * The live starter memories (S1, `core/told.ts`), said apart from the lived
   * ones (ROADMAP, 11-03): `· 0 memories · 11 starter notes`. Absent or 0:
   * nothing said, the line as before S1.
   */
  readonly starter?: number;
  /**
   * TRUE when the body was ASSEMBLED at session start (2026-10-10,
   * `Self#assemble`) rather than read as the last boundary composed it: the
   * line then says so — fewer bytes than the words it replaces, so the
   * reserve holds.
   */
  readonly assembled?: boolean;
  /**
   * EVERY live row at delivery — memories, journal episodes, beliefs and
   * entities: `countMemories({ archived: false })` (IMPROVEMENTS U4).
   *
   * The header said "14,002 memories" while recall said "considered 41 of 14,701
   * live rows" in the same session, and nothing on either surface said why the
   * two differed by ~700. Both numbers were right and neither was labelled: the
   * header counts `type: "memory"` rows, recall's `storeSize` is
   * `list({ archived: false }).length`, the same WHERE minus the type clause, so
   * the gap is exactly the live episodes and schema rows (superseded rows are
   * `archived = 1` and are outside both). Stating both, in recall's own words —
   * "live rows" — is what makes the model's two readings one vocabulary.
   *
   * Required, not optional: a line that sometimes carries the second number and
   * sometimes does not is a line whose absence a reader has to interpret.
   */
  readonly liveRows: number;
}

/** Thousands, hand-rolled: `toLocaleString` varies with the runtime's ICU. */
export function groupDigits(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ",";
    out += s[i];
  }
  return n < 0 ? `-${out}` : out;
}

/** ` · 11 starter notes`, or nothing when there are none (S1). */
function starterWords(n: number | undefined): string {
  if (n === undefined || n <= 0) return "";
  return ` · ${groupDigits(n)} ${n === 1 ? "starter note" : "starter notes"}`;
}

/** One line, under `PREFACE_RESERVE_BYTES`, stating what the body cannot — and
 *  saying WHICH population each of its two counts is (U4) — then how to read
 *  all of it when a host cut it (`WAKE_WHOLE_SENTENCE`, 2026-10-10). */
export function prefaceLine(f: PrefaceFacts): string {
  if (SHORT_PREFACE) {
    // The date is the `Now:` line's, above the wake; the day and the count
    // stay, and a bundle served as published still says it was composed
    // earlier (the 2026-09-03 reason this line exists).
    const when = f.assembled === true ? "" : PUBLISHED_WORDS;
    return `${f.system} memory, day ${f.day} · ${groupDigits(f.memories)} memories${starterWords(f.starter)}${when}. ${WAKE_WHOLE_SENTENCE}`;
  }
  const when = f.date === undefined ? `day ${f.day}` : `day ${f.day} (${f.date})`;
  return (
    `${f.system} memory, ${when}, ${groupDigits(f.memories)} memories${starterWords(f.starter)} of ` +
    `${groupDigits(f.liveRows)} live rows — ${f.assembled === true ? "assembled at session start" : "composed at the last boundary"}. ${LEGACY_WAKE_WHOLE_SENTENCE}`
  );
}

/**
 * THE TENSE ONLY THE DELIVERY KNOWS (2026-10-09).
 *
 * The owner's wake on 10-09 carried "Arriving: - … (due 2026-10-08) · …". By
 * design: a one-off stays in the horizon lane for its grace days, and the wake
 * is composed at a boundary — the evening one, the day before — and read the
 * next morning. The DATE was true; the lane's heading made it read as still to
 * come. A render can put a date it is already past into the past tense
 * (`Resolved.duePast`), but on the evening of the 8th the 8th is today, and only
 * the delivery knows the morning is the 9th.
 *
 * So, where the preface is composed and with the same date (`WakeDelivery
 * .date`, the person's day): an Arriving line whose due date is before today
 * reads `(was due 2026-10-05)`, and `(was due yesterday, 2026-10-08)` the day
 * after. Only the date prefix of a `- ` line in the Arriving lane is touched —
 * never a statement, never another lane — and only as far as `room` allows:
 * "was " on every such line first, then "yesterday, " while room remains, so a
 * line that would not fit keeps the date it was composed with, which is still
 * true. The caller passes what the preface reserve has left
 * (`PREFACE_RESERVE_BYTES`), so the delivered bundle stays inside it.
 */
export function arrivingTense(text: string, today: string, room: number): string {
  if (!isDay(today) || room <= 0) return text;
  const lines = text.split("\n");
  // The LAST such heading: the lane is last, and a page above it is printed as
  // written, so a line of the page that happens to read "Arriving:" is not it.
  // A bundle stored before the plain-words rename still says "Arriving:".
  const start = Math.max(lines.lastIndexOf(FRAMING.horizon), lines.lastIndexOf(LEGACY_FRAMING.horizon));
  if (start < 0) return text;
  const prior = addDays(today, -1);
  // A date whole (`2026-10-15`) or short (`Oct 15`, 2026-10-16: the wake
  // trims), read as the day nearest today; the line keeps the form it has.
  // A range (2026-11-16) says its span, `Oct 16–18` or `Oct 30–Nov 2`, and is
  // past once its LAST day is.
  const shape = /^(- (?:(?:by )?(?:\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2} \d{1,2}) \()?)(was )?due (\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2} \d{1,2})(–(?:\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2} \d{1,2}|\d{1,2}))?(?=[,)]| · )/;
  const was = `${DUE_PAST_WORD} `;
  const words = { was: byteLength(was) - byteLength(`${DUE_WORD} `), yesterday: byteLength("yesterday, ") };
  const past: { i: number; head: string; already: boolean; date: string; said: string; rest: string; was: boolean; yesterday: boolean }[] = [];
  for (let i = start + 1; i < lines.length && lines[i] !== ""; i++) {
    const line = lines[i] ?? "";
    const m = shape.exec(line);
    const from = m?.[3];
    const first = from === undefined ? undefined : isDay(from) ? from : (dayOfShort(from, today) ?? undefined);
    // `Oct 16–18`: the end is a day of the start's month.
    const end = m?.[4]?.slice("–".length);
    const last = end === undefined || first === undefined ? first : /^\d{1,2}$/.test(end) ? `${first.slice(0, "YYYY-MM-".length)}${end.padStart(2, "0")}` : isDay(end) ? end : (dayOfShort(end, today) ?? undefined);
    const date = last !== undefined && isDay(last) ? last : undefined;
    if (m === null || from === undefined || date === undefined || date >= today) continue;
    const said = `${from}${m[4] ?? ""}`;
    const already = m[2] !== undefined;
    past.push({ i, head: m[1] ?? "- ", already, date, said, rest: line.slice(m[0].length), was: already, yesterday: false });
  }
  let left = room;
  for (const p of past) {
    if (p.was || left < words.was) continue;
    p.was = true;
    left -= words.was;
  }
  for (const p of past) {
    if (!p.was || p.date !== prior || left < words.yesterday) continue;
    p.yesterday = true;
    left -= words.yesterday;
  }
  for (const p of past) {
    if (!p.was || (p.already && !p.yesterday)) continue;
    lines[p.i] = `${p.head}${was}${p.yesterday ? "yesterday, " : ""}${p.said}${p.rest}`;
  }
  return lines.join("\n");
}

export interface PrefacedBundle {
  readonly text: string;
  readonly bytes: number;
  /** The sentinel of the DELIVERED text — what the next hook must see. */
  readonly sentinel: string | null;
  /** False when the bundle was not a well-formed render and was left alone. */
  readonly applied: boolean;
}

const BYTES_FIELD = /bytes=\d+/;
const OPEN_RE = /^<!-- counterparts:wake .*elements=(\d+) bytes=(\d+) -->$/;

/**
 * Splice the preface INSIDE the wake block, above the composed body, and re-solve
 * the byte fixed point so the opening comment and the tail sentinel both state
 * the delivered total. The alternative — adding bytes and leaving the two lines
 * describing something smaller — would hand every reader a sentinel that fails
 * the check it exists to pass (§1 G2).
 *
 * A bundle that is not a well-formed render (bootstrap line, clipped, edited) is
 * returned UNTOUCHED: rewriting the byte count of a damaged bundle would erase
 * the damage, which is the one thing the sentinel is for.
 */
export function applyPreface(text: string, preface: string): PrefacedBundle {
  const lines = text.split("\n");
  const open = lines[0] ?? "";
  const tail = lines[lines.length - 1] ?? "";
  if (lines.length < 2 || !OPEN_RE.test(open) || !SENTINEL_RE.test(tail)) {
    return {
      text,
      bytes: byteLength(text),
      sentinel: SENTINEL_RE.test(tail) ? tail : null,
      applied: false,
    };
  }
  const build = (stated: string): string[] => [
    open.replace(BYTES_FIELD, `bytes=${stated}`),
    preface,
    ...lines.slice(1, -1),
    tail.replace(BYTES_FIELD, `bytes=${stated}`),
  ];
  const skeleton = byteLength(build("").join("\n"));
  const composed = build(String(fixedPointTotal(skeleton, 2)));
  const out = composed.join("\n");
  return {
    text: out,
    bytes: byteLength(out),
    sentinel: composed[composed.length - 1] ?? null,
    applied: true,
  };
}

/**
 * Splice a block in at the FOOT of the wake block, above the tail sentinel, and
 * re-solve the byte fixed point so both comment lines state the delivered total
 * — `applyPreface`'s mechanism, pointed at the other end of the bundle.
 *
 * It exists for the per-directory handoff pointer (E1), which is a delivery-time
 * fact for exactly the reason the preface is: ONE bundle is published per store
 * at a boundary and read by sessions in every directory, so which directory this
 * session opened in cannot be known when the body is composed. The pointer is
 * FURNITURE — no `- ` bullet, no lane — so `counts` and the sentinel's
 * `elements=` stay true of a bundle that carries it, exactly as they stay true
 * of one carrying the page or the day-0 line.
 *
 * At the foot rather than the head because a handoff is the last thing that
 * happened here and the first thing to pick up, and because the preface's own
 * place above the body is a claim about the WHOLE bundle that a second line
 * there would blunt.
 *
 * A bundle that is not a well-formed render is returned UNTOUCHED, for
 * `applyPreface`'s reason: rewriting the byte count of a damaged bundle erases
 * the damage the sentinel exists to show.
 */
export function spliceBeforeSentinel(text: string, block: string): PrefacedBundle {
  const lines = text.split("\n");
  const open = lines[0] ?? "";
  const tail = lines[lines.length - 1] ?? "";
  if (lines.length < 2 || !OPEN_RE.test(open) || !SENTINEL_RE.test(tail) || block.length === 0) {
    return {
      text,
      bytes: byteLength(text),
      sentinel: SENTINEL_RE.test(tail) ? tail : null,
      applied: false,
    };
  }
  const body = lines.slice(1, -1);
  // `compose` already pushes a blank line before the sentinel, so the separator
  // is added only when this bundle does not have one — a doubled blank line is
  // not wrong, but it costs bytes the reserve measured for one.
  const gap = body[body.length - 1] === "" ? [] : [""];
  const build = (stated: string): string[] => [
    open.replace(BYTES_FIELD, `bytes=${stated}`),
    ...body,
    ...gap,
    block,
    "",
    tail.replace(BYTES_FIELD, `bytes=${stated}`),
  ];
  const skeleton = byteLength(build("").join("\n"));
  const composed = build(String(fixedPointTotal(skeleton, 2)));
  const out = composed.join("\n");
  return {
    text: out,
    bytes: byteLength(out),
    sentinel: composed[composed.length - 1] ?? null,
    applied: true,
  };
}

/**
 * A wake some "Still open" lines were taken out of (`person-cards-start.ts#makeRoom`),
 * its two tags saying what is left: `fewer` elements and threads less, and the
 * bytes re-solved. A bundle that is not a clean render comes back as it is.
 */
export function resealed(text: string, fewer: number): string {
  const lines = text.split("\n");
  const open = lines[0] ?? "";
  const tail = lines[lines.length - 1] ?? "";
  if (lines.length < 2 || !OPEN_RE.test(open) || !SENTINEL_RE.test(tail)) return text;
  const less = (line: string): string => line.replace(/\b(threads|elements)=(\d+)/gu, (_, k: string, n: string) => `${k}=${String(Math.max(0, Number(n) - fewer))}`);
  const build = (stated: string): string => [less(open).replace(BYTES_FIELD, `bytes=${stated}`), ...lines.slice(1, -1), less(tail).replace(BYTES_FIELD, `bytes=${stated}`)].join("\n");
  return build(String(fixedPointTotal(byteLength(build("")), 2)));
}

/** How the head tag opens (`briefing.ts#headerLine`). */
const HEAD_PREFIX = "<!-- counterparts:wake ";

/** One field the head may carry: `name=value`, no space, `>` or newline, and
 *  never one of the two the head already states. */
const HEAD_FIELD = /^(?!elements=|bytes=)[a-z]+=[^\s>]+$/;

/**
 * FIELDS IN THE HEAD TAG (2026-10-20, Mike's go, lightly held: one tag at the
 * top of a session-start wake, not three). `fields` (`meet=done`,
 * `store=st_…`: the host's markers, `adapters/store-id.ts#ONE_TAG`) go into
 * the opening comment right after `counterparts:wake`, where `day=` sat until
 * 2026-10-16 — every reader of the head matches the prefix and
 * `elements=… bytes=…` and allows any field between — and both byte counts
 * are re-solved, `spliceBeforeSentinel`'s mechanism, so the delivered block
 * still states its own length. A bundle that is not a clean render, or no
 * field, or a field that is not one `name=value` token, is returned
 * untouched (`applied` false), for that function's reason.
 */
export function withHeadFields(text: string, fields: readonly string[]): PrefacedBundle {
  const lines = text.split("\n");
  const open = lines[0] ?? "";
  const tail = lines[lines.length - 1] ?? "";
  const clean = fields.length > 0 && fields.every((f) => HEAD_FIELD.test(f));
  if (!clean || lines.length < 2 || !open.startsWith(HEAD_PREFIX) || !OPEN_RE.test(open) || !SENTINEL_RE.test(tail)) {
    return {
      text,
      bytes: byteLength(text),
      sentinel: SENTINEL_RE.test(tail) ? tail : null,
      applied: false,
    };
  }
  const head = `${HEAD_PREFIX}${fields.join(" ")} ${open.slice(HEAD_PREFIX.length)}`;
  const build = (stated: string): string[] => [
    head.replace(BYTES_FIELD, `bytes=${stated}`),
    ...lines.slice(1, -1),
    tail.replace(BYTES_FIELD, `bytes=${stated}`),
  ];
  const skeleton = byteLength(build("").join("\n"));
  const composed = build(String(fixedPointTotal(skeleton, 2)));
  const out = composed.join("\n");
  return {
    text: out,
    bytes: byteLength(out),
    sentinel: composed[composed.length - 1] ?? null,
    applied: true,
  };
}

// ── one reader's "Might be relevant", in a bundle delivered as published ─────

/** What `hintsForReader` took out of a published bundle for one reader. */
export interface HintsForReader {
  readonly text: string;
  /** Listed lines ("- " items) taken out. */
  readonly lines: number;
  /** Ids taken out of the lane's count lines (its "N more", collapsed or folded part). */
  readonly ids: number;
  /** True when a listed line or a count line was taken out because nothing
   *  could say which memory it was (fail closed). */
  readonly blind: boolean;
}

const RECALL_IDS_RE = "recall ids(?: \\(the first \\d+\\))?";
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * THE PUBLISHED BUNDLE'S "MIGHT BE RELEVANT", FOR ONE READER (P1, 2026-10-25;
 * review of Y2 found it). The hints lane is chosen store-wide, for no reader
 * (INTERFACE-GAPS §12), so the session-start assembly leaves out what its
 * reader may not be shown (`AssembleRequest.hintKeptOut`). A start that
 * cannot assemble (`Self#assemble` null: a bundle an older build published,
 * a host on another ceiling, no budget, no date) delivers the published
 * bundle, and this is its same read on that road: every listed line and every
 * named id `keptOut` says no to is taken out of the lane, its count told one
 * less for each, and a lane left with nothing is not printed.
 *
 * `listed` is the published record's `hints` (`WakeShown`, in rendered
 * order), when the record speaks for this very bundle. A line is matched to
 * its memory by that order only — never by an `[id]` in its text, which a
 * standing can carry for another memory. With no record, or one whose count
 * disagrees with the lines, a listed line cannot be told apart and is taken
 * out (fail closed; that bundle lasts until the next turn-end). A count line
 * this cannot read is taken out too.
 *
 * Both byte counts are re-solved, and `elements=` and the sentinel's `hints=`
 * lowered by the lines taken out, so the delivered block still states its own
 * truth — only for a bundle that was a clean render: a damaged one loses the
 * lines but keeps its stated counts, so its damage stays readable
 * (`applyPreface`'s reason). Pure.
 */
export function hintsForReader(text: string, listed: readonly string[] | null, keptOut: (id: string) => boolean): HintsForReader {
  const same: HintsForReader = { text, lines: 0, ids: 0, blind: false };
  const lines = text.split("\n");
  const heads = headingsOf("hints");
  const nouns = [MORE_NOUN.hints, LEGACY_MORE_NOUN.hints].filter((n): n is string => n !== undefined);
  const nounRe = `(${nouns.map(escapeRe).join("|")})`;
  const out = (id: string): boolean => {
    try {
      return keptOut(id);
    } catch {
      return true;
    }
  };
  const drop = new Set<number>();
  const put = new Map<number, string>();
  let gone = 0;
  let ids = 0;
  let blind = false;
  /** A list of named ids, less the kept-out ones: the new count and names, or null when none was kept out. */
  const less = (n: number, named: readonly string[]): { n: number; named: string[] } | null => {
    const kept = named.filter((id) => !out(id));
    if (kept.length === named.length) return null;
    ids += named.length - kept.length;
    return { n: n - (named.length - kept.length), named: kept };
  };
  const recallWords = (n: number, named: readonly string[]): string =>
    `${n > named.length ? `recall ids (the first ${String(named.length)})` : "recall ids"}: ${named.join(", ")}`;

  // THE LANE: the last line, after a blank one, that is its heading or its
  // collapsed line, below the page's end line when a page is printed — a
  // page's own words can read like the heading, and the page never carries an
  // end line of its own (`isPageFrameLine`). Only "Coming up" is composed
  // below the lane, and none of its lines reads like it; what a delivery
  // splices at the foot comes after this read.
  const pageEnds = new Set<string>(Object.values(PAGE_END_LINES));
  let floor = 0;
  lines.forEach((l, i) => {
    if (pageEnds.has(l)) floor = i;
  });
  let h = -1;
  for (let i = lines.length - 2; i > floor; i--) {
    const l = lines[i] ?? "";
    if (lines[i - 1] === "" && (heads.includes(l) || collapsedLane(l) === "hints")) {
      h = i;
      break;
    }
  }
  if (h > 0) {
    let end = h + 1;
    while (end < lines.length && lines[end] !== "") end++;
    const head = lines[h] ?? "";
    const collapsedRe = (heading: string): RegExp => new RegExp(`^${escapeRe(heading)} (\\d+) — (.+?); ${RECALL_IDS_RE}: (.+)$`);
    if (collapsedLane(head) === "hints") {
      const heading = heads.find((x) => head.startsWith(`${x} `)) ?? FRAMING.hints;
      const m = collapsedRe(heading).exec(head);
      const got = m === null ? null : less(Number(m[1]), (m[3] ?? "").split(", "));
      // A count with no ids (WK1, 2026-10-30) names nothing a reader may not
      // see: it stands, and there is nothing in it to take out.
      const counted = m === null && new RegExp(`^${escapeRe(heading)} \\d+ — `).test(head) && !head.includes("recall ids");
      if (counted) {
        /* as it is */
      } else if (m === null) {
        blind = true;
        drop.add(h - 1).add(h);
      } else if (got !== null) {
        if (got.named.length === 0 || got.n <= 0) drop.add(h - 1).add(h);
        else put.set(h, `${heading} ${String(got.n)} — ${m[2] ?? COLLAPSED_WORDS}; ${recallWords(got.n, got.named)}`);
      }
    } else {
      const bullets: number[] = [];
      const counts: number[] = [];
      for (let i = h + 1; i < end; i++) ((lines[i] ?? "").startsWith("- ") ? bullets : counts).push(i);
      const known = listed !== null && listed.length === bullets.length ? listed : null;
      if (known === null && bullets.length > 0) blind = true;
      let kept = 0;
      bullets.forEach((i, k) => {
        const id = known?.[k];
        if (id === undefined || out(id)) {
          drop.add(i);
          gone += 1;
        } else kept += 1;
      });
      // The lane's "N more" line, under its items.
      const moreRe = new RegExp(`^\\((\\d+) more ${nounRe}; ${RECALL_IDS_RE}: (.+)\\)$`);
      let more: { n: number; named: string[]; noun: string } | null = null;
      const countedRe = new RegExp(`^\\(\\d+ more ${nounRe}\\)$`);
      for (const i of counts) {
        // A count with no ids (WK1): it stands while the lane lists something.
        if (countedRe.test(lines[i] ?? "")) {
          if (kept === 0 && bullets.length > 0) drop.add(i);
          continue;
        }
        const m = moreRe.exec(lines[i] ?? "");
        if (m === null) {
          blind = true;
          drop.add(i);
          continue;
        }
        const named = (m[3] ?? "").split(", ");
        const got = less(Number(m[1]), named);
        more = { n: got?.n ?? Number(m[1]), named: got?.named ?? named, noun: m[2] ?? MORE_NOUN.hints };
        if (more.named.length === 0 || more.n <= 0) {
          drop.add(i);
          more = null;
        } else if (got !== null) put.set(i, `(${String(more.n)} more ${more.noun}; ${recallWords(more.n, more.named)})`);
        if (more !== null && kept === 0 && bullets.length > 0) drop.add(i);
      }
      if (kept === 0 && bullets.length > 0) {
        // Nothing listed: the lane is its one collapsed line, or nothing.
        drop.add(h - 1).add(h);
        if (more !== null) {
          drop.delete(h - 1);
          drop.delete(h);
          put.set(h, `${head} ${String(more.n)} — ${COLLAPSED_WORDS}; ${recallWords(more.n, more.named)}`);
        }
      }
    }
  }
  // THE FOLDED LINE's part for this lane (`foldedLine`), composed under "Who
  // I am" — below the page's end line, so a page line that reads like it is
  // not taken for it.
  const f = lines.findIndex((l, i) => i > floor && isFoldedLine(l));
  if (f > 0) {
    const partRe = new RegExp(`^(\\d+) ${nounRe} \\(recall ids: (.*?)(?:, and \\d+ more)?\\)$`);
    const parts = (lines[f] ?? "").slice(FOLDED_WORDS.length + 1).split("; ");
    let changed = false;
    const kept: string[] = [];
    for (const p of parts) {
      const m = partRe.exec(p);
      if (m === null) {
        kept.push(p);
        continue;
      }
      const got = less(Number(m[1]), (m[3] ?? "").split(", "));
      if (got === null) kept.push(p);
      else {
        changed = true;
        if (got.named.length > 0 && got.n > 0)
          kept.push(`${String(got.n)} ${m[2] ?? MORE_NOUN.hints} (recall ids: ${got.named.join(", ")}${got.n > got.named.length ? `, and ${String(got.n - got.named.length)} more` : ""})`);
      }
    }
    if (changed && kept.length === 0) {
      drop.add(f);
      if (lines[f - 1] === "") drop.add(f - 1);
    } else if (changed) put.set(f, `${FOLDED_WORDS} ${kept.join("; ")}`);
  }
  if (drop.size === 0 && put.size === 0) return same;

  const body = lines.flatMap((l, i) => (drop.has(i) ? [] : [put.get(i) ?? l]));
  return { text: restated(text, body, gone), lines: gone, ids, blind };
}

/**
 * THE PUBLISHED BUNDLE'S "COMING UP", MADE AGAIN AT DELIVERY (2026-12-22, `counterpart-coming-up-lane.ts`). `make` is
 * handed the lane's listed lines (none when it has no lane, or only its count) and answers the whole lane, heading
 * and all, or nothing for no lane. It takes the lane's own place, else the foot, where the lane is composed. Found
 * as `hintsForReader` finds its lane: below the page's end line, after a blank one. Counts restated. Pure.
 */
export function comingUpForReader(text: string, make: (listed: readonly string[]) => readonly string[]): string {
  const lines = text.split("\n");
  const pageEnds = new Set<string>(Object.values(PAGE_END_LINES));
  const floor = lines.reduce((at, l, i) => (pageEnds.has(l) ? i : at), 0);
  const heads = headingsOf("horizon");
  let h = -1;
  for (let i = lines.length - 2; i > floor && h < 0; i--) {
    const l = lines[i] ?? "";
    if (lines[i - 1] === "" && (heads.includes(l) || collapsedLane(l) === "horizon")) h = i;
  }
  let end = h;
  while (h > 0 && end < lines.length && lines[end] !== "") end++;
  const bullets = (ls: readonly string[]): string[] => ls.filter((l) => l.startsWith("- "));
  const was = h < 0 ? [] : bullets(lines.slice(h, end));
  const made = make(was);
  if (h < 0 && made.length === 0) return text;
  let body: string[];
  if (h < 0) {
    const foot = lines.length - 1;
    body = [...lines.slice(0, foot), ...(lines[foot - 1] === "" ? [] : [""]), ...made, "", ...lines.slice(foot)];
  } else body = made.length === 0 ? [...lines.slice(0, h - 1), ...lines.slice(end)] : [...lines.slice(0, h), ...made, ...lines.slice(end)];
  return restated(text, body, was.length - bullets(made).length, "horizon");
}

/**
 * A published bundle's lines, changed for one reader, joined again: on a
 * clean render both byte counts re-solved, and `elements=` and the
 * sentinel's `hints=` (or `lane`'s) lowered by `gone` listed items (raised by a negative one); on a damaged one the
 * stated counts left as they were, so the damage stays readable
 * (`applyPreface`'s reason). Pure.
 */
function restated(original: string, body: readonly string[], gone: number, lane: "hints" | "horizon" = "hints"): string {
  const intact = readSentinel(original).intact && OPEN_RE.test(original.split("\n", 1)[0] ?? "");
  if (!intact) return body.join("\n");
  const lower = (line: string, field: string): string =>
    gone === 0 ? line : line.replace(new RegExp(`\\b${field}=(\\d+)`), (_m, n: string) => `${field}=${String(Math.max(0, Number(n) - gone))}`);
  const open = lower(body[0] ?? "", "elements");
  const tail = lower(lower(body[body.length - 1] ?? "", "elements"), lane);
  const build = (stated: string): string[] => [
    open.replace(BYTES_FIELD, `bytes=${stated}`),
    ...body.slice(1, -1),
    tail.replace(BYTES_FIELD, `bytes=${stated}`),
  ];
  const skeleton = byteLength(build("").join("\n"));
  return build(String(fixedPointTotal(skeleton, 2))).join("\n");
}

// ── one reader's Yesterday line, in a bundle delivered as published ─────────

/**
 * THE PUBLISHED BUNDLE'S YESTERDAY LINE, FOR ONE READER (review of P1,
 * 2026-10-25; self INTERFACE-GAPS §14). The turn-end's render is composed for
 * no reader, so its Yesterday line names every folder's chapters by title and
 * id — a folder set off among them. A session start that assembles reads the
 * line gated (`Counterpart#yesterdayFor` with a reader); one that delivers
 * the published bundle as it is now does too. The furniture under the
 * framing — every line between the context line and the first blank line,
 * which in a published bundle is the Yesterday line alone — is replaced by
 * the reader's own gated line (`forms`, widest first): the widest form no
 * longer in bytes than what it replaces, or nothing when none fits or there
 * is none. Nothing the published render said there is kept (fail closed),
 * and the bundle never grows. Furniture, so only the byte counts move. Pure.
 */
export function dayLineForReader(text: string, forms: readonly string[]): { text: string; changed: boolean } {
  const lines = text.split("\n");
  if (lines.length < 3) return { text, changed: false };
  // Under the context line; a bundle that carries none starts at its Yesterday line.
  const start = (lines[1] ?? "").startsWith("Yesterday") ? 1 : 2;
  let end = start;
  while (end < lines.length - 1 && lines[end] !== "") end++;
  const was = lines.slice(start, end);
  const room = byteLength(was.join("\n"));
  const form = forms.find((f) => f.trim().length > 0 && !f.includes("\n") && byteLength(f) <= room);
  const now = form === undefined ? [] : [form];
  if (now.length === was.length && now.every((l, i) => l === was[i])) return { text, changed: false };
  return { text: restated(text, [...lines.slice(0, start), ...now, ...lines.slice(end)], 0), changed: true };
}
