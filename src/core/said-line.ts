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
import { BREAK, flattenKeepingBreaks, limitsSharing, requestsIn, unbroken } from "./excerpt.js";

/** What a list says of a memory whose request doesn't fit beside its words. Its id follows. */
export const CONDITION_LINE = "a memory with a condition: open it first";

/** The same for a handoff. */
export const HANDOFF_CONDITION_LINE = "a handoff with a condition: open it first";

/** The most bytes a line takes to carry a request with its words (`self/tunables.ts#WAKE_LINE_BYTES`). */
export const SAID_LINE_BYTES = 240;

/** Said in place of what a newer version asks when its folder is off: that it asks, and where, never the words (2027-01-02). */
export const AWAY_LINE = "a newer version, in a folder that's off, asks for care about who is told";

/** How much a section short of room says of each line: all this module gives it, a request as `CONDITION_LINE`, or the names alone. */
export const SAID_WHOLE = 0;
export const SAID_SHORT = 1;
export const SAID_NAMES = 2;
/** Sizes only, never said: a handoff's words with nothing beside them, as they were before this rule. */
export const SAID_BARE = 3;

/** A memory's words, and those of its newer versions (`recall/standing.ts#withNewer`): what they ask holds for these too. */
export interface SaidSource {
  readonly title?: string | null;
  readonly body: string;
  readonly newer?: readonly { readonly title?: string | null; readonly body: string }[];
  /** Newer versions in a folder that is off for this reader: never their words, only that they ask (`AWAY_LINE`). */
  readonly away?: readonly { readonly title?: string | null; readonly body: string }[];
}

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
export function quoted(src: SaidSource, words: string): string {
  return saidLine(src, { lead: words, max: 0 }).text;
}

/** A paragraph's end in the middle of a sentence ("Please do not", then "mention this to Mark."), which is none. */
const rejoined = (text: string): string => text.replace(/([^\s.!?…:;])[^\S\n]*\n(?:[^\S\n]*\n)+[^\S\n]*(?=\p{Ll})/gu, "$1 ");

interface Ask {
  readonly words: string;
  /** From where it asks to its end, to know it again in other words: "don't tell Mark". */
  readonly core: string;
}

