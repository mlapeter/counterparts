/**
 * THE COPY OF MY PAGE THAT TRAVELS, without what rests on a memory that stays
 * on this computer (`Store#staying`, at any remove). The page here keeps every
 * sentence; the copy goes without those, in the page as it stands and in every
 * earlier version, and so do the ids, the short version and the reason.
 *
 * WHAT A SENTENCE RESTS ON is what the night that wrote it said (`trace`),
 * however often it was kept since. A night's sentence with nothing said of it
 * rests on all that night had before it: an id it gave for no sentence, what its
 * dream and reflection were shown, the memories of its day, and the page it
 * read. One written by the person or in a session, or that came from another
 * computer, rests on nothing here.
 *
 * WHAT WAS SENT IS WRITTEN DOWN for each version (`page.copy.<print>`): the
 * print of its copy, and the sentences left out. Never worked out again for one
 * that went: what stays here changes with the folder settings. A sentence the
 * others have isn't taken from them when a folder is turned off later.
 *
 * A PAGE THAT COMES BACK lacks those sentences because nobody there ever saw
 * them, never because somebody took them out: they are put back in their places
 * (`weave`).
 *
 * Two things are not looked at: a heading's own words, while anything under it
 * goes, and what stands in a code fence.
 */
import { FENCE, HEADING, LIST_ENTRY, PAGE_META_BY, PAGE_META_REASON, PAGE_META_REVISED_ON, PAGE_META_SHORT, PAGE_META_TRACE, claimKey, clearedMarker, cutSentences, findPageRow, pageClaims, storedTraceOf } from "../self/page.js";
import type { StoredTrace } from "../self/page.js";
import { hashText } from "../store/prose.js";
import { localDate } from "../time.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { Instant, Ref, WordsHash } from "./types.js";

/** What went of one version. `of`: the print of the copy the others have by then; `""`: they have none. */
export interface SentCopy {
  readonly of: WordsHash;
  /** Keys of the sentences that stayed here. */
  readonly held: readonly string[];
}

export const COPY = "page.copy.";
export function sentCopy(t: SyncTables, full: WordsHash): SentCopy | null {
  const json = t.get(`${COPY}${full}`);
  return json === undefined ? null : (JSON.parse(json) as SentCopy);
}
export const noteCopy = (t: SyncTables, full: WordsHash, copy: SentCopy | null): void => t.set(`${COPY}${full}`, copy === null ? null : JSON.stringify(copy));
/** What a version's copy is called, or its own print: nothing is written down of one that went whole before this was kept. */
export const copyOf = (t: SyncTables, full: WordsHash): WordsHash => sentCopy(t, full)?.of ?? full;

/** On a page that came from another computer: tied to its words, as the trace is, so a page written here after it doesn't say so. */
export const ARRIVED_META = "arrived";
/** `aside`: it never stood here. */
export const arrivedMark = (body: string, aside: boolean): Record<string, unknown> => ({ of: hashText(body), ...(aside ? { aside: true } : {}) });

export interface PageVersion {
  /** Null: the page as it stands. */
  readonly seq: number | null;
  readonly body: string;
  readonly title: string | null;
  readonly meta: Readonly<Record<string, unknown>>;
  readonly model: string | null;
  readonly at: Instant;
  readonly hash: WordsHash;
  readonly aside: boolean;
}

interface Read extends PageVersion {
  readonly arrived: boolean;
  readonly keys: ReadonlySet<string>;
  readonly trace: StoredTrace | null;
}

/** What goes of a version. */
export interface PageCopy {
  readonly body: string;
  readonly meta: Readonly<Record<string, unknown>>;
  /** May the reason it was written for go as it is? It may say what was left out. */
  readonly told: boolean;
  readonly saw: WordsHash | null;
  readonly held: readonly string[];
  /** False: the others have all of it already, or there is nothing left to send. */
  readonly goes: boolean;
}

