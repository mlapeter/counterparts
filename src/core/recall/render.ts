/**
 * The bounded injection.
 *
 * Scar §2.3, in one sentence: *a budget on a sub-lane is not a budget, and "we
 * rendered it" is not "they received it."* v1 byte-capped its index lane at 8,192
 * and left the composed bundle unbounded; every session for eleven days received
 * about 3 of 16 elements, and nothing said so. So:
 *
 *   - the budget governs the **composed total**, sentinel included;
 *   - the **trim order is explicit** (`TRIM_ORDER`) and tested, not emergent;
 *   - every render ends with a **self-describing tail sentinel** (counts + bytes)
 *     so the consumer can verify arrival from the last line alone;
 *   - there is a **delivery-side** event, not only a render-side one
 *     (`Recall.noteDelivered`).
 *
 * **Ids resolve to text HERE**, at render time, through the `Resolve` seam — never
 * baked into the decision record or the telemetry. An erased memory stops
 * resolving the instant it leaves the store, where baked-in text would outlive
 * erasure for a whole retention window.
 *
 * **A quiet turn renders the empty string**, not an empty block and not a bare
 * sentinel (§9 OUTPUTS).
 */

import { MORE, flattenKeepingBreaks, headShown, overOf, unbroken } from "../excerpt.js";

/**
 * THE OQ4 PROBE, STEP 0 → STEP 1 → STEP 2. The "quietly available / ignorable"
 * header was v1's deliberate, never-measured probe of whether footnotes are
 * actually ignorable to a model (contract §7 OQ4). On 2026-09-14 the model, asked
 * "what do you remember?", asserted counts and characterizations of five
 * footnoted memories from their 80-byte titles without expanding one
 * (IMPROVEMENTS U5): "ignorable" read as "not obligated", which is right for the
 * ambient design and says nothing about what to do before RELYING on one. Step 1
 * kept the word and added the one instruction the failure lacked.
 *
 * Step 1 → step 2 on 2026-11-30 (owner ruling, a two-week measured experiment):
 * "ignorable" becomes "may be relevant". The quiet tier carries nearly all of
 * the useful ambient recall — the loud tier fires on a small share of turns — so
 * "ignorable" is untrue of what it labels. The expand-before-citing clause stays
 * whole, word for word. A benchmark lead prompted the look, but the change
 * stands on its own: no benchmark scores this wording. Baseline, from
 * `counterparts probe-oq4` on the owner's store at 0.4.0: 3.0% of footnotes
 * expanded in the same session; boundary hit rate footnotes 1.9%, loud 4.1%.
 * Read 2026-12-15 by session arm: expands rose a little and ratings of 2-3 with
 * them, every interval crossing zero. Step 2 stays, for every session
 * (docs/CHECK-AFTER.md).
 *
 * Every earlier step's string is kept beside the live one, so a step reverses
 * with a one-line ruling and text written under an older header (transcripts,
 * fixtures) stays recognizable; anything that recognizes the block matches the
 * shared "Quietly available" prefix. The measurement is `probe.ts`
 * (`counterparts probe-oq4`), from rows the store already keeps, so the
 * before/after reads off the same table.
 */
export const FOOTNOTE_HEADER_STEP_0 = "Quietly available (ignorable):";
export const FOOTNOTE_HEADER_STEP_1 =
  "Quietly available (ignorable; expand an id with recall before citing one):";
export const FOOTNOTE_HEADER_STEP_2 =
  "Quietly available (may be relevant; expand an id with recall before citing one):";

/**
 * Framing is load-bearing and part of the spec (§9 G17). The footnote header
 * is the OQ4 probe's one string (above); everything else here is v1's.
 */
