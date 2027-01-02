/**
 * Deliberate recall's ADDRESS paths — a memory asked for by id or by its exact
 * title — and the pieces the two question modes share (Release B, 2026-10-03).
 *
 * A QUESTION is not answered here any more. `recall` with a question takes a
 * required `mode`: `facts` (`facts.ts`) or `meaning` (`meaning.ts`), each its
 * own path with its own ranking and its own result, so tuning one cannot leak
 * into the other. What was here — the question re-tiered off `Recall.build()`
 * into vivid / quiet / dim, the hard gates effort could not overturn, the dim
 * cap, the recent-session lead — is retired with it (the build plan,
 * `~/counterparts-notes/2026-10-03-deliberate-recall-build-plan.md`).
 *
 * **The two kinds of ask never blur** (§9.1 G1). A handle EXPANDS:
 * `store.resolve`, exact title match, and if neither answers, not-found —
 * there is no search fallback in this file, and a test asserts a near-miss
 * handle returns nothing rather than the memory a fuzzy match would have
 * found. Expansion degrading into fuzzy search is how a precise question
 * quietly becomes a vibe.
 *
 * Shared: `embedQuestion` (both modes and the console's `ask`), `provenanceOf`
 * / `provenanceParts` (where a row came from), the size constants, the
 * journal gloss.
 */
import { shownBody } from "../../core/self/mentions.js";
import { homedir } from "node:os";

import type { Counterpart } from "../../core/counterpart.js";
import { sessionsHere } from "../../core/coverage/index.js";
import { wireChars } from "../../core/fit/index.js";
import { HANDOFF_META_SCOPE, handoffAuthorship, handoffTitle, isHandoffDoc, sessionWords } from "../../core/handoff/index.js";
import { belowReach, strength } from "../../core/physics/index.js";
import type { MemoryPhysics } from "../../core/types.js";
import { FORGOTTEN_REASONS, headOf, isSelfPage, standingOf } from "../../core/recall/index.js";
import { letGoOn } from "../../core/bring-back.js";
import { RECURRING_META, datesWas } from "../../core/prospective/index.js";
import type { ReminderWas } from "../../core/prospective/index.js";
import { earlierHandoffOf, stemTerm } from "../../core/store/index.js";
import type { MemoryRow, ProseDoc } from "../../core/store/index.js";
import { parseChapterAddress, resolveChapter } from "../../core/self/chapter-address.js";
import { nightKindOf, readNight } from "./nights.js";
import type { NightSummary } from "./nights.js";
import { REQUEST_CHARS, closeAt, limitsSharing, openAt, overOf, requestsIn, sentenceEnds } from "../../core/excerpt.js";
import { localStamp } from "../../core/time.js";
import { UNBOUND_SESSION } from "../../core/types.js";
import { cardFactHidden } from "../../core/person-card.js";
import { CLAUDE_AI_SCOPE } from "../hosts.js";
import type { SemanticSource } from "../../core/recall/index.js";

// ── the result's size, which is a capability of the HOST, not a preference ──
//
// MEASURED 2026-09-04: three `recall` calls in one session returned 7, 8 and 12
// memories as FULL BODIES — 73,000 to 122,000 characters — and every one of the
// three overflowed the host's tool-result ceiling. An answer the host truncates
// is not a smaller answer, it is no answer, and the model that asked cannot tell
// the difference between "nothing came" and "too much came".
//
// This is scar §2.18's rule (the injection ceiling is a host capability) applied
// to the OTHER direction of the same wire. The ambient path has had a byte
// budget since day one (`BUDGET_BYTES`); the deliberate path had none.
//
// The numbers: a LIST answers "which memories", so 300 characters is enough to
// recognize one and decide whether to ask for it; the id path answers "what did
// it say", so it gets an order of magnitude more each; and the total is bounded
// below the smallest tool-result ceiling this package has met.

/** Characters of body per memory in a LIST answer (facts mode's excerpts). */
export const RECALL_EXCERPT_CHARS = 300;
/**
 * Characters of body per memory when the caller asked for it BY ID: ONE PART
 * of it (2026-09-28, build B: was 4,000 with no way to read further). A longer
 * body comes in parts — `part: 2`, `3`, … — so a dream's merge, a journal or a
 * multi-chapter episode can be read whole through this door.
 */
export const RECALL_BODY_CHARS = 8_000;
/** Total characters of one LIST (question) result's answer, across every memory. */
export const RECALL_RESULT_CHARS = 12_000;
/**
 * THE BY-ID RESULT'S ROOM (2026-09-28; review of #278: a 40,000-character
 * content cap came to 72,900 on the wire). Measured on the SERIALISED
 * memories, as they leave — pretty-printed JSON, a non-ASCII character
 * counted as three (`fit/wireChars`: the ceiling is in tokens) — and counted
 * TWICE, because a result carries its payload as text and as
 * `structuredContent` and a host may count both. About 19k tokens, under the
 * ~25k-token ceiling with room for the rest of the result. Ids past it WAIT,
 * named, for the next call.
 *
 * 2026-10-02: Claude Code counts only `structuredContent`, so one copy is
 * about 28,000 — under `fit/TOOL_RESULT_CEILING` (40,000) with room, and kept.
 */
export const RECALL_ID_RESULT_CHARS = 56_000;
/**
 * How many ids one `ids` call may expand (2026-09-28: was 3). An index — a
 * dream's, a reflection's — offers lines and names this lookup; a batch of
 * them is the lookup's normal shape. Still effort, not enumeration.
 */
export const RECALL_MAX_IDS = 10;

/** One memory as it goes on the wire: an excerpt, plus what was left off. */
export interface BoundedMemory {
  readonly id: string;
  readonly kind: string;
  readonly title: string | null;
  /** A journal entry, not a memory — see `Recalled.journal`. */
  readonly journal: boolean;
  /** The body, cut to the applicable budget. */
  readonly excerpt: string;
  /** The full body's length, so "there is more" is a number, not a guess. */
  readonly bodyChars: number;
  /** True when `excerpt` is shorter than the body. */
  readonly truncated: boolean;
  /** By id: which part of the body this is, and how many parts it has. */
  readonly part?: number;
  readonly parts?: number;
  /** Its standing in a contradiction, or that it was replaced (`recall/standing.ts`). */
  readonly standing?: string;
  /** It was forgotten and no search finds it — see `letGoField`. */
  readonly letGo?: string;
  /** Where it came from — see `Recalled.from`. */
  readonly from?: string;
  /** Asked for as one chapter: its address, and its moments' ids — see `Recalled.address`. */
  readonly address?: string;
  readonly moments?: readonly string[];
}

export interface BoundedResult {
  readonly memories: readonly BoundedMemory[];
  /** Any body was cut. */
  readonly truncated: boolean;
  /** Memories dropped whole because the total budget ran out (always 0 by
   *  id, where ids past the room WAIT instead). */
  readonly droppedForBudget: number;
  readonly chars: number;
  /** By id: the ids the result had no room for, in the order asked — ask again for them. */
  readonly waiting?: readonly string[];
}

/**
 * BY ID, IN PARTS (2026-09-28, build B). Each body is read as parts of
 * `pageChars`; `part` (from 1) picks which part of every body asked for. The
 * parts are exact slices, so they join back into the whole. Ids past the total
 * WAIT — named, in order — rather than being cut or dropped. The first always
 * fits (a part is smaller than the total).
 */
