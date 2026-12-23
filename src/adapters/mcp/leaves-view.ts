/**
 * WHAT AN UPDATE TAKES OUT OF VIEW (2026-12-23, an experiment, lightly held;
 * `remember/tunables.ts#SHOW_LEAVING`, off by default). A memory that `updates`
 * another stands in its place in recall and in the title lines, so a lasting
 * fact that only the old text held goes with it. This reads which sentences of
 * the old text those are, with no model: a sentence whose details (its content
 * words and its numbers) are mostly missing from the new text, and which no
 * other live memory states either.
 *
 * Words, not meaning: another wording of the same thing can be read as missing.
 * It only decides whether a line is shown to the writer, who judges what still
 * holds. Nothing is stored, blocked or changed here.
 *
 * WHEN UNSURE, NOTHING. Only for an update settled as `changed` just now, over a
 * memory nothing had replaced or disputed before it; that this asker may be
 * shown, and is no person card's fact; and whose own sources all stand. A sentence that a memory corrected as
 * wrong states (and its correction doesn't), or that one held for deletion
 * states, is not shown. A sentence that limits who may be told comes along
 * whole with whatever is shown, or nothing is.
 */
import { flattenKeepingBreaks, leftOut, limitsSharing, sentenceEnds, unbroken } from "../../core/excerpt.js";
import type { DepositResult } from "../../core/counterpart.js";
import { headOf, isHandoff } from "../../core/recall/index.js";
import { STOPWORDS } from "../../core/recall/reference.js";
import { isCardFact } from "../../core/store/card-fact.js";
import { TUNABLES as REMEMBER_TUNABLES } from "../../core/remember/tunables.js";
import { shownBody } from "../../core/self/mentions.js";
import { ownerNames } from "../../core/sleep/index.js";
import { stemTerm } from "../../core/store/index.js";
import type { Store } from "../../core/store/index.js";
import { sourcesStand } from "./facts-part.js";
import { LEAVES_VIEW_LIMITS_NOTE, LEAVES_VIEW_NOTE } from "./server-words.js";

export const LEAVES_VIEW = {
  /** A sentence with fewer missing details than this says nothing worth a line. */
  MIN_MISSING: 2,
  /** ... nor one the new text nearly covers. */
  MIN_SHARE: 0.25,
  /** ... unless they are at least this share of all its details ("Kayla is 26"). */
  MISSING_SHARE: 0.5,
  /** Another memory states a sentence when it holds this share of what is missing from the new text. */
  ELSEWHERE_SHARE: 0.6,
  /** The most characters of the old text shown, sentences whole. */
  CHARS: 500,
  /** With the sentences on who may be told: past this, nothing is shown. */
  CHARS_WITH_LIMITS: 1_000,
  /** Other memories read per sentence, from the word index. */
  CANDIDATES: 12,
  /** Most entries of one `session_end` that carry it. */
  PER_CALL: 3,
} as const;

