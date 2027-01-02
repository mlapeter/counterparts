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
import { hashText } from "../../src/core/store/prose.js";
import type { Store } from "../../src/core/store/index.js";
import type { Row } from "../../src/core/store/db.js";
import { presence } from "../../src/core/sync/apply.js";
import { deleteIn, readEnvelope } from "../../src/core/sync/kinds.js";
import { newActionId } from "../../src/core/sync/record.js";
import type { AccountLog, Cursor, LogEntry, LogPage, NightClaim, OtherLog, Receipt, RefusedBecause } from "../../src/core/sync/log.js";
import { STATE, blankWords, blanked, readJson } from "../../src/core/sync/tables.js";
import type { SyncTables } from "../../src/core/sync/tables.js";
import type { ActionId, ActionKind, AnyAction, CalendarDate, ComputerId, Instant, LogId, MemoryAsWritten, Payloads, Ref } from "../../src/core/sync/types.js";
import { CLAIM_MAX_MS, CLAIM_MIN_MS, MAX_BATCH, MAX_ENTRY_BYTES, MAX_PAGE_BYTES } from "../../src/core/sync/wire.js";
import type { ComputerSeen } from "../../src/core/sync/wire.js";

/** In `sync_state`: the online memory's own rows are still to be queued. `first`, or `again` after a reset (`sync-copy.ts`). */
export const FILL_KEY = "log.fill";

/** In `sync_state`, with a computer's id after it: the sign-in it last used. */
const SIGN_IN_KEY = "log.sign-in.";

/** In `sync_state`: words were taken out, and the file's freed pages still hold them (`sync-copy.ts#reclaim`). */
export const RECLAIM_KEY = "log.reclaim";

// ── how long words stay (main, 2027-01-01) ──────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;
/** 30 days at most, looked at once a day. */
export const WORDS_STAY_MS = 29 * DAY_MS;
/** Entries emptied in one transaction, and of how much text: whichever is reached first. */
const EMPTY_AT_ONCE = 500;
const EMPTY_BYTES = 4 * 1024 * 1024;

/**
 * WHAT OF EACH KIND IS SOMEBODY'S WORDS. `all`: its payload goes; the account's
 * own rows say the same again for a computer that missed it. `why`: only the
 * reason goes, since no row says that a thing was undone, and the entry must
 * still do it. `none`: ids, dates, codes, tag names and a project's address. So
 * every delete stays whole, for a computer that joins late.
 */
const WORDS_IN: Readonly<Record<ActionKind, "all" | "why" | "none">> = {
  save: "all", "journal.append": "all", revise: "all", "handoff.write": "all", "page.write": "all", "card.save": "all", "card.revise": "all",
  "remind.move": "all", "remind.done": "all", "mark.feelings": "all", "mark.traits": "all", night: "all", reflection: "all", setting: "all",
  supersede: "why", "supersede.undo": "why", archive: "why", settle: "why", "settle.undo": "why", "handoff.retire": "why", "mark.about": "why", "mark.core": "why",
  hold: "none", release: "none", erase: "none", "delete.found": "none", same: "none", flag: "none", support: "none", "remind.told": "none",
  "mark.tags": "none", "tag.merge": "none", use: "none", "project.join": "none", "night.undone": "none",
};
const WORDLESS = Object.entries(WORDS_IN).flatMap(([k, w]) => (w === "none" ? [k] : []));
/** SQL: still has words. A kind of a newer build's counts as having them. */
const HAS_WORDS = `blanked_at IS NULL AND kind NOT IN (${WORDLESS.map((k) => `'${k}'`).join(", ")})`;
/** An entry without somebody's words: its whole payload gone, or only the reason in it. Null: it has none of them. */
function emptied(a: AnyAction): { readonly entry: AnyAction; readonly whole: boolean } | null {
  const has = (WORDS_IN as Readonly<Record<string, string | undefined>>)[a.kind];
  return has === "none" ? null : has === "why" ? { entry: withoutWhy(a), whole: false } : { entry: blanked(a), whole: true };
}
/** A reason that is a code stays: screens and rules go by it. */
const CODE = /^[a-z][a-z0-9_.:-]{0,60}$/;
const NO_LONGER_KEPT = "(no longer kept)";

