/**
 * THE SYNC TABLES (store format 16) and the only SQL that touches them. They
 * are made empty by the upgrade and stay empty until a person turns sync on.
 *
 * They sit in the main database so that the queue, the cursor and the list of
 * what was applied commit WITH the write they are about. A crash then leaves
 * both or neither, never a change that silently doesn't travel.
 *
 * None of them travels in a move-in (`hosted/src/move-in-stage.ts`), which is
 * why the computer's own id is here and not in `meta`: `meta` is copied.
 *
 * WHERE WORDS SIT: `sync_queue.action`, `sync_aside.action` and, on the
 * account, `sync_log.action`. Nowhere else here. `sync_refs` says whose words
 * are in which, and `blankWords` empties them by it.
 */
import { randomBytes } from "node:crypto";

import { blankCauses, causeReasons, noteOwn, unnoteOwn } from "./named.js";
import { NO_LONGER_KEPT, REASON_CODE, TAKEN_OUT, reasonsOnRows } from "../store/reasons.js";
import { reachedBy, reasonCutFor } from "./kinds.js";
import { SYNC_LEVEL } from "./types.js";
import { hashText } from "../store/prose.js";
import { USE_TIER_WEIGHT } from "../physics/index.js";
import type { Db, Row } from "../store/db.js";
import type { Reason } from "../store/reasons.js";
import type { UseTier } from "../physics/index.js";
import type { ActionId, AnyAction, CalendarDate, ComputerId, Instant, LogId, ProjectAddress, Ref } from "./types.js";

