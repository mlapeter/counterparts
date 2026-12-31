/**
 * THE CLAUDE.AI WAKE'S SHAPE (2026-10-26, OL1b item 2; lightly held).
 *
 * claude.ai's `wake` is the same composition as every host's — the published
 * wake assembled for this moment, the clock, today's plain reminders — laid
 * out for a chat on the web, where the model reads it once before a reply and
 * the person is waiting:
 *
 *   1. ONE SHORT SESSION LINE. Desktop's head names four tools by name;
 *      claude.ai's says once to pass the id on every later call.
 *   2. WHAT IS FOR THE PERSON FIRST: the morning share (a slot, empty until
 *      the share carry for hookless hosts lands — OL1a owns that rule), then
 *      the clock and the plain reminders due today, then the wake with its
 *      "Coming up" and "Still open" lanes moved up to just under the framing
 *      line (`chatLanesFirst`). Nothing is reworded, cut or added: the lanes
 *      move whole, and every other line keeps its place.
 *   3. THE NIGHT, ONCE A DAY (HN1, 2026-11-04). The core's day's dream line,
 *      relayed in a chat, read as "say dream if you want" (trial, 2026-10-26),
 *      so it is never said here. Instead the first conversation of a day that
 *      owes a night is told to run it, then answer (`auto`), or to ask
 *      first (`ask`): claude.ai's own words (`server-words.ts#claudeAiNightLine`),
 *      after the notices, so the person's things come first. A client that
 *      can't hold the chain (GW1, Gemini) gets one plain line there, unclaimed.
 *   1b. THE FEELINGS ASK (WK-feel, 2026-12-17): one line under the session line
 *      (`server-words.ts#CHAT_FEELINGS_LINE`), for the people whose setup
 *      instructions predate the ask; never in a night's own wake (the demo's,
 *      the night routine's), nor the hooks door's.
 *   4. "THE SAME YOU" ONLY WHEN IT IS TRUE (`sameYouLine`): one line naming
 *      the hosts that share this store. None does yet — a claude.ai store is
 *      its own — so the server hands it nothing and the line is never printed.
 *
 * Pure text functions; the server composes and claims (`server.ts#wakeTool`).
 */
import { Buffer } from "node:buffer";

import { FRAMING, LEGACY_CONTEXT, LEGACY_FRAMING, PAGE_END_LINES, SHAPED_CONTEXT, collapsedLane } from "../../core/self/briefing.js";

/** The session line a claude.ai wake opens with. */
export function claudeAiSessionLine(session: string): string {
  return `Counterparts session ${session}: pass it as \`session\` on every later Counterparts call in this conversation.`;
}

/** The page's own last line (`core/self`): a lane heading inside the page is not a lane. */
const PAGE_END = "(End of my page.)";

/**
 * "Coming up" and then "Still open", each moved whole to just under the
 * framing line — in full, or collapsed to its one counting line. A lane is
 * its heading and every line after it up to the next blank line (lanes hold
 * no blank line; the page can, so headings are looked
 * for after the page's end line). A wake without the framing line, or without
 * either lane, comes back unchanged. Pure.
 */