export function boundById(
  memories: readonly Recalled[],
  part: number = 1,
  pageChars: number = RECALL_BODY_CHARS,
  totalChars: number = RECALL_ID_RESULT_CHARS,
): BoundedResult {
  const out: BoundedMemory[] = [];
  const waiting: string[] = [];
  let chars = 0;
  let truncated = false;
  const p = Number.isInteger(part) && part >= 1 ? part : 1;
  let wire = 0;
  for (const m of memories) {
    const parts = Math.max(1, Math.ceil(m.body.length / pageChars));
    const excerpt = p > parts ? "" : m.body.slice((p - 1) * pageChars, p * pageChars);
    const item: BoundedMemory = {
      id: m.id,
      kind: m.kind,
      title: shownTitle(m.title),
      journal: m.journal,
      excerpt,
      bodyChars: m.body.length,
      truncated: parts > 1,
      part: p,
      parts,
      ...(m.standing === undefined ? {} : { standing: m.standing }),
      ...(m.letGo === undefined ? {} : { letGo: m.letGo }),
      ...(m.from === undefined ? {} : { from: m.from }),
      ...(m.address === undefined ? {} : { address: m.address }),
      ...(m.moments === undefined ? {} : { moments: [...m.moments] }),
    };
    // As it leaves: serialised, weighted, both copies.
    const cost = 2 * wireChars(JSON.stringify(item, null, 2));
    if (waiting.length > 0 || (out.length > 0 && wire + cost > totalChars)) {
      waiting.push(m.id);
      continue;
    }
    if (parts > 1) truncated = true;
    chars += excerpt.length;
    wire += cost;
    out.push(item);
  }
  return { memories: out, truncated, droppedForBudget: 0, chars, ...(waiting.length > 0 ? { waiting } : {}) };
}

/**
 * FADED, for both question modes (Release B, 2026-10-03; agreed between the
 * facts and meaning builders): since 2026-10-10 (Group 1, review 03 C2) a
 * memory has faded when it is BELOW REACH — strength under physics' `REACH`,
 * the one threshold ambient recall leaves out and deliberate recall labels
 * faded (facts mode ranks it with the rest, its words shown, since
 * 2026-10-10; meaning mode lists it after the arc). It replaces `FADED_RETAINED` (kept
 * 0.2 of its strength, which with S >= 60 could not fire before ~96 lived
 * days), so "faded" means one thing everywhere. The identity band is never
 * faded. A memory written low (a 0.25 note of a kind whose salience weighs
 * 0.4, about 0.10) reads faded from birth: it was never in reach.
 */
export function hasFaded(p: MemoryPhysics, day: number): boolean {
  return belowReach(p, day);
}

/**
 * A text cut to `limit` characters exactly, at a word when one is near, the
 * ellipsis inside the budget: the last resort when an answer has no room at
 * all. A memory's words close on a sentence instead (`headExcerpt`).
 */
export function cutExcerpt(body: string, limit: number): string {
  if (body.length <= limit) return body;
  const hard = body.slice(0, Math.max(0, limit - 1));
  const space = hard.lastIndexOf(" ");
  return `${space > limit * 0.6 ? hard.slice(0, space) : hard}…`;
}

/**
 * Where a moved excerpt's match sits (`focusExcerpt`), so a smaller cut for
 * room can be made again around it (`refocus`). Offsets into the excerpt.
 */
export interface ExcerptFocus {
  /** The match kept: the window's heaviest term. */
  readonly start: number;
  readonly end: number;
  /** The head's first sentence kept in front: its length (variant B). Absent: no head part. */
  readonly lead?: number;
  /** Where the window's words begin, after the " … " (or " ", or "…") that joins them on. */
  readonly from: number;
}

/** A query-focused excerpt (`focusExcerpt`): its words, and where the match sits in them. */
export interface FocusedExcerpt {
  readonly text: string;
  /** Absent when the excerpt is the body's head. */
  readonly focus?: ExcerptFocus;
  /** In the body's head: the question's heaviest match, so a smaller cut keeps it (`refocus`). */
  readonly match?: { readonly start: number; readonly end: number };
  /** It opens, breaks off or closes in the middle of a sentence (`core/excerpt.ts`): the reader is told so. */
  readonly mid?: true;
}

/** The head part kept in front of a moved window: at most this many characters (variant B, 2026-12-01). */
export const EXCERPT_LEAD_CHARS = 100;
/**
 * THE MARGIN TO MOVE (variant B): the window must hold a term the head does
 * not, weighing at least this share of the question's heaviest term. A
 * common word the window adds (one the ranking weighs little) does not move
 * it; the bench's breaks were windows that slid onto such words.
 */
export const EXCERPT_MOVE_SHARE = 0.5;

/**
 * THE PART THE QUESTION REACHES (QX1, 2026-12-01; OM-3: 26 of 190 misses had
 * the answer inside a memory shown, past its 300-character head) — cue-
 * dependent recall: a cue brings back the part of a memory it matches, not
 * only the memory's first line.
 *
 * `weights` are the question's terms, STEMMED (`stemTerm`, as the index is),
 * each with its weight in the answer's ranking (its rarity, `words` in
 * facts.ts). A window's score is the summed weight of the DISTINCT terms it
 * holds. It moves only when (1) it scores strictly more than the head AND (2)
 * it holds a term the head lacks weighing at least `EXCERPT_MOVE_SHARE` of the
 * question's heaviest term. Otherwise — a tie, a gain of common words only, no
 * term, or a body that fits — it is the head. Among windows that qualify the
 * best score wins; a tie goes to the earliest.
 *
 * VARIANT B (2026-12-01, from the OM-3 re-run: the head often holds the main
 * fact or the date, and windows that dropped it broke about 5 answers): a
 * moved excerpt KEEPS the head's first sentence (up to `EXCERPT_LEAD_CHARS`,
 * at a word), then " … ", then the window in the room left. When that sentence
 * only repeats the title (`title`), which the head line already shows, the
 * window has the room alone, "…" in front.
 *
 * WHOLE SENTENCES (2026-12-22, `core/excerpt.ts`): head, head part and window
 * each close on a sentence, so the words can run past `limit`, by
 * `mostShown(limit) - limit` at most (and the head part's own), or stop short
 * of it; `mid` says when no such end was in reach.
 */
