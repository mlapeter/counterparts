/**
 * THE COPY OF MY PAGE THAT TRAVELS, without what rests on a memory that stays
 * on this computer (`Store#staying`, at any remove). The page here keeps every
 * sentence; the copy goes without those, in the page as it stands and in every
 * earlier version, and so do the ids, the short version and the reason.
 *
 * WHAT A SENTENCE RESTS ON is what was said of it (`trace`) in any version it
 * stands in. With nothing said of it, it rests on what the night that first
 * wrote it had before it: an id that night gave for no sentence, what its dream
 * and reflection were shown, the memories of its day, and the page it read.
 * First written by the person or in a session, or come from another computer,
 * it rests on nothing here. WHAT A NIGHT FIRST WROTE stays as well when that
 * night had before it a memory that stays by now, whatever it names for the
 * sentence (`bornAt`): asked when it is sent, of the folders as they are then.
 *
 * WHAT A NIGHT CAN'T HAVE HAD: since 0.3.42 a night isn't shown a folder that is
 * off or read only (`dream/slices.ts`), and with settings that can't be read it
 * doesn't run. So a memory of its day counts only if its folder was turned off
 * that day or later, the night was an older build's, or that can't be told. What
 * a night is written down as shown always counts.
 *
 * WHAT WAS SENT IS WRITTEN DOWN for each version (`page.copy.<print>`): the
 * print of its copy, and the sentences left out. Never worked out again for one
 * that went: what stays here changes with the folder settings. A sentence the
 * others have, in any version, isn't held when a folder is turned off later.
 *
 * A PAGE THAT COMES BACK lacks those sentences because nobody there ever saw
 * them, never because somebody took them out: they are put back in their places
 * (`weave`).
 *
 * A NIGHT reads the page without them too (`cutForNight`), and they are put back
 * in what it writes (`Self#revisePage`): so its new sentences can't have come
 * from one, and go like any others.
 *
 * Two things are not looked at: a heading's own words, while anything under it
 * goes, and what stands in a code fence.
 */
import { handedAtNight } from "./handed.js";
import { FENCE, HEADING, LIST_ENTRY, PAGE_META_BY, PAGE_META_REASON, PAGE_META_REVISED_DAY, PAGE_META_REVISED_ON, PAGE_META_SHORT, PAGE_META_TRACE, claimKey, clearedMarker, cutSentences, findPageRow, pageClaims, storedTraceOf } from "../self/page.js";
import type { StoredTrace } from "../self/page.js";
import { hashText } from "../store/prose.js";
import { addDays, localDate } from "../time.js";
import { readJson } from "./tables.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { Instant, Ref, WordsHash } from "./types.js";

/** What went of one version. `of`: the print of the copy the others have by then; `""`: they have none. */
export interface SentCopy {
  readonly of: WordsHash;
  /** Keys of the sentences that stayed here. */
  readonly held: readonly string[];
  /** That copy said an erased memory's words: once it no longer stands, `of` is `""`, a print nobody keeps. */
  readonly erased?: true;
}

/** What is written down of a version by its print. */
type Sent = (full: WordsHash) => SentCopy | null;
const NOT_SAID: Sent = () => null;

export const COPY = "page.copy.";
/** Null where nothing is written down, or nothing that can be read: then what stays is asked of the folders. */
export function sentCopy(t: SyncTables, full: WordsHash): SentCopy | null {
  return readCopy(t.get(`${COPY}${full}`));
}
export function readCopy(json: string | undefined): SentCopy | null {
  const c = json === undefined ? null : (bagOf(json) as Partial<SentCopy>);
  return c !== null && typeof c.of === "string" && Array.isArray(c.held) && c.held.every((k) => typeof k === "string") ? (c as SentCopy) : null;
}
export const noteCopy = (t: SyncTables, full: WordsHash, copy: SentCopy | null): void => t.set(`${COPY}${full}`, copy === null ? null : JSON.stringify(copy));
/** What a version's copy is called, or its own print: nothing is written down of one that went whole before this was kept. */
export const copyOf = (t: SyncTables, full: WordsHash): WordsHash => sentCopy(t, full)?.of ?? full;

