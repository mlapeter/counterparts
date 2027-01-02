/**
 * ONE ROUND OF SYNC: read what the other computers did, then send what this one
 * did. Run by the background worker after a turn, and by `counterparts sync` in
 * a terminal. Never by a hook or a tool call: nobody waits for a network.
 *
 * READ FIRST, TO THE END: an undo already in the log must be heard before this
 * computer's erase goes out. Nothing is sent by a round that didn't get there.
 *
 * IT MAY STOP ANYWHERE. Each page lands with the cursor, each batch is marked
 * when its receipts are back, and the log takes an entry twice as once; the
 * next round goes on from there. What stopped it is kept as a code (`TROUBLE`)
 * for doctor and status.
 *
 * ONE AT A TIME per store (`Lease`), across processes.
 */
import { randomBytes } from "node:crypto";

import { markWakeBehind } from "../../core/self/behind.js";
import { applyIncoming, retryAside } from "../../core/sync/apply.js";
import { isCard } from "../../core/sync/describe.js";
import { asTheyCallIt, holdsNamingMore, noteLeft } from "../../core/sync/delete-state.js";
import { finishDeletes, settleDeletes } from "../../core/sync/deletes.js";
import { nightsAfter, nightsBefore } from "../../core/sync/nights.js";
import { endCarried } from "../../core/sync/handlers/handoffs.js";
import { noteSent } from "../../core/sync/handlers/order.js";
import { PAUSE_MS, lookBefore, queueRowsInTurns, rowOf, switchOn, waitingRows } from "../../core/sync/merge/queue.js";
import { wordless } from "../../core/sync/merge/still-owed.js";
import { STATE, SYNC_TABLES, readJson } from "../../core/sync/tables.js";
import { lookForUntold, oweUntold } from "../../core/sync/untold.js";
import { KINDS_PAST_FULL, MAX_BATCH, MAX_BATCH_REFS, MAX_ENTRY_BYTES, MAX_REQUEST_BYTES } from "../../core/sync/wire.js";
import { ACCOUNT } from "./account.js";
import { noteFolders } from "./folders.js";
import { SyncStopped } from "./http-log.js";
import type { StopCode } from "./http-log.js";
import type { LeftBehind } from "../../core/sync/merge/rows.js";
import type { AccountLog, Receipt } from "../../core/sync/log.js";
import type { QueueRow, SyncTables } from "../../core/sync/tables.js";
import type { AnyAction, LogId, Ref } from "../../core/sync/types.js";
import type { Store } from "../../core/store/index.js";

/** `sync_state` keys of the sender's and receiver's. */
export const ROUND = {
  /** The store's rows are owed to the queue: `new` (sync was just turned on) or `again` (the account's log was replaced). */
  ROWS_OWED: STATE.ROWS_OWED,
  /** The store's rows are in the queue, and this is how far the log had been read then. Gone once they are looked at again before sending (`freshRows`). */
  ROWS_AT: "round.rowsAt",
  /** Sync was turned on, and which project each folder is hasn't been looked at yet. */
  FOLDERS_OWED: "round.foldersOwed",
  /** `{computer, here}`: the id this computer registered with, and its folder, while sync isn't on yet: the next try goes by the same one. */
  COMPUTER_NEXT: "round.computerNext",
  LEASE: "round.lease",
  /** When a round last got to the end. */
  DONE_AT: "round.doneAt",
  /** `{code, at, since}`: what the last one stopped on. Gone once one gets to the end. */
  TROUBLE: "round.trouble",
  /** The person was told that the sign-in was lost; until one works again. */
  LOST_TOLD: "round.lostTold",
  /** Whose account this computer syncs with (`account.ts#accountOf`). */
  ACCOUNT,
} as const;

/** Longer than one request can take, so a live round always renews in time. */
export const LEASE_MS = 3 * 60_000;
/** New logs followed in one round. */
const MAX_RESTARTS = 3;
/** Room in a request for what is around the entries. */
const ENVELOPE_ROOM = 64 * 1024;