export const FRAMING = {
  /** Content-free by construction: no ids, no bodies, no feeling named. */
  affect: "Something here carries weight.",
  surfacedHeader: "Came to mind:",
  footnoteHeader: FOOTNOTE_HEADER_STEP_2,
  /**
   * ONE WORD, IN FRONT OF A CHAPTER (owner ruling, 2026-09-04 — LAUNCH-STATUS
   * §I14). A journal entry is the first-person ACCOUNT a memory was made from,
   * not a memory: it sits outside every sleep phase (`sleep/types.ts#isJournal`)
   * and the dashboard has said so in prose since #33, while recall delivered
   * `epi_` rows unmarked in both tiers. The ruling keeps them recallable — a
   * chapter about the lighthouse conversation may rightly come to mind — and
   * makes them say what they are.
   *
   * It is a LABEL, never a filter: nothing about what is recallable, ranked or
   * gated moves. And it goes in front of the text rather than after it, for the
   * same reason the wake's date does (`self/briefing.ts#datePrefix`): what
   * qualifies a claim has to be read before the claim, not after it has landed.
   */
  journal: "Journal:",
  /**
   * ONE WORD, IN FRONT OF A QUIET POINTER (association build 2, 2026-09-28 —
   * working default). A pointer came to mind by association — a link from
   * something the turn did reach — not by the turn's own words or meaning, and
   * the reader should know that before it reads the title. Same shape and same
   * reason as `journal`: a label, never a filter.
   */
  linked: "Linked:",
  /**
   * ONE LABEL, IN FRONT OF A MEMORY ANOTHER NAMED (see-also, 2026-10-29): it
   * is here because a memory this turn shows names its id, not because the
   * turn's words or meaning reached it. Same shape and reason as `linked`.
   */
  seeAlso: "See also:",
  /**
   * THE BELIEFS SLOT'S HEADER (wave 2 lane E, 2026-10-22; design §7): what
   * the subjects this turn named are held to be, in a slot of their own, so
   * a belief never reads as a footnote and a reader knows it may rate one.
   */
  beliefsHeader: "Held about what came up (beliefs; rate like footnotes):",
  /**
   * LT3-P'S HEADER (2026-12-01, an experiment, `prefs.ts`): the owner's
   * standing preferences this turn cued, IN FULL, with their ids, so a reader
   * applies them and a session can rate them. In the session arm "new" only.
   */
  preferencesHeader: "Standing preferences this touches (in full; rate like footnotes):",
} as const;

export type Lane = "lead" | "belief" | "preference" | "footnote" | "surfaced" | "affect";

/**
 * The explicit trim order: cheapest-to-lose first. The beliefs slot is an
 * experiment measured against the footnotes (wave 2 lane E), so it gives way
 * first, weakest belief first, and never takes a footnote's room. Footnotes are
 * pointers and go weakest-first; surfaced gists are rare and expensive to have
 * earned; the affect flag is one content-free line and is the last thing standing.
 * Before any of them go the leads (lane `lead`, `fold-lead.ts`): a line's extra
 * words never cost another memory its line.
 */
export const TRIM_ORDER: readonly Lane[] = ["belief", "footnote", "surfaced", "affect"];

/** One belief line of the slot, composed by the caller (`beliefLine`), strongest first. */
export interface BeliefLine {
  readonly id: string;
  readonly text: string;
}

/**
 * A belief's strength in one word (lane E, 2026-10-22): what the slot and the
 * wake's project line say beside a statement. Contested says so first. The
 * cuts are physics' strength on the support arm's scale (`BELIEF_SUPPORT_CAP`
 * 0.9): about two well-spread supports pass 0.45, about four 0.65. CAL.
 */
export function strengthWord(strength: number, contested = false): string {
  if (contested) return "contested";
  if (strength > 0.65) return "firm";
  if (strength > 0.45) return "fairly sure";
  return "tentative";
}

/**
 * One belief line's text, without the dash: `Subject: statement (word; N
 * memories) [id]`. The statement alone is clipped; the subject, the word, the
 * count and the id ride outside the clip, as a footnote's label does.
 */
export function beliefLine(b: { id: string; subject: string; statement: string; strength: number; support: number; contested?: boolean }, maxBytes: number): string {
  const who = b.subject.trim().length === 0 ? "" : `${b.subject.trim()}: `;
  const count = `${String(b.support)} ${b.support === 1 ? "memory" : "memories"}`;
  return `${who}${clip(b.statement, maxBytes)} (${strengthWord(b.strength, b.contested === true)}; ${count}) [${b.id}]`;
}

