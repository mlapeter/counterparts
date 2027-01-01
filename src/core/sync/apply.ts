/**
 * THE ONE WAY IN for what another computer did. A page of the log comes here,
 * and each entry goes to its kind's handler (`handlers/`), in one transaction
 * with the cursor: a cut leaves the page not applied and the cursor where it
 * was, and it is read again.
 *
 * WHAT HAPPENS TO AN ENTRY, in this order, whatever its kind:
 *
 *   already   its id was applied here, made here, or is being kept: nothing
 *   aside     it can't be read, or it is newer than this build
 *   blank     its words were erased: its id is noted
 *   moot      what it changes, or any memory whose words it carries, was erased
 *             here: its id is noted and nothing of it is kept, whatever its kind
 *   waiting   what it changes isn't here yet, or is on a delete's 24 hours
 *   applied   the handler did it, in a savepoint of its own
 *   aside     the handler threw or said no: its savepoint is undone
 *
 * ONE ENTRY NEVER STOPS THE ONES AFTER IT, and the cursor moves past it. The
 * exception is a fault that isn't the entry's (a locked or a full disk, a store
 * standing down): that stops the page, nothing of it lands, and it is read
 * again later. Setting a good action aside for a full disk would lose it.
 *
 * WHILE THIS RUNS NOTHING IS RECORDED (`Store#syncStep` with `applying`), so
 * what arrives is never sent back as if this computer had done it.
 */
import { HANDLERS } from "./handlers/index.js";
import { isActionKind, payloadFault, readEnvelope } from "./kinds.js";
import { nightCame } from "./night-door.js";
import { readJson } from "./tables.js";
import { ENTRY_FORMAT } from "./types.js";
import { isLocked } from "../store/db.js";
import { runningBuild } from "../store/operational.js";
import { StoreError } from "../store/errors.js";
import type { LogPage } from "./log.js";
import type { AsideRow, SyncTables } from "./tables.js";
import type { Action, ActionId, ActionKind, AnyAction, Instant, Payloads, Ref } from "./types.js";
import type { Store } from "../store/index.js";

// ── what a handler is ───────────────────────────────────────────────────────

export interface ApplyContext<K extends ActionKind> {
  readonly store: Store;
  readonly tables: SyncTables;
  readonly action: Action<K>;
  readonly payload: Payloads[K];
  /** Its number in the log and when the account took it; null when there is none. */
  readonly seq: number | null;
  readonly receivedAt: Instant | null;
  /** What another computer's id is called here (`sync_same`). Every id in a payload goes through it. */
  here(id: Ref): Ref;
  /** Of the ids it needs, past the first: those erased here. Usually none. */
  readonly gone: readonly Ref[];
}

export type Outcome =
  /** `already`: this store held the effect under other ids, or it changes nothing. Both are finished. */
  | { readonly is: "applied" | "already"; readonly clash?: { readonly what: string; readonly stands?: Ref | null; readonly other?: Ref | null } }
  /** For a reason the envelope's `needs` couldn't say. Tried again each time something lands. */
  | { readonly is: "waiting"; readonly reason: string }
  /** `retry`: a newer build may manage it. */
  | { readonly is: "aside"; readonly reason: string; readonly retry: boolean };

/** One kind's handler. Synchronous: it runs inside a transaction. Reasons are short codes, never words from the payload. */
export type Handler<K extends ActionKind> = (ctx: ApplyContext<K>) => Outcome;
export type Handlers = { readonly [K in ActionKind]: Handler<K> };

// ── what a page comes to ────────────────────────────────────────────────────

export type Became = "applied" | "already" | "blank" | "moot" | "waiting" | "aside";

export interface ApplyReport {
  readonly ok: true;
  readonly cursor: number;
  readonly counts: Readonly<Record<Became, number>>;
  /** Entries kept from before that landed now. */
  readonly landed: readonly ActionId[];
}

export type ApplyRefusal = {
  readonly ok: false;
  /**
   * `off`: sync isn't on. `stands-down`: a read-only session, which neither
   * sends nor applies. `other-log`: the page is not from the log this store
   * follows. `gap`: it starts past the cursor.
   */
  readonly reason: "off" | "stands-down" | "other-log" | "gap";
};

export interface ApplyOptions {
  /** Tests only: some handlers of their own. */
  readonly handlers?: Partial<Handlers>;
}

