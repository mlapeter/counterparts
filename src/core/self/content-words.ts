/**
 * A sentence's words of meaning, for telling "the same point" in two texts.
 * In a file of its own, which reaches nothing of the store: the erase asks it too
 * (`likeness.ts`), and the store holds the erase.
 */
import { stemTerm } from "../store/stem.js";

/** A word shorter than this says nothing (`tunables.ts#SET_DOWN_LIMITS`). */
export const WORD_MIN = 3;

/**
 * Function words: not a stop list for search (the store has none on purpose),
 * only what tells "the same point" from "the same grammar" in this one diff.
 */
const FUNCTION_WORDS = new Set(
  (
    "the and but for nor yet not with from into onto than then that this these those there here what when where which who whom whose why how " +
    "are was were been being have has had having does did doing done will would can could should shall may might must " +
    "its it's i'm i've i'd i'll you your yours our ours his her hers him she they them their theirs mine myself " +
    "also just very more most much many some any all each every other such only own same too about over under again once " +
    "because while until though although whether both either neither"
  ).split(" "),
);

/** A sentence's content words, folded and stemmed, function words aside. Pure. */
export function contentWords(text: string): Set<string> {
  return new Set(contentRun(text));
}

/** The same, in order, repeats kept. Pure. */
export function contentRun(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().replace(/[’‘]/g, "'").matchAll(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu)) {
    const w = m[0].replace(/'s$/, "").replace(/^-+|-+$/g, "");
    if (w.length < WORD_MIN || FUNCTION_WORDS.has(w)) continue;
    out.push(stemTerm(w));
  }
  return out;
}