export interface RoundReport {
  /** Null: it read to the end and sent everything it could. */
  readonly stopped: StopCode | "off" | "stands-down" | "busy" | "out-of-time" | "here" | null;
  readonly read: number;
  readonly landed: number;
  readonly sent: number;
  readonly refused: number;
}

export interface RoundOptions {
  /** Stop starting new calls after this. */
  readonly budgetMs?: number;
  readonly onProgress?: (p: { readonly read: number; readonly sent: number }) => void;
  /** Between reading and sending: the erases whose 24 hours are over. */
  readonly between?: () => void;
  /** Entries in one page or batch. Tests. */
  readonly batch?: number;
}

/** `log` is asked for only once the lease is held: a refresh token works once, so two rounds must not both use it. */
export async function syncRound(store: Store, log: () => AccountLog, opts: RoundOptions = {}): Promise<RoundReport> {
  const did = { read: 0, landed: 0, sent: 0, refused: 0 };
  const end = (stopped: RoundReport["stopped"]): RoundReport => ({ stopped, ...did });
  if (store.observer) return end("stands-down");
  if (store.syncRead((t) => t.on()) !== true) return end("off");
  const lease = new Lease(store);
  if (!lease.take()) return end("busy");
  let stopped: RoundReport["stopped"];
  let fault: Fault | null = null;
  try {
    await new Round(store, log(), lease, opts, did).run();
    stopped = null;
  } catch (err) {
    stopped = err instanceof Stop ? err.why : err instanceof SyncStopped ? err.code : "here";
    if (stopped === "here") fault = faultOf(err);
  }
  try {
    store.syncStep((t) => {
      if (stopped === null) {
        t.set(ROUND.DONE_AT, String(store.now()));
        t.set(ROUND.TROUBLE, null);
        t.set(ROUND.LOST_TOLD, null);
      } else if (stopped !== "off" && stopped !== "busy" && stopped !== "out-of-time") {
        const was = troubleOf(t);
        const again = was?.code === stopped;
        const same = again && was.fault?.kind === fault?.kind && was.fault?.place === fault?.place;
        t.set(ROUND.TROUBLE, JSON.stringify({ code: stopped, at: store.now(), since: again ? was.since : store.now(), times: same ? (was.times ?? 1) + 1 : 1, ...(fault === null ? {} : { fault }) } satisfies Trouble));
      }
    });
  } finally {
    lease.give();
  }
  return end(stopped);
}

export interface Trouble {
  readonly code: string;
  readonly at: number;
  readonly since: number;
  /** Rounds in a row that stopped at just this. */
  readonly times?: number;
  readonly fault?: Fault;
}
/** An error of this computer's own: what sort, and where in our code. Never what it says, which may be a memory's words. */
export interface Fault {
  readonly kind: string;
  readonly place: string | null;
}
function faultOf(err: unknown): Fault {
  const { code, name, stack } = (err ?? {}) as { code?: unknown; name?: unknown; stack?: unknown };
  const word = (x: unknown): string | null => (typeof x === "string" && /^[A-Za-z][A-Za-z0-9_]{1,60}$/.test(x) ? x : null);
  // The message comes first in a stack, and may run over several lines.
  const frame = typeof stack !== "string" ? undefined : stack.split("\n").filter((l) => /^\s*at .*:\d+:\d+\)?$/.test(l)).map((l) => /[\\/]src[\\/]([\w.\\/-]+\.ts:\d+):\d+\)?$/.exec(l)?.[1]).find((x) => x !== undefined);
  return { kind: word(code) ?? word(name) ?? "unknown", place: frame?.replaceAll("\\", "/") ?? null };
}

export function troubleOf(t: SyncTables): Trouble | null {
  try {
    return JSON.parse(t.get(ROUND.TROUBLE) ?? "null") as Trouble | null;
  } catch {
    return null;
  }
}