/** On a page a night wrote that was never shown these sentences of the one before it. Tied to its words, and never sent. */
export const UNSEEN_META = "unseen";
/** What a night reads the page without. `at`: when it last asked. */
interface NightPage {
  readonly of: WordsHash;
  readonly at: Instant;
  /** Every sentence some part of this night was not shown. */
  readonly cut: readonly string[];
  /** Every sentence some part of it was, on this page or one it read before. */
  readonly shown: readonly string[];
}
const NIGHT = "night.page";
/** Longer than a night and its retries take. */
const NIGHT_MS = 12 * 3_600_000;

/**
 * Each sentence some night was shown my page without: when last, and to which
 * run, where that is known. It outlives the page's changes, the folder's and
 * sync's: a write that lacks one of them didn't take it out (`keptFromNight`).
 * It goes once another night is shown the page with it.
 */
const KEPT = "night.kept";
interface NotShown {
  readonly at: Instant;
  readonly run: string | null;
}
/** Longer than a night waits, where it can't be told whether this is still the same one. */
const KEPT_MS = 72 * 3_600_000;
/** So that not every reading writes. */
const AGAIN_MS = 600_000;
/** Throws when it can't be read. */
function notShown(store: Store): Readonly<Record<string, NotShown>> {
  const json = store.syncRead((t) => t.get(KEPT)) ?? undefined;
  if (json === undefined) return {};
  const v: unknown = JSON.parse(json);
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("what a night wasn't shown can't be read");
  return v as Record<string, NotShown>;
}
/** A night reads the page without `cut`, and with the rest. */
function noteNotShown(store: Store, cut: readonly string[], run: string | null): void {
  if (store.observer) return;
  let was: Readonly<Record<string, NotShown>> | null = null;
  try {
    was = notShown(store);
  } catch {
    /* begun again below */
  }
  const now = store.now();
  const old = (x: NotShown): boolean => (x.run === null || run === null ? now - x.at >= KEPT_MS : x.run !== run && now - x.at >= NIGHT_MS);
  const gone = new Set(cut);
  const next = Object.fromEntries(Object.entries(was ?? {}).filter(([k, x]) => gone.has(k) || !old(x)));
  let changed = was === null || Object.keys(next).length < Object.keys(was).length;
  for (const k of cut) {
    const x = next[k];
    if (x !== undefined && now - x.at < AGAIN_MS && (run === null || x.run === run)) continue;
    next[k] = { at: now, run: run ?? x?.run ?? null };
    changed = true;
  }
  if (changed) store.syncStep((t) => t.set(KEPT, Object.keys(next).length === 0 ? null : JSON.stringify(next)));
}

/** What is written down for a night goes with the words it is of: only the page as it stands is needed. */
export function unprintNight(t: SyncTables, stands: string): void {
  const was = t.get(NIGHT);
  if (was !== undefined && (readJson(was) as NightPage | null)?.of !== hashText(stands)) t.set(NIGHT, null);
  const json = t.get(KEPT);
  const kept = json === undefined ? null : (readJson(json) as Record<string, NotShown> | null);
  if (kept === null) return;
  const on = new Set(pageClaims(stands).map(claimKey));
  const left = Object.entries(kept).filter(([k]) => on.has(k));
  if (left.length < Object.keys(kept).length) t.set(KEPT, left.length === 0 ? null : JSON.stringify(Object.fromEntries(left)));
}

/**
 * The sentences of my page as it stands that a night writing it now wasn't shown,
 * or can't be told to have been. Throws when that can't be told. `saw`: those the
 * writer read on this very page; they count as shown unless some reading was without them.
 */
