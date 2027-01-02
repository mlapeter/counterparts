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
import { REDACTED_REFLECTION } from "../store/reflection-words.js";
import { noteNightTold, othersHaveIt } from "./delete-state.js";
import { settledOverDeleted } from "./deletes.js";
import { HANDLERS } from "./handlers/index.js";
import { aboutOfRow } from "./handlers/about.js";
import { folderOf } from "./handlers/birth.js";
import { CARRIED, NO_FOLDER, asCarried, dropWrites } from "./handlers/handoffs.js";
import { askWhichIsRight } from "./handlers/two-kept.js";
import { ownCame } from "./handlers/words.js";
import { idsIn, isActionKind, payloadFault, readEnvelope, reasonCutFor } from "./kinds.js";
import { nightCame } from "./night-door.js";
import { mergeActionId } from "./record.js";
import { withDaysKept } from "./merge/rows.js";
import { ROW, STATE, readJson } from "./tables.js";
import { asksOf, onAccount } from "./delete-state.js";
import { saysAllOf } from "./merge/says-all.js";
import { coreRowId } from "./merge/rows.js";
import { momentOf, nameOf } from "./named.js";
import { isNotHere } from "./starters.js";
import { ENTRY_FORMAT } from "./types.js";
import { KINDS_PAST_FULL } from "./wire.js";
import { journalFilesFor, noteJournalCopy, syncJournalCopy } from "../self/journal-file.js";
import { isLocked } from "../store/db.js";
import { runningBuild } from "../store/operational.js";
import { StoreError } from "../store/errors.js";
import type { LogPage } from "./log.js";
import type { AsideRow, SyncTables } from "./tables.js";
import type { Action, ActionId, ActionKind, AnyAction, Instant, Payloads, Ref } from "./types.js";
import type { Store } from "../store/index.js";

// ── how much may wait, and how much one call does about it ──────────────────

/** Entries that wait. Past it one is kept all the same (`OVERFLOW`), and lands when what it needs does; only the look at each page's end passes it over. */
export const MAX_WAITING = 2_000;
export const OVERFLOW = "too-many-waiting";
/** One call's: entries that waited and land, and looks at ones that may. What is left is said (`more`) and goes on in the next, so that nobody else stands still meanwhile. */
export const MAX_LANDED = 500;
const MAX_LOOKS = 5_000;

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
  | { readonly is: "applied" | "already"; /** Kept with it in `sync_applied`, in place of `is`. */ readonly why?: string; readonly clash?: { readonly what: string; readonly stands?: Ref | null; readonly other?: Ref | null } }
  /** For a reason the envelope's `needs` couldn't say. Tried again each time something lands. `on`: kept as needing these, so that it lands in the log's order with what else waits for them, and is finished with when they are erased. */
  | { readonly is: "waiting"; readonly reason: string; readonly on?: readonly Ref[] }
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
  /** Entries that waited may be left that can land: `retryAside`, until it lands none. */
  readonly more: boolean;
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
  return withChapterFiles(store, () => store.syncStep((tables): ApplyReport | ApplyRefusal => {
    if (!tables.on()) return { ok: false, reason: "off" };
    if (tables.log() !== page.log) return { ok: false, reason: "other-log" };
    if (page.after > tables.cursor()) return { ok: false, reason: "gap" };
    const run = new Run(store, tables, opts);
    for (const e of page.entries) run.take(e.action, e.seq, e.receivedAt, `unread_${page.log}_${String(e.seq)}`);
    run.look();
    askWhichIsRight(store, tables);
    tables.moveCursor(page.through);
    return { ok: true, cursor: tables.cursor(), counts: run.counts, landed: run.landed, more: run.spent() };
  }, { applying: true }));
}

/**
 * TRY WHAT WAS SET ASIDE AGAIN: after an update, each entry worth it once per
 * build (`again`: all of them now), oldest first. And whatever waited, at
 * most `MAX_LANDED` of it: the caller asks again until none lands.
 */