/** Never cleared by a person while it waits: a delete, or the undo of anything. */
const DELETES_AND_UNDOS: ReadonlySet<string> = new Set<ActionKind>(["hold", "release", "erase", "delete.found", "supersede.undo", "settle.undo", "night.undone"]);
/**
 * May a person clear this entry while it waits? One that carries somebody's words. A kind this build doesn't know says
 * whose words it has (`words`); with none, it may be a newer version's delete, and stays.
 */
function clearable(kind: string, whole: () => AnyAction | null): boolean {
  if (DELETES_AND_UNDOS.has(kind)) return false;
  const words = (WORDS_IN as Readonly<Record<string, string | undefined>>)[kind];
  if (words !== undefined && words !== "none") return true;
  const a = whole();
  return Array.isArray(a?.words) && a.words.length > 0;
}

/** Entries the online memory was sent and can't add yet (`StoreLog#waiting`). */
export interface Waiting {
  readonly n: number;
  readonly since: Instant;
  /** Those of them the person may clear, and since when. */
  readonly clearable: { readonly n: number; readonly since: Instant };
  /** Which ones these are, for `clearWaiting`. */
  readonly shown: string;
}

/** In `sync_state`. */
const WORDS = {
  /** When the log was last looked through, its head then, and whether any words were left. */
  LOOKED: "log.words.looked",
  /** The newest entry whose payload went for its age. A computer that reads from before it has missed something. */
  EMPTIED: "log.words.emptied",
  /** The account's rows were sent again after this entry. */
  ROWS_FROM: "log.words.rows-from",
} as const;

/** `WORDS.LOOKED`, as if that were long ago. */
const LOOK_NOW = "0 0 1";
const connected = (t: SyncTables): boolean => t.db.get("SELECT 1 FROM sync_computers WHERE left_at IS NULL") !== undefined;

interface NightRow extends Row {
  state: string;
  computer: string;
  token: string | null;
  until: number | null;
}

export class StoreLog implements AccountLog {
  private readonly storeOf: () => Store;

  /** A function, for a log that is handed over before its store is open (`Tenants`). */
  constructor(store: Store | (() => Store)) {
    this.storeOf = typeof store === "function" ? store : () => store;
  }

  private get store(): Store {
    return this.storeOf();
  }

  // ── starting, and who reads it ────────────────────────────────────────────

  /** Has this account a log? False until its first computer registers, and until then nothing of sync is written here. */
  started(): boolean {
    return this.store.syncRead((t) => t.get(STATE.LOG_IDENTITY) !== undefined) ?? false;
  }

  /**
   * A COMPUTER JOINS, or comes back. Its name is the one the person saw when
   * they allowed it, and theirs to change until they sign it in anew. The first one starts the log and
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
         ON CONFLICT (id) DO UPDATE SET name = CASE WHEN ? THEN name ELSE excluded.name END, level = excluded.level, seen_at = excluded.seen_at, left_at = NULL`,
        c.computer,
        c.name,
        c.level,
        now,
        now,
        c.connection !== undefined && t.get(SIGN_IN_KEY + c.computer) === c.connection ? 1 : 0,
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
      t.db.run("UPDATE sync_computers SET seen_at = ?, cursor = MAX(cursor, MIN(?, ?)) WHERE id = ?", this.store.now(), cursor ?? 0, headOf(t), computer);
      return true;
    });
  }

  /**
   * These are the person's sign-ins that still work: a computer whose last one isn't among them has left, and is waited
   * for no more. It joins again by registering. `listed`: those their account page still shows, a dead one too, which
   * keeps the name they know it by until they take it off.
   */
  stillSignedIn(working: readonly string[], listed: readonly string[] = working): void {
    this.store.syncStep((t) => {
      for (const c of t.db.all<{ id: string; left_at: number | null } & Row>("SELECT id, left_at FROM sync_computers")) {
        const connection = t.get(SIGN_IN_KEY + c.id) ?? "";
        if (c.left_at === null && !working.includes(connection)) {
          t.db.run("UPDATE sync_computers SET left_at = ? WHERE id = ?", this.store.now(), c.id);
          // The last one: nobody is left to read the words, so they go at the end of this turn.
          if (!connected(t)) t.set(WORDS.LOOKED, LOOK_NOW);
        }
        if (listed.includes(connection) || (c.left_at !== null && connection === "")) continue;
        t.db.run("UPDATE sync_computers SET name = NULL WHERE id = ?", c.id);
        t.set(SIGN_IN_KEY + c.id, null);
      }
    });
  }