export function keptFromNight(store: Store, saw: ReadonlySet<string> = new Set()): readonly string[] {
  const id = findPageRow(store);
  const body = id === null ? undefined : store.row(id)?.body;
  if (body === undefined) return [];
  const before = notShown(store);
  const now = new Set(cutNow(store));
  return [...new Set(pageClaims(body).map(claimKey))].filter((k) => before[k] !== undefined || (now.has(k) && !saw.has(k)));
}

/** What a night that is still going on was shown last. */
function nightPage(store: Store): NightPage | null {
  const json = store.syncRead((t) => (t.on() ? t.get(NIGHT) : undefined));
  const was = typeof json !== "string" ? null : (readJson(json) as NightPage | null);
  return was !== null && Array.isArray(was.shown) && store.now() - was.at < NIGHT_MS ? was : null;
}
/** The sentences of the page `body` that no part of this night was shown, for the write that follows. */
export function nightUnseen(store: Store, body: string): readonly string[] {
  const was = nightPage(store);
  return was === null || was.of !== hashText(body) ? [] : was.cut.filter((k) => !was.shown.includes(k));
}

/** The sentences of my page that a night isn't shown: those that stay here. None with sync off. Written down, so every part of one night is shown the same. */
export function cutForNight(store: Store, run: string | null = null): readonly string[] {
  const cut = cutNow(store);
  noteNotShown(store, cut, run);
  return cut;
}

function cutNow(store: Store): readonly string[] {
  const t = store.syncRead((x) => (x.on() ? x : undefined)) ?? undefined;
  const id = findPageRow(store);
  const body = id === null ? undefined : store.row(id)?.body;
  if (t === undefined || body === undefined) return [];
  const of = hashText(body);
  const was = nightPage(store);
  const same = was?.of === of ? was : null;
  const cut = [...new Set([...(same?.cut ?? []), ...(store.foldersStay() ? heldNow(store, t, of) : [])])];
  // Written down when nothing is cut too: a folder turned off later tonight doesn't undo that it was shown.
  const shown = [...new Set([...(was?.shown ?? []), ...pageClaims(body).map(claimKey).filter((k) => !cut.includes(k))])];
  const now = store.now();
  if (!store.observer && (same === null || cut.length > same.cut.length || shown.length > same.shown.length || now - same.at >= AGAIN_MS)) store.syncStep((x) => x.set(NIGHT, JSON.stringify({ of, at: now, cut, shown } satisfies NightPage)));
  return cut;
}
function heldNow(store: Store, t: SyncTables, of: WordsHash): readonly string[] {
  const pages = new PageHistory(store);
  const sent: Sent = (full) => sentCopy(t, full);
  // What went of it is settled once it went; while it waits, its folder may have been turned off since.
  const went = t.notGone(["page.write"]).length === 0 ? sent(of) : null;
  return pages.copy(pages.last, sent).held.filter((k) => went === null || went.held.includes(k));
}

/** How many sentences of the page as it stands the others don't have, as they stay here. */
export function pageHeld(store: Store, t: SyncTables): number {
  const id = findPageRow(store);
  const full = id === null ? undefined : store.row(id)?.body;
  return full === undefined ? 0 : (sentCopy(t, hashText(full))?.held.length ?? 0);
}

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
  readonly unseen: ReadonlySet<string>;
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
function unseenOf(meta: Readonly<Record<string, unknown>>, hash: WordsHash): ReadonlySet<string> {
  const mark = meta[UNSEEN_META] as { of?: unknown; keys?: unknown } | null | undefined;
  return new Set(mark !== null && typeof mark === "object" && mark.of === hash && Array.isArray(mark.keys) ? mark.keys.filter((k): k is string => typeof k === "string") : []);
}
/** In place of a reason that may say what was left out. */
export const PLAIN_REASON = "amended";