/** Apply one page. */
export function applyIncoming(store: Store, page: LogPage, opts: ApplyOptions = {}): ApplyReport | ApplyRefusal {
  if (store.observer) return { ok: false, reason: "stands-down" };
  return store.syncStep((tables): ApplyReport | ApplyRefusal => {
    if (!tables.on()) return { ok: false, reason: "off" };
    if (tables.log() !== page.log) return { ok: false, reason: "other-log" };
    if (page.after > tables.cursor()) return { ok: false, reason: "gap" };
    const run = new Run(store, tables, opts);
    for (const e of page.entries) run.take(e.action, e.seq, e.receivedAt, `unread_${page.log}_${String(e.seq)}`);
    tables.moveCursor(page.through);
    return { ok: true, cursor: tables.cursor(), counts: run.counts, landed: run.landed };
  }, { applying: true });
}

/**
 * TRY WHAT WAS SET ASIDE AGAIN: after an update, each entry worth it once per
 * build (`again`: all of them now), oldest first. And whatever waited.
 */
export function retryAside(store: Store, opts: ApplyOptions & { readonly again?: boolean } = {}): readonly ActionId[] {
  if (store.observer) return [];
  return store.syncStep((tables) => {
    if (!tables.on()) return [];
    const run = new Run(store, tables, opts);
    for (const row of tables.aside()) if (row.retry === 1 && (opts.again === true || row.build !== runningBuild())) run.again(row);
    run.settle();
    return run.landed;
  }, { applying: true });
}

// ── the work ────────────────────────────────────────────────────────────────

class Run {
  readonly counts: Record<Became, number> = { applied: 0, already: 0, blank: 0, moot: 0, waiting: 0, aside: 0 };
  readonly landed: ActionId[] = [];
  private readonly store: Store;
  private readonly tables: SyncTables;
  private readonly handlers: Handlers;

  constructor(store: Store, tables: SyncTables, opts: ApplyOptions) {
    this.store = store;
    this.tables = tables;
    this.handlers = { ...HANDLERS, ...opts.handlers };
  }

  take(raw: unknown, seq: number, receivedAt: Instant, unreadable: ActionId): void {
    const read = readEnvelope(raw);
    if (!read.ok) {
      // No id to know it by, so it is known by its place.
      if (this.tables.seen(unreadable)) this.counts.already += 1;
      // None of it is kept: nothing says whose words it carries, so an erase could never find them.
      else this.keep(unreadable, null, { is: "aside", reason: `unreadable:${read.why}`, retry: false }, seq, receivedAt);
      return;
    }
    const a = read.action;
    if (a.night !== undefined) nightCame(this.tables, a.night, a.computer);
    // Read once with its words gone, and here again with them: the account sends its own rows again to who came after
    // the words in its log ran out, some under the ids they had.
    if (a.payload !== null) this.tables.db.run("DELETE FROM sync_applied WHERE action_id = ? AND outcome = 'blank'", a.id);
    if (this.tables.seen(a.id)) {
      this.counts.already += 1;
      return;
    }
    const was = this.one(a, seq, receivedAt);
    if (was === "applied" || was === "already") this.settle();
  }

  /** One kept row, tried again. True when it is done with. */
  again(row: AsideRow): boolean {
    const a = readJson(row.action);
    if (a === null || !readEnvelope(a).ok) return false;
    const was = this.one(a, row.seq, row.received_at);
    if (was === "waiting" || was === "aside") return false;
    this.tables.letGo(row.action_id);
    this.landed.push(row.action_id);
    return true;
  }

  /** What waited and needn't any more, oldest first, until nothing else lands. Before the entry after the one it waited for. */
  settle(): void {
    for (let moved = true; moved; ) {
      moved = false;
      for (const row of this.tables.waiting()) if (this.ready(row) && this.again(row)) moved = true;
    }
  }

  /** Cheap, asked before a try, so that waiting costs no savepoint and counts nothing. */
  private ready(row: AsideRow): boolean {
    const a = readJson(row.action);
    return a !== null && Array.isArray(a.needs) && a.needs.every((r) => !["absent", "held"].includes(presence(this.store, this.tables, r)));
  }

  private one(a: AnyAction, seq: number | null, receivedAt: Instant | null): Became {
    const out = this.decide(a, seq, receivedAt);
    if (out === "blank" || out === "moot") {
      this.tables.markApplied(a.id, seq, this.store.now(), out);
      this.counts[out] += 1;
      return out;
    }
    if (out.is === "waiting" || out.is === "aside") {
      this.keep(a.id, a, out, seq, receivedAt);
      return out.is;
    }
    this.tables.markApplied(a.id, seq, this.store.now(), out.is);
    if (out.clash !== undefined) this.tables.clash({ action: a.id, at: this.store.now(), ...out.clash });
    this.counts[out.is] += 1;
    return out.is;
  }

