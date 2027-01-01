/**
 * WHAT ELSE ON THE ACCOUNT STILL SAYS AN ERASED MEMORY'S WORDS (builder E,
 * 2027-01-01). The log never forgets by itself: an entry that carries the
 * memory names it and is emptied with it, but one that only quotes it (a page
 * of mine, a chapter, a handoff, an older wording of another memory, a feeling
 * copied onto a later one) names itself. So after an erase the log is read
 * once, and what quotes it is emptied too.
 *
 * NOTHING IS LOST BY THAT: an emptied entry's memory is sent again as it stands
 * now, which no longer says it, without the earlier wordings that do. One that
 * still says it here keeps its entry: it is a memory of its own, and the
 * delete's answer named it. My page is the same until it is next written, and
 * the log is then searched again.
 *
 * EVERY COMPUTER SEARCHES after its own erase: one that hadn't heard may have
 * sent something that quotes it after another had searched.
 *
 * THE WORDS ARE GONE BY THEN, and there may be no line to the account when they
 * go. So what is kept for the search is a print of each six words in a row (and
 * of the title), made with a salt of its own, in `sync_state` and nowhere else.
 * It goes when the search is done.
 */
import { createHash, randomBytes } from "node:crypto";

import { readSelfPage } from "../self/page.js";
import { HANDOFF_ROLE } from "../handoff/index.js";
import { DELETE_KEY, keysUnder, namesOf } from "./delete-state.js";
import { asWritten } from "./as-written.js";
import { draftsOf } from "./merge/rows.js";
import { newActionId, recorderOver } from "./record.js";
import { blanked, readJson } from "./tables.js";
import type { AccountLog } from "./log.js";
import type { AnyAction, ActionDraft, ActionId, Ref } from "./types.js";
import type { Store } from "../store/index.js";

/** As long a run as the erase of a night's journal goes by (`owner-op-seam.ts#quotes`). */
const RUN = 6;
/** A whole title or text shorter than a run, when it is long enough to be this one's own. */
const SHORT = { words: 3, chars: 15 };
const PAGE_ENTRIES = 200;
const NO_PAGE = -1;

/** What is kept of one erased memory until the log has been searched. */
interface Kept {
  readonly names: readonly Ref[];
  /** By how many words each print is of. */
  readonly runs: Readonly<Record<string, readonly string[]>>;
  /** Searched, and something has to change before it is searched again: my page is written, or a delete on its 24 hours ends. */
  readonly until?: { readonly page: number | null; readonly holds: readonly Ref[] };
}

const wordsIn = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
const print = (salt: string, run: readonly string[]): string => createHash("sha256").update(`${salt}\n${run.join(" ")}`).digest("hex").slice(0, 12);

/**
 * KEEP WHAT THE SEARCH NEEDS, in the write that records the erase: the words
 * are still here then. Everything the memory said, its earlier wordings and the
 * words about its feelings. Nothing is kept where sync was never on; where it
 * was and is off now, the log may still have them, for when it is on again.
 */
export function keepPrints(store: Store, ids: readonly Ref[]): void {
  store.syncStep((t) => {
    if (t.computer() === null) return;
    const salt = t.get(DELETE_KEY.SALT) ?? randomBytes(12).toString("hex");
    t.set(DELETE_KEY.SALT, salt);
    for (const id of ids) t.set(`${DELETE_KEY.QUOTED}${id}`, JSON.stringify({ names: namesOf(store, id), runs: printsOf(store, id, salt) } satisfies Kept));
  });
}

