/**
 * A SOURCE A NIGHT DIDN'T NAME (2027-01-01). A merge, a gist, a fold or a belief
 * says what it was made from, and that decides whether it stays here
 * (`made-from.ts`). Made in a night that also had a memory that stays before it,
 * it can have taken words from that one and named only open ones. So its words
 * are compared with such memories, and one it has words of counts as a source:
 *
 *   six words in a row that are in that memory (as an erase looks for a quote), or
 *   two words of it
 *
 * that no source it names says, and no other open memory the night had. Most of
 * what two memories share is what the whole folder or project says, and without
 * that last part half the honest gists of one long project were held back.
 *
 * MEASURED on invented nights, on which the numbers were also chosen: 55 gists
 * that took nothing, none held back; of 35 that quoted or lightly reworded a
 * kept memory, all. In nights of 150 other open memories, 9 in 10 or more. Over
 * long notes of one project, a quarter of them kept, the opening sentence of a
 * note standing for its gist: 2 to 10 in 100 held back for nothing.
 *
 * NOT FOUND: the same thing in other words (none of 12), one telling word, a
 * memory the night wasn't shown but opened itself.
 */
import { parseMeta } from "../store/prose.js";
import { stemTerm } from "../store/stem.js";
import { FROM_COMPUTER_META } from "./defaults.js";
import { nightHadAt } from "./page-cut.js";
import type { MemoryRow } from "../store/operational.js";
import type { Store } from "../store/index.js";
import type { Ref } from "./types.js";

const RUN = 6;
const WORDS = 2;
/** Said everywhere, so a word two memories share by chance. A small night has too few others to show that. */
const COMMON: ReadonlySet<string> = new Set(
  (
    "the and for with that this from have has had was were are been being its his him her hers their theirs they them she you your yours our ours who what when where which while " +
    "about into onto over under after before between during again also just very more most some any all each every both either neither other another than then there here these those not but can could " +
    "would should will shall did does doing done one two three new old now still only same such per via upon out off too how why may might must never ever always nothing something everything anything " +
    "since because until although though through without within make makes made say says said tell tells told ask asks asked want wants wanted keep keeps kept get gets got give gives gave take takes took " +
    "way thing things time times day days week weeks month months year years know knows knew think thinks thought feel feels felt much many few little long good well back even once dreamed memory memories " +
    "der die das und ein eine einen dem den des mit auch aber nach bei von vom zum zur ist sind hat haben hatte war wird noch nicht sich sie ihr ihre ihrer wir uns als auf aus für dass weil wenn oder " +
    "les des une est pas pour dans avec que qui sur son ses los las una por para con del como"
  ).split(" "),
);
/** Without spaces between words, a run of letters stands for two words (`quoted.ts` reads a quote so). */
const UNSPACED = [
  { script: /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u, run: 4 },
  { script: /^[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{M}]+$/u, run: 8 },
] as const;

const tokens = (text: string): string[] =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\b[a-z]{3}_[0-9a-f]{8,}\b/g, " ")
    .replace(/['’]s\b/g, "")
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

interface Words {
  /** Each word that can tell, once: with a weight of one, or of `WORDS` where it stands for a run of letters. */
  readonly telling: ReadonlyMap<string, number>;
  readonly runs: readonly (readonly string[])[];
}

function read(text: string): Words {
  const all = tokens(text);
  const telling = new Map<string, number>();
  for (const w of all) {
    const un = UNSPACED.find((u) => u.script.test(w));
    if (un !== undefined) {
      const letters = [...w];
      for (let i = 0; i + un.run <= letters.length; i += 1) telling.set(letters.slice(i, i + un.run).join(""), WORDS);
    } else if (/\p{N}/u.test(w) ? w.length >= 2 : w.length >= 3 && !COMMON.has(w)) telling.set(stemTerm(w), 1);
  }
  const runs: string[][] = [];
  for (let i = 0; i + RUN <= all.length; i += 1) runs.push(all.slice(i, i + RUN));
  return { telling, runs };
}

/** A memory's words don't change while their print is the same. */
const READ = new WeakMap<Store, Map<string, Words>>();
function wordsOf(store: Store, key: string, text: () => string): Words {
  let known = READ.get(store);
  if (known === undefined || known.size > 5_000) READ.set(store, (known = new Map()));
  let w = known.get(key);
  if (w === undefined) known.set(key, (w = read(text())));
  return w;
}
const now = (store: Store, row: MemoryRow): Words => wordsOf(store, `${row.id} ${row.content_hash ?? ""} ${row.title ?? ""}`, () => `${row.title ?? ""}\n${row.body}`);
/** With its earlier wordings, its tags and what its feelings were carried by: a night may have read any of them. */
const ever = (store: Store, row: MemoryRow): Words =>
  read([row.title, row.body, ...store.versions(row.id).flatMap((v) => [v.title, v.body]), ...store.feelingsFor(row.id).map((f) => f.carried_by), ...store.tagsOf(row.id)].filter((x) => typeof x === "string" && x !== "").join("\n\n"));

const byNight = (row: MemoryRow, bag: Readonly<Record<string, unknown>>): boolean => typeof bag["dream"] === "string" || row.birth_route === "dream" || row.birth_route === "reflection";

/**
 * The memories this one has words of and doesn't name, of those the night that
 * made it had before it. `named`: what it says it was made from. `says`: the
 * same of any row. Asked of memories that stay, can't be told, or that a night made
 * too: whether such a one stays is for who asks (`madeFromAll`).
 */
export function unnamedSources(store: Store, row: MemoryRow, named: readonly Ref[], says: (row: MemoryRow) => readonly Ref[]): Ref[] {
  // One that came from another computer was made in a night there, and is everywhere already.
  const bag = parseMeta(row.meta, row.id);
  if (!byNight(row, bag) || bag[FROM_COMPUTER_META] !== undefined || named.length === 0) return [];
  const had = nightHadAt(store, row.created_at ?? 0);
  if (had.size === 0) return [];
  const open = new Set<string>();
  const asked: MemoryRow[] = [];
  const names = new Set(named);
  const stays = (r: MemoryRow | undefined): boolean => r !== undefined && ((store.syncRead((t) => t.whyHere(r.id)) ?? null) !== null || store.folderFenced(r.origin_scope ?? "") !== false);
  for (const id of new Set([...had, ...named])) {
    if (id === row.id) continue;
    const r = store.row(id);
    if (r === undefined) continue;
    if (names.has(id) || !(stays(r) || byNight(r, parseMeta(r.meta, r.id)) || says(r).some((x) => stays(store.row(x))))) for (const w of now(store, r).telling.keys()) open.add(w);
    else if ((r.created_at ?? 0) <= (row.created_at ?? 0)) asked.push(r);
  }
  const mine = now(store, row);
  const told = [...mine.telling].filter(([w]) => !open.has(w));
  if (told.length === 0) return [];
  const only = new Set(told.map(([w]) => w));
  const runs = mine.runs.filter((run) => run.some((w) => only.has(stemTerm(w)))).map((run) => run.join(" "));
  return asked
    .filter((r) => {
      const its = ever(store, r);
      if (told.reduce((n, [w, weight]) => n + (its.telling.has(w) ? weight : 0), 0) >= WORDS) return true;
      const said = runs.length === 0 ? null : new Set(its.runs.map((run) => run.join(" ")));
      return said !== null && runs.some((run) => said.has(run));
    })
    .map((r) => r.id);
}