export function focusExcerpt(body: string, weights: ReadonlyMap<string, number>, limit: number, title: string | null = null): FocusedExcerpt {
  if (body.length <= limit) return { text: body };
  if (limit < 20) return { text: cutExcerpt(body, limit), mid: true };
  if (weights.size === 0) return headExcerpt(body, limit);
  const hits: { start: number; end: number; term: string }[] = [];
  for (const m of body.matchAll(/[a-z0-9]+/gi)) {
    if (m[0].length < 2) continue;
    const term = stemTerm(m[0].toLowerCase());
    if (weights.has(term)) hits.push({ start: m.index, end: m.index + m[0].length, term });
  }
  if (hits.length === 0) return headExcerpt(body, limit);
  // The matches in the head's room keep their sentence, whichever way it closes;
  // and the room alone decides whether to move, not the words past it that
  // finish a sentence: a head that ran on to a match would hide what follows it.
  const within = hits.filter((h) => h.end < limit);
  let first: { start: number; end: number; term: string } | undefined;
  for (const h of within) if (first === undefined || (weights.get(h.term) ?? 0) > (weights.get(first.term) ?? 0)) first = h;
  const head: FocusedExcerpt = { ...headExcerpt(body, limit, within[within.length - 1]?.end ?? 0), ...(first === undefined ? {} : { match: { start: first.start, end: first.end } }) };
  const score = (terms: Iterable<string>): number => {
    let s = 0;
    for (const t of new Set(terms)) s += weights.get(t) ?? 0;
    return s;
  };
  const headTerms = new Set(within.map((h) => h.term));
  const headScore = score(headTerms);
  const heaviest = Math.max(...weights.values());
  const { text: lead, mid: leadMid } = leadOf(body, title, limit);
  // The window's room: what the head part and its " … " leave.
  const room = lead.length === 0 ? limit - 1 : limit - lead.length - 3;
  if (room < 20) return head;
  // The best qualifying cluster of hits that fits in the window. Each cluster
  // remembers its heaviest hit (the earliest of equals): the focus a smaller
  // cut keeps, so a cheap term that opens the cluster never crowds out the
  // rare one at 150 or 60 (review of #900).
  const budget = room - 2;
  type Hit = { start: number; end: number; term: string };
  let best: { start: number; end: number; score: number; heavy: Hit } | null = null;
  for (let i = 0; i < hits.length; i++) {
    const from = hits[i] as Hit;
    if (from.start < lead.length) continue;
    const terms: string[] = [];
    let end = from.end;
    let heavy = from;
    for (let j = i; j < hits.length; j++) {
      const h = hits[j] as Hit;
      if (h.end - from.start > budget) break;
      terms.push(h.term);
      end = h.end;
      if ((weights.get(h.term) ?? 0) > (weights.get(heavy.term) ?? 0)) heavy = h;
    }
    const gains = terms.some((t) => !headTerms.has(t) && (weights.get(t) ?? 0) >= EXCERPT_MOVE_SHARE * heaviest);
    if (!gains) continue;
    const s = score(terms);
    if (best === null || s > best.score) best = { start: from.start, end, score: s, heavy };
  }
  if (best === null || best.score <= headScore) return head;
  // The window's words: the body after the head part, which they follow.
  let partFrom = lead.length;
  while (partFrom < body.length && body[partFrom] === " ") partFrom += 1;
  const part = body.slice(partFrom);
  return joinHead(body.slice(0, lead.length), part, best.heavy.start - partFrom, best.heavy.end - partFrom, limit, false, leadMid, best.start - partFrom, best.end - partFrom);
}

/**
 * The request in `text` (a sentence that limits who may be told,
 * `excerpt.ts#requestsIn`) that `shown` leaves out, the nearest to the match
 * (`at`, in `shown`; else to its end); a request or a promise before a sentence
 * that only says something is kept back. Null when it leaves none out.
 */
export function requestLeftOut(shown: string, text: string, at?: number): string | null {
  const out = requestsIn(text).filter((r) => {
    // A long one is shown when its limit is, with the few words after it.
    const part = r.words.length <= REQUEST_CHARS ? r.words : r.words.slice(r.at, r.end + 24);
    return !shown.includes(part);
  });
  if (out.length === 0) return null;
  const asks = out.filter((r) => r.asks);
  const held = asks.length > 0 ? asks : out;
  const near = text.indexOf(at === undefined ? shown.replace(/…$/u, "").slice(-40) : shown.slice(at, at + 40).replace(/…$/u, ""));
  const first = held.reduce((a, r) => (Math.abs(r.start + r.at - near) < Math.abs(a.start + a.at - near) ? r : a));
  if (first.words.length <= REQUEST_CHARS) return first.words;
  const part = excerptAround(first.words, first.at, first.end, REQUEST_CHARS / 2);
  return `${part.from > 0 ? "…" : ""}${part.text}`;
}

/**
 * `focusExcerpt`, with the request it leaves out beside it (`asked`), shown
 * after what is left out: a thing told in confidence is never shown with the
 * confidence hidden, so far as the word list knows one. Added, not swapped in for
 * other words: swapped in, more of what used to be shown was gone (measured).
 */
export function focusWithRequest(body: string, weights: ReadonlyMap<string, number>, limit: number, title: string | null = null): FocusedExcerpt & { readonly asked?: string } {
  const e = focusExcerpt(body, weights, limit, title);
  const asked = e.text.length === body.length ? null : requestLeftOut(e.text, body, (e.focus ?? e.match)?.start);
  return asked === null ? e : { ...e, asked };
}

/** The body's head, closed on a sentence (`closeAt`); `keep`: the last match in it. */
function headExcerpt(body: string, limit: number, keep = 0): FocusedExcerpt {
  const { end, mid } = closeAt(body, 0, limit, keep);
  return mid ? { text: `${body.slice(0, end)}…`, mid: true } : { text: body.slice(0, end) };
}

/**
 * The head part kept in front of a moved window: the body's first sentence and
 * what comes along with it (whole sentences inside `cap`, a limit on sharing a
 * little past it); a longer first sentence whole up to half the excerpt's room,
 * 200 at most; else its first `cap` characters at a word, `mid`. Empty when it
 * only says the title again.
 */
function leadOf(body: string, title: string | null, limit: number, cap = EXCERPT_LEAD_CHARS): { readonly text: string; readonly mid: boolean } {
  const [first] = sentenceEnds(body, 1, Math.max(cap, overOf(limit)));
  if (first === undefined) return { text: capWords(body, cap), mid: true };
  let end = first;
  let from = first;
  for (const next of sentenceEnds(body, first + 1, first + overOf(limit))) {
    if (next <= cap || limitsSharing(body.slice(from, next))) end = next;
    from = next;
  }
  const text = body.slice(0, end);
  const words = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/^the /, "");
  // Said again by the head line above; a limit that came along with it isn't.
  if (title !== null && words(body.slice(0, first)) === words(title) && !limitsSharing(body.slice(first, end))) return { text: "", mid: false };
  return { text, mid: false };
}

/** `text` cut to at most `cap` characters at a word, no mark (the " … " that follows is the mark). */
function capWords(text: string, cap: number): string {
  if (text.length <= cap) return text;
  let hard = text.slice(0, cap);
  if (isHighSurrogate(hard.charCodeAt(hard.length - 1))) hard = hard.slice(0, -1);
  const space = text[cap] === " " ? hard.length : hard.lastIndexOf(" ");
  return (space > cap * 0.5 ? hard.slice(0, space) : hard).replace(/[\s,;:–—-]+$/, "");
}

/**
 * The head part, then the window placed on [clusterStart, clusterEnd) of
 * `part` in the room left, all within `limit`: "<lead> … <window>". `gap`
 * says the window's words do not follow the head part's directly; when they
 * do and the window is not cut in front, a space joins them. No head part:
 * "…<window>", or the window alone when it opens the body. The focus kept is
 * [start, end) of `part`.
 */
function joinHead(lead: string, part: string, start: number, end: number, limit: number, gap: boolean, mid: boolean, clusterStart = start, clusterEnd = end): FocusedExcerpt {
  const room = lead.length === 0 ? limit - 1 : limit - lead.length - 3;
  const w = excerptAround(part, clusterStart, clusterEnd, room);
  const joint = w.from > 0 || gap ? (lead.length === 0 ? "…" : " … ") : lead.length === 0 ? "" : " ";
  const from = lead.length + joint.length;
  const shift = from - w.from;
  return {
    text: `${lead}${joint}${w.text}`,
    focus: { start: start + shift, end: end + shift, ...(lead.length === 0 ? {} : { lead: lead.length }), from },
    ...(mid || w.mid ? { mid: true as const } : {}),
  };
}