/**
 * TURN IT ON HERE, following this log: the switch, the log, what is owed to it,
 * and whatever the caller ties to it (`first`, `last`) in ONE step, so that
 * there is no moment, and no kill, that leaves sync on with a part missing. A
 * throw from either leaves everything as it was. What the store already holds is
 * queued by the first round. Answers what stays here (`switchOn`).
 */
export function turnOn(store: Store, log: LogId, tie: { readonly first?: (t: SyncTables) => void; readonly last?: () => void } = {}): readonly LeftBehind[] {
  // Before the step, so that no other window waits for it.
  const seen = lookBefore(store);
  return store.syncStep((t) => {
    tie.first?.(t);
    // None when it was on until this very step, for the folder this one was copied from: looked at inside, once.
    const stays = switchOn(store, seen ?? undefined);
    if (t.log() !== log) startOver(t, log);
    // Off and on again: what was done meanwhile was not recorded, so the rows are read again.
    if (t.get(ROUND.ROWS_OWED) === undefined) t.set(ROUND.ROWS_OWED, "new");
    t.set(ROUND.FOLDERS_OWED, "1");
    t.set(ROUND.TROUBLE, null);
    t.set(ROUND.LOST_TOLD, null);
    tie.last?.();
    return stays;
  });
}

/** Follow another log from its beginning. The numbers the old one gave mean nothing in it. */
function startOver(t: SyncTables, log: LogId): void {
  if (t.log() !== null) t.set(ROUND.ROWS_OWED, "again");
  t.follow(log);
  t.db.run("UPDATE sync_queue SET seq = NULL WHERE state = 'sent'");
  // Tried on the old one only: this one never had it.
  t.db.run("UPDATE sync_queue SET tried_at = NULL WHERE state = 'queued'");
  t.db.run("DELETE FROM sync_state WHERE key LIKE 'last.%'");
}

class Stop extends Error {
  readonly why: "off" | "busy" | "out-of-time";
  constructor(why: "off" | "busy" | "out-of-time") {
    super(why);
    this.why = why;
  }
}

/** Real time, whatever the store's clock says: it is between processes. */
class Lease {
  private readonly id = randomBytes(8).toString("hex");
  private readonly store: Store;
  constructor(store: Store) {
    this.store = store;
  }
  /** Take it, or keep it. False: another round has it. */
  take(): boolean {
    return this.store.syncStep((t) => {
      const [who, until] = (t.get(ROUND.LEASE) ?? "").split(" ");
      if (who !== "" && who !== this.id && Number(until) > Date.now()) return false;
      t.set(ROUND.LEASE, `${this.id} ${String(Date.now() + LEASE_MS)}`);
      return true;
    });
  }
  give(): void {
    this.store.syncStep((t) => {
      if (t.get(ROUND.LEASE)?.startsWith(`${this.id} `) === true) t.set(ROUND.LEASE, null);
    });
  }
}

class Round {
  private readonly started = performance.now();
  private restarts = 0;
  private readonly store: Store;
  private readonly log: AccountLog;
  private readonly lease: Lease;
  private readonly opts: RoundOptions;
  private readonly did: { read: number; landed: number; sent: number; refused: number };

  constructor(store: Store, log: AccountLog, lease: Lease, opts: RoundOptions, did: { read: number; landed: number; sent: number; refused: number }) {
    this.store = store;
    this.log = log;
    this.lease = lease;
    this.opts = opts;
    this.did = did;
  }

  async run(): Promise<void> {
    // A night this computer lost while it slept is taken back before the other's is read.
    this.go();
    await nightsBefore(this.store, this.log);
    // Before the rows are read, which say where each was written.
    if (this.store.syncRead((t) => t.get(ROUND.FOLDERS_OWED)) !== undefined) {
      noteFolders(this.store);
      this.store.syncStep((t) => t.set(ROUND.FOLDERS_OWED, null));
    }
    await this.rows();
    await this.receive();
    // After an update, what an older build couldn't read; and what waits for a folder or an undo, which no entry brings.
    for (let n = -1; n !== 0; this.did.landed += n) {
      this.go();
      n = retryAside(this.store).length;
    }
    endCarried(this.store);
    await this.freshRows();
    this.opts.between?.();
    await this.send();
    // An undo the account took: the memory is back here, and goes out again.
    if (settleDeletes(this.store).released.length > 0) await this.send();
    this.go();
    await finishDeletes(this.store, this.log);
    // A finished night is ended, and one that is asked for is claimed, now that everything is read.
    this.go();
    if (await nightsAfter(this.store, this.log)) await this.send();
  }

