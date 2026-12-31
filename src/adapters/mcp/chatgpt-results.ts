/**
 * WHAT A TOOL RESULT SAYS TO CHATGPT (2026-12-26, for its plugin directory).
 *
 * OpenAI's review asks that a result carry only what the request needs, and no "telemetry/internal identifiers (for
 * example, session, trace, or request IDs)". So a result on its way to a ChatGPT connection loses the machinery:
 * other conversations' ids, search internals, sizes, the wake's tags. One pure pass, over the finished result, called
 * from one place (`server.ts#callFromParams`, the wire alone): the engine, our own callers of `McpServer#call`, and
 * every other AI get exactly what they got before.
 *
 * WHAT IT KEEPS, by construction: it drops KNOWN machinery by name and passes everything else through, so a field
 * added later, or one that protects someone (a memory's own "don't tell X", `condition`, `unconfirmed`, `removed`,
 * `dropped`, `standing`, `heldForRemoval`, an undo's words), reaches ChatGPT unless it is named here. Words a person
 * or the counterpart wrote are never edited: text rules match only whole lines the server composes, and the page is
 * skipped. `status` alone is a list of what to say, and only when it is the census.
 *
 * NOT TOUCHED: `dream` and `reflect` bundles and prompts, which the night works from (its byte room, short ids, and the
 * `session:` its next step is matched by). Only the echo of whose conversation a nameless call went with goes, whichever
 * way it was matched (the most recent one, or tonight's claim); no step reads that field.
 *
 * The wake's handoffs and "Open here now" are left out before this, as it is composed (`server.ts#composeChatWake`,
 * `withoutHandoffs`): what a handoff names is left out of "Still open", so cutting its lines here would lose a question.
 * The newest one's own words are said there instead (`chat-wake.ts#leftOffWords`), and pass here untouched.
 */
import { BOOTSTRAP } from "../../core/self/index.js";
import { PUBLISHED_WORDS, pageEndLine, readPageTopLine } from "../../core/self/briefing.js";
import type { PageRung } from "../../core/self/briefing.js";
import type { ToolResult } from "./server-options.js";

type Payload = Record<string, unknown>;

const isObject = (v: unknown): v is Payload => v !== null && typeof v === "object" && !Array.isArray(v);

/** Machinery at the top of a result. A `session` here only echoes the call's; `wake`'s, which later calls need, is kept (`wakeFor`). */
const TOP_DROPPED: ReadonlySet<string> = new Set(["session", "path", "semantic", "considered", "storeSize", "chars", "boundTo", "boundBy", "scope", "setBy", "appearsAtWake"]);

/** Said in place of a note that names the conversation a nameless call was filed under, which may be another's. */
export const UNNAMED_CALL_NOTE = "No session was named, so this call was filed under the most recent session here, which may be another conversation's. Pass the session id wake gave this conversation.";

/** What another conversation is called, in place of its id. */
const OTHER = "another conversation";

/** The server's own sentences that name a place or a console ChatGPT's person doesn't have, in the fields that hold only the server's words. */
const NOTE_FIELDS: ReadonlySet<string> = new Set(["note", "detail", "notFound", "refused", "nightsGloss"]);
const NOTE_WORDS: readonly (readonly [string, string])[] = [
  [" The console's read-only `counterparts night` lists the recent ones.", ""],
  [" Undoing a dream is the owner's, in the console.", ""],
  ["No live handoff in this folder.", "No live handoff."],
  ["This folder's live handoffs", "The live handoffs"],
  [", this folder's and what's about you or the owner; then other folders'.", "."],
  ["No exchange with another session in this folder in", "No exchange with another conversation in"],
  ["to me in this folder, in another session", "to me in another conversation"],
  ["Nothing is set for this directory, so", "Nothing is set, so"],
  ["claude.ai's chats are no longer", "Conversations are no longer"],
  ["in every claude.ai chat", "in every conversation"],
  ["claude.ai keeps no transcript here", "no transcript is kept here"],
  ["memory is off for claude.ai.", "memory is off."],
  ["memory is paused for claude.ai.", "memory is paused."],
];