export function retryAside(store: Store, opts: ApplyOptions & { readonly again?: boolean } = {}): readonly ActionId[] {
  if (store.observer) return [];
  return withChapterFiles(store, () => store.syncStep((tables) => {
    if (!tables.on()) return [];
    const run = new Run(store, tables, opts);
    for (const row of tables.aside()) if (row.retry === 1 && row.reason !== OVERFLOW && (opts.again === true || row.build !== runningBuild())) run.again(row);
    run.look();
    askWhichIsRight(store, tables);
    return run.landed;
  }, { applying: true }));
}

/**
 * A CHAPTER THAT WAS REWRITTEN OR CUT BY WHAT ARRIVED is written to its own file in `journal/` too, once the rows are
 * kept: a round at a session's start has no boundary after it, and the file would go on saying a deleted memory's words.
 * One with no file yet gets it at a boundary, as ever, and so does a file that would not be written
 * (`self/journal-file.ts#syncCutCopies`).
 */
function withChapterFiles<T>(store: Store, step: () => T): T {
  const last = store.syncRead((t) => t.db.get<{ n: number | null }>("SELECT MAX(rowid) AS n FROM versions")?.n) ?? 0;
  const out = step();
  try {
    const rows = store.syncRead((t) => t.db.all<{ id: Ref }>("SELECT DISTINCT v.memory_id AS id FROM versions v JOIN memories m ON m.id = v.memory_id WHERE v.rowid > ? AND m.type = 'episode'", last)) ?? [];
    for (const { id } of rows) {
      if (journalFilesFor(store.dir, id).length > 0) noteJournalCopy(store, syncJournalCopy(store, id), { day: store.livedDay(), site: "cut" });
    }
  } catch {
    /* the next boundary's */
  }
  return out;
}

// ── the work ────────────────────────────────────────────────────────────────

