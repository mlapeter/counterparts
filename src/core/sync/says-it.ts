/**
 * WHAT SAYS A MEMORY, told by id: by what measure a text says it, which rows do, and which wording of them. Beside
 * `delete-state.ts` and `quoted.ts`, which both ask, and so it imports neither.
 */
import { likenessTo } from "../likeness.js";
import { NOT_CARD_FACT } from "../store/card-fact.js";
import { rowsSaying } from "../store/night-quotes.js";
import { asSaid, partNamed, partOf, rowNamed } from "./delete-keys.js";
import { stampsOf } from "./handlers/land.js";
import type { Store } from "../store/index.js";
import type { Wording } from "./delete-keys.js";
import type { SyncTables } from "./tables.js";
import type { Payloads, Ref } from "./types.js";

/** A feeling's words shorter than this are a label, as a title is: "tired but happy" is anybody's. */
const WORDS_OF_ITS_OWN = 6;

/** How I begin the words of a feeling told later (`dream/reflect.ts`): mine, with a date, and the same on every feeling told that day. */
const TOLD_LATER = /^(?:on reflection|looking back, awake), \d{4}-\d\d-\d\d(?:: |$)/;

/** What these memories said, each text by itself, and what they are called: a name has to be found whole. */
function textsOf(store: Store, ids: readonly Ref[]): { readonly said: readonly string[]; readonly called: readonly string[] } {
  const [said, called] = [new Set<string>(), new Set<string>()];
  const add = (to: Set<string>, x: string | null | undefined): void => void (typeof x === "string" && x.trim() !== "" && to.add(x));
  for (const id of ids) {
    const doc = store.heldProse(id) ?? store.row(id);
    const row = store.row(id);
    // A handoff's title is its folder's, and every other handoff there has it.
    const titled = row?.type !== "schema" || !/"role":"handoff"/.test(row.meta);
    for (const v of [doc, ...store.versions(id)]) {
      add(said, v?.body);
      if (titled) add(called, v?.title);
    }
    for (const f of store.feelingsFor(id)) {
      const words = f.carried_by.replace(TOLD_LATER, "");
      add(words.trim().split(/\s+/).length < WORDS_OF_ITS_OWN ? called : said, words);
    }
  }
  return { said: [...said], called: [...called] };
}

/**
 * What other live memories say that has a phrase: the list the erase asks too (`store/night-words.ts#saidByOthers`, which
 * only the erase may import). Not what a night wrote from it: a reflection's entry, or a card's fact.
 */
function saidByOthers(store: Store, ids: readonly Ref[], like: string): readonly string[] {
  const rows = store.syncRead((t) => t.db.all<{ title: string | null; body: string }>(
    `SELECT title, body FROM memories
      WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL AND (body LIKE ? OR title LIKE ?) AND id NOT IN (${ids.map(() => "?").join(", ")})
        AND id NOT IN (SELECT entry_id FROM reflections WHERE entry_id IS NOT NULL) AND ${NOT_CARD_FACT}
      LIMIT 50`, like, like, ...ids,
  ));
  return (rows ?? []).map((r) => `${r.title ?? ""}\n${r.body}`);
}

/**
 * Does a text say what these did, or nearly? By the one measure an erase goes by everywhere (`likeness.ts`), asked while
 * they are still here: word for word, unless three other memories say it too, or a sentence that is nearly theirs.
 * `before`: the same, asked before a write that holds everybody up, so that in it nothing is compared twice. Its answers
 * count for these same words only.
 */
export function likeThese(store: Store, ids: readonly Ref[], before?: Saying | null): Saying {
  const { said, called } = textsOf(store, ids);
  const of = JSON.stringify([said, called]);
  if (before?.of === of) return before;
  const elsewhere = (like: string): readonly string[] => saidByOthers(store, ids, like);
  const says = [likenessTo(store, said, { title: called[0] ?? null, elsewhere }), ...called.slice(1).map((title) => likenessTo(store, [], { title, elsewhere }))];
  // The same words are met many times over: in an entry, in the next one, in an earlier wording.
  const known = new Map<string, boolean>();
  return Object.assign((text: string | null | undefined): boolean => {
    if (text === null || text === undefined || text === "") return false;
    const had = known.get(text) ?? says.some((f) => f(text));
    known.set(text, had);
    return had;
  }, { of });
}
/** The answer, and whose words it goes by. */
export interface Saying {
  (text: string | null | undefined): boolean;
  readonly of: string;
}

/** Which wording of its text, or its title, stands here. */
export const wordingOf = (store: Store, tables: SyncTables, id: Ref, field: "title" | "body"): Wording =>
  ((s) => (s === undefined ? { at: 0 } : { at: s[0], by: s[1], said: s[2] ?? s[0] }))(stampsOf(store, tables, id)[field]);

/** What an erase here names, with the wording of a text or a title that stood then: a later one is somebody's new words. */
export function namesSaid(store: Store, tables: SyncTables, named: readonly string[]): string[] {
  return named.map((x) => {
    const [id, part] = [rowNamed(x), partNamed(x)];
    if (part?.what === "title") return partOf("title", id, wordingOf(store, tables, id, "title"));
    return part === null && id.startsWith("mem_") ? partOf("text", id, wordingOf(store, tables, id, "body")) : x;
  });
}

/**
 * WHAT A DELETE NAMES ALREADY, where the others never had the memory and may have a row that says it, or get one still
 * from what waits here: this computer may never come back to say its erase, and they have nothing to find it by.
 */
export function namedInHold(store: Store, id: Ref): Pick<Payloads["hold"], "rows" | "parts"> {
  const row = store.row(id);
  if (row === undefined || row.body === "" || store.othersHave(row)) return {};
  return asSaid(store.syncRead((t) => namesSaid(store, t, rowsSaying(store, id, likeThese(store, [id]), { soon: true }))) ?? []);
}