export function chatLanesFirst(text: string): string {
  const lines = text.split("\n");
  const framing = lines.findIndex((l) => l === FRAMING.context || l === LEGACY_CONTEXT || l === SHAPED_CONTEXT);
  if (framing < 0) return text;
  const pageEnd = lines.indexOf(PAGE_END, framing);
  const from = pageEnd < 0 ? framing + 1 : pageEnd + 1;
  const blocks: string[][] = [];
  // A lane the budget collapsed to its one line ("Coming up: 1 — none due
  // today, 1 overdue; recall ids: …") moves too: it is still the lane.
  const lanes = [
    { lane: "horizon", headings: [FRAMING.horizon, LEGACY_FRAMING.horizon] as readonly string[] },
    { lane: "threads", headings: [FRAMING.threads] as readonly string[] },
  ] as const;
  for (const { lane, headings } of lanes) {
    const at = lines.findIndex((l, i) => i >= from && (headings.includes(l) || collapsedLane(l) === lane) && lines[i - 1] === "");
    if (at < 0) continue;
    let end = at + 1;
    while (end < lines.length && lines[end] !== "") end += 1;
    blocks.push(lines.slice(at, end));
    // Out, with the blank line after it, so no double blank is left behind.
    lines.splice(at, end - at + (lines[end] === "" ? 1 : 0));
  }
  if (blocks.length === 0) return text;
  const moved = blocks.flatMap((b) => [...b, ""]);
  // Under the framing line: its blank line, then the lanes, then what was first.
  const head = lines.slice(0, framing + 1);
  const rest = lines.slice(framing + 1);
  const restStart = rest[0] === "" ? rest.slice(1) : rest;
  return [...head, "", ...moved, ...restStart].join("\n");
}

/**
 * THE SEAM FOR "ONE ME" (the online plan, stage 3): the line that says this is
 * the same counterpart who works with the owner elsewhere, named by the hosts
 * that share this store. Null for none — the case today, so nothing prints.
 */
export function sameYouLine(owner: string | null, sharedWith: readonly string[]): string | null {
  if (sharedWith.length === 0) return null;
  const who = owner ?? "them";
  return `You are the same you who works with ${who} in ${sharedWith.join(" and ")}: one memory.`;
}

/** What a claude.ai wake is made of, in the order it is said. */
export interface ClaudeAiWakeParts {
  readonly session: string;
  /** The feelings ask (WK-feel, `server-words.ts#CHAT_FEELINGS_LINE`), under the session line; null in a night's own wake. Absent: none. */
  readonly feelings?: string | null;
  /** The morning share, carried (OL1a's): empty until that lands. */
  readonly share: readonly string[];
  /** The clock, the tag line when it rides apart, and today's plain reminders. */
  readonly lead: string;
  /** The wake itself, as composed. */
  readonly wake: string;
  /** ChatGPT's: the newest handoff in its own words (`leftOffWords`), under the wake. Absent or null: none. */
  readonly leftOff?: string | null;
  readonly sameYou: string | null;
  readonly notices: readonly string[];
  /** The night this conversation runs or asks about (HN1), or null: not owed, or another conversation has the day. */
  readonly night: string | null;
  readonly meet: string | null;
}

/** The claude.ai wake, laid out. Pure. */
export function claudeAiWakeText(p: ClaudeAiWakeParts): string {
  const parts = [
    claudeAiSessionLine(p.session),
    ...(p.feelings === undefined || p.feelings === null ? [] : [p.feelings]),
    ...(p.sameYou === null ? [] : [p.sameYou]),
    ...(p.share.length === 0 ? [] : [p.share.join("\n")]),
    `${p.lead}\n${chatLanesFirst(p.wake)}`.trimEnd(),
    ...(p.leftOff === undefined || p.leftOff === null ? [] : [p.leftOff]),
    ...(p.notices.length === 0 ? [] : [p.notices.join("\n")]),
    ...(p.night === null ? [] : [p.night]),
    ...(p.meet === null ? [] : [p.meet]),
  ];
  return parts.join("\n\n");
}

/**
 * THE NEWEST HANDOFF, IN PLAIN WORDS (2026-12-26, a ChatGPT wake's): what was left for next time, whole, so what it
 * asks to be kept private comes with it. Not which conversation left it, nor where, nor its size. Its lines are set
 * in, so none can pass for a line of the wake's. `newestFirst` as `Counterpart#readHandoffs` gives them: sentences
 * waiting for a delete are already out.
 */