/**
 * An excerpt cut again, smaller, for room (`renderFacts` steps 300 → 150 → 60):
 * it stays on its match, a head's as well as a moved one's. At 150 the head part is cut to half its
 * room at a word; below that it is dropped and the window has the room alone.
 * `mid`: the excerpt it is cut from was already cut inside a sentence.
 */
export function refocus(text: string, focus: ExcerptFocus | undefined, limit: number, mid = false, match: FocusedExcerpt["match"] = undefined): FocusedExcerpt {
  const was = mid ? { mid: true as const } : {};
  if (text.length <= limit) return { text, ...was };
  if (limit < 20) return { text: cutExcerpt(text, limit), mid: true };
  if (focus === undefined) {
    if (match === undefined || match.end <= limit) return { ...headExcerpt(text, limit, match?.end), ...was };
    return joinHead("", text, match.start, match.end, limit, false, mid);
  }
  const whole = focus.lead === undefined || limit < 150 ? "" : text.slice(0, focus.lead);
  const lead = capWords(whole, Math.floor(EXCERPT_LEAD_CHARS / 2));
  return joinHead(lead, text.slice(focus.from), focus.start - focus.from, focus.end - focus.from, limit, true, mid || lead.length < whole.length);
}

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

/**
 * The part of `text` around the span [start, end), with room for `limit`
 * (`focusExcerpt`; also the smaller excerpts an answer short of room steps
 * down to): opened and closed on whole sentences where they are in reach
 * (`core/excerpt.ts`), "…" where it closes inside one. `from`: where in `text`
 * it opens; what is in front is the caller's to mark.
 */
export function excerptAround(text: string, start: number, end: number, limit: number): { readonly text: string; readonly from: number; readonly mid: boolean } {
  if (text.length <= limit) return { text, from: 0, mid: false };
  const spanEnd = Math.min(end, start + Math.max(1, limit - 1));
  const open = openAt(text, start, spanEnd, limit);
  const close = closeAt(text, open.start, limit, spanEnd);
  return { text: `${text.slice(open.start, close.end)}${close.mid ? "…" : ""}`, from: open.start, mid: open.mid || close.mid };
}

/**
 * A journal entry, not a memory — the owner's ruling of 2026-09-04 (§I14).
 *
 * The chapter stays RECALLABLE: a chapter about the lighthouse conversation may
 * rightly come to mind, and filtering it would answer a question worse than
 * labelling it does. What it must never be is mistaken for a memory — it is the
 * first-person ACCOUNT a memory was made from, it sits outside every sleep phase
 * (`sleep/types.ts#isJournal`), and the physics printed beside it is recorded and
 * never acted on. The dashboard has said so on the row since #33; this is the
 * same sentence at the other two doors.
 *
 * The predicate is `ProseDoc.type`, the same field `isJournal` reads off the row,
 * so the label cannot disagree with the rest of the system about what a chapter
 * is. `kind` stays PHYSICS kind: a chapter is usually `kind: "self"`, which is
 * exactly the ambiguity this boolean resolves rather than overwrites.
 */
export const JOURNAL_GLOSS =
  "A row marked journal: true is a chapter — the first-person account a memory was made from, not a memory. It is outside decay, dedup and the prune, and it is not a claim about the world the way a memory is.";

/** One memory asked for by address, whole. */
export interface Recalled {
  readonly id: string;
  readonly kind: string;
  readonly title: string | null;
  /** True for an `epi_` chapter (`ProseDoc.type === "episode"`). See `JOURNAL_GLOSS`. */
  readonly journal: boolean;
  readonly body: string;
  /** Base-level strength today (`physics#strength`). */
  readonly strength: number;
  /**
   * Its standing (2026-09-29, `recall/standing.ts`): earlier, corrected by,
   * disagrees with, unsettled — and, asked for by id, replaced by. Read
   * before the body, so an old memory never reads as current.
   */
  readonly standing?: string;
  /** It was forgotten, and when (`letGoField`): opened by id, it reads as kept while no search finds it. */
  readonly letGo?: string;
  /**
   * WHERE IT CAME FROM (2026-09-30, the continuity test): the session that
   * wrote it, the directory, and when — `session a1b2c3d4, ~/random, 09-30
   * 17:41`. With several sessions at work at once, a session asking what
   * happened could not tell its own directory's evening from the release work
   * next door. Read off the row (`origin_session`, `origin_scope`,
   * `created_at`); a row from before any of them was recorded says less, and
   * "an earlier session" when it names none. Never backfilled.
   */
  readonly from?: string;
  /**
   * ASKED FOR AS ONE CHAPTER (`epi_…#N`, 2026-10-03): the address; the id
   * above is then the episode's, the body that chapter's words, and
   * `moments` the ids its session wrote during it (`self/chapter-address.ts`).
   */
  readonly address?: string;
  readonly moments?: readonly string[];
}

export type DeliberateReason =
  | "expanded"
  | "handle-unknown"
  | "handle-ambiguous"
  /** The night asked for a row from a folder that doesn't export (`core/dream/slices.ts`). */
  | "closed-to-the-night"
  | "no-argument"
  | "both-arguments"
  | "ids-too-many"
  /** A question alone reached the address dispatcher: it is answered by a mode (`facts.ts`, `meaning.ts`). */
  | "question-needs-mode";

export interface DeliberateResult {
  readonly path: "handle" | "none";
  /** Always `none` here: an address is not scored, so no channel is asked. */
  readonly semantic: SemanticSource;
  readonly reason: DeliberateReason;
  readonly memories: readonly Recalled[];
  /** How many ids or matches the address considered. */
  readonly considered: number;
  /**
   * LIVE ROWS in the store — the denominator an aggregation question needs, and
   * not the same number as the wake preface's "N memories".
   *
   * `store.list({ archived: false })` returns every unarchived row: memories,
   * the schemas (entities, beliefs, and the identity core `install --name`
   * mints), and the journal's episodes. A store a reader made by following the
   * documented path and then wrote two notes into answers `3 live`, not `2` —
   * the third row is the identity core (found 2026-09-04, when a captured
   * example reproduced one higher than the page said).
   *
   * The COUNT is right for what it is; the word was the problem, so every label
   * over this field says "live rows".
   */
  readonly storeSize: number;
  /** Ids a handle matched when the handle was ambiguous. Ids only, no bodies. */
  readonly ambiguous: readonly string[];
  /** The `ids` path only: what happened to each id asked for, in the order
   *  asked. A multi-id lookup is still a DIRECT lookup, so each id's refusal is
   *  stated by name rather than folded into one total (§9.1 G5). */
  readonly perId?: readonly PerIdOutcome[];
  /**
   * A DREAM OR A REFLECTION asked for by its id (`drm_…`, `rfl_…`,
   * 2026-10-20): a read-only summary (`nights.ts`). Beside `memories`, never
   * in it — a night is not a memory, so nothing that credits an open, marks a
   * memory seen or logs a title's resolution reads this field.
   */
  readonly nights?: readonly NightSummary[];
  /** Set when the handle was a night's id, so a refusal says a night's words, not a memory's. */
  readonly nightAsked?: "dream" | "reflection";
}