export const SYNC_DDL: readonly string[] = [
  // Named values about this store's sync: `STATE`'s keys. Absent means never turned on.
  `CREATE TABLE IF NOT EXISTS sync_state (
     key   TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
  // What this computer did and the log hasn't taken yet, in order (`n`).
  // `rev` goes up when the entry changes after it was read for sending, so a
  // receipt for the older text marks nothing (`markSent`). Once the log has
  // it, the row stays with its number and loses its words.
  `CREATE TABLE IF NOT EXISTS sync_queue (
     n          INTEGER PRIMARY KEY AUTOINCREMENT,
     action_id  TEXT NOT NULL UNIQUE,
     kind       TEXT NOT NULL,
     at         INTEGER NOT NULL,
     queued_at  INTEGER NOT NULL,
     state      TEXT NOT NULL DEFAULT 'queued',
     rev        INTEGER NOT NULL DEFAULT 0,
     tries      INTEGER NOT NULL DEFAULT 0,
     tried_at   INTEGER,
     seq        INTEGER,
     sent_at    INTEGER,
     reason     TEXT,
     action     TEXT NOT NULL,
     blanked_at INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS sync_queue_state ON sync_queue (state, n)`,
  // Which ids a kept entry names, where it is kept (`queue`, `aside`, `log`: on
  // the account one entry can be in two) and how: `words` (it carries that
  // memory's words) or `needs` (it waits for it).
  `CREATE TABLE IF NOT EXISTS sync_refs (
     place     TEXT NOT NULL,
     action_id TEXT NOT NULL,
     ref       TEXT NOT NULL,
     how       TEXT NOT NULL,
     PRIMARY KEY (place, action_id, ref, how)
   )`,
  `CREATE INDEX IF NOT EXISTS sync_refs_ref ON sync_refs (ref, how)`,
  // Every action this store already holds the effect of, its own included.
  `CREATE TABLE IF NOT EXISTS sync_applied (
     action_id TEXT PRIMARY KEY,
     seq       INTEGER,
     at        INTEGER NOT NULL,
     outcome   TEXT NOT NULL
   )`,
  // What arrived and is not applied: `waiting` for an id, `carried` by the
  // online memory for other computers (`handlers/handoffs.ts`), or `aside` with its
  // reason. `retry` 1: worth another try (a newer build, a fault that passes).
  // `build`: the one that put it here, so one build tries once.
  `CREATE TABLE IF NOT EXISTS sync_aside (
     action_id  TEXT PRIMARY KEY,
     state      TEXT NOT NULL,
     reason     TEXT NOT NULL,
     retry      INTEGER NOT NULL DEFAULT 0,
     kind       TEXT,
     computer   TEXT,
     seq        INTEGER,
     received_at INTEGER,
     since      INTEGER NOT NULL,
     tries      INTEGER NOT NULL DEFAULT 1,
     build      TEXT,
     told_at    INTEGER,
     action     TEXT NOT NULL,
     blanked_at INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS sync_aside_state ON sync_aside (state, seq)`,
  // ONE THING, TWO IDS: what another computer calls `other_id` is `here_id` here.
  `CREATE TABLE IF NOT EXISTS sync_same (
     other_id   TEXT PRIMARY KEY,
     here_id    TEXT NOT NULL,
     why        TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS sync_same_here ON sync_same (here_id)`,
  // WHAT STAYS ON THIS COMPUTER though its kind travels: saved in a fenced
  // folder, a handoff with no git address. Nothing done to one travels either.
  `CREATE TABLE IF NOT EXISTS sync_local (
     memory_id TEXT PRIMARY KEY,
     why       TEXT NOT NULL,
     at        INTEGER NOT NULL
   )`,
  // SHARED USE MARKS: one per memory per calendar day, the strongest tier any
  // computer gave. `credited_*`: what this store's own arithmetic has already
  // taken from it, and on which of ITS lived days.
  `CREATE TABLE IF NOT EXISTS sync_uses (
     memory_id     TEXT NOT NULL,
     date          TEXT NOT NULL,
     tier          TEXT NOT NULL,
     computer      TEXT,
     session       TEXT,
     cued          INTEGER NOT NULL DEFAULT 0,
     at            INTEGER NOT NULL,
     credited_tier TEXT,
     credited_day  INTEGER,
     PRIMARY KEY (memory_id, date)
   )`,
  `CREATE INDEX IF NOT EXISTS sync_uses_due ON sync_uses (date) WHERE credited_tier IS NULL`,
  // A night's claim, and how far its results got. On the account it is the
  // claim itself; on a computer, what it holds or has heard.
  `CREATE TABLE IF NOT EXISTS sync_nights (
     date       TEXT PRIMARY KEY,
     state      TEXT NOT NULL,
     computer   TEXT NOT NULL,
     token      TEXT,
     claimed_at INTEGER NOT NULL,
     until      INTEGER,
     ended_at   INTEGER,
     dream_id   TEXT,
     steps      INTEGER NOT NULL DEFAULT 0
   )`,
  // Two computers disagreed and a rule picked one: what the person, or the next
  // night, should hear. Ids only.
  `CREATE TABLE IF NOT EXISTS sync_clashes (
     n          INTEGER PRIMARY KEY AUTOINCREMENT,
     action_id  TEXT NOT NULL,
     what       TEXT NOT NULL,
     stands     TEXT,
     other      TEXT,
     at         INTEGER NOT NULL,
     told_at    INTEGER,
     settled_at INTEGER,
     UNIQUE (action_id, what)
   )`,
  // This computer's folders and their projects. NULL address: looked, and there is none.
  `CREATE TABLE IF NOT EXISTS sync_folders (
     folder  TEXT PRIMARY KEY,
     address TEXT,
     at      INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS sync_folders_address ON sync_folders (address)`,
  // THE ACCOUNT'S SIDE: the log itself and the computers that read it. Always
  // empty on a computer. AUTOINCREMENT: a number is never given twice.
  `CREATE TABLE IF NOT EXISTS sync_log (
     seq         INTEGER PRIMARY KEY AUTOINCREMENT,
     action_id   TEXT NOT NULL UNIQUE,
     computer    TEXT NOT NULL,
     kind        TEXT NOT NULL,
     at          INTEGER NOT NULL,
     received_at INTEGER NOT NULL,
     bytes       INTEGER NOT NULL,
     action      TEXT NOT NULL,
     blanked_at  INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS sync_computers (
     id         TEXT PRIMARY KEY,
     name       TEXT,
     level      INTEGER NOT NULL DEFAULT 0,
     first_at   INTEGER NOT NULL,
     seen_at    INTEGER NOT NULL,
     cursor     INTEGER NOT NULL DEFAULT 0,
     left_at    INTEGER
   )`,
];

export const SYNC_TABLES: readonly string[] = SYNC_DDL.flatMap((sql) => {
  const m = /CREATE TABLE IF NOT EXISTS (\w+)/.exec(sql);
  return m === null ? [] : [m[1] as string];
});

/** `sync_state`'s keys. Open: a later phase adds one without a format change. */
/** `sync_local.why`: this folder may be one that keeps its memories here, and the settings that say so couldn't be read. */
export const FOLDERS_UNREAD = "folders-unread";
/** `sync_applied.outcome` of another computer's row that leaves nothing of this store's own to tell (`apply.ts#saidAll`). */
export const ROW = "row";

/** `sync_local.why` of a handoff whose folder has no git address. */
export const NO_ADDRESS = "no-git-address";

export const STATE = {
  /** `1` while sync is on. Turning it off keeps everything else. */
  ON: "on",
  COMPUTER: "computer",
  /** The log this store follows, and how far it has read. */
  LOG: "log",
  CURSOR: "cursor",
  /** The highest `SYNC_LEVEL` that has written here. */
  WRITER_LEVEL: "writerLevel",
  /** Since when an older build has written here without recording it. The next send reads the rows again. */
  GAP_SINCE: "gapSince",
  /** The whole store is to be read into the queue: `new`, or `again` after the log was reset. */
  ROWS_OWED: "round.rowsOwed",
  /** `<n> <m>`: how many memories waited for the folder settings, and how many for a folder that is off, when a round last looked. */
  FOLDERS_WAITING: "folders.waiting",
  /** Rows weren't read into the queue for how these folders were set, and are read again once that changes (`merge/queue.ts`). */
  FOLDERS_OWED: "folders.owed",
  /** The account's side: its log's own identity. */
  LOG_IDENTITY: "log.identity",
} as const;

export interface QueueRow extends Row {
  n: number;
  action_id: string;
  kind: string;
  at: number;
  queued_at: number;
  state: string;
  rev: number;
  tries: number;
  tried_at: number | null;
  seq: number | null;
  sent_at: number | null;
  reason: string | null;
  action: string;
  blanked_at: number | null;
}

export interface AsideRow extends Row {
  action_id: string;
  state: string;
  reason: string;
  retry: number;
  kind: string | null;
  computer: string | null;
  seq: number | null;
  received_at: number | null;
  since: number;
  tries: number;
  build: string | null;
  told_at: number | null;
  action: string;
  blanked_at: number | null;
}

export interface UseRow extends Row {
  memory_id: string;
  date: string;
  tier: string;
  computer: string | null;
  session: string | null;
  cued: number;
  at: number;
  credited_tier: string | null;
  credited_day: number | null;
}

export interface UseMark {
  readonly memoryId: Ref;
  readonly date: CalendarDate;
  readonly tier: UseTier;
  readonly at: Instant;
  readonly computer?: ComputerId | null;
  readonly session?: string | null;
  readonly cued?: boolean;
}

/** The tables that keep entries: `sync_<place>`. */
type Place = "queue" | "aside" | "log";

/** An entry with its words gone: the envelope and its place stay. */
export function blanked(a: AnyAction): AnyAction {
  return { ...a, payload: null };
}

/** Is sync on here? False for a file from before format 16. */
export function syncOn(db: Db): boolean {
  return peek(db, STATE.ON) === "1";
}

/** Or was it once? What other computers wrote is here then, and an erase made while it is off looks at that as well. */
export function hasSynced(db: Db): boolean {
  return syncOn(db) || (peek(db, STATE.COMPUTER) ?? "") !== "";
}

/** One state value, or undefined; also undefined when the file has no such table. */
export function peek(db: Db, key: string): string | undefined {
  try {
    return db.get<{ value: string }>("SELECT value FROM sync_state WHERE key = ?", key)?.value;
  } catch (err) {
    if (/no such table/i.test(String((err as Error).message))) return undefined;
    throw err;
  }
}

/**
 * AN OLDER BUILD WRITING TO A SYNCED STORE. A later phase changes no format, so
 * nothing stops an installed older build from opening a store a newer one
 * syncs, and what it writes is not recorded. It is not refused (a refused write
 * is a lost memory): the moment is kept once, and the next build that can sends
 * the rows written since. Inside the write's own transaction.
 */
export function noteUnrecorded(db: Db, at: Instant, level: number = SYNC_LEVEL): void {
  const highest = Number(peek(db, STATE.WRITER_LEVEL) ?? "");
  if (!Number.isFinite(highest) || highest <= level || !syncOn(db)) return;
  db.run("INSERT OR IGNORE INTO sync_state (key, value) VALUES (?, ?)", STATE.GAP_SINCE, String(at));
}

/**
 * ERASING A MEMORY TAKES ITS WORDS OUT OF HERE TOO: every kept entry that names
 * it under `words` keeps its envelope and loses its payload, and its use marks
 * go. Called by the removal, in the removal's own transaction. Returns how many
 * entries were blanked.
 */
export function blankWords(db: Db, memory: Ref, at: Instant): number {
  let n = 0;
  for (const { place, action_id: id } of db.all<{ place: Place; action_id: string }>("SELECT place, action_id FROM sync_refs WHERE ref = ? AND how = 'words'", memory)) {
    const table = `sync_${place}`;
    const row = db.get<{ action: string }>(`SELECT action FROM ${table} WHERE action_id = ? AND blanked_at IS NULL`, id);
    if (row === undefined) continue;
    // Only its reason speaks of this one: what it does is about another, and stands.
    const a = readJson(row.action);
    if (a !== null && Array.isArray(a.words) && !a.words.includes(memory)) {
      const less = reasonCutFor(a, (x) => x === memory);
      if (less === a) continue;
      db.run(`UPDATE ${table} SET action = ?${place === "queue" ? ", rev = rev + 1" : ""} WHERE action_id = ?`, JSON.stringify(less), id);
      n += 1;
      continue;
    }
    db.run(`UPDATE ${table} SET action = ?, blanked_at = ?${place === "queue" ? ", rev = rev + 1" : ""} WHERE action_id = ?`, withoutPayload(row.action), at, id);
    n += 1;
  }
  db.run("DELETE FROM sync_uses WHERE memory_id = ?", memory);
  // Which of its tags was last put on or taken off: the tag is part of the key (`handlers/order.ts`).
  const tags = `last.mark.tags.${memory}.`;
  db.run("DELETE FROM sync_state WHERE substr(key, 1, ?) = ?", tags.length, tags);
  return n;
}

/**
 * THE REASONS SOMEBODY WROTE ON ROWS, for an erase. Its own earlier wordings each say why it changed. Why another memory
 * gave way to it is on the other: on its row, and on the wording it had then. A code stays, as undoing goes by it.
 */
export function blankReasonsOn(db: Db, memory: Ref): void {
  const free = (r: string | null): boolean => r !== null && !REASON_CODE.test(r) && r !== NO_LONGER_KEPT;
  for (const r of db.all<{ id: string; why: string | null }>("SELECT id, archived_reason AS why FROM memories WHERE superseded_by = ?", memory)) if (free(r.why)) db.run("UPDATE memories SET archived_reason = ? WHERE id = ?", NO_LONGER_KEPT, r.id);
  for (const r of db.all<{ id: string; seq: number; why: string | null }>("SELECT memory_id AS id, seq, reason AS why FROM versions WHERE memory_id = ? OR successor_id = ?", memory, memory)) if (free(r.why)) db.run("UPDATE versions SET reason = ? WHERE memory_id = ? AND seq = ?", NO_LONGER_KEPT, r.id, r.seq);
  blankCauses(db, memory, free);
}

/** Every reason somebody wrote, on a row (`store/reasons.ts`) or in sync's own note of why a memory is out. */
export function everyReason(db: Db): Reason[] {
  const written = (why: string): boolean => !["", NO_LONGER_KEPT, TAKEN_OUT].includes(why) && !REASON_CODE.test(why);
  return [...reasonsOnRows(db), ...causeReasons(db).filter((r) => written(r.why)).map((r) => ({ of: r.of, why: r.why, takeOut: () => r.takeOut(TAKEN_OUT) }))];
}

/** An entry's JSON without its payload. One that won't read keeps nothing. */
function withoutPayload(json: string): string {
  try {
    return JSON.stringify(blanked(JSON.parse(json) as AnyAction));
  } catch {
    return "{}";
  }
}

/** The tables, for code that is inside a write (`Store#syncStep`) or only reading (`Store#syncRead`). */
/** Of a `sync_queue` row: it has never left, and may still be taken back. */
const NOT_GONE = "state IN ('queued', 'night') AND tried_at IS NULL";
/** The night it is a result of, or null. */
const NIGHT_IN = "json_extract(CASE WHEN json_valid(action) THEN action ELSE '{}' END, '$.night')";

/** Of a `sync_queue` row: not a delete. Those are an id and a moment, told of memories that stay as well, so one that went says nothing of whether its memory did. */
const SAYS_WORDS = "kind NOT IN ('hold', 'release', 'erase')";

export class SyncTables {
  /** For a builder's own SQL on `sync_*` tables, in that builder's own file (`nights.ts`, the account's log). Nothing else is touched through it. */
  readonly db: Db;
  private readonly waits: (enough: number) => ReadonlyMap<ActionId, unknown>;
  private readonly goes: (t: SyncTables, a: AnyAction) => AnyAction | null;

  /** `waits`: the entries that mustn't go now (`waiting.ts`), found among as many as hold `enough` that may. The store says, and everyone who sends gets these from the store. `goes`: an entry without the words in it that stay here (`night-words.ts`), or null for none of it. */
  constructor(db: Db, waits: (enough: number) => ReadonlyMap<ActionId, unknown> = () => new Map(), goes: (t: SyncTables, a: AnyAction) => AnyAction | null = (_t, a) => a) {
    this.db = db;
    this.goes = goes;
    this.waits = waits;
  }

  // ── state ─────────────────────────────────────────────────────────────────

  get(key: string): string | undefined {
    return peek(this.db, key);
  }

  /** Null takes it away. */
  set(key: string, value: string | null): void {
    if (value === null) this.db.run("DELETE FROM sync_state WHERE key = ?", key);
    else this.db.run("INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }

  on(): boolean {
    return syncOn(this.db);
  }

  /** Turn it on, minting this computer's id the first time. Only ever on a person's say. */
  turnOn(level: number = SYNC_LEVEL): ComputerId {
    const id = this.get(STATE.COMPUTER) ?? `cmp_${randomBytes(9).toString("hex")}`;
    this.set(STATE.COMPUTER, id);
    this.set(STATE.WRITER_LEVEL, String(Math.max(level, Number(this.get(STATE.WRITER_LEVEL) ?? 0) || 0)));
    this.set(STATE.ON, "1");
    return id;
  }

  turnOff(): void {
    this.set(STATE.ON, null);
    // A night going on here is nobody's but this computer's from now on (`night-door.ts`): its claim is let go, and what
    // it did so far are ordinary changes, for when sync is on again.
    this.db.run("UPDATE sync_queue SET state = 'queued', action = json_remove(action, '$.night') WHERE state IN ('queued', 'night') AND json_valid(action)");
    this.db.run("DELETE FROM sync_state WHERE key IN ('night.want', 'night.mine', 'night.not')");
  }

  computer(): ComputerId | null {
    return this.get(STATE.COMPUTER) ?? null;
  }

  log(): LogId | null {
    return this.get(STATE.LOG) ?? null;
  }

  cursor(): number {
    return Number(this.get(STATE.CURSOR) ?? "0") || 0;
  }

  /** Follow a log from a place in it. What was applied stays applied: ids are not a log's. */
  follow(log: LogId, cursor = 0): void {
    if (this.log() !== log) this.db.run("DELETE FROM sync_state WHERE key LIKE 'told.%'");
    this.set(STATE.LOG, log);
    this.set(STATE.CURSOR, String(cursor));
  }

  moveCursor(to: number): void {
    if (to > this.cursor()) this.set(STATE.CURSOR, String(to));
  }

  // ── the queue ─────────────────────────────────────────────────────────────

  /** False when the id is already here: making a night's step again adds nothing. Or when nothing of it may go (`goes`). */
  enqueue(whole: AnyAction, queuedAt: Instant): boolean {
    if (this.seen(whole.id)) return false;
    const a = this.goes(this, whole);
    if (a === null) return false;
    this.db.run("INSERT INTO sync_queue (action_id, kind, at, queued_at, action) VALUES (?, ?, ?, ?, ?)", a.id, a.kind, a.at, queuedAt, JSON.stringify(a));
    this.keepRefs("queue", a);
    // Its own: it comes back from the log, and a store put back from an older backup must still take what it had sent since.
    this.markApplied(a.id, null, queuedAt, "own");
    noteOwn(this, a);
    return true;
  }

  /** What is to send now, oldest first: not what waits for its folder or its night, and as many as asked for beside that. */
  unsent(limit = 200): QueueRow[] {
    const night = this.behindNight();
    const wait = this.waits(limit + night.size);
    if (wait.size + night.size === 0) return this.allUnsent(limit);
    const ids = this.db.all<{ id: ActionId }>("SELECT action_id AS id FROM sync_queue WHERE state = 'queued' ORDER BY n").filter((r) => !wait.has(r.id) && !night.has(r.id)).slice(0, limit);
    return ids.flatMap(({ id }) => this.db.get<QueueRow>("SELECT * FROM sync_queue WHERE action_id = ?", id) ?? []);
  }

  /**
   * Deletes that still wait to be told and name what says the memory (`says-it.ts#namedInHold`). Nobody else has it, so
   * nothing that waits before them is about it, but an earlier delete of it or its undo, and each of those goes by its
   * own moment.
   */
  holdsThatName(): QueueRow[] {
    return this.db.all<QueueRow>("SELECT * FROM sync_queue WHERE state = 'queued' AND kind = 'hold' AND (instr(action, '\"rows\":') > 0 OR instr(action, '\"parts\":') > 0) ORDER BY n");
  }

  /**
   * WHAT NEEDS SOMETHING A NIGHT MADE THAT THE LOG DOESN'T HAVE YET: a reflection on its dream, a feeling about what it
   * merged. Another computer may be given that night, and this one's dream is taken back then. Sent before, it would wait
   * everywhere for a dream that nobody will have; still here, it goes without it (`nights.ts#without`).
   */
  private behindNight(): ReadonlySet<ActionId> {
    if (this.get("night.mine") === undefined) return new Set();
    return new Set(
      this.db
        .all<{ id: ActionId }>(
          `SELECT DISTINCT q.action_id AS id FROM sync_queue m
             JOIN sync_refs r ON r.place = 'queue' AND r.how = 'needs' AND r.ref = json_extract(m.action, CASE m.kind WHEN 'night' THEN '$.payload.id' ELSE '$.payload.memory.id' END)
             JOIN sync_queue q ON q.action_id = r.action_id AND q.state = 'queued'
           WHERE m.state IN ('night', 'queued', 'refused') AND m.kind IN ('night', 'save', 'card.save') AND json_valid(m.action)
             AND json_extract(m.action, '$.night') IS NOT NULL AND json_extract(q.action, '$.night') IS NULL`,
        )
        .map((r) => r.id),
    );
  }

  /** Everything that hasn't gone, what waits included. Not for sending. */
  allUnsent(limit = 1_000_000): QueueRow[] {
    return this.db.all<QueueRow>("SELECT * FROM sync_queue WHERE state = 'queued' ORDER BY n LIMIT ?", limit);
  }

  /**
   * The log took it. Only if it is as it was when it was read for sending:
   * false means it changed since (its words were erased), and it goes again.
   * The words leave this row: after a reset of the log the rows are read again.
   */
  markSent(id: ActionId, rev: number, seq: number, at: Instant): boolean {
    const row = this.db.get<QueueRow>("SELECT * FROM sync_queue WHERE action_id = ?", id);
    if (row === undefined || row.rev !== rev) return false;
    this.db.run("UPDATE sync_queue SET state = 'sent', seq = ?, sent_at = ?, action = ?, blanked_at = COALESCE(blanked_at, ?) WHERE action_id = ?", seq, at, withoutPayload(row.action), at, id);
    this.db.run("UPDATE sync_applied SET seq = ? WHERE action_id = ?", seq, id);
    this.db.run("DELETE FROM sync_refs WHERE place = 'queue' AND action_id = ?", id);
    return true;
  }

  /** It will not be sent: the log won't take it, or the recorder found a path in it. It stays here with the reason, and the ones after it go on. */
  markRefused(id: ActionId, reason: string, at: Instant): void {
    this.db.run("UPDATE sync_queue SET state = 'refused', reason = ?, tried_at = ?, tries = tries + 1 WHERE action_id = ?", reason, at, id);
  }

  /** An entry of this computer's that is still to send and names this memory, by kind (an undo waiting to be heard). */
  unsentNaming(memory: Ref, kind: string): QueueRow[] {
    return this.db
      .all<QueueRow>("SELECT * FROM sync_queue WHERE state = 'queued' AND kind = ? ORDER BY n", kind)
      .filter((r) => (readJson(r.action)?.payload as { id?: unknown } | null | undefined)?.id === memory);
  }

  // ── what was applied ──────────────────────────────────────────────────────

  applied(id: ActionId): boolean {
    return this.db.get("SELECT 1 FROM sync_applied WHERE action_id = ?", id) !== undefined;
  }

  /** Applied, or kept waiting or aside: either way this entry has been dealt with. */
  seen(id: ActionId): boolean {
    return this.applied(id) || this.kept(id) !== undefined;
  }

  markApplied(id: ActionId, seq: number | null, at: Instant, outcome: string): void {
    this.db.run("INSERT OR IGNORE INTO sync_applied (action_id, seq, at, outcome) VALUES (?, ?, ?, ?)", id, seq, at, outcome);
  }

  // ── waiting, and set aside ────────────────────────────────────────────────

  keep(row: { readonly id: ActionId; readonly action: unknown; readonly state: "waiting" | "aside" | "carried"; readonly reason: string; readonly retry: boolean; readonly seq: number | null; readonly receivedAt: Instant | null; readonly at: Instant; readonly build: string }): void {
    const a = row.action as Partial<AnyAction> | null;
    this.db.run(
      `INSERT INTO sync_aside (action_id, state, reason, retry, kind, computer, seq, received_at, since, build, action)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (action_id) DO UPDATE SET state = excluded.state, reason = excluded.reason, retry = excluded.retry,
         build = excluded.build, tries = tries + 1`,
      row.id,
      row.state,
      row.reason,
      row.retry ? 1 : 0,
      typeof a?.kind === "string" ? a.kind : null,
      typeof a?.computer === "string" ? a.computer : null,
      row.seq,
      row.receivedAt,
      row.at,
      row.build,
      JSON.stringify(row.action ?? null),
    );
    if (Array.isArray(a?.words) && Array.isArray(a.needs)) this.keepRefs("aside", { ...(a as AnyAction), id: row.id });
  }

  kept(id: ActionId): AsideRow | undefined {
    return this.db.get<AsideRow>("SELECT * FROM sync_aside WHERE action_id = ?", id);
  }

  letGo(id: ActionId): void {
    this.db.run("DELETE FROM sync_aside WHERE action_id = ?", id);
    this.db.run("DELETE FROM sync_refs WHERE place = 'aside' AND action_id = ?", id);
  }

  waiting(): AsideRow[] {
    return this.db.all<AsideRow>("SELECT * FROM sync_aside WHERE state = 'waiting' ORDER BY seq, since");
  }

  aside(): AsideRow[] {
    return this.db.all<AsideRow>("SELECT * FROM sync_aside WHERE state = 'aside' ORDER BY seq, since");
  }

  // ── one thing, two ids ────────────────────────────────────────────────────

  /** What `id` is called here. Itself when nothing says otherwise. */
  here(id: Ref): Ref {
    return this.db.get<{ here_id: string }>("SELECT here_id FROM sync_same WHERE other_id = ?", id)?.here_id ?? id;
  }

  /** `other` is `here` on this computer. Kept one step deep, so `here()` is one read. */
  join(other: Ref, here: Ref, why: string, at: Instant): void {
    const end = this.here(here);
    if (other === end) return;
    this.db.run("UPDATE sync_same SET here_id = ? WHERE here_id = ?", end, other);
    this.db.run("INSERT INTO sync_same (other_id, here_id, why, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (other_id) DO UPDATE SET here_id = excluded.here_id, why = excluded.why", other, end, why, at);
  }

  /** The ids other computers have for what is `here` here. */
  otherNames(here: Ref): Ref[] {
    return this.db.all<{ other_id: string }>("SELECT other_id FROM sync_same WHERE here_id = ? ORDER BY other_id", here).map((r) => r.other_id);
  }

  // ── what stays here ───────────────────────────────────────────────────────

  keepHere(memory: Ref, why: string, at: Instant): void {
    this.db.run("INSERT OR IGNORE INTO sync_local (memory_id, why, at) VALUES (?, ?, ?)", memory, why, at);
  }

  /** Held back until this computer's folder settings can be read (`Store#settleHeldFolders`). */
  heldUnread(): Ref[] {
    return this.db.all<{ memory_id: string }>("SELECT memory_id FROM sync_local WHERE why = ? ORDER BY at, memory_id", FOLDERS_UNREAD).map((r) => r.memory_id);
  }

  /**
   * MAY THE ACCOUNT HAVE IT? Then what happens to it has to follow, a delete
   * most of all. The log took something that names it, or was sent it and never
   * answered (`tried_at` is set before the request leaves). One only waiting to
   * go has not travelled, nor has one an account since lost had (its `seq` is
   * cleared). A delete that went says nothing (`SAYS_WORDS`).
   */
  travelled(memory: Ref): boolean {
    return this.get(`told.${memory}`) !== undefined || this.db.get(
      `SELECT 1 FROM sync_queue WHERE ((state = 'sent' AND seq IS NOT NULL) OR (state IN ('queued', 'night') AND tried_at IS NOT NULL)) AND ${SAYS_WORDS} AND instr(action, ?) > 0 LIMIT 1`,
      JSON.stringify(memory),
    ) !== undefined;
  }

  /**
   * Another computer told this log of a memory that was already here: the
   * account has it, whatever this one sent. One that was kept here isn't any
   * more; what was done to it meanwhile is read from the rows (`GAP_SINCE`).
   */
  toldOf(memory: Ref, at: Instant): void {
    // `travelled` reads the whole queue, and a large memory is told of one entry at a time: only for one that was kept here.
    const kept = this.whyHere(memory) !== null;
    if (kept && this.travelled(memory)) return;
    this.set(`told.${memory}`, "1");
    if (!kept) return;
    this.unkeep(memory);
    if (this.get(STATE.GAP_SINCE) === undefined) this.set(STATE.GAP_SINCE, String(at));
  }

  /** Does anything wait to go, or has gone, that names it? It was asked about then. */
  queued(memory: Ref): boolean {
    return this.db.get(`SELECT 1 FROM sync_queue WHERE state != 'refused' AND ${SAYS_WORDS} AND instr(action, ?) > 0 LIMIT 1`, JSON.stringify(memory)) !== undefined;
  }

  /**
   * It stays after all: what waited to go and names it is taken back, but for
   * deletes, which carry no word. What else those entries told of is read from
   * the rows again, but for a night's: it is told of without what stays, as one
   * dreamed on a memory already kept is. Answers how many.
   */
  takeBack(memory: Ref, at: Instant): number {
    return this.takeOut(this.untriedNaming(memory), at);
  }
  untriedNaming(memory: Ref): { action_id: string; night: string | null; action: string }[] {
    return this.db.all(`SELECT action_id, action, ${NIGHT_IN} AS night FROM sync_queue WHERE ${NOT_GONE} AND ${SAYS_WORDS} AND instr(action, ?) > 0`, JSON.stringify(memory));
  }

  /** What never left, of these kinds. */
  notGone(kinds: readonly string[]): { action_id: string; night: string | null; action: string }[] {
    return this.db.all(`SELECT action_id, action, ${NIGHT_IN} AS night FROM sync_queue WHERE ${NOT_GONE} AND kind IN (${kinds.map(() => "?").join()})`, ...kinds);
  }

  /** Out of what waits. What is written down of a page that waited goes with it (`page-cut.ts`): that says what was held as it was to go, and it never went. `at` null: nothing is owed for them. */
  takeOut(rows: readonly { readonly action_id: string; readonly night: string | null }[], at: Instant | null): number {
    for (const { action_id: id } of rows) {
      const a = readJson(this.db.get<{ action: string }>("SELECT action FROM sync_queue WHERE action_id = ?", id)?.action ?? "null");
      if (a !== null) unnoteOwn(this, a);
      const page = this.db.get<{ action: string }>("SELECT action FROM sync_queue WHERE action_id = ? AND kind = 'page.write'", id);
      const body = page === undefined ? undefined : (readJson(page.action)?.payload as { body?: unknown } | undefined)?.body;
      if (typeof body === "string") this.db.run("DELETE FROM sync_state WHERE key LIKE 'page.copy.%' AND instr(value, ?) > 0", JSON.stringify(hashText(body)));
      this.db.run("DELETE FROM sync_refs WHERE place = 'queue' AND action_id = ?", id);
      this.db.run("DELETE FROM sync_queue WHERE action_id = ?", id);
      this.db.run("DELETE FROM sync_applied WHERE action_id = ? AND outcome = 'own'", id);
    }
    if (at !== null && rows.some((r) => r.night === null) && this.get(STATE.GAP_SINCE) === undefined) this.set(STATE.GAP_SINCE, String(at));
    return rows.length;
  }

  /** It may travel after all. */
  unkeep(memory: Ref): void {
    this.db.run("DELETE FROM sync_local WHERE memory_id = ?", memory);
  }

  /** Why it stays on this computer; null when it may travel. */
  whyHere(memory: Ref): string | null {
    return this.db.get<{ why: string }>("SELECT why FROM sync_local WHERE memory_id = ?", memory)?.why ?? null;
  }

  keptFor(why: string): Ref[] {
    return this.db.all<{ id: Ref }>("SELECT memory_id AS id FROM sync_local WHERE why = ?", why).map((r) => r.id);
  }

  staysHere(memory: Ref): boolean {
    return this.db.get("SELECT 1 FROM sync_local WHERE memory_id = ?", memory) !== undefined;
  }

  // ── folders and projects ──────────────────────────────────────────────────

  /** A folder's git address; null when it was looked for and has none, undefined when nobody has looked. */
  addressOf(folder: string): ProjectAddress | null | undefined {
    return this.db.get<{ address: string | null }>("SELECT address FROM sync_folders WHERE folder = ?", folder)?.address;
  }

  setAddress(folder: string, address: ProjectAddress | null, at: Instant): void {
    this.db.run("INSERT INTO sync_folders (folder, address, at) VALUES (?, ?, ?) ON CONFLICT (folder) DO UPDATE SET address = excluded.address, at = excluded.at", folder, address, at);
  }

  // ── shared use marks ──────────────────────────────────────────────────────

  /** Join one mark to the day's: the stronger tier stands, in whatever order they come. True when the day's mark changed. */
  addUse(u: UseMark): boolean {
    const had = this.use(u.memoryId, u.date);
    if (had !== undefined && !strongerUse(u, had)) return false;
    this.db.run(
      `INSERT INTO sync_uses (memory_id, date, tier, computer, session, cued, at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (memory_id, date) DO UPDATE SET tier = excluded.tier, computer = excluded.computer, session = excluded.session, cued = excluded.cued, at = excluded.at`,
      u.memoryId,
      u.date,
      u.tier,
      u.computer ?? null,
      u.session ?? null,
      u.cued === true ? 1 : 0,
      u.at,
    );
    return true;
  }

  use(memory: Ref, date: CalendarDate): UseRow | undefined {
    return this.db.get<UseRow>("SELECT * FROM sync_uses WHERE memory_id = ? AND date = ?", memory, date);
  }

  // ── what a person should hear ─────────────────────────────────────────────

  clash(c: { readonly action: ActionId; readonly what: string; readonly stands?: Ref | null; readonly other?: Ref | null; readonly at: Instant }): void {
    this.db.run("INSERT OR IGNORE INTO sync_clashes (action_id, what, stands, other, at) VALUES (?, ?, ?, ?, ?)", c.action, c.what, c.stands ?? null, c.other ?? null, c.at);
  }

  clashes(): { action_id: string; what: string; stands: string | null; other: string | null; at: number; told_at: number | null }[] {
    return this.db.all("SELECT action_id, what, stands, other, at, told_at FROM sync_clashes ORDER BY n");
  }

  private keepRefs(place: Place, a: AnyAction): void {
    const put = this.db.prepare("INSERT OR IGNORE INTO sync_refs (place, action_id, ref, how) VALUES (?, ?, ?, ?)");
    for (const r of a.needs) put.run(place, a.id, r, "needs");
    for (const r of reachedBy(a)) put.run(place, a.id, r, "words");
  }
}

/** Two marks for one day: the heavier tier, then the earlier, then the smaller computer id, so every order of arrival ends the same. */
function strongerUse(a: UseMark, b: UseRow): boolean {
  const wa = USE_TIER_WEIGHT[a.tier];
  const wb = USE_TIER_WEIGHT[b.tier as UseTier] ?? 0;
  if (wa !== wb) return wa > wb;
  if (a.at !== b.at) return a.at < b.at;
  return (a.computer ?? "") < (b.computer ?? "");
}

export function readJson(json: string): AnyAction | null {
  try {
    return JSON.parse(json) as AnyAction;
  } catch {
    return null;
  }
}
