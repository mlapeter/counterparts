/**
 * ONE MEMORY AS A LINE IN A LIST (2026-12-23). The wake's lists print a name or
 * the first words of a memory. What came after was dropped with no sign, a
 * request to keep it from somebody included ("Dana is expecting a baby in
 * June.", then "The person asked that this not be mentioned to Mark."), and a
 * reader may use the line and never open the rest. So, for every list:
 *
 *   - nothing left out: the words as they are;
 *   - something left out: the words, "…", and the id, which the caller prints;
 *   - something left out, and the memory limits who may be told
 *     (`excerpt.ts#requestsIn`, a list of English phrases): whole when it is
 *     short, else the words with that request beside them, else, when even that
 *     is too long, `CONDITION_LINE` in their place. Never the words alone.
 *
 * Another wording, or another language, gets the "…" and the id. The lists
 * that name a memory by its title still do: they are read at a glance, in
 * rooms sized for titles. Pure.
 */
import { flattenKeepingBreaks, limitsSharing, requestsIn, unbroken } from "./excerpt.js";

/** What a list says of a memory whose request doesn't fit beside its words. Its id follows. */
export const CONDITION_LINE = "a memory with a condition: open it first";

/** The same for a handoff. */
export const HANDOFF_CONDITION_LINE = "a handoff with a condition: open it first";

/** The most bytes a line takes to carry a request with its words (`self/tunables.ts#WAKE_LINE_BYTES`). */
export const SAID_LINE_BYTES = 240;

/** How much a section short of room says of each line: all this module gives it, a request as `CONDITION_LINE`, or the names alone. */
export const SAID_WHOLE = 0;
export const SAID_SHORT = 1;
export const SAID_NAMES = 2;

export interface SaidLine {
  readonly text: string;
  /** Something is left out, or stands in for it: the line needs its id. */
  readonly cut: boolean;
  /** The memory limits who may be told, and this line would have left that out: a shorter form is `CONDITION_LINE`. */
  readonly held: boolean;
}

const oneLine = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();
const bytes = (s: string): number => new TextEncoder().encode(s).length;
/** Words compared without their last stop: a title is often its body without one. */
const bare = (s: string): string => s.replace(/[.…\s]+$/u, "");

/** Words quoted in a room too small for a request: as they are, with "…" when the memory says more, or `CONDITION_LINE`. */
export function quoted(src: { readonly title?: string | null; readonly body: string }, words: string): string {
  return saidLine(src, { lead: words, max: 0 }).text;
}

/** Every sentence of a memory that limits who may be told; the text it is in when no one sentence can be picked out. Empty: it limits nothing. */
export function sharingAsks(src: { readonly title?: string | null; readonly body: string }): readonly string[] {
  const of = (text: string): string[] => {
    if (!limitsSharing(oneLine(text))) return [];
    const found = requestsIn(flattenKeepingBreaks(text)).map((r) => oneLine(unbroken(r.words)));
    return found.length > 0 ? found : [oneLine(text)];
  };
  const inBody = of(src.body);
  return [...new Set(inBody.length > 0 ? inBody : of(src.title ?? ""))];
}

/** The most characters of requests a list item carries beside its title; past it the title gives way to `CONDITION_LINE`. */
export const CONDITION_CHARS = 480;

/**
 * A recall list's item, which names a memory by title: the request beside it as `condition`, as recall's excerpts say
 * theirs. Too long a one takes the title's place, so a title is never listed without it.
 */
export function listedAs(src: { readonly title?: string | null; readonly body: string } | null, title: string, instead = CONDITION_LINE): { title: string; condition?: string } {
  const asks = src === null ? "" : sharingAsks(src).join(" ");
  if (asks.length === 0) return { title };
  return asks.length <= CONDITION_CHARS ? { title, condition: asks } : { title: instead };
}

export interface SaidOptions {
  /** What the list prints of it: its title, its first sentence, its first paragraph. */
  readonly lead: string;
  /** A body up to this many bytes is shown whole in place of `lead`. Absent: only one with a request is. */
  readonly whole?: number;
  /** The most bytes of the words and the request together. */
  readonly max?: number;
}

export function saidLine(src: { readonly title?: string | null; readonly body: string }, o: SaidOptions): SaidLine {
  const body = oneLine(src.body);
  const title = oneLine(src.title);
  const lead = oneLine(o.lead);
  const max = o.max ?? SAID_LINE_BYTES;
  const mark = (t: string): string => (t.endsWith("…") ? t : `${t} …`);
  if (body.length === 0 || bare(lead) === bare(body)) {
    // All of the body is there; a request only the title makes would still be missing.
    return limitsSharing(title) && !limitsSharing(lead) ? { text: CONDITION_LINE, cut: true, held: true } : { text: lead, cut: false, held: false };
  }
  const inTitle = limitsSharing(title);
  const inBody = limitsSharing(body);
  const size = bytes(body);
  if (!inTitle && !inBody) return size <= (o.whole ?? 0) ? { text: body, cut: false, held: false } : { text: mark(lead), cut: true, held: false };
  if (size <= Math.max(o.whole ?? 0, Math.min(max, SAID_LINE_BYTES)) && (inBody || !inTitle)) return { text: body, cut: false, held: true };
  const asks = [...new Set(requestsIn(flattenKeepingBreaks(src.body)).map((r) => oneLine(unbroken(r.words))))];
  // The request can run past one sentence, or be the title's alone: then only the whole says it.
  const known = asks.length > 0 || !inBody;
  const missing = asks.filter((a) => !lead.includes(a));
  if (known && (!inTitle || lead.includes(title))) {
    const text = mark(missing.length === 0 ? lead : `${lead} — ${missing.join(" ")}`);
    if (bytes(text) <= max) return { text, cut: true, held: true };
  }
  return { text: CONDITION_LINE, cut: true, held: true };
}