export interface DeliberateInput {
  readonly handle?: string;
  /** Named only so that a question sent WITH an address is refused as
   *  `both-arguments`; a question alone is a mode's (`question-needs-mode`). */
  readonly question?: string;
  /** Full bodies for memories the caller already has the ids of — the follow-up
   *  to a list, and the reason the list can afford to be excerpts. */
  readonly ids?: readonly string[];
}

export interface DeliberateOptions {
  readonly sessionId: string;
  /** What a night's reader may not open (`core/dream/slices.ts`); absent for everyone else. */
  readonly closed?: ReadonlySet<string>;
  /**
   * THE FOLDER THE ASKER IS IN (2026-12-04, handoff INTERFACE-GAPS §2): a
   * handoff opens only for a reader in the folder it was left in, the folder
   * `recall "handoffs"` lists it for. Given by every session's door (the MCP
   * server), empty included, which is no folder and opens none; absent only
   * for the owner's console, which reads every row.
   */
  readonly scope?: string;
}

/**
 * ONE EMBEDDING OF A DELIBERATE QUESTION, and every way it can decline, by name
 * — the vector both modes take in their context. Shared by the callers that
 * ask deliberately: the MCP `recall` tool and the console's `ask`
 * (2026-09-24). Structural on the embedder (`vector()` is all it needs), so
 * this file still imports no other adapter. Never throws.
 */
export async function embedQuestion(
  embedder: { vector(text: string): Promise<number[] | null> } | null,
  question: string,
): Promise<{ vector: number[] | null; semantic: SemanticSource }> {
  if (embedder === null) return { vector: null, semantic: "embedder-off" };
  try {
    const vector = await embedder.vector(question);
    return vector === null || vector.length === 0
      ? { vector: null, semantic: "embed-failed" }
      : { vector, semantic: "in-line" };
  } catch {
    return { vector: null, semantic: "embed-failed" };
  }
}

const EMPTY = {
  semantic: "none" as SemanticSource,
  memories: [] as readonly Recalled[],
  considered: 0,
  storeSize: 0,
  ambiguous: [] as readonly string[],
};

/** Live memories, the same count every answering path reports. Never throws:
 *  a refusal must not become a crash because the census failed. */
function liveCount(counterpart: Counterpart): number {
  try {
    return counterpart.store.list({ archived: false }).length;
  } catch {
    return 0;
  }
}

/**
 * The dispatcher. EXACTLY ONE argument: two is a caller who does not know which
 * question they are asking, and answering the more convenient one is how the
 * expansion path quietly becomes the search path.
 */
export function deliberateRecall(
  counterpart: Counterpart,
  input: DeliberateInput,
  opts: DeliberateOptions,
): DeliberateResult {
  const hasHandle = typeof input.handle === "string" && input.handle.trim().length > 0;
  const hasQuestion = typeof input.question === "string" && input.question.trim().length > 0;
  const askedIds = (input.ids ?? []).map((s) => s.trim()).filter((s) => s.length > 0);
  const hasIds = askedIds.length > 0;
  // THREE kinds of ask, still exactly one per call. `ids` is the follow-up to
  // a list — "give me those in full" — and mixing it with a question is the
  // same caller confusion `both-arguments` already refuses.
  if ([hasHandle, hasQuestion, hasIds].filter(Boolean).length > 1) {
    return { path: "none", reason: "both-arguments", ...EMPTY, storeSize: liveCount(counterpart) };
  }
  // A night asked for alone, by its handle, comes whole (2026-10-26, OL1b).
  if (hasHandle) return expandHandle(counterpart, (input.handle as string).trim(), opts, { wholeNight: true });
  if (hasIds) return expandIds(counterpart, askedIds, opts);
  // A question is a MODE's (`facts.ts`, `meaning.ts`), never this file's.
  if (hasQuestion) return { path: "none", reason: "question-needs-mode", ...EMPTY, storeSize: liveCount(counterpart) };
  // The REAL store size, even on a refusal. A caller who misspelled the argument
  // name got `storeSize: 0` here until 2026-09-04, which reads as "your store is
  // empty" — the wrong problem, stated confidently, at exactly the moment the
  // caller is already unsure what they did wrong (cold-stranger review, §6.9).
  return { path: "none", reason: "no-argument", ...EMPTY, storeSize: liveCount(counterpart) };
}

/**
 * THE EXPANSION PATH. Exact by construction: an id that resolves, or a title
 * that matches exactly after trimming and case-folding. No scoring, no cues, no
 * `store.search` — this function does not import one.
 *
 * Withholding is STATED here (§9.1 G5): a direct lookup that answers "nothing"
 * where something exists would be a lie, so the refusal names itself. In a
 * list (facts mode), the same material is dropped silently, because a list
 * that announces its gaps is a list that leaks their existence.
 *
 * THE EXCEPTIONS read as not-found, never as a refusal: the self page, a
 * denied (removed) id, and since 2026-12-04 a handoff left in another folder
 * than the asker's (`opts.scope`). Each is a row this reader has no door to,
 * and "refused" would tell it the row is there.
 */