export function leftOffWords(newestFirst: readonly { readonly body: string; readonly writtenOn: string }[]): string | null {
  const newest = newestFirst[0];
  if (newest === undefined || newest.body.trim().length === 0) return null;
  const more = newestFirst.length - 1;
  return [
    newest.writtenOn.length === 0 ? "Where you left off:" : `Where you left off (written ${newest.writtenOn}):`,
    ...newest.body.trim().split("\n").map((l) => (l.trim().length === 0 ? "" : `  ${l}`)),
    ...(more === 0 ? [] : [`(+${String(more)} earlier; recall "handoffs")`]),
  ].join("\n");
}

/**
 * THE HOOK'S CAP (PLG1-F, 2026-12-03; the spike on claude.ai web). A hook's output over about 10,000 characters
 * is saved to a file and the model sees its first ~2,000 (`config.ts#HOST_OUTPUT_CHARS`, `HOST_PREVIEW_CHARS`):
 * a 9 KB output arrived whole, a 14.7 KB one as a 2 KB preview. The hooks door holds the hook's whole output to
 * ~9,000 bytes, so the wake it carries is fitted here first. Measured as a hook prints it: UTF-8 bytes of the
 * text escaped inside a JSON string (bytes >= characters, and every newline counts twice).
 */
export function hookBytes(text: string): number {
  return Buffer.byteLength(JSON.stringify(text), "utf8") - 2;
}

/** How much of the page's opening is the "head" that outlasts "Still open" in a fit (bytes, whole lines). */
export const PAGE_HEAD_BYTES = 2_000;

/** What a fit can leave out, named in its one closing line. */
export type HookWakeDrop = "tail" | "page" | "threads" | "horizon";

export interface HookWakeFit {
  readonly text: string;
  /** The parts it left out (none: the wake as composed). */
  readonly dropped: ReadonlySet<HookWakeDrop>;
  /** Whether "Still open" is in the text, so its raises may be marked shown at the ack. */
  readonly threadsShown: boolean;
  /**
   * The lines that are never trimmed didn't fit either (a lead of hundreds of reminders, say): cut on a line
   * from the end. What was cut may have had a mark, so the caller holds none.
   */
  readonly cut: boolean;
}

/** The fit's closing line: what it left out, and where to find it. */
export function hookWakeFitLine(dropped: ReadonlySet<HookWakeDrop>): string {
  const names: [HookWakeDrop, string][] = [
    ["horizon", "Coming up"],
    ["threads", "Still open"],
    ["page", "part of my page"],
    ["tail", "the lines after my page"],
  ];
  const left = names.filter(([d]) => dropped.has(d)).map(([, n]) => n);
  const list = left.length <= 1 ? left.join("") : `${left.slice(0, -1).join(", ")} and ${left[left.length - 1] ?? ""}`;
  return `(To fit this conversation's start, this wake leaves out ${list}. The Counterparts recall tool finds what you need from them.)`;
}

const WAKE_END = /^<!-- counterparts:wake\/end\b/;

/** The lane a line heads ("Coming up" or "Still open", in full or collapsed to its one line), or null. */
function laneOf(l: string): "horizon" | "threads" | null {
  if (l === FRAMING.horizon || l === LEGACY_FRAMING.horizon || collapsedLane(l) === "horizon") return "horizon";
  if (l === FRAMING.threads || collapsedLane(l) === "threads") return "threads";
  return null;
}
/** The page's end line, whichever rung of the page's ladder printed it. */
const PAGE_ENDS: ReadonlySet<string> = new Set(Object.values(PAGE_END_LINES));

/** The page's end line's group: it goes with the first page line left out. */
const PAGE_END_LINE = -1;

/** A line of a fit: `group` null is never trimmed. */
interface FitLine {
  readonly text: string;
  readonly group: number | null;
}