  /** Before each call: the time, the switch, and that this is still the only round. */
  private go(): void {
    if (this.opts.budgetMs !== undefined && performance.now() - this.started > this.opts.budgetMs) throw new Stop("out-of-time");
    if (this.store.syncRead((t) => t.on()) !== true) throw new Stop("off");
    if (!this.lease.take()) throw new Stop("busy");
  }

  /** The store's own rows, when they are owed. Nothing is forgotten by a cut: the note goes only after, and nothing is sent before. */
  private async rows(): Promise<void> {
    // What waited because the folder settings couldn't be read: asked again, and read below when it may go.
    this.store.settleHeldFolders();
    oweUntold(this.store, this.store.now());
    const owed = this.store.syncRead((t) => ({ why: t.get(ROUND.ROWS_OWED), gap: t.get(STATE.GAP_SINCE) }));
    if (owed == null || (owed.why === undefined && owed.gap === undefined)) return;
    await queueRowsInTurns(this.store, { again: owed.why === "again" }, this.othersTurn);
    this.store.syncStep((t) => {
      if (t.get(ROUND.ROWS_AT) === undefined) t.set(ROUND.ROWS_AT, String(t.cursor()));
      if (t.get(ROUND.ROWS_OWED) === owed.why) t.set(ROUND.ROWS_OWED, null);
      if (t.get(STATE.GAP_SINCE) === owed.gap) t.set(STATE.GAP_SINCE, null);
    });
  }

  /** Between two writes of a long one: another window's save gets in (`PAUSE_MS`). */
  private readonly othersTurn = async (): Promise<void> => {
    await new Promise((done) => setTimeout(done, PAUSE_MS));
    this.go();
  };

  /**
   * THE ROWS WERE READ BEFORE THE LOG WAS, and would tell the others of what
   * they have since taken back: a tag, a correction, a place in the core. So
   * once the log brought anything, those that haven't left are read anew, and
   * only those: what the log brought is no news to it. An entry of a claimed
   * night is no statement of a row, and goes or falls with the night.
   *
   * In pieces, as `queueRowsInTurns`. Nothing leaves the queue before what takes
   * its place is in it, so cut short it is as it was, and read anew next time.
   */
  private async freshRows(): Promise<void> {
    const { store } = this;
    const was = store.syncRead((t) => ({ at: t.get(ROUND.ROWS_AT), cursor: t.cursor(), computer: t.computer() }));
    if (was === null || was.at === undefined || was.computer === null) return;
    const { computer } = was;
    if (Number(was.at) !== was.cursor) {
      const only = new Set(store.syncRead((t) => waitingRows(t, computer))?.map((r) => rowOf(r.action_id)));
      if (only.size > 0) await queueRowsInTurns(store, { only }, this.othersTurn);
    }
    store.syncStep((t) => t.set(ROUND.ROWS_AT, null));
  }

  private async receive(): Promise<void> {
    for (;;) {
      this.go();
      const at = this.store.syncRead((t) => ({ log: t.log(), cursor: t.cursor() })) ?? { log: null, cursor: 0 };
      if (at.log === null) {
        const { log } = await this.log.identity();
        this.store.syncStep((t) => startOver(t, log));
        continue;
      }
      const page = await this.log.read(at.log, at.cursor, this.opts.batch ?? MAX_BATCH);
      if (!page.ok || at.cursor > page.head) {
        // Emptied, or put back from a backup: a new life of the log, read from its start and given everything again.
        // A server that says so every time would otherwise keep this going for ever.
        if (++this.restarts > MAX_RESTARTS) throw new SyncStopped("unreadable");
        this.store.syncStep((t) => {
          startOver(t, page.log);
          t.set(ROUND.ROWS_OWED, "again");
        });
        await this.rows();
        continue;
      }
      const r = applyIncoming(this.store, page);
      if (!r.ok) {
        if (r.reason === "off") throw new Stop("off");
        throw new Error(r.reason);
      }
      const landed = r.counts.applied + r.landed.length;
      // The next session wakes to it (`core/self/behind.ts`).
      if (landed > 0) markWakeBehind(this.store, "memory");
      this.did.read += page.entries.length;
      this.did.landed += landed;
      this.opts.onProgress?.(this.did);
      if (!page.more) return;
    }
  }