export interface Resolved {
  readonly title: string;
  readonly gist: string;
  /** `title` is the first line of a memory that has none and says more after it. */
  readonly untitled?: true;
  /** True when the row is a journal entry (`ProseDoc.type === "episode"`), which
   *  renders with `FRAMING.journal` in front of it. Absent reads as false, so a
   *  resolver that predates the label marks nothing. */
  readonly journal?: boolean;
  /** True for a quiet pointer (`Candidate.linkOnly`), which renders with
   *  `FRAMING.linked` in front of it. Absent reads as false. */
  readonly linked?: boolean;
  /** True for a memory a shown one named (`activate.ts#seeAlso`), which renders with
   *  `FRAMING.seeAlso` in front of it. Absent reads as false. */
  readonly seeAlso?: boolean;
  /** A tighter title clip for this line (see-also's `SEE_ALSO_TITLE_BYTES`);
   *  the render's `titleBytes` when absent, never wider than it. */
  readonly titleBytes?: number;
  /**
   * The memory's STANDING in a contradiction (2026-09-29, `standing.ts`): a
   * qualifier in front (`Earlier (now [id]): `, `Unsettled — may be out of
   * date, see [id]: `) and a pointer after (` (disagrees with [id])`).
   * Outside the clip, like the journal word. Absent: nothing to say.
   */
  readonly standing?: { readonly prefix: string; readonly suffix: string };
  /**
   * THE FOLDED MEMORY THIS SUMMARY'S LINE LEADS WITH (2026-12-22,
   * `fold-lead.ts`): the one the turn matched, by title and id, `in:` the
   * summary. In front of everything else, its title clipped on its own.
   * `after`: its own pointers, as its line alone would carry. `plain`: the
   * line's standing without the lead, for when the bytes don't fit it. Absent: none.
   */
  readonly lead?: {
    readonly id: string;
    readonly title: string;
    readonly titleBytes: number;
    readonly after: string;
    readonly plain: { readonly prefix: string; readonly suffix: string } | null;
  };
  /**
   * A reader host's own note (CX2, `core/reader-note.ts`): "gpt-x in Codex's own
   * note about itself and the owner — not about us". After the text, outside the
   * clip, like the standing's pointer. Absent: an ordinary memory.
   */
  readonly reader?: string;
  /**
   * The memory's whole text: what a preference shown in full shows, and what a
   * loud line's `gist` (its first paragraph) is the start of, so the line can
   * finish a sentence, bring a condition along and say what it leaves out
   * (`excerpt.ts`). Absent: its gist is all there is.
   */
  readonly body?: string;
}

/** Id -> text, at render time. */
export type Resolve = (id: string) => Resolved;

export interface RenderInput {
  readonly turn: number;
  readonly affectFlag: boolean;
  /** Ids, strongest first. */
  readonly surfaced: readonly string[];
  readonly footnotes: readonly string[];
  /** The beliefs slot's lines, strongest first (lane E). Absent or empty: no slot, and the render is what it was. */
  readonly beliefs?: readonly BeliefLine[];
  /**
   * LT3-P (2026-12-01, `prefs.ts`): owner preferences to show IN FULL, in
   * their own block before the footnotes, with ids. Under byte pressure one
   * is DEGRADED to an ordinary footnote title (lane `preference` in
   * `trimmed`) after the beliefs slot gives way and before any footnote is
   * cut, so a full memory never starves the titles silently. Absent or empty:
   * the render is what it was.
   */
  readonly preferences?: readonly string[];
  /** LT3-P: a preference's body is clipped to this many bytes. Absent: `gistBytes`. */
  readonly preferenceBytes?: number;
  readonly budgetBytes: number;
  readonly gistBytes: number;
  readonly titleBytes: number;
  readonly pressureRatio: number;
}

export interface TrimEvent {
  readonly lane: Lane;
  readonly id: string | null;
}

