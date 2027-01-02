/**
 * WHICH ROWS SAY A MEMORY'S WORDS: reading only, so it isn't in `owner-op-seam.ts`, which exports what destroys and nothing
 * else (`test/store.test.ts`). The erase there asks the same question of the same words (`quotes`).
 */
import { DELETE_KEY, onAccount, partOf } from "../sync/delete-keys.js";
import { everyReason } from "../sync/tables.js";
import { saidInDetail } from "./reflection-words.js";
import type { Db } from "./db.js";
import type { MemoryRow, Store } from "./index.js";

/** What a redacted dream journal says instead, title and entry. */
export const REDACTED_JOURNAL_TITLE = "(redacted)";
export const REDACTED_JOURNAL =
  "[This dream's journal was redacted: it was shown, changed or quoted a memory the owner removed.]";

/** So many words in a row are a quote. */
const RUN = 6;

/** Lowercase words, the one normalization the quote check uses on both sides. */
function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
}

/**
 * Does `journal` carry a run of `window` consecutive words of `body`? An erase asks it of every night in the write that
 * holds everybody up, and nearly every answer is no: so the journal is only taken apart if every word of some run is in
 * it at all. That changes no answer, since a word of it is a piece of its text.
 */
export function quotes(body: string, journal: string, window = RUN): boolean {
  const b = wordsOf(body);
  const text = journal.toLowerCase();
  const has = new Map<string, boolean>();
  const inIt = (w: string): boolean => {
    const known = has.get(w) ?? text.includes(w);
    has.set(w, known);
    return known;
  };
  const maybe: string[] = [];
  for (let i = 0; i + window <= b.length; ) {
    let last = i + window - 1;
    while (last >= i && inIt(b[last] ?? "")) last -= 1;
    if (last < i) maybe.push(b.slice(i, i + window).join(" "));
    // No run with that word in it can be there.
    i = last < i ? i + 1 : last + 1;
  }
  if (maybe.length === 0) return false;
  const j = ` ${wordsOf(journal).join(" ")} `;
  return maybe.some((run) => j.includes(` ${run} `));
}

/**
 * EVERY ROW THAT ISN'T ITS OWN AND HAS THIS MEMORY'S WORDS, OR LISTS IT, by id: dreams, reflections, a reflection's own
 * memory by itself (another computer may have it without the reflection), and a memory or a pair with a reason that says
 * it. Where only what a reflection's own memory said before says it, or its title, or a reason on a row, that part is
 * named and not the row (`sync/delete-keys.ts#NamedPart`). Whoever has the words says all it takes them from, so that a computer the memory never reached needs no link of its
 * own (`sync/delete-state.ts#eraseDrafts`). Asked before the words go. What stays on this computer is nobody else's, and
 * isn't named; the account keeps nothing to itself. `inReasons`: the erase's own measure, for somebody's reason.
 */
export function rowsSaying(store: Store, id: string, inReasons?: ((text: string) => boolean) | null, opts: { /** What waits to go too: it will have gone by then. */ readonly soon?: boolean; /** Of these rows alone. */ readonly among?: ReadonlySet<string> } = {}): string[] {
  const row = store.row(id);
  if (row === undefined) return [];
  const says = sayer(row.title, row.body);
  const asked = (x: string): boolean => opts.among === undefined || opts.among.has(x);
  const all = onAccount(store);
  const told = (x: string): boolean => all || store.syncRead((t) => t.get(`${DELETE_KEY.NIGHT_TOLD}${x}`) !== undefined || (opts.soon === true && t.queued(x))) === true;
  const theyHave = (r: MemoryRow): boolean => store.heldBack(r.id) === null && (all || opts.soon === true || store.othersHave(r));
  const lists = (...json: readonly string[]): boolean => json.join(" ").includes(JSON.stringify(id));
  const dreams = store.dreams({ limit: EVERY }).filter((d) => asked(d.id) && (lists(d.shown) || (d.journal !== REDACTED_JOURNAL && says(`${d.title ?? ""}\n${d.journal ?? ""}`))));
  const listed = new Set<string>();
  const reflections = store.reflections({ limit: EVERY }).filter((r) => {
    if (lists(r.shown, r.cites, r.share_cites)) listed.add(r.id);
    return asked(r.id) && (listed.has(r.id) || says(`${r.entry ?? ""}\n${r.share ?? ""}\n${saidInDetail(r.detail)?.words ?? ""}`));
  });
  // By what it says now: it may have been rewritten since. Its title is made from its first text, and alone names nothing.
  const entries = entriesOf(store)
    .filter((m) => asked(m.id) && theyHave(store.row(m.id)!))
    .flatMap((m) => {
      if (m.cites.includes(id) || listed.has(m.reflection) || says(m.body)) return [m.id];
      const before = store.versions(m.id).some((v) => says(`${v.title ?? ""}\n${v.body}`));
      return [...(before ? [partOf("before", m.id)] : []), ...(says(m.title ?? "") ? [partOf("title", m.id)] : [])];
    });
  const theirs = (x: string): boolean => ((r) => r !== undefined && theyHave(r))(store.row(x));
  const pages = store.syncRead((t) => myPages(t.db)) ?? [];
  const reasons = (store.syncRead((t) => everyReason(t.db)) ?? [])
    .filter((r) => r.of !== id && (asked(r.of) || (pages.includes(r.of) && asked(MY_PAGE))) && (inReasons ?? says)(r.why))
    .flatMap(({ of }) => {
      if (pages.includes(of)) return [partOf("why", MY_PAGE)];
      const pair = store.row(of) === undefined ? store.contradiction(of) : undefined;
      return (pair === undefined ? theirs(of) : theirs(pair.a) && theirs(pair.b)) ? [partOf("why", of)] : [];
    });
  return [...new Set([...[...dreams, ...reflections].map((x) => x.id).filter(told), ...entries, ...reasons])];
}
const EVERY = 1_000_000;

