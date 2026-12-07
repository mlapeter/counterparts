/**
 * WHAT NEVER ENTERS THE TRANSCRIPT INDEX (P8 lane S, Appendix B): this
 * memory's own words read back off a host's log. The raw-vs-memory harness's
 * corpus builder (`build_corpus.py`) proved these rules on a month of real
 * logs: a turn carrying any of our markers is dropped whole, `<system-reminder>`
 * blocks are cut out, and footnote lines naming a memory id go. Host-specific
 * shapes (Claude Code's entry types, its machine-written user turns) are the
 * source's to strip, beside its host; this file knows only our own words.
 * Pure.
 */

/**
 * Text carrying one of these is this memory's injected context: the whole turn
 * goes. Since the lane S review, a hook's NAME in a sentence ("why did the
 * SessionStart hook fail?") is the person's words and stays; only text that
 * OPENS as a hook's output (`HOOK_OUTPUT`) is dropped whole.
 */
export const OUR_MARKERS: readonly string[] = ["<!-- counterparts:", "counterparts:wake", "counterparts:recall", "Quietly available (ignorable"];

/** A turn the host wrote out of a hook's output opens with one of these. */
const HOOK_OUTPUT = /^(?:SessionStart|UserPromptSubmit|Stop|PreCompact|SessionEnd)(?::\w+)? hook (?:feedback|additional context|said|error|output)\b/i;

const SYSTEM_REMINDER = /<system-reminder(?:\s[^<>]*)?>[\s\S]*?<\/system-reminder(?:\s[^<>]*)?>/gi;
/** One of our own blocks, opening to end: `<!-- counterparts:wake … -->` … `<!-- counterparts:wake/end … -->`. */
const OUR_BLOCK = /<!--\s*counterparts:([a-z-]+)[^>]*-->[\s\S]*?<!--\s*counterparts:\1\/end[^>]*-->/gi;
/** A recall footnote line: `- … [mem_0123456789ab]`. */
const FOOTNOTE = /^- .*\[mem_[0-9a-f]{12}\]\s*$/gm;

/** True when the text carries one of our markers, or opens as a hook's output. Pure. */
export function carriesOurMarker(text: string): boolean {
  return OUR_MARKERS.some((m) => text.includes(m)) || HOOK_OUTPUT.test(text.trimStart());
}

/**
 * One turn's text as the index may hold it: `<system-reminder>` blocks, our
 * own whole blocks and footnote lines cut out, trimmed; null when nothing is
 * left or what is left still carries our marker (dropped whole). Pure.
 */
export function logText(text: string): string | null {
  const cut = text.replace(SYSTEM_REMINDER, "").replace(OUR_BLOCK, "").replace(FOOTNOTE, "").trim();
  if (cut.length === 0 || carriesOurMarker(cut)) return null;
  return cut;
}