function printsOf(store: Store, id: Ref, salt: string): Kept["runs"] {
  const doc = store.heldProse(id) ?? store.row(id);
  const runs = new Map<number, Set<string>>();
  // A handoff's title is its folder's, and every other handoff there has it.
  const titled = store.row(id)?.type !== "schema" || store.readProse(id).meta["role"] !== HANDOFF_ROLE;
  const texts = [titled ? doc?.title : null, doc?.body, ...store.versions(id).flatMap((v) => [titled ? v.title : null, v.body]), ...store.feelingsFor(id).map((f) => f.carried_by)];
  for (const t of texts) {
    const w = wordsIn(t ?? "");
    const n = Math.min(w.length, RUN);
    if (n < RUN && (n < SHORT.words || (t ?? "").trim().length < SHORT.chars)) continue;
    const into = runs.get(n) ?? new Set();
    for (let i = 0; i + n <= w.length; i += 1) into.add(print(salt, w.slice(i, i + n)));
    runs.set(n, into);
  }
  return Object.fromEntries([...runs].map(([n, s]) => [n, [...s]]));
}

/** Records of a delete: ids, and nothing that could quote. */
const DELETES: ReadonlySet<string> = new Set(["hold", "release", "erase", "delete.found"]);
/** A memory and what was written about it in passing, sent again without that: only the last of its kind for one memory counts. */
const ONLY_A_REASON: ReadonlySet<string> = new Set(["settle", "settle.undo", "supersede", "supersede.undo", "archive", "mark.about", "mark.core", "handoff.retire"]);
const TAKEN_OUT = "(taken out with a deleted memory)";

const isRow = (x: unknown): x is Ref => typeof x === "string" && /^(?:mem|epi|sch)_/.test(x);

/** Goes through entries and says which to empty, and what to send again for them. */
class Sieve {
  private readonly gone: ActionId[] = [];
  private readonly pages: ActionId[] = [];
  private lastPage: ActionId | null = null;
  /** My page as it stands says it too. */
  page = false;
  /** Memories on their 24 hours here whose entries say it: whether they come back decides. */
  readonly holds = new Set<Ref>();
  private readonly store: Store;
  private readonly computer: string;
  private readonly salt: string;
  private readonly names: ReadonlySet<Ref>;
  private readonly runs: readonly (readonly [number, ReadonlySet<string>])[];
  private readonly now = new Map<Ref, readonly ActionDraft[] | null>();
  private readonly again = new Set<Ref>();
  private readonly reasons: { readonly of: string; readonly id: ActionId; readonly draft: ActionDraft }[] = [];
  private readonly last = new Map<string, ActionId>();
  private readonly pageBody: string | null;

  constructor(store: Store, computer: string, salt: string, kept: readonly Kept[]) {
    this.store = store;
    this.computer = computer;
    this.salt = salt;
    this.names = new Set(kept.flatMap((k) => k.names));
    const runs = new Map<number, Set<string>>();
    for (const k of kept) for (const [n, prints] of Object.entries(k.runs)) for (const p of prints) runs.set(Number(n), (runs.get(Number(n)) ?? new Set()).add(p));
    this.runs = [...runs];
    this.pageBody = readSelfPage(store)?.body ?? null;
  }

