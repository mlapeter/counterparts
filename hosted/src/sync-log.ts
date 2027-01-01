/**
 * ONE PERSON'S LOG, in their own store file (`src/core/sync/log.ts` says what
 * any log promises; the routes are `sync-door.ts`).
 *
 * WHOSE LOG IT IS was settled before this file: it is given one open store and
 * can reach no other. No method takes a person, and no id in an entry, a
 * cursor or a token is ever looked up outside that store. Living in the store
 * also means it is locked, backed up, downloaded and deleted with it.
 *
 * ITS TABLES (format 16): `sync_log`, the entries; `sync_computers`, who reads
 * it; `sync_nights`, where a row IS the night's claim; and in `sync_refs`, with
 * place `log`, four kinds of row:
 *
 *   words     this entry carries that memory's words (`blankWords` goes by it)
 *   hold      this entry put that memory on a delete's 24 hours
 *   released  that memory's delete of this instant was undone in time (the
 *             instant stands where the entry's id would)
 *   erased    that memory is erased: no later entry may bring its words
 *
 * The last two outlive a reset, which must be neither how erased words come
 * back nor how an undo is forgotten.
 *
 * AN ERASE TAKES THE WORDS OUT HERE in the transaction that accepts it: the
 * computer that sent it may never be heard from again. Unless the account had
 * already taken an undo of that same delete, in time by its own clock: then the
 * erase is kept as an entry and empties nothing (main, 2027-01-01).
 *
 * Everything a method does is one synchronous transaction; they return promises
 * only because the interface does. Nothing here logs, and a refusal is a code.
 */
import { randomBytes } from "node:crypto";

import { REMOVAL_HOLD_MS } from "../../src/core/store/index.js";
import type { Store } from "../../src/core/store/index.js";
import type { Row } from "../../src/core/store/db.js";
import { presence } from "../../src/core/sync/apply.js";
import { deleteIn, readEnvelope } from "../../src/core/sync/kinds.js";
import type { AccountLog, Cursor, LogEntry, LogPage, NightClaim, OtherLog, Receipt, RefusedBecause } from "../../src/core/sync/log.js";
import { STATE, blankWords, blanked, readJson } from "../../src/core/sync/tables.js";
import type { SyncTables } from "../../src/core/sync/tables.js";
import type { ActionId, AnyAction, CalendarDate, ComputerId, Instant, LogId, Ref } from "../../src/core/sync/types.js";
import { CLAIM_MAX_MS, CLAIM_MIN_MS, MAX_BATCH, MAX_ENTRY_BYTES, MAX_PAGE_BYTES } from "../../src/core/sync/wire.js";
import type { ComputerSeen } from "../../src/core/sync/wire.js";

/** In `sync_state`: the online memory's own rows are still to be queued. `first`, or `again` after a reset (`sync-copy.ts`). */
export const FILL_KEY = "log.fill";

/** In `sync_state`, with a computer's id after it: the sign-in it last used. */
const SIGN_IN_KEY = "log.sign-in.";

/** In `sync_state`: words were taken out, and the file's freed pages still hold them (`sync-copy.ts#reclaim`). */
export const RECLAIM_KEY = "log.reclaim";

interface NightRow extends Row {
  state: string;
  computer: string;
  token: string | null;
  until: number | null;
}

export class StoreLog implements AccountLog {
  private readonly store: Store;

  constructor(store: Store) {
    this.store = store;
  }

  // ── starting, and who reads it ────────────────────────────────────────────

  /** Has this account a log? False until its first computer registers, and until then nothing of sync is written here. */
  started(): boolean {
    return this.store.syncRead((t) => t.get(STATE.LOG_IDENTITY) !== undefined) ?? false;
  }

