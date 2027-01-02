/**
 * MY PAGE ON A COMPUTER THE ERASED MEMORY NEVER REACHED (builders E and J, 2027-01-02). It has the page that says it, and
 * nothing to find the sentence by. So whoever has the words names the texts of the page that say it, in the hold already
 * and again in the erase: when each was written, by whom, and how long the copy is that went. No words, and no print of
 * any: a guess could be held against one. Here those texts go whole.
 *
 * WHICH ONES IS SETTLED AS THE NAMES ARE HEARD, since the page as it was cut comes later in the log and has the same
 * moment. A name counts once for one memory. Where no text of that moment has that length (an erase here cut it, or a
 * sentence of this computer's is woven in that can't be taken out to the letter), all of that moment go: in doubt the words do.
 *
 * THE PAGE AS IT STANDS goes back to the newest earlier text that isn't named, with what only this computer has. It still
 * counts as the one that was named, so the cut page follows it whenever it comes. If it never does, what was written
 * since that earlier text is lost; cutting by place instead is INTERFACE-GAPS §8.
 */
import { likenessTo, titleSays } from "../likeness.js";
import { markWakeBehind } from "../self/behind.js";
import { PAGE_META_CLEARED, PAGE_META_SHORT, PAGE_META_TRACE, claimKey, pageClaims, storedTraceOf } from "../self/page.js";
import { MY_PAGE, rowsSaying } from "../store/night-quotes.js";
import { PAGE_CUT_BODY, pagesStored } from "../store/page-words.js";
import { hashText } from "../store/prose.js";
import { DELETE_KEY, asSaid, partNamed, partOf, rowNamed } from "./delete-keys.js";
import { ARRIVED_META, PageHistory, copyOf, noteCopy, sentBy, sentCopy, weave, wovenTrace } from "./page-cut.js";
import { NIGHT } from "./page-notes.js";
import { likeThese, namesSaid, saidByOthers } from "./says-it.js";
import { readJson } from "./tables.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { Payloads, Ref, WordsHash } from "./types.js";

/** In the log of events: my page went back to an earlier text. */
export const PAGE_WENT_BACK = "self.page.went-back";

const flat = (s: string): string => s.replace(/\s+/g, " ").trim();

/**
 * The texts of my page that say this memory, as they are named. By the copy that went: what stays on this computer is
 * nobody else's. By the measure the erase cuts the page by (`store/night-words.ts#quotedOnPage`, which only it may import).
 */
export function pagesSaying(store: Store, id: Ref): string[] {
  const row = store.row(id);
  if (row === undefined || row.body === "") return [];
  const says = likenessTo(store, [row.body], { title: titleSays(row.title ?? "") ? row.title : null, elsewhere: (like) => saidByOthers(store, [id], like), anyLength: true });
  const me = store.syncRead((t) => t.computer()) ?? "";
  const pages = new PageHistory(store);
  const sent = sentBy(store);
  const known = new Map<string, boolean>();
  return [...new Set(pages.versions.flatMap((v, i) => {
    if (v.body === "" || v.body === PAGE_CUT_BODY) return [];
    const copy = pages.copy(i, sent);
    const short = (copy.meta[PAGE_META_SHORT] as { body?: unknown } | null | undefined)?.body;
    const said = [copy.body, ...(typeof short === "string" ? [short] : [])].some((x) => {
      const had = known.get(x) ?? says(flat(x));
      known.set(x, had);
      return had;
    });
    return said ? [partOf("before", MY_PAGE, { at: v.at, by: me, said: copy.body.length })] : [];
  }))];
}

/**
 * WHAT A DELETE NAMES ALREADY, where the others never had the memory and may have a row that says it, or get one still
 * from what waits here: this computer may never come back to say its erase, and they have nothing to find it by.
 */
export function namedInHold(store: Store, id: Ref): Pick<Payloads["hold"], "rows" | "parts"> {
  const row = store.row(id);
  if (row === undefined || row.body === "" || store.othersHave(row)) return {};
  return asSaid(store.syncRead((t) => [...namesSaid(store, t, rowsSaying(store, id, likeThese(store, [id]), { soon: true })), ...pagesSaying(store, id)]) ?? []);
}

interface Named {
  /** Names that were heard. */
  readonly heard: readonly string[];
  /** The full texts here that are to go, by their prints: only until they have gone. */
  readonly go: readonly WordsHash[];
}
const read = (t: SyncTables, id: Ref): Named => ((json) => (json === undefined ? { heard: [], go: [] } : (JSON.parse(json) as Named)))(t.get(`${DELETE_KEY.PAGES}${id}`));

