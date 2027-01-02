/**
 * WHICH ROWS SAY A MEMORY'S WORDS: reading only, so it isn't in `owner-op-seam.ts`, which exports what destroys and nothing
 * else (`test/store.test.ts`). The erase there asks the same question of the same words (`sync/says-it.ts#likeThese`).
 */
import { DELETE_KEY, onAccount, partOf } from "../sync/delete-keys.js";
import { everyReason } from "../sync/tables.js";
import { REDACTED_JOURNAL } from "./night-words.js";
import { saidInDetail } from "./reflection-words.js";
import { PLAIN_STEMS, lettersOf, wordsOf } from "../likeness.js";
import { contentWords } from "../self/content-words.js";
import { sentencesOf } from "../time.js";
import type { Db } from "./db.js";
import type { MemoryRow, Store } from "./index.js";

/**
 * EVERY ROW THAT ISN'T ITS OWN AND HAS THIS MEMORY'S WORDS, OR LISTS IT, by id: dreams, reflections, a reflection's own
 * memory by itself (another computer may have it without the reflection), and a memory or a pair with a reason that says
 * it. Where only what a reflection's own memory said before says it, or its title, or a reason on a row, that part is
 * named and not the row (`sync/delete-keys.ts#NamedPart`). Whoever has the words says all it takes them from, so that a computer the memory never reached needs no link of its
 * own (`sync/delete-state.ts#eraseDrafts`). Asked before the words go. What stays on this computer is nobody else's, and
 * isn't named; the account keeps nothing to itself. `says`: the erase's own measure (`sync/says-it.ts#likeThese`).
 */
export function rowsSaying(store: Store, id: string, says: (text: string) => boolean, opts: { /** What waits to go too: it will have gone by then. */ readonly soon?: boolean } = {}): string[] {
  return rowsToAsk(store, opts)(id, says);
}

/** The same for one memory after another, with the rows read once: `among`, these alone. */
export function rowsToAsk(store: Store, opts: { readonly soon?: boolean; readonly among?: ReadonlySet<string> } = {}): (id: string, says: (text: string) => boolean) => string[] {
  const asked = (x: string): boolean => opts.among === undefined || opts.among.has(x);
  const all = onAccount(store);
  const told = (x: string): boolean => all || store.syncRead((t) => t.get(`${DELETE_KEY.NIGHT_TOLD}${x}`) !== undefined || (opts.soon === true && t.queued(x))) === true;
  const theyHave = (r: MemoryRow): boolean => store.heldBack(r.id) === null && (all || opts.soon === true || store.othersHave(r));
  const dreams = store.dreams({ limit: EVERY }).filter((d) => asked(d.id)).map((d) => ({ id: d.id, lists: d.shown, text: d.journal === REDACTED_JOURNAL ? null : `${d.title ?? ""}\n${d.journal ?? ""}` }));
  // All of them: an entry goes by what its reflection lists.
  const reflections = store.reflections({ limit: EVERY }).map((r) => ({ id: r.id, lists: [r.shown, r.cites, r.share_cites].join(" "), text: `${r.entry ?? ""}\n${r.share ?? ""}\n${saidInDetail(r.detail)?.words ?? ""}` }));
  // By what it says now: it may have been rewritten since. Its title is made from its first text, and alone names nothing.
  const entries = entriesOf(store)
    .filter((m) => asked(m.id) && theyHave(store.row(m.id)!))
    .map((m) => ({ ...m, before: store.versions(m.id).map((v) => `${v.title ?? ""}\n${v.body}`) }));
  const theirs = (x: string): boolean => ((r) => r !== undefined && theyHave(r))(store.row(x));
  const pages = store.syncRead((t) => myPages(t.db)) ?? [];
  const reasons = (store.syncRead((t) => everyReason(t.db)) ?? []).filter((r) => asked(r.of) || (pages.includes(r.of) && asked(MY_PAGE)));
  return (id, says) => {
    if (store.row(id) === undefined) return [];
    const lists = (json: string): boolean => json.includes(JSON.stringify(id));
    const listed = new Set(reflections.filter((r) => lists(r.lists)).map((r) => r.id));
    const nights = [
      ...dreams.filter((d) => lists(d.lists) || (d.text !== null && says(d.text))),
      ...reflections.filter((r) => asked(r.id) && (listed.has(r.id) || says(r.text))),
    ].map((x) => x.id).filter(told);
    const texts = entries.flatMap((m) => {
      if (m.cites.includes(id) || listed.has(m.reflection) || says(m.body)) return [m.id];
      return [...(m.before.some(says) ? [partOf("before", m.id)] : []), ...(says(m.title ?? "") ? [partOf("title", m.id)] : [])];
    });
    const why = reasons.filter((r) => r.of !== id && says(r.why)).flatMap(({ of }) => {
      if (pages.includes(of)) return [partOf("why", MY_PAGE)];
      const pair = store.row(of) === undefined ? store.contradiction(of) : undefined;
      return (pair === undefined ? theirs(of) : theirs(pair.a) && theirs(pair.b)) ? [partOf("why", of)] : [];
    });
    return [...new Set([...nights, ...texts, ...why])];
  };
}
const EVERY = 1_000_000;