  /** The prints found in any text of `value`. */
  private said(value: unknown): Set<string> {
    const out = new Set<string>();
    const walk = (v: unknown): void => {
      if (typeof v === "string") {
        if (v.length < SHORT.chars) return;
        const w = wordsIn(v);
        for (const [n, prints] of this.runs) {
          for (let i = 0; i + n <= w.length; i += 1) {
            const p = print(this.salt, w.slice(i, i + n));
            if (prints.has(p)) out.add(p);
          }
        }
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(value);
    return out;
  }

  take(a: AnyAction | null): void {
    if (a === null || typeof a !== "object" || a.payload === null || typeof a.payload !== "object" || DELETES.has(a.kind)) return;
    const p = a.payload as Readonly<Record<string, unknown>>;
    if (a.kind === "page.write") this.lastPage = a.id;
    const of = `${a.kind.replace(/\.undo$/, "")} ${String(p["pair"] ?? p["old"] ?? p["id"] ?? "")}`;
    if (ONLY_A_REASON.has(a.kind)) this.last.set(of, a.id);
    const found = this.said(p);
    // A night that was shown it is taken out whole, as its journal here is (`owner-op-seam.ts#redactDreamJournals`).
    const night = a.kind === "night" || a.kind === "reflection";
    if (night && ["shown", "cites", "shareCites"].some((k) => Array.isArray(p[k]) && (p[k] as unknown[]).some((x) => this.names.has(String(x))))) found.add("shown");
    if (found.size === 0) return;
    if (a.kind === "page.write") {
      // The last one stands, and so does the one that is my page here.
      if (this.pageBody !== null && p["body"] === this.pageBody) this.page = true;
      else this.pages.push(a.id);
      return;
    }
    if (ONLY_A_REASON.has(a.kind)) {
      const clean = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, (k === "reason" || k === "why") && this.said(v).size > 0 ? TAKEN_OUT : v]));
      this.reasons.push({ of, id: a.id, draft: { kind: a.kind, at: a.at, payload: clean } as unknown as ActionDraft });
      this.gone.push(a.id);
      return;
    }
    const memory = (p["memory"] as { id?: unknown } | undefined)?.id ?? p["id"];
    if (night || !isRow(memory)) {
      this.gone.push(a.id);
      return;
    }
    const id = this.store.syncRead((t) => t.here(memory)) ?? memory;
    if (this.store.isHeld(id)) {
      this.holds.add(id);
      return;
    }
    const now = this.standing(id);
    // Not here, or not this computer's to send: one that has it searches too.
    if (now === null) {
      if (this.store.isErased(id)) this.gone.push(a.id);
      return;
    }
    const still = this.said(now.map((d) => d.payload));
    if ([...found].every((x) => still.has(x))) return;
    this.again.add(id);
    this.gone.push(a.id);
  }

  /** A memory as it stands, as what would be sent: without the earlier wordings that say it. */
  private standing(id: Ref): readonly ActionDraft[] | null {
    const had = this.now.get(id);
    if (had !== undefined) return had;
    const row = this.store.row(id);
    let drafts: readonly ActionDraft[] = row === undefined || row.body === "" ? [] : draftsOf(this.store, id, { computer: this.computer });
    if (drafts.length === 0 && row !== undefined && row.body !== "" && row.type !== "schema") {
      // The librarian here put it away, and that stays here: everywhere else it stands.
      const memory = asWritten(this.store, id);
      if (memory !== null) drafts = [{ kind: "save", ...(row.created_at === null ? {} : { at: row.created_at }), payload: { memory } }];
    }
    const now = drafts.length === 0 ? null : drafts.map((d) => this.without(d));
    this.now.set(id, now);
    return now;
  }

  private without(d: ActionDraft): ActionDraft {
    if (d.kind === "handoff.write") return d.payload.rewrite === null || this.said(d.payload.rewrite).size === 0 ? d : { ...d, payload: { ...d.payload, rewrite: null } };
    if ((d.kind !== "save" && d.kind !== "card.save") || d.payload.earlier === undefined) return d;
    return { ...d, payload: { ...d.payload, earlier: d.payload.earlier.filter((v) => this.said(v).size === 0) } } as ActionDraft;
  }

  /** After the last entry. */
  get empty(): readonly ActionId[] {
    if (this.pages.includes(this.lastPage ?? "")) this.page = true;
    return [...this.gone, ...this.pages.filter((p) => p !== this.lastPage)];
  }

  /** What to send for the ones to be emptied, under ids of their own: the merge's may be the ones just emptied. */
  drafts(): ActionDraft[] {
    const fresh = newActionId().slice(4, 12);
    const memories = [...this.again].flatMap((id) => this.standing(id) ?? []).map((d): ActionDraft => ({ ...d, id: d.id === undefined ? newActionId() : d.id.replace(/^(mrg_cmp_[A-Za-z0-9-]+_[a-z]+_)/, `$1${fresh}-`) }));
    return [...memories, ...this.reasons.filter((r) => this.last.get(r.of) === r.id).map((r) => r.draft)];
  }
}

interface Search {
  readonly salt: string;
  readonly computer: string;
  readonly kept: readonly { readonly ref: Ref; readonly value: string; readonly kept: Kept }[];
}

