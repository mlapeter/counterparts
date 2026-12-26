/**
 * LOOSE LINES (2026-12-23; lightly held, off unless a host turns them on:
 * `McpServerOptions.looseLines`, hosted's `HOSTED_LOOSE_LINES=1`). On a small
 * store, a facts answer ends with the nearest few memories it doesn't show, one
 * line each, said plainly not to be matches.
 *
 * WHY. A question that names only a memory's subject ("what do they do for a
 * living?" for "They run a small bakery") shares no word with it and scores under
 * the embedder's floor, or is hidden as weak behind memories that share the
 * person's name. No floor separates the two: on a large store the nearest memory
 * to a question about something never told scores higher than the right one does
 * for something told. A reader can judge ten lines itself.
 *
 * WHAT A LINE NEVER DOES
 *   - count: not in `matched`, not in `ids`, not seen, not quotable, credited by
 *     nothing. Opening one by its id credits it, as any open does.
 *   - cost the page a word: they take the room the finished answer leaves
 *     (`withLoose`, called last), so whatever fits results into the page goes first.
 *   - cut a memory: its words are whole or it isn't listed, so a condition put on
 *     it ("don't tell Sam", in any wording or language) is never left behind.
 *   - stand for something else: nothing removed, held, archived, replaced, in
 *     dispute, or from a folder that is off or paused (`mayBeLoose`).
 */
import { isTold } from "../../core/told.js";
import type { ContradictionRow, RecallRow } from "../../core/store/index.js";
import { readerNoteLine } from "../../core/reader-note.js";
import { nightlyMade } from "./deliberate.js";

/** A store of at most this many live memories, starter ones apart, gets loose lines. */
export const LOOSE_STORE_MAX = 30;
/** How many lines at most, nearest first. */
export const LOOSE_LINES = 10;
/** How many nearest are read to fill the lines: every one a small store can hold, its archived ones included. */
export const LOOSE_CANDIDATES = 10_000;
/** A memory longer than this isn't listed: a line is whole or absent. */
export const LOOSE_WHOLE_CHARS = 600;
/** The most the block takes, its label included. */
export const LOOSE_ROOM_CHARS = 3_000;

/** Above the lines. Written to be used, not repeated to the person. */
export const LOOSE_LABEL = "Not matches. The closest other things I know, in case one answers this (open by id for more):";

export interface LooseLine {
  readonly id: string;
  readonly line: string;
}

/** Live memories the person's counterpart holds, starter ones apart. */
export function livedCount(rows: Iterable<RecallRow>): number {
  let n = 0;
  for (const r of rows) if (r.type === "memory" && !isTold(r)) n += 1;
  return n;
}

/**
 * THE ONE PLACE THAT SAYS WHAT MAY BE A LOOSE LINE. `r` is already a live row this
 * asker may see: archived, corrected, superseded and removed or held memories never
 * reach here (`factsRecall`'s `visible`). Person cards (#1136) keep their facts out of
 * recall; that filter belongs here too, if it isn't already in `visible`.
 */
export function mayBeLoose(r: RecallRow, inPairs: ReadonlySet<string>, shut: ReadonlySet<string>): boolean {
  if (r.type !== "memory" || isTold(r)) return false;
  // A chapter's own copy: an account of a day, cut from its journal.
  if (r.source === "episode") return false;
  // Another host's note about itself needs its label (`reader-note.ts`).
  if (readerNoteLine(r) !== null) return false;
  return !inPairs.has(r.id) && !shut.has(r.id);
}

/** Every memory a newer one replaced, was folded over, or that disagrees with another: a bare line can't say so. */
export function replacedOrDisputed(pairs: readonly ContradictionRow[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const p of pairs) {
    if (p.state === "settled" && p.how !== "open") {
      if (p.over !== null) out.add(p.over);
    } else {
      out.add(p.a);
      out.add(p.b);
    }
  }
  return out;
}

/** The nearest few of `ids` (nearest first) that fit, whole. */
export function looseLines(input: {
  readonly ids: readonly string[];
  readonly row: (id: string) => RecallRow | undefined;
  readonly read: (id: string) => { readonly title: string | null; readonly body: string } | null;
  readonly shown: ReadonlySet<string>;
  readonly pairs: readonly ContradictionRow[];
  readonly shut: ReadonlySet<string>;
  readonly title: (title: string | null) => string | null;
  readonly learned: (r: RecallRow) => string | null;
  readonly faded: (id: string) => boolean;
}): LooseLine[] {
  const inPairs = replacedOrDisputed(input.pairs);
  const out: LooseLine[] = [];
  for (const id of input.ids) {
    if (out.length >= LOOSE_LINES) break;
    if (input.shown.has(id)) continue;
    const r = input.row(id);
    if (r === undefined || !mayBeLoose(r, inPairs, input.shut)) continue;
    const doc = input.read(id);
    if (doc === null) continue;
    const words = oneLine(doc.body);
    if (words.length === 0 || words.length > LOOSE_WHOLE_CHARS) continue;
    const title = oneLine(input.title(r.title ?? doc.title) ?? "");
    const learned = input.learned(r);
    const made = nightlyMade(r);
    const marks = [
      id,
      ...(learned === null ? [] : [`learned ${learned}`]),
      ...(r.status === null || r.status.length === 0 ? [] : [r.status]),
      ...(made === null ? [] : [`from a ${made}`]),
      ...(input.faded(id) ? ["faded"] : []),
    ].join(" · ");
    out.push({ id, line: `- ${title.length === 0 || words.startsWith(title) ? "" : `${title} · `}${marks}: ${words}` });
  }
  return out;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The finished answer with the lines that fit after it: each whole, nearest
 * first, one too long for what is left passed over. `room`: the characters the
 * answer leaves under its ceiling. No line fits: the answer, byte for byte.
 */
export function withLoose(answer: string, lines: readonly LooseLine[], room: number): { readonly text: string; readonly ids: readonly string[] } {
  let left = Math.min(room, LOOSE_ROOM_CHARS) - LOOSE_LABEL.length - 2;
  const kept: LooseLine[] = [];
  for (const l of lines) {
    if (l.line.length + 1 > left) continue;
    left -= l.line.length + 1;
    kept.push(l);
  }
  return kept.length === 0 ? { text: answer, ids: [] } : { text: [answer, "", LOOSE_LABEL, ...kept.map((l) => l.line)].join("\n"), ids: kept.map((l) => l.id) };
}

/** What a server passes in to ask for them: the memories in folders that are off or paused. */
export interface LooseAsk {
  readonly shut: () => ReadonlySet<string>;
}