/** Words that carry no detail here, beside recall's stopwords: a writer's own, and dates'. */
const EMPTY = new Set(
  (
    "after before again while during until since because been being its it's i'm he's she's that's don't doesn't didn't isn't wasn't won't can't " +
    "today yesterday tomorrow tonight morning afternoon evening noon midday night week weeks month months year years day days time date weekend " +
    "january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec " +
    "monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun " +
    "says said asked asks told wants wanted needs needed got gave gives give each every other another both much many first last next new old already yet back out off " +
    "take takes took taken taking anything something nothing everything someone anyone everyone put puts use uses used using lot lots bit kind sort whole around " +
    "suggested offered drafted helped agreed planned plans plan"
  ).split(" "),
);
/** A day or a time: what changes with the news, not a detail of it. */
const DATES = /\b\d{1,2}(?::\d{2})(?:\s?[ap]m)?\b|\b\d{1,2}\s?[ap]m\b|\b(?:19|20)\d{2}(?:-\d{2}(?:-\d{2})?)?\b|\b\d{1,2}(?:st|nd|rd|th)?(?=\s(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))|(?<=\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s)\d{1,2}(?:st|nd|rd|th)?\b/gu;
/** What the assistant did or advised, in its own words about a chat: not a fact about anybody. Only in a memory not about itself. */
const OWN_ACT = /^[("'\s]*(?:\(\d+\)\s*)?I(?:'ve|’ve|'d|’d| have| had)? (?:also )?(?:suggested|advised|offered|drafted|gave|told|asked|recommended|planned|wrote|helped|showed|made|listed|explained|worked out|raised|proposed|ordered|sketched|answered|said)\b/u;
/** Scripts written without spaces: read two characters at a time. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/gu;

/** The details of a text: its content words, stemmed, and its numbers. `ignore`: names that say nothing (the owner's). */
export function detailsOf(text: string, ignore: ReadonlySet<string> = new Set()): Set<string> {
  const out = new Set<string>();
  const low = text.toLowerCase().replace(/[’]/g, "'").replace(DATES, " ");
  const spaced = low.replace(UNSPACED, (run) => {
    if (run.length === 1) out.add(run);
    for (let i = 0; i + 1 < run.length; i += 1) out.add(run.slice(i, i + 2));
    return " ";
  });
  for (const raw of spaced.split(/[^\p{L}\p{M}\p{N}']+/u)) {
    const w = raw.replace(/^'+|'+$/g, "").replace(/'s$/, "");
    if (w.length === 0 || (w.length < 3 && !/\d/.test(w) && /^[a-z]*$/.test(w))) continue;
    if (STOPWORDS.has(w) || EMPTY.has(w) || ignore.has(w)) continue;
    const s = stemTerm(w);
    out.add(s.length > 6 ? s.slice(0, 6) : s);
  }
  return out;
}

export interface OldSentence {
  readonly words: string;
  /** Its details the new text doesn't hold. */
  readonly missing: ReadonlySet<string>;
  /** It limits who may be told (`excerpt.ts#limitsSharing`). */
  readonly limits: boolean;
  readonly lost: boolean;
}

/** The old text's sentences, and which of them the new text leaves out. Pure. */
export function readOld(oldText: string, newText: string, ignore?: ReadonlySet<string>, own = false): OldSentence[] {
  const flat = flattenKeepingBreaks(oldText);
  const now = detailsOf(newText, ignore);
  const out: OldSentence[] = [];
  let from = 0;
  for (const end of sentenceEnds(flat, 1, flat.length)) {
    if (end <= from) continue;
    const words = unbroken(flat.slice(from, end)).trim();
    from = end;
    if (words.length === 0) continue;
    const all = detailsOf(words, ignore);
    const missing = new Set([...all].filter((d) => !now.has(d)));
    const lost = missing.size > 0 && (own || !OWN_ACT.test(words)) && ((missing.size >= LEAVES_VIEW.MIN_MISSING && missing.size >= all.size * LEAVES_VIEW.MIN_SHARE) || missing.size >= all.size * LEAVES_VIEW.MISSING_SHARE);
    out.push({ words, missing, limits: limitsSharing(words), lost });
  }
  return out;
}

/** Does one other memory hold most of what is missing? */
export function statedIn(missing: ReadonlySet<string>, other: ReadonlySet<string>): boolean {
  let n = 0;
  for (const d of missing) if (other.has(d)) n += 1;
  return n >= Math.max(1, missing.size * LEAVES_VIEW.ELSEWHERE_SHARE);
}

/** What the answer carries (`leavesView`): the words, whose they were, and when they were learned. */
export interface LeavingView {
  readonly from: string;
  readonly title?: string;
  readonly learned?: string;
  readonly text: string;
  /** Some of it says who may be told. */
  readonly limits: boolean;
}

export interface LeavingRules {
  /** The folder setting and the project rule, for this asker. */
  readonly mayShow: (id: string) => boolean;
  /** The day a memory was learned, where the owner is. */
  readonly learnedOn: (id: string) => string | null;
}

/**
 * The old text's sentences this update took out of view, for the writer to see
 * once; or null. Reads only. Never throws.
 */
export function leavingView(store: Store, deposit: DepositResult, rules: LeavingRules): LeavingView | null {
  if (!REMEMBER_TUNABLES.SHOW_LEAVING || !deposit.deposited || deposit.memoryId === null) return null;
  const settle = deposit.revision?.settle;
  if (settle === undefined || !settle.ok || settle.how !== "changed" || settle.over === null) return null;
  try {
    const now = deposit.memoryId;
    const old = settle.over;
    if (old === now || old !== deposit.revision?.targetId) return null;
    const row = store.row(old);
    const newRow = store.row(now);
    if (row === undefined || newRow === undefined || row.type !== "memory" || row.archived === 1 || row.superseded_by !== null || isCardFact(row)) return null;
    // Replaced or in dispute before this write: its text was not the current word.
    const pairs = store.contradictionsOf([old]).get(old) ?? [];
    if (pairs.some((p) => ![p.a, p.b].includes(now) && (p.state === "unsettled" || (p.state === "settled" && (p.over === old || p.how === "open"))))) return null;
    const denied = new Set(store.deniedIds());
    if (!sourcesStand(store, denied, old) || !rules.mayShow(old)) return null;

    const ignore = new Set(ownerNames(store).flatMap((n) => n.toLowerCase().split(/[^\p{L}\p{M}\p{N}']+/u)).filter((w) => w.length > 0));
    const said = (r: { title: string | null; body: string }): string => `${r.title ?? ""}\n${r.body}`;
    const own = row.about === "me" || row.about === "us";
    const sentences = readOld(shownBody(store, old, row.body), said(newRow), ignore, own);
    if (!sentences.some((s) => s.lost)) return null;

    // What a deleted memory still inside its day says, and what a correction made wrong.
    const barred: { wrong: ReadonlySet<string>; right: ReadonlySet<string> }[] = [];
    for (const id of denied) {
      const gone = store.row(id);
      if (gone !== undefined && gone.body.length > 0) barred.push({ wrong: detailsOf(said(gone), ignore), right: new Set() });
    }
    for (const p of store.contradictions({ state: "settled" })) {
      if (p.how !== "corrected" || p.over === null || p.holds === null) continue;
      const [wrong, right] = [store.row(p.over), store.row(p.holds)];
      if (wrong !== undefined && wrong.body.length > 0) barred.push({ wrong: detailsOf(said(wrong), ignore), right: right === undefined ? new Set() : detailsOf(said(right), ignore) });
    }
    const isBarred = (s: OldSentence): boolean =>
      barred.some((b) => {
        const all = detailsOf(s.words, ignore);
        const only = new Set([...s.missing].filter((d) => b.wrong.has(d) && !b.right.has(d)));
        return only.size > 0 && statedIn(all, b.wrong);
      });
    // A person card's fact is hidden from the writer, so it states nothing for them.
    const cardFacts = store.cardFactIds();
    const elsewhere = (s: OldSentence): boolean => {
      for (const h of store.search(s.words, LEAVES_VIEW.CANDIDATES, undefined, { without: cardFacts })) {
        if (h.id === old || h.id === now || denied.has(h.id)) continue;
        const r = store.row(h.id);
        if (r === undefined || r.type !== "memory" || r.archived === 1 || r.superseded_by !== null || !statedIn(s.missing, detailsOf(said(r), ignore))) continue;
        if (headOf(store, h.id) === null && !isHandoff(store.readProse(h.id))) return true;
      }
      return false;
    };
    const shown = new Set<OldSentence>();
    let chars = 0;
    let cut = 0;
    for (const s of sentences) {
      if (!s.lost || s.limits || isBarred(s) || elsewhere(s)) continue;
      if (chars > 0 && chars + s.words.length > LEAVES_VIEW.CHARS) cut += s.words.length;
      else {
        shown.add(s);
        chars += s.words.length + 1;
      }
    }
    const limits = sentences.filter((s) => s.limits);
    // One on who may be told that the new text dropped is a loss by itself.
    if (shown.size === 0 && !limits.some((s) => s.lost)) return null;
    for (const s of limits) {
      if (isBarred(s)) return null;
      shown.add(s);
      chars += s.words.length + 1;
    }
    if (chars > (limits.length > 0 ? LEAVES_VIEW.CHARS_WITH_LIMITS : LEAVES_VIEW.CHARS * 2)) return null;
    const text = sentences.filter((s) => shown.has(s)).map((s) => s.words).join(" ");
    const title = row.title?.replace(/\s+/g, " ").trim() ?? "";
    const learned = rules.learnedOn(old);
    return {
      from: old,
      ...(title.length === 0 || title === newRow.title?.replace(/\s+/g, " ").trim() ? {} : { title }),
      ...(learned === null ? {} : { learned }),
      text: cut === 0 ? text : `${text} ${leftOut(cut, false, old)}`,
      limits: limits.length > 0,
    };
  } catch {
    return null;
  }
}

/** On an entry: the words, dated. */
export function leavingField(v: LeavingView): Record<string, unknown> {
  const { limits: _limits, ...said } = v;
  void _limits;
  return { leavesView: said };
}

/** On a `remember`: the words and the one line on what to do. */
export function leavingEcho(v: LeavingView): Record<string, unknown> {
  return { ...leavingField(v), leavesViewNote: v.limits ? LEAVES_VIEW_LIMITS_NOTE : LEAVES_VIEW_NOTE };
}