/** What is to be searched for now. Null: nothing. */
function toSearch(store: Store): Search | null {
  const all = store.syncRead((t) => ({ salt: t.get(DELETE_KEY.SALT), computer: t.computer(), kept: keysUnder(t, DELETE_KEY.QUOTED) })) ?? null;
  if (all === null || all.salt === undefined || all.computer === null || all.kept.length === 0) return null;
  const page = readSelfPage(store)?.version ?? null;
  const kept = all.kept
    .map(({ ref, value }) => ({ ref, value, kept: JSON.parse(value) as Kept }))
    .filter(({ kept: { until } }) => until === undefined || (until.page !== null && until.page !== (page ?? NO_PAGE)) || until.holds.some((h) => !store.isHeld(h)));
  return kept.length === 0 ? null : { salt: all.salt, computer: all.computer, kept };
}

/** WHAT THIS COMPUTER KEEPS TO SEND OR HAS SET ASIDE, emptied of it, with no line to the account needed. */
export function emptyQuotedHere(store: Store): number {
  const search = toSearch(store);
  if (search === null || store.observer) return 0;
  return store.syncStep((t) => {
    const sieve = new Sieve(store, search.computer, search.salt, search.kept.map((k) => k.kept));
    for (const table of ["sync_queue", "sync_aside"] as const) for (const r of t.db.all<{ action: string }>(`SELECT action FROM ${table} WHERE blanked_at IS NULL`)) sieve.take((readJson(r.action) as AnyAction | undefined) ?? null);
    const recorder = recorderOver(t, () => store.now());
    for (const d of sieve.drafts()) recorder.record(d);
    const empty = sieve.empty;
    for (const id of empty) {
      for (const table of ["sync_queue", "sync_aside"] as const) {
        const row = t.db.get<{ action: string }>(`SELECT action FROM ${table} WHERE action_id = ?`, id);
        if (row === undefined) continue;
        const a = readJson(row.action);
        t.db.run(`UPDATE ${table} SET action = ?, blanked_at = ?${table === "sync_queue" ? ", rev = rev + 1" : ""} WHERE action_id = ?`, a === undefined || a === null ? "{}" : JSON.stringify(blanked(a as AnyAction)), store.now(), id);
      }
    }
    if (empty.length > 0) t.set(DELETE_KEY.RECLAIM, "1");
    return empty.length;
  });
}

/** THE ACCOUNT'S LOG, read once from its beginning. What stands for the emptied ones is queued before they are emptied, so a cut in between loses nothing. */
export async function emptyQuoted(store: Store, log: AccountLog, at: string): Promise<number> {
  emptyQuotedHere(store);
  const search = toSearch(store);
  if (search === null || store.observer) return 0;
  const sieve = new Sieve(store, search.computer, search.salt, search.kept.map((k) => k.kept));
  for (let after = 0; ; ) {
    const page = await log.read(at, after, PAGE_ENTRIES);
    if (!page.ok) return 0;
    for (const e of page.entries) sieve.take(e.action as AnyAction | null);
    if (!page.more) break;
    after = page.through;
  }
  const drafts = sieve.drafts();
  if (drafts.length > 0) store.withAction(() => undefined, () => drafts);
  const empty = sieve.empty;
  let n = 0;
  for (let i = 0; i < empty.length; i += 500) {
    const r = await log.blank(at, [], empty.slice(i, i + 500));
    if (!r.ok) return n;
    n += r.blanked;
  }
  store.syncStep((t) => {
    const until = sieve.page || sieve.holds.size > 0 ? { page: sieve.page ? (readSelfPage(store)?.version ?? NO_PAGE) : null, holds: [...sieve.holds] } : null;
    // One kept anew while this was reading is searched for next time.
    for (const k of search.kept) if (t.get(`${DELETE_KEY.QUOTED}${k.ref}`) === k.value) t.set(`${DELETE_KEY.QUOTED}${k.ref}`, until === null ? null : JSON.stringify({ ...k.kept, until }));
    if (keysUnder(t, DELETE_KEY.QUOTED).length === 0) t.set(DELETE_KEY.SALT, null);
  });
  return n;
}