/** Which texts here are the named ones. Only for a memory that never was here: who had it has cut them (`chaseRemoved`). */
export function pagesNamed(store: Store, t: SyncTables, id: Ref): void {
  if (store.row(id) !== undefined) return;
  const was = read(t, id);
  // Two computers may name one: by its moment and its length, whoever says it.
  const named = (t.get(`${DELETE_KEY.ROWS}${id}`)?.split(" ") ?? []).flatMap((x) => {
    const p = rowNamed(x) === MY_PAGE ? partNamed(x) : null;
    return p?.what === "before" && p.at !== undefined && p.said !== undefined ? [{ at: p.at, long: p.said, as: `${String(p.at)}.${String(p.said)}` }] : [];
  }).filter((n) => !was.heard.includes(n.as));
  if (named.length === 0) return;
  const pages = new PageHistory(store);
  const texts = pages.versions.flatMap((v, i) => (v.body === "" || v.body === PAGE_CUT_BODY ? [] : [{ v, long: () => pages.copy(i, (full) => sentCopy(t, full)).body.length }]));
  const go = new Set(was.go);
  for (const n of named) {
    const then = texts.filter((x) => x.v.at === n.at);
    const exact = then.filter((x) => x.long() === n.long);
    for (const x of exact.length > 0 ? exact : then) go.add(x.v.hash);
  }
  t.set(`${DELETE_KEY.PAGES}${id}`, JSON.stringify({ heard: [...new Set([...was.heard, ...named.map((n) => n.as)])], go: [...go] }));
}

const bag = (json: string): Record<string, unknown> => (readJson(json) as Record<string, unknown> | null) ?? {};
const EMPTY = { [PAGE_META_SHORT]: null, [PAGE_META_TRACE]: null, [ARRIVED_META]: null };

/** They go, in the write this is called in. Did any? */
export function emptyPagesNamed(store: Store, t: SyncTables, id: Ref): boolean {
  pagesNamed(store, t, id);
  const { heard, go } = read(t, id);
  if (go.length === 0) return false;
  t.set(`${DELETE_KEY.PAGES}${id}`, JSON.stringify({ heard, go: [] }));
  const gone = new Set(go);
  const texts = pagesStored(t.db).filter((p) => p.is !== "day");
  const isGone = (body: string): boolean => gone.has(hashText(body));
  const page = texts.find((p) => p.is === "page");
  let any = false;
  if (page !== undefined && isGone(page.body)) {
    const aside = (p: { readonly body: string; readonly meta: string }): boolean => ((m) => m?.aside === true && m.of === hashText(p.body))(bag(p.meta)[ARRIVED_META] as { of?: unknown; aside?: unknown } | null | undefined);
    const back = texts.find((p) => p.is === "version" && p.body !== PAGE_CUT_BODY && !isGone(p.body) && !aside(p));
    const was = hashText(page.body);
    const copy = { of: copyOf(t, was), held: sentCopy(t, was)?.held ?? [] };
    const body = back === undefined ? weave(page.body, copy.held, PAGE_CUT_BODY) : weave(page.body, copy.held, back.body);
    const from = back === undefined ? { ...bag(page.meta), ...EMPTY } : bag(back.meta);
    const says = new Set(pageClaims(back?.body ?? "").map(claimKey));
    const inIt = copy.held.filter((k) => !says.has(k));
    const meta = body === back?.body ? from : { ...from, ...EMPTY, [PAGE_META_TRACE]: wovenTrace(body, back === undefined ? null : storedTraceOf(from, back.body), storedTraceOf(bag(page.meta), page.body), inIt) };
    page.put({ body, meta: JSON.stringify({ ...meta, [PAGE_META_CLEARED]: null }) });
    const now = hashText(body);
    noteCopy(t, now, { of: copy.of, held: [...new Set([...(back === undefined ? [] : (sentCopy(t, hashText(back.body))?.held ?? [])), ...inIt])] });
    if ((readJson(t.get(NIGHT) ?? "") as unknown as { readonly of?: unknown } | null)?.of === was) t.set(NIGHT, null);
    store.appendEvent({ name: PAGE_WENT_BACK, day: store.livedDay(), payload: { to: back === undefined ? "nothing" : "earlier" } });
    any = true;
  }
  for (const p of texts) {
    if (p.is !== "version" || !isGone(p.body)) continue;
    p.put({ body: PAGE_CUT_BODY, meta: JSON.stringify({ ...bag(p.meta), ...EMPTY }) });
    any = true;
  }
  const left = new Set(pagesStored(t.db).map((p) => hashText(p.body)));
  for (const full of gone) if (!left.has(full)) noteCopy(t, full, null);
  if (any) markWakeBehind(store, "page");
  return any;
}