/** Each text of the nights as the erase will ask about it, so that a measure which keeps its answers can be asked before the write that holds everybody up. */
export function nightTexts(store: Store): string[] {
  return [
    ...store.dreams({ limit: EVERY }).map((d) => `${d.title ?? ""}\n${d.journal ?? ""}`),
    ...store.reflections({ limit: EVERY }).map((r) => `${r.entry ?? ""}\n${r.share ?? ""}\n${saidInDetail(r.detail)?.words ?? ""}`),
    ...entriesOf(store).flatMap((m) => [m.body, m.title ?? "", ...store.versions(m.id).map((v) => `${v.title ?? ""}\n${v.body}`)]),
  ];
}

/**
 * WHICH OTHER MEMORIES these rows say: asked right before an erase empties
 * them (`sync/deletes.ts#noteSaidAlso`), for after it nobody here can tell. Each of these is asked about by the erase's own
 * measure next (`rowsToAsk`), which is slow for a whole memory: so these are only the ones it COULD find, and never one
 * too few. The rows' words are taken apart once and each memory held against them.
 */
export function alsoSaidIn(store: Store, named: ReadonlySet<string>, but: ReadonlySet<string>): string[] {
  // My page goes by a name of its own among them (`MY_PAGE`).
  const rows = new Set([...named, ...(named.has(MY_PAGE) ? (store.syncRead((t) => myPages(t.db)) ?? []) : [])]);
  const may = mayBeSaidIn([
    ...store.dreams({ limit: EVERY }).filter((d) => rows.has(d.id)).map((d) => `${d.title ?? ""}\n${d.journal ?? ""}`),
    ...store.reflections({ limit: EVERY }).filter((r) => rows.has(r.id)).map((r) => `${r.entry ?? ""}\n${r.share ?? ""}\n${saidInDetail(r.detail)?.words ?? ""}`),
    ...[...rows].flatMap((x) => [...(store.row(x) === undefined ? [] : [store.row(x)!]), ...store.versions(x)]).map((v) => `${v.title ?? ""}\n${v.body}`),
    ...(store.syncRead((t) => everyReason(t.db)) ?? []).filter((r) => rows.has(r.of)).map((r) => r.why),
  ]);
  // What it says now, what it said before, and what was felt about it: all that the measure goes by.
  const said = store.syncRead((t) =>
    t.db.all<{ id: string; words: string }>(
      `SELECT id, body AS words FROM memories WHERE body <> '' UNION SELECT id, title FROM memories WHERE body <> '' AND title <> ''
       UNION SELECT memory_id, body FROM versions WHERE body <> '' UNION SELECT memory_id, title FROM versions WHERE title <> ''
       UNION SELECT memory_id, carried_by FROM feelings WHERE carried_by <> ''`,
    ),
  );
  return [...new Set((said ?? []).filter((m) => !but.has(m.id) && !rows.has(m.id) && may(m.words)).map((m) => m.id))]
    .filter((id) => store.row(id) !== undefined && !store.isErased(id));
}