  private decide(a: AnyAction, seq: number | null, receivedAt: Instant | null): Outcome | "blank" | "moot" {
    // First, whatever else is wrong with it: an entry kept aside would bring an erased memory's words back.
    if (a.payload !== null && a.words.some((r) => presence(this.store, this.tables, r) === "gone")) return "moot";
    if (a.format > ENTRY_FORMAT) return { is: "aside", reason: "newer-format", retry: true };
    if (!isActionKind(a.kind)) return { is: "aside", reason: "unknown-kind", retry: true };
    if (a.payload === null) return "blank";
    const fault = payloadFault(a.kind, a.payload);
    if (fault !== null) return { is: "aside", reason: `payload:${fault}`, retry: true };
    const found = a.needs.map((r) => presence(this.store, this.tables, r));
    // What it is about was erased here: delete beats edit, in either order.
    if (found[0] === "gone") return "moot";
    if (found.includes("absent")) return { is: "waiting", reason: "not-here-yet" };
    if (found.includes("held")) return { is: "waiting", reason: "on-a-delete" };
    return this.handle(a as Action, seq, receivedAt, a.needs.filter((_, i) => found[i] === "gone"));
  }

  private handle<K extends ActionKind>(action: Action<K>, seq: number | null, receivedAt: Instant | null, gone: readonly Ref[]): Outcome {
    const handler = this.handlers[action.kind as K];
    const { store, tables } = this;
    let said: Outcome | null = null;
    try {
      // A savepoint: one that says no after writing something leaves nothing behind either.
      store.syncStep(() => {
        said = handler({ store, tables, action, payload: action.payload as Payloads[K], seq, receivedAt, here: (id) => tables.here(id), gone });
        if (said.is === "waiting" || said.is === "aside") throw new SaidNo();
      }, { applying: true });
    } catch (err) {
      if (err instanceof SaidNo && said !== null) return said;
      if (notTheEntrys(err)) throw err;
      return { is: "aside", reason: `threw:${err instanceof StoreError ? err.code : (err as Error).name}`, retry: true };
    }
    return said ?? { is: "aside", reason: "threw:nothing-said", retry: true };
  }

  private keep(id: ActionId, action: unknown, out: Extract<Outcome, { is: "waiting" | "aside" }>, seq: number | null, receivedAt: Instant | null): void {
    this.tables.keep({ id, action, state: out.is, reason: out.reason, retry: out.is === "aside" && out.retry, seq, receivedAt, at: this.store.now(), build: runningBuild() });
    this.counts[out.is] += 1;
  }
}

class SaidNo extends Error {}

/** A fault of the disk, the lock or the store's own stance, not of what the entry says. */
function notTheEntrys(err: unknown): boolean {
  if (err instanceof StoreError) return err.code === "OBSERVER_REFUSED" || err.code === "SCHEMA_AHEAD";
  if (isLocked(err)) return true;
  const e = err as { code?: unknown; errcode?: unknown };
  const primary = typeof e.errcode === "number" ? e.errcode & 0xff : null;
  // SQLITE_READONLY, IOERR, CORRUPT, FULL, CANTOPEN, NOTADB.
  if (primary !== null && [8, 10, 11, 13, 14, 26].includes(primary)) return true;
  return typeof e.code === "string" && /^SQLITE_(?:READONLY|IOERR|CORRUPT|FULL|CANTOPEN|NOTADB)/.test(e.code);
}

/** Where an id stands on this computer. `held`: on a delete's 24 hours. `gone`: erased. */
export function presence(store: Store, tables: SyncTables, ref: Ref): "here" | "absent" | "held" | "gone" {
  const id = tables.here(ref);
  const there = (found: unknown): "here" | "absent" => (found === undefined ? "absent" : "here");
  if (id.startsWith("drm_")) return there(store.dream(id));
  if (id.startsWith("rfl_")) return there(store.reflection(id));
  if (id.startsWith("ctr_")) return there(store.contradiction(id));
  // The removal record answers before the row: an erase for a memory that never got here bars its id.
  if (store.holdState(id) !== null) return "held";
  if (store.isErased(id)) return "gone";
  return there(store.row(id));
}
