/**
 * WHERE AN EXCERPT MAY STOP (2026-12-22). An excerpt that ends in the middle of
 * a sentence can lose the part that changes what it says: "Priya is unhappy at
 * work, and please don't…" was read, and passed on, as "Priya is unhappy at
 * work". So an excerpt opens and closes on whole sentences, going past its room
 * by a bounded amount; what limits the sharing of a thing comes along with it;
 * and one that still has to stop short says so (`leftOut`).
 *
 * Every place that shows part of a memory's own words closes it here. Pure.
 */
import { abbreviationAt } from "./time.js";

/**
 * A break between paragraphs or list items, kept through the flattening of a
 * body into one line (`flattenKeepingBreaks`): one character, whitespace to
 * every other reader, and a sentence's end here. A single line break inside a
 * paragraph is not one: text wrapped by hand breaks in the middle of sentences.
 */
export const BREAK = "\u2029";
const BREAKS = /(?<![^\S\n])[^\S\n]*\n[^\S\n]*(?:(?:\n\s*)+|(?=(?:[-*+•]|\d{1,3}[.)])[^\S\n]))/gu;

/** `text` on one line, runs of whitespace as one space, its paragraph and list breaks as `BREAK`. `unbroken` takes them out again, character for character. */
export function flattenKeepingBreaks(text: string): string {
  return text
    .trim()
    .replace(BREAKS, BREAK)
    .replace(/[^\S\u2029]+/gu, " ")
    .replace(/ ?\u2029[\u2029 ]*/gu, BREAK);
}

export function unbroken(text: string): string {
  return text.replaceAll(BREAK, " ");
}

/**
 * What may end a sentence: a Latin stop (with its closing quotes or brackets)
 * before a space; the stops of scripts that put no space after them, or their
 * own; a kept break. Thai and other scripts with no stop have none, and take
 * the long-sentence path (`closeAt`). The look-behind here, and in `BREAKS`,
 * keeps a long run of stops or spaces from being tried from each of its characters.
 */