/** What a text asks of who may be told. One that can't be picked out is the whole text (`known` false). */
function asksOf(text: string): { readonly asks: readonly Ask[]; readonly known: boolean } {
  const flat = flattenKeepingBreaks(rejoined(text));
  if (!limitsSharing(flat)) return { asks: [], known: true };
  const asks = requestsIn(flat).map((r) => ({ words: oneLine(unbroken(r.words)), core: oneLine(unbroken(r.words.slice(r.at))).replace(/[\s.!?…)\]"'”’]+$/u, "") }));
  if (asks.length > 0) return { asks, known: true };
  // Two items of a list are not one sentence ("- don't push", "- tell Rosa it is done").
  const whole = oneLine(text);
  return limitsSharing(flat.replaceAll(BREAK, ". ")) ? { asks: [{ words: whole, core: whole }], known: false } : { asks: [], known: true };
}
/** Those of `asks` that `text` doesn't make too. */
const notIn = (asks: readonly Ask[], text: string): readonly Ask[] => {
  const small = text.toLowerCase();
  return asks.filter((a) => !small.includes(a.core.toLowerCase()));
};

const versionAsks = (n: { readonly title?: string | null; readonly body: string }): readonly Ask[] => [...asksOf(n.body).asks, ...notIn(asksOf(n.title ?? "").asks, oneLine(n.body))];

/** What only a newer version asks; of one that is `away`, that it asks something nothing said here does. */
const newerAsks = (src: SaidSource): readonly Ask[] => {
  const own = `${oneLine(src.title)} ${oneLine(src.body)}`;
  const asks = (src.newer ?? []).flatMap(versionAsks).filter((a, i, all) => all.findIndex((b) => b.core === a.core) === i && notIn([a], own).length > 0);
  const away = notIn((src.away ?? []).flatMap(versionAsks), [own, ...asks.map((a) => a.words)].join(" "));
  return away.length === 0 ? asks : [...asks, { words: AWAY_LINE, core: AWAY_LINE }];
};

/** Every sentence of a memory, its title and its newer versions included, that limits who may be told; the text it is in when no one sentence can be picked out. Empty: it limits nothing. */
export function sharingAsks(src: SaidSource): readonly string[] {
  const own = [...asksOf(src.body).asks, ...notIn(asksOf(src.title ?? "").asks, oneLine(src.body))];
  return [...new Set([...own, ...newerAsks(src)].map((a) => a.words))];
}

/** The most bytes of requests said beside a handoff's words, or after a reminder's; past it, the neutral line stands for both. */
export const ASKS_BYTES = 480;

/** A text's requests, remembered: the wake's shape lays its sections out many times over the same handoffs. */
const asksMemo = new Map<string, readonly string[]>();
const ASKS_KEPT = 64;
function asksIn(body: string): readonly string[] {
  let asks = asksMemo.get(body);
  if (asks === undefined) {
    asks = sharingAsks({ body });
    if (asksMemo.size >= ASKS_KEPT) asksMemo.clear();
    asksMemo.set(body, asks);
  }
  return asks;
}

/** What `shown`, some of `body`'s lines, leaves out of who may be told: null for nothing, `CONDITION_LINE` when it is too long to say. */
export function asksPast(body: string, shown: readonly string[]): string | null {
  const said = oneLine(shown.join(" "));
  const missing = asksIn(body).filter((a) => !said.includes(a));
  if (missing.length === 0) return null;
  const asks = missing.join(" ");
  return bytes(asks) <= ASKS_BYTES ? asks : CONDITION_LINE;
}

/** The most characters of requests a list item carries beside its title; past it the title gives way to `CONDITION_LINE`. */
export const CONDITION_CHARS = 480;

/**
 * A recall list's item, which names a memory by title: its requests (`sharingAsks`) beside it as `condition`, as recall's excerpts say
 * theirs. Too long a one takes the title's place, so a title is never listed without it.
 */
export function listedAs(requests: readonly string[], title: string, instead = CONDITION_LINE): { title: string; condition?: string } {
  const asks = requests.join(" ");
  if (asks.length === 0) return { title };
  return asks.length <= CONDITION_CHARS ? { title, condition: asks } : { title: instead };
}

/** The same beside a memory shown with its words (one listed at a save): always said, before them; one too long to say, as `CONDITION_LINE`. */
export function conditionOf(requests: readonly string[]): { condition?: string } {
  const asks = requests.join(" ");
  return asks.length === 0 ? {} : { condition: asks.length <= CONDITION_CHARS ? asks : CONDITION_LINE };
}

export interface SaidOptions {
  /** What the list prints of it: its title, its first sentence, its first paragraph. */
  readonly lead: string;
  /** A body up to this many bytes is shown whole in place of `lead`. Absent: only one with a request is. */
  readonly whole?: number;
  /** The most bytes of the words and the request together. */
  readonly max?: number;
}

export function saidLine(src: SaidSource, o: SaidOptions): SaidLine {
  const body = oneLine(src.body);
  const title = oneLine(src.title);
  const lead = oneLine(o.lead);
  const max = o.max ?? SAID_LINE_BYTES;
  const mark = (t: string): string => (t.endsWith("…") ? t : `${t} …`);
  const own = asksOf(src.title ?? "").asks;
  const later = newerAsks(src);
  // Asked by the title alone, or by a newer version, and so said after the body.
  const beside = (words: string, asks: readonly Ask[]): string => (asks.length === 0 ? words : `${words} — ${asks.map((a) => a.words).join(" ")}`);
  if (body.length === 0 || bare(lead) === bare(body)) {
    const more = [...notIn(own, lead), ...later];
    const text = beside(lead, more);
    if (more.length === 0) return { text, cut: false, held: false };
    return { text: bytes(text) <= max ? text : CONDITION_LINE, cut: true, held: true };
  }
  const { asks, known } = asksOf(src.body);
  const size = bytes(body);
  if (own.length === 0 && asks.length === 0 && later.length === 0) return size <= (o.whole ?? 0) ? { text: body, cut: false, held: false } : { text: mark(lead), cut: true, held: false };
  const more = notIn(own, body);
  if (asks.length > 0 || own.length === 0) {
    const text = beside(body, [...more, ...later]);
    if (bytes(text) <= Math.max(o.whole ?? 0, Math.min(max, SAID_LINE_BYTES))) return { text, cut: false, held: true };
  }
  if (known && (more.length === 0 || lead.includes(title))) {
    const text = mark(beside(lead, [...asks.filter((a) => !lead.includes(a.words)), ...later]));
    if (bytes(text) <= max) return { text, cut: true, held: true };
  }
  return { text: CONDITION_LINE, cut: true, held: true };
}