export function expandHandle(
  counterpart: Counterpart,
  handle: string,
  opts: DeliberateOptions,
  /** `wholeNight`: a night's journal and entry uncut (the handle path); among `ids`, a summary. */
  how: { readonly wholeNight?: boolean } = {},
): DeliberateResult {
  const store = counterpart.store;
  const storeSize = store.list({ archived: false }).length;
  // The expansion path scores nothing, so no channel is consulted and none is
  // reported dark: `none` here means "not asked", not "asked and empty".
  const base = {
    path: "handle" as const,
    semantic: "none" as SemanticSource,
    storeSize,
    ambiguous: [] as readonly string[],
  };

  // A CHAPTER ADDRESS, `epi_…#N` (Release B, 2026-10-03): the answers name
  // chapters this way (meaning mode's arc), so the address reads that one
  // chapter — its words, and the moments its session wrote during it — by
  // `self/chapter-address.ts#resolveChapter`. Exact, like every other
  // address: an episode or a chapter that is not there is not-found.
  if (parseChapterAddress(handle) !== null) return expandChapter(counterpart, handle.trim(), opts, base);

  // A NIGHT, `drm_…` or `rfl_…` (2026-10-20): the wake names last night's
  // dream and the share its reflection by id, and the id now opens. Exact,
  // like every address (`nights.ts`).
  const night = nightKindOf(handle);
  if (night !== null) {
    const got = readNight(counterpart, handle, { whole: how.wholeNight === true });
    if (!got.ok) return { ...base, reason: got.reason, memories: [], considered: 0, nightAsked: night };
    return { ...base, reason: "expanded", memories: [], considered: 1, nights: [got.night] };
  }

  const matches: string[] = [];
  // AN OLD ID READS AS ITSELF (2026-09-29, contradictions): a replaced row
  // asked for by its own id is shown — its own words, with `replaced by` —
  // rather than forwarded to its successor's body. `store.resolve` still
  // follows the chain (store §5 G4 / §16 G3; every write resolution relies on
  // it); this is the display path, and only for an id that names a row.
  const own = (() => {
    try {
      return store.row(handle);
    } catch {
      return undefined;
    }
  })();
  if (own !== undefined && own.superseded_by !== null && !(own.body === "" && own.content_hash === "")) {
    matches.push(own.id);
  }
  try {
    if (matches.length === 0) matches.push(store.resolve(handle));
  } catch {
    // Not an id, or an id that no longer resolves. Fall through to titles —
    // which is NOT a fuzzy fallback: it is the other exact address a memory has.
  }
  if (matches.length === 0) {
    const wanted = handle.toLowerCase();
    for (const id of store.list({ archived: false })) {
      const row = store.row(id);
      if (row === undefined || row.superseded_by !== null || opts.closed?.has(id) === true) continue;
      let title: string | null = null;
      try {
        const doc = store.readProse(id);
        // Another folder's handoff is no match here, so two of them are not
        // named as a choice, and a memory titled like one still opens.
        if (handoffElsewhere(doc, opts.scope)) continue;
        title = doc.title ?? null;
      } catch {
        continue;
      }
      if (title !== null && title.trim().toLowerCase() === wanted) matches.push(id);
    }
  }

  if (matches.length === 0) {
    return { ...base, reason: "handle-unknown", memories: [], considered: 0 };
  }
  if (matches.length > 1) {
    // Ids only: an ambiguous handle names the choice without making it, and
    // returning every body would hand back the thing the ambiguity conceals.
    return {
      ...base,
      reason: "handle-ambiguous",
      memories: [],
      considered: matches.length,
      ambiguous: matches,
    };
  }

  const id = matches[0] as string;
  // ANOTHER FOLDER'S HANDOFF IS NOT FOUND (2026-12-04, handoff INTERFACE-GAPS
  // §2): a handoff is working context for the folder it was left in, opened
  // there by the id its wake and `recall "handoffs"` name. From anywhere else
  // its id answers as an id that does not exist, never "refused", which would
  // say it does; and before the night's stated fence, for the same reason.
  if (handoffElsewhereById(store, id, opts.scope)) return { ...base, reason: "handle-unknown", memories: [], considered: 0 };
  if (opts.closed?.has(id) === true) return { ...base, reason: "closed-to-the-night", memories: [], considered: 0 };
  // A DENIED ID IS NOT FOUND (HD1, 2026-11-04): `resolve` stops at a removed
  // id and returns it, and `read` refuses it by name — which reached the wire
  // as an internal error. A memory a chat deleted (held) or the owner removed
  // reads as not-found here, as it does to every other reader.
  if (store.deniedIds().includes(id)) return { ...base, reason: "handle-unknown", memories: [], considered: 0 };
  const row = store.row(id);
  const earlierOf = row === undefined ? null : earlierHandoffOf(row);
  // A PERSON CARD'S FACT opens only while its card would show it (PEOPLE-2): one
  // told in confidence since, or whose source is gone, is as hidden here as there.
  if (cardFactHidden(store, id, (m) => opts.closed?.has(m) !== true)) return { ...base, reason: "handle-unknown", memories: [], considered: 0 };
  const read = store.read(id);
  // THE SELF PAGE IS NOT EXPANDED HERE either (2026-09-18). It is excluded from
  // activation, so it never appears in a result to be followed up — and the one
  // way left to reach it was to pass its id, which would credit a use for a row
  // that is delivered whole at every wake. `self_page` is its door, and it has
  // no cap and no tier.
  if (isSelfPage(read.doc)) {
    return { ...base, reason: "handle-unknown", memories: [], considered: 0 };
  }
  return {
    ...base,
    reason: "expanded",
    considered: 1,
    memories: [
      {
        id,
        kind: read.physics.kind,
        title: shownTitle(read.doc.title ?? null),
        journal: read.doc.type === "episode",
        // A summary's or a handoff's sentences about a deleted memory, left out as the wake leaves them (DEL1).
        body: shownBody(store, id, read.doc.body),
        // Base-level strength from `physics/`, not a raw use count.
        strength: strength(read.physics, store.livedDay()),
        ...withSameAs(store, id, withDateWas(store, id, isHandoffDoc(read.doc) ? handoffVersions(store, id, earlierOf) : standingField(store, id, true), opts.closed), opts.closed),
        ...letGoField(store, id, row),
        ...fromField(store, id, opts.sessionId, counterpart.spans),
      },
    ],
  };
}

/** A forgotten memory opened by its id says so: its words read as kept, and no search finds them (2027-01-02). */
function letGoField(store: Counterpart["store"], id: string, row: MemoryRow | undefined): { letGo?: string } {
  if (row === undefined || row.archived !== 1 || row.superseded_by !== null || !FORGOTTEN_REASONS.has(row.archived_reason ?? "")) return {};
  const on = letGoOn(store, id);
  return { letGo: `let go${on === null ? "" : ` on ${on}`}, unused: only its id finds it now` };
}

/**
 * IS THIS A HANDOFF LEFT IN A FOLDER OTHER THAN `scope`? Both folders
 * trimmed and compared as strings. `handoff/#liveHandoffsFor` trims only the
 * asker's, but `Handoffs#write` stores the meta's folder trimmed, so on every
 * row it writes the two agree: a handoff opens in the folder it was left in,
 * whatever its age, and in no other. No `scope` (the owner's console): never.
 * An empty one: every handoff is elsewhere.
 */
function handoffElsewhere(doc: ProseDoc, scope: string | undefined): boolean {
  if (scope === undefined || !isHandoffDoc(doc)) return false;
  const there = doc.meta[HANDOFF_META_SCOPE];
  const here = scope.trim();
  return typeof there !== "string" || here.length === 0 || there.trim() !== here;
}

/** `handoffElsewhere` by id. A row whose words will not read is left to the
 *  read after it, which answers for it as it always has. Never throws. */
function handoffElsewhereById(store: Counterpart["store"], id: string, scope: string | undefined): boolean {
  if (scope === undefined) return false;
  try {
    return handoffElsewhere(store.readProse(id), scope);
  } catch {
    return false;
  }
}

/**
 * ONE CHAPTER, by its address `epi_…#N`. The memory it returns carries the
 * EPISODE's id (what credit, the seen set and the handle log key on), the
 * chapter's own words, `address`, and the ids of the moments its session
 * wrote during it.
 */
function expandChapter(
  counterpart: Counterpart,
  address: string,
  opts: DeliberateOptions,
  base: { path: "handle"; semantic: SemanticSource; storeSize: number; ambiguous: readonly string[] },
): DeliberateResult {
  const store = counterpart.store;
  const got = resolveChapter(store, address);
  if (!got.ok) return { ...base, reason: "handle-unknown", memories: [], considered: 0 };
  const c = got.chapter;
  if (opts.closed?.has(c.episodeId) === true) return { ...base, reason: "closed-to-the-night", memories: [], considered: 0 };
  let read;
  try {
    read = store.read(c.episodeId);
  } catch {
    return { ...base, reason: "handle-unknown", memories: [], considered: 0 };
  }
  const shown = c.moments;
  return {
    ...base,
    reason: "expanded",
    considered: 1,
    memories: [
      {
        id: c.episodeId,
        kind: read.physics.kind,
        title: `${c.title ?? "journal"} — chapter ${String(c.chapter)} of ${String(c.of)}`,
        journal: true,
        body: c.heading === null ? c.text.trim() : `${c.heading}\n\n${c.text.trim()}`,
        strength: strength(read.physics, store.livedDay()),
        address: c.address,
        moments: [...shown],
        ...fromField(store, c.episodeId, opts.sessionId, counterpart.spans),
      },
    ],
  };
}