  private async send(): Promise<void> {
    let onlyDeletes = false;
    for (;;) {
      this.go();
      // Chosen and marked in one write: no delete, no folder turned off and no `--off` falls between the look and the mark.
      const { batch, log } = this.store.syncStep((t) => {
        if (!t.on()) throw new Stop("off");
        // In this same write, so that nothing written meanwhile goes before the delete that names it.
        if (this.store.holds().length > 0) this.store.withAction(() => undefined, () => holdsNamingMore(this.store));
        const batch = this.next(onlyDeletes);
        // Before it goes: from here on another computer may know of it, whatever becomes of the answer.
        for (const { row } of batch ?? []) t.db.run("UPDATE sync_queue SET tried_at = ?, tries = tries + 1 WHERE action_id = ?", this.store.now(), row.action_id);
        return { batch, log: t.log() as LogId };
      });
      if (batch === null) continue;
      if (batch.length === 0) {
        if (onlyDeletes) throw new SyncStopped("full");
        return;
      }
      let said;
      try {
        said = await this.log.append(log, batch.map((b) => b.action));
      } catch (err) {
        if (!(err instanceof SyncStopped) || err.code !== "full" || onlyDeletes) throw err;
        // No room for more, but a delete never waits for room.
        onlyDeletes = true;
        continue;
      }
      if (!said.ok) {
        // Replaced since it was read, a moment ago.
        await this.receive();
        continue;
      }
      if (this.took(batch, said.receipts) === 0) throw new SyncStopped("unreadable");
      this.opts.onProgress?.(this.did);
    }
  }

  /** The next entries to send, within what one request may hold. Null: one was too big and is put aside, ask again. */
  private next(onlyDeletes: boolean): { row: QueueRow; action: AnyAction }[] | null {
    const some = this.opts.batch ?? MAX_BATCH;
    const unsent = (): QueueRow[] => this.store.syncRead((t) => {
      if (onlyDeletes) return t.unsent(1_000_000).filter((r) => KINDS_PAST_FULL.has(r.kind));
      // First the deletes that name what says them: the line may drop after any request, and this computer never come back.
      const first = t.holdsThatName();
      return [...first, ...t.unsent(some).filter((r) => !first.some((f) => f.action_id === r.action_id))].slice(0, some);
    }) ?? [];
    let rows = unsent();
    const ids = (): string => rows.map((r) => r.action_id).join();
    for (let was = ""; was !== ids() && this.takenBack(rows); ) {
      was = ids();
      rows = unsent();
    }
    const out: { row: QueueRow; action: AnyAction }[] = [];
    let bytes = ENVELOPE_ROOM;
    let refs = 0;
    for (const row of rows) {
      const action = readJson(row.action);
      const size = Buffer.byteLength(row.action, "utf8");
      if (action === null || size > MAX_ENTRY_BYTES) {
        // It stays here with its reason, and the ones after it go on.
        this.store.syncStep((t) => t.markRefused(row.action_id, action === null ? "unreadable" : "too-big", this.store.now()));
        this.did.refused += 1;
        return null;
      }
      refs += action.needs.length + action.words.length;
      bytes += size + 1;
      if (out.length > 0 && (bytes > MAX_REQUEST_BYTES || refs > MAX_BATCH_REFS || out.length >= (this.opts.batch ?? MAX_BATCH))) break;
      out.push({ row, action: this.store.syncRead((t) => asTheyCallIt(t, action)) ?? action });
    }
    return out;
  }