  /**
   * A COMPUTER JOINS, or says its name again. The first one starts the log and
   * turns sync on for the online memory: signing in there is the person's say.
   * Null: that id is the online memory's own, so the store asking is a copy of it.
   */
  register(c: { readonly computer: ComputerId; readonly name: string | null; readonly level: number; readonly connection?: string }): { readonly log: LogId; readonly head: Cursor; readonly started: boolean } | null {
    return this.store.syncStep((t) => {
      if (t.computer() === c.computer) return null;
      const started = t.get(STATE.LOG_IDENTITY) === undefined;
      if (started) {
        t.turnOn();
        this.newIdentity(t, "first");
      }
      const now = this.store.now();
      t.db.run(
        `INSERT INTO sync_computers (id, name, level, first_at, seen_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, level = excluded.level, seen_at = excluded.seen_at, left_at = NULL`,
        c.computer,
        c.name,
        c.level,
        now,
        now,
      );
      this.signedInAs(t, c.computer, c.connection);
      return { log: identityOf(t), head: headOf(t), started };
    });
  }

  /** Note that a registered computer was here, and how far it has read. False: it isn't registered, or has left. */
  seen(computer: ComputerId, cursor?: Cursor, connection?: string): boolean {
    return this.store.syncStep((t) => {
      if (t.db.get("SELECT 1 FROM sync_computers WHERE id = ? AND left_at IS NULL", computer) === undefined) return false;
      this.signedInAs(t, computer, connection);
      t.db.run("UPDATE sync_computers SET seen_at = ?, cursor = COALESCE(?, cursor) WHERE id = ?", this.store.now(), cursor ?? null, computer);
      return true;
    });
  }

  /** These are the person's sign-ins that still stand: a computer whose last one isn't among them has left. It joins again by registering. */
  stillSignedIn(connections: readonly string[]): void {
    this.store.syncStep((t) => {
      for (const c of t.db.all<{ id: string } & Row>("SELECT id FROM sync_computers WHERE left_at IS NULL")) {
        if (connections.includes(t.get(SIGN_IN_KEY + c.id) ?? "")) continue;
        t.db.run("UPDATE sync_computers SET left_at = ? WHERE id = ?", this.store.now(), c.id);
        t.set(SIGN_IN_KEY + c.id, null);
      }
    });
  }

  private signedInAs(t: SyncTables, computer: ComputerId, connection: string | undefined): void {
    if (connection !== undefined && t.get(SIGN_IN_KEY + computer) !== connection) t.set(SIGN_IN_KEY + computer, connection);
  }

  computers(): { readonly account: ComputerId; readonly computers: readonly ComputerSeen[] } {
    return this.look((t) => ({
      account: t.computer() ?? "",
      computers: t.db.all<ComputerSeen & Row>(
        "SELECT id, name, level, first_at AS firstAt, seen_at AS seenAt, cursor FROM sync_computers WHERE left_at IS NULL ORDER BY first_at, id",
      ),
    }));
  }

  // ── `AccountLog` ──────────────────────────────────────────────────────────

  async identity(): Promise<{ readonly log: LogId; readonly head: Cursor }> {
    return this.look((t) => ({ log: identityOf(t), head: headOf(t) }));
  }

  /** The whole batch is one transaction: cut off, none of it is here, and sent again all of it is. */
  async append(log: LogId, batch: readonly AnyAction[]): Promise<{ readonly ok: true; readonly receipts: readonly Receipt[] } | OtherLog> {
    return this.step(log, (t) => ({ ok: true, receipts: batch.map((a) => this.take(t, a, this.store.now())) }));
  }

  async read(log: LogId, after: Cursor, limit: number = MAX_BATCH): Promise<LogPage | OtherLog> {
    return this.readPage(log, after, limit);
  }

  async blank(log: LogId, memories: readonly Ref[], entries: readonly ActionId[] = []): Promise<{ readonly ok: true; readonly blanked: number } | OtherLog> {
    return this.step(log, (t) => ({ ok: true, blanked: this.emptyEntries(t, entries) + this.erase(t, memories) }));
  }

  /** Night claims stay: a night that was dreamed is not dreamed again because the log was emptied. */
  async reset(_why: "asked" | "restored"): Promise<{ readonly log: LogId }> {
    return this.empty();
  }