const bagOf = (json: string): Record<string, unknown> => {
  try {
    return (JSON.parse(json) as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
};
const ids = (json: string): Ref[] => {
  const v: unknown = JSON.parse(json);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
};
/** In place of a reason that may say what was left out. */
export const PLAIN_REASON = "amended";

/** My page and its versions, oldest first, and what each rests on. Read once. */
export class PageHistory {
  readonly versions: readonly PageVersion[];
  private readonly all: readonly Read[];
  private readonly store: Store;
  private readonly nights = new Map<number, ReadonlySet<Ref>>();
  private readonly stays = new Map<Ref, boolean>();
  private readonly quiet: boolean;

  constructor(store: Store) {
    this.store = store;
    const id = findPageRow(store);
    const row = id === null ? undefined : store.row(id);
    const rows = row === undefined ? [] : [
      ...store.versions(row.id).map((v) => ({ seq: v.seq as number | null, title: v.title, body: v.body, meta: bagOf(v.meta), model: v.model, at: v.created_at ?? v.archived_at })),
      { seq: null, title: row.title, body: row.body, meta: bagOf(row.meta), model: row.model ?? null, at: row.updated_at ?? row.created_at ?? 0 },
    ];
    this.all = rows.map((r) => {
      const hash = hashText(r.body);
      const mark = r.meta[ARRIVED_META] as { of?: unknown; aside?: unknown } | null | undefined;
      const arrived = mark !== null && typeof mark === "object" && mark.of === hash;
      return { ...r, hash, arrived, aside: arrived && mark.aside === true, keys: new Set(pageClaims(r.body).map(claimKey)), trace: storedTraceOf(r.meta, r.body) };
    });
    this.versions = this.all;
    // No folder here keeps anything, so nothing can rest on what stays.
    this.quiet = !store.foldersStay();
  }

  get last(): number {
    return this.all.length - 1;
  }

  /** The one it was written over; one that never stood here is nobody's. */
  before(i: number): number {
    let j = i - 1;
    while (j >= 0 && (this.all[j] as Read).aside) j -= 1;
    return j;
  }

  /** The newest that says this sentence, or -1. */
  saying(key: string): number {
    for (let i = this.last; i >= 0; i -= 1) if ((this.all[i] as Read).keys.has(key)) return i;
    return -1;
  }

  /** Every memory a sentence of version `i` rests on. */
  restsOn(i: number, key: string): ReadonlySet<Ref> {
    const on = new Set<Ref>();
    let born = i;
    for (let j = i; j >= 0 && (this.all[j] as Read).keys.has(key); j = this.before(j)) {
      born = j;
      for (const c of (this.all[j] as Read).trace?.claims ?? []) if (c.of === key) for (const x of c.cites) on.add(x);
    }
    return on.size > 0 || !this.byNight(born) ? on : this.nightHad(born);
  }

  private byNight(i: number): boolean {
    const v = this.all[i] as Read;
    const by = v.meta[PAGE_META_BY];
    return !v.arrived && (by === "writer" || by === "reflection");
  }

  /** What the night that wrote version `i` had before it, as far as it is written down. */
  private nightHad(i: number): ReadonlySet<Ref> {
    const known = this.nights.get(i);
    if (known !== undefined) return known;
    const { store } = this;
    const v = this.all[i] as Read;
    const on = new Set<Ref>();
    const cited = new Set((v.trace?.claims ?? []).flatMap((c) => c.cites));
    for (const x of v.trace?.cites ?? []) if (!cited.has(x)) on.add(x);
    const day = typeof v.meta[PAGE_META_REVISED_ON] === "string" ? (v.meta[PAGE_META_REVISED_ON] as string) : localDate(v.at, store.zone());
    // A night is filed under its own date or the day it closes.
    const days = [day, new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)];
    for (const d of store.dreams({ limit: 1_000_000 })) if (days.includes(d.date ?? localDate(d.started_at, store.zone()))) for (const x of ids(d.shown)) on.add(x);
    for (const r of store.reflections({ limit: 1_000_000 })) if (days.includes(r.date ?? localDate(r.started_at, store.zone()))) for (const l of [r.shown, r.cites, r.share_cites]) for (const x of ids(l)) on.add(x);
    for (const { id } of store.syncRead((t) => t.db.all<{ id: string }>("SELECT id FROM memories WHERE learned_on IN (?, ?) AND type != 'schema'", ...days)) ?? []) on.add(id);
    const b = this.before(i);
    if (b >= 0) for (const key of (this.all[b] as Read).keys) for (const x of this.restsOn(b, key)) on.add(x);
    this.nights.set(i, on);
    return on;
  }

  private staysHere(id: Ref): boolean {
    let s = this.stays.get(id);
    if (s === undefined) this.stays.set(id, (s = this.store.staying(id) !== null));
    return s;
  }

  /** The sentences of version `i` that stay here, as things are set now. `had`: what went of `b`, the one it was written over. */
  private heldOf(i: number, b: number, had: SentCopy | null): readonly string[] {
    if (this.quiet) return [];
    const shared = had === null || b < 0 ? null : new Set([...(this.all[b] as Read).keys].filter((k) => !had.held.includes(k)));
    return [...(this.all[i] as Read).keys].filter((k) => shared?.has(k) !== true && [...this.restsOn(i, k)].some((x) => this.staysHere(x)));
  }

  /**
   * Version `i` as it goes, after what `sent` says went of the one it was
   * written over. `held`: what was held of it already, when it went. `over`: the
   * print of that earlier one, where a door wrote the page twice.
   */
  copy(i: number, sent: (full: WordsHash) => SentCopy | null, opts: { readonly held?: readonly string[] | undefined; readonly over?: WordsHash | null } = {}): PageCopy {
    const v = this.all[i] as Read;
    let b = this.before(i);
    if (typeof opts.over === "string") for (let j = b; j >= 0; j -= 1) if ((this.all[j] as Read).hash === opts.over) {
      b = j;
      break;
    }
    const had = b < 0 ? null : sent((this.all[b] as Read).hash);
    const stay = opts.held ?? this.heldOf(i, b, had);
    const body = withoutHeld(v.body, stay);
    const prev = b < 0 ? null : (this.all[b] as Read);
    const saw = prev === null ? null : had === null ? prev.hash : had.of === "" ? null : had.of;
    const { [ARRIVED_META]: _a, ...meta } = v.meta;
    const cleared = clearedMarker(v.meta) !== null;
    const touched = stay.length > 0 || (had?.held.length ?? 0) > 0;
    // A night's reason is its own words on what it had before it.
    const told = cleared || (!touched && (this.quiet || !this.byNight(i) || ![...this.nightHad(i)].some((x) => this.staysHere(x))));
    const same = touched && !cleared && prev !== null && had !== null && had.of !== "" && flat(withoutHeld(prev.body, had.held)) === flat(body);
    return {
      body, saw, held: stay, told, goes: body.trim() !== "" && !same,
      meta: {
        ...meta,
        ...(told ? {} : { [PAGE_META_REASON]: PLAIN_REASON }),
        ...(body === v.body ? {} : { [PAGE_META_SHORT]: null }),
        ...(v.trace === null ? {} : { [PAGE_META_TRACE]: this.traceOfCopy(v.trace, body, new Set(stay)) }),
      },
    };
  }

  private traceOfCopy(trace: StoredTrace, body: string, held: ReadonlySet<string>): StoredTrace {
    const claims = trace.claims?.filter((c) => !held.has(c.of)) ?? null;
    const named = new Set((claims ?? []).flatMap((c) => c.cites));
    return { of: hashText(body), cites: trace.cites.filter((x) => named.has(x) || this.quiet || !this.staysHere(x)), claims };
  }
}

const flat = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Without these sentences, nor a heading that stood over nothing else. */
export function withoutHeld(body: string, held: readonly string[]): string {
  if (held.length === 0) return body;
  const gone = new Set(held);
  const items = itemsOf(body);
  const out: string[] = [];
  for (let i = 0; i < items.length; ) {
    let j = i + 1;
    while (j < items.length && (items[j] as Item).is !== "heading") j += 1;
    const part = items.slice(i, j);
    const cut = cutSentences(part.map((x) => x.lines.join("\n")).join("\n"), (s) => gone.has(claimKey(s)));
    const deeper = j < items.length && levelOf(items[j] as Item) > levelOf(part[0] as Item);
    const bare = part[0]?.is === "heading" && !deeper && cut.body.split("\n").slice(1).join("").trim() === "";
    if (!(cut.cut > 0 && bare)) out.push(cut.cut > 0 && j < items.length ? `${cut.body}\n` : cut.body);
    i = j;
  }
  return out.join("\n").replace(/^\n+|\n+$/g, "");
}

// ── the sentences put back ──────────────────────────────────────────────────

interface Item {
  readonly is: "heading" | "block" | "other";
  lines: string[];
  sentences: string[];
}

/** A page line by line, each paragraph and list entry one item, as `cutSentences` reads them. */
function itemsOf(body: string): Item[] {
  const lines = body.split("\n");
  const plain = (raw: string): boolean => raw.trim().length > 0 && !FENCE.test(raw) && !HEADING.test(raw.trimEnd());
  const entry = (raw: string): boolean => LIST_ENTRY.test(raw.trim().replace(/^>\s?/u, ""));
  const out: Item[] = [];
  let fenced = false;
  for (let i = 0; i < lines.length; ) {
    const raw = lines[i] as string;
    if (FENCE.test(raw)) fenced = !fenced;
    if (fenced || !plain(raw)) {
      out.push({ is: !fenced && HEADING.test(raw.trimEnd()) ? "heading" : "other", lines: [raw], sentences: [] });
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < lines.length && plain(lines[j] as string) && !entry(lines[j] as string)) j += 1;
    out.push({ is: "block", lines: lines.slice(i, j), sentences: pageClaims(lines.slice(i, j).join("\n")) });
    i = j;
  }
  return out;
}

const levelOf = (x: Item): number => (x.is === "heading" ? (/^#+/.exec((x.lines[0] as string).trim())?.[0].length ?? 0) : 0);
const headingKey = (x: Item): string => (x.lines[0] as string).trim().toLowerCase();
const isBlank = (x: Item): boolean => x.is === "other" && (x.lines[0] as string).trim() === "";
const blank = (): Item => ({ is: "other", lines: [""], sentences: [] });

/** What a paragraph or list entry starts with: its indent, quote mark and list mark. */
function leadOf(x: Item): string {
  const first = x.lines[0] as string;
  const quote = /^>\s?/u.test(first.trim()) ? "> " : "";
  const mark = LIST_ENTRY.exec(first.trim().replace(/^>\s?/u, ""))?.[0].trim() ?? "";
  return `${/^\s*/.exec(first)?.[0] ?? ""}${quote}${mark === "" ? "" : `${mark} `}`;
}
const isEntry = (x: Item): boolean => x.is === "block" && LIST_ENTRY.test((x.lines[0] as string).trim().replace(/^>\s?/u, ""));

/**
 * `arrived` with the sentences of `ours` that stayed here put back: each beside
 * the sentence it stood beside, or else under its heading, and under that
 * heading again when the page came without it. No sentence of either is lost.
 */
export function weave(ours: string, held: readonly string[], arrived: string): string {
  const has = new Set(pageClaims(arrived).map(claimKey));
  const back = new Set(held.filter((k) => !has.has(k)));
  const from = itemsOf(ours);
  if (!from.some((x) => x.sentences.some((s) => back.has(claimKey(s))))) return arrived;
  const to = itemsOf(arrived);
  const at = (key: string): readonly [Item, number] | null => {
    for (const x of to) {
      const i = x.sentences.findIndex((s) => claimKey(s) === key);
      if (i >= 0) return [x, i];
    }
    return null;
  };
  /** A new item after place `i`, a line apart from what isn't its own list. */
  const put = (i: number, like: Item, s: string): void => {
    const one: Item = { is: "block", lines: [`${leadOf(like)}${s}`], sentences: [s] };
    const apart = (x: Item | undefined): Item[] => (x === undefined || isBlank(x) || (isEntry(x) && isEntry(one)) ? [] : [blank()]);
    to.splice(i + 1, 0, ...apart(to[i]), one, ...apart(to[i + 1]));
  };
  /** The last place of the part a heading begins. */
  const endOf = (i: number): number => {
    let j = i + 1;
    while (j < to.length && (to[j] as Item).is !== "heading") j += 1;
    while (j - 1 > i && isBlank(to[j - 1] as Item)) j -= 1;
    return j - 1;
  };
  const placeOf = (y: Item): number => to.findIndex((z) => y.sentences.some((n) => z.sentences.some((m) => claimKey(m) === claimKey(n))));
  const headingAt = (y: Item): number => to.findIndex((z) => z.is === "heading" && headingKey(z) === headingKey(y));
  const first = (l: readonly number[]): number | undefined => l.find((p) => p >= 0);

  from.forEach((x, i) => {
    x.sentences.forEach((s, k) => {
      if (!back.has(claimKey(s)) || at(claimKey(s)) !== null) return;
      // Beside its neighbour in the same paragraph, nearest first.
      const near = [...x.sentences.slice(0, k).reverse().map((n) => [n, 1] as const), ...x.sentences.slice(k + 1).map((n) => [n, 0] as const)];
      for (const [n, after] of near) {
        const p = at(claimKey(n));
        if (p === null) continue;
        const lead = leadOf(p[0]);
        p[0].sentences.splice(p[1] + after, 0, s);
        p[0].lines = [`${lead}${p[0].sentences.join(" ")}`];
        return;
      }
      // After the paragraph before it, or else before the one after it, under the same heading.
      let head = i;
      while (head >= 0 && (from[head] as Item).is !== "heading") head -= 1;
      let end = i + 1;
      while (end < from.length && (from[end] as Item).is !== "heading") end += 1;
      const up = first(from.slice(head + 1, i).reverse().map(placeOf));
      if (up !== undefined) return put(up, x, s);
      const down = first(from.slice(i + 1, end).map(placeOf));
      if (down !== undefined) return put(down - 1, x, s);
      if (head < 0) return put(-1, x, s);
      const over = from[head] as Item;
      if (headingAt(over) < 0) {
        // It came off with everything under it: back before the next heading that is still here.
        const next = first(from.slice(head + 1).filter((y) => y.is === "heading").map(headingAt)) ?? to.length;
        to.splice(next, 0, ...(next > 0 && !isBlank(to[next - 1] as Item) ? [blank()] : []), { is: "heading", lines: [...over.lines], sentences: [] }, ...(next < to.length ? [blank()] : []));
      }
      put(endOf(headingAt(over)), x, s);
    });
  });
  return to.flatMap((x) => x.lines).join("\n");
}

/** The trace of a page with sentences put back in it: theirs for its own, ours for those. */
export function wovenTrace(body: string, theirs: StoredTrace | null, ours: StoredTrace | null, held: readonly string[]): StoredTrace | null {
  const mine = (ours?.claims ?? []).filter((c) => held.includes(c.of));
  if (theirs === null && mine.length === 0) return null;
  return { of: hashText(body), cites: [...new Set([...(theirs?.cites ?? []), ...mine.flatMap((c) => c.cites)])], claims: [...(theirs?.claims ?? []), ...mine] };
}

/** One reading of the page for many lines. */
const READ = new WeakMap<Store, { readonly of: string; readonly pages: PageHistory }>();

/** What a line taken off my page rested on, for the memory that keeps it (`self/set-down.ts`). */
export function linesRestOn(store: Store, lines: readonly string[]): Ref[] {
  const page = findPageRow(store);
  if (page === null || !store.foldersStay()) return [];
  const of = `${store.today()} ${String(store.row(page)?.version_count ?? store.versions(page).length)} ${store.row(page)?.content_hash ?? ""}`;
  let known = READ.get(store);
  if (known?.of !== of) READ.set(store, (known = { of, pages: new PageHistory(store) }));
  const { pages } = known;
  return [...new Set(lines.flatMap((l) => pageClaims(l).map(claimKey)).flatMap((k) => ((i) => (i < 0 ? [] : [...pages.restsOn(i, k)]))(pages.saying(k))))];
}