/**
 * The claude.ai wake (`claudeAiWakeText`) fitted to `maxBytes` (`hookBytes`). Trims, never fails; a wake that
 * fits comes back as it is. Never trimmed: the session line, the lead (the clock, and today's reminders, which
 * are claimed at the ack), the wake's head down to its framing line, the wake's end line, the notices (a few
 * short lines: an update, the doctor's red line, a chat's deletes still held), the night line and the first
 * meeting's offer (both claimed at the ack). The page's end line goes with its first line left out, so
 * the page's own top line says it was cut and where to read it whole. Left out first to last, each only
 * while the text is still over:
 *
 *   1. the lines after the page (Might be relevant, the recent days, Last here), the last block first;
 *   2. the page past its head (`PAGE_HEAD_BYTES`), a line at a time from its end;
 *   3. "Still open", whole (and then its raises aren't marked: `threadsShown`);
 *   4. the page's head, a line at a time from its end;
 *   5. "Coming up", whole.
 *
 * A lane is known by its heading wherever it sits (under the framing line, where `chatLanesFirst` moves it, or
 * anywhere after), so "Still open" never goes as an unnamed block with its raises still held.
 *
 * What it left out is named in one closing line (`hookWakeFitLine`). A wake without the framing line: its
 * lines after the first go from the end, as (1). Still over after all of that: cut on a line from the end
 * (`cut`). Pure.
 */