  /** `reset`, without the promise. */
  empty(): { readonly log: LogId } {
    return this.store.syncStep((t) => {
      t.db.run("DELETE FROM sync_log"); // the numbers go on from where they were: AUTOINCREMENT keeps its own count
      t.db.run("DELETE FROM sync_refs WHERE place = 'log' AND how IN ('words', 'hold')");
      t.db.run("UPDATE sync_computers SET cursor = 0");
      t.set(RECLAIM_KEY, "1");
      this.newIdentity(t, "again");
      return { log: identityOf(t) };
    });
  }

  async claimNight(log: LogId, ask: { readonly date: CalendarDate; readonly computer: ComputerId; readonly cursor: Cursor; readonly forMs: number }): Promise<NightClaim | OtherLog> {
    return this.step(log, (t): NightClaim => {
      const now = this.store.now();
      const head = headOf(t);
      const standing = t.db.get<NightRow>("SELECT state, computer, token, until FROM sync_nights WHERE date = ?", ask.date);
      const no = (why: "held" | "done" | "behind"): NightClaim => ({ won: false, why, by: standing?.computer ?? null, until: standing?.until ?? null, head });
      if (standing !== undefined && standing.state !== "held") return no("done");
      const mine = standing?.computer === ask.computer;
      if (standing !== undefined && !mine && (standing.until ?? 0) > now) return no("held");
      if (!mine && ask.cursor < head) return no("behind");
      const token = (mine ? standing?.token : null) ?? randomBytes(16).toString("hex");
      const until = now + Math.min(CLAIM_MAX_MS, Math.max(CLAIM_MIN_MS, ask.forMs));
      if (mine) t.db.run("UPDATE sync_nights SET token = ?, until = ? WHERE date = ?", token, until, ask.date);
      else t.db.run("INSERT OR REPLACE INTO sync_nights (date, state, computer, token, claimed_at, until) VALUES (?, 'held', ?, ?, ?, ?)", ask.date, ask.computer, token, now, until);
      return { won: true, token, until, again: mine };
    });
  }

  async endNight(log: LogId, end: { readonly date: CalendarDate; readonly token: string; readonly how: "done" | "given-back" }): Promise<boolean | OtherLog> {
    return this.step(log, (t) => {
      if (t.db.get("SELECT 1 FROM sync_nights WHERE date = ? AND token = ? AND state = 'held'", end.date, end.token) === undefined) return false;
      if (end.how === "done") t.db.run("UPDATE sync_nights SET state = 'done', ended_at = ? WHERE date = ?", this.store.now(), end.date);
      else t.db.run("DELETE FROM sync_nights WHERE date = ?", end.date);
      return true;
    });
  }

  // ── what the online memory's own side uses too (`sync-copy.ts`) ───────────

  /** `read`, without the promise. Bounded by count and by bytes; always at least one entry when there is one. */
  readPage(log: LogId, after: Cursor, limit: number): LogPage | OtherLog {
    return this.look((t) => {
      const identity = identityOf(t);
      if (log !== identity) return other(identity);
      const head = headOf(t);
      const most = Math.min(MAX_BATCH, Math.max(1, limit));
      const ahead = t.db.all<{ seq: number; bytes: number } & Row>("SELECT seq, bytes FROM sync_log WHERE seq > ? ORDER BY seq LIMIT ?", after, most + 1);
      let bytes = 0;
      let n = 0;
      while (n < Math.min(ahead.length, most) && (n === 0 || bytes + ahead[n]!.bytes <= MAX_PAGE_BYTES)) bytes += ahead[n++]!.bytes;
      const through = n === 0 ? head : ahead[n - 1]!.seq;
      const rows = t.db.all<{ seq: number; received_at: number; action: string } & Row>("SELECT seq, received_at, action FROM sync_log WHERE seq > ? AND seq <= ? ORDER BY seq", after, through);
      const entries = rows.map((r): LogEntry => ({ seq: r.seq, receivedAt: r.received_at, action: readJson(r.action) }));
      return { ok: true, log: identity, after, entries, through, head, more: ahead.length > n };
    });
  }