/**
 * WHERE A ROW CAME FROM, as one short string (2026-09-30): who wrote it —
 * "this session" for the asker's own, the short id otherwise, "an earlier
 * session" when the row names none, and "a session that hadn't been
 * identified yet" for a note an unbound server wrote (`UNBOUND_SESSION`; never
 * "this session", whoever asks) — the directory with the home directory
 * as `~`, and when, in the store's zone (a chapter: its latest write). Only
 * what the row already knows; nothing is backfilled. A row the nightly run
 * made says so — "a dream launched from session …", "a reflection" — rather
 * than reading as that session's own words (review of #302, MAJOR-1), and one
 * carried over from an older store says that. Never throws.
 *
 * AN UNBOUND NOTE, PLACED BY ITS TIME (2026-10-01, random-f2's items 4 and
 * 12). A note an unbound server wrote before 2026-10-01 names no session;
 * since then the server finds its session by its host process at write time
 * (`server.ts#hostSession`). For the older rows, given `spans`, the note is
 * read as a session's when it can be no one else's — `preBindNotes`' rule: it
 * was written in that directory, inside the stretch that session was at work
 * there (turn-ends and held pieces), and inside no other session's — and the
 * words say how it was placed: "session a1b2c3d4 (placed by when it was
 * written)". Nothing is written back to the row. The registry's `startedAt`
 * is NOT a stretch: an idle tab opened early would cover a sibling's note
 * (#307, reverted).
 */
export function provenanceOf(
  store: Counterpart["store"],
  id: string,
  reader: string | null = null,
  spans?: Counterpart["spans"],
): string | null {
  const parts = provenanceParts(store, id, reader, spans);
  if (parts === null) return null;
  return [parts.who, parts.where, parts.when].filter((p): p is string => p !== null && p.length > 0).join(", ");
}

/**
 * A TITLE AS RECALL SHOWS IT (GAUNTLET-R4): a hosted handoff's stored title names the shared scope ("Handoff —
 * claude-ai:"), which says no place, as `provenanceParts`' `where` no longer does; it is shown as "Handoff". The row's
 * title is unchanged. Every other title, as it is.
 */
export function shownTitle(title: string | null): string | null {
  return title === CLAUDE_AI_HANDOFF_TITLE ? "Handoff" : title;
}
const CLAUDE_AI_HANDOFF_TITLE = handoffTitle(CLAUDE_AI_SCOPE);

/**
 * `provenanceOf` IN ITS THREE PARTS (2026-10-03, facts mode): who wrote it,
 * the directory (home as `~`), and when, in the store's zone — so a reader
 * that prints its own date line (facts mode's `learned 09-28 in ~/x`) need
 * not re-read a stamp out of the joined string. Null when the row will not
 * read. Never throws.
 */
export function provenanceParts(
  store: Counterpart["store"],
  id: string,
  reader: string | null = null,
  spans?: Counterpart["spans"],
): { who: string; where: string | null; when: string | null } | null {
  try {
    const row = store.row(id);
    if (row === undefined) return null;
    let session = row.origin_session;
    if ((session === null || session.length === 0) && row.type === "episode") {
      const meta = JSON.parse(row.meta || "{}") as Record<string, unknown>;
      session = typeof meta["sessionId"] === "string" ? meta["sessionId"] : null;
    }
    // A HANDOFF names its writer on its meta, and its birth date is the
    // first writer's (2026-10-01): who and when come from the handoff's own
    // record, as the wake's pointer reads them.
    const handoff = row.type === "schema" ? handoffAuthorship(store, id) : null;
    if (handoff !== null) session = handoff.session;
    const placed = session === UNBOUND_SESSION && spans !== undefined ? placedByTime(spans, row) : null;
    const named =
      placed !== null
        ? `${sessionWords(placed, null, reader)} (placed by when it was written)`
        : session === null || session.length === 0
          ? null
          : sessionWords(session, null, reader);
    const made = nightlyMade(row);
    const who =
      made === "dream"
        ? named === null ? "a dream" : `a dream launched from ${named}`
        : made === "reflection"
          ? "a reflection"
          : row.source === "migrated"
            ? "carried over from an older store"
            : (named ?? "an earlier session");
    const home = homedir();
    const scope = handoff?.scope ?? row.origin_scope;
    // `claude-ai:` IS NO PLACE TO A READER (GAUNTLET-R4, 2026-12-20): every AI on a hosted account files there, so
    // "in claude-ai:" told nothing, and ChatGPT read it as "Claude wrote this". The scope stays the row's place
    // key; it is only not said. `claude-desktop:` and every folder are said as before.
    const where =
      scope === null || scope.length === 0 || scope === CLAUDE_AI_SCOPE
        ? null
        : home.length > 1 && (scope === home || scope.startsWith(`${home}/`))
          ? `~${scope.slice(home.length)}`
          : scope;
    const at = handoff !== null ? handoff.at : row.type === "episode" ? (row.updated_at ?? row.created_at) : row.created_at;
    const learned = handoff?.on ?? (row.learned_on.length > 0 ? row.learned_on : null);
    const when = at === null ? learned : localStamp(at, store.zone());
    return { who, where, when };
  } catch {
    return null;
  }
}

/**
 * THE ONE SESSION AN UNBOUND NOTE CAN BE (see `provenanceOf`): written in a
 * directory, inside exactly one session's stretch there. Null otherwise.
 */
function placedByTime(
  spans: Counterpart["spans"],
  row: { origin_scope: string | null; created_at: number | null },
): string | null {
  const scope = row.origin_scope;
  const at = row.created_at;
  if (scope === null || scope.length === 0 || at === null) return null;
  const covering = sessionsHere(spans, scope).filter((s) => at >= s.firstAt && at <= s.lastAt);
  return covering.length === 1 ? (covering[0]?.session ?? null) : null;
}

/** Was this row made by the nightly run — a dream's, or a reflection's? */
export function nightlyMade(row: { source: string | null; origin_ref: string | null }): "dream" | "reflection" | null {
  const ref = row.origin_ref ?? "";
  if (row.source === "dreamed" || ref.startsWith("dream:")) return "dream";
  if (row.source === "reflection" || ref.startsWith("reflection:")) return "reflection";
  return null;
}

function fromField(store: Counterpart["store"], id: string, reader: string, spans?: Counterpart["spans"]): { from?: string } {
  const from = provenanceOf(store, id, reader, spans);
  return from === null ? {} : { from };
}

/**
 * A HANDOFF WRITTEN MORE THAN ONCE (2026-12-26), read by id: the one that
 * stands names the version before it, and each earlier version names the one
 * that stands and the one before itself, so all of them can be opened and none
 * but the newest reads as current. Never throws.
 */
function handoffVersions(store: Counterpart["store"], id: string, of: string | null): { standing?: string } {
  try {
    const denied = new Set(store.deniedIds());
    const all = store.earlierHandoffs(of ?? id).filter((e) => !denied.has(e.id));
    const before = of === null ? all[0] : all[all.findIndex((e) => e.id === id) + 1];
    const said = [
      ...(of === null ? [] : [`an earlier version of the handoff ${of}, which its session wrote again`]),
      ...(before === undefined ? [] : [`the version before this one: ${before.id}`]),
    ];
    return said.length === 0 ? {} : { standing: said.join("; ") };
  } catch {
    return {};
  }
}

