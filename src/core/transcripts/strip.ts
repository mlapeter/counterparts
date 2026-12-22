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

/**
 * In a typed turn, a line holding one of these is our injected text (an
 * unclosed block opener, the recall block's head) and goes; a line that only
 * names `counterparts:wake` or a hook is the person's and stays.
 */
const INJECTED_LINE: readonly string[] = ["<!-- counterparts:", "Quietly available (ignorable"];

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
 * left or what is left still carries our marker (dropped whole).
 *
 * `typed` (lane S2): the host's metadata says a person typed this turn. Our
 * hooks never write into a typed entry (their output is the host's own
 * attachment), so a marker or a hook's name in it is the person talking about
 * the mechanism: only the injected text is cut (the blocks above, and any line
 * holding an injected opener), never the whole turn. Pure.
 */
export function logText(text: string, opts: { readonly typed?: boolean } = {}): string | null {
  const cut = text.replace(SYSTEM_REMINDER, "").replace(OUR_BLOCK, "").replace(FOOTNOTE, "").trim();
  if (cut.length === 0) return null;
  if (opts.typed === true) {
    const kept = cut
      .split("\n")
      .filter((line) => !INJECTED_LINE.some((m) => line.includes(m)))
      .join("\n")
      .trim();
    return kept.length === 0 ? null : kept;
  }
  if (carriesOurMarker(cut)) return null;
  return cut;
}

/**
 * WHAT ELSE A LOG NEVER KEEPS (lane S2): a payment card number (13 to 19
 * digits, spaces or dashes between, Luhn-checked) and a US Social Security
 * number (`ddd-dd-dddd` with a valid area, group and serial, or nine digits
 * right after "SSN" / "social security"). Applied by the index after
 * `redactSecrets`, so the log's copy holds neither; memory's own gate has
 * its own, narrower families for both since 2026-12-22 (`encode/numbers.ts`): a
 * wrong cut there costs a memory a word, here only a search copy. Pure.
 */
export function redactLogExtras(text: string): string {
  return text.replace(CARD, (m) => (luhn(m.replace(/\D/g, "")) ? "[REDACTED:card-number]" : m)).replace(SSN, "[REDACTED:ssn]").replace(SSN_NAMED, (_m, head: string) => `${head}[REDACTED:ssn]`);
}

/** Thirteen to nineteen digits, each group split by at most one space or dash, not inside a longer number. */
const CARD = /(?<![\d.-])\d(?:[ -]?\d){12,18}(?![\d-]|\.\d)/g;
/** `ddd-dd-dddd` (or spaces): area not 000, 666 or 9xx; group not 00; serial not 0000. */
const SSN = /(?<![\d-])(?!000|666|9\d\d)\d{3}([- ])(?!00)\d{2}\1(?!0000)\d{4}(?![\d-])/g;
const SSN_NAMED = /((?:\bssn|\bsocial[ \t]+security(?:[ \t]+(?:number|no\.?|#))?)[ \t]*(?:is|was|:|#|=)?[ \t]*)\d{9}(?!\d)/gi;

/** The Luhn check a card number passes. Pure. */
function luhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