  /** Take one entry, inside a transaction. `receivedAt`: when the account had it, by its own clock. */
  take(t: SyncTables, raw: unknown, receivedAt: Instant): Receipt {
    const read = readEnvelope(raw);
    if (!read.ok) return { id: claimedId(raw), state: "refused", reason: "malformed" };
    const a = read.action;
    const no = (reason: RefusedBecause): Receipt => ({ id: a.id, state: "refused", reason });
    const had = t.db.get<{ seq: number; received_at: number } & Row>("SELECT seq, received_at FROM sync_log WHERE action_id = ?", a.id);
    if (had !== undefined) return { id: a.id, state: "already", seq: had.seq, receivedAt: had.received_at };
    // Half a night from a computer that slept while another took it over would stand beside the whole one.
    if (a.night !== undefined && t.db.get("SELECT 1 FROM sync_nights WHERE date = ? AND computer <> ?", a.night, a.computer) !== undefined) return no("night-taken");
    if (tooDeep(a)) return { id: a.id, state: "refused", reason: "malformed" };
    const json = JSON.stringify(a);
    const bytes = Buffer.byteLength(json, "utf8");
    if (bytes > MAX_ENTRY_BYTES) return no("too-big");
    if (a.payload !== null && a.words.some((w) => this.isErased(t, w))) return no("erased");
    const del = deleteIn(a);
    if (del?.kind === "release") {
      if (this.isErased(t, del.id) || receivedAt - (this.heldSince(t, del.id, del.heldAt) ?? receivedAt) > REMOVAL_HOLD_MS) return no("too-late");
      for (const h of this.holds(t, del.id)) if (h.heldAt === del.heldAt) t.db.run("DELETE FROM sync_refs WHERE place = 'log' AND how = 'hold' AND ref = ? AND action_id = ?", del.id, h.entry);
      if (del.heldAt !== null) this.ref(t, String(del.heldAt), del.id, "released");
    }
    t.db.run("INSERT INTO sync_log (action_id, computer, kind, at, received_at, bytes, action) VALUES (?, ?, ?, ?, ?, ?, ?)", a.id, a.computer, a.kind, a.at, receivedAt, bytes, json);
    const seq = headOf(t);
    if (a.payload !== null) for (const w of a.words) this.ref(t, a.id, w, "words");
    if (del?.kind === "hold") this.ref(t, a.id, del.id, "hold");
    if (del?.kind === "erase" && !this.undone(t, del.id, del.heldAt)) this.erase(t, [del.id]);
    return { id: a.id, state: "accepted", seq, receivedAt };
  }

  // ── inside ────────────────────────────────────────────────────────────────

  /** Note these memories erased and empty every kept entry that carries their words. How many of the log's it emptied. */
  private erase(t: SyncTables, memories: readonly Ref[]): number {
    let inLog = 0;
    let anywhere = 0;
    for (const m of memories) {
      this.ref(t, "", m, "erased");
      inLog += t.db.get<{ n: number } & Row>("SELECT COUNT(*) AS n FROM sync_refs r JOIN sync_log l ON l.action_id = r.action_id WHERE r.ref = ? AND r.how = 'words' AND r.place = 'log' AND l.blanked_at IS NULL", m)?.n ?? 0;
      anywhere += blankWords(t.db, m, this.store.now());
    }
    if (anywhere > 0) t.set(RECLAIM_KEY, "1");
    return inLog;
  }

  /** Take the words out of just these entries. Nothing is barred by it. */
  private emptyEntries(t: SyncTables, entries: readonly ActionId[]): number {
    let n = 0;
    for (const id of entries) {
      const a = readJson(t.db.get<{ action: string } & Row>("SELECT action FROM sync_log WHERE action_id = ? AND blanked_at IS NULL", id)?.action ?? "");
      if (a === null) continue;
      t.db.run("UPDATE sync_log SET action = ?, blanked_at = ? WHERE action_id = ?", JSON.stringify(blanked(a)), this.store.now(), id);
      n += 1;
    }
    if (n > 0) t.set(RECLAIM_KEY, "1");
    return n;
  }

  /** Erased by an entry or a `blank` here, or by the online memory itself. */
  private isErased(t: SyncTables, ref: Ref): boolean {
    return t.db.get("SELECT 1 FROM sync_refs WHERE ref = ? AND how = 'erased'", ref) !== undefined || presence(this.store, t, ref) === "gone";
  }

