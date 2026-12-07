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

/** Any text carrying one of these is this memory's injected context: the whole turn goes. */
export const OUR_MARKERS: readonly string[] = [
  "<!-- counterparts:",
  "counterparts:wake",
  "counterparts:recall",
  "Quietly available (ignorable",
  "SessionStart hook",
  "UserPromptSubmit hook",
  "Stop hook feedback",
];

const SYSTEM_REMINDER = /<system-reminder(?:\s[^<>]*)?>[\s\S]*?<\/system-reminder(?:\s[^<>]*)?>/gi;
/** A recall footnote line: `- … [mem_0123456789ab]`. */
const FOOTNOTE = /^- .*\[mem_[0-9a-f]{12}\]\s*$/gm;

/** True when the text carries one of our markers. Pure. */
export function carriesOurMarker(text: string): boolean {
  return OUR_MARKERS.some((m) => text.includes(m));
}

/**
 * One turn's text as the index may hold it: `<system-reminder>` blocks and
 * footnote lines cut out, trimmed; null when nothing is left or the turn
 * carries our marker (dropped whole). Pure.
 */
export function logText(text: string): string | null {
  const cut = text.replace(SYSTEM_REMINDER, "").replace(FOOTNOTE, "").trim();
  if (cut.length === 0 || carriesOurMarker(cut)) return null;
  return cut;
}
