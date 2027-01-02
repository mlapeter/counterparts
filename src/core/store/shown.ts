/**
 * THE STORE AS IT IS SHOWN (`Store#asShown`, 2027-01-02): the store's own reads, with a night's words cut as the erase
 * will leave them (`night-words.ts`) while a deleted memory can still be undone. Dreams, reflections, the beliefs a dream
 * proposed, a reflection entry's memory, my page and its versions (`page-words.ts`), and the reasons on rows (`reasons.ts`);
 * every other answer is the store's.
 *
 * Apart from the store, so that one reader never gives two kinds of answer: a writer that stored the cut, or sync that
 * sent it, would take from an undo what it has to bring back. It has no write methods, by its type and when called.
 */
import { StoreError } from "./errors.js";
import { unkindedCards } from "./tag-reads.js";
import type { Db } from "./db.js";
import type { ReadOnlyStore, Store, StoredMemory } from "./index.js";
import { SeenNights } from "./night-words.js";
import { isPage } from "./page-words.js";
import { SeenReasons } from "./reasons.js";
import { REDACTED_REFLECTION } from "./reflection-words.js";

/** Not reads, though no write method either: they belong to who holds the store. */
const NOT_A_READ: ReadonlySet<PropertyKey> = new Set(["close", "guardWrites", "removalStep", "findSubjectsWith"]);

export function shownStore(store: Store, db: Db, isDenied: (id: string) => boolean, writes: ReadonlySet<PropertyKey>): ReadOnlyStore {
  const nights = new SeenNights(store, db, isDenied);
  const reasons = new SeenReasons((why) => nights.says(why));
  const withoutWordings = (id: string): boolean => {
    const row = store.row(id);
    return row !== undefined && nights.memory(row) !== row;
  };
  const onPage = (id: string): boolean => {
    const row = store.row(id);
    return row !== undefined && isPage(row);
  };
  const pageDoc = <T extends { readonly body: string; readonly meta: Record<string, unknown> }>(doc: T, id: string): T => {
    if (!onPage(id)) return doc;
    const meta = JSON.stringify(doc.meta);
    const now = nights.page({ body: doc.body, meta });
    return now.body === doc.body && now.meta === meta ? doc : { ...doc, body: now.body, meta: JSON.parse(now.meta) as Record<string, unknown> };
  };
  const pageRead = (stored: StoredMemory): StoredMemory => {
    const doc = pageDoc(stored.doc, stored.doc.id);
    return doc === stored.doc ? stored : { ...stored, doc };
  };
  const shown: Partial<ReadOnlyStore> = {
    row: (id) => {
      const row = store.row(id);
      return row === undefined ? undefined : reasons.memory(isPage(row) ? nights.page(row) : nights.memory(row));
    },
    read: (id) => {
      const stored = pageRead(store.read(id));
      const meta = reasons.bag(stored.doc.meta);
      const was = { ...stored, archivedReason: reasons.reason(stored.archivedReason), doc: meta === stored.doc.meta ? stored.doc : { ...stored.doc, meta } };
      const row = nights.mayDiffer(id) ? store.row(id) : undefined;
      const now = row === undefined ? row : nights.memory(row);
      if (now === row || now === undefined) return was;
      const { title: _, ...doc } = was.doc;
      return { ...was, doc: { ...doc, ...(now.title === null ? {} : { title: now.title }), body: now.body } };
    },
    readProse: (id) => shown.read!(id).doc,
    // The erase leaves no earlier wording of such an entry, so none is shown.
    versions: (id) => {
      const rows = store.versions(id).map((v) => reasons.version(onPage(id) ? nights.page(v) : v));
      return withoutWordings(id) ? rows.map((v) => ({ ...v, title: null, body: REDACTED_REFLECTION, meta: "{}" })) : rows;
    },
    readVersion: (id, seq) => {
      const was = pageDoc(store.readVersion(id, seq), id);
      if (!withoutWordings(id)) return { ...was, meta: reasons.bag(was.meta) };
      const { title: _, ...rest } = was;
      return { ...rest, body: REDACTED_REFLECTION, meta: {} };
    },
    contradictionSettles: (filter) => store.contradictionSettles(filter).map(reasons.settle),
    coreEvents: (filter) => store.coreEvents(filter).map(reasons.coreEvent),
    coreStanding: (id) => {
      const e = store.coreStanding(id);
      return e === undefined ? undefined : reasons.coreEvent(e);
    },
    coreReconsidering: () => store.coreReconsidering().map(reasons.coreEvent),
    eventLog: (filter) => store.eventLog(filter).map((e) => nights.event(reasons.event(e))),
    getMeta: (key) => reasons.value(key, store.getMeta(key)),
    dream: (id) => {
      const d = store.dream(id);
      return d === undefined ? undefined : nights.dream(d);
    },
    dreams: (filter) => store.dreams(filter).map((d) => nights.dream(d)),
    dreamChanges: (id) => store.dreamChanges(id).map((c) => nights.change(c)),
    reflection: (id) => {
      const r = store.reflection(id);
      return r === undefined ? undefined : nights.reflection(r);
    },
    reflections: (filter) => store.reflections(filter).map((r) => nights.reflection(r)),
    reflectionsWithShare: (state, limit = 50) =>
      store
        .reflectionsWithShare(state, Number.MAX_SAFE_INTEGER)
        .map((r) => nights.reflection(r))
        .filter((r) => r.share_state === state)
        .slice(0, limit),
    recallRows: () => nights.memories(store.recallRows()),
    memoryTexts: () => nights.memories(store.memoryTexts()),
    memoryTextsForCards: () => nights.memories(store.memoryTextsForCards()),
    memoryTextsSince: (at) => nights.memories(store.memoryTextsSince(at)),
    liveMemoryTexts: () => nights.memories(store.liveMemoryTexts()),
    memoriesWrittenHereSince: (scope, since, until, limit) => nights.memories(store.memoriesWrittenHereSince(scope, since, until, limit)),
    openDreamChanges: (action, limit) => store.openDreamChanges(action, limit).map((c) => ({ ...c, ...nights.change(c) })),
    untaggedMemories: (limit) => {
      const { memories, total } = store.untaggedMemories(limit);
      return { memories: nights.memories(memories), total };
    },
    unkindedCards: (limit, titles, closed) => unkindedCards(store, limit, titles, closed, (rows) => nights.memories(rows)),
  };
  // A method is bound once: a search asks for the same few tens of thousands of times.
  const bound = new Map<PropertyKey, { readonly of: unknown; readonly call: unknown }>();
  return new Proxy(store, {
    // What is set on the view is the view's: on the store, a reader put before one of these would call itself.
    set: (_target, name, value: unknown) => Reflect.set(shown, name, value),
    get(target, name) {
      if (Object.hasOwn(shown, name)) return shown[name as keyof typeof shown];
      if (writes.has(name) || NOT_A_READ.has(name)) throw new StoreError("OBSERVER_REFUSED", { site: String(name) });
      const value: unknown = Reflect.get(target, name, target);
      if (typeof value !== "function") return value;
      const had = bound.get(name);
      if (had?.of === value) return had.call;
      const call: unknown = (value as (...args: unknown[]) => unknown).bind(target);
      bound.set(name, { of: value, call });
      return call;
    },
  });
}