  /** The person's computers that have joined, by sign-in, and what each is called. */
  names(): ReadonlyMap<string, string | null> {
    return this.look((t) => new Map(t.db.all<{ id: string; name: string | null } & Row>("SELECT id, name FROM sync_computers").flatMap((c) => {
      const connection = t.get(SIGN_IN_KEY + c.id);
      return connection === undefined ? [] : [[connection, c.name] as const];
    })));
  }

  /** The person calls the computer signed in by `connection` something else. False: it isn't here. */
  rename(connection: string, name: string): boolean {
    return this.store.syncStep((t) => {
      const c = t.db.all<{ id: string } & Row>("SELECT id FROM sync_computers").find((x) => t.get(SIGN_IN_KEY + x.id) === connection);
      if (c !== undefined) t.db.run("UPDATE sync_computers SET name = ? WHERE id = ?", name, c.id);
      return c !== undefined;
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

  async read(log: LogId, after: Cursor, limit: number = MAX_BATCH, _how?: { readonly looking?: boolean }): Promise<LogPage | OtherLog> {
    return this.readPage(log, after, limit);
  }

  async blank(log: LogId, memories: readonly Ref[], entries: readonly ActionId[] = []): Promise<{ readonly ok: true; readonly blanked: number } | OtherLog> {
    return this.step(log, (t) => {
      // An erase ENTRY is noted whatever it names: that memory's words may still be on their way from a computer. A name given
      // here is not, when nothing ever had it: otherwise made-up ones would stay for good.
      const known = memories.filter((m) => this.store.row(m) !== undefined || t.db.get("SELECT 1 FROM sync_refs WHERE ref = ? AND place = 'log'", m) !== undefined);
      return { ok: true, blanked: this.emptyEntries(t, entries) + this.erase(t, known) };
    });
  }

  /** Night claims stay: a night that was dreamed is not dreamed again because the log was emptied. */
  async reset(_why: "asked" | "restored"): Promise<{ readonly log: LogId }> {
    return this.empty();
  }

  /** `reset`, without the promise. */
  empty(): { readonly log: LogId } {
    return this.store.syncStep((t) => {
      t.db.run("DELETE FROM sync_log"); // the numbers go on from where they were: AUTOINCREMENT keeps its own count
      t.db.run("DELETE FROM sync_refs WHERE place = 'log' AND how IN ('words', 'hold', 'old')");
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
    const back = had !== undefined && a.payload !== null && t.db.get("SELECT 1 FROM sync_refs WHERE place = 'log' AND action_id = ? AND how = 'old'", a.id) !== undefined;
    if (had !== undefined && !back) return { id: a.id, state: "already", seq: had.seq, receivedAt: had.received_at };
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
    if (back) {
      // Emptied for its age, and here with its words: it is the newest entry now, for the computer that missed it.
      t.db.run("DELETE FROM sync_log WHERE action_id = ?", a.id);
      t.db.run("DELETE FROM sync_refs WHERE place = 'log' AND action_id = ? AND how IN ('old', 'words')", a.id);
    }
    // The person cleared it while it waited, and the log has begun again since: it takes its place, and its words stay out.
    const cleared = a.payload !== null && t.db.get("SELECT 1 FROM sync_applied WHERE action_id = ? AND outcome = 'cleared'", a.id) !== undefined;
    // Done online with no computer connected: nobody is there to read the words, and the online memory's rows say them to one that comes.
    const unread = !cleared && a.computer === t.computer() && !connected(t) ? emptied(a) : null;
    const out = cleared || unread?.whole === true;
    const kept = JSON.stringify(cleared ? blanked(a) : (unread?.entry ?? a));
    t.db.run("INSERT INTO sync_log (action_id, computer, kind, at, received_at, bytes, blanked_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", a.id, a.computer, a.kind, a.at, receivedAt, Buffer.byteLength(kept, "utf8"), out || unread !== null ? receivedAt : null, kept);
    const seq = headOf(t);
    if (unread?.whole === true) this.wentFor(t, a.id, seq);
    if (out) return { id: a.id, state: "accepted", seq, receivedAt };
    if (a.payload !== null) for (const w of a.words) this.ref(t, a.id, w, "words");
    if (del?.kind === "hold") this.ref(t, a.id, del.id, "hold");
    if (del?.kind === "erase" && !this.undone(t, del.id, del.heldAt)) this.erase(t, [del.id]);
    return { id: a.id, state: "accepted", seq, receivedAt };
  }

  /** What is set aside or waiting here, still whole; not what is only carried for other computers. `may`: a person may clear it. */
  private kept(t: SyncTables): { readonly id: ActionId; readonly seq: number | null; readonly since: Instant; readonly may: boolean }[] {
    return t.db
      .all<{ action_id: string; seq: number | null; since: number; kind: string } & Row>("SELECT action_id, seq, since, kind FROM sync_aside WHERE blanked_at IS NULL AND state <> 'carried'")
      .map((r) => ({ id: r.action_id, seq: r.seq, since: r.since, may: clearable(r.kind, () => readJson(t.db.get<{ action: string } & Row>("SELECT action FROM sync_aside WHERE action_id = ?", r.action_id)!.action)) }));
  }

  /** What came from the computers and isn't part of the online memory yet. Null: nothing. */
  waiting(): Waiting | null {
    return this.look((t) => {
      const rows = this.kept(t);
      if (rows.length === 0) return null;
      const may = rows.filter((r) => r.may);
      const since = (of: typeof rows): Instant => Math.min(...of.map((r) => r.since));
      // Everything up to the online memory's cursor has been looked at, so what starts to wait after this has a higher number.
      return { n: rows.length, since: since(rows), clearable: { n: may.length, since: since(may.length === 0 ? rows : may) }, shown: `${identityOf(t)}.${String(t.cursor())}` };
    });
  }

  /**
   * THE PERSON CLEARS WHAT WAITS (main, 2027-01-01): out of the online memory and
   * out of the log, and not taken again. Only what was waiting when they were
   * shown it (`Waiting.shown`), and never a delete or an undo. How many went.
   */
  clearWaiting(shown: string): number {
    return this.store.syncStep((t) => {
      const [, log, to] = /^(.+)\.(\d{1,15})$/.exec(shown) ?? [];
      // Another life of the log since: its numbers mean nothing here.
      if (log === undefined || log !== t.get(STATE.LOG_IDENTITY)) return 0;
      const rows = this.kept(t).filter((r) => r.may && r.seq !== null && r.seq <= Number(to));
      for (const r of rows) {
        t.letGo(r.id);
        t.markApplied(r.id, r.seq, this.store.now(), "cleared");
      }
      this.emptyEntries(t, rows.map((r) => r.id));
      if (rows.length > 0) t.set(RECLAIM_KEY, "1");
      return rows.length;
    });
  }

  // ── how long words stay ───────────────────────────────────────────────────

  /**
   * EMPTY THE ENTRIES WHOSE WORDS HAVE BEEN HERE LONG ENOUGH: every connected
   * computer and the online memory have read past them, or they are 29 days old,
   * read or not. With no computer connected, and for the operator (`all`), that
   * is all of them. The online memory has to have read them in any case: it is
   * what they are told again from.
   *
   * A MEMORY ON A DELETE, OR BROUGHT BACK FROM ONE, keeps its entries the whole
   * time: a computer that erased it while it was away rebuilds it from them
   * (`deletes.ts#bringBack`).
   *
   * ONCE A DAY: clearing the freed pages rewrites the whole file, and the backup
   * sends all of it. Answers when to look again, or null.
   */
  async emptyOld(pause: () => Promise<void>, how: { readonly all?: boolean } = {}): Promise<Instant | null> {
    const now = this.store.now();
    const before = this.look((t) => {
      const [at, head, left] = (t.get(WORDS.LOOKED) ?? "0 0 1").split(" ").map(Number) as [number, number, number];
      return { at, quiet: left === 0 && head === headOf(t), all: how.all === true || !connected(t) };
    });
    if (before.quiet) return null;
    if (how.all !== true && now < before.at + DAY_MS) return before.at + DAY_MS;
    while (this.store.syncStep((t) => this.emptySome(t, now, before.all)) > 0) await pause();
    return this.store.syncStep((t) => {
      const oldest = t.db.get<{ at: number | null } & Row>(`SELECT MIN(received_at) AS at FROM sync_log WHERE ${HAS_WORDS}`)?.at ?? null;
      t.set(WORDS.LOOKED, `${String(now)} ${String(headOf(t))} ${oldest === null ? "0" : "1"}`);
      return oldest === null ? null : Math.max(oldest + WORDS_STAY_MS, now + DAY_MS);
    });
  }

  /** How many entries still have words. */
  withWords(): number {
    return this.look((t) => t.db.get<{ n: number } & Row>(`SELECT COUNT(*) AS n FROM sync_log WHERE ${HAS_WORDS}`)?.n ?? 0);
  }

  private emptySome(t: SyncTables, now: Instant, all: boolean): number {
    const read = t.db.get<{ to: number | null } & Row>("SELECT MIN(cursor) AS \"to\" FROM sync_computers WHERE left_at IS NULL")?.to ?? 0;
    const found = t.db.all<{ seq: number; bytes: number } & Row>(
      `SELECT seq, bytes FROM sync_log l WHERE ${HAS_WORDS} AND seq <= ? AND (? OR received_at <= ? OR (seq <= ? AND NOT EXISTS (
         SELECT 1 FROM sync_refs w JOIN sync_refs d ON d.ref = w.ref AND d.place = 'log' AND d.how IN ('hold', 'released')
         WHERE w.place = 'log' AND w.action_id = l.action_id AND w.how = 'words'))) ORDER BY seq LIMIT ?`,
      t.cursor(), all ? 1 : 0, now - WORDS_STAY_MS, read, EMPTY_AT_ONCE,
    );
    let bytes = 0;
    const rows = found.filter((r, i) => (bytes += r.bytes) <= EMPTY_BYTES || i === 0);
    for (const { seq } of rows) {
      const r = t.db.get<{ seq: number; action_id: string; kind: string; action: string } & Row>("SELECT seq, action_id, kind, action FROM sync_log WHERE seq = ?", seq)!;
      const a = readJson(r.action);
      const less = a === null ? null : emptied(a);
      const json = JSON.stringify(less?.entry ?? {});
      t.db.run("UPDATE sync_log SET action = ?, bytes = ?, blanked_at = ? WHERE seq = ?", json, Buffer.byteLength(json, "utf8"), now, r.seq);
      if (less?.whole !== false) this.wentFor(t, r.action_id, r.seq);
    }
    if (rows.length > 0) t.set(RECLAIM_KEY, "1");
    return rows.length;
  }

  /** This entry's payload isn't here, but what it said is still so: a computer that needs it is told again from the rows. */
  private wentFor(t: SyncTables, id: ActionId, seq: number): void {
    this.ref(t, id, "", "old");
    if (seq > Number(t.get(WORDS.EMPTIED) ?? 0)) t.set(WORDS.EMPTIED, String(seq));
  }

  /** Has a computer that reads on from here missed entries that were emptied, with the account's rows not sent again since? */
  owesRows(after: Cursor): boolean {
    return this.look((t) => {
      const emptied = Number(t.get(WORDS.EMPTIED) ?? 0);
      return after < emptied && emptied > Number(t.get(WORDS.ROWS_FROM) ?? 0);
    });
  }

  /** The account's rows are about to be sent again, after everything that is here. */
  rowsFromHere(t: SyncTables): void {
    t.set(WORDS.ROWS_FROM, String(headOf(t)));
    if (t.get(FILL_KEY) === undefined) t.set(FILL_KEY, "again");
  }

  /**
   * ROWS TO SEND AGAIN WHOSE OWN ENTRY WAS EMPTIED FOR WHAT IT SAID, not for its
   * age, go as entries of their own. An earlier wording had quoted a memory erased
   * since (`quoted.ts`), so the row is sent without its earlier wordings, which
   * nothing here can search any more. The old id stays shut: whatever else still
   * had that entry would bring the quote back under it.
   */
  freshIds(t: SyncTables): void {
    const shut = t.db.all<{ action_id: string; rev: number; queued_at: number; action: string; seq: number } & Row>(
      `SELECT q.action_id, q.rev, q.queued_at, q.action, l.seq FROM sync_queue q JOIN sync_log l ON l.action_id = q.action_id
       WHERE q.state = 'queued' AND q.blanked_at IS NULL AND l.blanked_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM sync_refs o WHERE o.place = 'log' AND o.action_id = q.action_id AND o.how = 'old') ORDER BY q.n`,
    );
    for (const row of shut) {
      const a = readJson(row.action);
      if (a === null) continue;
      t.enqueue({ ...withoutEarlier(a), id: newActionId() }, row.queued_at);
      t.markSent(row.action_id, row.rev, row.seq, this.store.now());
    }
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
    const pages = new Set<string>();
    for (const id of entries) {
      // One that went for its age isn't taken back with its words after this.
      t.db.run("DELETE FROM sync_refs WHERE place = 'log' AND action_id = ? AND how = 'old'", id);
      const a = readJson(t.db.get<{ action: string } & Row>("SELECT action FROM sync_log WHERE action_id = ? AND blanked_at IS NULL", id)?.action ?? "");
      if (a === null) continue;
      if (a.kind === "page.write" && a.payload !== null) pages.add(hashText((a.payload as Payloads["page.write"]).body));
      t.db.run("UPDATE sync_log SET action = ?, blanked_at = ? WHERE action_id = ?", JSON.stringify(blanked(a)), this.store.now(), id);
      n += 1;
    }
    if (pages.size > 0) this.forgetPrints(t, pages);
    if (n > 0) t.set(RECLAIM_KEY, "1");
    return n;
  }

  /** A page whose words go leaves no fingerprint in the page written from it. One look through the pages for all of them. */
  private forgetPrints(t: SyncTables, prints: ReadonlySet<string>): void {
    const saw = t.db.all<{ seq: number; saw: unknown } & Row>("SELECT seq, json_extract(action, '$.payload.saw') AS saw FROM sync_log WHERE kind = 'page.write' AND blanked_at IS NULL");
    for (const { seq } of saw.filter((r) => typeof r.saw === "string" && prints.has(r.saw)))
      t.db.run("UPDATE sync_log SET action = json_set(action, '$.payload.saw', '') WHERE seq = ?", seq);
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

  private ref(t: SyncTables, action: string, ref: Ref, how: "words" | "hold" | "released" | "erased" | "old"): void {
    t.db.run("INSERT OR IGNORE INTO sync_refs (place, action_id, ref, how) VALUES ('log', ?, ?, ?)", action, ref, how);
  }

  private newIdentity(t: SyncTables, fill: "first" | "again"): void {
    const log = `log_${randomBytes(9).toString("hex")}`;
    t.set(STATE.LOG_IDENTITY, log);
    t.follow(log, 0);
    t.set(FILL_KEY, fill);
    t.set(WORDS.LOOKED, `${String(this.store.now())} 0 1`);
    t.set(WORDS.EMPTIED, null);
    t.set(WORDS.ROWS_FROM, null);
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

/** A row as it stands now: no wording it had before, and no fingerprint of one. */
function withoutEarlier(a: AnyAction): AnyAction {
  const p = withoutWhy(a).payload as Record<string, unknown> | null;
  if (p === null || typeof p !== "object") return a;
  const { earlier: _earlier, ...rest } = p;
  const m = rest["memory"] as MemoryAsWritten | undefined;
  return { ...a, payload: m === undefined ? rest : { ...rest, memory: { ...m, origin: { ...m.origin, spanHash: null } } } } as AnyAction;
}

/** An entry that still does what it does, without its writer's reason for it, or the fingerprint of what they had read (`saw`: empty is unknown). */
function withoutWhy(a: AnyAction): AnyAction {
  const p = a.payload as unknown as Record<string, unknown> | null;
  if (p === null || typeof p !== "object") return a;
  const said = Object.entries(p).map(([k, v]) => [k, k === "saw" ? "" : (k === "reason" || k === "why") && typeof v === "string" && !CODE.test(v) ? NO_LONGER_KEPT : v]);
  return { ...a, payload: Object.fromEntries(said) } as AnyAction;
}