const STOP = /(?<![.!?…])([.!?…]+)(["'”’»)\]]*)(?=\s|$)|[。！？｡؟۔।॥։።။។]+["'”’」』》】）)\]]*|\u2029/gu;

/**
 * Short forms beside `time.ts#abbreviationAt`'s. Here a stop wrongly read as an
 * abbreviation only makes an excerpt longer, and one missed cuts a sentence, so
 * this list leans long where that one, which picks a line's first sentence, can't.
 */
const SHORT_FORM = /(?:^|[\s("'“‘])(?:Inc|Ltd|Co|Corp|Rev|Fr|Gen|Col|Capt|Lt|Sgt|Sen|Gov|Hon|approx|dept|est|vol|cf|ca|bzw|Hr|Mme|Mlle|Sra?|Srta|(?:\p{L}\.)+\p{L})$/u;
/** A number and a stop alone is a list's marker, or an hour ("at 5."): never an end by itself. */
const NUMBER = /(?:^|\s)\d{1,2}$/u;

/** True when the stop found by `STOP` ends a sentence. */
function ends(text: string, m: RegExpMatchArray): boolean {
  const at = m.index ?? 0;
  const stops = m[1];
  if (stops === undefined) return true;
  const closed = (m[2] ?? "").length > 0;
  if (stops === "." && !closed) {
    const before = text.slice(Math.max(0, at - 16), at);
    return !(NUMBER.test(before) || SHORT_FORM.test(before) || abbreviationAt(text, at, true));
  }
  // `"I can't stand it." she said`, `it hurts... but don't say`: the sentence goes on.
  return !/^\s+\p{Ll}/u.test(text.slice(at + m[0].length, at + m[0].length + 4));
}

/** The sentence ends of `text` from `from` to `to`, in order: each the offset just past its stop. */
export function* sentenceEnds(text: string, from: number, to: number): Generator<number> {
  // A little before, so a stop whose closing quote straddles `from` is seen whole.
  const re = new RegExp(STOP.source, STOP.flags);
  re.lastIndex = Math.max(0, from - 8);
  for (let m = re.exec(text); m !== null && m.index <= to; m = re.exec(text)) {
    const end = m[0] === BREAK ? m.index : m.index + m[0].length;
    if (end > to) return;
    if (end >= from && end > 0 && ends(text, m)) yield end;
  }
  if (text.length >= from && text.length <= to) yield text.length;
}

/** The first offset at or after `at` that isn't whitespace. */
function pastSpace(text: string, at: number): number {
  let i = at;
  while (i < text.length && /\s/u.test(text[i] as string)) i += 1;
  return i;
}

/**
 * WORDS THAT LIMIT WHO MAY BE TOLD, in English (a working list; ROADMAP's
 * suggestion): they only decide whether a sentence comes along with the one
 * before or after it, so a wrong guess costs a sentence and claims nothing.
 * What it misses: every other language, and a limit put another way ("Sam
 * would be crushed to hear it."). Those come along only when they are short
 * (`FOLLOW_CHARS`), which asks nothing of the words.
 */
const NOT = "(?:\\p{L}+n['’]t|(?:do|does|did|ca|wo|should|must|have|has|had|would|could)nt|not|never|cannot|nobody|no one|without|rather not)";
const LIMIT = new RegExp(
  [
    `\\b${NOT}\\b[^.!?]{0,60}\\b(?:tell(?:ing)?|told|say(?:ing)?|mention(?:ed|ing)?|repeat(?:ed|ing)?|shar(?:e|ed|ing)|pass(?:ed|ing)? (?:it|this|that|them)|spread|let (?:on|slip)|bring (?:it|this|that) up|find(?:ing)? out|hear(?:s|d|ing)? (?:of|it|this|that))\\b`,
    // "Know" and "see" only of somebody else: not "I don't know", not "I can't see it".
    `\\b${NOT} (?:want|let|like)\\b[^.!?]{1,40}\\b(?:know|see)\\b|\\b(?:must|should|need|may)(?:n['’]t| not) (?:ever )?know\\b|\\bnot to know\\b`,
    "\\b(?:nobody|no one|only (?:you|I|we)|just (?:you|us))\\b[^.!?]{0,20}\\bknows?\\b|\\b(?:has|have) no idea\\b",
    "\\bbetween (?:us|you and me|the two of us|ourselves)\\b|\\bjust for you\\b",
    "\\bin (?:strict |the strictest )?confidence\\b|\\bconfidential(?:ly)?\\b|\\bconfided\\b|\\boff the record\\b|\\bsecret(?:ly)?\\b|\\bhush[- ]hush\\b",
    "\\bke(?:ep|eps|pt|eping) (?:(?:it|this|that|them|all of (?:it|this)) )?(?:quiet|private|between|from|under wraps|to (?:your|my|him|her|them)sel(?:f|ves))\\b",
    "\\bnot a word\\b|\\bmum['’]s the word\\b|\\bforget you heard\\b|\\bstays? that way\\b|\\bsit(?:ting)? on (?:it|this|that)\\b|\\ba surprise for\\b",
  ].join("|"),
  "iu",
);

/**
 * A line kept near `limit`, closed on a sentence like any excerpt, for a line
 * too narrow for `leftOut`'s note: cut, it ends saying more follows.
 */
export function lineShown(text: string, limit: number): string {
  const { end, mid } = closeAt(text, 0, limit);
  return end === text.length ? text : `${text.slice(0, end)}${mid ? MORE : " (more)"}`;
}

/** Does this limit who may be told? (`LIMIT`.) */
export function limitsSharing(words: string): boolean {
  return LIMIT.test(words);
}

/** A sentence that limits sharing is shown whole up to this long; past it, the part around the limit. */
export const REQUEST_CHARS = 240;

/** Every sentence of `text` that limits who may be told, in order, with where the limit is in it. */
export function requestsIn(text: string): { readonly start: number; readonly words: string; readonly at: number; readonly end: number }[] {
  const out: { start: number; words: string; at: number; end: number }[] = [];
  if (!LIMIT.test(text)) return out;
  let from = 0;
  for (const end of sentenceEnds(text, 1, text.length)) {
    if (end <= from) continue;
    const start = pastSpace(text, from);
    const words = text.slice(start, end);
    const m = LIMIT.exec(words);
    if (m !== null) out.push({ start, words, at: m.index, end: m.index + m[0].length });
    from = end;
  }
  return out;
}

/** Whole sentences up to this far past an excerpt's end, or before its start, come along whatever they say: the general rule, in any language. */
export const FOLLOW_CHARS = 80;

/** How far past its room an excerpt may go to finish a sentence, and again to take in a limit on sharing: half its room, 200 at most. */
export function overOf(limit: number): number {
  return Math.min(200, Math.floor(limit / 2));
}

/** The most characters `closeAt` returns for a room of `limit`. */
export function mostShown(limit: number): number {
  return limit + 2 * overOf(limit);
}

export interface Close {
  readonly end: number;
  /** The words stop in the middle of a sentence. */
  readonly mid: boolean;
}

/**
 * WHERE AN EXCERPT THAT OPENS AT `from` CLOSES, with room for `limit`
 * characters. It finishes the sentence its room runs out in, when that ends
 * within `over` past it, and else steps back to the last sentence end that
 * keeps `keep` (the match's place); then the sentences that come along
 * (`alongAfter`). Never past `mostShown(limit)`. With no such end (one
 * very long sentence, or words with no stops) it closes at a word, `mid`.
 * `over` 0: nothing past the room, and nothing comes along.
 */
export function closeAt(text: string, from: number, limit: number, keep = from, over = overOf(limit)): Close {
  const hard = from + limit;
  if (text.length <= hard) return { end: text.length, mid: false };
  let near = -1;
  for (const end of sentenceEnds(text, Math.max(from + 1, keep), hard + over)) {
    near = end;
    if (end >= hard) break;
  }
  // A sentence end so early that most of the room goes unused says less than the part of a sentence would.
  if (near >= 0 && near >= from + limit * 0.5) return { end: alongAfter(text, near, over), mid: false };
  return { end: wordEnd(text, from, Math.max(limit, keep - from), keep), mid: true };
}

/**
 * The end of what comes along after a sentence that ends at `end`: through the
 * last sentence that limits sharing within `over`, else the whole sentences
 * within `FOLLOW_CHARS`.
 */
export function alongAfter(text: string, end: number, over: number): number {
  let limited = -1;
  let short = end;
  let from = end;
  for (const next of sentenceEnds(text, end + 1, end + over)) {
    if (limitsSharing(text.slice(from, next))) limited = next;
    if (next <= end + FOLLOW_CHARS) short = next;
    from = next;
  }
  return limited > 0 ? Math.max(limited, short) : short;
}

/** The last word's end within `limit` of `from`, not before `keep`; never on half an emoji. Text with no spaces is cut where it stands. */
function wordEnd(text: string, from: number, limit: number, keep: number): number {
  let end = Math.min(text.length, from + Math.max(1, limit));
  if (/\s/u.test(text[end] ?? " ")) return end;
  if (/[\ud800-\udbff]/.test(text[end - 1] ?? "")) end -= 1;
  const space = text.lastIndexOf(" ", end);
  return space >= keep && space > from + limit * 0.6 ? space : end;
}

/** What a line too narrow for a whole sentence, or for a note, ends with: words follow. Inside the line's width. */
export const MORE = "… (more)";

export interface Open {
  readonly start: number;
  /** The words open in the middle of a sentence. */
  readonly mid: boolean;
}

/**
 * WHERE AN EXCERPT AROUND [start, end) OPENS, with room for `limit`: at its
 * sentence's start, when that is within the room or `overOf` past it; and
 * earlier, while the match's sentence still finishes, for a sentence before it
 * that limits sharing or is short. Out of reach: at a word, `mid`.
 */
export function openAt(text: string, start: number, end: number, limit: number): Open {
  const over = overOf(limit);
  const back = Math.max(0, end - limit - over);
  // Every sentence start from a little before that to the match, in order.
  const starts: number[] = back === 0 ? [pastSpace(text, 0)] : [];
  for (const e of sentenceEnds(text, back, start)) {
    const s = pastSpace(text, e);
    if (s <= start && s !== starts[starts.length - 1]) starts.push(s);
  }
  const own = starts[starts.length - 1];
  if (own === undefined) {
    const from = Math.max(0, start - Math.floor(Math.max(0, limit - (end - start)) / 3));
    const space = from === 0 || /\s/u.test(text[from - 1] ?? "") ? from - 1 : text.indexOf(" ", from);
    // No space before the match (a script without them): opened where it stands.
    let at = space >= from - 1 && space < start ? space + 1 : from;
    if (at < start && /[\udc00-\udfff]/.test(text[at] ?? "")) at += 1;
    return { start: at, mid: at > 0 };
  }
  let from = own;
  // What comes before never costs the match's own sentence its end.
  const next = sentenceEnds(text, end, own + limit + over).next();
  const done = next.done === true ? end : next.value;
  for (let i = starts.length - 2; i >= 0; i--) {
    const s = starts[i] as number;
    if (own - s > Math.max(over, FOLLOW_CHARS)) break;
    const limits = limitsSharing(text.slice(s, starts[i + 1] as number));
    if (done - s > (limits ? limit + over : limit)) continue;
    if (limits || own - s <= FOLLOW_CHARS) from = s;
  }
  // Near the text's end the room would go unused: open earlier, still on a sentence.
  if (from + limit > text.length) from = starts.find((s) => s <= from && text.length - s <= limit) ?? from;
  return { start: from, mid: false };
}

/**
 * The start of a memory's words on one line, closed on a sentence, with what is
 * left out said after it (`leftOut`); all of them when they fit. Only as much of
 * a long body is read as the line could use; the rest is counted as written.
 */
export function headShown(body: string, limit: number, over = overOf(limit), id: string | null = null): string {
  const read = body.slice(0, limit * 4 + 1000);
  const rest = body.length - read.length;
  const flat = flattenKeepingBreaks(read);
  const { end, mid } = closeAt(flat, 0, limit, 0, over);
  const words = unbroken(flat.slice(0, end));
  return end === flat.length && rest === 0 ? words : `${words}${mid ? "…" : ""} ${leftOut(flat.length - end + rest, mid, id)}`;
}

/**
 * WHAT A CUT EXCERPT SAYS AFTER ITS WORDS: how much is left out, that it stops
 * inside a sentence when it does, and to open it: by its id where the line
 * around it doesn't show one (`id`). "…" alone was read as punctuation.
 */
export function leftOut(chars: number, mid: boolean, id: string | null = null): string {
  const n = String(Math.max(1, chars));
  return `[${mid ? "cut mid-sentence, " : ""}${n} more characters: ${id === null ? "open it" : `recall ${id}`}]`;
}