class Run {
  readonly counts: Record<Became, number> = { applied: 0, already: 0, blank: 0, moot: 0, waiting: 0, aside: 0 };
  readonly landed: ActionId[] = [];
  private looks = 0;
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
      this.own(a, receivedAt);
      return;
    }
    const behind = this.behind(a, seq);
    if (behind !== null) {
      this.keep(a.id, a, behind, seq, receivedAt);
      return;
    }
    const was = this.one(a, seq, receivedAt);
    if (was === "applied" || was === "already") this.settle(a);
  }

  /** This computer's own, with the account's time on it (`handlers/words.ts#ownCame`). One that can't be done leaves things as they are. */
  private own(a: AnyAction, receivedAt: Instant): void {
    if (a.computer !== this.tables.computer()) return;
    try {
      const out = this.store.syncStep(() => ownCame(this.store, this.tables, a, receivedAt), { applying: true });
      if (out !== null && "clash" in out && out.clash !== undefined) this.tables.clash({ action: a.id, at: this.store.now(), ...out.clash });
    } catch (err) {
      if (notTheEntrys(err)) throw err;
    }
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

  /**
   * IN THE LOG'S ORDER. What waited for a memory that is here now may not have
   * landed yet: one call lands only so many. So before an entry, those ahead of
   * it in the log that need the same memory and can land. Null when those have.
   * Else no more of them this time, and this one waits behind them (an undo
   * never lands before what it takes back), as they do: what waits is gone
   * through in the log's order. One that still waits for something else holds
   * nobody up.
   */
  private behind(a: AnyAction, seq: number | null): Extract<Outcome, { is: "waiting" | "aside" }> | null {
    const { db } = this.tables;
    if (seq === null || a.needs.length === 0 || db.get("SELECT 1 FROM sync_aside WHERE state = 'waiting' LIMIT 1") === undefined) return null;
    // It waits itself, for one that isn't here: nothing to overtake.
    if (!this.present(a)) return null;
    const names = new Set<Ref>();
    for (const id of a.needs) for (const name of [id, this.tables.here(id), ...this.tables.otherNames(this.tables.here(id))]) names.add(name);
    const ahead = new Map<ActionId, number>();
    for (const name of names) {
      for (const r of db.all<{ action_id: string; seq: number }>(
        `SELECT a.action_id, a.seq FROM sync_refs r JOIN sync_aside a ON a.action_id = r.action_id
         WHERE r.ref = ? AND r.how = 'needs' AND r.place = 'aside' AND (a.state = 'waiting' OR a.reason = ?) AND a.seq < ? ORDER BY a.seq LIMIT ?`,
        name, OVERFLOW, seq, MAX_LOOKS,
      )) ahead.set(r.action_id, r.seq);
    }
    for (const [id] of [...ahead].sort(([, x], [, y]) => x - y)) {
      const row = this.tables.kept(id);
      const first = row === undefined ? null : readJson(row.action);
      if (row === undefined || first === null || !this.ready(first)) continue;
      if (this.spent()) return row.reason === OVERFLOW ? { is: "aside", reason: OVERFLOW, retry: true } : { is: "waiting", reason: "behind-another" };
      if (this.again(row)) this.settle(first);
    }
    return null;
  }

  /**
   * What waited for something this entry brought, oldest first, until nothing
   * else lands. Before the entry after it. Only those that wait for an id it
   * names: looking at all of them after each entry stood still for a minute
   * with 20,000 waiting.
   */
  settle(by: AnyAction): void {
    for (let landed = [by]; landed.length > 0; ) {
      const ids = this.waitingFor(landed);
      landed = [];
      for (const id of ids) {
        if (this.spent()) return;
        const row = this.tables.kept(id);
        const a = row === undefined ? null : readJson(row.action);
        if (row !== undefined && a !== null && this.ready(a) && this.again(row)) landed.push(a);
      }
    }
  }

  /** Once a page: for what no entry brings (a folder, an undo made here). Those past the limit move up first, as far as there is room. */
  look(): void {
    const room = MAX_WAITING - this.count();
    if (room > 0) this.tables.db.run("UPDATE sync_aside SET state = 'waiting', reason = 'not-here-yet', retry = 0 WHERE action_id IN (SELECT action_id FROM sync_aside WHERE state = 'aside' AND reason = ? ORDER BY seq, since LIMIT ?)", OVERFLOW, room);
    for (const row of this.tables.waiting()) {
      if (this.spent()) return;
      const a = readJson(row.action);
      // No look spent on one whose project still has no folder here.
      if (row.reason === NO_FOLDER && (a === null || folderOf(this.tables, String((a.payload as { project?: unknown } | null)?.project)) === null)) continue;
      // Landed meanwhile, after one before it.
      if (a !== null && this.tables.kept(row.action_id) !== undefined && this.ready(a) && this.again(row)) this.settle(a);
    }
  }

  spent(): boolean {
    return this.landed.length >= MAX_LANDED || this.looks >= MAX_LOOKS;
  }

  /** Handoffs of projects that aren't here have no part in the limit: they end by themselves (`handlers/handoffs.ts#endCarried`), and would keep everything else out. */
  private count(): number {
    return this.tables.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_aside WHERE state = 'waiting' AND reason <> ?", NO_FOLDER)?.n ?? 0;
  }

  private waitingFor(landed: readonly AnyAction[]): ActionId[] {
    const { db } = this.tables;
    if (db.get("SELECT 1 FROM sync_aside WHERE state = 'waiting' LIMIT 1") === undefined) return [];
    const ids = new Set<Ref>();
    for (const a of landed) for (const id of idsIn(a)) for (const name of [id, this.tables.here(id)]) ids.add(name);
    for (const id of [...ids]) for (const other of this.tables.otherNames(id)) ids.add(other);
    const found = new Map<ActionId, { readonly seq: number | null; readonly since: number }>();
    for (const id of ids) {
      if (found.size >= MAX_LOOKS) break;
      const rows = db.all<{ action_id: string; seq: number | null; since: number }>(
        `SELECT a.action_id, a.seq, a.since FROM sync_refs r JOIN sync_aside a ON a.action_id = r.action_id
         WHERE r.ref = ? AND r.how = 'needs' AND r.place = 'aside' AND (a.state = 'waiting' OR a.reason = ?) ORDER BY a.seq, a.since LIMIT ?`,
        id, OVERFLOW, MAX_LOOKS,
      );
      for (const r of rows) found.set(r.action_id, r);
    }
    return [...found].sort(([, x], [, y]) => (x.seq ?? 0) - (y.seq ?? 0) || x.since - y.since).map(([id]) => id);
  }

  /** Cheap, asked before a try, so that waiting costs no savepoint and counts nothing. */
  private ready(a: AnyAction): boolean {
    this.looks += 1;
    return this.present(a);
  }

  private present(a: AnyAction): boolean {
    // An erase emptied it while it waited: it says nothing any more, and waits for nothing.
    return a.payload === null || (Array.isArray(a.needs) && a.needs.every((r) => !["absent", "held"].includes(presence(this.store, this.tables, r))));
  }

  /**
   * A night or a reflection that came is the other computer's to tell. Noted
   * as the row it is, so that rows read again leave it out (`merge/queue.ts`,
   * `theirs`). Under nobody's computer id: whoever dreamed it may still send
   * that row itself. A memory isn't noted so: it may have changed here while
   * sync was off, and only its row would say so.
   */
  private alsoAsRow(a: AnyAction, seq: number | null): void {
    if (a.computer === this.tables.computer()) return;
    const p = a.payload as Payloads["reflection"];
    if (a.kind === "mark.core") {
      // Written here under this store's own number and the moment it was given (`handlers/marks.ts#markCore`). One that a later
      // word of this computer's beat wrote nothing: that word is no row of theirs, and still goes.
      const core = p as unknown as Payloads["mark.core"];
      const id = this.tables.here(core.id);
      const e = this.tables.db.get<{ seq: number; at: Instant }>("SELECT seq, at FROM core_events WHERE memory_id = ? AND action = ? AND at = ? ORDER BY seq DESC LIMIT 1", id, core.action, momentOf(this.tables, nameOf(a)));
      if (e !== undefined) this.tables.markApplied(mergeActionId("cmp_arrived", coreRowId(id, e)), seq, this.store.now(), ROW);
      return;
    }
    const row = a.kind === "night" ? `night_${p.id}` : a.kind === "reflection" ? `reflection_${p.id}_${p.shareState}` : null;
    if (row !== null) this.tables.markApplied(mergeActionId("cmp_arrived", row), seq, this.store.now(), ROW);
  }

  /**
   * A row of another computer's that said everything there is about its memory
   * here: only then is this computer's own row of it no news (`merge/queue.ts`,
   * `theirs`). Asked as it lands, since later nothing tells what it said: a
   * feeling noted here before was taken for theirs, by its time, and never
   * went (2027-01-01).
   */
  private dated: Store | null = null;
  private saidAll(a: AnyAction): boolean {
    if (!a.id.startsWith("mrg_") || (a.kind !== "save" && a.kind !== "card.save" && a.kind !== "handoff.write")) return false;
    const p = a.payload as Payloads["save"];
    return saysAllOf((this.dated ??= withDaysKept(this.store)), this.tables, p.memory, p.names ?? [], p.strength, aboutOfRow(p.memory, p.marks, a.at));
  }

  /**
   * A memory sent again after an undo, and less of it than there is here. What
   * was noted of it meanwhile may have lost its words in the log while it was
   * deleted, so whoever undid that from afar never hears it, and nobody else
   * knows: this computer's rows are owed once more. It ends by itself: a row
   * goes only where there is more here, and the same one only once. (Builders D and E.)
   */
  private moreAfterAnUndo(a: AnyAction): void {
    if (!a.id.startsWith("mrg_") || (a.kind !== "save" && a.kind !== "card.save") || onAccount(this.store)) return;
    const asks = asksOf(this.store, this.tables.here((a.payload as Payloads["save"]).memory.id));
    if (asks.undone.size > 0 && asks.standing.length === 0 && this.tables.get(STATE.ROWS_OWED) === undefined) this.tables.set(STATE.ROWS_OWED, "new");
  }

  private one(a: AnyAction, seq: number | null, receivedAt: Instant | null): Became {
    const out = this.decide(a, seq, receivedAt);
    // Waits for the undo of a delete, or never lands: what it says now is that newer words stand for what was deleted.
    if (a.kind === "settle" && a.payload !== null && (out === "moot" || (typeof out === "object" && out.is === "waiting" && out.reason === "on-a-delete"))) {
      this.store.syncStep(() => settledOverDeleted(this.store, this.tables, a as Action<"settle">));
    }
    if (out === "blank" || out === "moot") {
      this.tables.markApplied(a.id, seq, this.store.now(), out);
      this.counts[out] += 1;
      return out;
    }
    if (out.is === "waiting" || out.is === "aside") {
      const on = out.is === "waiting" ? (out.on ?? []) : [];
      this.keep(a.id, on.length === 0 ? a : { ...a, needs: [...new Set([...on, ...a.needs])] }, out, seq, receivedAt);
      return out.is;
    }
    const all = this.saidAll(a);
    this.tables.markApplied(a.id, seq, this.store.now(), all ? ROW : (out.why ?? out.is));
    if (!all) this.moreAfterAnUndo(a);
    this.alsoAsRow(a, seq);
    // The account took words about it after its erase, so it has the memory.
    if (a.payload !== null) for (const r of a.words) othersHaveIt(this.tables, this.tables.here(r), this.store.now(), seq, r);
    noteNightTold(this.tables, a);
    if (out.clash !== undefined) this.tables.clash({ action: a.id, at: this.store.now(), ...out.clash });
    this.counts[out.is] += 1;
    return out.is;
  }

  private decide(whole: AnyAction, seq: number | null, receivedAt: Instant | null): Outcome | "blank" | "moot" {
    // First, whatever else is wrong with it: an entry kept aside would bring an erased memory's words back.
    if (whole.payload !== null && whole.words.some((r) => presence(this.store, this.tables, r) === "gone")) return "moot";
    const a = reasonCutFor(whole, (r) => presence(this.store, this.tables, r) === "gone");
    if (a.format > ENTRY_FORMAT) return { is: "aside", reason: "newer-format", retry: true };
    if (!isActionKind(a.kind)) return { is: "aside", reason: "unknown-kind", retry: true };
    if (a.payload === null) return "blank";
    const fault = payloadFault(a.kind, a.payload);
    if (fault !== null) return { is: "aside", reason: `payload:${fault}`, retry: true };
    // A starter note this store doesn't have, or has in its person's own words: nothing to wait for.
    if (a.needs.some((r) => isNotHere(this.tables, r))) return { is: "already", why: "starter-not-here" };
    const found = a.needs.map((r) => presence(this.store, this.tables, r));
    // Between two memories, and only ids: the one that is left still gave way, or didn't.
    const between = (a.kind === "settle" || a.kind === "settle.undo") && a.words.length === 0 && found.includes("here");
    // What it is about was erased here: delete beats edit, in either order.
    if (found[0] === "gone" && !between) return "moot";
    // A reflection an erase emptied, of a night that went with it: the night was taken out whole and is told to nobody again.
    const emptied = a.kind === "reflection" && (a.payload as Payloads["reflection"]).entry === REDACTED_REFLECTION;
    if (found.includes("absent") && !emptied) return { is: "waiting", reason: "not-here-yet" };
    if (found.includes("held") && !between) return { is: "waiting", reason: "on-a-delete" };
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
    const write = (action as AnyAction | null)?.kind === "handoff.write" ? (action as Action<"handoff.write">) : null;
    // The last one a session wrote is the handoff: those it replaced stop waiting, or being carried.
    if (out.is === "waiting" && write !== null && write.payload !== null) dropWrites(this.store, this.tables, write.payload.memory.id, id);
    if (out.reason === CARRIED && write !== null) {
      this.tables.keep({ id, action: asCarried(write), state: "carried", reason: CARRIED, retry: false, seq, receivedAt, at: this.store.now(), build: runningBuild() });
      return;
    }
    // Never a delete: one of those that can't be done yet is looked at each time.
    const over = out.is === "waiting" && out.reason !== NO_FOLDER && !KINDS_PAST_FULL.has(String((action as AnyAction).kind)) && this.tables.kept(id)?.state !== "waiting" && this.count() >= MAX_WAITING;
    const as = over ? { is: "aside" as const, reason: OVERFLOW, retry: true } : out;
    this.tables.keep({ id, action, state: as.is, reason: as.reason, retry: as.is === "aside" && as.retry, seq, receivedAt, at: this.store.now(), build: runningBuild() });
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