const reworded = (s: string): string => NOTE_WORDS.reduce((t, [from, to]) => t.split(from).join(to), s);

/** The server's words around what it quotes. From the first quote mark to the last may be a title, which may hold marks of its own: never edited. */
function noteWords(s: string): string {
  const marks = [...s.matchAll(/["“”]/g)].map((m) => m.index);
  const [first, last] = [marks[0], marks[marks.length - 1]];
  return first === undefined || last === undefined ? reworded(s) : reworded(s.slice(0, first)) + s.slice(first, last + 1) + reworded(s.slice(last + 1));
}

/** `server-session-end.ts#filedUnder`: the conversation a nameless call was filed under, by its id. */
const FILED_UNDER = / \([0-9a-zA-Z_.:-]+\), which may be another chat's/;

/** An outcome's own detail (`handoff`, `retired`, `drewOn`, `rated`), with no other conversation's id in it. */
function detailFor(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(detailFor);
  return isObject(v) && typeof v["detail"] === "string" ? { ...v, detail: v["detail"].replace(FILED_UNDER, ", which may be another conversation's") } : v;
}

// ── the wake ───────────────────────────────────────────────────────────────

/** The page's frame, less its size and the console's name for it. The whole page needs no words but its end line. */
const PAGE_TOP: Readonly<Record<PageRung, string | null>> = {
  whole: null,
  short: "(The short version of my page. The self_page tool reads it whole.)",
  outline: "(My page in outline: each section's heading and first sentence. The self_page tool reads it whole.)",
  headings: "(My page's section headings. The self_page tool reads it whole.)",
  line: "(My page is too long to show here. The self_page tool reads it.)",
};

/** The wake's own lines, whole, in words with no folder in them. */
const WAKE_LINES: Readonly<Record<string, string>> = {
  [BOOTSTRAP]: "There is no summary of earlier conversations yet. Recall finds what has been saved.",
  "Where this folder stands:": "Where things stand:",
  "Since yesterday, here:": "Since yesterday:",
  "Nothing here since yesterday.": "Nothing new since yesterday.",
  "Yesterday here:": "Yesterday:",
};

/** "(+2 more; recall "handoffs")", "Since: 3 items; recall "handoffs"": the count stays, by a door that isn't handoffs'. */
const HANDOFFS_DOOR = /^(\(\+\d+ more|Since: \d+ items?); recall "handoffs"(\)?)$/;
const SINCE_DOOR = 'recall with question "yesterday", mode facts';

/** `wake`'s text: the server's frame in plain words. Everything between the page's top and end lines is as it was. */
export function wakeForChatGpt(text: string): string {
  const out: string[] = [];
  let page: "before" | "in" | "after" = "before";
  let end: string | null = null;
  let dropped = false;
  for (const line of text.split("\n")) {
    if (page === "in") {
      if (line === end) page = "after";
      out.push(line);
      continue;
    }
    const rung: PageRung | null = page === "before" ? (readPageTopLine(line)?.rung ?? null) : null;
    if (rung !== null) {
      end = pageEndLine(rung);
      page = end === null ? "after" : "in";
      const top = PAGE_TOP[rung];
      if (top !== null) out.push(top);
      continue;
    }
    if (/^<!-- counterparts:\S.* -->$/.test(line)) {
      dropped = true;
      continue;
    }
    // Two blank lines where a tag stood between them are one.
    if (line === "" && dropped && out[out.length - 1] === "") continue;
    dropped = false;
    if (/^Counterparts memory, day \d+ · /.test(line)) {
      // `briefing-delivery.ts#WAKE_WHOLE_SENTENCE`, and its longer form before 2026-10-16.
      out.push(line.replace(/ If (?:this was|a note says this was too large and) saved to a file, .*$/, "").replace(PUBLISHED_WORDS, ""));
      continue;
    }
    const door = HANDOFFS_DOOR.exec(line);
    out.push(door === null ? (Object.hasOwn(WAKE_LINES, line) ? (WAKE_LINES[line] as string) : line) : `${door[1] as string}; ${SINCE_DOOR}${door[2] as string}`);
  }
  return out.join("\n").trimEnd();
}

// ── recall ─────────────────────────────────────────────────────────────────

const ID = "(?:mem|epi|sch|drm|rfl)_[0-9a-f]+";
const WAYS = "(?:words|meaning|subject|session|time)";
/**
 * `N. <title> · <id> (chapter 1 of 2) · words, meaning · faded: …`: how it matched goes; `faded` stays. A line with no
 * way on it (a plan listed for having no date) is a match's first line all the same: who wrote it is under it.
 */
const MATCH_LINE = new RegExp(`^((?:\\d+\\.|-) .* · ${ID}(?: \\(chapter \\d+ of \\d+\\))?)(?: · ${WAYS}(?:, ${WAYS})*)?( · faded: weak, below reach)?$`);
/** A session named in words (`handoff/index.ts#sessionWords`): its first eight characters. */
const SESSION = "session [0-9a-zA-Z_.:-]{1,8}(?: on [^·,()]+)?";
/**
 * The two lines under a match that say who wrote it and when, as `facts.ts#itemLines` prints them. Whatever follows the
 * session on the line stays as it is (`CURRENT`, `earlier — …`, `folded into …`, a label added later): the line is the
 * server's own, and a session named on it is another conversation's whatever the words after it are.
 */
const LEARNED_LINE = new RegExp(`^( {3}learned .*?) · ((?:a dream launched from )?)${SESSION}((?:(?: \\(| · ).*)?)$`);
const JOURNAL_LINE = new RegExp(`^( {3}my journal · written .*?) · ${SESSION}$`);
/** On the end of a learned line (`facts.ts`): the same words came from another conversation too. */
const HEARD = new RegExp(`( · also heard via )(?:session \\S+|another session)(, same words · ${ID})`, "g");
/** "what was said last time": the time line names that session. */
const TIME_LINE = /^(time: .*) \(session \S{1,8}, its rows first\)/;
/** The meaning arc's stretch with no chapter is headed by its session's whole id. */
const ARC_LINE = /^(\d{4}-\d{2}-\d{2}|undated) {2}session \S+ · (no chapter written|not under a chapter)/;

/** How strongly each was felt is a number of ours; which feeling, and whose, is not. */
const FEELINGS_LINE = /^ {2}feelings — (?:mine|the owner's): .*$/;

/** A recall answer's lines, less how it searched and whose session it was. A memory's own words are never a line these match. */
export function answerForChatGpt(answer: string): string {
  let head = false; // under a match, before its line of who and when: what follows that is the memory's own
  const out: string[] = [];
  for (const l of answer.split("\n")) {
    if (/^by words only — (?:recall by meaning is off|the question could not be embedded)$/.test(l)) continue;
    if (MATCH_LINE.test(l)) {
      head = true;
      out.push(l.replace(MATCH_LINE, "$1$2"));
      continue;
    }
    const own = head && /^ {3}(?:learned|my journal · written) /.test(l);
    const who = own ? l.replace(LEARNED_LINE, `$1 · $2${OTHER}$3`).replace(JOURNAL_LINE, `$1 · ${OTHER}`).replace(HEARD, `$1${OTHER}$2`) : l;
    if (own) head = false;
    out.push(
      who
        .replace(TIME_LINE, "$1 (that conversation first)")
        .replace(ARC_LINE, "$1  a conversation · $2")
        .replace(FEELINGS_LINE, (x) => x.replace(/ \.\d+(?=,| \||$)/g, ""))
        .replace(/^(note: .*?) \(meaning search off: [a-z-]+\)/, "$1"),
    );
  }
  return out.join("\n");
}

const FROM_SESSION = new RegExp(`^((?:a dream launched from )?)${SESSION}(?=,|$| \\()`);

/** A memory opened by id: its words, dates, labels and parts, less its sizes; whose session it came from, in words. */
function memoryFor(m: unknown): unknown {
  if (!isObject(m)) return m;
  const { bodyChars, ...rest } = m;
  return {
    ...rest,
    // A body cut into parts keeps its whole length: `budget` explains it.
    ...(rest["truncated"] === true && bodyChars !== undefined ? { bodyChars } : {}),
    ...(typeof rest["from"] === "string" ? { from: rest["from"].replace(FROM_SESSION, `$1${OTHER}`) } : {}),
  };
}

const withoutKeys = (v: unknown, ...keys: string[]): unknown => (isObject(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k))) : v);

/** A handoff's outcome or listing: which conversation left it, and its size, are machinery; its id and words are not. */
function handoffFor(h: unknown): unknown {
  const kept = withoutKeys(h, "session", "model", "bytes");
  return isObject(kept) && Array.isArray(kept["others"]) ? { ...kept, others: kept["others"].map(handoffFor) } : kept;
}

// ── status ─────────────────────────────────────────────────────────────────

/** The census in a few plain counts; what isn't the census (a session note, a refusal) stays beside them. */
function statusFor(p: Payload): Payload {
  if (typeof p["live"] !== "number") return p;
  const open = isObject(p["openItems"]) ? p["openItems"]["open"] : undefined;
  const removed = isObject(p["removed"]) ? p["removed"]["count"] : undefined;
  const { live, archived, superseded, journal, byKind: _k, byBand: _b, symmetry: _s, removed: _r, counts: _c, clock: _d, openItems: _o, stance: _t, ...beside } = p;
  // Two counts in the census (a replaced memory is archived or only marked), one plain one here.
  const gone = Number(archived ?? 0) + Number(superseded ?? 0);
  return { memories: live, fadedOrReplaced: gone, journalEntries: journal, openItems: open, removed, ...beside };
}

// ── every tool ─────────────────────────────────────────────────────────────

function payloadFor(tool: string, given: Payload, refused: boolean, named: boolean): Payload {
  if (tool === "wake" && typeof given["wake"] === "string") return { ...given, wake: wakeForChatGpt(given["wake"]) };
  const p = tool === "status" ? statusFor(given) : given;
  const out: Payload = {};
  // The night's own work goes as it is, but for whose conversation a nameless call went with. A refusal is not work.
  const night = !refused && (tool === "dream" || tool === "reflect");
  for (const [k, v] of Object.entries(p)) {
    if (night ? k === "boundTo" || k === "boundBy" || (k === "session" && !named) : TOP_DROPPED.has(k)) continue;
    if (night && k !== "bindNote") out[k] = v;
    else if (k === "bindNote") out[k] = UNNAMED_CALL_NOTE;
    else if (NOTE_FIELDS.has(k) && typeof v === "string") out[k] = noteWords(v);
    else if (k === "answer" && tool === "recall" && typeof v === "string") out[k] = answerForChatGpt(v);
    else if (k === "memories" && tool === "recall" && Array.isArray(v)) out[k] = v.map(memoryFor);
    else if (k === "handoffs" && Array.isArray(v)) out[k] = v.map(handoffFor);
    else if (k === "handoff") out[k] = detailFor(handoffFor(v));
    else if (k === "retired" && Array.isArray(v)) out[k] = v.map((h) => detailFor(handoffFor(h)));
    else if (k === "drewOn" || k === "rated") out[k] = detailFor(v);
    else if (k === "settled") out[k] = withoutKeys(v, "faded");
    else out[k] = v;
  }
  return out;
}

/**
 * The result as ChatGPT gets it, in both copies: `structuredContent`, and each text item that is that payload (its
 * JSON, or the wake's words). A text item that is neither (a meeting's script, a held removal's line) stays as it is.
 * `named`: did the call name its session.
 */
export function forChatGpt(tool: string, result: ToolResult, named = true): ToolResult {
  const refused = result.isError === true;
  const wake = tool === "wake" && typeof result.structuredContent["wake"] === "string";
  const content = result.content.map((c) => {
    if (c.type !== "text") return c;
    if (wake) return { ...c, text: wakeForChatGpt(c.text) };
    if (!c.text.startsWith("{")) return c;
    try {
      const p = JSON.parse(c.text) as unknown;
      return isObject(p) ? { ...c, text: JSON.stringify(payloadFor(tool, p, refused, named), null, 2) } : c;
    } catch {
      return c;
    }
  });
  return { ...result, content, structuredContent: payloadFor(tool, result.structuredContent, refused, named) };
}