/** How a date a memory no longer has came off it (`core/prospective`'s `DATE_WAS_META`), after "its date was 2026-04-20: ". */
const DATE_WAS_WORDS: Readonly<Record<ReminderWas["how"], string>> = {
  carried: "carried on",
  moved: "moved to another date",
  left: "not carried on, the newer one names another day",
  cancelled: "cancelled",
  done: "done",
};

/**
 * A MEMORY WHOSE DATE MOVED ON, WAS CANCELLED OR IS DONE says so when it is
 * read by id (2026-12-26): the date is off the row, so nothing is due by it,
 * and it is told here in the past tense, with the memory that took it off
 * unless this asker may not see that one. A date the memory has again is not
 * told as gone. Never throws.
 */
function withDateWas(store: Counterpart["store"], id: string, field: { standing?: string }, closed?: ReadonlySet<string>): { standing?: string } {
  try {
    const row = store.row(id);
    if (row === undefined || row.type !== "memory") return field;
    const meta = store.readProse(id).meta;
    const had = datesWas(meta).filter((w) => w.date !== row.event_date);
    if (had.length === 0) return field;
    const denied = new Set(store.deniedIds());
    const rule = row.event_date === null && typeof meta[RECURRING_META] === "string" ? `, repeating ${meta[RECURRING_META]}` : "";
    const told = had.map((w, i) => {
      const by = denied.has(w.by) || closed?.has(w.by) === true || store.row(w.by) === undefined ? "" : ` (${w.by})`;
      return `its date was ${w.date}${i === had.length - 1 ? rule : ""}: ${DATE_WAS_WORDS[w.how]}${by}`;
    });
    return { standing: [...(field.standing === undefined ? [] : [field.standing]), ...told].join("; ") };
  } catch {
    return field;
  }
}

/** A memory's standing as a result field, or nothing. Never throws. */
/** A read by id names its "same as" memories (S2) beside its standing, those this asker may see. */
function withSameAs(store: Counterpart["store"], id: string, field: { standing?: string }, closed?: ReadonlySet<string>): { standing?: string } {
  try {
    const denied = new Set(store.deniedIds());
    // Nor one the night's reader may not be shown (`closed`): not named either.
    const same = (store.sameLinksOf([id]).get(id) ?? []).map((l) => l.other).filter((o) => !denied.has(o) && closed?.has(o) !== true && store.row(o) !== undefined);
    if (same.length === 0) return field;
    const note = `same as ${same.join(", ")} (both kept; open by id)`;
    return { standing: field.standing === undefined ? note : `${field.standing}; ${note}` };
  } catch {
    return field;
  }
}

function standingField(store: Counterpart["store"], id: string, byId: boolean): { standing?: string } {
  try {
    const s = standingOf(store, id, { byId });
    return s === null ? {} : { standing: s.note };
  } catch {
    return {};
  }
}

/**
 * One id's outcome on the `ids` path. `credits` is set only when the memory a
 * use of this id should credit is NOT the id typed: an id since superseded
 * (settled over, revised, merged) reads as itself, but its row is archived and
 * the boundary refuses it, so the credit goes to the memory standing for it now
 * (`creditTargetOf`). The server records that translation
 * (`McpServer#noteIdResolutions`) and strips the field from the wire.
 */
export interface PerIdOutcome {
  readonly id: string;
  readonly reason: DeliberateReason;
  readonly credits?: string;
}

/**
 * THE MEMORY A READ OF `id` CREDITS (2026-12-04, mcp/INTERFACE-GAPS §9's
 * remainder): `id` itself while the boundary can credit it; once it has left
 * recall — superseded (a forwarding address) or settled over `corrected`
 * (archived) — the live memory standing for it now (`recall/standing.ts
 * #headOf`, which walks both a forwarding address and a settle; `Store#resolve`
 * when no head is found). The read still SHOWS the old row as itself ("an old
 * id reads as itself", above): this decides only where the use lands, the way
 * reading an old version of a belief exercises the belief that replaced it. A
 * memory settled over `changed` is still live and keeps its own credit, as
 * before. No head: `id`, which the boundary refuses as before. Never throws.
 */
export function creditTargetOf(store: Counterpart["store"], id: string): string {
  try {
    const row = store.row(id);
    if (row === undefined || (row.superseded_by === null && row.archived !== 1)) return id;
    const head = headOf(store, id);
    if (head !== null) return head;
    return row.superseded_by === null ? id : store.resolve(id);
  } catch {
    return id;
  }
}

/**
 * THE ID PATH — "those three, in full", after a list.
 *
 * It is `expandHandle` in a loop and deliberately nothing more: each id crosses
 * the same exact-address resolution, so each id's outcome is STATED per id
 * and no id fuzzes into a search.
 * Writing a second resolver here to save a loop is how the expansion path
 * quietly becomes the search path.
 *
 * The count is capped because effort is not enumeration: a caller who wants
 * twenty bodies is asking for the store, and `status` is the tool for that.
 */
export function expandIds(
  counterpart: Counterpart,
  ids: readonly string[],
  opts: DeliberateOptions,
): DeliberateResult {
  const unique = [...new Set(ids)];
  const storeSize = counterpart.store.list({ archived: false }).length;
  // Same as `expandHandle`: an exact address consults no channel, so `none`
  // here means "not asked", never "asked and empty".
  const base = { path: "handle" as const, semantic: "none" as SemanticSource, storeSize };
  if (unique.length > RECALL_MAX_IDS) {
    return {
      ...base,
      reason: "ids-too-many",
      memories: [],
      considered: unique.length,
      ambiguous: [],
      perId: unique.map((id) => ({ id, reason: "ids-too-many" as const })),
    };
  }
  const memories: Recalled[] = [];
  const ambiguous: string[] = [];
  const perId: PerIdOutcome[] = [];
  const nights: NightSummary[] = [];
  for (const id of unique) {
    const one = expandHandle(counterpart, id, opts);
    // WHAT THIS ID REACHED, for the boundary's credit (2026-12-04): the one
    // memory shown, carried forward to its head when it has been superseded.
    // Recorded only when that differs from the id typed — a live id is a
    // literal address `reference.ts` already credits — and only for a typed
    // string that names a row: a TITLE in `ids` is left to the literal path
    // (credits nothing, as before), because a title's resolution needs the
    // handle path's shadows when it is later refused, and this path writes none.
    const namesRow = (() => {
      try {
        return counterpart.store.row(id) !== undefined;
      } catch {
        return false;
      }
    })();
    const shown = namesRow && one.reason === "expanded" && one.memories.length === 1 ? one.memories[0]?.id : undefined;
    const credits = shown === undefined ? undefined : creditTargetOf(counterpart.store, shown);
    perId.push({ id, reason: one.reason, ...(credits !== undefined && credits !== id ? { credits } : {}) });
    memories.push(...one.memories);
    ambiguous.push(...one.ambiguous);
    nights.push(...(one.nights ?? []));
  }
  return {
    ...base,
    reason: memories.length > 0 || nights.length > 0 ? "expanded" : (perId[0]?.reason ?? "handle-unknown"),
    memories,
    considered: unique.length,
    ambiguous,
    perId,
    ...(nights.length > 0 ? { nights } : {}),
  };
}