  /** Did the account take an undo of this very delete? One that doesn't say which it is: no. */
  private undone(t: SyncTables, ref: Ref, heldAt: Instant | null): boolean {
    return heldAt !== null && t.db.get("SELECT 1 FROM sync_refs WHERE place = 'log' AND action_id = ? AND ref = ? AND how = 'released'", String(heldAt), ref) !== undefined;
  }

  /**
   * Since when the account has known of a delete: of this instant's, or else the
   * earliest it knows of for that memory, here or in the online memory.
   */
  private heldSince(t: SyncTables, ref: Ref, heldAt: Instant | null): Instant | null {
    const all = this.holds(t, ref);
    const same = all.filter((h) => h.heldAt === heldAt);
    const since = (same.length > 0 ? same : all).map((h) => h.receivedAt);
    return since.length > 0 ? Math.min(...since) : (this.store.holdState(ref)?.at ?? null);
  }

  private holds(t: SyncTables, ref: Ref): { readonly entry: string; readonly heldAt: Instant | null; readonly receivedAt: Instant }[] {
    return t.db
      .all<{ action_id: string; received_at: number; action: string } & Row>(
        "SELECT l.action_id, l.received_at, l.action FROM sync_refs r JOIN sync_log l ON l.action_id = r.action_id WHERE r.ref = ? AND r.how = 'hold' AND r.place = 'log'",
        ref,
      )
      .map((r) => {
        const a = readJson(r.action);
        return { entry: r.action_id, heldAt: (a === null ? null : deleteIn(a))?.heldAt ?? null, receivedAt: r.received_at };
      });
  }

  private ref(t: SyncTables, action: string, ref: Ref, how: "words" | "hold" | "released" | "erased"): void {
    t.db.run("INSERT OR IGNORE INTO sync_refs (place, action_id, ref, how) VALUES ('log', ?, ?, ?)", action, ref, how);
  }

  private newIdentity(t: SyncTables, fill: "first" | "again"): void {
    const log = `log_${randomBytes(9).toString("hex")}`;
    t.set(STATE.LOG_IDENTITY, log);
    t.follow(log, 0);
    t.set(FILL_KEY, fill);
  }

  /** One transaction on the log the caller thinks it is talking to. */
  private step<T>(log: LogId, fn: (t: SyncTables) => T): T | OtherLog {
    return this.store.syncStep((t) => {
      const identity = identityOf(t);
      return log === identity ? fn(t) : other(identity);
    });
  }

  private look<T>(fn: (t: SyncTables) => T): T {
    const out = this.store.syncRead((t) => ({ said: fn(t) }));
    if (out === null) throw new NoLog();
    return out.said;
  }
}

/** Asked of an account whose log was never started. */
export class NoLog extends Error {
  constructor() {
    super("this account has no log yet");
    this.name = "NoLog";
  }
}

function identityOf(t: SyncTables): LogId {
  const log = t.get(STATE.LOG_IDENTITY);
  if (log === undefined) throw new NoLog();
  return log;
}

/** The newest number ever given, also after a reset emptied the log. */
function headOf(t: SyncTables): Cursor {
  return t.db.get<{ seq: number } & Row>("SELECT seq FROM sqlite_sequence WHERE name = 'sync_log'")?.seq ?? 0;
}

function other(log: LogId): OtherLog {
  return { ok: false, reason: "other-log", log };
}

/** What an entry that doesn't read called itself, so its sender can tell which it was: cut short, and nothing else of it. */
function claimedId(raw: unknown): string {
  const id = raw !== null && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined;
  return typeof id === "string" ? id.slice(0, 200) : "";
}

/** Nested past anything a door writes. Writing it out again could overflow the stack, here or in whatever reads it next, and stop the entries after it. */
function tooDeep(value: unknown): boolean {
  let level: unknown[] = [value];
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > 64) return true;
    level = level.flatMap((v) => (v !== null && typeof v === "object" ? Object.values(v).filter((x) => x !== null && typeof x === "object") : []));
  }
  return false;
}