export interface RenderResult {
  readonly text: string;
  readonly bytes: number;
  readonly budgetBytes: number;
  readonly surfaced: string[];
  readonly footnotes: string[];
  /** The belief ids the render carried, in order (lane E); empty when none. */
  readonly beliefs: string[];
  /** LT3-P: the preference ids shown in full; empty when none. A degraded one is in `footnotes`. */
  readonly preferences: string[];
  /** What the beliefs slot cost: its header, lines and blank line, in bytes; 0 when none. */
  readonly beliefBytes: number;
  readonly affectFlag: boolean;
  /** The lines that led with a folded memory (`Resolved.lead`), by the summary's id. */
  readonly led: string[];
  readonly trimmed: TrimEvent[];
  /** The tail line, or null on a quiet turn. */
  readonly sentinel: string | null;
  /** True when the composed render crossed the pressure ratio — the tripwire
   *  that fires when a budget is APPROACHED, not only when it blows (scar §2.4). */
  readonly pressure: boolean;
}

const encoder = new TextEncoder();

export function byteLength(s: string): number {
  return encoder.encode(s).length;
}

/** Truncate to a byte budget on a character boundary, marking the elision. */
export function clip(text: string, maxBytes: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (byteLength(flat) <= maxBytes) return flat;
  const ell = "...";
  const room = Math.max(0, maxBytes - byteLength(ell));
  let out = "";
  for (const ch of flat) {
    if (byteLength(out + ch) > room) break;
    out += ch;
  }
  return `${out.trimEnd()}${ell}`;
}

/**
 * A footnote's title, inside `maxBytes`: cut at a word and marked `MORE`, and
 * marked too when it is the first line of a memory that says more (`more`).
 */
export function clipTitle(text: string, maxBytes: number, more = false): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (byteLength(flat) <= maxBytes && !more) return flat;
  if (byteLength(`${flat} (more)`) <= maxBytes) return `${flat} (more)`;
  const room = Math.max(0, maxBytes - byteLength(MORE));
  let out = "";
  for (const ch of flat) {
    if (byteLength(out + ch) > room) break;
    out += ch;
  }
  const space = out.lastIndexOf(" ");
  const midWord = !/^\s/u.test(flat.slice(out.length));
  return `${(midWord && space > out.length * 0.6 ? out.slice(0, space) : out).trimEnd()}${MORE}`;
}

/**
 * The one-word prefix, OUTSIDE the clip. The label is what tells a reader the
 * line is not a memory, so it can never be the part that the byte budget eats:
 * clipping runs on the content and the label is added afterwards. A line that
 * did not fit is dropped whole by the trim order, which is where that decision
 * belongs.
 */
function label(r: Resolved): string {
  const lead = r.lead === undefined ? "" : `${clip(r.lead.title, r.lead.titleBytes)} [${r.lead.id}]${r.lead.after}, in: `;
  return `${lead}${r.linked === true ? `${FRAMING.linked} ` : ""}${r.seeAlso === true ? `${FRAMING.seeAlso} ` : ""}${r.journal === true ? `${FRAMING.journal} ` : ""}${r.standing?.prefix ?? ""}`;
}

/** The standing's pointer, after the text and outside the clip, like the label. */
function after(r: Resolved): string {
  return `${r.standing?.suffix ?? ""}${r.reader === undefined ? "" : ` (${r.reader})`}`;
}

/**
 * A memory's own words in a line: whole when they fit `maxBytes`, else closed
 * on a sentence, with what is left out said and the id (`excerpt.ts`). A loud
 * line (`paragraph`) starts from the first paragraph alone.
 */
function wordsShown(r: Resolved, id: string, maxBytes: number, paragraph: boolean): string {
  const body = r.body ?? r.gist;
  const fits = charsWithin(body, maxBytes);
  const room = paragraph ? Math.min(fits, unbroken(flattenKeepingBreaks(r.gist.slice(0, maxBytes * 4))).length) : fits;
  return headShown(body, room, overOf(fits), id);
}

