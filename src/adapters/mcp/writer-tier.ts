/**
 * THE WRITER TIER'S WORDS (P2, 2026-12-17; board #187, Mike's go #182).
 *
 * A smaller model (Haiku, a mini) writing this memory understands the
 * conversation and loses on FORM: it titles the request instead of the fact,
 * drops the person's own side-claims ("I've never …") when the turn asked
 * for something else, folds several facts into one memory, leaves "two days
 * ago" unresolved, stamps the day it was told as the day it happened, writes
 * no "this replaced that", and puts a whole story in a chapter's title (the
 * OM-27 loss read, patterns 2-7). An apprentice note-taker writes "asked
 * about the schedule"; an experienced one writes "the class moved to
 * Tuesdays (earlier Mondays)". A checklist moves the apprentice toward the
 * second.
 *
 * DECLARED, NOT DETECTED. The install says which tier writes here
 * (`config.ts#readWriterTier`, `"writer": {"tier": "small"}`); nothing reads
 * a model's name. The model is unknown when `tools/list` is served, and on
 * hosted it is never known. A Claude Code model id read at server start is a
 * later refinement (NOTES).
 *
 * ONE SOURCE PLUS AN APPENDED BLOCK, never two copies: the `small` words are
 * today's words with the lines below added after them, by a pure transform
 * of the spec at `tools/list` time (`withWriterTier`). `standard` is the
 * identity, so every host's list stays byte for byte what it was.
 *
 * WHERE IT REACHES: Claude Code's and Codex's lists only (`writerTierServes`).
 * Desktop's chat and claude.ai keep their words: claude.ai's list is at its
 * byte ceiling, and the hosted server serves one list to every client, so it
 * has no tier to key (NOTES names the gap: hosted is where weak writers may
 * already be). The hints a write's result carries get one line too
 * (`smallHint`), on the same hosts; the core's hint constants are untouched.
 *
 * General rules, not a benchmark's: the examples stay out of the benchmark
 * domains and out of the harness scripts that measure them.
 */
import { CODEX_HOST, DEFAULT_HOST } from "../hosts.js";
import type { WriterTier } from "../config.js";
import type { ToolSpec } from "./tools.js";

/**
 * THE CHECKLIST, appended to `remember`'s and `session_end`'s descriptions
 * (served whole inside the 2,048-character cut: `test/description-cut.test.ts`).
 */
export const SMALL_WRITER_CHECKLIST = [
  "Writer's checklist:",
  '- What they say about themselves (a number, a date, a "never" or "not") is its own memory, even inside a request: "help me plan the route, I don\'t drive" also keeps "Doesn\'t drive".',
  '- One fact per memory. Its title is one line naming the fact ("Rides the bus to work"), not the ask ("Asked about bus times").',
  '- A value that changed: the new one with the old, "now 3 times a week (earlier 2)", and `updates` with the old memory\'s id.',
  '- Beside "yesterday" or "two days ago", the day it means, from the day it was said: "yesterday (2025-11-04)"; no such word, no date. occurredOn is when it happened, not when you were told.',
  '- A preference reads "prefers …".',
  "- A routine thanks or goodbye is not its own memory: how it felt is a line in the chapter. A moment that moved either of you still is.",
].join("\n");

/** Appended to `how` (`HOW_PROPERTY`) on both write tools. */
export const SMALL_HOW_NOTE =
  ' A new number, date, place or choice for the same thing is changed: say the old value in the text, "(earlier X)".';

/** Appended to the chapter's `title`. */
export const SMALL_CHAPTER_TITLE_NOTE = " One short line, never the story: the story goes in text.";

/** Appended to the chapter's `text`. */
export const SMALL_CHAPTER_TEXT_NOTE =
  ' Beside "yesterday" or "two days ago", the day it means, from the day it was said; no such word, no date. How it felt is a line here, not a memory per thanks or goodbye.';

/** Appended to a settle hint a write's result carries (neighbours, slot, held). */
export const SMALL_HINT_NOTE =
  " Check before you skip: if the new memory gives a different number, date, place or choice for the same thing as one here, it is the newer state: settle it, how: changed; two different things, do nothing.";

/** The hosts whose lists and hints carry the `small` words: Claude Code and Codex, by name. Any other host — Desktop's chat, claude.ai, hosted, one this build does not know — keeps today's. */
export function writerTierServes(host: string): boolean {
  return host === DEFAULT_HOST || host === CODEX_HOST;
}

/** True when this server, on this host, speaks the small tier's words. */
export function smallWords(tier: WriterTier, host: string): boolean {
  return tier === "small" && writerTierServes(host);
}

type Props = Record<string, Record<string, unknown>>;

/** A property with `note` appended to its description; a new object, the shared one untouched. */
function noted(prop: Record<string, unknown> | undefined, note: string): Record<string, unknown> | undefined {
  if (prop === undefined || typeof prop["description"] !== "string") return prop;
  return { ...prop, description: `${prop["description"]}${note}` };
}

function withProps(schema: Record<string, unknown>, change: (props: Props) => Props): Record<string, unknown> {
  const props = schema["properties"] as Props | undefined;
  return props === undefined ? schema : { ...schema, properties: change(props) };
}

/**
 * THE SPEC A `small` TIER SERVES: today's spec with the block appended — the
 * checklist after `remember`'s and `session_end`'s descriptions, the `how`
 * note on both, the two chapter notes. Every other tool comes back as it was
 * (the same object). Pure: the shared registry is never mutated.
 */
export function smallWriterSpec(spec: ToolSpec): ToolSpec {
  switch (spec.name) {
    case "remember":
      return {
        ...spec,
        writerNote: SMALL_WRITER_CHECKLIST,
        inputSchema: withProps(spec.inputSchema, (p) => ({ ...p, how: noted(p["how"], SMALL_HOW_NOTE)! })),
      };
    case "session_end":
      return {
        ...spec,
        writerNote: SMALL_WRITER_CHECKLIST,
        inputSchema: withProps(spec.inputSchema, (p) => {
          const memories = p["memories"];
          const items = memories?.["items"] as Record<string, unknown> | undefined;
          if (memories === undefined || items === undefined) return p;
          const entry = withProps(items, (q) => ({ ...q, how: noted(q["how"], SMALL_HOW_NOTE)! }));
          return { ...p, memories: { ...memories, items: entry } };
        }),
      };
    case "chapter":
      return {
        ...spec,
        inputSchema: withProps(spec.inputSchema, (p) => ({
          ...p,
          title: noted(p["title"], SMALL_CHAPTER_TITLE_NOTE)!,
          text: noted(p["text"], SMALL_CHAPTER_TEXT_NOTE)!,
        })),
      };
    default:
      return spec;
  }
}

/**
 * The list's shape for a tier on a host: the identity for `standard`, and on
 * any host but Claude Code and Codex; `smallWriterSpec` otherwise. Composed
 * after any other shape (`transcripts.ts#withTranscripts`).
 */
export function withWriterTier(tier: WriterTier, host: string): (spec: ToolSpec) => ToolSpec {
  return smallWords(tier, host) ? smallWriterSpec : (spec) => spec;
}

/** A settle hint as this server says it: with the small note on a small tier's host; as it was otherwise. */
export function smallHint(hint: string, tier: WriterTier, host: string): string {
  return smallWords(tier, host) ? `${hint}${SMALL_HINT_NOTE}` : hint;
}
