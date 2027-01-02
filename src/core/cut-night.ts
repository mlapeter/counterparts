/**
 * CUT FROM A NIGHT WHAT QUOTES A DELETED MEMORY, AND KEEP THE NIGHT (2027-01-02).
 * For a dream's journal or a reflection that was never shown the memory and only
 * reads like it (`likeness.ts`); one that was shown it goes whole.
 *
 * What goes: the fewest neighbouring sentences that say it (a quotation can run
 * over two), each other that is mostly its words, too short to tell in a night
 * that doesn't quote it, and after them each that refers straight back ("That...", "I wrote
 * it down"). That is told by English words alone, so in a paragraph that isn't
 * plainly English the whole paragraph goes. Rather too much than too little. What
 * stays is asked about again by the caller, and if it still says it, the night
 * goes whole.
 *
 * Pure, and it reaches nothing of the store, which holds the erase that asks.
 */
import { contentWords } from "./self/content-words.js";
import { abbreviationAt } from "./time.js";

/** What stands at the end of a night that lost some of its sentences. Plain text, so an older version reads the night as any other. */
export const CUT_MARK = "[Some sentences of this night are gone: they repeated a memory that was deleted.]";

/** The most neighbouring sentences one quotation is looked for in: as many as the longest run of words the test goes by. */
const WINDOW = 9;
/** Where a sentence ends: Latin stops before a space, with their closing quotes, and the full-width ones anywhere. */
const END = /[.!?…]+["'”’)\]*_]*(?=\s|$)|[。！？]+[」』”’）]*/gu;
const MARKER = /^\s*(?:>\s*)?(?:[-*•]\s+|\d{1,2}[.)]\s+)?/u;
const HEADING = /^\s*#{1,6}\s/u;
const BACK = new Set("it that this these those he she they him her them his hers their theirs its".split(" "));
const BACK_FIRST = new Set("and but so because which who then yet or nor either neither both".split(" "));
/** Words that only English has, or nearly. Two of them, and a paragraph is English. */
const ENGLISH = new Set("the and with were this that it she they my you are his from not for i".split(" "));

const flat = (s: string): string => s.replace(/\s+/gu, " ").trim();
const words = (s: string): string[] => s.toLowerCase().replace(/[’‘]/gu, "'").match(/[\p{L}\p{N}']+/gu) ?? [];
const refersBack = (s: string): boolean => {
  const first = words(s).slice(0, 4).map((w) => w.replace(/'.*$/u, ""));
  return BACK_FIRST.has(first[0] ?? "") || first.some((w) => BACK.has(w));
};

interface Block {
  /** A list's or a quote's mark, kept while anything after it is. */
  readonly lead: string;
  readonly sentences: string[];
  readonly heading: boolean;
}

/** The text's blocks, every character in one of them: a paragraph, a list entry, a heading, a blank line. */
function blocksOf(text: string): Block[] {
  const raw: string[] = [];
  let open = false;
  for (const line of text.split(/(?<=\n)/u)) {
    const own = line.trim() === "" || HEADING.test(line);
    if (open && !own && MARKER.exec(line)?.[0].trim() === "") raw[raw.length - 1] += line;
    else raw.push(line);
    open = !own;
  }
  return raw.map((block) => {
    const lead = block.trim() === "" ? block : (MARKER.exec(block)?.[0] ?? "");
    const body = block.slice(lead.length);
    const sentences: string[] = [];
    let from = 0;
    for (const m of body.matchAll(END)) {
      if (abbreviationAt(body, m.index, true)) continue;
      sentences.push(body.slice(from, m.index + m[0].length));
      from = m.index + m[0].length;
    }
    if (body.slice(from).trim() !== "") sentences.push(body.slice(from));
    else if (sentences.length > 0) sentences[sentences.length - 1] += body.slice(from);
    return { lead, sentences, heading: HEADING.test(block) };
  });
}

/** A sentence at least half of whose words of meaning are the memory's, two or more of them. */
function mostlyIts(sentence: string, memory: ReadonlySet<string>): boolean {
  const own = [...contentWords(sentence)];
  const its = own.filter((w) => memory.has(w)).length;
  return its >= 2 && its * 2 >= own.length;
}

/** Does `text` name what only the lost part named? A title is often the very sentence that went, shortened. */
export function givesAway(text: string, lost: string, kept: string): boolean {
  const was = contentWords(lost);
  const is = contentWords(kept);
  return [...contentWords(text)].some((w) => was.has(w) && !is.has(w));
}

/**
 * `text` without the sentences `says` finds, and those sentences; null when none is found, or none would be left.
 * `memory`: the words of meaning of the one deleted (`contentWords`). The mark is at the end of what is left, once however often a night is cut.
 */
export function cutNight(text: string, says: (text: string) => boolean, memory: ReadonlySet<string> = new Set()): { readonly text: string; readonly lost: string } | null {
  const blocks = blocksOf(text.replace(CUT_MARK, "").trimEnd());
  const all = blocks.flatMap((b, block) => b.sentences.map((s) => ({ s, block })));
  const gone = new Set<(typeof all)[number]>();
  for (let n = 1; n <= WINDOW; n += 1) {
    for (let i = 0; i + n <= all.length; i += 1) {
      const some = all.slice(i, i + n);
      if (!some.some((x) => gone.has(x)) && says(flat(some.map((x) => x.s).join(" ")))) for (const x of some) gone.add(x);
    }
  }
  if (gone.size === 0) return null;
  for (const x of all) if (mostlyIts(x.s, memory)) gone.add(x);
  for (const [i, x] of all.entries()) {
    if (gone.has(x)) continue;
    const own = all.filter((y) => y.block === x.block);
    const english = new Set(words(own.map((y) => y.s).join(" ")).filter((w) => ENGLISH.has(w))).size >= 2;
    const before = all[i - 1];
    if (english ? before !== undefined && before.block === x.block && gone.has(before) && refersBack(x.s) : own.some((y) => gone.has(y))) gone.add(x);
  }
  const said = (list: Iterable<(typeof all)[number]>): string => [...list].map((x) => x.s).join(" ");
  const stays = (): typeof all => all.filter((x) => !gone.has(x));
  for (const x of stays()) if (blocks[x.block]?.heading === true && givesAway(x.s, said(gone), said(stays().filter((y) => y !== x)))) gone.add(x);
  if (!stays().some((x) => blocks[x.block]?.heading === false)) return null;
  const left = blocks.map((b, block) => {
    const own = all.filter((x) => x.block === block);
    const kept = own.filter((x) => !gone.has(x));
    if (kept.length === own.length) return b.lead + asStood(own);
    if (kept.length === 0) return "";
    return b.lead + asStood(kept).trim() + (/\s*$/u.exec(own.at(-1)?.s ?? "")?.[0] ?? "");
  });
  return { text: `${left.join("").replace(/\n{3,}/gu, "\n\n").trim()}\n\n${CUT_MARK}`, lost: said(all.filter((x) => gone.has(x))) };
}

/** Sentences as they stood, one after the other. */
const asStood = (list: readonly { readonly s: string }[]): string => list.map((x) => x.s).join("");