/** Could one of these texts say this one, or nearly (`likeness.ts`)? Yes too often, and never no where that says yes. */
export function mayBeSaidIn(texts: readonly string[]): (words: string) => boolean {
  const all = texts.map((t) => ` ${wordsOf(t).join(" ")} `);
  const runs = new Set(texts.flatMap((t) => ((w) => w.slice(RUN - 1).map((_, i) => w.slice(i, i + RUN).join(" ")))(wordsOf(t))));
  const first = new Set(texts.flatMap(wordsOf));
  // Each sentence by its words of meaning, and by each word the sentences that have it: one sentence has to be near.
  const having = new Map<string, number[]>();
  texts.flatMap((t) => sentencesOf(t)).forEach((s, i) => contentWords(s).forEach((x) => void having.set(x, [...(having.get(x) ?? []), i])));
  // Writing without spaces goes by its letters there, four of them at least.
  const pieces = (t: string): string[] => ((l) => l.slice(LETTERS - 1).map((_, i) => l.slice(i, i + LETTERS).join("")).filter((p) => UNSPACED.test(p)))(lettersOf(t));
  const letters = new Set(texts.flatMap(pieces));
  return (words) => {
    const w = wordsOf(words);
    if (w.length > 0 && w.length < RUN && all.some((t) => t.includes(` ${w.join(" ")} `))) return true;
    for (let i = 0; i + RUN <= w.length; i += 1) if (first.has(w[i]!) && runs.has(w.slice(i, i + RUN).join(" "))) return true;
    if (pieces(words).some((p) => letters.has(p))) return true;
    return sentencesOf(words).some((s) => {
      const of = contentWords(s);
      const known = [...of].filter((x) => having.has(x));
      if (known.length < SHARED || known.length * 2 < of.size) return false;
      const shared = new Map<number, { all: number; telling: number }>();
      for (const x of known) for (const i of having.get(x)!) {
        const n = shared.get(i) ?? { all: 0, telling: 0 };
        shared.set(i, { all: n.all + 1, telling: n.telling + (PLAIN_STEMS.has(x) ? 0 : 1) });
      }
      return [...shared.values()].some((n) => n.all >= SHARED && n.all * 2 >= of.size && n.telling >= TELLING);
    });
  };
}
/** As `likeness.ts` has them: words in a row, letters in a row, words of meaning shared, and those of them that aren't everybody's. */
const RUN = 6;
const LETTERS = 4;
const SHARED = 4;
const TELLING = 2;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** My page among those rows: every store has its own, under an id nobody else knows. */
export const MY_PAGE = "pag_mine";
/** Its row here, and any it had before. */
export const myPages = (db: Db): readonly string[] => db.all<{ id: string }>("SELECT id FROM memories WHERE type = 'schema' AND kind = 'self' AND instr(meta, '\"role\":\"page\"') > 0").map((r) => r.id);

/** A reflection's own memory, as its row has it: known by itself, whether or not the reflection is here. */
export interface EntryMemory {
  readonly id: string;
  readonly title: string | null;
  readonly body: string;
  readonly reflection: string;
  readonly cites: readonly unknown[];
}
export function entryMemories(db: Db): EntryMemory[] {
  return db
    .all<{ id: string; title: string | null; body: string; meta: string }>("SELECT id, title, body, meta FROM memories WHERE body <> '' AND instr(meta, '\"reflection\"') > 0")
    .flatMap(({ id, title, body, meta }) => {
      try {
        const bag = JSON.parse(meta) as Record<string, unknown>;
        return typeof bag["reflection"] === "string" ? [{ id, title, body, reflection: bag["reflection"], cites: Array.isArray(bag["cites"]) ? bag["cites"] : [] }] : [];
      } catch {
        return [];
      }
    });
}
const entriesOf = (store: Store): EntryMemory[] => store.syncRead((t) => entryMemories(t.db)) ?? [];