export function fitClaudeAiWake(p: ClaudeAiWakeParts, maxBytes: number): HookWakeFit {
  const whole = claudeAiWakeText(p);
  if (hookBytes(whole) <= maxBytes) return { text: whole, dropped: new Set(), threadsShown: true, cut: false };

  const lines: FitLine[] = [];
  const kinds = new Map<number, HookWakeDrop>();
  let next = 0;
  const group = (kind: HookWakeDrop): number => {
    const g = next;
    next += 1;
    kinds.set(g, kind);
    return g;
  };
  const part = (text: string, g: number | null): void => {
    if (lines.length > 0) lines.push({ text: "", group: null });
    for (const t of text.split("\n")) lines.push({ text: t, group: g });
  };
  const tag = (t: string, g: number | null): void => {
    lines.push({ text: t, group: WAKE_END.test(t) ? null : g });
  };
  const tailOrder: number[] = [];
  const bodyOrder: number[] = [];
  const headOrder: number[] = [];
  const threads: number[] = [];
  const horizon: number[] = [];

  part(claudeAiSessionLine(p.session), null);
  if (p.feelings !== undefined && p.feelings !== null) part(p.feelings, null);
  if (p.sameYou !== null) part(p.sameYou, null);
  if (p.share.length > 0) part(p.share.join("\n"), null);
  // The lead and the wake are one part, joined by one newline (`claudeAiWakeText`): the lead's lines are kept.
  part(p.lead, null);
  const w = chatLanesFirst(p.wake).trimEnd().split("\n");
  // Blocks between blank lines, each its own group; the last goes first. A lane's block is the lane's.
  const blocks = (from: number, to: number): void => {
    const made: number[] = [];
    let g: number | null = null;
    for (let i = from; i < to; i += 1) {
      const t = w[i] ?? "";
      if (t === "" || WAKE_END.test(t)) {
        g = null;
        tag(t, null);
        continue;
      }
      if (g === null) {
        const lane = laneOf(t);
        g = group(lane ?? "tail");
        (lane === "threads" ? threads : lane === "horizon" ? horizon : made).push(g);
      }
      tag(t, g);
    }
    tailOrder.push(...made.reverse());
  };
  const framing = w.findIndex((l) => l === FRAMING.context || l === LEGACY_CONTEXT || l === SHAPED_CONTEXT);
  if (framing < 0) {
    tag(w[0] ?? "", null);
    blocks(1, w.length);
  } else {
    for (let i = 0; i <= framing; i += 1) tag(w[i] ?? "", null);
    // The lanes `chatLanesFirst` moved to just under the framing line.
    let i = framing + 1;
    while (i < w.length) {
      const t = w[i] ?? "";
      if (t === "") {
        tag(t, null);
        i += 1;
        continue;
      }
      const lane = laneOf(t);
      if (lane === null) break;
      const g = group(lane);
      (lane === "horizon" ? horizon : threads).push(g);
      while (i < w.length && w[i] !== "") {
        tag(w[i] ?? "", g);
        i += 1;
      }
    }
    // The page: up to its end line, whichever rung printed it; a wake too young for an end line has its "Who I
    // am" block where the page goes (day 0), which stands for it.
    const ended = w.findIndex((l, k) => k >= i && PAGE_ENDS.has(l));
    const pageTo = ended >= 0 ? ended : w[i] === FRAMING.identity ? w.indexOf("", i) < 0 ? w.length : w.indexOf("", i) : i;
    // A line at a time: the head (whole lines up to `PAGE_HEAD_BYTES`) outlasts "Still open".
    let used = 0;
    const head: number[] = [];
    const body: number[] = [];
    for (let k = i; k < pageTo; k += 1) {
      const t = w[k] ?? "";
      // A lane's heading at a block's start inside this span is taken as the lane (the review of #938): a
      // "Still open" left as page lines would go with its raises still held. At worst a page's own heading of
      // that name is taken for one, and its block counts as the lane: fewer marks, never more.
      const lane = k === i || w[k - 1] === "" ? laneOf(t) : null;
      if (lane !== null) {
        const g = group(lane);
        (lane === "threads" ? threads : horizon).push(g);
        while (k < pageTo && w[k] !== "") {
          tag(w[k] ?? "", g);
          k += 1;
        }
        k -= 1;
        continue;
      }
      used += hookBytes(t) + 2;
      const g = group("page");
      (used <= PAGE_HEAD_BYTES ? head : body).push(g);
      tag(t, g);
    }
    bodyOrder.push(...body.reverse());
    headOrder.push(...head.reverse());
    // The end line goes with the first page line left out: the page's top line says that a page without it was
    // cut, and where to read it whole (`briefing-page.ts#pageTopLine`).
    if (ended >= 0) lines.push({ text: w[ended] ?? "", group: PAGE_END_LINE });
    blocks(ended >= 0 ? ended + 1 : pageTo, w.length);
  }
  if (p.notices.length > 0) part(p.notices.join("\n"), null);
  if (p.night !== null) part(p.night, null);
  if (p.meet !== null) part(p.meet, null);

  const order = [...tailOrder, ...bodyOrder, ...threads, ...headOrder, ...horizon];
  const gone = new Set<number>();
  const dropped = new Set<HookWakeDrop>();
  const render = (): string => {
    const out: string[] = [];
    for (const l of lines) {
      if (l.group === PAGE_END_LINE ? dropped.has("page") : l.group !== null && gone.has(l.group)) continue;
      // No two blank lines in a row, and none first.
      if (l.text === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
      out.push(l.text);
    }
    while (out.length > 0 && out[out.length - 1] === "") out.pop();
    if (dropped.size > 0) out.push("", hookWakeFitLine(dropped));
    return out.join("\n");
  };
  for (const g of order) {
    gone.add(g);
    const kind = kinds.get(g);
    if (kind !== undefined) dropped.add(kind);
    const text = render();
    if (hookBytes(text) <= maxBytes) return { text, dropped, threadsShown: threads.every((t) => !gone.has(t)), cut: false };
  }
  return { text: cutToFit(render(), maxBytes), dropped, threadsShown: false, cut: true };
}

/** `text` cut on a line from its end until it fits `maxBytes` (`hookBytes`); a first line still too long is cut within. Pure. */
export function cutToFit(text: string, maxBytes: number): string {
  if (hookBytes(text) <= maxBytes) return text;
  const lines = text.split("\n");
  while (lines.length > 1 && hookBytes(lines.join("\n")) > maxBytes) lines.pop();
  let last = lines.join("\n");
  const points = [...last];
  while (points.length > 0 && hookBytes(last) > maxBytes) {
    points.pop();
    last = points.join("");
  }
  return last;
}