/** How many characters of `text`, on one line, `maxBytes` holds; `maxBytes` when it holds them all. */
function charsWithin(text: string, maxBytes: number): number {
  let bytes = 0;
  let chars = 0;
  for (const ch of unbroken(flattenKeepingBreaks(text.slice(0, maxBytes * 4)))) {
    bytes += byteLength(ch);
    if (bytes > maxBytes) return chars;
    chars += ch.length;
  }
  return maxBytes;
}

function openMarker(turn: number): string {
  return `<!-- counterparts:recall t=${turn} -->`;
}

function sentinelLine(
  surfaced: number,
  footnotes: number,
  affect: boolean,
  bytes: number,
  beliefs = 0,
  preferences = 0,
): string {
  // `beliefs=` only when the slot carried one (lane E), `preferences=` only
  // when LT3-P showed one: a turn without them ends on exactly the line it always did.
  return `<!-- counterparts:recall/end surfaced=${surfaced} footnotes=${footnotes} affect=${affect ? 1 : 0}${beliefs > 0 ? ` beliefs=${beliefs}` : ""}${preferences > 0 ? ` preferences=${preferences}` : ""} bytes=${bytes} -->`;
}

interface Composition {
  text: string;
  bytes: number;
  sentinel: string;
  beliefBytes: number;
}

function compose(
  input: RenderInput,
  resolve: Resolve,
  surfaced: readonly string[],
  footnotes: readonly string[],
  affect: boolean,
  beliefs: readonly BeliefLine[] = [],
  preferences: readonly string[] = [],
  plain = false,
): Composition {
  const lines: string[] = [openMarker(input.turn)];
  if (affect) lines.push(FRAMING.affect);
  if (surfaced.length > 0) {
    lines.push("", FRAMING.surfacedHeader);
    for (const id of surfaced) {
      const r = resolve(id);
      lines.push(`- ${label(r)}${plain ? clip(r.gist, input.gistBytes) : wordsShown(r, id, input.gistBytes, true)}${after(r)}`);
    }
  }
  // LT3-P: the owner's preferences in full, ids shown so they can be rated.
  if (preferences.length > 0) {
    lines.push("", FRAMING.preferencesHeader);
    for (const id of preferences) {
      const r = resolve(id);
      lines.push(`- ${label(r)}${plain ? clip(r.body ?? r.gist, input.preferenceBytes ?? input.gistBytes) : wordsShown(r, id, input.preferenceBytes ?? input.gistBytes, false)} [${id}]${after(r)}`);
    }
  }
  if (footnotes.length > 0) {
    lines.push("", FRAMING.footnoteHeader);
    // Pointers with short titles, NEVER bodies (§9 OUTPUTS).
    for (const id of footnotes) {
      const r = resolve(id);
      const titleBytes = r.titleBytes === undefined ? input.titleBytes : Math.min(input.titleBytes, r.titleBytes);
      lines.push(`- ${label(r)}${plain ? clip(r.title, titleBytes) : clipTitle(r.title, titleBytes, r.untitled === true)} [${id}]${after(r)}`);
    }
  }
  // THE BELIEFS SLOT (lane E), after the footnotes, in its own labelled block.
  let beliefBytes = 0;
  if (beliefs.length > 0) {
    const block = ["", FRAMING.beliefsHeader, ...beliefs.map((b) => `- ${b.text}`)];
    beliefBytes = byteLength(`\n${block.join("\n")}`);
    lines.push(...block);
  }
  const body = lines.join("\n");
  // Fixed point: the sentinel states the total byte count, and stating it changes
  // it. Two or three passes settle once the digit count stops moving.
  let total = byteLength(body) + 1;
  let sentinel = sentinelLine(surfaced.length, footnotes.length, affect, total, beliefs.length, preferences.length);
  for (let i = 0; i < 5; i++) {
    const next = byteLength(body) + 1 + byteLength(sentinel);
    if (next === total) break;
    total = next;
    sentinel = sentinelLine(surfaced.length, footnotes.length, affect, total, beliefs.length, preferences.length);
  }
  const text = `${body}\n${sentinel}`;
  return { text, bytes: byteLength(text), sentinel, beliefBytes };
}