  /**
   * A FOLDER TURNED OFF SINCE THESE WERE QUEUED keeps its own: what was never
   * tried leaves the queue (`Store#heldBack`), and a card only such memories
   * name goes with them, for the name it says. ONE DELETED SINCE, and on its 24
   * hours: none of its words go, and an undo sends it whole (`wordsAgain`).
   * True when any did.
   */
  private takenBack(rows: readonly QueueRow[]): boolean {
    const { store } = this;
    const names = new Set(rows.filter((r) => r.tried_at === null && !KINDS_PAST_FULL.has(r.kind)).flatMap((r) => ((a) => (a === null ? [] : [...a.needs, ...a.words]))(readJson(r.action))));
    let any = false;
    const cards: Ref[] = [];
    // One that is being erased has been cut from what waits already (`core/sync/deletes.ts`).
    for (const { id } of store.pendingHolds()) if (names.has(id) && this.keepsItsWords(id)) any = true;
    for (const id of names) {
      const row = store.row(id);
      if (row !== undefined && isCard(row)) cards.push(id);
      else if (store.heldBack(id) !== null) any = true;
    }
    for (const id of cards) {
      const by = store.memoriesNaming(id, { archived: true });
      if (by.length === 0 || store.syncRead((t) => t.travelled(id)) === true) continue;
      store.keepWithThese(id, by);
      if (store.syncStep((t) => t.staysHere(id) && t.takeBack(id, store.now()) > 0)) any = true;
    }
    return any;
  }

  /**
   * What waits and says a word of this deleted memory is taken back, and where
   * the account never had it, all that is about it. Another memory that only
   * says it came after this one goes: newer words are the person's own, and
   * stay. Where an entry told of nothing
   * else, nothing is owed for it, and the next round needn't read the whole
   * store again (`GAP_SINCE`).
   */
  private keepsItsWords(id: Ref): boolean {
    return this.store.syncStep((t) => {
      const known = t.travelled(id);
      const gone = t.untriedNaming(id).map((r) => ({ ...r, a: readJson(r.action) })).filter(({ a }) => a === null || !wordless(a, id) || (!known && a.needs.includes(id)));
      const gap = t.get(STATE.GAP_SINCE) ?? null;
      const n = t.takeOut(gone, this.store.now());
      // An undo asked for elsewhere doesn't send it: its rows are read again then (`leftOut`).
      if (n > 0) noteLeft(t, id);
      if (gone.every(({ a }) => a !== null && a.words.length > 0 && a.words.every((x) => x === id))) t.set(STATE.GAP_SINCE, gap);
      return n > 0;
    });
  }

  /** How many of these the log answered for. */
  private took(batch: readonly { row: QueueRow; action: AnyAction }[], receipts: readonly Receipt[]): number {
    const by = new Map(receipts.map((r) => [r.id, r]));
    return this.store.syncStep((t) => {
      let n = 0;
      for (const { row, action } of batch) {
        const r = by.get(row.action_id);
        if (r === undefined) continue;
        n += 1;
        if (r.state === "refused") {
          t.markRefused(row.action_id, r.reason, this.store.now());
          this.did.refused += 1;
          continue;
        }
        noteSent(t, action, r.seq);
        if (action.payload === null) lookForUntold(t);
        // False: its words were erased while it was on its way, and it goes again without them.
        if (t.markSent(row.action_id, row.rev, r.seq, this.store.now())) this.did.sent += 1;
      }
      return n;
    });
  }
}

/** Everything that says this store syncs, and as whom, gone: a memory file brought in from elsewhere. True: there was something. */
export function clearSync(t: SyncTables): boolean {
  const was = t.computer() !== null || t.db.get("SELECT 1 FROM sync_log LIMIT 1") !== undefined;
  for (const table of SYNC_TABLES) t.db.run(`DELETE FROM ${table}`);
  return was;
}