/**
 * WHICH OTHER MEMORIES these rows say: asked right before an erase empties
 * them (`sync/deletes.ts#noteSaidAlso`), for after it nobody here can tell. By the measure of `rowsSaying`, but the rows'
 * words are taken apart once and each memory held against them: the other way round is seconds in a large memory.
 */
export function alsoSaidIn(store: Store, named: ReadonlySet<string>, but: ReadonlySet<string>): string[] {
  // My page goes by a name of its own among them (`MY_PAGE`).
  const rows = new Set([...named, ...(named.has(MY_PAGE) ? (store.syncRead((t) => myPages(t.db)) ?? []) : [])]);
  const texts = [
    ...store.dreams({ limit: EVERY }).filter((d) => rows.has(d.id)).map((d) => `${d.title ?? ""}\n${d.journal ?? ""}`),
    ...store.reflections({ limit: EVERY }).filter((r) => rows.has(r.id)).map((r) => `${r.entry ?? ""}\n${r.share ?? ""}\n${saidInDetail(r.detail)?.words ?? ""}`),
    ...[...rows].flatMap((x) => [...(store.row(x) === undefined ? [] : [store.row(x)!]), ...store.versions(x)]).map((v) => `${v.title ?? ""}\n${v.body}`),
    ...(store.syncRead((t) => everyReason(t.db)) ?? []).filter((r) => rows.has(r.of)).map((r) => r.why),
  ];
  const all = texts.join("\n").toLowerCase();
  const runs = new Set<string>();
  const words = new Set<string>();
  for (const text of texts) {
    const w = wordsOf(text);
    for (const x of w) words.add(x);
    for (let i = 0; i + RUN <= w.length; i += 1) runs.add(w.slice(i, i + RUN).join(" "));
  }
  const inThem = (title: string | null, body: string): boolean => {
    const named = title?.trim().toLowerCase() ?? "";
    if (named.length >= 8 && all.includes(named)) return true;
    const w = wordsOf(body);
    for (let i = 0, had = 0; i < w.length; i += 1) {
      had = words.has(w[i]!) ? had + 1 : 0;
      if (had >= RUN && runs.has(w.slice(i + 1 - RUN, i + 1).join(" "))) return true;
    }
    return false;
  };
  return (store.syncRead((t) => t.db.all<{ id: string; title: string | null; body: string }>("SELECT id, title, body FROM memories WHERE body <> ''")) ?? [])
    .filter((m) => !but.has(m.id) && !rows.has(m.id) && inThem(m.title, m.body) && !store.isErased(m.id))
    .map((m) => m.id);
}

/** My page among those rows: every store has its own, under an id nobody else knows. */
export const MY_PAGE = "pag_mine";
/** Its row here, and any it had before. */
export const myPages = (db: Db): readonly string[] => db.all<{ id: string }>("SELECT id FROM memories WHERE type = 'schema' AND kind = 'self' AND instr(meta, '\"role\":\"page\"') > 0").map((r) => r.id);

/** Does a text say this memory: its title, or six words of it in a row? */
export function sayer(title: string | null, body: string): (text: string) => boolean {
  const named = title !== null && title.trim().length >= 8 ? title.trim().toLowerCase() : null;
  return (text) => quotes(body, text) || (named !== null && text.toLowerCase().includes(named));
}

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