/**
 * Compose within the budget, trimming in `TRIM_ORDER` until it fits. If even the
 * smallest render does not fit, the turn goes quiet — an over-budget injection is
 * never emitted, and a truncated one is not a smaller injection but a corrupted
 * one.
 */
export function render(input: RenderInput, resolveLine: Resolve): RenderResult {
  const surfaced = [...input.surfaced];
  const footnotes = [...input.footnotes];
  const beliefs = [...(input.beliefs ?? [])];
  const preferences = [...(input.preferences ?? [])];
  let affect = input.affectFlag;
  const trimmed: TrimEvent[] = [];
  // The lines still leading with a folded memory, weakest last (footnotes, then loud).
  const leading = [...surfaced, ...preferences, ...footnotes].filter((id) => resolveLine(id).lead !== undefined);
  const resolve: Resolve = (id) => {
    const r = resolveLine(id);
    if (r.lead === undefined || leading.includes(id)) return r;
    const { lead, standing: _, ...plain } = r;
    return lead.plain === null ? plain : { ...plain, standing: lead.plain };
  };

  if (surfaced.length === 0 && footnotes.length === 0 && beliefs.length === 0 && preferences.length === 0 && !affect) {
    return {
      text: "",
      bytes: 0,
      budgetBytes: input.budgetBytes,
      surfaced: [],
      footnotes: [],
      beliefs: [],
      preferences: [],
      beliefBytes: 0,
      affectFlag: false,
      led: [],
      trimmed,
      sentinel: null,
      pressure: false,
    };
  }

  // Short of bytes, the finished sentences and the notes of what is left out go
  // first, all at once: the block is then the plain one, each line clipped at its
  // own bytes, and is trimmed as that one always was. So they cost no line.
  let plain = false;
  for (;;) {
    const c = compose(input, resolve, surfaced, footnotes, affect, beliefs, preferences, plain);
    if (c.bytes <= input.budgetBytes) {
      return {
        text: c.text,
        bytes: c.bytes,
        budgetBytes: input.budgetBytes,
        surfaced,
        footnotes,
        beliefs: beliefs.map((b) => b.id),
        preferences,
        beliefBytes: c.beliefBytes,
        affectFlag: affect,
        led: leading,
        trimmed,
        sentinel: c.sentinel,
        pressure: c.bytes >= input.budgetBytes * input.pressureRatio,
      };
    }
    if (!plain) {
      plain = true;
      continue;
    }
    let cut = false;
    // The leads first, weakest line first: the render is then what it was without them.
    const lead = leading.pop();
    if (lead !== undefined) {
      trimmed.push({ lane: "lead", id: lead });
      continue;
    }
    // LT3-P: after the beliefs slot, before any footnote, a full preference
    // gives way to its title, at the head of the footnotes (it was cued first).
    if (beliefs.length === 0 && preferences.length > 0) {
      const id = preferences.pop() as string;
      footnotes.unshift(id);
      trimmed.push({ lane: "preference", id });
      continue;
    }
    for (const lane of TRIM_ORDER) {
      if (lane === "belief" && beliefs.length > 0) {
        trimmed.push({ lane, id: beliefs.pop()?.id ?? null });
        cut = true;
        break;
      }
      if (lane === "footnote" && footnotes.length > 0) {
        trimmed.push({ lane, id: footnotes.pop() ?? null });
        cut = true;
        break;
      }
      if (lane === "surfaced" && surfaced.length > 0) {
        trimmed.push({ lane, id: surfaced.pop() ?? null });
        cut = true;
        break;
      }
      if (lane === "affect" && affect) {
        trimmed.push({ lane, id: null });
        affect = false;
        cut = true;
        break;
      }
    }
    if (!cut) {
      // Nothing left to give: go quiet rather than emit an over-budget render.
      return {
        text: "",
        bytes: 0,
        budgetBytes: input.budgetBytes,
        surfaced: [],
        footnotes: [],
        beliefs: [],
        preferences: [],
        beliefBytes: 0,
        affectFlag: false,
        led: [],
        trimmed,
        sentinel: null,
        pressure: true,
      };
    }
  }
}