/** My page and its versions, oldest first, and what each rests on. Read once. */
export class PageHistory {
  readonly versions: readonly PageVersion[];
  private readonly all: readonly Read[];
  private readonly store: Store;
  /** Each sentence: the versions that say it, oldest first. */
  private readonly said = new Map<string, number[]>();
  private readonly fencedFrom: number | null;
  private readonly nights = new Map<string, ReadonlySet<Ref>>();
  private readonly nightStays = new Map<number, boolean>();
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
      return { ...r, hash, arrived, aside: arrived && mark.aside === true, keys: new Set(pageClaims(r.body).map(claimKey)), trace: storedTraceOf(r.meta, r.body), unseen: unseenOf(r.meta, hash) };
    });
    this.versions = this.all;
    this.all.forEach((v, i) => {
      for (const k of v.keys) this.said.set(k, [...(this.said.get(k) ?? []), i]);
    });
    this.fencedFrom = fencedFrom(store);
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
    return this.said.get(key)?.at(-1) ?? -1;
  }

  /** Every memory a sentence of version `i` rests on. */
  restsOn(i: number, key: string, sent: Sent = NOT_SAID): ReadonlySet<Ref> {
    const on = new Set<Ref>();
    const upTo = (this.said.get(key) ?? []).filter((j) => j <= i);
    const born = upTo[0] ?? i;
    for (const j of upTo) for (const c of (this.all[j] as Read).trace?.claims ?? []) if (c.of === key) for (const x of c.cites) on.add(x);
    return on.size > 0 || !this.byNight(born) ? on : this.nightHad(born, sent);
  }

  /**
   * The night that first wrote this sentence, or -1. WHAT IT NAMED FOR IT ISN'T
   * ALL IT CAN HAVE TAKEN IT FROM: it can have read one that stays by now, its
   * folder turned off since, and said that in other words and named another. No
   * words tell, so what such a night first wrote stays as well, all of it.
   * Not for a memory saved in a folder that had long been off, by its setting: a
   * night isn't shown one, and every night of a day with such a save would stay.
   */
  private bornAt(i: number, key: string): number {
    const born = (this.said.get(key) ?? [i])[0] as number;
    return born <= i && this.byNight(born) ? born : -1;
  }
  /** `restsOn`, and all the night that first wrote it had before it. Only for whether it stays. */
  nearTo(i: number, key: string, sent: Sent): ReadonlySet<Ref> {
    const born = this.bornAt(i, key);
    return born < 0 ? this.restsOn(i, key, sent) : new Set([...this.restsOn(i, key, sent), ...this.nightHad(born, sent, true)]);
  }
  /** Of a night that names its sources. */
  private hadWhatStays(i: number, sent: Sent): boolean {
    let s = this.nightStays.get(i);
    if (s === undefined) this.nightStays.set(i, (s = [...this.nightHad(i, sent, true)].some((x) => this.staysHere(x))));
    return s;
  }

  private byNight(i: number): boolean {
    const v = this.all[i] as Read;
    const by = v.meta[PAGE_META_BY];
    return !v.arrived && (by === "writer" || by === "reflection");
  }

  /** What the night that wrote version `i` had before it, as far as it is written down. `named`: for a sentence it named sources of. */
  private nightHad(i: number, sent: Sent, named = false): ReadonlySet<Ref> {
    const key = `${String(i)} ${String(named)}`;
    const known = this.nights.get(key);
    if (known !== undefined) return known;
    const v = this.all[i] as Read;
    const cited = new Set((v.trace?.claims ?? []).flatMap((c) => c.cites));
    const day = typeof v.meta[PAGE_META_REVISED_ON] === "string" ? (v.meta[PAGE_META_REVISED_ON] as string) : localDate(v.at, this.store.zone());
    const lived = v.meta[PAGE_META_REVISED_DAY];
    const on = this.had(day, typeof lived === "number" ? lived : null, this.before(i), i, sent, v.unseen, named);
    for (const x of v.trace?.cites ?? []) if (!cited.has(x)) on.add(x);
    this.nights.set(key, on);
    return on;
  }

  /** What a night at this moment had before it: for its words that aren't the page's (`night-words.ts`). */
  hadAt(at: Instant, sent: Sent): ReadonlySet<Ref> {
    const { store } = this;
    const { day, standing } = this.nightOf(at);
    const lived = day === store.today() ? store.livedDay() : (store.dreams({ limit: 1_000_000 }).find((d) => d.date === day)?.day ?? null);
    return this.had(day, lived, standing, this.all.length, sent);
  }
  /** Two moments of one night that read the same page had the same before them. */
  nightOf(at: Instant): { readonly day: string; readonly standing: number } {
    return { day: localDate(at, this.store.zone()), standing: this.all.map((v) => !v.aside && v.at <= at).lastIndexOf(true) };
  }

  /** `b`: the page it read, or -1. `upTo`: the versions before this one may have gone. `unseen`: what it was shown that page without. */
  private had(day: string, lived: number | null, b: number, upTo: number, sent: Sent, unseen: ReadonlySet<string> = new Set(), named = false): Set<Ref> {
    const { store } = this;
    const on = new Set<Ref>();
    // A night is filed under its own date or the day it closes.
    const days = [day, addDays(day, -1)];
    for (const d of store.dreams({ limit: 1_000_000 })) if (days.includes(d.date ?? localDate(d.started_at, store.zone()))) for (const x of ids(d.shown)) on.add(x);
    for (const r of store.reflections({ limit: 1_000_000 })) if (days.includes(r.date ?? localDate(r.started_at, store.zone()))) for (const l of [r.shown, r.cites, r.share_cites]) for (const x of ids(l)) on.add(x);
    // What it opened itself, and what its session was told while awake.
    for (const x of handedAtNight(store, days)) on.add(x);
    const fenced = this.fencedFrom !== null && lived !== null && lived > this.fencedFrom;
    for (const m of store.syncRead((t) => t.db.all<{ id: string; folder: string | null; created_at: number | null }>("SELECT id, origin_scope AS folder, created_at FROM memories WHERE learned_on IN (?, ?) AND type != 'schema'", ...days)) ?? []) {
      // Saved before its folder was turned off, and that on an earlier day. One saved after says the setting's date isn't the day it was turned off.
      const off = fenced && m.folder !== null ? store.folderFencedSince(m.folder) : null;
      const shut = off !== null && m.created_at !== null && (named || m.created_at <= off) && localDate(off, store.zone()) < day;
      if (!shut) on.add(m.id);
    }
    // What of that page the others have tells them nothing new.
    const shared = b < 0 ? null : this.shared(upTo, sent);
    const nights = new Set<number>();
    if (b >= 0) for (const key of (this.all[b] as Read).keys) if (shared?.has(key) !== true && !unseen.has(key)) {
      for (const x of this.restsOn(b, key, sent)) on.add(x);
      nights.add(this.bornAt(b, key));
    }
    for (const n of nights) if (n >= 0) for (const x of this.nightHad(n, sent, true)) on.add(x);
    return on;
  }

  private staysHere(id: Ref): boolean {
    let s = this.stays.get(id);
    if (s === undefined) this.stays.set(id, (s = this.store.staying(id) !== null));
    return s;
  }

  /** The sentences the others have from versions before `i`. */
  private shared(i: number, sent: Sent): ReadonlySet<string> {
    const on = new Set<string>();
    for (let j = 0; j < i; j += 1) {
      const v = this.all[j] as Read;
      const went = sent(v.hash);
      if (went !== null && (went.of !== "" || went.erased === true)) for (const k of v.keys) if (!went.held.includes(k)) on.add(k);
    }
    return on;
  }

  /** The sentences of version `i` that stay here, as things are set now. */
  private heldOf(i: number, sent: Sent): readonly string[] {
    if (this.quiet) return [];
    const held = [...(this.all[i] as Read).keys].filter((k) => ((born) => born >= 0 && this.hadWhatStays(born, sent))(this.bornAt(i, k)) || [...this.restsOn(i, k, sent)].some((x) => this.staysHere(x)));
    if (held.length === 0) return held;
    const shared = this.shared(i, sent);
    return held.filter((k) => !shared.has(k));
  }

  /**
   * Version `i` as it goes, after what `sent` says went of the one it was
   * written over. `held`: what was held of it already, when it went. `over`: the
   * print of that earlier one, where a door wrote the page twice.
   */
  copy(i: number, sent: Sent, opts: { readonly held?: readonly string[] | undefined; readonly over?: WordsHash | null } = {}): PageCopy {
    const v = this.all[i] as Read;
    let b = this.before(i);
    if (typeof opts.over === "string") for (let j = b; j >= 0; j -= 1) if ((this.all[j] as Read).hash === opts.over) {
      b = j;
      break;
    }
    const had = b < 0 ? null : sent((this.all[b] as Read).hash);
    const stay = opts.held ?? this.heldOf(i, sent);
    const body = withoutHeld(v.body, stay);
    const prev = b < 0 ? null : (this.all[b] as Read);
    const saw = prev === null ? null : had === null ? prev.hash : had.of === "" && had.erased !== true ? null : had.of;
    const { [ARRIVED_META]: _a, [UNSEEN_META]: _u, ...meta } = v.meta;
    const cleared = clearedMarker(v.meta) !== null;
    const touched = stay.length > 0 || (had?.held.length ?? 0) > 0;
    // A night's reason is its own words on what it had before it.
    const told = cleared || (!touched && (this.quiet || !this.byNight(i) || ![...this.nightHad(i, sent)].some((x) => this.staysHere(x))));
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

/** The last lived day a night here may have been run by a build that didn't close folders to it; null when it never did or can't be told. */
function fencedFrom(store: Store): number | null {
  const closes = (v: string): boolean => {
    const [a = 0, b = 0, c = 0] = v.split("-")[0]?.split(".").map(Number) ?? [];
    return a > 0 || b > 3 || (b === 3 && c >= 42);
  };
  const log = store.buildLog();
  const older = log.map((l) => closes(l.build)).lastIndexOf(false);
  const since = log[older + 1]?.since ?? null;
  return since === null || older >= 0 ? since : since - 1;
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
  /** In the paragraph itself, its lines and marks as they are. False where the two would then read as other sentences than they are. */
  const beside = (p: Item, i: number, after: 0 | 1, s: string): boolean => {
    const text = p.lines.join("\n");
    const n = p.sentences[i] as string;
    const found = text.indexOf(n);
    const sentences = [...p.sentences.slice(0, i + after), s, ...p.sentences.slice(i + after)];
    const at = after === 1 ? found + n.length : found;
    const next = found < 0 || text.indexOf(n, found + 1) >= 0 ? `${leadOf(p)}${sentences.join(" ")}` : after === 1 ? `${text.slice(0, at)} ${s}${text.slice(at)}` : `${text.slice(0, at)}${s} ${text.slice(at)}`;
    const reads = pageClaims(next);
    if (reads.length !== sentences.length || reads.some((r, k) => claimKey(r) !== claimKey(sentences[k] as string))) return false;
    p.lines = next.split("\n");
    p.sentences = sentences;
    return true;
  };
  /** The last place of the part a heading begins. */
  const endOf = (i: number): number => {
    let j = i + 1;
    while (j < to.length && (to[j] as Item).is !== "heading") j += 1;
    while (j - 1 > i && isBlank(to[j - 1] as Item)) j -= 1;
    return j - 1;
  };
  const placeOf = (y: Item): number => to.findIndex((z) => y.sentences.some((n) => z.sentences.some((m) => claimKey(m) === claimKey(n))));
  const named = (l: readonly Item[], y: Item): Item[] => l.filter((z) => z.is === "heading" && headingKey(z) === headingKey(y));
  /** It stood over nothing but what was held, so the page came without it. */
  const cameOff = (y: Item): boolean => {
    const part = from.slice(from.indexOf(y) + 1);
    const end = part.findIndex((z) => z.is === "heading");
    if (end >= 0 && levelOf(part[end] as Item) > levelOf(y)) return false;
    const under = (end < 0 ? part : part.slice(0, end)).filter((z) => !isBlank(z));
    return under.length > 0 && under.every((z) => z.is === "block" && z.sentences.length > 0 && z.sentences.every((n) => back.has(claimKey(n))));
  };
  const putBack = new Map<Item, Item>();
  /** Of two headings with one name, the same one of them. */
  const headingAt = (y: Item): number => {
    const again = putBack.get(y);
    if (again !== undefined) return to.indexOf(again);
    const old = named(to, y).filter((z) => ![...putBack.values()].includes(z));
    const off = named(from, y).filter(cameOff);
    const stayed = named(from, y).filter((z) => !off.includes(z));
    // One that came off may have been written again since.
    const at = off.includes(y) ? old[stayed.length + off.indexOf(y)] : (old[stayed.indexOf(y)] ?? old.at(-1));
    return at === undefined ? -1 : to.indexOf(at);
  };
  const first = (l: readonly number[]): number | undefined => l.find((p) => p >= 0);

  from.forEach((x, i) => {
    x.sentences.forEach((s, k) => {
      if (!back.has(claimKey(s)) || at(claimKey(s)) !== null) return;
      // Beside its neighbour in the same paragraph, nearest first.
      const near = [...x.sentences.slice(0, k).reverse().map((n) => [n, 1] as const), ...x.sentences.slice(k + 1).map((n) => [n, 0] as const)];
      for (const [n, after] of near) {
        const p = at(claimKey(n));
        if (p === null) continue;
        if (!beside(p[0], p[1], after, s)) put(after === 1 ? to.indexOf(p[0]) : to.indexOf(p[0]) - 1, x, s);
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
        const again: Item = { is: "heading", lines: [...over.lines], sentences: [] };
        putBack.set(over, again);
        to.splice(next, 0, ...(next > 0 && !isBlank(to[next - 1] as Item) ? [blank()] : []), again, ...(next < to.length ? [blank()] : []));
      }
      // Nothing that stood beside it is left: as many paragraphs down as it was, so that it doesn't sink to the end night after night.
      const above = from.slice(head + 1, i).filter((y) => y.is === "block").length;
      const h = headingAt(over);
      const here = to.slice(h + 1, endOf(h) + 1).flatMap((y, n) => (y.is === "block" ? [h + 1 + n] : []));
      put(above === 0 && here.length > 0 ? h : (here[Math.min(above, here.length) - 1] ?? endOf(h)), x, s);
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
  const pages = pagesOf(store);
  if (pages === null) return [];
  return [...new Set(lines.flatMap((l) => pageClaims(l).map(claimKey)).flatMap((k) => ((i) => (i < 0 ? [] : [...pages.nearTo(i, k, sentBy(store))]))(pages.saying(k))))];
}

/** What a night at this moment had before it. Nothing, where nothing stays. */
export function nightHadAt(store: Store, at: Instant): ReadonlySet<Ref> {
  return pagesOf(store)?.hadAt(at, sentBy(store)) ?? new Set();
}
export const sentBy = (store: Store): Sent => (full) => store.syncRead((t) => sentCopy(t, full)) ?? null;

export function pagesOf(store: Store): PageHistory | null {
  if (!store.foldersStay()) return null;
  const page = findPageRow(store);
  const of = page === null ? store.today() : `${store.today()} ${String(store.row(page)?.version_count ?? store.versions(page).length)} ${store.row(page)?.content_hash ?? ""}`;
  let known = READ.get(store);
  if (known?.of !== of) READ.set(store, (known = { of, pages: new PageHistory(store) }));
  return known.pages;
}
